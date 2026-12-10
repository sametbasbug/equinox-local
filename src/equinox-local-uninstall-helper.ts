type RemoveFileSystem = Pick<typeof fs, "lstat" | "rm" | "realpath" | "readdir"> & Partial<Pick<typeof fs, "open" | "readFile">>;
type ExecResult = {stdout: string | Buffer; stderr: string | Buffer};
type Exec = (file: string, argv: string[], options?: Record<string, unknown>) => Promise<ExecResult>;
type ShellEnv = NodeJS.ProcessEnv;
type Installation = ReturnType<typeof resolveEquinoxLocalInstallation>;
type MainStateOptions = {platform?: string | undefined; arch?: string | undefined; homeDir?: string | undefined; env?: ShellEnv | undefined; fsImpl?: typeof fs};
type DirectoryOptions = {fsImpl?: typeof fs};
type RemoveOptions = DirectoryOptions & {recursive?: boolean};
type WindowsOwnership = {enabled: boolean; expectedCommand?: string};
type RegistryOptions = {expectedCommand?: string | undefined;execFileImpl?: Exec;env?: ShellEnv};
type UnregisterOptions = RegistryOptions & {readImpl?: (input: RegistryOptions) => Promise<WindowsOwnership>};
type ShellRegistrationOptions = {programRoot?: string | undefined;execFileImpl?: Exec;env?: ShellEnv};
type ExitOptions = {
  processAliveImpl?: ((pid: number) => boolean) | undefined;
  sleepImpl?: (ms: number) => Promise<unknown>;
  attempts?: number;
};
type WindowsOptions = {
  installation?: Installation; removeUserData?: boolean; env?: ShellEnv; homeDir?: string;
  shellPid?: number; fsImpl?: typeof fs; sleepImpl?: (ms: number) => Promise<unknown>;
  processAliveImpl?: ((pid: number) => boolean) | undefined;
  readCurrentImpl?: typeof readManagedCurrentRelease;
  assertStableShellImpl?: typeof assertWindowsStableShellOwnedByRelease;
  assertNativeMessagingImpl?: typeof assertWindowsNativeMessagingHostOwnership;
  unregisterNativeMessagingImpl?: typeof unregisterWindowsNativeMessagingHost;
  launcherPathImpl?: typeof windowsNativeMessagingLauncherPath;
  platformPathsImpl?: typeof equinoxLocalPlatformPaths;
  removePathImpl?: (target: string, opts: RemoveOptions) => Promise<boolean>;
  readStartupImpl?: typeof readWindowsStartupRegistrationOwnership;
  unregisterStartupImpl?: typeof unregisterWindowsStartupRegistration;
  cleanupShellRegistrationImpl?: typeof removeWindowsShellRegistration;
  inspectOwnedMainStateImpl?: typeof inspectOwnedMainUninstallState;
  execFileImpl?: Exec;
};
type HelperOptions = {
  argv?: string[];env?: ShellEnv;homeDir?: string;uid?: number | null;fsImpl?: typeof fs;
  sleepImpl?: (ms: number) => Promise<unknown>;execFileImpl?: Exec;platform?: string;arch?: string;
  runWindowsImpl?: typeof runWindowsEquinoxLocalUninstall;
};
type ErrorCode = {code?: string};

import { execFile as execFileCallback, spawn } from "node:child_process";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import {
  equinoxLocalAppPath,
  equinoxLocalAppRuntimeWrapperPath,
  validateEquinoxLocalAppHost,
} from "./equinox-local-app-host.js";
import { resolveEquinoxLocalInstallation } from "./equinox-local-installation.js";
import { validateManagedSourceInstallStamp } from "./equinox-local-main-update.js";
import { equinoxLocalManagedSourcePaths } from "./equinox-local-managed-source-installation.js";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
import { inspectPrivateStatePath, protectWindowsPrivateStatePath } from "./equinox-local-private-state.js";
import {
  assertWindowsNativeMessagingHostOwnership,
  unregisterWindowsNativeMessagingHost,
  windowsNativeMessagingLauncherPath,
} from "./equinox-browser-windows-native-messaging.js";
import { equinoxLocalPlatformPaths } from "./equinox-local-platform.js";
import { removeEquinoxLocalCli } from "./equinox-local-cli-installation.js";
import { readManagedCurrentRelease } from "./equinox-local-update-activation.js";
import { readEquinoxLocalMainNativePointer } from "./equinox-local-main-native-state.js";
import { validateTrustedMainInstallPointer } from "./equinox-local-main-install-pointer.js";
import { equinoxLocalUpdateTarget } from "./equinox-local-updater.js";
import { assertWindowsStableShellOwnedByRelease } from "./equinox-local-windows-stable-shell.js";
import { requestDesktopUninstallShutdown } from "./equinox-local-desktop-control.js";

