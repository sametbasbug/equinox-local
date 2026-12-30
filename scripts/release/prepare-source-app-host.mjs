import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { buildSourceMacDesktopPayload } from "./package-macos-desktop.mjs";
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { equinoxLocalAppExecutablePath, equinoxLocalAppRuntimeWrapperPath, launchAgentLogMaintenanceShell, } from "../../src/equinox-local-app-host.js";
import { synchronizeEquinoxLocalNativeAppHost } from "../../src/equinox-local-native-app-host.js";
import { EQUINOX_LOCAL_NATIVE_APP_SHELL_VERSION } from "../../src/equinox-local-native-app.js";
import { EQUINOX_LOCAL_NODE_VERSION, EQUINOX_LOCAL_TUNNEL_CLIENT_VERSION, EQUINOX_LOCAL_PEEKABOO_VERSION, } from "../../src/equinox-local-runtime-versions.js";
import { readBoundedNormalFile, sameStableFile } from "../../src/equinox-local-safe-file.js";
import { retireOwnedSourceRuntimeVersions } from "./source-runtime-retention.mjs";
import { readSourceRuntimeConfig } from "../../src/equinox-local-source-runtime.js";
import { readLegacyMacShellPreferences, retainLegacyMacShellPending } from "../../src/equinox-local-macos-installer.js";
import { requestDesktopUpdateShutdown } from "../../src/equinox-local-desktop-control.js";
import { equinoxBrowserSocketDirectory } from "../../src/equinox-browser-socket.js";
import { setTimeout as sleep } from "node:timers/promises";
function shellQuote(value) {
    return `'${String(value).replaceAll("'", `'\"'\"'`)}'`;
}
function xmlEscape(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}
async function assertPrivateDirectory(directory, { fsImpl = fs, uid = typeof process.getuid === "function" ? process.getuid() : null } = {}) {
    await fsImpl.mkdir(directory, { recursive: true, mode: 0o700 });
    const stat = await fsImpl.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink())
        throw new Error("Source app-host directory is unsafe.");
    if (Number.isInteger(uid) && stat.uid !== uid)
        throw new Error("Source app-host directory ownership is invalid.");
    if ((stat.mode & 0o022) !== 0)
        throw new Error("Source app-host directory must not be group/world writable.");
}
async function atomicWrite(filePath, content, mode, { fsImpl = fs } = {}) {
    const parent = path.dirname(filePath);
    await assertPrivateDirectory(parent, { fsImpl });
    const temporary = path.join(parent, `.equinox-source-app-${randomBytes(8).toString("hex")}.tmp`);
    const handle = await fsImpl.open(temporary, "wx", mode);
    try {
        try {
            await handle.writeFile(content, "utf8");
            await handle.sync();
            await handle.chmod(mode);
        }
        finally {
            await handle.close();
        }
        await fsImpl.rename(temporary, filePath);
    }
    catch (error) {
        await fsImpl.rm(temporary, { force: true }).catch(() => { });
        throw error;
    }
}
async function assertSourceLauncher(sourceLauncher, { fsImpl = fs, uid = typeof process.getuid === "function" ? process.getuid() : null } = {}) {
    const stat = await fsImpl.lstat(sourceLauncher);
    if (!stat.isFile() || stat.isSymbolicLink())
        throw new Error("Developer source launcher is unsafe.");
    if (Number.isInteger(uid) && stat.uid !== uid)
        throw new Error("Developer source launcher ownership is invalid.");
    if ((stat.mode & 0o022) !== 0)
        throw new Error("Developer source launcher must not be group/world writable.");
}
export function sourceAppRuntimeWrapper(sourceLauncher, peekabooPath = "", { nodePath = process.execPath, configPath = "", tunnelClient = "", tunnelRuntime = "", privateCompositionModule = "", privateCompositionRoot = "", sourceLauncherOwnsLifecycle = false, legacyManualPeekabooDaemon = false, } = {}) {
    const watchdogPath = fileURLToPath(new URL("./watch-source-runtime.mjs", import.meta.url));
    const watchdogCommand = `${shellQuote(nodePath)} ${shellQuote(watchdogPath)} ${shellQuote(configPath)}`;
    const sourceLifecycleCommand = sourceLauncherOwnsLifecycle
        ? `/bin/zsh ${shellQuote(sourceLauncher)} &\nRUNTIME_WATCHDOG_PID=$!\nwait \"$RUNTIME_WATCHDOG_PID\"`
        : `/bin/zsh ${shellQuote(sourceLauncher)}\n# Watch the tunnel, not Peekaboo or remote network readiness.\n${watchdogCommand} &\nRUNTIME_WATCHDOG_PID=$!\nwait \"$RUNTIME_WATCHDOG_PID\"`;
    const pinnedPeekaboo = peekabooPath ? shellQuote(peekabooPath) : '""';
    const stopTunnelRuntime = tunnelClient && tunnelRuntime
        ? `${shellQuote(tunnelClient)} runtimes stop ${shellQuote(tunnelRuntime)} >/dev/null 2>&1 || true`
        : ":";
    const privateCompositionEnvironment = privateCompositionModule && privateCompositionRoot
        ? `export EQUINOX_LOCAL_PRIVATE_COMPOSITION_MODULE=${shellQuote(privateCompositionModule)}\nexport EQUINOX_LOCAL_PRIVATE_COMPOSITION_ROOT=${shellQuote(privateCompositionRoot)}\n`
        : "unset EQUINOX_LOCAL_PRIVATE_COMPOSITION_MODULE\nunset EQUINOX_LOCAL_PRIVATE_COMPOSITION_ROOT\n";
    const logMaintenance = launchAgentLogMaintenanceShell({
        stdoutName: "Equinox Local Source.log",
        stderrName: "Equinox Local Source.error.log",
    });
    // The pinned MCP process runs --no-remote with its own in-process
    // daemon. The old standalone manual Bridge listener was not used by EL.
    // Retain its exact shell text only to recognize pre-update Source files.
    const legacyDaemonState = legacyManualPeekabooDaemon ? 'PEEKABOO_DAEMON_PID=""\n' : "";
    const legacyDaemonCleanup = legacyManualPeekabooDaemon
        ? `\n  if [ -n "$PEEKABOO_DAEMON_PID" ]; then\n    kill "$PEEKABOO_DAEMON_PID" >/dev/null 2>&1 || true\n    wait "$PEEKABOO_DAEMON_PID" 2>/dev/null || true\n  fi` : "";
    const legacyDaemonLaunch = legacyManualPeekabooDaemon
        ? `\n  "$PEEKABOO" daemon run --mode manual --no-remote --log-level warning &\n  PEEKABOO_DAEMON_PID=$!` : "";
    return `#!/bin/bash\nset -euo pipefail\numask 077\n${logMaintenance}exec >>\"$HOME/Library/Logs/Equinox Local Source.log\" 2>>\"$HOME/Library/Logs/Equinox Local Source.error.log\"\nRUNTIME_HOST_PID=$PPID\nPEEKABOO=${pinnedPeekaboo}\n${legacyDaemonState}RUNTIME_WATCHDOG_PID=\"\"\nPARENT_WATCHDOG_PID=\"\"\n\ncleanup() {\n  if [ -n \"$RUNTIME_WATCHDOG_PID\" ]; then\n    kill \"$RUNTIME_WATCHDOG_PID\" >/dev/null 2>&1 || true\n    wait \"$RUNTIME_WATCHDOG_PID\" 2>/dev/null || true\n  fi\n  if [ -n \"$PARENT_WATCHDOG_PID\" ]; then\n    kill \"$PARENT_WATCHDOG_PID\" >/dev/null 2>&1 || true\n    wait \"$PARENT_WATCHDOG_PID\" 2>/dev/null || true\n  fi\n  ${stopTunnelRuntime}${legacyDaemonCleanup}\n}\nshutdown() {\n  exit 0\n}\ntrap cleanup EXIT\ntrap shutdown INT TERM HUP\n\nwatch_runtime_host() {\n  local log_check_ticks=0\n  while kill -0 \"$RUNTIME_HOST_PID\" >/dev/null 2>&1; do\n    sleep 1\n    log_check_ticks=$((log_check_ticks + 1))\n    if [ \"$log_check_ticks\" -ge \"$LAUNCH_LOG_CHECK_INTERVAL_SECONDS\" ]; then\n      maintain_launch_logs\n      log_check_ticks=0\n    fi\n  done\n  kill -TERM \"$$\" >/dev/null 2>&1 || true\n}\nwatch_runtime_host &\nPARENT_WATCHDOG_PID=$!\n\nif [ -n \"$PEEKABOO\" ] && [ -x \"$PEEKABOO\" ]; then\n  export EQUINOX_PEEKABOO_PATH=\"$PEEKABOO\"${legacyDaemonLaunch}\nfi\n${privateCompositionEnvironment}${sourceLifecycleCommand}\n`;
}
export function sourceLaunchAgentPlist({ homeDir, label }) {
    const appExecutable = equinoxLocalAppExecutablePath(homeDir);
    const logsDir = path.join(homeDir, "Library", "Logs");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n  <key>Label</key>\n  <string>${xmlEscape(label)}</string>\n  <key>ProgramArguments</key>\n  <array>\n    <string>${xmlEscape(appExecutable)}</string>\n  </array>\n  <key>EnvironmentVariables</key>\n  <dict>\n    <key>EQUINOX_LOCAL_RUNTIME_HOST</key>\n    <string>1</string>\n  </dict>\n  <key>RunAtLoad</key>\n  <true/>\n  <key>KeepAlive</key>\n  <true/>\n  <key>ThrottleInterval</key>\n  <integer>30</integer>\n  <key>ProcessType</key>\n  <string>Background</string>\n  <key>StandardOutPath</key>\n  <string>${xmlEscape(path.join(logsDir, "Equinox Local Source.log"))}</string>\n  <key>StandardErrorPath</key>\n  <string>${xmlEscape(path.join(logsDir, "Equinox Local Source.error.log"))}</string>\n</dict>\n</plist>\n`;
}
const execFile = promisify(execFileCallback);
// The current backend uses owned Unix sockets, not the retired dashboard
// TCP port. Refuse a live private endpoint even after its Electron owner has
// exited; a stale socket with no listener is harmless.
async function sourceRuntimeSocketBusy() {
    const directory = equinoxBrowserSocketDirectory({ namespace: process.env.EQUINOX_LOCAL_BROWSER_SOCKET_NAMESPACE });
    const parent = await fs.lstat(directory).catch((error) => {
        if (error.code === "ENOENT")
            return null;
        throw error;
    });
    if (!parent)
        return false;
    if (!parent.isDirectory() || parent.isSymbolicLink() || parent.uid !== process.getuid() || (parent.mode & 0o077) !== 0)
        throw new Error("Source runtime socket directory is not private.");
    for (const name of ["cli.sock", "browser.sock"]) {
        const endpoint = path.join(directory, name);
        const stat = await fs.lstat(endpoint).catch((error) => {
            if (error.code === "ENOENT")
                return null;
            throw error;
        });
        if (!stat)
            continue;
        if (!stat.isSocket() || stat.isSymbolicLink() || stat.uid !== process.getuid())
            throw new Error("Source runtime socket is not owned.");
        const active = await new Promise((resolve, reject) => {
            const socket = net.createConnection(endpoint);
            const timer = setTimeout(() => finish(true), 500);
            const finish = (value, error) => {
                clearTimeout(timer);
                socket.destroy();
                if (error)
                    reject(error);
                else
                    resolve(value);
            };
            socket.once("connect", () => finish(true));
            socket.once("error", (error) => ["ENOENT", "ECONNREFUSED"].includes(error.code ?? "") ? finish(false) : finish(true, error));
        });
        if (active)
            return true;
    }
    return false;
}
async function assertSourceOwnersStopped(homeDir, label) {
    const options = { timeout: 10_000, maxBuffer: 4 * 1024 * 1024 };
    const executable = equinoxLocalAppExecutablePath(homeDir);
    const processes = await execFile("/bin/ps", ["-axww", "-o", "comm="], options);
    if (String(processes.stdout).split("\n").some((command) => command.trim() === executable))
        throw new Error("Stop the canonical applet owner before source Electron preparation.");
    for (const job of new Set([label, "dev.equinox.local"])) {
        try {
            await execFile("/bin/launchctl", ["print", `gui/${process.getuid()}/${job}`], options);
        }
        catch (error) {
            const failure = error;
            if (failure.code === 113 && /Could not find service/u.test(String(failure.stderr)))
                continue;
            throw error;
        }
        throw new Error("Configured Source or canonical managed job is still loaded; replacement refused.");
    }
    if (await sourceRuntimeSocketBusy())
        throw new Error("Source runtime IPC is still active; replacement refused.");
}
async function assertNoManagedPlist(homeDir, sourceLabel, fsImpl) {
    if (sourceLabel === "dev.equinox.local")
        return; // Its exact Source content is admitted separately.
    try {
        await fsImpl.lstat(path.join(homeDir, "Library", "LaunchAgents", "dev.equinox.local.plist"));
    }
    catch (error) {
        if (error.code === "ENOENT")
            return;
        throw error;
    }
    throw new Error("Canonical managed LaunchAgent conflicts with Source preparation.");
}
// Admit only exact generated wrapper variants: current, standalone-daemon
// predecessor, and their historical literal-backslash-n log separator.
function sourceWrapperPredecessors(...contents) {
    return [...new Set(contents.flatMap(content => {
            const legacy = content.replace(/(  cap_launch_log [^\n]+)\n(  cap_launch_log [^\n]+)/u, "$1\\n$2");
            return legacy === content ? [content] : [content, legacy];
        }))];
}
async function admittedExactSourceFile(target, contents, fsImpl) {
    const parent = path.dirname(target);
    let directory;
    try {
        directory = await fsImpl.lstat(parent);
    }
    catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT")
            return null;
        throw error;
    }
    if (!path.isAbsolute(target) || await fsImpl.realpath(parent) !== parent || !directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== process.getuid() || (directory.mode & 0o022) !== 0)
        throw new Error("Configured Source file directory is unsafe.");
    const expected = contents.map(value => Buffer.from(value, "utf8"));
    const maximum = Math.max(...expected.map(value => value.length));
    let handle;
    try {
        handle = await fsImpl.open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    }
    catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT")
            return null;
        throw error;
    }
    try {
        const stat = await handle.stat();
        const normal = (value) => value.isFile() && value.nlink === 1 && value.uid === process.getuid() && (value.mode & 0o077) === 0 && expected.some(expectedValue => expectedValue.length === value.size);
        if (!normal(stat))
            throw new Error("Configured Source input is not a private owned normal file.");
        const bytes = Buffer.alloc(maximum + 1);
        let count = 0;
        while (count < bytes.length) {
            const read = await handle.read(bytes, count, bytes.length - count, null);
            if (!read.bytesRead)
                break;
            count += read.bytesRead;
        }
        const after = await handle.stat();
        const named = await fsImpl.lstat(target);
        if (!normal(after) || !normal(named) || named.isSymbolicLink() || after.dev !== stat.dev || after.ino !== stat.ino || named.dev !== stat.dev || named.ino !== stat.ino || after.size !== stat.size || named.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs || named.mtimeMs !== stat.mtimeMs || named.ctimeMs !== stat.ctimeMs || count !== stat.size || !expected.some(value => bytes.subarray(0, count).equals(value)))
            throw new Error("Configured Source input is not the exact unchanged owned program file.");
        return { target, dev: stat.dev, ino: stat.ino, size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs };
    }
    finally {
        await handle.close();
    }
}
function sameSourceReference(a, b) {
    if (!a.isSymbolicLink())
        return sameStableFile(a, b);
    return b.isSymbolicLink() && a.dev === b.dev && a.ino === b.ino && a.uid === b.uid && a.gid === b.gid &&
        a.mode === b.mode && a.nlink === b.nlink && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}
// Read only known generated product launcher files. An unexpected or
// inaccessible identity means retention must skip, not reinterpret it.
async function sourceRetentionReference(file, fsImpl, expectedLink) {
    let stat;
    try {
        stat = await fsImpl.lstat(file);
    }
    catch (error) {
        if (error.code === "ENOENT")
            return [];
        throw error;
    }
    const uid = process.getuid();
    if (!path.isAbsolute(file) || stat.uid !== uid || await fsImpl.realpath(path.dirname(file)) !== path.dirname(file))
        throw new Error("Unexpected Source reference identity.");
    // Only the known product CLI alias may be followed, and only to its exact
    // generated launcher. All other references must be normal canonical files.
    const alias = stat.isSymbolicLink();
    if (alias && (!expectedLink || await fsImpl.readlink(file) !== expectedLink))
        throw new Error("Unexpected Source reference alias.");
    const target = alias ? expectedLink : file;
    if (await fsImpl.realpath(file) !== target)
        throw new Error("Unadmitted Source reference target.");
    const actual = await fsImpl.lstat(target);
    if (!actual.isFile() || actual.isSymbolicLink() || actual.uid !== uid || actual.nlink !== 1 ||
        (actual.mode & 0o022) !== 0)
        throw new Error("Unadmitted Source reference.");
    const { data } = await readBoundedNormalFile(target, { fsImpl, maxBytes: 256 * 1024, encoding: "utf8", requireSingleLink: true, requireStable: true, expectedStat: actual });
    if (!sameSourceReference(stat, await fsImpl.lstat(file)) || !sameStableFile(actual, await fsImpl.lstat(target)) ||
        await fsImpl.realpath(file) !== target ||
        alias && await fsImpl.readlink(file) !== expectedLink)
        throw new Error("Source reference changed.");
    return [target, data];
}
// Resolve Node only through the known generated alias or an exact canonical
// version executable path. Never read the executable or follow another alias.
async function sourceRetentionNodeReference(file, launcher, nodeRoot, fsImpl) {
    if (!path.isAbsolute(file) || await fsImpl.realpath(path.dirname(file)) !== path.dirname(file))
        throw new Error("Unadmitted Source Node reference.");
    const stat = await fsImpl.lstat(file), uid = process.getuid();
    const alias = stat.isSymbolicLink();
    if (stat.uid !== uid || alias && (file !== launcher || await fsImpl.readlink(file) !== path.join(nodeRoot, "current", "bin", "node")))
        throw new Error("Unexpected Source Node alias.");
    const target = await fsImpl.realpath(file);
    const rel = path.relative(path.join(nodeRoot, "versions"), target);
    if (!new RegExp("^\\d+\\.\\d+\\.\\d+-darwin-" + process.arch + "/bin/node$", "u").test(rel) ||
        !alias && target !== file)
        throw new Error("Unadmitted versioned Source Node reference.");
    const actual = await fsImpl.lstat(target);
    if (!actual.isFile() || actual.isSymbolicLink() || actual.uid !== uid || actual.nlink !== 1 ||
        (actual.mode & 0o022) !== 0 || (actual.mode & 0o111) === 0 ||
        !sameSourceReference(stat, await fsImpl.lstat(file)) || !sameStableFile(actual, await fsImpl.lstat(target)) ||
        await fsImpl.realpath(file) !== target || alias && await fsImpl.readlink(file) !== path.join(nodeRoot, "current", "bin", "node"))
        throw new Error("Source Node reference changed.");
    return target;
}
// Electron's Source owner restarts its wrapper without the old LaunchAgent
// preflight. Synchronize pinned helper binaries and rewrite only the exact
// previously generated Source wrapper before asking Electron to restart it.
export async function synchronizeSourceDesktopRuntimes({ configPath = process.env.EQUINOX_LOCAL_DEV_RUNTIME_CONFIG, homeDir = os.homedir(), nodePath = process.env.EQUINOX_LOCAL_DEV_NODE || path.join(homeDir, ".local", "share", "equinox-local-developer", "bin", "node"), fsImpl = fs, } = {}) {
    const before = await readSourceRuntimeConfig({ configPath, fsImpl });
    if (!before.configured)
        throw new Error("Developer runtime config is missing.");
    const render = (config, legacyManualPeekabooDaemon = false) => sourceAppRuntimeWrapper(config.sourceLauncher, config.peekabooPath, {
        nodePath, configPath: before.configPath, tunnelClient: config.tunnelClient,
        tunnelRuntime: config.tunnelRuntime, privateCompositionModule: config.privateCompositionModule,
        privateCompositionRoot: config.privateCompositionRoot,
        sourceLauncherOwnsLifecycle: config.sourceLauncherOwnsLifecycle,
        legacyManualPeekabooDaemon,
    });
    const wrapperPath = equinoxLocalAppRuntimeWrapperPath(homeDir);
    const previousContent = render(before.config);
    const previousPredecessors = sourceWrapperPredecessors(previousContent, render(before.config, true));
    const predecessor = await admittedExactSourceFile(wrapperPath, previousPredecessors, fsImpl);
    if (!predecessor)
        throw new Error("Existing Source Electron wrapper is missing or differs from the admitted runtime config.");
    const [{ syncSourceTunnelRuntime }, { syncSourcePeekabooRuntime }, { syncSourceNodeRuntime }] = await Promise.all([
        import("./sync-source-tunnel-runtime.mjs"),
        import("./sync-source-peekaboo-runtime.mjs"),
        import("./sync-source-node-runtime.mjs"),
    ]);
    const runtimeRoot = path.join(homeDir, "Library", "Application Support", "Equinox Local Developer", "runtime");
    const nodeRoot = path.join(runtimeRoot, "node");
    const pointer = path.join(nodeRoot, "current");
    // Capture the exact displaced Node selection. Even if it is not the
    // numerically nearest older release, this update must never retire it.
    const priorNode = (await syncSourceNodeRuntime({ homeDir })).previous;
    const priorTunnel = (await syncSourceTunnelRuntime({ configPath: before.configPath })).previous;
    const priorPeekaboo = (await syncSourcePeekabooRuntime({ configPath: before.configPath })).previous;
    const after = await readSourceRuntimeConfig({ configPath: before.configPath, fsImpl });
    if (!after.configured)
        throw new Error("Developer runtime config disappeared during synchronization.");
    const current = await admittedExactSourceFile(wrapperPath, previousPredecessors, fsImpl);
    if (!current || JSON.stringify(current) !== JSON.stringify(predecessor)) {
        throw new Error("Source Electron wrapper changed during runtime synchronization.");
    }
    const nextContent = render(after.config);
    if (nextContent !== previousContent || predecessor.size !== Buffer.byteLength(previousContent))
        await atomicWrite(wrapperPath, nextContent, 0o700, { fsImpl });
    // Retention is a best-effort maintenance side effect only after the
    // admitted runtime config and wrapper have synchronized successfully.
    // Inaccessible or uncertain process evidence leaves versions intact;
    // maintenance failure never turns a successful update into a failed one.
    let retention = { removed: 0, skipped: 0 };
    if (priorNode && /^versions\/\d+\.\d+\.\d+-darwin-(?:arm64|x64)$/u.test(priorNode)) {
        try {
            const target = "darwin-" + process.arch;
            const selected = {
                node: path.join(nodeRoot, "versions", EQUINOX_LOCAL_NODE_VERSION + "-" + target),
                tunnel: path.join(runtimeRoot, "tunnel", "versions", EQUINOX_LOCAL_TUNNEL_CLIENT_VERSION + "-" + target),
                peekaboo: path.join(runtimeRoot, "peekaboo", "versions", EQUINOX_LOCAL_PEEKABOO_VERSION),
            };
            retention = await retireOwnedSourceRuntimeVersions({
                runtimeRoot, current: selected, fsImpl,
                protectedPaths: [path.join(nodeRoot, priorNode), before.config.tunnelClient, before.config.peekabooPath, priorTunnel, priorPeekaboo, nodePath],
                validateReferences: async () => {
                    const loaded = await readSourceRuntimeConfig({ configPath: after.configPath, fsImpl });
                    const currentPointer = await fsImpl.lstat(pointer);
                    if (!loaded.configured || JSON.stringify(loaded.config) !== JSON.stringify(after.config) ||
                        !await admittedExactSourceFile(wrapperPath, [nextContent], fsImpl) ||
                        !currentPointer.isSymbolicLink() || currentPointer.uid !== process.getuid() ||
                        await fsImpl.readlink(pointer) !== "versions/" + path.basename(selected.node) ||
                        await fsImpl.realpath(pointer) !== selected.node ||
                        loaded.config.tunnelClient !== path.join(selected.tunnel, "tunnel-client") ||
                        loaded.config.peekabooPath !== path.join(selected.peekaboo, "peekaboo"))
                        throw new Error("Source references changed.");
                    await assertSourceLauncher(loaded.config.sourceLauncher, { fsImpl });
                    const nodeLauncher = path.join(homeDir, ".local", "share", "equinox-local-developer", "bin", "node");
                    const cli = path.join(homeDir, ".local", "bin", "eqlocal");
                    const expectedCli = path.join(homeDir, "Library", "Application Support", "Equinox Local", "bin", "eqlocal");
                    const refs = await Promise.all([
                        sourceRetentionReference(cli, fsImpl, expectedCli),
                        sourceRetentionReference(path.join(homeDir, "Library", "Logs", "Equinox Local Source Restart", "equinox-local-source-restart-helper.plist"), fsImpl),
                        sourceRetentionReference(loaded.config.sourceLauncher, fsImpl),
                        sourceRetentionNodeReference(nodeLauncher, nodeLauncher, nodeRoot, fsImpl),
                        sourceRetentionNodeReference(nodePath, nodeLauncher, nodeRoot, fsImpl),
                    ]);
                    return [nextContent, JSON.stringify(loaded.config), ...refs.flat()];
                },
            });
        }
        catch {
            retention.skipped++;
        }
    }
    return Object.freeze({ synchronized: true, retention });
}
async function admittedRetiredSourcePlist(homeDir, label, fsImpl) {
    return await admittedExactSourceFile(path.join(homeDir, "Library", "LaunchAgents", `${label}.plist`), [sourceLaunchAgentPlist({ homeDir, label })], fsImpl);
}
export async function prepareSourceAppHost({ homeDir = os.homedir(), configPath = process.env.EQUINOX_LOCAL_DEV_RUNTIME_CONFIG, nodePath = process.env.EQUINOX_LOCAL_DEV_NODE || process.execPath, fsImpl = fs, synchronizeNativeAppImpl = synchronizeEquinoxLocalNativeAppHost, } = {}) {
    if (process.platform !== "darwin")
        throw new Error("Source app host is supported only on macOS.");
    const loaded = await readSourceRuntimeConfig({ configPath, fsImpl });
    if (!loaded.configured)
        throw new Error("Developer runtime config is missing.");
    const { launchAgentLabel, peekabooPath, sourceLauncher, sourceLauncherOwnsLifecycle, privateCompositionModule, privateCompositionRoot, } = loaded.config;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(launchAgentLabel))
        throw new Error("Developer launch-agent label is invalid.");
    await assertSourceLauncher(sourceLauncher, { fsImpl });
    const runtimeWrapperPath = equinoxLocalAppRuntimeWrapperPath(homeDir);
    const wrapperOptions = {
        nodePath, configPath: loaded.configPath, tunnelClient: loaded.config.tunnelClient,
        tunnelRuntime: loaded.config.tunnelRuntime, privateCompositionModule,
        privateCompositionRoot, sourceLauncherOwnsLifecycle,
    };
    const wrapperContent = sourceAppRuntimeWrapper(sourceLauncher, peekabooPath, wrapperOptions);
    const standaloneDaemonPredecessor = sourceAppRuntimeWrapper(sourceLauncher, peekabooPath, {
        ...wrapperOptions, legacyManualPeekabooDaemon: true,
    });
    // The legacy Source producer predates these two additive hardening headers.
    // Admit that exact generated body too, never a prefix or arbitrary script.
    const legacyWrapperContent = standaloneDaemonPredecessor.replace("set -euo pipefail\numask 077\n", "set -euo pipefail\n")
        .replace('exec >>"$HOME/Library/Logs/Equinox Local Source.log" 2>>"$HOME/Library/Logs/Equinox Local Source.error.log"\n', "");
    let predecessorWrapper = null;
    const installedPlist = path.join(path.dirname(path.dirname(equinoxLocalAppExecutablePath(homeDir))), "Info.plist");
    let installedInfo = null;
    let installedIdentity = null;
    try {
        installedIdentity = await fsImpl.lstat(installedPlist);
        const { stdout } = await execFile("/usr/bin/plutil", ["-convert", "json", "-o", "-", installedPlist], { timeout: 5_000, maxBuffer: 1024 * 1024 });
        installedInfo = JSON.parse(String(stdout));
    }
    catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
            throw error;
    }
    const installedElectron = installedInfo?.EquinoxLocalRuntimeRole === "source" || !!installedInfo?.ElectronAsarIntegrity || Number(installedInfo?.EquinoxLocalNativeShellVersion) > EQUINOX_LOCAL_NATIVE_APP_SHELL_VERSION;
    if (homeDir !== os.homedir() || await fsImpl.realpath(homeDir) !== homeDir)
        throw new Error("Source Electron preparation requires the canonical current-user home.");
    await assertSourceOwnersStopped(homeDir, launchAgentLabel);
    await assertNoManagedPlist(homeDir, launchAgentLabel, fsImpl);
    const retired = await admittedRetiredSourcePlist(homeDir, launchAgentLabel, fsImpl);
    if (installedInfo && ((installedElectron && installedInfo.EquinoxLocalRuntimeRole !== "source") || (!installedElectron && !retired)))
        throw new Error("Existing application is not an admitted legacy Source job or Source Electron host; profile conversion refused.");
    const wrapperPredecessors = installedElectron
        ? sourceWrapperPredecessors(wrapperContent, standaloneDaemonPredecessor)
        : sourceWrapperPredecessors(wrapperContent, standaloneDaemonPredecessor, legacyWrapperContent);
    predecessorWrapper = await admittedExactSourceFile(runtimeWrapperPath, wrapperPredecessors, fsImpl);
    if (installedInfo && !predecessorWrapper)
        throw new Error("Existing Source application requires its exact private Source wrapper.");
    if (retired && installedInfo && !installedElectron)
        await retainLegacyMacShellPending(await readLegacyMacShellPreferences());
    const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    const head = await execFile("git", ["-C", repositoryRoot, "rev-parse", "HEAD"], { timeout: 10_000, maxBuffer: 16384 });
    const stage = await fsImpl.mkdtemp(path.join(await fsImpl.realpath(os.tmpdir()), "equinox-source-desktop-"));
    try {
        const releaseDir = path.join(stage, "release");
        await fsImpl.mkdir(path.join(releaseDir, "runtime"), { recursive: true, mode: 0o700 });
        const target = process.arch === "x64" ? "darwin-x64" : "darwin-arm64";
        await buildSourceMacDesktopPayload({ rootDir: repositoryRoot, releaseDir, target, sourceSha: String(head.stdout).trim() });
        await assertSourceOwnersStopped(homeDir, launchAgentLabel);
        await assertNoManagedPlist(homeDir, launchAgentLabel, fsImpl);
        const currentWrapper = await admittedExactSourceFile(runtimeWrapperPath, wrapperPredecessors, fsImpl);
        if (JSON.stringify(currentWrapper) !== JSON.stringify(predecessorWrapper))
            throw new Error("Source predecessor wrapper changed during preparation.");
        const current = await admittedRetiredSourcePlist(homeDir, launchAgentLabel, fsImpl);
        if (current?.dev !== retired?.dev || current?.ino !== retired?.ino)
            throw new Error("Retired source plist changed during preparation.");
        const beforeReplace = await fsImpl.lstat(installedPlist).catch((error) => { if (error.code === "ENOENT")
            return null; throw error; });
        const originalIdentity = installedIdentity;
        const identityFields = ["dev", "ino", "size", "mtimeMs", "ctimeMs", "uid", "mode"];
        if (!!beforeReplace !== !!originalIdentity || (beforeReplace && originalIdentity && identityFields.some(key => beforeReplace[key] !== originalIdentity[key])))
            throw new Error("Installed application identity changed during source preparation.");
        await synchronizeNativeAppImpl({ homeDir, releaseDir, fsImpl, requirePayloadIdentity: true });
        if (current) {
            const final = await admittedRetiredSourcePlist(homeDir, launchAgentLabel, fsImpl);
            if (!final || final.dev !== current.dev || final.ino !== current.ino)
                throw new Error("Retired source plist changed; removal refused.");
            await fsImpl.unlink(final.target);
        }
    }
    finally {
        await fsImpl.rm(stage, { recursive: true, force: true });
    }
    await assertNoManagedPlist(homeDir, launchAgentLabel, fsImpl);
    const currentWrapper = await admittedExactSourceFile(runtimeWrapperPath, wrapperPredecessors, fsImpl);
    if (JSON.stringify(currentWrapper) !== JSON.stringify(predecessorWrapper))
        throw new Error("Source predecessor wrapper changed before replacement.");
    await atomicWrite(runtimeWrapperPath, wrapperContent, 0o700, { fsImpl });
    return Object.freeze({ ready: true, appIdentity: "Equinox Local", bundleId: "dev.equinox.local" });
}
// Explicit one-shot Source refresh. The existing native lifecycle socket is
// responsible for quitting the one desktop owner; packaging NEVER runs over
// a live Electron application or mutates the source checkout.
async function refreshInstalledSourceElectron(expectedSha, installedSha, reportPhase = async () => { }) {
    if (process.platform !== "darwin" || !/^[a-f0-9]{40}$/u.test(expectedSha) || !/^[a-f0-9]{40}$/u.test(installedSha) || process.env.EQUINOX_LOCAL_DESKTOP_OWNER !== "1") {
        throw new Error("Factory refresh requires an authenticated macOS Source desktop owner and exact local SHA.");
    }
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    const git = async (...args) => (await execFile("/usr/bin/git", ["-C", repo, ...args], { timeout: 10_000, maxBuffer: 1024 * 1024 })).stdout.trim();
    const appPath = path.join(os.homedir(), "Applications", "Equinox Local.app");
    const plist = async (key) => (await execFile("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", path.join(appPath, "Contents", "Info.plist")], { timeout: 5000, maxBuffer: 16384 })).stdout.trim();
    const [sha, branch, dirty, root, role] = await Promise.all([
        git("rev-parse", "HEAD"), git("branch", "--show-current"), git("status", "--porcelain=v1", "--untracked-files=all"),
        git("rev-parse", "--show-toplevel"), plist("EquinoxLocalRuntimeRole"),
    ]);
    if (sha !== expectedSha || branch !== "main" || dirty || root !== repo || role !== "source" || await plist("EquinoxLocalSourceSha") !== installedSha) {
        throw new Error("Factory refresh refused: local main or original installed Source identity changed.");
    }
    // Let /api/v1/update/apply finish its private IPC response before the owner quits.
    await sleep(1200);
    await reportPhase("shutdown-request");
    const shutdown = await requestDesktopUpdateShutdown({ homeDir: os.homedir() });
    const ownerPid = "ownerPid" in shutdown ? shutdown.ownerPid : undefined;
    if (typeof ownerPid !== "number" || !Number.isSafeInteger(ownerPid) || ownerPid < 1)
        throw new Error("Source desktop shutdown owner identity is missing.");
    let stopped = false;
    try {
        await reportPhase("waiting-for-owner");
        for (let attempt = 0; attempt < 90; attempt++) {
            const processState = await execFile("/bin/ps", ["-p", String(ownerPid), "-o", "comm="], { timeout: 3000 }).then(r => r.stdout.trim()).catch(() => "");
            if (!processState && !(await sourceRuntimeSocketBusy())) {
                stopped = true;
                break;
            }
            if (processState && processState !== path.join(appPath, "Contents", "MacOS", "applet")) {
                throw new Error("Source desktop owner PID identity changed during shutdown.");
            }
            await sleep(1000);
        }
        if (!stopped)
            throw new Error("Source desktop or its private runtime IPC did not stop safely.");
        if (await plist("EquinoxLocalSourceSha") !== installedSha)
            throw new Error("Original installed Source SHA changed before replacement.");
        // The Update button bypasses restart_runtime: synchronize Source Node,
        // tunnel and Peekaboo before rebuilding the exact admitted Source wrapper.
        await reportPhase("runtime-sync");
        await synchronizeSourceDesktopRuntimes();
        await reportPhase("package-and-install");
        await prepareSourceAppHost();
        await reportPhase("verify-installation");
        if (await plist("EquinoxLocalSourceSha") !== expectedSha || await plist("EquinoxLocalRuntimeRole") !== "source") {
            throw new Error("New Source desktop did not preserve its exact commit and role.");
        }
        await execFile("/usr/bin/codesign", ["--verify", "--deep", "--strict", appPath], { timeout: 60_000 });
    }
    finally {
        // The exact owner acknowledged shutdown. Even on a source build failure,
        // reopen the existing app, without touching private settings or creating
        // a second updater.
        await execFile("/usr/bin/open", ["-a", appPath], { timeout: 15_000 });
    }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
    const args = process.argv.slice(2);
    const refresh = args.length === 3 && args[0] === "--electron-source-refresh" && /^[a-f0-9]{40}$/u.test(args[1]) && /^[a-f0-9]{40}$/u.test(args[2]);
    if (!refresh && (args.length > 1 || (args.length === 1 && args[0] !== "--electron-source"))) {
        throw new Error("Use prepare-source-app-host [--electron-source] or the exact Source refresh handoff.");
    }
    // The detached caller deliberately has no stdio. Retain only the latest
    // Factory attempt in a private, bounded receipt, never full build output.
    let phase = "preflight";
    const report = async (status, error) => {
        if (!refresh)
            return;
        const receipt = { targetSha: args[1], previousSha: args[2], phase, status, updatedAt: new Date().toISOString(), ...(error ? { error: String(error instanceof Error ? error.message : error).slice(0, 1500) } : {}) };
        await atomicWrite(path.join(os.homedir(), "Library", "Logs", "Equinox Local", "factory-update.json"), JSON.stringify(receipt) + "\n", 0o600).catch(() => { });
    };
    const work = refresh ? (async () => {
        await report("running");
        try {
            await refreshInstalledSourceElectron(args[1], args[2], async (next) => { phase = next; await report("running"); });
            await report("completed");
        }
        catch (error) {
            await report("failed", error);
            throw error;
        }
    })() : prepareSourceAppHost();
    work.then((result) => {
        process.stdout.write(`${JSON.stringify(result)}\n`);
    }).catch((error) => {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
    });
}
