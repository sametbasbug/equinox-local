// Source-only generated runtime cache. Public signed payloads, user files,
// archives and backup outputs never enter this policy.
import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { spawn, execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import { readBoundedNormalFile, sameStableFile } from "../../src/equinox-local-safe-file.js";
import { EQUINOX_LOCAL_PEEKABOO_TEAM_ID } from "../../src/equinox-local-runtime-versions.js";
const execFile = promisify(execFileCallback);
const MAX_ENTRIES = 20_000;
const MAX_BYTES = 512 * 1024 * 1024;
const MAX_TEXT = 1024 * 1024;
const kinds = ["node", "tunnel", "peekaboo"];
const sameDirectory = (a, b) => a.isDirectory() && b.isDirectory() && !a.isSymbolicLink() && !b.isSymbolicLink() &&
    a.dev === b.dev && a.ino === b.ino && a.uid === b.uid && a.mode === b.mode;
const modeSafe = (s, uid) => s.uid === uid && (s.mode & 0o022) === 0;
async function privateDirectory(directory, uid, fsImpl) {
    const st = await fsImpl.lstat(directory);
    if (!st.isDirectory() || st.isSymbolicLink() || !modeSafe(st, uid) || st.ino === 0 || await fsImpl.realpath(directory) !== directory)
        throw new Error("Unsafe developer runtime directory.");
    return st;
}
async function acquireDescriptor(fd) {
    // Darwin lockf fd-mode flocks the inherited open file description. The
    // lock survives the short helper's exit until OUR descriptor closes.
    const result = await new Promise((resolve, reject) => {
        const child = spawn("/usr/bin/lockf", ["-t", "2", "3"], { stdio: ["ignore", "ignore", "ignore", fd] });
        child.once("error", reject);
        child.once("exit", resolve);
    });
    if (result !== 0)
        throw new Error("Developer runtime store is busy; no competing synchronization was started.");
}
export async function withSourceRuntimeLock(runtimeRoot, task, fsImpl = fs) {
    if (process.platform !== "darwin" || typeof process.getuid !== "function")
        throw new Error("Source runtime lock requires Darwin.");
    const uid = process.getuid();
    const parent = await privateDirectory(runtimeRoot, uid, fsImpl);
    const lockPath = path.join(runtimeRoot, ".source-runtime.lock");
    const handle = await fsImpl.open(lockPath, constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
    try {
        const opened = await handle.stat();
        const verify = async () => {
            const named = await fsImpl.lstat(lockPath), current = await fsImpl.lstat(runtimeRoot);
            if (!sameDirectory(parent, current) || !sameStableFile(opened, named) || opened.uid !== uid || opened.nlink !== 1 ||
                (opened.mode & 0o777) !== 0o600 || opened.size !== 0 || await fsImpl.realpath(lockPath) !== lockPath)
                throw new Error("Source runtime lock identity changed.");
        };
        await verify();
        await acquireDescriptor(handle.fd);
        await verify();
        return await task();
    }
    finally {
        await handle.close();
    }
}
function exactVersion(name, kind, target) {
    const match = (kind === "peekaboo" ? /^(\d+)\.(\d+)\.(\d+)$/u : /^(\d+)\.(\d+)\.(\d+)-darwin-(arm64|x64)$/u).exec(name);
    if (!match || kind !== "peekaboo" && "darwin-" + match[4] !== target)
        return null;
    const version = match.slice(1, 4).map(Number);
    return version.every((n, i) => Number.isSafeInteger(n) && n >= 0 && n <= 10000 && String(n) === match[i + 1]) ? version : null;
}
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
function equalNames(actual, expected) { return actual.slice().sort().join("\0") === expected.slice().sort().join("\0"); }
async function regular(file, uid, fsImpl) {
    const s = await fsImpl.lstat(file);
    if (!s.isFile() || s.isSymbolicLink() || !modeSafe(s, uid) || s.nlink !== 1 || s.size > MAX_BYTES || await fsImpl.realpath(file) !== file)
        throw new Error("Unadmitted runtime file.");
    return s;
}
async function readText(file, uid, fsImpl, maxBytes = MAX_TEXT) {
    const st = await regular(file, uid, fsImpl);
    const { data } = await readBoundedNormalFile(file, { fsImpl, maxBytes, encoding: "utf8", requireSingleLink: true, requireStable: true, expectedStat: st });
    return data;
}
async function hashFile(file, uid, fsImpl) {
    const st = await regular(file, uid, fsImpl);
    const handle = await fsImpl.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        if (!sameStableFile(st, await handle.stat()))
            throw new Error("Runtime file changed.");
        const digest = createHash("sha256"), buffer = Buffer.allocUnsafe(64 * 1024);
        let off = 0;
        while (off < st.size) {
            const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, st.size - off), off);
            if (!bytesRead)
                throw new Error("Runtime file changed.");
            digest.update(buffer.subarray(0, bytesRead));
            off += bytesRead;
        }
        if (!sameStableFile(st, await handle.stat()) || !sameStableFile(st, await fsImpl.lstat(file)))
            throw new Error("Runtime file changed.");
        return digest.digest("hex");
    }
    finally {
        await handle.close();
    }
}
async function admittedNode(dir, uid, fsImpl) {
    const top = await fsImpl.readdir(dir);
    if (!equalNames(top, [".equinox-node-sha256", "CHANGELOG.md", "LICENSE", "README.md", "bin", "include", "lib", "share"]))
        return false;
    const stamp = path.join(dir, ".equinox-node-sha256");
    const st = await regular(stamp, uid, fsImpl);
    if (!/^[a-f0-9]{64}\n?$/u.test(await readText(stamp, uid, fsImpl, 128)))
        return false;
    if (!equalNames(await fsImpl.readdir(path.join(dir, "bin")), ["node", "npm", "npx"]) ||
        !equalNames(await fsImpl.readdir(path.join(dir, "lib", "node_modules")), ["npm"]))
        return false;
    // The trusted Source installer creates this pin stamp after extracting
    // the archive. A later ctime or any unexpected link/global package is
    // evidence of a potentially customized tree: leave it wholly intact.
    const links = new Map([["bin/npm", "../lib/node_modules/npm/bin/npm-cli.js"], ["bin/npx", "../lib/node_modules/npm/bin/npx-cli.js"]]);
    let entries = 0, total = 0;
    async function walk(folder) {
        for (const name of await fsImpl.readdir(folder)) {
            if (++entries > MAX_ENTRIES)
                return false;
            const file = path.join(folder, name), relative = path.relative(dir, file), s = await fsImpl.lstat(file);
            if (file === stamp)
                continue;
            if (s.uid !== uid || s.ctimeMs > st.ctimeMs)
                return false;
            if (s.isSymbolicLink()) {
                if (links.get(relative) !== await fsImpl.readlink(file))
                    return false;
            }
            else if (!modeSafe(s, uid))
                return false;
            else if (s.isDirectory()) {
                if (await fsImpl.realpath(file) !== file || !await walk(file))
                    return false;
            }
            else if (s.isFile() && s.nlink === 1) {
                total += s.size;
                if (total > MAX_BYTES)
                    return false;
            }
            else
                return false;
        }
        return true;
    }
    return await walk(dir);
}
async function admittedTunnel(dir, name, uid, fsImpl, admittedCtime) {
    const stem = "tunnel-client-v" + name;
    const files = ["LICENSE", "NOTICE", "cloudflared", "cloudflared-manifest.json", "tunnel-client", stem + "-licenses.txt"];
    const sbom = stem + ".spdx.json";
    if (!equalNames(await fsImpl.readdir(dir), [...files, sbom]))
        return false;
    for (const file of [...files, sbom])
        if ((await regular(path.join(dir, file), uid, fsImpl)).ctimeMs > admittedCtime)
            return false;
    const doc = JSON.parse(await readText(path.join(dir, sbom), uid, fsImpl));
    if (doc?.name !== "tunnel-client" || !Array.isArray(doc.files) || !equalNames(doc.files.map((x) => x.fileName), files))
        return false;
    for (const entry of doc.files) {
        const pin = entry.checksums?.filter((x) => x.algorithm === "SHA256");
        if (pin?.length !== 1 || !/^[a-f0-9]{64}$/u.test(pin[0].checksumValue) ||
            await hashFile(path.join(dir, entry.fileName), uid, fsImpl) !== pin[0].checksumValue)
            return false;
    }
    return true;
}
async function admittedPeekaboo(dir, name, uid, fsImpl, admittedCtime) {
    const files = ["LICENSE", "README.md", "VERSION", "libswiftCompatibilitySpan.dylib", "peekaboo"];
    if (!equalNames(await fsImpl.readdir(dir), files))
        return false;
    for (const file of files)
        if ((await regular(path.join(dir, file), uid, fsImpl)).ctimeMs > admittedCtime)
            return false;
    if ((await readText(path.join(dir, "VERSION"), uid, fsImpl, 128)).trim() !== name)
        return false;
    for (const file of ["peekaboo", "libswiftCompatibilitySpan.dylib"]) {
        const binary = path.join(dir, file);
        await execFile("/usr/bin/codesign", ["--verify", "--strict", binary], { timeout: 10_000, maxBuffer: 32 * 1024 });
        const result = await execFile("/usr/bin/codesign", ["-dv", "--verbose=4", binary], { timeout: 5000, maxBuffer: 32 * 1024 });
        if (!result.stderr.split("\n").includes("TeamIdentifier=" + EQUINOX_LOCAL_PEEKABOO_TEAM_ID))
            return false;
    }
    return true;
}
async function unusedDirectory(dir, uid) {
    // No-match is exit 1 with empty stdout AND stderr. Inaccessible/partial
    // process evidence, timeout and diagnostics are not equivalent to unused.
    try {
        await execFile("/usr/sbin/lsof", ["-nP", "-t", "-a", "-u", String(uid), "+D", dir], { timeout: 5000, maxBuffer: 256 * 1024 });
        return false;
    }
    catch (error) {
        const e = error;
        return e.code === 1 && !e.killed && !e.stdout?.trim() && !e.stderr?.trim();
    }
}
async function activeArguments(uid) {
    // Same-user command paths may reference a script whose file was already
    // closed. Consume this bounded local process listing only for equality
    // checks; never return or log its contents.
    const { stdout, stderr } = await execFile("/bin/ps", ["-ww", "-U", String(uid), "-o", "command="], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 });
    if (stderr || !stdout.trim())
        throw new Error("Active process evidence unavailable.");
    return stdout;
}
export async function retireOwnedSourceRuntimeVersions({ runtimeRoot, current, protectedPaths = [], validateReferences, fsImpl = fs }) {
    if (process.platform !== "darwin" || typeof process.getuid !== "function")
        return { removed: 0, skipped: 0 };
    const uid = process.getuid(), target = "darwin-" + process.arch;
    let removed = 0, skipped = 0;
    try {
        await withSourceRuntimeLock(runtimeRoot, async () => {
            const baseReferences = await validateReferences();
            const commands = await activeArguments(uid);
            for (const kind of kinds) {
                const versions = path.join(runtimeRoot, kind, "versions");
                await privateDirectory(path.dirname(versions), uid, fsImpl);
                await privateDirectory(versions, uid, fsImpl);
                const chosen = current[kind], chosenVersion = exactVersion(path.basename(chosen), kind, target);
                if (!chosenVersion || path.dirname(chosen) !== versions)
                    throw new Error("Unadmitted active runtime version.");
                await privateDirectory(chosen, uid, fsImpl);
                const names = await fsImpl.readdir(versions);
                const candidates = names.map(name => ({ name, version: exactVersion(name, kind, target) })).filter(x => x.version !== null)
                    .sort((a, b) => cmp(b.version, a.version));
                const older = candidates.filter(x => cmp(x.version, chosenVersion) < 0);
                // Keep the nearest previous version even after a successful update.
                // Never prune newer/staged versions following an intentional rollback.
                for (const entry of older.slice(1)) {
                    const dir = path.join(versions, entry.name);
                    const referenced = (refs) => refs.some(value => value.includes(dir));
                    if (referenced([...protectedPaths, ...baseReferences, commands])) {
                        skipped++;
                        continue;
                    }
                    let quarantine, original, deletionStarted = false;
                    try {
                        original = await privateDirectory(dir, uid, fsImpl);
                        const admit = (location) => kind === "node" ? admittedNode(location, uid, fsImpl) : kind === "tunnel" ?
                            admittedTunnel(location, entry.name, uid, fsImpl, original.ctimeMs) : admittedPeekaboo(location, entry.name, uid, fsImpl, original.ctimeMs);
                        if (!await admit(dir) || !await unusedDirectory(dir, uid) || referenced(await validateReferences()) ||
                            referenced([await activeArguments(uid)]) || !sameDirectory(original, await fsImpl.lstat(dir))) {
                            skipped++;
                            continue;
                        }
                        // Rename within the locked private store first. No future product
                        // lookup can open the old path while we check its moved identity
                        // and live references again. Never overwrite a contested path.
                        quarantine = path.join(versions, ".retire-" + randomUUID());
                        await fsImpl.rename(dir, quarantine);
                        if (!sameDirectory(original, await fsImpl.lstat(quarantine)) || await fsImpl.realpath(quarantine) !== quarantine ||
                            !await admit(quarantine) || !await unusedDirectory(quarantine, uid))
                            throw new Error("Retired runtime is still referenced or changed.");
                        const finalRefs = [...await validateReferences(), await activeArguments(uid)];
                        if (referenced(finalRefs) || finalRefs.some(value => value.includes(quarantine)) ||
                            !sameDirectory(original, await fsImpl.lstat(quarantine)))
                            throw new Error("Retired runtime identity or references changed.");
                        deletionStarted = true;
                        await fsImpl.rm(quarantine, { recursive: true, force: false });
                        quarantine = undefined;
                        removed++;
                    }
                    catch {
                        if (quarantine && original && !deletionStarted) {
                            // If rename did occur, restore only our same directory when its
                            // original name did not reappear. Never delete disputed bytes.
                            const q = await fsImpl.lstat(quarantine).catch(() => null);
                            const present = await fsImpl.lstat(dir).catch(() => null);
                            if (q && sameDirectory(original, q) && !present && await fsImpl.realpath(quarantine).catch(() => null) === quarantine)
                                await fsImpl.rename(quarantine, dir).catch(() => { });
                        }
                        skipped++;
                    }
                }
            }
        }, fsImpl);
    }
    catch {
        skipped++;
    }
    return { removed, skipped };
}