const execFile = promisify(execFileCallback);
const START_DELAY_MS = 1_500;
const NATIVE_HOST_NAME = "dev.equinox.browser";
const WINDOWS_STARTUP_REGISTRY_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const WINDOWS_STARTUP_VALUE_NAME = "Equinox Local";
const WINDOWS_STARTUP_SUBKEY_ENV_KEY = "EQUINOX_LOCAL_STARTUP_REGISTRY_SUBKEY";
const WINDOWS_STARTUP_VALUE_ENV_KEY = "EQUINOX_LOCAL_STARTUP_VALUE_NAME";
const WINDOWS_STARTUP_REGISTRY_SUBKEY = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const WINDOWS_SHELL_REGISTRATION_CLEANUP_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$exe = Join-Path $env:EQUINOX_LOCAL_EXPECTED_PROGRAM_ROOT 'EquinoxLocal.exe'",
  "$expectedUninstall = '" + '"' + "' + $exe + '" + '"' + " --uninstall'",
  "$subkey = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Equinox Local'",
  "$registry = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($subkey, $true)",
  "if ($null -ne $registry) {",
  "  try {",
  "    if ($registry.GetValue('EquinoxLocalManagedInstall') -ne 1 -or $registry.GetValue('DisplayName') -cne 'Equinox Local' -or $registry.GetValue('InstallLocation') -ne $env:EQUINOX_LOCAL_EXPECTED_PROGRAM_ROOT -or $registry.GetValue('UninstallString') -cne $expectedUninstall) { throw 'Foreign Windows app uninstall registration; refusing cleanup' }",
  "  } finally { $registry.Dispose() }",
  "}",
  "$programs = [Environment]::GetFolderPath('Programs')",
  "if ([string]::IsNullOrWhiteSpace($programs)) {",
  "  $appData = $env:APPDATA",
  "  if ([string]::IsNullOrWhiteSpace($appData)) {",
  "    if ([string]::IsNullOrWhiteSpace($env:USERPROFILE)) { throw 'Windows user profile is unavailable' }",
  "    $appData = Join-Path (Join-Path $env:USERPROFILE 'AppData') 'Roaming'",
  "  }",
  "  if (-not [IO.Path]::IsPathRooted($appData)) { throw 'Windows Start Menu path is not absolute' }",
  "  $programs = Join-Path (Join-Path (Join-Path (Join-Path $appData 'Microsoft') 'Windows') 'Start Menu') 'Programs'",
  "}",
  "$shortcutPath = Join-Path $programs 'Equinox Local.lnk'",
  "if ([IO.File]::Exists($shortcutPath)) {",
  "  $info = New-Object IO.FileInfo($shortcutPath)",
  "  if (($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Start Menu shortcut is not owned' }",
  "  $shell = New-Object -ComObject WScript.Shell",
  "  try {",
  "    $shortcut = $shell.CreateShortcut($shortcutPath)",
  "    if (-not [string]::Equals([IO.Path]::GetFullPath($shortcut.TargetPath), [IO.Path]::GetFullPath($exe), [StringComparison]::OrdinalIgnoreCase)) { throw 'Start Menu shortcut is foreign' }",
  "  } finally { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell) }",
  "  [IO.File]::Delete($shortcutPath)",
  "}",
  "$desktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)",
  "if ([IO.Path]::IsPathRooted($desktop)) {",
  "  $desktopShortcut = Join-Path $desktop 'Equinox Local.lnk'",
  "  if ([IO.File]::Exists($desktopShortcut)) {",
  "    try {",
  "      $info = Get-Item -LiteralPath $desktopShortcut -Force -ErrorAction Stop",
  "      if (($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0 -or [string]::IsNullOrEmpty($info.LinkType)) {",
  "        $shell = New-Object -ComObject WScript.Shell",
  "        try {",
  "          $shortcut = $shell.CreateShortcut($desktopShortcut)",
  "          $target = $shortcut.TargetPath",
  "          if ([IO.Path]::IsPathRooted($target) -and [string]::Equals([IO.Path]::GetFullPath($target), [IO.Path]::GetFullPath($exe), [StringComparison]::OrdinalIgnoreCase)) { [IO.File]::Delete($desktopShortcut) }",
  "        } finally { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell) }",
  "      }",
  "    } catch { Write-Warning 'Desktop shortcut could not be cleaned up' }",
  "  }",
  "}",
  "if ([Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($subkey) -ne $null) {",
  "  [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKey($subkey, $false)",
  "}",
].join("\n");

export async function removeWindowsShellRegistration({ programRoot, execFileImpl = execFile as Exec, env = process.env }: ShellRegistrationOptions = {}) {
  if (typeof programRoot !== 'string' || !path.win32.isAbsolute(programRoot) ||
      !path.win32.basename(programRoot).toLowerCase().endsWith('equinox local')) {
    throw new Error('Windows shell integration cleanup requires the validated program root.');
  }
  const spawnEnv = { ...windowsStartupRegistryReadEnvironment(env), EQUINOX_LOCAL_EXPECTED_PROGRAM_ROOT: programRoot };
  const encodedScript = Buffer.from(WINDOWS_SHELL_REGISTRATION_CLEANUP_SCRIPT, "utf16le").toString("base64");
  await execFileImpl(windowsPowerShellPath(env), ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodedScript], {
    env: spawnEnv, timeout: 60_000, maxBuffer: 4096, windowsHide: true,
  });
  return Object.freeze({ cleaned: true });
}

const READ_WINDOWS_STARTUP_SCRIPT = [
  "$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($env:EQUINOX_LOCAL_STARTUP_REGISTRY_SUBKEY, $false)",
  "if ($null -eq $key) { [Console]::Out.WriteLine('missing'); exit 0 }",
  "try {",
  "  $value = $key.GetValue($env:EQUINOX_LOCAL_STARTUP_VALUE_NAME, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
  "  if ($null -eq $value) { [Console]::Out.WriteLine('missing'); exit 0 }",
  "  if ($value -isnot [string]) { [Console]::Out.WriteLine('invalid'); exit 0 }",
  "  $hex = [BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes($value)).Replace('-', '')",
  "  [Console]::Out.WriteLine('value:' + $hex)",
  "} finally { $key.Dispose() }",
].join("; ");

