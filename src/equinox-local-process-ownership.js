import path from "node:path";
import { fileURLToPath } from "node:url";
import { equinoxLocalReleaseTarget, equinoxLocalWindowsPowerShellPath } from "./equinox-local-platform.js";
import { createWindowsJobObjectLease, resolveWindowsNativeOwnedProcessGatePath } from "./equinox-local-windows-job-object.js";
function ownershipError(message, code) {
    return Object.assign(new Error(message), { code });
}
const WINDOWS_GATE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "equinox-local-windows-process-gate.ps1");
const WINDOWS_PTY_GATE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "equinox-local-windows-pty-gate.ps1");
const WINDOWS_PTY_INNER_READY_MARKER = "__EQUINOX_INNER_PTY_READY__";
function encodeWindowsOwnedProcess(command, args) {
    return Buffer.from(JSON.stringify({ command, args }), "utf8").toString("base64");
}
function encodeWindowsOwnedPty(command, args) {
    return Buffer.from(JSON.stringify({ command, args }), "utf8").toString("base64");
}
function unsupported(kind, platform) {
    return ownershipError(`Equinox Local ${kind} process ownership is not implemented on ${platform}.`, "EQUINOX_PROCESS_OWNERSHIP_UNIMPLEMENTED");
}
export function createBackgroundProcessOwnershipAdapter({ platform = process.platform, arch = process.arch, groupExists, signalGroup, } = {}) {
    equinoxLocalReleaseTarget({ platform, arch });
    if (platform === "darwin") {
        if (typeof groupExists !== "function" || typeof signalGroup !== "function") {
            throw new Error("Darwin background process ownership requires group probe and signal adapters.");
        }
        return Object.freeze({
            kind: "posix-process-group",
            implemented: true,
            detached: true,
            ownedSetExists(pid) { return groupExists(pid); },
            signalOwnedSet(pid, signal) { return signalGroup(pid, signal); },
        });
    }
    return Object.freeze({
        kind: "job-object",
        implemented: true,
        detached: false,
        async createOwnedSet() {
            return createWindowsJobObjectLease({ platform });
        },
        spawnSpec(command, args, env, bidirectional = false) {
            const nativeGate = resolveWindowsNativeOwnedProcessGatePath();
            if (nativeGate) {
                return Object.freeze({
                    command: nativeGate,
                    args: Object.freeze([bidirectional ? "--owned-stdio-gate" : "--owned-process-gate", command, ...args]),
                    env: Object.freeze({ ...env }),
                    stdin: "pipe",
                });
            }
            if (bidirectional)
                throw new Error("MCP stdio requires the packaged Windows native process gate.");
            return Object.freeze({
                command: equinoxLocalWindowsPowerShellPath(env),
                args: Object.freeze([
                    "-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", WINDOWS_GATE_PATH,
                ]),
                env: Object.freeze({
                    ...env,
                    EQUINOX_LOCAL_OWNED_PROCESS_SPEC: encodeWindowsOwnedProcess(command, args),
                }),
                stdin: "pipe",
            });
        },
        async attachAndRelease(ownedSet, child, stdioSignal) {
            const pid = child?.pid;
            if (!ownedSet || typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) {
                throw new Error("Windows owned process could not be attached before gate release.");
            }
            await ownedSet.assign(pid);
            stdioSignal?.throwIfAborted();
            await new Promise((resolve, reject) => {
                child.stdin.write("EQUINOX_GO\n", (error) => error ? reject(error) : resolve());
            });
            if (!stdioSignal)
                child.stdin.end();
        },
        async ownedSetExists(ownedSet) {
            if (!ownedSet)
                return false;
            const status = await ownedSet.status();
            return Number(status.activeProcesses) > 0;
        },
        async signalOwnedSet(ownedSet, signal) {
            if (!ownedSet)
                throw new Error("Windows Job Object ownership handle is missing.");
            await ownedSet.terminate(signal === "SIGKILL" ? 137 : 143);
        },
        async closeOwnedSet(ownedSet) {
            await ownedSet?.close?.();
        },
    });
}
export function createTerminalProcessOwnershipAdapter({ platform = process.platform, arch = process.arch, } = {}) {
    equinoxLocalReleaseTarget({ platform, arch });
    if (platform === "darwin") {
        return Object.freeze({
            kind: "posix-session-or-tty",
            implemented: true,
            requiresVerifiedOwnership: true,
            gracefulSignal: "SIGHUP",
            forceSignal: "SIGKILL",
        });
    }
    return Object.freeze({
        kind: "job-object",
        implemented: true,
        requiresVerifiedOwnership: true,
        gracefulSignal: "SIGTERM",
        forceSignal: "SIGKILL",
        async createOwnedSet() {
            return createWindowsJobObjectLease({ platform });
        },
        spawnSpec(command, args, env) {
            // The gate is the interactive session (-NoExit -File), not a launcher
            // for a second child. Preserve the explicitly selected pwsh executable.
            // Direct terminal-manager callers may still use the PS5.1 short name.
            const shell = String(command).toLowerCase() === "powershell.exe"
                ? equinoxLocalWindowsPowerShellPath(env) : command;
            const leaf = path.win32.basename(shell).toLowerCase();
            if (!path.win32.isAbsolute(shell) || (leaf !== "powershell.exe" && leaf !== "pwsh.exe")) {
                throw new Error("Windows interactive shell requires an absolute PowerShell executable.");
            }
            return Object.freeze({
                command: shell,
                args: Object.freeze([
                    // Keep the verified gate itself as the interactive ConPTY shell:
                    // no second PowerShell process or desktop console window.
                    "-NoLogo", "-NoProfile", "-NoExit", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", WINDOWS_PTY_GATE_PATH,
                ]),
                env: Object.freeze({
                    ...env,
                    EQUINOX_LOCAL_OWNED_PTY_SPEC: encodeWindowsOwnedPty(command, args),
                    EQUINOX_LOCAL_PTY_READY_MARKER: WINDOWS_PTY_INNER_READY_MARKER,
                }),
                readyMarker: WINDOWS_PTY_INNER_READY_MARKER,
            });
        },
        async attachAndRelease(ownedSet, terminal) {
            if (!ownedSet || !terminal) {
                throw new Error("Windows PTY could not be attached before gate release.");
            }
            const deadline = Date.now() + 5_000;
            let pid = typeof terminal.pid === "number" && Number.isInteger(terminal.pid) && terminal.pid > 0 ? terminal.pid : null;
            while (!pid && Date.now() < deadline) {
                await new Promise((resolve) => setTimeout(resolve, 10));
                pid = typeof terminal.pid === "number" && Number.isInteger(terminal.pid) && terminal.pid > 0 ? terminal.pid : null;
            }
            if (!pid) {
                throw new Error("Windows ConPTY process id did not become ready before Job Object assignment.");
            }
            await ownedSet.assign(pid);
            terminal.write("EQUINOX_GO\r");
            return pid;
        },
        async ownedSetExists(ownedSet) {
            if (!ownedSet)
                return false;
            const status = await ownedSet.status();
            return Number(status.activeProcesses) > 0;
        },
        async signalOwnedSet(ownedSet, signal) {
            if (!ownedSet)
                throw new Error("Windows PTY Job Object ownership handle is missing.");
            await ownedSet.terminate(signal === "SIGKILL" ? 137 : 143);
        },
        async closeOwnedSet(ownedSet) {
            await ownedSet?.close?.();
        },
    });
}
export function assertProcessOwnershipImplemented(adapter, purpose) {
    if (adapter?.implemented === true)
        return adapter;
    const kind = adapter?.kind || "unknown";
    throw ownershipError(`Equinox Local ${purpose} requires an implemented process-ownership adapter (${kind}).`, "EQUINOX_PROCESS_OWNERSHIP_UNIMPLEMENTED");
}
