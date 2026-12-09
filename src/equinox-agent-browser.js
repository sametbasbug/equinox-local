import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
export const EQUINOX_AGENT_BROWSER_CONTEXT = "agent";
export const EQUINOX_BROWSER_STORE_URL = "https://chromewebstore.google.com/detail/equinox-browser/npdneefcobilfkjlihghjgjnknenhfoj";
const DARWIN_OPEN_BINARY = "/usr/bin/open";
const DARWIN_PS_BINARY = "/bin/ps";
const DARWIN_CHROME_MAIN_PROCESS_FRAGMENT = "/Google Chrome.app/Contents/MacOS/Google Chrome ";
// The managed Windows runtime deliberately removes ambient PATH entries.
// Never resolve Windows OS tools by bare executable name or through PATH.
export function windowsAgentBrowserSystemTool(command, env = process.env) {
    const systemRoot = env?.SystemRoot || env?.SYSTEMROOT || env?.WINDIR;
    if (typeof systemRoot !== "string" || !path.win32.isAbsolute(systemRoot)) {
        throw new Error("Windows SystemRoot is unavailable for Agent Browser process control.");
    }
    const root = path.win32.normalize(systemRoot);
    if (command === "powershell")
        return path.win32.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    if (command === "taskkill")
        return path.win32.join(root, "System32", "taskkill.exe");
    if (command === "cmd")
        return path.win32.join(root, "System32", "cmd.exe");
    throw new Error("Unsupported Agent Browser Windows system tool.");
}
// Windows Chrome native messaging invokes its registered host through the OS
// command processor. The signed managed-update handoff intentionally scrubs
// ambient env; after that handoff ComSpec can be absent although Chrome runs.
// Restore ONLY the OS-owned absolute interpreter, never a PATH or user value.
export function windowsAgentBrowserChromeEnvironment(env = process.env) {
    const comSpec = windowsAgentBrowserSystemTool("cmd", env);
    const safe = Object.fromEntries(Object.entries(env).filter(([key]) => key.toLowerCase() !== "comspec"));
    return Object.freeze({ ...safe, ComSpec: comSpec });
}
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 5_000;
const CHROME_APP_NAME = "Google Chrome";
const NATIVE_HOST_NAME = "dev.equinox.browser";
const PRODUCTION_EXTENSION_ORIGIN = "chrome-extension://npdneefcobilfkjlihghjgjnknenhfoj/";
const READY_MARKER = ".equinox-agent-browser-ready";
const AGENT_EXTENSION_ID = "npdneefcobilfkjlihghjgjnknenhfoj";
const DEFAULT_READY_TIMEOUT_MS = 8_000;
// A cold Windows PowerShell + CIM query can legitimately exceed five seconds.
// Use bounded platform-specific deadlines without delaying successful calls.
const WINDOWS_READY_TIMEOUT_MS = 15_000;
const WINDOWS_PROCESS_QUERY_TIMEOUT_MS = 10_000;
const WINDOWS_TREE_STOP_TIMEOUT_MS = 12_000;
const WINDOWS_CHROME_PROCESS_QUERY = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress";
const WINDOWS_CHROME_PROCESS_QUERY_ATTEMPTS = 2;
const WINDOWS_CHROME_PROCESS_QUERY_RETRY_DELAY_MS = 100;
const WINDOWS_CHROME_LAUNCH_SCRIPT = "$profileArg = '--user-data-dir=\"' + $env:EQUINOX_AGENT_PROFILE + '\"'; Start-Process -FilePath $env:EQUINOX_AGENT_CHROME -ArgumentList @($profileArg,'--no-first-run','--no-default-browser-check',$env:EQUINOX_AGENT_URL) | Out-Null";
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
function supportedPlatform(platform) {
    return platform === "darwin" || platform === "win32";
}
function pathApiFor(platform) {
    return platform === "win32" ? path.win32 : path.posix;
}
function requireAbsoluteForPlatform(value, platform, label) {
    const pathApi = pathApiFor(platform);
    if (typeof value !== "string" || !pathApi.isAbsolute(value))
        throw new Error(`${label} geçersiz.`);
    return pathApi.normalize(value);
}
function defaultAgentBrowserRoot(homeDir) {
    if (typeof homeDir !== "string" || !path.posix.isAbsolute(homeDir)) {
        throw new Error("Agent Browser için geçerli bir home dizini gerekli.");
    }
    return path.posix.join(homeDir, "Library", "Application Support", "Equinox Local", "Agent Browser");
}
async function ensurePrivateDirectory(directory, { platform = process.platform } = {}) {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error("Agent Browser profil kökü güvenli bir klasör değil.");
    }
    if (platform === "darwin")
        await fs.chmod(directory, 0o700);
}
function agentNativeMessagingPaths(homeDir, profileRoot) {
    const applicationSupport = path.join(homeDir, "Library", "Application Support");
    const manifestRoot = path.join(profileRoot, "NativeMessagingHosts");
    return Object.freeze({
        hostWrapperPath: path.join(applicationSupport, "Equinox Local", "equinox-browser-native-host"),
        manifestRoot,
        manifestPath: path.join(manifestRoot, `${NATIVE_HOST_NAME}.json`),
    });
}
function agentNativeMessagingManifest(hostWrapperPath) {
    return `${JSON.stringify({
        name: NATIVE_HOST_NAME,
        description: "Equinox Browser native messaging bridge",
        path: hostWrapperPath,
        type: "stdio",
        allowed_origins: [PRODUCTION_EXTENSION_ORIGIN],
    }, null, 2)}\n`;
}
async function assertSafeNativeHostWrapper(hostWrapperPath) {
    const stat = await fs.lstat(hostWrapperPath).catch((error) => {
        if (error?.code === "ENOENT")
            return null;
        throw error;
    });
    if (!stat || !stat.isFile() || stat.isSymbolicLink()) {
        throw new Error("Equinox Browser Native Messaging host kurulumu eksik veya güvenli değil.");
    }
    const uid = typeof process.getuid === "function" ? process.getuid() : null;
    if (Number.isInteger(uid) && stat.uid !== uid) {
        throw new Error("Equinox Browser Native Messaging host sahipliği geçersiz.");
    }
    if ((stat.mode & 0o022) !== 0 || (stat.mode & 0o100) === 0) {
        throw new Error("Equinox Browser Native Messaging host izinleri güvenli değil.");
    }
}
async function atomicWritePrivateManifest(manifestPath, content) {
    const parent = path.dirname(manifestPath);
    const temporary = path.join(parent, `.${NATIVE_HOST_NAME}-${process.pid}-${randomBytes(8).toString("hex")}.tmp`);
    const handle = await fs.open(temporary, "wx", 0o600);
    try {
        await handle.writeFile(content, "utf8");
        await handle.sync();
        await handle.chmod(0o600);
    }
    finally {
        await handle.close();
    }
    try {
        await fs.rename(temporary, manifestPath);
        await fs.chmod(manifestPath, 0o600);
    }
    finally {
        await fs.rm(temporary, { force: true }).catch(() => { });
    }
}
export async function ensureAgentBrowserNativeMessagingManifest({ homeDir, profileRoot } = {}) {
    if (typeof homeDir !== "string" || !path.isAbsolute(homeDir)) {
        throw new Error("Agent Browser Native Messaging kurulumu için geçerli HOME gerekli.");
    }
    if (typeof profileRoot !== "string" || !path.isAbsolute(profileRoot)) {
        throw new Error("Agent Browser Native Messaging kurulumu için geçerli profil kökü gerekli.");
    }
    await ensurePrivateDirectory(profileRoot, { platform: "darwin" });
    const paths = agentNativeMessagingPaths(homeDir, profileRoot);
    await assertSafeNativeHostWrapper(paths.hostWrapperPath);
    await ensurePrivateDirectory(paths.manifestRoot, { platform: "darwin" });
    await atomicWritePrivateManifest(paths.manifestPath, agentNativeMessagingManifest(paths.hostWrapperPath));
    return Object.freeze({ manifestPath: paths.manifestPath, hostWrapperPath: paths.hostWrapperPath });
}
async function hasReadyMarker(profileRoot) {
    const marker = path.join(profileRoot, READY_MARKER);
    const stat = await fs.lstat(marker).catch((error) => {
        if (error?.code === "ENOENT")
            return null;
        throw error;
    });
    if (!stat)
        return false;
    if (!stat.isFile() || stat.isSymbolicLink())
        throw new Error("Agent Browser hazır işareti güvenli bir normal dosya değil.");
    return true;
}
// Chrome keeps installed Web Store extensions inside the isolated profile.
// The marker may be absent if a user pairs the extension manually in Control
// Center, rather than through the first browser tool call.
async function hasInstalledAgentExtension(profileRoot) {
    const root = path.join(profileRoot, "Default", "Extensions", AGENT_EXTENSION_ID);
    try {
        for (const directoryPath of [profileRoot, path.join(profileRoot, "Default"),
            path.join(profileRoot, "Default", "Extensions"), root]) {
            const directory = await fs.lstat(directoryPath);
            if (!directory.isDirectory() || directory.isSymbolicLink())
                return false;
        }
        const versions = await fs.readdir(root, { withFileTypes: true });
        for (const entry of versions.slice(0, 32)) {
            if (!entry.isDirectory() || entry.isSymbolicLink())
                continue;
            const match = /^(\d+\.\d+\.\d+(?:\.\d+)?)_\d+$/u.exec(entry.name);
            if (!match)
                continue;
            const manifestPath = path.join(root, entry.name, "manifest.json");
            // Read once; a pre-read lstat followed by readFile causes a TOCTOU
            // warning when Chrome updates its profile concurrently.
            let source;
            try {
                source = await fs.readFile(manifestPath, "utf8");
            }
            catch (error) {
                if (error?.code === "ENOENT")
                    continue;
                throw error;
            }
            if (Buffer.byteLength(source, "utf8") > 64 * 1024)
                continue;
            // Use the result only if the extension path is still a normal file.
            const entryStat = await fs.lstat(manifestPath).catch((error) => {
                if (error?.code === "ENOENT")
                    return null;
                throw error;
            });
            if (!entryStat?.isFile() || entryStat.isSymbolicLink())
                continue;
            let manifest;
            try {
                manifest = JSON.parse(source);
            }
            catch {
                continue;
            }
            if ([2, 3].includes(manifest?.manifest_version) && manifest.version === match[1])
                return true;
        }
    }
    catch (error) {
        if (error?.code !== "ENOENT")
            throw error;
    }
    return false;
}
async function writeReadyMarker(profileRoot, { platform = process.platform } = {}) {
    const marker = path.join(profileRoot, READY_MARKER);
    const temporary = path.join(profileRoot, `${READY_MARKER}.${randomBytes(8).toString("hex")}.tmp`);
    try {
        await fs.writeFile(temporary, "ready\n", { flag: "wx", mode: 0o600 });
        await fs.rename(temporary, marker);
        if (platform === "darwin")
            await fs.chmod(marker, 0o600);
    }
    finally {
        await fs.rm(temporary, { force: true }).catch(() => { });
    }
}
export function buildAgentBrowserLaunchArgs(profileRoot, { setup = false } = {}) {
    if (typeof profileRoot !== "string" || !path.isAbsolute(profileRoot))
        throw new Error("Agent Browser profil kökü geçersiz.");
    return [
        "-na", CHROME_APP_NAME, "--args", `--user-data-dir=${profileRoot}`,
        "--no-first-run", "--no-default-browser-check", setup ? EQUINOX_BROWSER_STORE_URL : "about:blank",
    ];
}
export function buildWindowsAgentBrowserLaunchArgs(profileRoot, { setup = false } = {}) {
    const normalized = requireAbsoluteForPlatform(profileRoot, "win32", "Agent Browser profil kökü");
    return [
        `--user-data-dir=${normalized}`,
        "--no-first-run",
        "--no-default-browser-check",
        setup ? EQUINOX_BROWSER_STORE_URL : "about:blank",
    ];
}
export function windowsChromeInstallCandidates(env = process.env) {
    // Native Windows shell handoffs deliberately sanitize their environment and may
    // omit ProgramFiles even though SystemRoot is available. Recover only the two
    // well-known OS installation roots from the trusted Windows drive anchor;
    // never discover Chrome from PATH, app paths, or arbitrary process commands.
    const systemRoot = env?.SystemRoot || env?.SYSTEMROOT || env?.WINDIR;
    const windowsDrive = typeof systemRoot === "string" && path.win32.isAbsolute(systemRoot)
        ? path.win32.parse(systemRoot).root : null;
    const roots = [
        env?.LOCALAPPDATA, env?.ProgramFiles, env?.["ProgramFiles(x86)"],
        ...(windowsDrive ? [path.win32.join(windowsDrive, "Program Files"), path.win32.join(windowsDrive, "Program Files (x86)")] : []),
    ];
    const seen = new Set();
    const candidates = [];
    for (const root of roots) {
        if (typeof root !== "string" || !path.win32.isAbsolute(root))
            continue;
        const candidate = path.win32.join(root, "Google", "Chrome", "Application", "chrome.exe");
        const key = candidate.toLowerCase();
        if (seen.has(key))
            continue;
        seen.add(key);
        candidates.push(candidate);
    }
    return Object.freeze(candidates);
}
export async function discoverWindowsChrome({ env = process.env, fsImpl = fs } = {}) {
    for (const candidate of windowsChromeInstallCandidates(env)) {
        const stat = await fsImpl.lstat(candidate).catch((error) => {
            if (error?.code === "ENOENT")
                return null;
            throw error;
        });
        if (stat?.isFile?.() && !stat.isSymbolicLink?.())
            return candidate;
    }
    throw new Error("Google Chrome güvenilir Windows kurulum yollarında bulunamadı.");
}
export function parseAgentBrowserMainPids(psOutput, profileRoot) {
    if (typeof profileRoot !== "string" || !path.isAbsolute(profileRoot))
        throw new Error("Agent Browser profil kökü geçersiz.");
    const profileFlag = `--user-data-dir=${profileRoot}`;
    return String(psOutput || "").split(/\r?\n/u).map((line) => line.trim()).filter(Boolean)
        .filter((line) => line.includes(profileFlag))
        .filter((line) => line.includes(DARWIN_CHROME_MAIN_PROCESS_FRAGMENT))
        .filter((line) => !line.includes("/Helpers/"))
        .map((line) => Number.parseInt(line.match(/^(\d+)\s+/u)?.[1] || "", 10))
        .filter((pid) => Number.isInteger(pid) && pid > 1);
}
export async function queryWindowsChromeProcessInventory(execFileAsync, env = process.env) {
    if (typeof execFileAsync !== "function")
        throw new Error("Windows Chrome process inventory requires execFileAsync.");
    const powershellPath = windowsAgentBrowserSystemTool("powershell", env);
    let lastError = null;
    for (let attempt = 1; attempt <= WINDOWS_CHROME_PROCESS_QUERY_ATTEMPTS; attempt += 1) {
        try {
            const { stdout = "" } = await execFileAsync(powershellPath, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", WINDOWS_CHROME_PROCESS_QUERY], {
                timeout: WINDOWS_PROCESS_QUERY_TIMEOUT_MS, maxBuffer: 512 * 1024, windowsHide: true, env,
            });
            return stdout;
        }
        catch (error) {
            lastError = error;
            if (attempt < WINDOWS_CHROME_PROCESS_QUERY_ATTEMPTS) {
                await new Promise((resolve) => setTimeout(resolve, WINDOWS_CHROME_PROCESS_QUERY_RETRY_DELAY_MS));
            }
        }
    }
    throw lastError;
}
function windowsChromeProfileFlag(command) {
    // Preserve quoted argument boundaries, including Chrome's
    // --user-data-dir="path with spaces" spelling.
    const args = command.match(/(?:[^\s"]+|"[^"]*")+/gu) ?? [];
    return args.map(arg => arg.replaceAll('"', "").toLowerCase())
        .findLast(arg => arg.startsWith("--user-data-dir="));
}
export function parseWindowsAgentBrowserMainPids(jsonOutput, profileRoot, chromePath) {
    const normalizedProfile = requireAbsoluteForPlatform(profileRoot, "win32", "Agent Browser profil kökü").toLowerCase();
    const normalizedChrome = requireAbsoluteForPlatform(chromePath, "win32", "Chrome executable").toLowerCase();
    if (!String(jsonOutput || "").trim())
        return [];
    let decoded;
    try {
        decoded = JSON.parse(String(jsonOutput));
    }
    catch {
        throw new Error("Windows Chrome process inventory JSON is invalid.");
    }
    const rows = (Array.isArray(decoded) ? decoded : [decoded]);
    const profileFlag = `--user-data-dir=${normalizedProfile}`;
    return rows.filter((row) => row && typeof row === "object")
        .filter((row) => typeof row.ExecutablePath === "string" && path.win32.normalize(row.ExecutablePath).toLowerCase() === normalizedChrome)
        .filter((row) => {
        const command = String(row.CommandLine || "");
        return windowsChromeProfileFlag(command) === profileFlag && !/(?:^|\s)--type=/u.test(command);
    })
        .map((row) => Number(row.ProcessId))
        .filter((pid) => Number.isInteger(pid) && pid > 1);
}
export function createEquinoxAgentBrowser({ bridge, homeDir = process.env.HOME, profileRoot = null, platform = process.platform, env = process.env, execFileAsync, signalProcess = process.kill.bind(process), discoverWindowsChromeImpl = discoverWindowsChrome, recordEvent = () => { }, } = {}) {
    if (!bridge?.readyFor || !bridge?.waitUntilReady || !bridge?.expectContext || !bridge?.cancelExpectedContext) {
        throw new Error("Agent Browser için context-aware Equinox Browser bridge gerekli.");
    }
    if (typeof execFileAsync !== "function")
        throw new Error("Agent Browser için execFileAsync gerekli.");
    if (typeof signalProcess !== "function")
        throw new Error("Agent Browser için signalProcess gerekli.");
    if (typeof discoverWindowsChromeImpl !== "function")
        throw new Error("Agent Browser Windows Chrome resolver geçersiz.");
    if (typeof recordEvent !== "function")
        throw new Error("Agent Browser recordEvent fonksiyonu geçersiz.");
    const resolvedProfileRoot = profileRoot == null
        ? defaultAgentBrowserRoot(homeDir)
        : requireAbsoluteForPlatform(profileRoot, platform, "Agent Browser profil kökü");
    let lastLaunchAt = null;
    let lastLaunchSetup = null;
    let lastLaunchError = null;
    let setupComplete = null;
    let lastChromePath = null;
    function emit(type, data = {}) {
        try {
            const result = recordEvent({ component: "agent-browser", type, at: new Date().toISOString(), ...data });
            if (result && typeof result.catch === "function")
                void result.catch(() => { });
        }
        catch { }
    }
    async function resolveWindowsChrome() {
        const chromePath = await discoverWindowsChromeImpl({ env });
        lastChromePath = chromePath;
        return chromePath;
    }
    let launchInFlight = null;
    function launch(options = {}) {
        if (launchInFlight)
            return launchInFlight;
        const operation = launchOnce(options);
        launchInFlight = operation;
        void operation.finally(() => { if (launchInFlight === operation)
            launchInFlight = null; }).catch(() => { });
        return operation;
    }
    async function launchOnce({ setup = false } = {}) {
        if (!supportedPlatform(platform))
            throw new Error("Agent Browser bu platformda desteklenmiyor.");
        await ensurePrivateDirectory(resolvedProfileRoot, { platform });
        if (platform === "darwin")
            await ensureAgentBrowserNativeMessagingManifest({ homeDir, profileRoot: resolvedProfileRoot });
        if (!bridge.readyFor(EQUINOX_AGENT_BROWSER_CONTEXT))
            bridge.expectContext(EQUINOX_AGENT_BROWSER_CONTEXT);
        setupComplete = await hasReadyMarker(resolvedProfileRoot) || await hasInstalledAgentExtension(resolvedProfileRoot);
        const shouldSetup = Boolean(setup || !setupComplete);
        try {
            if (platform === "darwin") {
                await execFileAsync(DARWIN_OPEN_BINARY, buildAgentBrowserLaunchArgs(resolvedProfileRoot, { setup: shouldSetup }), {
                    timeout: 10_000, maxBuffer: 64 * 1024,
                    env: { HOME: homeDir, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
                });
            }
            else {
                const chromePath = await resolveWindowsChrome();
                const powershellPath = windowsAgentBrowserSystemTool("powershell", env);
                const chromeArgs = buildWindowsAgentBrowserLaunchArgs(resolvedProfileRoot, { setup: shouldSetup });
                await execFileAsync(powershellPath, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", WINDOWS_CHROME_LAUNCH_SCRIPT], {
                    timeout: 10_000, maxBuffer: 64 * 1024, windowsHide: true,
                    env: {
                        ...windowsAgentBrowserChromeEnvironment(env),
                        EQUINOX_AGENT_CHROME: chromePath,
                        EQUINOX_AGENT_PROFILE: resolvedProfileRoot,
                        EQUINOX_AGENT_URL: chromeArgs.at(-1),
                    },
                });
            }
            lastLaunchAt = new Date().toISOString();
            lastLaunchSetup = shouldSetup;
            lastLaunchError = null;
            emit("launch_requested", { setup: shouldSetup, platform });
            return snapshot();
        }
        catch (error) {
            bridge.cancelExpectedContext();
            lastLaunchError = errorMessage(error).slice(0, 500);
            emit("launch_failed", { message: lastLaunchError, platform });
            throw new Error(`Agent Browser başlatılamadı: ${lastLaunchError}`);
        }
    }
    async function readMacProfileLockPid() {
        const lock = await fs.readlink(path.join(resolvedProfileRoot, "SingletonLock")).catch((error) => {
            if (error.code === "ENOENT")
                return null;
            throw error;
        });
        const pid = Number(lock?.match(/-(\d+)$/u)?.[1]);
        return Number.isSafeInteger(pid) && pid > 1 ? pid : null;
    }
    async function listMainProcessPids() {
        if (platform === "darwin") {
            const { stdout = "" } = await execFileAsync(DARWIN_PS_BINARY, ["-ww", "-axo", "pid=,command="], {
                timeout: 5_000, maxBuffer: 512 * 1024,
                env: { HOME: homeDir, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
            });
            const candidates = parseAgentBrowserMainPids(stdout, resolvedProfileRoot);
            if (!candidates.length)
                return [];
            const lockPid = await readMacProfileLockPid();
            return candidates.filter(pid => pid === lockPid);
        }
        const chromePath = lastChromePath ?? await resolveWindowsChrome();
        const stdout = await queryWindowsChromeProcessInventory(execFileAsync, env);
        return parseWindowsAgentBrowserMainPids(stdout, resolvedProfileRoot, chromePath);
    }
    async function identifyHostContext(pid) {
        if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 1)
            throw new Error("Native host process identity is unavailable.");
        const rows = new Map();
        if (platform === "darwin") {
            const { stdout = "" } = await execFileAsync(DARWIN_PS_BINARY, ["-axww", "-o", "pid=,ppid=,command="], {
                timeout: 5000, maxBuffer: 2 * 1024 * 1024, env: { HOME: homeDir, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
            });
            for (const line of String(stdout).split(/\r?\n/u)) {
                const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/u.exec(line);
                if (match)
                    rows.set(Number(match[1]), { parent: Number(match[2]), command: match[3], executable: "" });
            }
        }
        else if (platform === "win32") {
            const query = `[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='node.exe' OR Name='equinox-browser-native-host.exe' OR Name='cmd.exe'" | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress`;
            const { stdout = "" } = await execFileAsync(windowsAgentBrowserSystemTool("powershell", env), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", query], { timeout: WINDOWS_PROCESS_QUERY_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024, windowsHide: true, env });
            const decoded = JSON.parse(String(stdout) || "[]");
            for (const row of (Array.isArray(decoded) ? decoded : [decoded])) {
                if (row && typeof row === "object")
                    rows.set(Number(row.ProcessId), { parent: Number(row.ParentProcessId), command: String(row.CommandLine || ""), executable: String(row.ExecutablePath || "") });
            }
        }
        else
            throw new Error("Native host profile identity is unsupported.");
        const chromePath = platform === "win32" ? (lastChromePath ?? await resolveWindowsChrome()).toLowerCase() : null;
        let current = pid;
        for (let depth = 0; depth < 8 && current > 1; depth++) {
            const row = rows.get(current);
            if (!row)
                break;
            const chrome = platform === "darwin" ? (row.command.includes(DARWIN_CHROME_MAIN_PROCESS_FRAGMENT) || row.command.endsWith(DARWIN_CHROME_MAIN_PROCESS_FRAGMENT.trimEnd())) && !row.command.includes("/Helpers/")
                : path.win32.normalize(row.executable).toLowerCase() === chromePath;
            if (chrome && !/(?:^|\s)--type=/u.test(row.command)) {
                if (platform === "win32") {
                    // Preserve quoted argument boundaries: a different profile whose
                    // name merely starts with the Agent root must remain personal.
                    const profileFlag = `--user-data-dir=${resolvedProfileRoot.toLowerCase()}`;
                    return windowsChromeProfileFlag(row.command) === profileFlag ? "agent" : "user";
                }
                // ps renders macOS argv as a space-joined string. Chrome's own
                // profile singleton lock supplies the missing exact PID proof.
                const flag = `--user-data-dir=${resolvedProfileRoot}`;
                const index = row.command.indexOf(flag);
                if (index < 0 || (index > 0 && !/\s/u.test(row.command[index - 1])) ||
                    (index + flag.length < row.command.length && !/\s/u.test(row.command[index + flag.length])))
                    return "user";
                if (await readMacProfileLockPid() === current)
                    return "agent";
                throw new Error("Native host Agent Browser profile lock does not match its Chrome process.");
            }
            if (row.parent === current)
                break;
            current = row.parent;
        }
        throw new Error("Native host is not descended from a recognized Chrome browser process.");
    }
    function processAlive(pid) {
        try {
            signalProcess(pid, 0);
            return true;
        }
        catch (error) {
            if (error?.code === "ESRCH")
                return false;
            throw error;
        }
    }
    async function shutdown({ timeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS } = {}) {
        if (!supportedPlatform(platform))
            throw new Error("Agent Browser bu platformda desteklenmiyor.");
        const boundedTimeout = Math.min(15_000, Math.max(500, Number(timeoutMs) || DEFAULT_SHUTDOWN_TIMEOUT_MS));
        bridge.cancelExpectedContext();
        const pids = await listMainProcessPids();
        if (pids.length === 0) {
            if (bridge.readyFor(EQUINOX_AGENT_BROWSER_CONTEXT)) {
                throw new Error("Agent Browser bridge bağlı görünüyor ancak exact Agent Browser ana process'i bulunamadı; güvenli kapanış reddedildi.");
            }
            emit("shutdown_noop", {});
            return { ...snapshot(), stopped: true, alreadyStopped: true, processId: null };
        }
        if (pids.length !== 1)
            throw new Error("Agent Browser ana process eşleşmesi belirsiz; güvenli kapanış reddedildi.");
        const [pid] = pids;
        // Length === 1 was checked above; reject any mutation before a PID exists.
        let forced = false;
        if (platform === "darwin") {
            signalProcess(pid, "SIGTERM");
        }
        else {
            const options = { timeout: WINDOWS_TREE_STOP_TIMEOUT_MS, maxBuffer: 64 * 1024, windowsHide: true, env };
            const taskkillPath = windowsAgentBrowserSystemTool("taskkill", env);
            const forceExactTree = async () => {
                const exactPids = await listMainProcessPids();
                if (exactPids.length === 0) {
                    emit("shutdown_graceful_race", { platform });
                    return;
                }
                if (exactPids.length !== 1 || exactPids[0] !== pid) {
                    throw new Error("Agent Browser exact ana process kimliği kapanış sırasında değişti; zorla kapatma reddedildi.");
                }
                forced = true;
                emit("shutdown_force_fallback", { platform });
                try {
                    await execFileAsync(taskkillPath, ["/PID", String(pid), "/T", "/F"], options);
                }
                catch (error) {
                    if (processAlive(pid))
                        throw error;
                    emit("shutdown_force_race", { platform });
                }
            };
            let gracefulFailed = false;
            try {
                await execFileAsync(taskkillPath, ["/PID", String(pid), "/T"], options);
            }
            catch {
                gracefulFailed = true;
            }
            if (gracefulFailed) {
                if (!processAlive(pid))
                    emit("shutdown_graceful_race", { platform });
                else
                    await forceExactTree();
            }
            else {
                const gracefulDeadline = Date.now() + Math.min(1_000, Math.max(250, Math.floor(boundedTimeout / 4)));
                while (Date.now() < gracefulDeadline && processAlive(pid)) {
                    await new Promise((resolve) => setTimeout(resolve, 50));
                }
                if (processAlive(pid))
                    await forceExactTree();
            }
        }
        emit("shutdown_requested", { platform, forced });
        const deadline = Date.now() + boundedTimeout;
        while (Date.now() < deadline) {
            if (!processAlive(pid) && !bridge.readyFor(EQUINOX_AGENT_BROWSER_CONTEXT)) {
                emit("shutdown_complete", { platform });
                return { ...snapshot(), stopped: true, alreadyStopped: false, processId: pid };
            }
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new Error("Agent Browser güvenli kapanış süresinde tamamen durmadı.");
    }
    let readinessWaiters = 0;
    async function ensureReady({ timeoutMs = platform === "win32" ? WINDOWS_READY_TIMEOUT_MS : DEFAULT_READY_TIMEOUT_MS } = {}) {
        if (bridge.readyFor(EQUINOX_AGENT_BROWSER_CONTEXT)) {
            await ensurePrivateDirectory(resolvedProfileRoot, { platform });
            await writeReadyMarker(resolvedProfileRoot, { platform });
            setupComplete = true;
            return bridge.snapshotContext(EQUINOX_AGENT_BROWSER_CONTEXT);
        }
        const firstWaiter = readinessWaiters++ === 0;
        try {
            if (launchInFlight)
                await launchInFlight;
            else if (firstWaiter)
                await launch({ setup: false });
            const ready = await bridge.waitUntilReady(timeoutMs, { context: EQUINOX_AGENT_BROWSER_CONTEXT });
            bridge.cancelExpectedContext();
            await writeReadyMarker(resolvedProfileRoot, { platform });
            setupComplete = true;
            emit("ready", { extensionVersion: ready.extension?.extensionVersion ?? null });
            return ready;
        }
        catch (error) {
            const pairing = bridge.snapshot().pairing;
            const detail = pairing
                ? "Agent Browser açıldı ancak Equinox Browser uzantısı bu izole profile henüz bağlanmadı. Açılan Chrome Web Store sekmesinden uzantıyı kurup izin ekranını tamamlayın."
                : "Agent Browser açıldı ancak Equinox Browser bağlantısı hazır olmadı.";
            throw new Error(`${detail} (${errorMessage(error)})`);
        }
        finally {
            readinessWaiters--;
        }
    }
    async function status() {
        if (!supportedPlatform(platform))
            return snapshot();
        const marker = await hasReadyMarker(resolvedProfileRoot);
        if (bridge.readyFor(EQUINOX_AGENT_BROWSER_CONTEXT) && !marker) {
            await ensurePrivateDirectory(resolvedProfileRoot, { platform });
            await writeReadyMarker(resolvedProfileRoot, { platform });
        }
        setupComplete = marker || bridge.readyFor(EQUINOX_AGENT_BROWSER_CONTEXT)
            || await hasInstalledAgentExtension(resolvedProfileRoot);
        // A stale pairing expectation must not show "Waiting for extension" when
        // the isolated Chrome process has already been closed by the user.
        const pairing = bridge.snapshot().pairing;
        const launchAge = lastLaunchAt ? Date.now() - Date.parse(lastLaunchAt) : Infinity;
        if (pairing?.context === EQUINOX_AGENT_BROWSER_CONTEXT
            && !bridge.readyFor(EQUINOX_AGENT_BROWSER_CONTEXT)
            && launchAge > 2_500) {
            try {
                if ((await listMainProcessPids()).length === 0)
                    bridge.cancelExpectedContext();
            }
            catch {
                // Process inventory is best-effort; leave live pairing unchanged.
            }
        }
        return snapshot();
    }
    function snapshot() {
        const browser = bridge.snapshotContext(EQUINOX_AGENT_BROWSER_CONTEXT);
        return {
            supported: supportedPlatform(platform),
            context: EQUINOX_AGENT_BROWSER_CONTEXT,
            isolated: true,
            ready: Boolean(browser.ready),
            extensionVersion: browser.extension?.extensionVersion ?? null,
            connectedAt: browser.connectedAt ?? null,
            pairing: bridge.snapshot().pairing?.context === EQUINOX_AGENT_BROWSER_CONTEXT,
            setupComplete,
            lastLaunchAt,
            lastLaunchSetup,
            lastLaunchError,
            chromePath: lastChromePath,
            storeUrl: EQUINOX_BROWSER_STORE_URL,
        };
    }
    return Object.freeze({ launch, ensureReady, shutdown, status, snapshot, identifyHostContext });
}