function windowsRegPath(env: NodeJS.ProcessEnv = process.env): string {
  const root = env?.SystemRoot || env?.SYSTEMROOT;
  if (typeof root === "string" && path.win32.isAbsolute(root)) return path.win32.join(root, "System32", "reg.exe");
  if (process.platform !== "win32") return "reg.exe";
  throw new Error("Windows SystemRoot is unavailable for registry access.");
}

function windowsPowerShellPath(env: ShellEnv = process.env): string {
  const root = env?.SystemRoot || env?.SYSTEMROOT;
  if (typeof root === "string" && path.win32.isAbsolute(root)) {
    return path.win32.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  }
  if (process.platform !== "win32") return "powershell.exe";
  throw new Error("Windows SystemRoot is unavailable for uninstall registry access.");
}

function windowsStartupRegistryReadEnvironment(env: ShellEnv = process.env): Record<string, string> {
  const entries = {
    SystemRoot: env?.SystemRoot || env?.SYSTEMROOT,
    WINDIR: env?.WINDIR || env?.SystemRoot || env?.SYSTEMROOT,
    USERPROFILE: env?.USERPROFILE,
    LOCALAPPDATA: env?.LOCALAPPDATA,
    APPDATA: env?.APPDATA,
    TEMP: env?.TEMP,
    TMP: env?.TMP,
    [WINDOWS_STARTUP_SUBKEY_ENV_KEY]: WINDOWS_STARTUP_REGISTRY_SUBKEY,
    [WINDOWS_STARTUP_VALUE_ENV_KEY]: WINDOWS_STARTUP_VALUE_NAME,
  };
  return Object.fromEntries(Object.entries(entries).filter(([, value]) => typeof value === "string" && value.length > 0)) as Record<string, string>;
}

function parseMode(argv: string[]): boolean {
  if (argv.length !== 2 || argv[0] !== "--uninstall") {
    throw new Error("Usage: equinox-local-uninstall-helper.js --uninstall --preserve-user-data|--remove-user-data");
  }
  if (argv[1] === "--preserve-user-data") return false;
  if (argv[1] === "--remove-user-data") return true;
  throw new Error("Unknown Equinox Local uninstall mode.");
}

async function removeIfExists(target: string, { recursive = false, fsImpl = fs }: RemoveOptions = {}): Promise<boolean> {
  let stat;
  try {
    stat = await fsImpl.lstat(target);
  } catch (error) {
    if ((error as ErrorCode)?.code === "ENOENT") return false;
    throw error;
  }
  if (recursive && (!stat.isDirectory() || stat.isSymbolicLink())) {
    throw new Error("Refusing recursive uninstall of an unowned directory or symlink.");
  }
  await fsImpl.rm(target, { recursive, force: false });
  return true;
}

