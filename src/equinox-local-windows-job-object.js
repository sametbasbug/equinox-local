import { randomUUID } from "node:crypto";
import { spawn as nodeSpawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { equinoxLocalWindowsPowerShellPath } from "./equinox-local-platform.js";
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_STDERR_CHARS = 16_384;
const MAX_RESPONSE_CHARS = 64 * 1024;
function defaultHelperLaunchSpec() {
    const override = String(process.env.EQUINOX_WINDOWS_JOB_OBJECT_HELPER_PATH ?? "").trim();
    if (override)
        return Object.freeze({ command: override, args: Object.freeze([]) });
    const moduleRoot = path.dirname(fileURLToPath(import.meta.url));
    const nativeHelper = path.join(moduleRoot, "runtime", "job", "equinox-local-job-object-helper.exe");
    if (existsSync(nativeHelper))
        return Object.freeze({ command: nativeHelper, args: Object.freeze([]) });
    const developerFallback = path.join(moduleRoot, "equinox-local-windows-job-object.ps1");
    if (existsSync(developerFallback)) {
        return Object.freeze({
            command: equinoxLocalWindowsPowerShellPath(),
            args: Object.freeze(["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", developerFallback]),
        });
    }
    return Object.freeze({ command: nativeHelper, args: Object.freeze([]) });
}
// The new native gate must be paired with its exact native ABI marker;
// source-only Main upgrades over an older native helper retain the legacy gate.
export function resolveWindowsNativeOwnedProcessGatePath({ fileExists = existsSync } = {}) {
    const launch = defaultHelperLaunchSpec();
    if (!/equinox-local-job-object-helper\.exe$/iu.test(launch.command))
        return null;
    const marker = path.join(path.dirname(launch.command), "owned-process-gate-v1.marker");
    return fileExists(marker) ? launch.command : null;
}
function boundedTail(current, addition) {
    const combined = current + String(addition ?? "");
    return combined.length <= MAX_STDERR_CHARS ? combined : combined.slice(-MAX_STDERR_CHARS);
}
export async function createWindowsJobObjectLease({ platform = process.platform, helperPath = null, spawnImpl = nodeSpawn, timeoutMs = DEFAULT_TIMEOUT_MS, } = {}) {
    if (platform !== "win32")
        throw new Error("Windows Job Object leases are available only on win32.");
    if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30_000)
        throw new Error("Windows Job Object timeout is invalid.");
    const launch = helperPath
        ? Object.freeze({ command: helperPath, args: Object.freeze([]) })
        : defaultHelperLaunchSpec();
    const child = spawnImpl(launch.command, [...launch.args], {
        windowsHide: true,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
    });
    let stderr = "";
    let stdoutBuffer = "";
    let closed = false;
    let closing = false;
    const pending = new Map();
    let helperClosed = false;
    const helperExit = new Promise((resolve) => {
        child.once("close", () => { helperClosed = true; resolve(); });
    });
    const waitForHelperExit = (timeout) => {
        if (helperClosed)
            return Promise.resolve(true);
        return new Promise((resolve) => {
            const timer = setTimeout(() => resolve(false), timeout);
            void helperExit.then(() => { clearTimeout(timer); resolve(true); });
        });
    };
    const retireHelper = async () => {
        closing = true;
        try {
            child.stdin?.end();
        }
        catch { /* Owned-child exit remains the required proof. */ }
        if (!await waitForHelperExit(1_000)) {
            try {
                if (!child.killed)
                    child.kill();
            }
            catch { /* Observe a concurrent exit below. */ }
            if (!await waitForHelperExit(1_000))
                throw new Error("Windows Job Object helper did not terminate; ownership cleanup is unconfirmed.");
        }
        closed = true;
    };
    child.stderr?.on("data", (chunk) => { stderr = boundedTail(stderr, chunk); });
    const failAll = (error) => {
        for (const { reject, timer } of pending.values()) {
            clearTimeout(timer);
            reject(error);
        }
        pending.clear();
    };
    const failInput = (error) => {
        closed = true;
        const wrapped = new Error(`Windows Job Object helper input failed: ${error?.message || error}`);
        failAll(wrapped);
        return wrapped;
    };
    child.stdin?.on("error", failInput);
    child.once("error", (error) => {
        closed = true;
        failAll(error);
    });
    child.once("exit", (code, signal) => {
        closed = true;
        // The native helper replies to close and exits 0 immediately. Wait for
        // its stdout pipe to drain before treating the expected exit as a loss.
        if (!closing || code !== 0 || signal != null) {
            failAll(new Error(`Windows Job Object helper exited unexpectedly (${code ?? "null"}/${signal ?? "null"}). ${stderr}`.trim()));
        }
    });
    child.once("close", (code, signal) => {
        closed = true;
        if (pending.size > 0) {
            failAll(new Error("Windows Job Object helper closed before acknowledging its request."));
        }
    });
    const waitReady = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            pending.delete("__ready__");
            reject(new Error(`Windows Job Object helper readiness timed out. ${stderr}`.trim()));
        }, timeoutMs);
        timer.unref?.();
        pending.set("__ready__", { resolve, reject, timer });
    });
    child.stdout?.setEncoding("utf8");
    const failOutput = () => {
        closed = true;
        stdoutBuffer = "";
        failAll(new Error("Windows Job Object helper response exceeds the protocol limit."));
        try {
            child.kill();
        }
        catch { /* close() still verifies ownership cleanup. */ }
    };
    child.stdout?.on("data", (chunk) => {
        if (closed && !closing)
            return;
        stdoutBuffer += String(chunk ?? "");
        while (true) {
            const newline = stdoutBuffer.indexOf("\n");
            if (newline < 0) {
                if (stdoutBuffer.length > MAX_RESPONSE_CHARS)
                    failOutput();
                break;
            }
            if (newline > MAX_RESPONSE_CHARS) {
                failOutput();
                break;
            }
            const line = stdoutBuffer.slice(0, newline).trim();
            stdoutBuffer = stdoutBuffer.slice(newline + 1);
            if (!line)
                continue;
            let response;
            try {
                response = JSON.parse(line);
            }
            catch {
                continue;
            }
            const key = response.ready === true ? "__ready__" : String(response.id ?? "");
            const request = pending.get(key);
            if (!request)
                continue;
            pending.delete(key);
            clearTimeout(request.timer);
            if (response.ok === true)
                request.resolve(response);
            else
                request.reject(new Error(String(response.error || "Windows Job Object helper request failed.")));
        }
    });
    try {
        await waitReady;
    }
    catch (error) {
        try {
            await retireHelper();
        }
        catch (cleanupError) {
            throw new AggregateError([error, cleanupError], "Windows Job Object readiness and helper cleanup failed.");
        }
        throw error;
    }
    const request = (op, payload = {}) => {
        if (closed || !child.stdin?.writable)
            return Promise.reject(new Error("Windows Job Object helper is not available."));
        const id = randomUUID();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`Windows Job Object ${op} timed out. ${stderr}`.trim()));
            }, timeoutMs);
            timer.unref?.();
            pending.set(id, { resolve, reject, timer });
            child.stdin.write(`${JSON.stringify({ id, op, ...payload })}\n`, (error) => {
                if (!error)
                    return;
                failInput(error);
            });
        });
    };
    return Object.freeze({
        kind: "job-object",
        helperPid: Number.isInteger(child.pid) ? child.pid : null,
        async assign(pid) {
            if (!Number.isInteger(pid) || pid <= 0)
                throw new Error("Windows Job Object assignment requires a positive PID.");
            return request("assign", { pid });
        },
        async status() { return request("status"); },
        async terminate(exitCode = 1) {
            if (!Number.isInteger(exitCode) || exitCode < 0 || exitCode > 0xffffffff)
                throw new Error("Windows Job Object exit code is invalid.");
            return request("terminate", { exitCode });
        },
        async close() {
            if (helperClosed)
                return;
            closing = true;
            try {
                if (!closed && child.stdin?.writable)
                    await request("close");
            }
            catch {
                // A failed acknowledgement is safe only after the actual helper exits and closes its kernel job.
            }
            finally {
                await retireHelper();
            }
        },
    });
}
