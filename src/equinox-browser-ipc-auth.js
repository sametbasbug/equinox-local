import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { equinoxLocalPlatformPaths } from "./equinox-local-platform.js";
import { inspectPrivateStatePath, protectWindowsPrivateStatePath, verifyWindowsPrivateStateAcl } from "./equinox-local-private-state.js";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
const HEX = /^[a-f0-9]{64}$/u;
const PIPE_PREFIX = "\\\\.\\pipe\\equinox-local-browser";
export const browserPipeNonce = () => randomBytes(32).toString("hex");
export const isBrowserPipeNonce = (value) => typeof value === "string" && HEX.test(value);
// No secret is transmitted over the pipe. Distinct labels prevent a server
// proof from being used as the client proof; fresh nonces prevent replay.
export function browserPipeProof(secret, role, client, server) {
    return createHmac("sha256", Buffer.from(secret, "hex")).update(JSON.stringify(["equinox-browser-ipc-v1", role, client, server])).digest("hex");
}
export function matchesBrowserPipeProof(value, expected) {
    return isBrowserPipeNonce(value) && timingSafeEqual(Buffer.from(value, "hex"), Buffer.from(expected, "hex"));
}
function descriptorPath(base) {
    if (!base.startsWith(PIPE_PREFIX))
        throw new Error("Invalid Browser IPC namespace.");
    const suffix = base.slice(PIPE_PREFIX.length);
    if (suffix && !/^-[a-z0-9][a-z0-9-]{0,31}$/u.test(suffix))
        throw new Error("Invalid Browser IPC namespace.");
    return path.join(equinoxLocalPlatformPaths().stateRoot, `browser-ipc${suffix}.json`);
}
export function createBrowserPipeSession(base) {
    descriptorPath(base);
    return Object.freeze({ endpoint: `${base}-${randomBytes(16).toString("hex")}`, secret: browserPipeNonce() });
}
export async function publishBrowserPipeSession(base, session) {
    const target = descriptorPath(base), parent = path.dirname(target);
    await fs.mkdir(parent, { recursive: true, mode: 0o700 });
    const state = await inspectPrivateStatePath(parent, { type: "directory", verifyWindowsAcl: verifyWindowsPrivateStateAcl });
    if (!state.safe)
        await protectWindowsPrivateStatePath({ target: parent, type: "directory" });
    const temp = `${target}.${randomBytes(16).toString("hex")}.tmp`;
    try {
        const handle = await fs.open(temp, "wx", 0o600);
        try {
            await protectWindowsPrivateStatePath({ target: temp, type: "file" });
            await handle.writeFile(JSON.stringify({ version: 1, ...session }) + "\n");
            await handle.sync();
        }
        finally {
            await handle.close();
        }
        await fs.rename(temp, target);
    }
    finally {
        await fs.rm(temp, { force: true }).catch(() => { });
    }
}
export async function readBrowserPipeSession(base) {
    const target = descriptorPath(base);
    const before = await fs.lstat(target);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1)
        throw new Error("Browser IPC descriptor is not normal.");
    const checked = await inspectPrivateStatePath(target, { type: "file", verifyWindowsAcl: verifyWindowsPrivateStateAcl });
    if (!checked.safe)
        throw new Error("Browser IPC descriptor is not private.");
    const { data, stat } = await readBoundedNormalFile(target, { minBytes: 1, maxBytes: 1024, encoding: "utf8", requireSingleLink: true });
    if (before.dev !== stat.dev || before.ino !== stat.ino || before.ctimeMs !== stat.ctimeMs)
        throw new Error("Browser IPC descriptor changed during admission.");
    const value = JSON.parse(data);
    if (!value || typeof value !== "object" || !("version" in value) || value.version !== 1 || !("endpoint" in value) || typeof value.endpoint !== "string" || !value.endpoint.startsWith(base + "-") || !/^[a-f0-9]{32}$/u.test(value.endpoint.slice(base.length + 1)) || !("secret" in value) || !isBrowserPipeNonce(value.secret))
        throw new Error("Browser IPC descriptor is invalid.");
    return Object.freeze({ endpoint: value.endpoint, secret: value.secret });
}
export async function removeBrowserPipeSession(base, session) {
    try {
        const target = descriptorPath(base);
        const { data } = await readBoundedNormalFile(target, { maxBytes: 1024, encoding: "utf8", requireSingleLink: true });
        const value = JSON.parse(data);
        if (value.endpoint === session.endpoint && matchesBrowserPipeProof(value.secret, session.secret))
            await fs.unlink(target);
    }
    catch { /* A stale descriptor cannot authenticate to a new session. */ }
}