async function verifyUninstallDirectoryIfPresent(target: string, { fsImpl = fs }: DirectoryOptions = {}): Promise<void> {
  try {
    const stat = await fsImpl.lstat(target);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Unsafe uninstall directory: ${target}`);
  } catch (error) { if ((error as ErrorCode)?.code !== "ENOENT") throw error; }
}

// Preserve-mode uninstall must not mistake legacy 5.2.x data (or a foreign
// directory with the same name) for an admitted managed-source enrollment.
const OWNED_MAIN_ENTRIES = new Set([
  "install.json", "current-source.conf", "sources", "enrollment-staging", "active.json",
  "receipts", "staging", "handoff", "current-native.json", "native-store",
]);
const MAIN_SOURCE_SHA = /^[a-f0-9]{40}$/u;

async function readNativeUninstallRelease(root:string,platform:string,arch:string,fsImpl:typeof fs) {
  const api=platform==="win32"?path.win32:path.posix;
  const pointer=api.join(root,"current-native.json");
  try {
    const stat=await fsImpl.lstat(pointer);
    if(!stat.isFile()||stat.isSymbolicLink())throw new Error("Unsafe native Main uninstall pointer.");
  }catch(error){if((error as ErrorCode)?.code==="ENOENT")return null;throw error;}
  const native=await readEquinoxLocalMainNativePointer(pointer,{transactionRoot:root,fsImpl});
  const {data}=await readBoundedNormalFile(api.join(api.dirname(native.releaseDir),"signed-selector.json"),{
    platform,fsImpl,minBytes:200,maxBytes:16*1024,encoding:"utf8",label:"Signed Main uninstall selector",
  });
  const signed=validateTrustedMainInstallPointer(JSON.parse(data),{expectedSourceSha:native.sourceSha});
  const target=equinoxLocalUpdateTarget({platform,arch});
  const row=signed.targets.find(value=>value.target===target);
  if(!row||native.target!==target||native.runtimeContractSha256!==row.runtimeContractSha256||native.payloadVersion!==signed.version)
    throw new Error("Native Main uninstall identity differs from its signed selector.");
  return Object.freeze({version:signed.version,releaseDir:native.releaseDir,sourceSha:native.sourceSha});
}

async function assertOwnedMainUninstallEntries(root:string,api:typeof path.posix,fsImpl:typeof fs) {
  for(const name of await fsImpl.readdir(root)){
    if(!OWNED_MAIN_ENTRIES.has(name))throw new Error("Main uninstall state contains a foreign entry; refusing cleanup.");
    if(name==="active.json")throw new Error("Main update is active or interrupted; refusing concurrent uninstall.");
    const stat=await fsImpl.lstat(api.join(root,name));
    if(stat.isSymbolicLink()||(!stat.isFile()&&!stat.isDirectory()))throw new Error("Main uninstall contains an unsafe entry.");
  }
}

async function assertOwnedNativeUninstallStore(root:string,api:typeof path.posix,fsImpl:typeof fs) {
    await assertOwnedMainUninstallEntries(root,api,fsImpl);
    const store=api.join(root,"native-store");
    await verifyUninstallDirectoryIfPresent(store,{fsImpl});
    for(const target of await fsImpl.readdir(store)){
      if(!/^(?:darwin|win32)-(?:arm64|x64)$/u.test(target))throw new Error("Foreign native Main store target.");
      const targetRoot=api.join(store,target);
      await verifyUninstallDirectoryIfPresent(targetRoot,{fsImpl});
      for(const sha of await fsImpl.readdir(targetRoot)){
        if(!MAIN_SOURCE_SHA.test(sha))throw new Error("Foreign native Main store entry.");
        await verifyUninstallDirectoryIfPresent(api.join(targetRoot,sha),{fsImpl});
      }
    }
}

export async function inspectOwnedMainUninstallState({ platform, arch, homeDir, env, fsImpl = fs }: MainStateOptions = {}): Promise<string | null> {
  const paths = equinoxLocalManagedSourcePaths({ platform: platform!, arch: arch!, homeDir: homeDir!, env: env! });
  const root = paths.mainTransactionRoot;
  let stat;
  try { stat = await fsImpl.lstat(root); }
  catch (error) { if ((error as ErrorCode)?.code === "ENOENT") return null; throw error; }
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Main uninstall state root is not a normal owned directory.");
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  await verifyUninstallDirectoryIfPresent(pathApi.dirname(root), { fsImpl });
  const realRoot = await fsImpl.realpath(root);
  const expectedRealRoot = pathApi.join(await fsImpl.realpath(pathApi.dirname(root)), pathApi.basename(root));
  if ((platform === "win32" ? pathApi.normalize(realRoot).toLowerCase() : realRoot)
      !== (platform === "win32" ? pathApi.normalize(expectedRealRoot).toLowerCase() : expectedRealRoot)) {
    throw new Error("Main uninstall state root has an unsafe path identity.");
  }
  // Signed native Main has no Git enrollment stamp. Validate its exact
  // current release and original production selector before claiming state.
  const native=await readNativeUninstallRelease(root,platform!,arch!,fsImpl);
  if(native){
    await assertOwnedNativeUninstallStore(root,pathApi,fsImpl);
    return root;
  }
  // Legacy Stable installations carry no managed-source stamp. In that case
  // leave any unclaimed update state alone instead of adopting it as ours.
  let stampData;
  try {
    ({ data: stampData } = await readBoundedNormalFile(paths.installStampPath, {
      fsImpl, minBytes: 2, maxBytes: 8 * 1024, encoding: "utf8", label: "Main uninstall install stamp",
    }));
  } catch (error) { if ((error as ErrorCode)?.code === "ENOENT") return null; throw error; }
  try { validateManagedSourceInstallStamp(JSON.parse(stampData)); }
  catch { throw new Error("Main uninstall state has an invalid managed-source install stamp."); }
  const { data: pointer } = await readBoundedNormalFile(paths.sourcePointerPath, {
    fsImpl, minBytes: 1, maxBytes: 8 * 1024, encoding: "utf8", label: "Main uninstall source pointer",
  });
  const fields = pointer.trimEnd().split(/\r?\n/u).map((entry) => entry.split("="));
  if (fields.length !== 3 || fields.some(([key, value], index) => !value ||
    key !== ["schemaVersion", "sourceRoot", "sha"][index])) {
    throw new Error("Main uninstall source pointer is malformed.");
  }
  const sha = fields[2]![1]!;
  if (fields[0]![1] !== "1" || !MAIN_SOURCE_SHA.test(sha) ||
      fields[1]!.slice(1).join("=") !== pathApi.join(root, "sources", sha)) {
    throw new Error("Main uninstall source pointer is not product-owned.");
  }
  for (const name of await fsImpl.readdir(root)) {
    if (!OWNED_MAIN_ENTRIES.has(name)) throw new Error("Main uninstall state contains a foreign entry; refusing cleanup.");
    if (name === "active.json") throw new Error("Main update is active or interrupted; refusing concurrent uninstall.");
  }
  const sourcesRoot = pathApi.join(root, "sources");
  let sourcesStat;
  try { sourcesStat = await fsImpl.lstat(sourcesRoot); }
  catch (error) { if ((error as ErrorCode)?.code === "ENOENT") throw new Error("Main uninstall owned sources are missing."); throw error; }
  if (!sourcesStat.isDirectory() || sourcesStat.isSymbolicLink()) throw new Error("Main uninstall owned sources directory is unsafe.");
  for (const name of await fsImpl.readdir(sourcesRoot)) {
    if (!MAIN_SOURCE_SHA.test(name)) throw new Error("Main uninstall source store contains foreign data.");
    const entry = await fsImpl.lstat(pathApi.join(sourcesRoot, name));
    if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error("Main uninstall source store contains an unsafe checkout.");
  }
  return root;
}

async function removeOwnedNativeHostManifest({ homeDir, installRoot, fsImpl = fs }: {homeDir: string; installRoot: string;fsImpl?: typeof fs}): Promise<boolean> {
  const manifestPath = path.join(
    homeDir,
    "Library",
    "Application Support",
    "Google",
    "Chrome",
    "NativeMessagingHosts",
    `${NATIVE_HOST_NAME}.json`,
  );
  try {
    const { data } = await readBoundedNormalFile(manifestPath, {
      fsImpl,
      minBytes: 1,
      maxBytes: 16 * 1024,
      encoding: "utf8",
      label: "Equinox Browser Native Messaging manifest",
    });
    const manifest = JSON.parse(data);
    if (path.resolve(manifest?.path || "") !== path.join(installRoot, "equinox-browser-native-host")) return false;
    await fsImpl.rm(manifestPath, { force: false });
    return true;
  } catch (error) {
    if ((error as ErrorCode)?.code === "ENOENT") return false;
    throw error;
  }
}

async function removeOwnedEquinoxLocalAppHost({ homeDir, fsImpl = fs, execFileImpl = execFile as Exec }: {homeDir: string;fsImpl?: typeof fs;execFileImpl?: Exec}): Promise<boolean> {
  const appPath = equinoxLocalAppPath(homeDir);
  try { await fsImpl.lstat(appPath); }
  catch (error) {
    if ((error as ErrorCode)?.code === "ENOENT") return false;
    throw error;
  }
  await validateEquinoxLocalAppHost(appPath, { fsImpl, execFileImpl: execFileImpl as typeof execFile });
  await fsImpl.rm(appPath, { recursive: true, force: false });
  return true;
}

export async function readWindowsStartupRegistrationOwnership({
  expectedCommand, execFileImpl = execFile as Exec, env = process.env,
}: RegistryOptions = {}) {
  if (typeof expectedCommand !== "string" || !expectedCommand) throw new Error("Expected Windows startup command is required for uninstall.");
  const { stdout } = await execFileImpl(windowsPowerShellPath(env), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", READ_WINDOWS_STARTUP_SCRIPT], {
    timeout: 15_000, maxBuffer: 64 * 1024, windowsHide: true,
    env: windowsStartupRegistryReadEnvironment(env),
  });
  const output = String(stdout).trim();
  if (output === "missing") return Object.freeze({ enabled: false, expectedCommand });
  if (!output.startsWith("value:")) throw new Error("Windows startup registration is malformed; refusing managed uninstall.");
  const hex = output.slice("value:".length);
  if (!hex || hex.length % 2 !== 0 || !/^[0-9A-F]+$/u.test(hex)) {
    throw new Error("Windows startup registration is malformed; refusing managed uninstall.");
  }
  const parsed = Buffer.from(hex, "hex").toString("utf8");
  if (!parsed || parsed.toLowerCase() !== expectedCommand.toLowerCase()) {
    throw new Error("Windows startup registration is foreign; refusing managed uninstall.");
  }
  return Object.freeze({ enabled: true, expectedCommand });
}

export async function unregisterWindowsStartupRegistration({
  expectedCommand, execFileImpl = execFile as Exec, env = process.env, readImpl = readWindowsStartupRegistrationOwnership,
}: UnregisterOptions = {}) {
  const current = await readImpl({ expectedCommand, execFileImpl, env });
  if (!current.enabled) return Object.freeze({ removed: false });
  await execFileImpl(windowsRegPath(env), ["DELETE", WINDOWS_STARTUP_REGISTRY_KEY, "/v", WINDOWS_STARTUP_VALUE_NAME, "/f"], {
    timeout: 5_000, maxBuffer: 64 * 1024, windowsHide: true, env,
  });
  const after = await readImpl({ expectedCommand, execFileImpl, env });
  if (after.enabled) throw new Error("Windows startup registration remained after uninstall removal.");
  return Object.freeze({ removed: true });
}

function sameWindowsPath(left: unknown, right: unknown): boolean {
  return typeof left === "string" && typeof right === "string"
    && path.win32.normalize(left).toLowerCase() === path.win32.normalize(right).toLowerCase();
}

async function waitForProcessExit(pid: number, {
  processAliveImpl = (value) => {
    try { process.kill(value, 0); return true; } catch (error) {
      if ((error as ErrorCode)?.code === "ESRCH") return false;
      throw error;
    }
  },
  sleepImpl = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  attempts = 150,
}: ExitOptions = {}): Promise<void> {
  if (!Number.isInteger(pid) || pid < 1) throw new Error("Uninstall requires the exact application owner pid.");
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (!processAliveImpl(pid)) return;
    if (attempt + 1 < attempts) await sleepImpl(100);
  }
  throw new Error("Application owner did not exit before managed uninstall cleanup.");
}

async function removeNormalPath(target: string, { recursive = false, fsImpl = fs }: RemoveOptions = {}): Promise<boolean> {
  let stat;
  try { stat = await fsImpl.lstat(target); } catch (error) {
    if ((error as ErrorCode)?.code === "ENOENT") return false;
    throw error;
  }
  if (stat.isSymbolicLink()) throw new Error(`Refusing to remove reparse/symlink uninstall target: ${target}`);
  if (recursive && !stat.isDirectory()) throw new Error(`Expected uninstall directory is not a normal directory: ${target}`);
  if (!recursive && !stat.isFile() && !stat.isDirectory()) throw new Error(`Unsupported uninstall target type: ${target}`);
  await fsImpl.rm(target, { recursive, force: false });
  return true;
}

export async function runWindowsEquinoxLocalUninstall({
  installation, removeUserData, env = process.env, homeDir = env.USERPROFILE,
  shellPid = Number(env.EQUINOX_LOCAL_UNINSTALL_SHELL_PID), fsImpl = fs,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), processAliveImpl,
  readCurrentImpl = readManagedCurrentRelease, assertStableShellImpl = assertWindowsStableShellOwnedByRelease,
  assertNativeMessagingImpl = assertWindowsNativeMessagingHostOwnership, unregisterNativeMessagingImpl = unregisterWindowsNativeMessagingHost,
  launcherPathImpl = windowsNativeMessagingLauncherPath, platformPathsImpl = equinoxLocalPlatformPaths, removePathImpl = removeNormalPath,
  readStartupImpl = readWindowsStartupRegistrationOwnership, unregisterStartupImpl = unregisterWindowsStartupRegistration,
  cleanupShellRegistrationImpl = removeWindowsShellRegistration,
  inspectOwnedMainStateImpl = inspectOwnedMainUninstallState, execFileImpl = execFile as Exec,
}: WindowsOptions = {}) {
  const expectedTarget = installation?.arch === "x64" ? "win32-x64"
    : installation?.arch === "arm64" ? "win32-arm64" : null;
  if (installation?.platform !== "win32" || expectedTarget === null || installation?.target !== expectedTarget) {
    throw new Error("Windows uninstall requires an exact native win32-x64 or win32-arm64 managed installation.");
  }
  if (typeof removeUserData !== "boolean") throw new Error("Windows uninstall requires an explicit data policy.");
  await waitForProcessExit(shellPid, { processAliveImpl, sleepImpl });
  const transactionRoot=equinoxLocalManagedSourcePaths({platform:"win32",arch:installation.arch,homeDir:homeDir!,env}).mainTransactionRoot;
  const native=await readNativeUninstallRelease(transactionRoot,"win32",installation.arch,fsImpl);
  if(installation.mainNativeSha&&native?.sourceSha!==installation.mainNativeSha)throw new Error("Signed Main uninstall source changed.");
  const current = native ?? await readCurrentImpl(installation as Parameters<typeof readManagedCurrentRelease>[0]);
  if (!sameWindowsPath(current.releaseDir, installation.releaseDir)) throw new Error("Windows uninstall release does not match the exact current pointer.");
  await assertStableShellImpl({ releaseDir: current.releaseDir, programRoot: installation.programRoot!, fsImpl });
  const expectedStartupCommand = env.EQUINOX_LOCAL_EXPECTED_STARTUP_COMMAND;
  await readStartupImpl({ expectedCommand: expectedStartupCommand, execFileImpl, env });
  const launcherPath = launcherPathImpl(current.releaseDir);
  const ownership = await assertNativeMessagingImpl({
    manifestRoot: installation.nativeMessagingManifestRoot!, acceptedLauncherPaths: [launcherPath], fsImpl, env,
  });
  const layout = platformPathsImpl({ platform: "win32", arch: installation.arch, homeDir: homeDir!, env: env! });
  if (!sameWindowsPath(layout.appDataRoot, installation.installRoot)
      || !sameWindowsPath(layout.programRoot, installation.programRoot)
      || !sameWindowsPath(layout.nativeMessagingManifestRoot, installation.nativeMessagingManifestRoot)) {
    throw new Error("Windows uninstall managed layout changed unexpectedly.");
  }
  if(native)await assertOwnedNativeUninstallStore(transactionRoot,path.win32,fsImpl);
  const mainRoot = removeUserData ? null : native ? transactionRoot : await inspectOwnedMainStateImpl({
    platform: "win32", arch: installation.arch, homeDir: homeDir!, env, fsImpl,
  });
  if (!removeUserData) await verifyUninstallDirectoryIfPresent(layout.runtimeRoot, { fsImpl });
  await removeEquinoxLocalCli({platform:"win32",homeDir:homeDir!,installRoot:installation.installRoot!,env});
  await cleanupShellRegistrationImpl({ programRoot: installation.programRoot!, execFileImpl, env });
  await unregisterStartupImpl({ expectedCommand: expectedStartupCommand, execFileImpl, env });
  const removedNativeHost = await unregisterNativeMessagingImpl({ manifestPath: ownership.manifestPath, launcherPath, fsImpl, env });
  if (removedNativeHost.reason) throw new Error(`Windows Native Messaging ownership changed during uninstall: ${removedNativeHost.reason}`);

  await removePathImpl(installation.programRoot!, { recursive: true, fsImpl });
  if (removeUserData) {
    await removePathImpl(installation.installRoot!, { recursive: true, fsImpl });
  } else {
    // Repair/reinstall keeps user-owned tunnel credentials and profile too,
    // not only workspace/config. Remove product binaries and transaction data.
    const directoryTargets = [installation.releasesRoot!, installation.stagingRoot!, layout.runtimeRoot, layout.logsRoot];
    const fileTargets = [installation.currentPointer!, path.win32.join(installation.installRoot!, "update-state.json")];
    if (mainRoot) directoryTargets.push(mainRoot);
    for (const target of directoryTargets) await removePathImpl(target!, { recursive: true, fsImpl });
    for (const target of fileTargets) await removePathImpl(target!, { fsImpl });
  }
  return Object.freeze({ uninstalled: true, userDataRemoved: removeUserData, userDataPreserved: !removeUserData });
}

export async function runEquinoxLocalUninstallHelper({
  argv = process.argv.slice(2),
  env = process.env,
  homeDir = env.HOME,
  uid = typeof process.getuid === "function" ? process.getuid() : null,
  sleepImpl = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  execFileImpl = execFile as Exec,
  fsImpl = fs,
  platform = process.platform,
  arch = process.arch,
  runWindowsImpl = runWindowsEquinoxLocalUninstall,
}: HelperOptions = {}) {
  const removeUserData = parseMode(argv);
  homeDir = homeDir || (platform === "win32" ? env.USERPROFILE : env.HOME);
  const installation = resolveEquinoxLocalInstallation({ platform: platform!, arch: arch!, homeDir: homeDir!, env: env! });
  if (!installation.managed || !installation.selfUpdateSupported) {
    throw new Error("Uninstall helper requires a managed Equinox Local installation.");
  }
  if (platform === "win32") {
    return runWindowsImpl({ installation, removeUserData, env, homeDir: homeDir!, fsImpl, sleepImpl });
  }
  if (!Number.isInteger(uid) || uid! <= 0) throw new Error("A non-root user id is required for Equinox Local uninstall.");

  const layout = equinoxLocalPlatformPaths({ platform: platform!, arch: arch!, homeDir: homeDir!, env: env! });
  const mainRoot = removeUserData ? null : await inspectOwnedMainUninstallState({ platform, arch, homeDir: homeDir!, env, fsImpl });
  if (!removeUserData) await verifyUninstallDirectoryIfPresent(layout.runtimeRoot, { fsImpl });
  await sleepImpl(START_DELAY_MS);
  const desktopOwner = env.EQUINOX_LOCAL_DESKTOP_OWNER === "1";
  if (desktopOwner) {
    const receipt = await requestDesktopUninstallShutdown({ platform: "darwin", homeDir: homeDir! });
    await waitForProcessExit(receipt.ownerPid, { sleepImpl });
  } else {
    await execFileImpl("/bin/launchctl", [
      "bootout", `gui/${uid}/${installation.launchAgentLabel}`,
    ], { timeout: 15_000, maxBuffer: 1024 * 1024 }).catch(() => ({ stdout: "", stderr: "" }));
  }

  await removeEquinoxLocalCli({platform:"darwin",homeDir:homeDir!,installRoot:installation.installRoot!});
  await removeOwnedNativeHostManifest({ homeDir: homeDir!, installRoot: installation.installRoot!, fsImpl });
  if (!desktopOwner) await removeIfExists(installation.launchAgentPath!, { fsImpl });
  await removeOwnedEquinoxLocalAppHost({ homeDir: homeDir!, fsImpl, execFileImpl });
  for (const logName of ["Equinox Local.log", "Equinox Local.error.log"]) {
    await removeIfExists(path.join(homeDir!, "Library", "Logs", logName), { fsImpl });
  }

  if (removeUserData) {
    await removeIfExists(installation.installRoot!, { recursive: true, fsImpl });
  } else {
    for (const target of [
      installation.currentLink!,
      installation.releasesRoot!,
      installation.stagingRoot!,
      layout.runtimeRoot,
      ...(mainRoot ? [mainRoot] : []),
      // User-owned credentials, transport and tunnel-profile are preserved;
      // only installed executables, toolchains and owned update state go.
      path.join(installation.installRoot!, "equinox-browser-native-host"),
      equinoxLocalAppRuntimeWrapperPath(homeDir!),
      path.join(installation.installRoot!, "update-state.json"),
    ]) {
      await removeIfExists(target, {
        recursive: target === installation.releasesRoot || target === installation.stagingRoot || target === layout.runtimeRoot || target === mainRoot,
        fsImpl,
      });
    }
  }

  return Object.freeze({
    uninstalled: true,
    userDataRemoved: removeUserData,
    userDataPreserved: !removeUserData,
  });
}

// This gate exists only on the direct desktop-uninstall entry, not on the
// exported uninstall implementation or any generic execution protocol.
// The staged Node cannot unlink its own Windows executable. Give the OS
// PowerShell a finite wait on this exact process, then remove only the
// private one-file stage. Never schedule deletion of the installation root.
async function retireUninstallStage() {
  const stage=process.env.EQUINOX_LOCAL_UNINSTALL_STAGE;
  if(!stage)return;
  const root=await fs.realpath(os.tmpdir());
  if(!sameWindowsPath(path.dirname(stage),root)||!/^equinox-uninstall-[A-Za-z0-9]+$/u.test(path.basename(stage))||
     !sameWindowsPath(process.execPath,path.join(stage,"node.exe")))
    throw new Error("Uninstall stage identity is invalid.");
  const stat=await fs.lstat(stage);
  if(!stat.isDirectory()||stat.isSymbolicLink()||!sameWindowsPath(await fs.realpath(stage),stage))
    throw new Error("Uninstall stage directory is unsafe.");
  const quote=(value:string)=>"'"+value.replaceAll("'","''")+"'";
  const script=[
    "$ErrorActionPreference='Stop'",
    "$stage="+quote(stage),
    "$image=Join-Path $stage 'node.exe'",
    "$owner=Get-Process -Id "+process.pid+" -ErrorAction SilentlyContinue",
    "if ($null -ne $owner) { try { if ($owner.Path -eq $image -and -not $owner.WaitForExit(30000)) { exit 1 } } finally { $owner.Dispose() } }",
    "if (-not (Test-Path -LiteralPath $stage)) { exit 0 }",
    "if ((Get-Item -LiteralPath $stage -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 1 }",
    "for ($attempt=0; $attempt -lt 10; $attempt++) { try { if (Test-Path -LiteralPath $image) { Remove-Item -LiteralPath $image -Force }; [IO.Directory]::Delete($stage); exit 0 } catch { Start-Sleep -Milliseconds 300 } }",
    "exit 1",
  ].join("\r\n");
  const windows=process.env.SystemRoot??process.env.WINDIR;
  if(!windows||!path.win32.isAbsolute(windows))throw new Error("Windows system directory unavailable.");
  const child=spawn(path.join(windows,"System32","WindowsPowerShell","v1.0","powershell.exe"),
    ["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(script,"utf16le").toString("base64")],
    {cwd:root,windowsHide:true,detached:true,stdio:"ignore"});
  await new Promise<void>((resolve,reject)=>{child.once("spawn",resolve);child.once("error",reject);});
  child.unref();
}

async function runDirectUninstallEntry(): Promise<void> {
  const argv = process.argv.slice(2);
  if (!argv.includes("--wait-for-desktop-release")) {
    await runEquinoxLocalUninstallHelper();
    return;
  }
  try {
    try {
      if (process.platform !== "win32" || argv.length !== 3 || argv[2] !== "--wait-for-desktop-release") {
        throw new Error("Invalid desktop uninstall gate arguments.");
      }
      const uninstallArgv = argv.slice(0, 2);
      parseMode(uninstallArgv);
      const owner = process.env.EQUINOX_LOCAL_UNINSTALL_SHELL_PID;
      if (!owner || !/^[1-9][0-9]*$/u.test(owner) || !Number.isSafeInteger(Number(owner))
          || Number(owner) === process.pid) throw new Error("Invalid desktop uninstall owner pid.");
      const command = process.env.EQUINOX_LOCAL_EXPECTED_STARTUP_COMMAND;
      if (!command || /[\r\n\0]/u.test(command)) throw new Error("Invalid desktop uninstall startup command.");
      const installation = resolveEquinoxLocalInstallation({
        platform: process.platform, arch: process.arch, homeDir: process.env.USERPROFILE!, env: process.env,
      });
      if (!installation.managed || !installation.selfUpdateSupported) {
        throw new Error("Desktop uninstall gate requires a managed installation.");
      }
      await new Promise<void>((resolve, reject) => {
        const expected = Buffer.from("EQUINOX_UNINSTALL_GO\n");
        let received = Buffer.alloc(0);
        let settled = false;
        const timer = setTimeout(() => finish(new Error("Desktop uninstall release timed out.")), 30_000);
        const finish = (error?: Error | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          process.stdin.off("data", onData);
          process.stdin.off("end", onEnd);
          process.stdin.off("close", onEnd);
          process.stdin.pause();
          process.stdin.destroy();
          // Keep stream errors handled even if teardown races a pending write.
          if (error) reject(error); else resolve();
        };
        const onEnd = () => finish(new Error("Desktop uninstall release transport closed."));
        const onData = (chunk: Buffer) => {
          if (received.length + chunk.length > expected.length) {
            finish(new Error("Invalid desktop uninstall release.")); return;
          }
          received = Buffer.concat([received, chunk]);
          if (!expected.subarray(0, received.length).equals(received)) {
            finish(new Error("Invalid desktop uninstall release.")); return;
          }
          if (received.length === expected.length) finish();
        };
        process.stdin.on("error", finish);
        process.stdout.on("error", finish);
        process.stdin.on("data", onData);
        process.stdin.once("end", onEnd);
        process.stdin.once("close", onEnd);
        process.stdout.write("EQUINOX_UNINSTALL_READY\n", (error) => { if (error) finish(error); });
      });
      process.stdout.destroy();
      await runEquinoxLocalUninstallHelper({ argv: uninstallArgv });
    } finally {
      if (process.platform === "win32") await retireUninstallStage();
    }
  }catch(error){
    // The desktop has released the handoff and may already be gone. Keep
    // a local failure receipt if the owned logs directory still exists.
    try{
      const layout=equinoxLocalPlatformPaths({platform:"win32",arch:process.arch,homeDir:process.env.USERPROFILE!,env:process.env});
      const security=await inspectPrivateStatePath(layout.logsRoot,{platform:"win32",type:"directory",mode:"700"});
      if(security.exists&&security.safe){
        const file=path.join(layout.logsRoot,"uninstall-failure-"+Date.now()+".log");
        const message=(error instanceof Error?error.message:String(error)).replace(/[\r\n\0]/gu," ").slice(0,1024);
        await fs.writeFile(file,new Date().toISOString()+" "+message+"\n",{flag:"wx",mode:0o600});
        await protectWindowsPrivateStatePath({target:file,type:"file"});
      }
    }catch{/* Never overwrite or recreate an unverified log location. */}
    throw error;
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (invokedPath && import.meta.url === invokedPath) {
  runDirectUninstallEntry().catch(() => {
    process.exitCode = 1;
  });
}
