import { randomUUID, createHash } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { RetainedText, stripOutputAnsi as stripAnsi } from "./equinox-local-output-buffer.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn as nodeSpawn } from "node:child_process";
import { createConnection } from "node:net";
import { assertProcessOwnershipImplemented, createBackgroundProcessOwnershipAdapter } from "./equinox-local-process-ownership.js";
const DEFAULT_MAX_ACTIVE_PROCESSES = 12;
const DEFAULT_MAX_RETAINED_PROCESSES = 32;
const DEFAULT_MAX_BUFFER_CHARS = 4_000_000;
const DEFAULT_READ_MAX_CHARS = 40_000;
const DEFAULT_GROUP_POLL_MS = 100;
const COMPLETED_RESULT_TTL_MS = 15 * 60 * 1000;
const MAX_COMPLETED_RESULTS = 32;
const MAX_PREVIEW_HEAD_CHARS = 500_000;
// Archive only the portion evicted from the existing memory ring.
// UTF-16LE makes positions identical to the existing JavaScript cursor.
const DEFAULT_MAX_ARCHIVE_CHARS = 32 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_ARCHIVE_CHARS = 128 * 1024 * 1024;
function toIso(value) {
    return value === null || value === undefined
        ? null
        : new Date(value).toISOString();
}
function publicProcess(session) {
    return {
        processId: session.id,
        label: session.label,
        projectId: session.projectId,
        projectName: session.projectName,
        cwd: session.cwd,
        command: session.command,
        args: [...session.args],
        purpose: session.purpose,
        pid: session.pid,
        running: session.running,
        expectedPorts: [...session.expectedPorts],
        createdAt: toIso(session.createdAt),
        startedAt: toIso(session.startedAt),
        lastActivityAt: toIso(session.lastActivityAt),
        exitedAt: toIso(session.exitedAt),
        exitCode: session.exitCode,
        signal: session.signal,
        spawnError: session.spawnError,
        baseCursor: session.archive?.chars ? 0 : session.baseCursor,
        memoryBaseCursor: session.baseCursor,
        archivedChars: session.archive?.chars ?? 0,
        cursor: session.totalCursor,
        bufferedChars: session.buffer.length,
        droppedChars: session.droppedChars,
        ...(session.resultExpiresAt === undefined ? {} : { outputRetainedUntil: toIso(session.resultExpiresAt) }),
    };
}
function outputText(chunk) {
    return Buffer.isBuffer(chunk)
        ? chunk.toString("utf8")
        : String(chunk ?? "");
}
function normalizeChunk(stream, chunk) {
    const text = outputText(chunk);
    if (!text) {
        return "";
    }
    const prefix = stream === "stderr"
        ? "[stderr] "
        : "[stdout] ";
    return prefix + text;
}
function appendBoundedTail(state, text, maxChars) {
    if (!text)
        return;
    if (state.value.length + text.length > maxChars && state.droppedChars === 0)
        state.head = state.value.prefixWith(text, MAX_PREVIEW_HEAD_CHARS);
    state.droppedChars += state.value.append(text, maxChars).overflow;
}
export function previewOutput(value, maxChars, mode = "head_tail", head = "", priorChars = 0) {
    const total = priorChars + value.length;
    // If the saved head covers all evicted content, expose a virtual joined
    // view and copy only the requested range (including before-tail bytes).
    if (priorChars > 0 && head.length >= priorChars) {
        const tail = value, prefix = head.slice(0, priorChars), length = total;
        value = { length, slice: (start = 0, end = length) => {
                start = start < 0 ? Math.max(0, length + start) : Math.min(length, start);
                end = end < 0 ? Math.max(0, length + end) : Math.min(length, end);
                if (end <= start)
                    return "";
                return (start < prefix.length ? prefix.slice(start, Math.min(end, prefix.length)) : "") +
                    (end > prefix.length ? tail.slice(Math.max(0, start - prefix.length), end - prefix.length) : "");
            } };
        priorChars = 0;
    }
    if (priorChars === 0 && total <= maxChars)
        return { value: value.slice(), omittedChars: 0 };
    if (mode === "tail")
        return { value: value.slice(-maxChars), omittedChars: total - Math.min(maxChars, value.length) };
    const beginning = priorChars ? head : value;
    if (mode === "head") {
        const first = beginning.slice(0, maxChars);
        return { value: first, omittedChars: total - first.length };
    }
    const first = beginning.slice(0, Math.ceil(maxChars / 2));
    const tailCount = Math.min(Math.floor(maxChars / 2), value.length, total - first.length);
    const tail = tailCount > 0 ? value.slice(-tailCount) : "";
    return { value: first + "\n[... " + (total - first.length - tail.length) + " characters omitted; read retained output by cursor ...]\n" + tail,
        omittedChars: total - first.length - tail.length };
}
function boundedSnapshot(value, droppedChars, maxChars, stripAnsiCodes, mode, head = "") {
    const preview = previewOutput(value, maxChars, mode, head, droppedChars);
    return {
        value: stripAnsiCodes ? stripAnsi(preview.value) : preview.value,
        truncated: preview.omittedChars > 0,
        droppedChars: preview.omittedChars,
    };
}
function normalizeExpectedPorts(ports) {
    const normalized = [];
    for (const port of ports ?? []) {
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            throw new Error(`Geçersiz TCP portu: ${port}`);
        }
        if (!normalized.includes(port)) {
            normalized.push(port);
        }
    }
    return normalized;
}
function defaultProcessGroupExists(pid) {
    if (!Number.isInteger(pid) || pid <= 0) {
        return false;
    }
    try {
        process.kill(-pid, 0);
        return true;
    }
    catch (error) {
        if (error?.code === "ESRCH")
            return false;
        if (error?.code === "EPERM")
            return true;
        throw error;
    }
}
export function createProcessManager({ platform = process.platform, arch = process.arch, spawnImpl = nodeSpawn, killImpl = process.kill.bind(process), groupExistsImpl = defaultProcessGroupExists, ownershipAdapter = null, now = () => Date.now(), randomId = () => randomUUID().slice(0, 8), maxActiveProcesses = DEFAULT_MAX_ACTIVE_PROCESSES, maxRetainedProcesses = DEFAULT_MAX_RETAINED_PROCESSES, maxBufferChars = DEFAULT_MAX_BUFFER_CHARS, groupPollMs = DEFAULT_GROUP_POLL_MS, maxArchiveChars = DEFAULT_MAX_ARCHIVE_CHARS, maxTotalArchiveChars = DEFAULT_MAX_TOTAL_ARCHIVE_CHARS, archiveRoot, onEvent = null, } = {}) {
    const sessions = new Map();
    let pendingStarts = 0;
    let archiveChars = 0;
    let staleArchiveSweepDone = false;
    const sweepStaleWindowsArchives = () => {
        if (platform !== "win32" || !archiveRoot || staleArchiveSweepDone)
            return;
        staleArchiveSweepDone = true;
        try {
            for (const entry of fs.readdirSync(archiveRoot, { withFileTypes: true })) {
                if (!entry.isDirectory() || entry.isSymbolicLink() || !/^equinox-process-output-[a-zA-Z0-9_-]{6,30}$/u.test(entry.name))
                    continue;
                const directory = path.join(archiveRoot, entry.name);
                try {
                    const stat = fs.lstatSync(directory);
                    if (!stat.isDirectory() || stat.isSymbolicLink() || now() - stat.mtimeMs < 24 * 60 * 60_000)
                        continue;
                    const marker = path.join(directory, "owner");
                    const fd = fs.openSync(marker, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0));
                    let owner;
                    try {
                        const opened = fs.fstatSync(fd), markerStat = fs.lstatSync(marker);
                        if (!opened.isFile() || !markerStat.isFile() || markerStat.isSymbolicLink() ||
                            opened.nlink !== 1 || opened.size > 40 || opened.dev !== markerStat.dev || opened.ino !== markerStat.ino ||
                            path.relative(marker, fs.realpathSync(marker)) !== "")
                            continue;
                        const bytes = Buffer.alloc(41);
                        const size = fs.readSync(fd, bytes, 0, bytes.length, 0);
                        if (size !== opened.size || fs.fstatSync(fd).size !== opened.size)
                            continue;
                        owner = bytes.subarray(0, size).toString("utf8");
                    }
                    finally {
                        fs.closeSync(fd);
                    }
                    const match = owner.match(/^equinox-output:([1-9]\d{0,9})$/u);
                    if (!match)
                        continue;
                    try {
                        process.kill(Number(match[1]), 0);
                        continue;
                    }
                    catch (error) {
                        if (error.code !== "ESRCH")
                            continue;
                    }
                    const file = path.join(directory, "output"), info = fs.lstatSync(file);
                    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1)
                        continue;
                    if (fs.readdirSync(directory).sort().join(",") !== "output,owner")
                        continue;
                    fs.unlinkSync(file);
                    fs.unlinkSync(marker);
                    fs.rmdirSync(directory);
                }
                catch { /* stale files may already have been removed */ }
            }
        }
        catch { /* output capture remains available */ }
    };
    const pendingStartPromises = new Set();
    const processOwnership = (ownershipAdapter ?? createBackgroundProcessOwnershipAdapter({
        platform,
        arch,
        groupExists: groupExistsImpl,
        signalGroup: (pid, signal) => killImpl(-pid, signal),
    }));
    if (!Number.isInteger(groupPollMs) || groupPollMs < 1 || groupPollMs > 5000) {
        throw new Error("Process group poll interval is invalid.");
    }
    const emitEvent = (event) => {
        if (typeof onEvent !== "function") {
            return;
        }
        try {
            void Promise.resolve(onEvent(event)).catch(() => { });
        }
        catch { /* Observation hooks do not own process/session delivery. */ }
    };
    const disposeArchive = (session) => {
        const archive = session.archive;
        if (!archive)
            return;
        delete session.archive;
        archiveChars -= archive.chars;
        try {
            fs.closeSync(archive.fd);
        }
        catch { }
        if (archive.directory) {
            try {
                fs.unlinkSync(path.join(archive.directory, "output"));
            }
            catch { }
            try {
                fs.unlinkSync(path.join(archive.directory, "owner"));
            }
            catch { }
            try {
                fs.rmdirSync(archive.directory);
            }
            catch { }
        }
    };
    const spillOutput = (session, text) => {
        if (!text || session.archiveUnavailable)
            return;
        let archive = session.archive;
        // Once a prefix is missing we cannot pretend that later bytes are
        // contiguous. Retain the existing prefix and current memory tail.
        if ((archive?.chars ?? 0) !== session.baseCursor) {
            session.archiveUnavailable = true;
            return;
        }
        const count = Math.min(text.length, maxArchiveChars - (archive?.chars ?? 0), maxTotalArchiveChars - archiveChars);
        if (count <= 0) {
            session.archiveUnavailable = true;
            return;
        }
        try {
            if (!archive) {
                if (archiveRoot) {
                    fs.mkdirSync(archiveRoot, { recursive: true, mode: 0o700 });
                    const root = fs.lstatSync(archiveRoot);
                    if (!root.isDirectory() || root.isSymbolicLink() || path.relative(archiveRoot, fs.realpathSync(archiveRoot)) !== "")
                        throw new Error("Invalid private archive root.");
                    sweepStaleWindowsArchives();
                }
                const directory = fs.mkdtempSync(path.join(archiveRoot ?? os.tmpdir(), "equinox-process-output-"));
                try {
                    fs.chmodSync(directory, 0o700);
                    if (platform === "win32")
                        fs.writeFileSync(path.join(directory, "owner"), "equinox-output:" + process.pid, { flag: "wx", mode: 0o600 });
                    archive = { directory, fd: fs.openSync(path.join(directory, "output"), "wx+", 0o600), chars: 0 };
                    session.archive = archive;
                    // POSIX unlink keeps the open descriptor readable and guarantees
                    // kernel cleanup on crash. Windows keeps the private temp file
                    // until normal disposal (or OS temporary-file cleanup).
                    if (platform !== "win32") {
                        fs.unlinkSync(path.join(directory, "output"));
                        fs.rmdirSync(directory);
                        archive.directory = "";
                    }
                }
                catch (error) {
                    if (archive)
                        disposeArchive(session);
                    else
                        fs.rmSync(directory, { recursive: true, force: true });
                    throw error;
                }
            }
            const bytes = Buffer.from(text.slice(0, count), "utf16le");
            let written = 0;
            while (written < bytes.length) {
                const size = fs.writeSync(archive.fd, bytes, written, bytes.length - written, archive.chars * 2 + written);
                if (size <= 0)
                    throw new Error("Archive write made no progress.");
                written += size;
            }
            archive.chars += count;
            archiveChars += count;
            if (count < text.length)
                session.archiveUnavailable = true;
        }
        catch {
            session.archiveUnavailable = true;
        }
    };
    const readRaw = (session, cursor, maxChars) => {
        const prefix = session.archive?.chars ?? 0;
        let effective = Math.min(cursor, session.totalCursor);
        if (effective >= prefix && effective < session.baseCursor)
            effective = session.baseCursor;
        let chunk = "";
        if (effective < prefix && session.archive) {
            const bytes = Buffer.alloc(Math.min(maxChars, prefix - effective) * 2);
            let n = 0;
            while (n < bytes.length) {
                const got = fs.readSync(session.archive.fd, bytes, n, bytes.length - n, effective * 2 + n);
                if (!got)
                    throw new Error("Retained output archive could not be read.");
                n += got;
            }
            chunk = bytes.toString("utf16le");
        }
        const end = effective + chunk.length;
        if (end >= session.baseCursor && chunk.length < maxChars)
            chunk += session.buffer.slice(end - session.baseCursor, end - session.baseCursor + maxChars - chunk.length);
        return { effective, chunk, next: effective + chunk.length };
    };
    const removeSession = (session) => {
        if (session.resultExpiryTimer)
            clearTimeout(session.resultExpiryTimer);
        disposeArchive(session);
        sessions.delete(session.id);
    };
    const getSession = (processId) => {
        const session = sessions.get(processId);
        if (session?.resultExpiresAt !== undefined && session.resultExpiresAt <= now()) {
            removeSession(session);
            throw new Error("Retained terminal output has expired.");
        }
        if (!session) {
            throw new Error(`Yönetilen süreç bulunamadı: ${processId}`);
        }
        return session;
    };
    const notifyWaiters = (session) => {
        const waiters = [...session.waiters];
        session.waiters.clear();
        for (const waiter of waiters) {
            clearTimeout(waiter.timer);
            waiter.resolve();
        }
    };
    const appendOutput = (session, stream, chunk) => {
        const rawText = outputText(chunk);
        if (!rawText)
            return;
        const text = session.lastStream === stream ? rawText : normalizeChunk(stream, rawText);
        session.lastStream = stream;
        appendBoundedTail(stream === "stderr" ? session.stderrState : session.stdoutState, rawText, maxBufferChars);
        (stream === "stderr" ? session.stderrHash : session.stdoutHash).update(rawText, "utf16le");
        if (session.baseCursor === 0 && session.buffer.length + text.length > maxBufferChars)
            session.head = session.buffer.prefixWith(text, MAX_PREVIEW_HEAD_CHARS);
        const { overflow, evicted } = session.buffer.append(text, maxBufferChars, !session.archiveUnavailable);
        session.totalCursor += text.length;
        session.lastActivityAt = now();
        if (overflow > 0) {
            spillOutput(session, evicted);
            session.baseCursor += overflow;
            session.droppedChars = session.baseCursor - (session.archive?.chars ?? 0);
            if (session.droppedChars > 0 && !session.bufferDropNotified) {
                session.bufferDropNotified = true;
                emitEvent({
                    component: "process",
                    type: "process.log_truncated",
                    severity: "warn",
                    status: "degraded",
                    projectId: session.projectId,
                    correlationId: session.id,
                    message: "Managed process log buffer exceeded its limit; older output is being dropped.",
                    details: {
                        processId: session.id,
                        label: session.label,
                        droppedChars: session.droppedChars,
                    },
                });
            }
        }
        notifyWaiters(session);
    };
    const processGroupExists = async (session) => {
        if (processOwnership.kind === "job-object") {
            if (!session.ownedSet)
                return false;
            try {
                return Boolean(await processOwnership.ownedSetExists(session.ownedSet));
            }
            catch (error) {
                // A lost Job Object helper makes ownership and child completion
                // untrustworthy. Never report the gate's exit(0) as command success.
                session.spawnError ??= "Windows Job Object helper became unavailable before process completion.";
                appendOutput(session, "stderr", session.spawnError + "\n");
                if (!session.groupProbeErrorNotified) {
                    session.groupProbeErrorNotified = true;
                    emitEvent({
                        component: "process",
                        type: "process.group_probe_failed",
                        severity: "warn",
                        status: "degraded",
                        projectId: session.projectId,
                        correlationId: session.id,
                        message: "Windows Job Object liveness could not be queried; helper loss closes the Job and drains the owned tree.",
                        details: { processId: session.id, label: session.label, error: error instanceof Error ? error.message : String(error) },
                    });
                }
                return false;
            }
        }
        if (!Number.isInteger(session.pid))
            return false;
        try {
            return Boolean(groupExistsImpl(session.pid));
        }
        catch (error) {
            if (!session.groupProbeErrorNotified) {
                session.groupProbeErrorNotified = true;
                emitEvent({
                    component: "process",
                    type: "process.group_probe_failed",
                    severity: "warn",
                    status: "degraded",
                    projectId: session.projectId,
                    correlationId: session.id,
                    message: "Managed process group liveness could not be verified; ownership is being retained fail-closed.",
                    details: { processId: session.id, label: session.label, error: error instanceof Error ? error.message : String(error) },
                });
            }
            return true;
        }
    };
    const finalizeSession = (session, { code = null, signal = null } = {}) => {
        if (!session.running) {
            return;
        }
        if (session.groupMonitorTimer) {
            clearTimeout(session.groupMonitorTimer);
            session.groupMonitorTimer = null;
        }
        session.running = false;
        session.exitCode = session.spawnError && (!Number.isInteger(code) || code === 0)
            ? 125 : Number.isInteger(code) ? code : null;
        session.signal = signal === null || signal === undefined
            ? null
            : String(signal);
        session.exitedAt = now();
        session.lastActivityAt = session.exitedAt;
        notifyWaiters(session);
        session.resolveExit?.();
        if (session.ownedSet && typeof processOwnership.closeOwnedSet === "function") {
            const ownedSet = session.ownedSet;
            session.ownedSet = null;
            void Promise.resolve(processOwnership.closeOwnedSet(ownedSet)).catch(() => { });
        }
        const failed = Boolean(session.spawnError ||
            (session.purpose === "background" &&
                !session.stopRequested &&
                ((session.exitCode !== null && session.exitCode !== 0) ||
                    session.signal)));
        emitEvent({
            component: "process",
            type: failed ? "process.crashed" : "process.exited",
            severity: failed ? "error" : "info",
            status: failed ? "failed" : "completed",
            projectId: session.projectId,
            correlationId: session.id,
            message: failed
                ? "Managed background process ended unexpectedly."
                : "Managed background process ended.",
            details: {
                processId: session.id,
                label: session.label,
                exitCode: session.exitCode,
                signal: session.signal,
                stopRequested: session.stopRequested,
                expectedPorts: session.expectedPorts,
                spawnError: session.spawnError,
            },
        });
    };
    const scheduleGroupMonitor = (session) => {
        if (!session.running || !session.leaderExited || session.groupMonitorTimer) {
            return;
        }
        session.groupMonitorTimer = setTimeout(() => {
            session.groupMonitorTimer = null;
            if (!session.running || !session.leaderExited)
                return;
            void (async () => {
                if (await processGroupExists(session)) {
                    scheduleGroupMonitor(session);
                    return;
                }
                if (!session.leaderClosed)
                    return;
                finalizeSession(session, { code: session.leaderExitCode, signal: session.leaderSignal });
            })();
        }, groupPollMs);
        session.groupMonitorTimer.unref?.();
    };
    const pruneRetainedProcesses = () => {
        if (sessions.size < maxRetainedProcesses) {
            return;
        }
        const removable = [...sessions.values()]
            .filter((session) => !session.running)
            .sort((a, b) => (a.exitedAt ?? 0) - (b.exitedAt ?? 0));
        while (sessions.size >= maxRetainedProcesses &&
            removable.length > 0) {
            removeSession(removable.shift());
        }
    };
    const waitForData = async (session, cursor, waitMs) => {
        if (waitMs <= 0 ||
            session.totalCursor > cursor ||
            !session.running) {
            return;
        }
        await new Promise((resolve) => {
            const waiter = {
                resolve,
                timer: setTimeout(() => {
                    session.waiters.delete(waiter);
                    resolve();
                }, waitMs),
            };
            session.waiters.add(waiter);
        });
    };
    const assertProcessCapacity = () => {
        const activeCount = [...sessions.values()].filter(session => session.running).length;
        if (activeCount + pendingStarts >= maxActiveProcesses) {
            throw new Error(`Aynı anda en fazla ${maxActiveProcesses} yönetilen süreç açık olabilir.`);
        }
    };
    const startReserved = async ({ projectId, projectName, cwd, command, args = [], purpose = "background", env = process.env, label, expectedPorts = [], }) => {
        if (typeof command !== "string" || !command.trim()) {
            throw new Error("Başlatılacak komut gerekli.");
        }
        if (!Array.isArray(args) ||
            args.some((item) => typeof item !== "string")) {
            throw new Error("Süreç argümanları metin dizisi olmalı.");
        }
        if (!["background", "terminal_exec"].includes(purpose)) {
            throw new Error("Süreç amacı geçersiz.");
        }
        assertProcessOwnershipImplemented(processOwnership, "background process execution");
        pruneRetainedProcesses();
        const id = `proc-${randomId()}`;
        const createdAt = now();
        const ports = normalizeExpectedPorts(expectedPorts);
        const baseEnv = {
            ...env,
            PAGER: "cat",
            GIT_PAGER: "cat",
            GIT_TERMINAL_PROMPT: "0",
            NO_COLOR: env.NO_COLOR ?? "1",
        };
        let child;
        let ownedSet = null;
        let spawnCommand = command;
        let spawnArgs = args;
        let spawnEnv = baseEnv;
        let stdinMode = "ignore";
        if (processOwnership.kind === "job-object") {
            ownedSet = await processOwnership.createOwnedSet();
            const spec = processOwnership.spawnSpec(command, args, baseEnv);
            spawnCommand = spec.command;
            spawnArgs = [...spec.args];
            spawnEnv = { ...spec.env };
            stdinMode = spec.stdin === "ignore" ? "ignore" : "pipe";
        }
        try {
            child = spawnImpl(spawnCommand, spawnArgs, {
                cwd,
                env: spawnEnv,
                detached: processOwnership.detached,
                shell: false,
                stdio: [stdinMode, "pipe", "pipe"],
                ...(processOwnership.kind === "job-object" ? { windowsHide: true } : {}),
            });
            if (processOwnership.kind === "job-object") {
                await processOwnership.attachAndRelease(ownedSet, child);
            }
        }
        catch (error) {
            try {
                child?.kill?.();
            }
            catch { }
            try {
                await processOwnership.closeOwnedSet?.(ownedSet);
            }
            catch { }
            throw new Error(`Süreç başlatılamadı: ${error instanceof Error ? error.message : String(error)}`);
        }
        const session = {
            id,
            label: label || `${projectId}:${command.split("/").at(-1)}`,
            projectId,
            projectName,
            cwd,
            command,
            args: [...args],
            purpose,
            expectedPorts: ports,
            pid: Number.isInteger(child.pid) ? child.pid : null,
            child,
            ownedSet,
            running: true,
            createdAt,
            startedAt: createdAt,
            lastActivityAt: createdAt,
            exitedAt: null,
            exitCode: null,
            signal: null,
            spawnError: null,
            buffer: new RetainedText(),
            head: "",
            stdoutHash: createHash("sha256"), stderrHash: createHash("sha256"),
            baseCursor: 0,
            totalCursor: 0,
            droppedChars: 0,
            stdoutState: { value: new RetainedText(), droppedChars: 0 },
            stderrState: { value: new RetainedText(), droppedChars: 0 },
            bufferDropNotified: false,
            stopRequested: false,
            waiters: new Set(),
            exitPromise: null,
            resolveExit: null,
            leaderExited: false,
            leaderClosed: false,
            leaderExitCode: null,
            leaderSignal: null,
            groupMonitorTimer: null,
            groupProbeErrorNotified: false,
        };
        session.exitPromise = new Promise((resolve) => {
            session.resolveExit = resolve;
        });
        sessions.set(id, session);
        emitEvent({
            component: "process",
            type: "process.started",
            severity: "info",
            status: "running",
            projectId: session.projectId,
            correlationId: session.id,
            message: "Managed background process started.",
            details: {
                processId: session.id,
                label: session.label,
                command: session.command,
                purpose: session.purpose,
                argumentCount: session.args.length,
                pid: session.pid,
                expectedPorts: session.expectedPorts,
            },
        });
        const stdoutDecoder = new StringDecoder("utf8"), stderrDecoder = new StringDecoder("utf8");
        child.stdout?.on("data", chunk => appendOutput(session, "stdout", Buffer.isBuffer(chunk) ? stdoutDecoder.write(chunk) : String(chunk)));
        child.stderr?.on("data", chunk => appendOutput(session, "stderr", Buffer.isBuffer(chunk) ? stderrDecoder.write(chunk) : String(chunk)));
        child.stdout?.once("end", () => appendOutput(session, "stdout", stdoutDecoder.end()));
        child.stderr?.once("end", () => appendOutput(session, "stderr", stderrDecoder.end()));
        child.once("error", (error) => {
            session.spawnError = error instanceof Error
                ? error.message
                : String(error);
            appendOutput(session, "stderr", `Süreç hatası: ${session.spawnError}\n`);
            if (!Number.isInteger(child.pid)) {
                finalizeSession(session, {
                    code: null,
                    signal: "spawn_error",
                });
            }
        });
        child.once("exit", (code, signal) => {
            void (async () => {
                session.leaderExited = true;
                session.leaderExitCode = Number.isInteger(code) ? code : null;
                session.leaderSignal = signal === null || signal === undefined
                    ? null
                    : String(signal);
                if (await processGroupExists(session)) {
                    session.lastActivityAt = now();
                    notifyWaiters(session);
                    emitEvent({
                        component: "process",
                        type: "process.leader_exited",
                        severity: "info",
                        status: "running",
                        projectId: session.projectId,
                        correlationId: session.id,
                        message: "Managed process leader exited while descendants remain in the owned process group.",
                        details: {
                            processId: session.id,
                            label: session.label,
                            exitCode: session.leaderExitCode,
                            signal: session.leaderSignal,
                            stopRequested: session.stopRequested,
                        },
                    });
                    scheduleGroupMonitor(session);
                    return;
                }
                if (session.leaderClosed) {
                    finalizeSession(session, { code, signal });
                }
                else {
                    session.lastActivityAt = now();
                    notifyWaiters(session);
                }
            })().catch((error) => {
                session.spawnError = error instanceof Error ? error.message : String(error);
                finalizeSession(session, { code, signal });
            });
        });
        child.once("close", (code, signal) => {
            void (async () => {
                session.leaderClosed = true;
                if (!session.leaderExited) {
                    session.leaderExited = true;
                    session.leaderExitCode = Number.isInteger(code) ? code : null;
                    session.leaderSignal = signal === null || signal === undefined ? null : String(signal);
                }
                if (!session.running)
                    return;
                if (await processGroupExists(session)) {
                    scheduleGroupMonitor(session);
                    return;
                }
                finalizeSession(session, {
                    code: session.leaderExitCode,
                    signal: session.leaderSignal,
                });
            })().catch((error) => {
                session.spawnError = error instanceof Error ? error.message : String(error);
                finalizeSession(session, { code, signal });
            });
        });
        return publicProcess(session);
    };
    const start = async (options) => {
        assertProcessCapacity();
        pendingStarts++;
        const startup = startReserved(options);
        pendingStartPromises.add(startup);
        try {
            return await startup;
        }
        finally {
            pendingStartPromises.delete(startup);
            pendingStarts--;
        }
    };
    const waitForPendingStarts = async () => { await Promise.allSettled([...pendingStartPromises]); };
    const list = () => [...sessions.values()]
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(publicProcess);
    const readLogs = async ({ processId, cursor, maxChars = DEFAULT_READ_MAX_CHARS, stripAnsiCodes = true, waitMs = 0, }) => {
        const session = getSession(processId);
        const requestedCursor = cursor ?? (session.archive?.chars ? 0 : session.baseCursor);
        // Clamp a cursor ahead of this process before waiting, so newly arriving
        // output isn't skipped. Explicitly tell the caller about the correction.
        const readCursor = Math.min(requestedCursor, session.totalCursor);
        await waitForData(session, readCursor, waitMs);
        const { effective, chunk, next } = readRaw(session, readCursor, maxChars);
        return {
            process: publicProcess(session), requestedCursor, effectiveCursor: effective,
            ...(readCursor < requestedCursor ? { cursorWasClamped: true } : {}),
            cursorWasDropped: effective > readCursor, nextCursor: next,
            hasMore: next < session.totalCursor, output: stripAnsiCodes ? stripAnsi(chunk) : chunk,
        };
    };
    // Quick commands normally disappear immediately. Keep only explicitly requested
    // or response-truncated completed commands in the existing in-memory buffer.
    const retainCompletedOutput = (processId) => {
        const session = getSession(processId);
        if (session.running || session.purpose !== "terminal_exec")
            throw new Error("Only completed terminal results may be retained.");
        const retained = [...sessions.values()].filter(item => item.resultExpiresAt !== undefined && item.id !== session.id)
            .sort((a, b) => a.resultExpiresAt - b.resultExpiresAt);
        while (retained.length >= MAX_COMPLETED_RESULTS)
            removeSession(retained.shift());
        if (session.resultExpiryTimer)
            clearTimeout(session.resultExpiryTimer);
        session.resultExpiresAt = now() + COMPLETED_RESULT_TTL_MS;
        session.resultExpiryTimer = setTimeout(() => {
            if (sessions.get(session.id) === session)
                removeSession(session);
        }, COMPLETED_RESULT_TTL_MS);
        session.resultExpiryTimer.unref?.();
        return { processId: session.id, baseCursor: session.archive?.chars ? 0 : session.baseCursor, nextCursor: session.totalCursor,
            bufferedChars: session.buffer.length, archivedChars: session.archive?.chars ?? 0, droppedChars: session.droppedChars,
            retainedUntil: toIso(session.resultExpiresAt), retention: "temporary memory/disk; expires, evicts at capacity, or clears on runtime restart" };
    };
    const searchLogs = async ({ processId, cursor, maxChars = 8000, stripAnsiCodes = true, waitMs = 0, query, maxMatches = 20 }) => {
        const session = getSession(processId);
        const requestedCursor = cursor ?? (session.archive?.chars ? 0 : session.baseCursor);
        const readCursor = Math.min(requestedCursor, session.totalCursor);
        await waitForData(session, readCursor, waitMs);
        let position = readCursor, remaining = maxChars, skipped = false, effectiveCursor = readCursor;
        const matches = [];
        // Search pages instead of loading the entire disk archive. A bounded
        // overlap preserves literal matches at page boundaries, including
        // very long lines; returned cursor ranges refer to raw output.
        let carry = "", carryStart = position;
        while (position < session.totalCursor && matches.length < maxMatches && remaining > 0) {
            const part = readRaw(session, position, 64 * 1024);
            if (part.effective > position) {
                if (position === readCursor)
                    effectiveCursor = part.effective;
                skipped = true;
                carry = "";
                carryStart = part.effective;
            }
            if (!part.chunk.length)
                break;
            const raw = carry + part.chunk;
            const start = carry.length ? carryStart : part.effective;
            const final = part.next >= session.totalCursor ||
                (part.next === (session.archive?.chars ?? 0) && part.next < session.baseCursor);
            let offset = 0;
            while (offset < raw.length && matches.length < maxMatches && remaining > 0) {
                const newline = raw.indexOf("\n", offset);
                let end = newline < 0 ? raw.length : newline + 1;
                if (newline < 0 && !final) {
                    if (raw.length - offset <= 4096) {
                        break;
                    }
                    end = raw.length - Math.max(query.length + 1024, 2048);
                }
                const extendedEnd = newline < 0 && !final ? raw.length : end;
                const source = raw.slice(offset, extendedEnd);
                const line = stripAnsiCodes ? stripAnsi(source) : source;
                // Only a long line spanning a page needs a separately normalized
                // consumed prefix. Ordinary complete lines already have that text.
                const consumed = stripAnsiCodes ? (extendedEnd === end ? line.length : stripAnsi(raw.slice(offset, end)).length) : end - offset;
                const match = line.indexOf(query);
                if (match >= 0 && match < consumed) {
                    const cap = Math.min(1000, remaining);
                    const from = Math.max(0, Math.min(match - Math.floor(cap / 4), line.length - cap));
                    const preview = line.slice(from, from + cap);
                    matches.push({ cursor: start + offset, endCursor: start + end, text: preview, textTruncated: from > 0 || from + preview.length < line.length || newline < 0 && !final });
                    remaining -= preview.length;
                }
                offset = end;
            }
            if (matches.length >= maxMatches || remaining <= 0) {
                position = start + offset;
                break;
            }
            carry = raw.slice(offset);
            carryStart = start + offset;
            position = part.next;
        }
        return { process: publicProcess(session), requestedCursor, effectiveCursor,
            ...(readCursor < requestedCursor ? { cursorWasClamped: true } : {}),
            cursorWasDropped: skipped, nextCursor: position, hasMore: position < session.totalCursor, query, matches };
    };
    const waitForExit = async ({ processId, waitMs = 0 }) => {
        const session = getSession(processId);
        if (!Number.isInteger(waitMs) || waitMs < 0) {
            throw new Error("Süreç bekleme süresi geçersiz.");
        }
        if (session.running && waitMs > 0) {
            let timer;
            try {
                await Promise.race([session.exitPromise, new Promise(resolve => { timer = setTimeout(resolve, waitMs); })]);
            }
            finally {
                if (timer)
                    clearTimeout(timer);
            }
        }
        return publicProcess(session);
    };
    // An explicit retained baseline is optional. A contiguous changed span
    // is cheap to compute, and includes any unchanged text between multiple
    // edits. Never invent a diff from a stream whose beginning is unavailable.
    const compareOutput = ({ processId, baselineProcessId, maxChars = 8000 }) => {
        const current = getSession(processId);
        const baseline = sessions.get(baselineProcessId);
        if (!baseline || baseline.running || current.running || baseline.resultExpiresAt !== undefined && baseline.resultExpiresAt <= now())
            return { available: false, reason: "Retained completed baseline unavailable." };
        if ([current.stdoutState, current.stderrState, baseline.stdoutState, baseline.stderrState].some(state => state.droppedChars > 0))
            return { available: false, reason: "A complete individual stream is unavailable for comparison; chronological retained output remains readable by cursor." };
        const span = (before, after) => {
            let start = 0, end = 0;
            const shared = Math.min(before.length, after.length);
            while (start < shared && before.charCodeAt(start) === after.charCodeAt(start))
                start++;
            while (end < shared - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end))
                end++;
            const removed = before.slice(start, before.length - end), added = after.slice(start, after.length - end);
            const oldPreview = previewOutput(removed, maxChars), newPreview = previewOutput(added, maxChars);
            return { unchanged: removed.length === 0 && added.length === 0, startCursor: start, unchangedSuffixChars: end,
                removedChars: removed.length, addedChars: added.length, removed: oldPreview.value, added: newPreview.value,
                removedOmittedChars: oldPreview.omittedChars, addedOmittedChars: newPreview.omittedChars };
        };
        return { available: true, baselineProcessId, baselineExitCode: baseline.exitCode, exitCode: current.exitCode,
            stdout: span(baseline.stdoutState.value.slice(), current.stdoutState.value.slice()),
            stderr: span(baseline.stderrState.value.slice(), current.stderrState.value.slice()) };
    };
    const snapshotOutput = ({ processId, maxChars = DEFAULT_READ_MAX_CHARS, stripAnsiCodes = true, preview = "head_tail", }) => {
        const session = getSession(processId);
        if (!Number.isInteger(maxChars) || maxChars < 1) {
            throw new Error("Süreç çıktı sınırı geçersiz.");
        }
        const stdout = boundedSnapshot(session.stdoutState.value, session.stdoutState.droppedChars, maxChars, stripAnsiCodes, preview, session.stdoutState.head);
        const stderr = boundedSnapshot(session.stderrState.value, session.stderrState.droppedChars, maxChars, stripAnsiCodes, preview, session.stderrState.head);
        const combined = boundedSnapshot(session.buffer, session.baseCursor, maxChars, stripAnsiCodes, preview, session.head);
        return {
            process: publicProcess(session),
            nextCursor: session.totalCursor,
            outputHash: createHash("sha256").update(JSON.stringify([session.stdoutHash.copy().digest("hex"),
                session.stderrHash.copy().digest("hex"), session.exitCode, session.signal, Boolean(session.spawnError)])).digest("hex"),
            stdout: stdout.value,
            stderr: stderr.value,
            combinedOutput: combined.value,
            stdoutTruncated: stdout.truncated,
            stderrTruncated: stderr.truncated,
            combinedOutputTruncated: combined.truncated,
            stdoutDroppedChars: stdout.droppedChars,
            stderrDroppedChars: stderr.droppedChars,
            combinedOutputDroppedChars: combined.droppedChars,
        };
    };
    const sendSignal = async (session, signal) => {
        if (!session.running) {
            return;
        }
        let groupError = null;
        const ownershipTarget = processOwnership.kind === "job-object" ? session.ownedSet : session.pid;
        if (ownershipTarget) {
            try {
                await processOwnership.signalOwnedSet(ownershipTarget, signal);
                return;
            }
            catch (error) {
                groupError = error;
            }
        }
        if (session.leaderExited) {
            if (!(await processGroupExists(session))) {
                finalizeSession(session, {
                    code: session.leaderExitCode,
                    signal: session.leaderSignal,
                });
                return;
            }
            throw new Error(`Süreç grubuna sinyal gönderilemedi: ${groupError instanceof Error ? groupError.message : String(groupError ?? "bilinmeyen hata")}`);
        }
        try {
            session.child.kill(signal);
        }
        catch (error) {
            const first = groupError instanceof Error
                ? groupError.message
                : groupError
                    ? String(groupError)
                    : "yok";
            throw new Error(`Süreç sinyali gönderilemedi. Grup hatası: ${first}. Çocuk hatası: ${error instanceof Error ? error.message : String(error)}`);
        }
    };
    const stop = async ({ processId, force = false, timeoutMs = 2500, remove = false, }) => {
        const session = getSession(processId);
        if (session.running) {
            session.stopRequested = true;
            emitEvent({
                component: "process",
                type: "process.stop_requested",
                severity: "info",
                status: "stopping",
                projectId: session.projectId,
                correlationId: session.id,
                message: "Stop requested for managed background process.",
                details: {
                    processId: session.id,
                    label: session.label,
                    force,
                },
            });
            await sendSignal(session, force ? "SIGKILL" : "SIGTERM");
            const waitForExit = async (ms) => {
                let timer;
                try {
                    await Promise.race([session.exitPromise, new Promise(resolve => { timer = setTimeout(resolve, ms); timer.unref?.(); })]);
                }
                finally {
                    if (timer)
                        clearTimeout(timer);
                }
            };
            await waitForExit(timeoutMs);
            if (session.running && !force) {
                await sendSignal(session, "SIGKILL");
                await waitForExit(700);
            }
        }
        const result = publicProcess(session);
        if (remove && !session.running) {
            removeSession(session);
        }
        return result;
    };
    const findByPort = (port) => [...sessions.values()]
        .filter((session) => session.expectedPorts.includes(port))
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(publicProcess);
    const shutdown = async () => {
        await waitForPendingStarts();
        const running = [...sessions.values()].filter((session) => session.running);
        await Promise.allSettled([
            ...running.map((session) => stop({
                processId: session.id,
                force: false,
                timeoutMs: 1000,
                remove: false,
            })),
        ]);
        for (const session of sessions.values())
            disposeArchive(session);
    };
    return Object.freeze({
        start,
        waitForPendingStarts,
        list,
        readLogs,
        searchLogs,
        retainCompletedOutput,
        waitForExit,
        snapshotOutput,
        compareOutput,
        stop,
        findByPort,
        shutdown,
    });
}
export async function probeTcpPort({ host = "127.0.0.1", port, timeoutMs = 1000, createConnectionImpl = createConnection, } = {}) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`Geçersiz TCP portu: ${port}`);
    }
    const startedAt = Date.now();
    return new Promise((resolve) => {
        let settled = false;
        let timer = null;
        const socket = createConnectionImpl({ host, port });
        const finish = (listening, error = null) => {
            if (settled) {
                return;
            }
            settled = true;
            if (timer !== null) {
                clearTimeout(timer);
            }
            socket.destroy?.();
            resolve({
                host,
                port,
                listening,
                latencyMs: Date.now() - startedAt,
                error: error === null
                    ? null
                    : error instanceof Error
                        ? error.message
                        : String(error),
            });
        };
        timer = setTimeout(() => {
            finish(false, new Error("Bağlantı zaman aşımına uğradı."));
        }, timeoutMs);
        socket.once("connect", () => finish(true));
        socket.once("error", (error) => finish(false, error));
    });
}
export function parseLsofFieldOutput(output) {
    const records = [];
    let current = null;
    const flush = () => {
        if (current) {
            records.push(current);
            current = null;
        }
    };
    for (const line of String(output ?? "").split("\n")) {
        if (!line) {
            continue;
        }
        const type = line[0];
        const value = line.slice(1);
        if (type === "p") {
            flush();
            current = {
                pid: /^\d+$/u.test(value)
                    ? Number.parseInt(value, 10)
                    : null,
                command: "",
                endpoint: "",
            };
        }
        else if (type === "c" && current) {
            current.command = value;
        }
        else if (type === "n" && current) {
            current.endpoint = value;
        }
    }
    flush();
    return records;
}
export const __test = Object.freeze({
    stripAnsi,
    normalizeChunk,
    normalizeExpectedPorts,
});
