import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
// Role-local, single-instance-owned staging, not general file cleanup.
// Each selected copy gets a durable exact identity before its first byte.
const ROOT = "assistant-attachment-staging-v1";
const MARKER = ".equinox-attachment-owner";
const LEASE = /^lease-([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/u;
const LIMIT_FILES = 20;
const LIMIT_BYTES = 512 * 1024 * 1024;
const LIMIT_MARKER = 16384;
let opened = false, stagingDiagnostic = "not-initialized";
export const assistantAttachmentStagingDiagnostic = () => stagingDiagnostic;
const same = (a, b) => a.dev === b.dev && a.ino === b.ino && a.ino !== 0n;
const sameStable = (a, b) => same(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
const sameRecord = (a, b) => String(a.dev) === b.dev && String(a.ino) === b.ino && a.ino !== 0n;
const noFollow = () => fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
const own = (stat) => stat.uid === BigInt(process.getuid()) && (stat.mode & 63n) === 0n;
const validName = (name) => Boolean(name && name !== "." && name !== ".." && name.length <= 255 && path.basename(name) === name && !/[\u0000-\u001f\u007f]/u.test(name));
function privateDirectory(directory) {
    const stat = fs.lstatSync(directory, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink() || !own(stat) || stat.ino === 0n || fs.realpathSync(directory) !== directory)
        throw Error("attachment-directory");
    return stat;
}
function privateFile(file) {
    const stat = fs.lstatSync(file, { bigint: true });
    if (!stat.isFile() || stat.isSymbolicLink() || !own(stat) || stat.nlink !== 1n || stat.ino === 0n)
        throw Error("attachment-file");
    return stat;
}
function syncDirectory(directory) {
    const fd = fs.openSync(directory, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW);
    try {
        fs.fsyncSync(fd);
    }
    finally {
        fs.closeSync(fd);
    }
}
function markerHeader(id) { return JSON.stringify({ version: 1, lease: id }); }
function readMarker(directory, id) {
    const file = path.join(directory, MARKER), named = privateFile(file), buffer = Buffer.alloc(LIMIT_MARKER + 1);
    if (named.size > BigInt(LIMIT_MARKER))
        throw Error("attachment-marker");
    const fd = fs.openSync(file, fs.constants.O_RDONLY | noFollow());
    try {
        const before = fs.fstatSync(fd, { bigint: true });
        if (!same(named, before) || !before.isFile() || !own(before) || before.nlink !== 1n)
            throw Error("attachment-marker");
        let size = 0;
        while (size < buffer.length) {
            const read = fs.readSync(fd, buffer, size, buffer.length - size, size);
            if (!read)
                break;
            size += read;
        }
        const after = fs.fstatSync(fd, { bigint: true });
        if (size !== Number(named.size) || size > LIMIT_MARKER || !same(before, after) || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs ||
            !same(after, privateFile(file)))
            throw Error("attachment-marker");
        const lines = buffer.subarray(0, size).toString("utf8").split("\n"), partial = lines.pop() !== "";
        if (lines.shift() !== markerHeader(id) || lines.length > LIMIT_FILES)
            throw Error("attachment-marker");
        const files = [];
        // A crash may leave one incomplete final append; no file content was
        // written before that record's fsync. Only complete old rows are owned.
        for (const line of lines) {
            const item = JSON.parse(line);
            if (!item || typeof item !== "object" || Object.keys(item).length !== 3 || typeof item.name !== "string" || !validName(item.name) ||
                typeof item.dev !== "string" || !/^\d{1,24}$/u.test(item.dev) || typeof item.ino !== "string" || !/^[1-9]\d{0,23}$/u.test(item.ino) ||
                files.some(old => old.name.normalize("NFC").toLowerCase() === item.name.normalize("NFC").toLowerCase()))
                throw Error("attachment-marker");
            files.push({ name: item.name, dev: item.dev, ino: item.ino });
        }
        return { stat: named, files, partial };
    }
    finally {
        buffer.fill(0);
        fs.closeSync(fd);
    }
}
// Call once, after Electron acquires the exact profile's instance lock and
// initializes its already-private shell directory, before any Assistant view.
// Do not scan tmpdir or infer ownership from a filename/pid/time alone.
// Windows requires a separate same-handle reparse and protected DACL proof;
// do not turn chmod/lstat into a substitute for that native implementation.
export function openAssistantAttachmentStaging() {
    if (opened || process.platform === "win32" || !fs.constants.O_NOFOLLOW || !process.getuid || !app.hasSingleInstanceLock()) {
        stagingDiagnostic = opened ? "already-open" : process.platform === "win32" ? "platform" : !fs.constants.O_NOFOLLOW ? "nofollow" : !process.getuid ? "uid" : "instance-lock";
        return null;
    }
    let phase = "shell";
    try {
        const shell = path.join(app.getPath("userData"), "private-shell");
        const shellIdentity = privateDirectory(shell);
        phase = "ancestor";
        for (let ancestor = path.dirname(shell);; ancestor = path.dirname(ancestor)) {
            const stat = fs.lstatSync(ancestor);
            if (!stat.isDirectory() || stat.isSymbolicLink() || ![0, process.getuid()].includes(stat.uid) ||
                ((stat.mode & 0o022) !== 0 && !(stat.uid === 0 && (stat.mode & 0o1000) !== 0)))
                throw Error("attachment-ancestor");
            if (ancestor === path.dirname(ancestor))
                break;
        }
        const root = path.join(shell, ROOT);
        phase = "create-root";
        try {
            fs.mkdirSync(root, { mode: 0o700 });
            syncDirectory(shell);
        }
        catch (error) {
            if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
                throw error;
        }
        phase = "root";
        const rootIdentity = privateDirectory(root);
        const active = new Map();
        const checkRoot = () => {
            if (!app.hasSingleInstanceLock() || !same(privateDirectory(shell), shellIdentity) || !same(privateDirectory(root), rootIdentity))
                throw Error("attachment-root");
        };
        const cleanup = (id, record, reservedIdentity) => {
            try {
                checkRoot();
                if (!LEASE.test("lease-" + id))
                    return false;
                const directory = path.join(root, "lease-" + id), initial = privateDirectory(directory);
                if (record && !same(record.identity, initial) || reservedIdentity && !same(reservedIdentity, initial))
                    return false;
                const marker = readMarker(directory, id);
                if (record && !same(record.markerIdentity, marker.stat))
                    return false;
                const entries = fs.readdirSync(directory);
                if (entries.length > 32 || !entries.includes(MARKER))
                    return false;
                if (entries.includes("files")) {
                    const files = path.join(directory, "files"), directoryIdentity = privateDirectory(files), names = fs.readdirSync(files);
                    if (record && !same(record.filesIdentity, directoryIdentity) || names.length > 128)
                        return false;
                    let total = 0n;
                    const admitted = [];
                    for (const ownedFile of marker.files) {
                        if (!names.includes(ownedFile.name))
                            continue; // already removed
                        const file = path.join(files, ownedFile.name);
                        try {
                            const stat = privateFile(file);
                            if (!sameRecord(stat, ownedFile))
                                continue; // replaced/path unknown
                            total += stat.size;
                            admitted.push({ file, stat });
                        }
                        catch { /* never follow or remove unknown entries */ }
                    }
                    if (total > BigInt(LIMIT_BYTES))
                        return false;
                    // Unlink only positive journal-owned exact regular files. Unknown
                    // entries, including otherwise-private files, remain untouched.
                    for (const item of admitted) {
                        checkRoot();
                        if (!same(privateDirectory(directory), initial) || !same(privateDirectory(files), directoryIdentity) ||
                            !sameStable(readMarker(directory, id).stat, marker.stat) || !sameStable(privateFile(item.file), item.stat))
                            return false;
                        fs.unlinkSync(item.file);
                    }
                    if (!same(privateDirectory(files), directoryIdentity) || fs.readdirSync(files).length)
                        return false;
                    fs.rmdirSync(files);
                }
                checkRoot();
                if (!same(privateDirectory(directory), initial) || !sameStable(readMarker(directory, id).stat, marker.stat) ||
                    fs.readdirSync(directory).some(name => name !== MARKER))
                    return false;
                // If interrupted after removing the marker, no selected data remains.
                fs.unlinkSync(path.join(directory, MARKER));
                fs.rmdirSync(directory);
                syncDirectory(root);
                return true;
            }
            catch {
                return false;
            }
        };
        phase = "recovery";
        const entries = fs.readdirSync(root);
        if (entries.length > 128) {
            stagingDiagnostic = "recovery-budget";
            return null;
        }
        let recovered = 0, preserved = 0;
        for (const name of entries) {
            const id = LEASE.exec(name)?.[1];
            if (id && cleanup(id))
                recovered++;
            else
                preserved++;
        }
        opened = true;
        stagingDiagnostic = "ready";
        const current = (reservation) => {
            try {
                checkRoot();
                const record = active.get(reservation.id);
                if (!record || record.reservation !== reservation)
                    return false;
                const marker = readMarker(reservation.directory, reservation.id);
                return same(privateDirectory(reservation.directory), record.identity) &&
                    same(privateDirectory(reservation.filesDirectory), record.filesIdentity) && same(marker.stat, record.markerIdentity) && !marker.partial &&
                    marker.files.every(file => sameRecord(privateFile(path.join(reservation.filesDirectory, file.name)), file)) &&
                    [...record.completed].every(([name, stat]) => sameStable(privateFile(path.join(reservation.filesDirectory, name)), stat));
            }
            catch {
                return false;
            }
        };
        return {
            recovery: Object.freeze({ recovered, preserved }),
            reserve() {
                checkRoot();
                if (active.size >= 24)
                    throw Error("attachment-capacity");
                const id = randomUUID(), directory = path.join(root, "lease-" + id), filesDirectory = path.join(directory, "files");
                fs.mkdirSync(directory, { mode: 0o700 });
                const identity = privateDirectory(directory), reservation = Object.freeze({ id, directory, filesDirectory });
                try {
                    const fd = fs.openSync(path.join(directory, MARKER), fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
                    try {
                        fs.writeFileSync(fd, markerHeader(id) + "\n");
                        fs.fsyncSync(fd);
                    }
                    finally {
                        fs.closeSync(fd);
                    }
                    fs.mkdirSync(filesDirectory, { mode: 0o700 });
                    const filesIdentity = privateDirectory(filesDirectory);
                    syncDirectory(directory);
                    syncDirectory(root);
                    if (!same(privateDirectory(directory), identity))
                        throw Error("attachment-directory");
                    const markerIdentity = readMarker(directory, id).stat;
                    active.set(id, { reservation, identity, filesIdentity, markerIdentity, completed: new Map() });
                    return reservation;
                }
                catch (error) {
                    cleanup(id, undefined, identity);
                    throw error;
                }
            },
            current,
            admitFile(reservation, name, opened) {
                // Must be called immediately after O_EXCL opening the empty output,
                // BEFORE copying any source byte, with the opened handle identity.
                if (!validName(name) || !current(reservation))
                    return false;
                try {
                    const filename = path.join(reservation.filesDirectory, name), named = privateFile(filename);
                    const marker = readMarker(reservation.directory, reservation.id);
                    if (!same(named, opened) || named.size !== 0n || marker.files.length >= LIMIT_FILES ||
                        marker.files.some(previous => previous.name.normalize("NFC").toLowerCase() === name.normalize("NFC").toLowerCase()))
                        return false;
                    syncDirectory(reservation.filesDirectory);
                    const info = { name, dev: String(opened.dev), ino: String(opened.ino) }, line = JSON.stringify(info) + "\n";
                    if (marker.stat.size + BigInt(Buffer.byteLength(line)) > BigInt(LIMIT_MARKER))
                        return false;
                    const fd = fs.openSync(path.join(reservation.directory, MARKER), fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_NOFOLLOW);
                    try {
                        const actual = fs.fstatSync(fd, { bigint: true });
                        if (!same(actual, marker.stat) || actual.size !== marker.stat.size || !actual.isFile() || !own(actual) || actual.nlink !== 1n)
                            return false;
                        fs.writeFileSync(fd, line);
                        fs.fsyncSync(fd);
                    }
                    finally {
                        fs.closeSync(fd);
                    }
                    const after = readMarker(reservation.directory, reservation.id);
                    return current(reservation) && same(after.stat, marker.stat) && after.files.some(file => file.name === name && sameRecord(opened, file)) && same(privateFile(filename), opened);
                }
                catch {
                    return false;
                }
            },
            completeFile(reservation, name, opened) {
                try {
                    if (!validName(name) || !current(reservation))
                        return false;
                    const record = active.get(reservation.id);
                    const named = privateFile(path.join(reservation.filesDirectory, name));
                    if (!sameStable(named, opened) || record.completed.has(name) || !readMarker(reservation.directory, reservation.id).files.some(file => file.name === name && sameRecord(opened, file)))
                        return false;
                    record.completed.set(name, named);
                    return true;
                }
                catch {
                    return false;
                }
            },
            ready(reservation, expected) {
                try {
                    if (!current(reservation) || !expected.length || expected.length > LIMIT_FILES)
                        return false;
                    const record = active.get(reservation.id), names = fs.readdirSync(reservation.filesDirectory);
                    return names.length === expected.length && record.completed.size === expected.length &&
                        expected.every(file => names.includes(file.name) && record.completed.get(file.name)?.size === BigInt(file.size));
                }
                catch {
                    return false;
                }
            },
            release(reservation) {
                const record = active.get(reservation.id);
                if (record?.reservation !== reservation || !cleanup(reservation.id, record))
                    return false;
                active.delete(reservation.id);
                return true;
            }
        };
    }
    catch (error) {
        // Fixed class only, never a filesystem error message or path.
        const code = error instanceof Error && "code" in error ? String(error.code) : "";
        stagingDiagnostic = phase + (/^(?:ENOENT|EEXIST|EACCES|EPERM|ENOTDIR|EINVAL|EIO)$/u.test(code) ? ":" + code : ":unverified");
        return null;
    }
}
