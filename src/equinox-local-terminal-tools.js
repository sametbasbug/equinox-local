import fs from "node:fs/promises";
import { TERMINAL_KEYS } from "./terminal-manager.js";
import { buildGenericExecutionEnvironment } from "./equinox-local-generic-execution.js";
import { equinoxLocalFiniteShell, equinoxLocalInteractiveShells } from "./equinox-local-platform.js";
import { lstatSync } from "node:fs";
export function registerTerminalTools({ platform = process.platform, arch = process.arch, registerTextTool, z, terminalManager, processManager, agentAccess, assertStartAllowed = () => { }, safeResolve, fsImpl = fs, getActiveProjectId, getActiveProjectName, getActiveProjectRoot, runtimeEnv = process.env, powerShell7StatFile = lstatSync, buildGenericExecutionEnvironmentImpl = buildGenericExecutionEnvironment, now = () => Date.now(), recordEvent = null, onPromoted = () => { }, textResult, errorResult, } = {}) {
    const finiteShell = equinoxLocalFiniteShell({ platform, arch, env: runtimeEnv });
    const finiteShellNames = platform === "win32" ? ["powershell", "pwsh", "cmd"] : ["zsh"];
    const finiteDefaultShell = platform === "win32" ? "powershell" : "zsh";
    const windowsShellGuide = platform === "win32"
        ? " Windows powershell = varsayılan 5.1, pwsh = isteğe bağlı kurulu PowerShell 7, cmd = sonlu native/CMD komutları için doğrudan CMD yolu (PowerShell sözdizimi kabul etmez). Windows PowerShell 5.1 altında native EXE komutu çalışmazsa aynı hatalı çağrıyı tekrar etme; native CMD sözdiziminde shell: cmd seç veya bağımsız EXE için process_start + process_wait + process_logs kullan. PS5 içindeki '&' çağrısı henüz düzeltilmedi; kullanıcı masaüstünde görünür konsol penceresi açılmamalıdır."
        : "";
    const interactiveShells = equinoxLocalInteractiveShells({ platform, arch, env: runtimeEnv, statFile: powerShell7StatFile });
    const interactiveShellNames = Object.keys(interactiveShells.shells);
    if (interactiveShellNames.length === 0)
        throw new Error("No interactive shell is configured for this platform.");
    const terminalJsonResult = (value) => textResult(JSON.stringify(value));
    // A compact successful receipt keeps the actual stdout/stderr, recovery ID
    // and cursor, but omits the redundant interleaved copy and empty flags.
    // Full stream diagnostics remain available explicitly; compact failures retain stderr, exit and error evidence without duplicate combined text.
    const execJsonResult = (value, detail) => {
        if (detail === "full")
            return terminalJsonResult(value);
        const compact = { ...value };
        delete compact.combinedOutput;
        if (compact.combinedOutputTruncated !== true)
            delete compact.combinedOutputTruncated;
        if (compact.combinedOutputDroppedChars === 0)
            delete compact.combinedOutputDroppedChars;
        for (const key of ["stdoutTruncated", "stderrTruncated", "stdoutDroppedChars", "stderrDroppedChars", "signal", "spawnError", "stderr"])
            if (compact[key] === false || compact[key] === 0 || compact[key] === null || compact[key] === "")
                delete compact[key];
        if (compact.process && typeof compact.process === "object") {
            const row = compact.process;
            compact.process = Object.fromEntries(["processId", "pid", "running", "exitCode", "cursor", "baseCursor", "droppedChars", "outputRetainedUntil"].filter(key => row[key] !== undefined).map(key => [key, row[key]]));
        }
        return terminalJsonResult(compact);
    };
    // Fit the actual escaped JSON before the generic transport can clip it.
    // Snapshot truncation metadata then describes the real returned preview.
    const transportSnapshot = (processId, maxChars, preview, detail) => {
        let cap = maxChars;
        for (;;) {
            const result = processManager.snapshotOutput({ processId, maxChars: cap, stripAnsiCodes: true, preview });
            const sized = { ...result };
            if (detail !== "full")
                delete sized.combinedOutput;
            if (JSON.stringify(sized).length <= 950_000 || cap <= 1)
                return result;
            cap = Math.max(1, Math.floor(cap * 0.8));
        }
    };
    const recordTerminalExecEvent = async (projectId, state, snapshot, durationMs) => {
        if (typeof recordEvent !== "function")
            return;
        await Promise.resolve(recordEvent({
            component: "terminal",
            type: state === "running"
                ? "terminal.exec_promoted"
                : "terminal.exec_completed",
            severity: "info",
            status: state === "running" ? "running" : "completed",
            projectId,
            message: state === "running"
                ? "Terminal command continues as a managed process."
                : "Terminal command completed.",
            details: {
                durationMs,
                exitCode: snapshot.process.exitCode,
                signal: snapshot.process.signal,
                promoted: state === "running",
                stdoutTruncated: snapshot.stdoutTruncated,
                stderrTruncated: snapshot.stderrTruncated,
                combinedOutputTruncated: snapshot.combinedOutputTruncated,
            },
        })).catch(() => { });
    };
    registerTextTool("terminal_exec", {
        description: `Seçilen proje içinde sonlu komutu managed process olarak çalıştırır. Varsayılan: ${finiteShell.command}. Kabuklar: ${finiteShellNames.join(", ")}. ${windowsShellGuide} Use this for general local file and document work with installed commands/libraries; project and cwd identify directories, not a document. Etkileşimli TTY için terminal_start kullan. Independent commands may run concurrently; sequence commands that touch the same mutable files or Git state. Use process_wait/process_logs rather than repeating an uncertain delivery. Truncated or explicitly retained completed output is available through process_logs using outputRef.processId; use a literal query to find relevant lines without rerunning the command.`,
        inputSchema: {
            command: z.string().min(1).max(20_000),
            shell: z.enum(finiteShellNames).default(finiteDefaultShell).describe(platform === "win32" ? "Windows: powershell (5.1, default), optional pwsh (PowerShell 7), or cmd (native CMD syntax; finite only)." : "macOS: zsh (default)."),
            cwd: z.string().default(".").describe("Proje köküne göre göreli başlangıç klasörü"),
            wait_ms: z.number().int().min(0).max(120_000).default(30_000)
                .describe("Bu çağrıda tamamlanma için beklenecek süre. Süre dolarsa komut öldürülmez; managed process olarak devam eder."),
            max_output_chars: z.number().int().min(1_000).max(500_000).default(8000).describe("Requested preview characters per stream; the escaped receipt has a separate 950k character transport ceiling."),
            retain_output: z.boolean().default(false).describe("Retain completed output by process ID even if the preview fits. Truncated output is retained automatically."),
            output_mode: z.enum(["head_tail", "head", "tail"]).default("head_tail").describe("Preview both ends by default, or request only the beginning or end. Use process_logs to recover omitted output."),
            compare_to_process_id: z.string().min(1).max(80).optional().describe("Execute normally and return changed contiguous spans against a completed retained baseline. If the baseline or complete streams are unavailable, return the normal preview instead."),
            if_output_hash: z.string().regex(/^[a-f0-9]{64}$/u).optional().describe("Execute normally; if the completed successful output and exit status match a previous outputHash, return only an unchanged receipt. Never skip command execution."),
            detail: z.enum(["compact", "full"]).default("compact").describe("Compact receipts omit duplicate stream output and routine metadata; full includes interleaved and separate previews."),
        },
        annotations: {
            title: "Terminal komutu çalıştır",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ command, shell = finiteDefaultShell, cwd, wait_ms, max_output_chars, retain_output, output_mode = "head_tail", if_output_hash, compare_to_process_id, detail = "compact" }) => {
        try {
            if (!agentAccess.terminal) {
                throw new Error("Terminal erişimi Control Center'da kapalı.");
            }
            const resolvedCwd = await safeResolve(cwd);
            const stats = await fsImpl.stat(resolvedCwd).catch((error) => {
                if (error?.code === "ENOENT")
                    throw new Error("Terminal starting directory does not exist. Set project to an accessible directory or configured project and cwd to an existing directory relative to it. No command was started.");
                throw error;
            });
            if (!stats.isDirectory()) {
                throw new Error("Terminal starting path must be a directory, not a document/file. Set cwd to its containing directory and reference the file in command. No command was started.");
            }
            const projectId = getActiveProjectId();
            const projectName = getActiveProjectName();
            const selectedFiniteShell = equinoxLocalFiniteShell({ platform, arch, env: runtimeEnv, shell, statFile: powerShell7StatFile });
            const processArgs = selectedFiniteShell.argsFor(command);
            const executionEnv = {
                ...buildGenericExecutionEnvironmentImpl({
                    runtimeEnv,
                    projectId,
                    projectRoot: getActiveProjectRoot(),
                    platform,
                    arch,
                }),
                PAGER: "cat",
                GIT_PAGER: "cat",
                GIT_TERMINAL_PROMPT: "0",
                NO_COLOR: "1",
            };
            const startedAt = now();
            assertStartAllowed();
            const processInfo = await processManager.start({
                projectId,
                projectName,
                cwd: resolvedCwd,
                command: selectedFiniteShell.command,
                args: processArgs,
                purpose: "terminal_exec",
                env: executionEnv,
                label: `${projectId}:terminal-exec`,
                expectedPorts: [],
            });
            await processManager.waitForExit({
                processId: processInfo.processId,
                waitMs: wait_ms,
            });
            const snapshot = transportSnapshot(processInfo.processId, max_output_chars, output_mode, detail);
            const running = snapshot.process.running;
            const durationMs = Math.max(0, now() - startedAt);
            await recordTerminalExecEvent(projectId, running ? "running" : "completed", snapshot, durationMs);
            if (running) {
                // Presentation metadata only; cannot fail the admitted terminal run.
                try {
                    onPromoted(snapshot.process.processId);
                }
                catch { /* exact ownership may be unavailable */ }
                return execJsonResult({
                    ok: true,
                    completed: false,
                    promoted: true,
                    message: "Terminal komutu hâlâ çalışıyor; aynı managed process öldürülmeden devam ediyor.",
                    projectId,
                    projectName,
                    initialCwd: resolvedCwd,
                    processId: snapshot.process.processId,
                    process: snapshot.process,
                    nextCursor: snapshot.nextCursor,
                    stdout: snapshot.stdout,
                    stderr: snapshot.stderr,
                    combinedOutput: snapshot.combinedOutput,
                    stdoutTruncated: snapshot.stdoutTruncated,
                    stderrTruncated: snapshot.stderrTruncated,
                    combinedOutputTruncated: snapshot.combinedOutputTruncated,
                    stdoutDroppedChars: snapshot.stdoutDroppedChars,
                    stderrDroppedChars: snapshot.stderrDroppedChars,
                    combinedOutputDroppedChars: snapshot.combinedOutputDroppedChars,
                    next: "Sonlu iş için process_wait ile tamamlanmayı bekle; akış çıktısı için process_logs kullan, gerekirse process_stop ile durdur.",
                }, detail);
            }
            const unchanged = Boolean(if_output_hash && snapshot.outputHash === if_output_hash && !snapshot.process.spawnError && snapshot.process.exitCode === 0);
            let comparison;
            if (compare_to_process_id && !unchanged && snapshot.process.exitCode === 0 && processManager.compareOutput) {
                let cap = max_output_chars;
                for (;;) {
                    comparison = processManager.compareOutput({ processId: snapshot.process.processId, baselineProcessId: compare_to_process_id, maxChars: cap });
                    if (JSON.stringify(comparison).length <= 900_000 || cap <= 1)
                        break;
                    cap = Math.max(1, Math.floor(cap * 0.8));
                }
            }
            const shouldRetain = retain_output || Boolean(comparison?.available) || snapshot.stdoutTruncated || snapshot.stderrTruncated || snapshot.combinedOutputTruncated;
            const outputRef = shouldRetain ? processManager.retainCompletedOutput(snapshot.process.processId) : null;
            if (!shouldRetain)
                await processManager.stop({
                    processId: snapshot.process.processId,
                    remove: true,
                });
            return execJsonResult({
                ok: !snapshot.process.spawnError && snapshot.process.exitCode === 0,
                completed: true,
                promoted: false,
                message: snapshot.process.exitCode === 0
                    ? "Terminal komutu tamamlandı."
                    : "Terminal komutu " + (snapshot.process.exitCode ?? "bilinmeyen") + " çıkış koduyla tamamlandı.",
                projectId,
                projectName,
                initialCwd: resolvedCwd,
                durationMs,
                outputHash: snapshot.outputHash,
                ...(unchanged ? { unchanged: true } : {}),
                ...(comparison ? { comparison } : {}),
                ...(outputRef ? { outputRef, outputHint: "Use process_logs with outputRef.processId, cursor and optional literal query. Retention is bounded; already dropped output cannot be recovered." } : {}),
                exitCode: snapshot.process.exitCode,
                signal: snapshot.process.signal,
                spawnError: snapshot.process.spawnError,
                ...(!unchanged && !comparison?.available ? {
                    stdout: snapshot.stdout,
                    stderr: snapshot.stderr,
                    combinedOutput: snapshot.combinedOutput,
                    stdoutTruncated: snapshot.stdoutTruncated,
                    stderrTruncated: snapshot.stderrTruncated,
                    combinedOutputTruncated: snapshot.combinedOutputTruncated,
                    stdoutDroppedChars: snapshot.stdoutDroppedChars,
                    stderrDroppedChars: snapshot.stderrDroppedChars,
                    combinedOutputDroppedChars: snapshot.combinedOutputDroppedChars,
                } : {}),
            }, detail);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { mutationScopes: [] });
    registerTextTool("terminal_start", {
        description: `Seçilen proje içinde kalıcı bir gerçek PTY terminal oturumu başlatır. Etkileşimli/ön-plan TTY işleri içindir; uzun yaşayan arka plan servisleri process_start kullanır. Bu platformda kullanılabilir kabuklar: ${interactiveShellNames.join(", ")}. Sonraki çağrılar terminal_write, terminal_read, terminal_resize ve terminal_stop ile yapılır.`,
        inputSchema: {
            cwd: z.string().default(".").describe("Proje köküne göre göreli başlangıç klasörü"),
            shell: z.enum(interactiveShellNames).default(interactiveShells.defaultShell),
            cols: z.number().int().min(20).max(400).default(120),
            rows: z.number().int().min(5).max(200).default(30),
            label: z.string().min(1).max(80).optional(),
        },
        annotations: {
            title: "PTY terminali başlat",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ cwd, shell, cols, rows, label }) => {
        try {
            if (!agentAccess.terminal) {
                throw new Error("Terminal erişimi Control Center'da kapalı.");
            }
            const resolvedCwd = await safeResolve(cwd);
            const stats = await fsImpl.stat(resolvedCwd);
            if (!stats.isDirectory()) {
                throw new Error("Terminal başlangıç yolu bir klasör değil.");
            }
            const projectId = getActiveProjectId();
            const shellConfig = equinoxLocalInteractiveShells({ platform, arch, env: runtimeEnv, statFile: powerShell7StatFile }).shells[shell];
            if (!shellConfig)
                throw new Error(`Desteklenmeyen terminal kabuğu: ${shell}`);
            if (!shellConfig.command)
                throw new Error("PowerShell 7 (pwsh) is not installed; install it separately or choose powershell (5.1).");
            assertStartAllowed();
            const session = await terminalManager.start({
                projectId,
                projectName: getActiveProjectName(),
                cwd: resolvedCwd,
                shell: shellConfig.command,
                shellArgs: [...shellConfig.args],
                env: buildGenericExecutionEnvironmentImpl({
                    runtimeEnv,
                    projectId,
                    projectRoot: getActiveProjectRoot(),
                    platform,
                    arch,
                }),
                cols,
                rows,
                label,
            });
            return terminalJsonResult({
                ok: true,
                message: "PTY terminal oturumu başlatıldı.",
                session,
                next: "Çıktıyı terminal_read ile oku; komut göndermek için terminal_write kullan.",
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { mutationScopes: [] });
    registerTextTool("terminal_list", {
        description: "Equinox Local içindeki çalışan ve yakın zamanda kapanmış PTY terminal oturumlarını listeler.",
        inputSchema: {},
        annotations: {
            title: "PTY terminallerini listele",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async () => {
        if (!agentAccess.terminal)
            return errorResult(new Error("Terminal erişimi Control Center’da kapalı."));
        return terminalJsonResult({ sessions: terminalManager.list() });
    }, { projectAware: false });
    registerTextTool("terminal_read", {
        description: "Bir PTY terminal oturumunun yeni çıktısını kararlı cursor değeriyle okur. İsteğe bağlı olarak kısa süre yeni çıktı bekler ve ANSI kontrol kodlarını temizler.",
        inputSchema: {
            session_id: z.string().min(1).max(80),
            cursor: z.number().int().min(0).optional(),
            max_chars: z.number().int().min(1).max(120_000).default(30_000),
            strip_ansi: z.boolean().default(true),
            wait_ms: z.number().int().min(0).max(5_000).default(0),
        },
        annotations: {
            title: "PTY terminal çıktısını oku",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ session_id, cursor, max_chars, strip_ansi, wait_ms }) => {
        try {
            if (!agentAccess.terminal)
                throw new Error("Terminal erişimi Control Center’da kapalı.");
            return terminalJsonResult(await terminalManager.read({
                sessionId: session_id,
                cursor,
                maxChars: max_chars,
                stripAnsiCodes: strip_ansi,
                waitMs: wait_ms,
            }));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("terminal_write", {
        description: "Çalışan PTY terminaline metin ve isteğe bağlı özel tuş gönderir. Enter, Ctrl+C, Ctrl+D, Tab, Escape ve ok tuşlarını destekler.",
        inputSchema: {
            session_id: z.string().min(1).max(80),
            data: z.string().max(100_000).default(""),
            key: z.enum(TERMINAL_KEYS).optional(),
        },
        annotations: {
            title: "PTY terminaline yaz",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ session_id, data, key }) => {
        try {
            if (!agentAccess.terminal) {
                throw new Error("Terminal erişimi Control Center'da kapalı.");
            }
            return terminalJsonResult({
                ok: true,
                session: terminalManager.write({ sessionId: session_id, data, key }),
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false, mutationScopes: ["terminal-session"] });
    registerTextTool("terminal_resize", {
        description: "Çalışan PTY terminalinin sütun ve satır ölçüsünü değiştirir.",
        inputSchema: {
            session_id: z.string().min(1).max(80),
            cols: z.number().int().min(20).max(400),
            rows: z.number().int().min(5).max(200),
        },
        annotations: {
            title: "PTY terminalini yeniden boyutlandır",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ session_id, cols, rows }) => {
        try {
            if (!agentAccess.terminal)
                throw new Error("Terminal erişimi Control Center’da kapalı.");
            return terminalJsonResult({
                ok: true,
                session: terminalManager.resize({ sessionId: session_id, cols, rows }),
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false, mutationScopes: ["terminal-session"] });
    registerTextTool("terminal_stop", {
        description: "Bir PTY terminal oturumunu ve izlenen controlling-TTY joblarını durdurur. Normalde SIGHUP, gerekirse SIGKILL kullanır ve macOS'ta owned-job drain doğrulanır; kapanan kayıt isteğe bağlı silinebilir.",
        inputSchema: {
            session_id: z.string().min(1).max(80),
            force: z.boolean().default(false),
            remove: z.boolean().default(false),
        },
        annotations: {
            title: "PTY terminalini durdur",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ session_id, force, remove }) => {
        try {
            if (!agentAccess.terminal)
                throw new Error("Terminal erişimi Control Center’da kapalı.");
            return terminalJsonResult({
                ok: true,
                session: await terminalManager.stop({ sessionId: session_id, force, remove }),
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false, mutationScopes: ["terminal-session"] });
}
