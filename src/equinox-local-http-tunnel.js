import { spawn, execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
const TOKEN_ENV = "EQUINOX_LOCAL_MCP_HTTP_TOKEN";
const exec = promisify(execFile);
export async function probeMcpTunnelControlPlane({ tunnelPath, tunnelId, keyPath, cwd, env }) {
    // The shipped CLI supports a read-only metadata lookup with the runtime
    // key. This is a real authenticated network probe, not a binary version test.
    if (!/^tunnel_[a-f0-9]{32}$/u.test(tunnelId))
        throw new Error("Invalid tunnel identifier.");
    const { data } = await readBoundedNormalFile(keyPath, { minBytes: 1, maxBytes: 4096, encoding: "utf8", requireSingleLink: true, label: "Tunnel runtime key" });
    const key = data.trim();
    if (!key)
        throw new Error("Tunnel runtime key is empty.");
    try {
        await exec(tunnelPath, ["admin", "tunnels", "get", tunnelId], { cwd, env: { ...env, CONTROL_PLANE_API_KEY: key }, timeout: 15_000, maxBuffer: 256 * 1024, windowsHide: true });
    }
    catch {
        throw new Error("Tunnel control-plane probe failed.");
    }
}
function childDone(child) {
    return new Promise(resolve => {
        child.once("error", () => resolve({ code: 1, signal: null }));
        child.once("exit", (code, signal) => resolve({ code, signal }));
    });
}
async function terminate(child, done) {
    if (child.exitCode !== null || child.signalCode !== null)
        return;
    // The runtime owns an IPC channel and shuts down on its disconnect.
    // Do not concurrently trigger the stdin and signal shutdown paths.
    if (child.connected) {
        try {
            child.disconnect();
        }
        catch {
            child.kill("SIGTERM");
        }
    }
    else
        child.kill("SIGTERM");
    let timer;
    await Promise.race([done, new Promise(resolve => { timer = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 5000); })]);
    if (timer)
        clearTimeout(timer);
}
/** The existing application owner supervises this single foreground pair.
 * No second tunnel, external browser, detached watchdog or provider secret
 * enters the MCP listener. The private listener gets a new token per launch. */
export async function runMcpHttpTunnel(options) {
    const { nodePath, serverPath, tunnelPath, profile, profileDir, tunnelId, keyPath, cwd } = options;
    if (![nodePath, serverPath, tunnelPath, profileDir, keyPath, cwd].every(value => path.isAbsolute(value)) ||
        !/^[a-z0-9][a-z0-9-]{0,31}$/u.test(profile) || !/^tunnel_[a-f0-9]{32}$/u.test(tunnelId))
        throw new Error("Invalid private HTTP tunnel configuration.");
    const env = { ...options.env, [TOKEN_ENV]: randomBytes(32).toString("hex"), EQUINOX_LOCAL_SUPERVISOR_MODE: "tunnel" };
    const runtime = spawn(nodePath, [serverPath], { cwd, env, shell: false, windowsHide: true, stdio: ["pipe", "inherit", "inherit", "ipc"] });
    const runtimeDone = childDone(runtime);
    let tunnel;
    let tunnelDone;
    let terminatingSignal = null;
    let stopped = false;
    const abort = new AbortController();
    let closing = null;
    const closePair = () => closing ??= Promise.all([terminate(runtime, runtimeDone),
        tunnel && tunnelDone ? terminate(tunnel, tunnelDone) : Promise.resolve()]);
    const onSignal = (signal) => {
        terminatingSignal = signal;
        stopped = true;
        abort.abort();
        void closePair();
    };
    const onTerm = () => onSignal("SIGTERM"), onInt = () => onSignal("SIGINT");
    process.once("SIGTERM", onTerm);
    process.once("SIGINT", onInt);
    try {
        const port = await new Promise((resolve, reject) => {
            const cleanup = () => { clearTimeout(timer); runtime.off("message", message); abort.signal.removeEventListener("abort", aborted); };
            const failed = () => { cleanup(); reject(new Error("Private MCP runtime did not start.")); };
            const aborted = () => failed();
            const message = (value) => {
                const info = value;
                if (info?.type !== "equinox-mcp-http-ready" || typeof info.port !== "number" ||
                    !Number.isSafeInteger(info.port) || info.port < 1 || info.port > 65535)
                    return;
                cleanup();
                resolve(info.port);
            };
            const timer = setTimeout(failed, 60_000);
            runtime.on("message", message);
            abort.signal.addEventListener("abort", aborted, { once: true });
            void runtimeDone.then(failed);
        });
        if (stopped)
            throw new Error("Private MCP startup stopped.");
        const initEnv = { ...env };
        delete initEnv[TOKEN_ENV];
        await exec(tunnelPath, ["init", "--force", "--sample", "sample_mcp_remote_no_auth", "--profile", profile,
            "--profile-dir", profileDir, "--tunnel-id", tunnelId, "--control-plane-api-key-ref", "file:" + keyPath,
            "--mcp-server-url", "http://127.0.0.1:" + port + "/mcp", "--health-listen-addr", "127.0.0.1:0"], { cwd, env: initEnv, timeout: 15_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true, signal: abort.signal });
        if (stopped || runtime.exitCode !== null || runtime.signalCode !== null)
            throw new Error("Private MCP runtime exited.");
        tunnel = spawn(tunnelPath, ["run", "--profile", profile, "--profile-dir", profileDir,
            "--forward-request-id", "mcp", "--mcp.oauth-discovery", "disabled",
            "--mcp.extra-headers", "X-Equinox-Tunnel-Key: env:" + TOKEN_ENV,
            "--mcp.discovery-extra-headers", "X-Equinox-Tunnel-Key: env:" + TOKEN_ENV,
            "--mcp.startup-wait-timeout", "15s"], { cwd, env, shell: false, windowsHide: true, stdio: ["ignore", "inherit", "inherit"] });
        tunnelDone = childDone(tunnel);
        const result = await Promise.race([runtimeDone, tunnelDone]);
        return { ...result, terminatingSignal };
    }
    catch {
        if (terminatingSignal)
            return { code: null, signal: terminatingSignal, terminatingSignal };
        throw new Error("Private HTTP MCP tunnel could not start.");
    }
    finally {
        process.off("SIGTERM", onTerm);
        process.off("SIGINT", onInt);
        await closePair();
    }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const [serverPath, tunnelPath, profile, profileDir, tunnelId, keyPath, cwd] = process.argv.slice(2);
    if (!serverPath || !tunnelPath || !profile || !profileDir || !tunnelId || !keyPath || !cwd)
        throw new Error("Missing source tunnel launch arguments.");
    try {
        const result = await runMcpHttpTunnel({ nodePath: process.execPath, serverPath, tunnelPath, profile, profileDir, tunnelId, keyPath, cwd, env: process.env });
        process.exitCode = result.terminatingSignal ? 0 : result.code ?? 1;
    }
    catch {
        process.stderr.write("Equinox Local private HTTP tunnel could not start.\n");
        process.exitCode = 1;
    }
}
