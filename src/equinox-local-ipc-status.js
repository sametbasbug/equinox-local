import fs from "node:fs/promises";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
import net from "node:net";
import path from "node:path";
import { equinoxLocalPlatformPaths } from "./equinox-local-platform.js";
import { verifyWindowsPrivateStateAcl, inspectPrivateStatePath } from "./equinox-local-private-state.js";
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
export function parseNativeHealthStatus(value, expectedPid) {
    const status = record(record(value)?.status), health = record(status?.health), server = record(status?.server), installation = record(status?.installation);
    if (!health || !server || !installation || typeof health.state !== "string" || typeof server.version !== "string" || typeof installation.kind !== "string" || typeof installation.target !== "string" || typeof installation.sourceSha !== "string" || typeof installation.mainNativeSha !== "string" || (expectedPid !== undefined && server.pid !== expectedPid))
        throw new Error("Private status responder identity or health fields are invalid.");
    return { status: { health: { state: health.state }, server: { version: server.version, ...(typeof server.pid === "number" ? { pid: server.pid } : {}) }, installation: { kind: installation.kind, target: installation.target, sourceSha: installation.sourceSha, mainNativeSha: installation.mainNativeSha } } };
}
// The signed installer and updater validate the RESPONDING process identity,
// not a public loopback port. Reuse the already-running authenticated CLI
// socket and its fixed Control Center status operation; this is not another
// listener or generic IPC/command client.
export async function readEquinoxLocalPrivateStatus() {
    const platform = process.platform;
    if (platform !== "darwin" && platform !== "win32")
        throw new Error("Unsupported private status platform.");
    const directory = equinoxLocalPlatformPaths({ platform }).stateRoot;
    const descriptorPath = path.join(directory, "cli-ipc.json");
    const before = await fs.lstat(descriptorPath);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1)
        throw new Error("Private status discovery file is not normal.");
    const inspected = platform === "win32" ? await inspectPrivateStatePath(descriptorPath, { platform, type: "file", verifyWindowsAcl: verifyWindowsPrivateStateAcl }) : null;
    if (inspected && !inspected.safe)
        throw new Error("Private status discovery file is not private.");
    const { data, stat } = await readBoundedNormalFile(descriptorPath, { minBytes: 1, maxBytes: 8192, encoding: "utf8", requireSingleLink: true, label: "Private status discovery file" });
    if (before.dev !== stat.dev || before.ino !== stat.ino || before.ctimeMs !== stat.ctimeMs || (platform === "darwin" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)))
        throw new Error("Private status discovery file changed or is not user-owned.");
    const descriptor = record(JSON.parse(data));
    if (!descriptor || descriptor.version !== 1 || typeof descriptor.endpoint !== "string" ||
        typeof descriptor.token !== "string" || !/^[a-f0-9]{64}$/u.test(descriptor.token) ||
        !Number.isSafeInteger(descriptor.pid) || Number(descriptor.pid) < 1) {
        throw new Error("Private status discovery identity is invalid.");
    }
    const endpoint = descriptor.endpoint;
    if (platform === "darwin") {
        const uid = process.getuid?.();
        const parent = path.dirname(endpoint);
        if (typeof uid !== "number" ||
            !new RegExp(`^/tmp/equinox-local-${uid}(?:-[a-z0-9][a-z0-9-]{0,31})?$`, "u").test(parent) ||
            path.basename(endpoint) !== "cli.sock")
            throw new Error("Private status socket is not trusted.");
        const stat = await fs.lstat(parent);
        if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 0o077) !== 0) {
            throw new Error("Private status socket parent is not private.");
        }
    }
    else if (!/^\\\\\.\\pipe\\equinox-local-cli-[a-f0-9]{32}$/u.test(endpoint)) {
        throw new Error("Private status pipe identity is invalid.");
    }
    const request = JSON.stringify({ token: descriptor.token, action: "control.request", method: "GET",
        path: "/api/v1/status", backgroundRefresh: true });
    return await new Promise((resolve, reject) => {
        const socket = net.createConnection(endpoint);
        socket.setEncoding("utf8");
        let settled = false;
        let data = "";
        const fail = (error) => {
            if (settled)
                return;
            settled = true;
            socket.destroy();
            reject(error);
        };
        socket.setTimeout(3_000, () => fail(new Error("Private status request timed out.")));
        socket.once("connect", () => socket.write(`${request}\n`));
        socket.on("data", (chunk) => {
            if (settled)
                return;
            data += chunk;
            if (Buffer.byteLength(data, "utf8") > 2 * 1024 * 1024) {
                fail(new Error("Private status reply exceeded its size limit."));
                return;
            }
            const line = data.indexOf("\n");
            if (line < 0)
                return;
            try {
                const envelope = record(JSON.parse(data.slice(0, line))), result = record(envelope?.result), body = record(result?.body);
                if (envelope?.ok !== true || result?.status !== 200 || body?.ok !== true)
                    throw new Error("Private Control Center status is unavailable.");
                const status = parseNativeHealthStatus(body, Number(descriptor.pid));
                settled = true;
                socket.end();
                resolve(status);
            }
            catch (error) {
                fail(error instanceof Error ? error : new Error("Private status reply is invalid."));
            }
        });
        socket.once("error", (error) => fail(error));
        socket.once("end", () => fail(new Error("Private status socket closed before replying.")));
    });
}
