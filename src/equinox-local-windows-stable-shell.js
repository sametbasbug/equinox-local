import { spawn as spawnChild } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
function hasErrorCode(error, code) {
    return error !== null && typeof error === "object" && "code" in error && error.code === code;
}
const MAX_WINDOWS_SHELL_ENTRIES = 5_000;
const MAX_WINDOWS_SHELL_BYTES = 512 * 1024 * 1024;
async function sha256File(filePath, fsImpl = fs) {
    const digest = createHash("sha256");
    const handle = await fsImpl.open(filePath, "r");
    try {
        for await (const chunk of handle.createReadStream())
            digest.update(chunk);
    }
    finally {
        await handle.close().catch(() => { });
    }
    return digest.digest("hex");
}
// 6.0.0-6.0.2 WPF accidentally created WebView2 and WinRT cache trees
// inside the installed shell. Ignore only these exact *top-level directory*
// names while checking an already installed shell. Signed release trees and
// freshly staged copies must still match byte-for-byte without exceptions.
const LEGACY_WINDOWS_SHELL_RUNTIME_CACHE = new Set(["EquinoxLocal.exe.WebView2", "%SystemDrive%"]);
async function assertLegacyShellCacheTree(directory, { fsImpl = fs } = {}) {
    // Ignoring runtime-only content must not turn an unexpected junction into
    // a trusted part of the installed application's ownership boundary.
    const pending = [directory];
    let count = 0;
    let bytes = 0;
    while (pending.length) {
        const current = pending.pop();
        for (const entry of await fsImpl.readdir(current)) {
            if (++count > MAX_WINDOWS_SHELL_ENTRIES)
                throw new Error("Windows legacy shell cache exceeds the entry limit.");
            const absolute = path.join(current, entry);
            const stat = await fsImpl.lstat(absolute);
            if (stat.isSymbolicLink())
                throw new Error("Windows legacy shell cache contains a symbolic link or junction.");
            if (stat.isDirectory())
                pending.push(absolute);
            else if (stat.isFile()) {
                bytes += stat.size;
                if (bytes > MAX_WINDOWS_SHELL_BYTES)
                    throw new Error("Windows legacy shell cache exceeds the byte limit.");
            }
            else
                throw new Error("Windows legacy shell cache contains an unsupported filesystem entry.");
        }
    }
}
export async function snapshotWindowsStableShellTree(root, { fsImpl = fs, ignoreLegacyCache = false } = {}) {
    const rootStat = await fsImpl.lstat(root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
        throw new Error(`Windows stable shell root is unsafe: ${root}`);
    const rows = [];
    const stack = [{ absolute: root, relative: "" }];
    let totalBytes = 0;
    while (stack.length) {
        const current = stack.pop();
        const entries = await fsImpl.readdir(current.absolute, { withFileTypes: true });
        for (const entry of entries) {
            if (rows.length >= MAX_WINDOWS_SHELL_ENTRIES)
                throw new Error("Windows stable shell contains too many entries.");
            const absolute = path.join(current.absolute, entry.name);
            const relative = current.relative ? `${current.relative}/${entry.name}` : entry.name;
            const stat = await fsImpl.lstat(absolute);
            if (stat.isSymbolicLink())
                throw new Error("Windows stable shell may not contain symbolic links or junctions.");
            if (ignoreLegacyCache && current.relative === "" && stat.isDirectory() && LEGACY_WINDOWS_SHELL_RUNTIME_CACHE.has(entry.name)) {
                await assertLegacyShellCacheTree(absolute, { fsImpl });
                continue;
            }
            if (stat.isDirectory()) {
                stack.push({ absolute, relative });
                continue;
            }
            if (!stat.isFile())
                throw new Error("Windows stable shell contains an unsupported filesystem entry.");
            totalBytes += stat.size;
            if (totalBytes > MAX_WINDOWS_SHELL_BYTES)
                throw new Error("Windows stable shell exceeds the size limit.");
            rows.push(Object.freeze({ relative, bytes: stat.size, sha256: await sha256File(absolute, fsImpl) }));
        }
    }
    rows.sort((a, b) => a.relative.localeCompare(b.relative, "en"));
    return Object.freeze(rows);
}
export function sameWindowsStableShellTree(left, right) {
    return left.length === right.length && left.every((entry, index) => {
        const other = right[index];
        return other !== undefined && entry.relative === other.relative && entry.bytes === other.bytes && entry.sha256 === other.sha256;
    });
}
async function verifiedReleaseShell(releaseDir, { fsImpl = fs } = {}) {
    const sourceRoot = path.join(releaseDir, "runtime", "shell");
    const sourceSnapshot = await snapshotWindowsStableShellTree(sourceRoot, { fsImpl });
    if (!sourceSnapshot.some((entry) => entry.relative === "EquinoxLocal.exe"))
        throw new Error("Verified Windows shell is missing EquinoxLocal.exe.");
    return Object.freeze({ sourceRoot, sourceSnapshot });
}
export async function stageWindowsStableShellForRelease({ releaseDir, programRoot, fsImpl = fs } = {}) {
    if (typeof releaseDir !== "string" || typeof programRoot !== "string")
        throw new Error("Windows stable shell paths are required.");
    const { sourceRoot, sourceSnapshot } = await verifiedReleaseShell(releaseDir, { fsImpl });
    const parent = path.dirname(programRoot);
    await fsImpl.mkdir(parent, { recursive: true });
    const parentStat = await fsImpl.lstat(parent);
    if (!parentStat.isDirectory() || parentStat.isSymbolicLink())
        throw new Error("Windows stable program parent is unsafe.");
    const stagedRoot = path.join(parent, `.equinox-shell-next-${process.pid}-${randomBytes(8).toString("hex")}`);
    try {
        await fsImpl.cp(sourceRoot, stagedRoot, { recursive: true, force: false, errorOnExist: true, dereference: false });
        const copiedSnapshot = await snapshotWindowsStableShellTree(stagedRoot, { fsImpl });
        if (!sameWindowsStableShellTree(sourceSnapshot, copiedSnapshot))
            throw new Error("Copied Windows stable shell failed integrity verification.");
        return Object.freeze({ stagedRoot, sourceRoot, sourceSnapshot, shellExecutable: path.join(stagedRoot, "EquinoxLocal.exe") });
    }
    catch (error) {
        await fsImpl.rm(stagedRoot, { recursive: true, force: true }).catch(() => { });
        throw error;
    }
}
export async function assertWindowsStableShellOwnedByRelease({ releaseDir, programRoot, fsImpl = fs } = {}) {
    if (typeof releaseDir !== "string" || typeof programRoot !== "string")
        throw new Error("Windows stable shell paths are required.");
    const desired = await verifiedReleaseShell(releaseDir, { fsImpl });
    const installed = await snapshotWindowsStableShellTree(programRoot, { fsImpl, ignoreLegacyCache: true });
    if (!sameWindowsStableShellTree(desired.sourceSnapshot, installed)) {
        throw new Error("Existing Windows stable shell does not match the active managed release.");
    }
    return Object.freeze({ owned: true, shellExecutable: path.join(programRoot, "EquinoxLocal.exe") });
}
export async function synchronizeFreshWindowsShell({ releaseDir, programRoot, fsImpl = fs } = {}) {
    if (typeof releaseDir !== "string" || typeof programRoot !== "string")
        throw new Error("Windows stable shell paths are required.");
    try {
        const existing = await fsImpl.lstat(programRoot);
        if (!existing.isDirectory() || existing.isSymbolicLink())
            throw new Error("Existing Windows stable shell root is unsafe.");
        const { sourceSnapshot } = await verifiedReleaseShell(releaseDir, { fsImpl });
        const existingSnapshot = await snapshotWindowsStableShellTree(programRoot, { fsImpl, ignoreLegacyCache: true });
        if (!sameWindowsStableShellTree(sourceSnapshot, existingSnapshot))
            throw new Error("Existing Windows stable shell does not match the verified release.");
        return Object.freeze({ synchronized: false, reused: true, shellExecutable: path.join(programRoot, "EquinoxLocal.exe") });
    }
    catch (error) {
        if (!hasErrorCode(error, "ENOENT"))
            throw error;
    }
    const staged = await stageWindowsStableShellForRelease({ releaseDir, programRoot, fsImpl });
    try {
        await fsImpl.rename(staged.stagedRoot, programRoot);
    }
    catch (error) {
        await fsImpl.rm(staged.stagedRoot, { recursive: true, force: true }).catch(() => { });
        throw error;
    }
    return Object.freeze({ synchronized: true, reused: false, shellExecutable: path.join(programRoot, "EquinoxLocal.exe") });
}
export async function launchWindowsStableShell(shellExecutable, { spawnImpl = spawnChild } = {}) {
    if (typeof shellExecutable !== "string" || !path.isAbsolute(shellExecutable))
        throw new Error("Windows stable shell executable path must be absolute.");
    // Main's detached updater owns a temporary A-version Node bootstrap,
    // which must never leak into the new WPF shell. Otherwise WPF treats the
    // inherited release directory as a Stable override and boots the old app.
    const childEnv = { ...process.env };
    for (const key of Object.keys(childEnv)) {
        if (/^EQUINOX_LOCAL_(?:RELEASE_DIR|INSTALL_ROOT|MAIN_WORKER_TOKEN)$/iu.test(key))
            delete childEnv[key];
    }
    const child = spawnImpl(shellExecutable, [], { cwd: path.dirname(shellExecutable), detached: true, stdio: "ignore", windowsHide: false, env: childEnv });
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Windows stable shell launch did not start within 5 seconds.")), 5_000);
        timer.unref?.();
        child.once("spawn", () => { clearTimeout(timer); resolve(); });
        child.once("error", (error) => { clearTimeout(timer); reject(error); });
    });
    child.unref();
    return Object.freeze({ launched: true, pid: Number.isInteger(child.pid) ? child.pid : null });
}
