import { execFile as execFileCallback, spawn as spawnChild } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { equinoxLocalManagedLifecycle, equinoxLocalPlatformPaths } from "./equinox-local-platform.js";
import { resolveEquinoxLocalManagedSourceInstallation } from "./equinox-local-managed-source-installation.js";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
import { verifyWindowsPrivateStateAcl } from "./equinox-local-private-state.js";
import { equinoxLocalUpdateTarget, parseEquinoxVersion } from "./equinox-local-updater.js";
import { probeMcpTunnelControlPlane, runMcpHttpTunnel } from "./equinox-local-http-tunnel.js";

import type { SpawnOptions } from "node:child_process";

type SupervisorPathOptions = {platform?: string; arch?: string; env?: NodeJS.ProcessEnv};
type SupervisorPaths = {
  homeDir: string; installRoot: string; releasesRoot: string; stateRoot: string;
  logsRoot: string; downloadsRoot: string; configPath: string;
  currentLink: string | null; currentPointer: string; programRoot: string;
  nativeMessagingManifestRoot: string; transportConfigPath: string;
  runtimeKeyPath: string; onboardingStatePath: string; profileDir: string;
};
type Transport = Readonly<{version: number; mode: string; tunnelId: string}>;
type Release = Readonly<{
  version: string; releaseDir: string; metadata: Readonly<Record<string, unknown>>;
  nativeInstallation?: ManagedInstall;
}>;
type AclResult = {safe: boolean; reason?: unknown};
type ReadTransportOptions = {
  platform?: string;
  verifyWindowsAcl?: (input: {target: string; type: "file"}) => Promise<AclResult>;
};
type ManagedChildResult = Readonly<{
  code: number | null;
  signal: NodeJS.Signals | null;
  terminatingSignal: NodeJS.Signals | null;
  retryRequested?:boolean;
}>;
type ManagedChildOptions = {
  cwd: string; env: NodeJS.ProcessEnv;
  stdio: ["ignore" | "pipe", "inherit", "inherit"];
  reconnect?:{delayMs:number;preflight:()=>Promise<unknown>};
};
type ManagedInstall = {kind?: string; sourceRoot?: string; [key: string]: unknown};
type ManagedSourceResolver = NonNullable<ManagedSupervisorOptions["resolveManagedSourceImpl"]>;
type NativeSupervisorOptions = {
  platform?: string;arch?: string;sourceEnv?: NodeJS.ProcessEnv;
  resolveManagedSourceImpl?: ManagedSourceResolver;
};
type ManagedSupervisorOptions = {
  platform?: string; arch?: string; homeDir?: string; sourceEnv?: NodeJS.ProcessEnv;
  execFileImpl?: (command: string, args: readonly string[], options: {
    cwd: string; env: NodeJS.ProcessEnv; timeout: number; maxBuffer: number;
  }) => Promise<unknown>;
  runChildImpl?: (command: string, args: string[], options: ManagedChildOptions) => Promise<ManagedChildResult>;
  resolveManagedSourceImpl?: (options: {
    baseInstallation: Record<string, unknown>; platform: string; arch: string;
    homeDir: string; env: NodeJS.ProcessEnv;
  }) => Promise<ManagedInstall | null | undefined>;
};
type EnvironmentOptions = {paths: SupervisorPaths; releaseDir: string; sourceEnv?: NodeJS.ProcessEnv};


const execFile = promisify(execFileCallback);
const TRANSPORT_CONFIG_VERSION = 1;
const TRANSPORT_MODE = "openai-tunnel";
const PROFILE_NAME = "equinox-local";
const MAX_TRANSPORT_CONFIG_BYTES = 16 * 1024;
const MAX_RUNTIME_KEY_BYTES = 4 * 1024;
export const TUNNEL_ID_PATTERN = /^tunnel_[a-f0-9]{32}$/u;

function inside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function boundedMessage(value: unknown): string {
  return String(value ?? "")
    .replace(/[\r\n\u0000-\u001f\u007f]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 400);
}

function log(message: unknown): void {
  process.stderr.write(`[Equinox Local supervisor] ${boundedMessage(message)}\n`);
}

export function managedSupervisorPaths(homeDir = os.homedir(), {
  platform = process.platform,
  arch = process.arch,
  env = process.env,
}: SupervisorPathOptions = {}): Readonly<SupervisorPaths> {
  const layout = equinoxLocalPlatformPaths({ platform, arch, homeDir, env });
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  const installRoot = layout.appDataRoot;
  return Object.freeze({
    homeDir: layout.homeDir,
    installRoot,
    releasesRoot: layout.releasesRoot,
    stateRoot: layout.stateRoot,
    logsRoot: layout.logsRoot,
    downloadsRoot: layout.downloadsRoot,
    configPath: layout.configPath,
    currentLink: platform === "darwin" ? layout.currentPointer : null,
    currentPointer: layout.currentPointer,
    programRoot: layout.programRoot,
    nativeMessagingManifestRoot: layout.nativeMessagingManifestRoot,
    transportConfigPath: pathApi.join(installRoot, "transport.json"),
    runtimeKeyPath: pathApi.join(installRoot, "secrets", "openai-runtime-key"),
    onboardingStatePath: pathApi.join(installRoot, "onboarding-state.json"),
    profileDir: pathApi.join(installRoot, "tunnel-profile"),
  });
}

async function assertNormalFile(filePath: string, label: string, { executable = false, maxBytes = null }: {executable?: boolean; maxBytes?: number | null} = {}) {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} must be a normal file.`);
  if (Number.isFinite(maxBytes) && (stat.size < 1 || stat.size > (maxBytes as number))) {
    throw new Error(`${label} has an invalid size.`);
  }
  if (executable && (stat.mode & 0o111) === 0) throw new Error(`${label} must be executable.`);
  return stat;
}

export async function resolveSupervisorRelease(paths: SupervisorPaths, {
  platform = process.platform,
  arch = process.arch,
  sourceEnv = process.env,
  resolveManagedSourceImpl = resolveEquinoxLocalManagedSourceInstallation,
}:NativeSupervisorOptions = {}):Promise<Release>{
  const link = await fs.lstat(paths.currentLink!);
  if (!link.isSymbolicLink()) throw new Error("Managed current pointer must be a symbolic link.");
  const releaseDir = await fs.realpath(paths.currentLink!);
  const nativeTarget = equinoxLocalUpdateTarget({platform,arch});
  // macOS /var can resolve to /private/var; compare both sides after
  // canonicalization, while the existing signed runtime verifier still
  // validates the original fixed per-user transaction root.
  const nativeRoot = path.posix.join(await fs.realpath(paths.stateRoot), "main-update", "native-store", nativeTarget);
  const relativeNative = path.posix.relative(nativeRoot,releaseDir).split(path.posix.sep);
  const nativeSha = relativeNative.length === 2 && /^[a-f0-9]{40}$/u.test(relativeNative[0] ?? "") &&
    relativeNative[1] === "release" ? relativeNative[0] : null;
  let nativeInstallation:ManagedInstall|undefined;
  if(nativeSha){
    // This is a distinct branch from Stable. The existing production-root
    // signed selector and current-native fingerprinted pointer MUST admit
    // the actual release before any Node, tunnel or local server executes.
    const installation=await resolveManagedSourceImpl({
      baseInstallation:{
        kind:"managed",managed:true,selfUpdateSupported:true,
        // This SHA is derived only from the canonical, product-owned native
        // store path. Pass it into the signed selector/pointer verifier:
        // without it, a fresh Git-free Main is treated as unadmitted.
        platform,arch,target:nativeTarget,mainNativeSha:nativeSha,
        installRoot:paths.installRoot,releasesRoot:paths.releasesRoot,releaseDir,
      },
      platform,arch,homeDir:paths.homeDir,env:sourceEnv,
    });
    if(installation?.kind!=="managed-main" ||
       installation.sourceSha!==nativeSha ||
       installation.mainNativeSha!==nativeSha ||
       installation.releaseDir!==releaseDir) {
      throw new Error("Supervisor native Main SHA was not admitted by the production-signed runtime identity.");
    }
    nativeInstallation=installation;
  }else{
    const releasesRoot = await fs.realpath(paths.releasesRoot);
    if (!inside(releasesRoot, releaseDir) || path.dirname(releaseDir) !== releasesRoot) {
      throw new Error("Managed current pointer escaped the releases root.");
    }
  }
  const metadataPath = path.join(releaseDir, "release.json");
  const { data: metadataText } = await readBoundedNormalFile(metadataPath, {
    minBytes: 1,
    maxBytes: 16 * 1024,
    encoding: "utf8",
    label: "Release metadata",
  });
  const metadata = JSON.parse(metadataText) as Record<string, unknown>;
  const expectedTarget = nativeTarget;
  if (
    metadata?.schemaVersion !== 1 ||
    (nativeInstallation
      ? (metadata?.sourceSha !== nativeSha ||
         metadata?.version !== nativeInstallation.version)
      : metadata?.version !== path.basename(releaseDir)) ||
    metadata?.target !== expectedTarget ||
    (metadata?.nativeAppShellVersion !== undefined && (!Number.isSafeInteger(metadata.nativeAppShellVersion) || (metadata.nativeAppShellVersion as number) < 1)) ||
    metadata?.serverEntry !== "server.js"
  ) {
    throw new Error(`Managed release metadata is invalid for ${expectedTarget}.`);
  }
  const version = metadata.version as string;
  parseEquinoxVersion(version);
  for (const relative of [
    path.join("runtime", "node", "bin", "node"),
    path.join("runtime", "tunnel", "tunnel-client"),
    path.join("runtime", "tunnel", "cloudflared"),
  ]) {
    await assertNormalFile(path.join(releaseDir, relative), `Runtime ${relative}`, { executable: true });
  }
  await assertNormalFile(path.join(releaseDir, "server.js"), "Equinox Local server");
  return Object.freeze({ version, releaseDir, metadata: Object.freeze({ ...metadata }),
    ...(nativeInstallation?{nativeInstallation}:{}),
  });
}

export async function readSupervisorTransport(paths: SupervisorPaths, {
  platform = process.platform,
  verifyWindowsAcl = verifyWindowsPrivateStateAcl,
}: ReadTransportOptions = {}): Promise<Transport | null> {
  let text;
  try {
    ({ data: text } = await readBoundedNormalFile(paths.transportConfigPath, {
      minBytes: 1,
      maxBytes: MAX_TRANSPORT_CONFIG_BYTES,
      encoding: "utf8",
      label: "Transport configuration",
    }));
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw new Error("Transport configuration must be a bounded normal file.");
  }
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("Transport configuration is not valid JSON.");
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Transport configuration must be an object.");
  const keys = Object.keys(raw).sort();
  const expectedKeys = ["mode", "tunnelId", "version"];
  if (keys.length !== expectedKeys.length || keys.some((value, index) => value !== expectedKeys[index])) {
    throw new Error("Transport configuration contains missing or unsupported fields.");
  }
  if (raw.version !== TRANSPORT_CONFIG_VERSION || raw.mode !== TRANSPORT_MODE || !TUNNEL_ID_PATTERN.test(raw.tunnelId as string)) {
    throw new Error("Transport configuration is invalid.");
  }
  const keyStat = await assertNormalFile(paths.runtimeKeyPath, "OpenAI runtime key", { maxBytes: MAX_RUNTIME_KEY_BYTES });
  if (platform === "win32") {
    const verified = await verifyWindowsAcl({ target: paths.runtimeKeyPath, type: "file" });
    if (!verified?.safe) throw new Error("OpenAI runtime key ACL must be current-user protected.");
  } else if ((keyStat.mode & 0o077) !== 0) {
    throw new Error("OpenAI runtime key permissions must not allow group or other access.");
  }
  return Object.freeze({ version: raw.version, mode: raw.mode, tunnelId: raw.tunnelId as string });
}

export function shellQuote(value: unknown): string {
  const text = String(value);
  return `'${text.replaceAll("'", `'\"'\"'`)}'`;
}

export function supervisorChildEnvironment({ paths, releaseDir, sourceEnv = process.env }: EnvironmentOptions): Readonly<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = {
    HOME: paths.homeDir,
    PATH: "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin",
    EQUINOX_LOCAL_INSTALL_ROOT: paths.installRoot,
    EQUINOX_LOCAL_RELEASE_DIR: releaseDir,
    EQUINOX_PEEKABOO_PATH: path.join(releaseDir, "runtime", "peekaboo", "peekaboo"),
  };
  for (const key of ["USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL", "SSH_AUTH_SOCK", "EQUINOX_LOCAL_BROWSER_SOCKET_NAMESPACE", "EQUINOX_LOCAL_NATIVE_PROCESS_HELPER"]) {
    if (typeof sourceEnv[key] === "string" && sourceEnv[key]) env[key] = sourceEnv[key];
  }
  if (sourceEnv.EQUINOX_LOCAL_DESKTOP_OWNER === "1") env.EQUINOX_LOCAL_DESKTOP_OWNER = "1";
  return Object.freeze(env);
}


async function runChild(command:string,args:string[],options:ManagedChildOptions):Promise<ManagedChildResult>{
  return new Promise((resolve,reject)=>{
    const {reconnect,...spawnOptions}=options;
    const child=spawnChild(command,args,spawnOptions as SpawnOptions);
    child.stdin?.on("error", () => { /* Child close is handled by the owned exit receipt. */ });
    let terminatingSignal:NodeJS.Signals|null=null;
    let closed=false,retryRequested=false,failedProbes=0;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const schedule=()=>{
      if(!reconnect||closed||terminatingSignal)return;
      timer=setTimeout(async()=>{
        timer=undefined;
        try{
          await reconnect.preflight();
          if(closed||terminatingSignal)return;
          retryRequested=true;
          child.stdin?.end();
        }catch{failedProbes++;schedule();}
      },Math.min(600_000,reconnect.delayMs*2**Math.min(failedProbes,8)));
    };
    const forward=(signal:NodeJS.Signals)=>{
      terminatingSignal=signal;
      clearTimeout(timer);
      if(!child.killed)child.kill(signal);
    };
    const cleanup=()=>{
      closed=true;clearTimeout(timer);
      process.off("SIGTERM",forward);process.off("SIGINT",forward);
    };
    process.once("SIGTERM",forward);process.once("SIGINT",forward);
    child.once("spawn",schedule);
    child.once("error",error=>{cleanup();reject(error);});
    child.once("close",(code,signal)=>{cleanup();resolve(Object.freeze({code,signal,terminatingSignal,retryRequested}));});
  });
}

export async function runManagedSupervisor({
  platform = process.platform,
  arch = process.arch,
  homeDir = os.homedir(),
  sourceEnv = process.env,
  execFileImpl = execFile,
  runChildImpl = runChild,
  resolveManagedSourceImpl = resolveEquinoxLocalManagedSourceInstallation,
}: ManagedSupervisorOptions = {}) {
  const lifecycle = equinoxLocalManagedLifecycle({ platform, arch });
  if (!lifecycle.implemented || lifecycle.kind !== "launch-agent") {
    throw new Error(`Managed Equinox Local supervisor lifecycle is not implemented for ${lifecycle.host.target}.`);
  }
  const paths = managedSupervisorPaths(homeDir);
  const configuredRoot = sourceEnv.EQUINOX_LOCAL_INSTALL_ROOT;
  if (configuredRoot && path.resolve(configuredRoot) !== paths.installRoot) {
    throw new Error("Managed supervisor install root does not match the per-user Equinox Local location.");
  }
  const release = await resolveSupervisorRelease(paths,{
    platform,arch,sourceEnv,resolveManagedSourceImpl,
  });
  const logicalReleaseDir = release.nativeInstallation
    ? release.releaseDir
    : path.join(paths.releasesRoot, release.version);
  const baseInstallation = Object.freeze({
    kind: "managed", managed: true, selfUpdateSupported: true,
    platform, arch, target: lifecycle.host.target, lifecycleKind: lifecycle.kind,
    installRoot: paths.installRoot, releasesRoot: paths.releasesRoot, releaseDir: logicalReleaseDir,
  });
  const installation = release.nativeInstallation ?? await resolveManagedSourceImpl({
    baseInstallation, platform, arch, homeDir, env: sourceEnv,
  });
  const managedSource = installation?.kind === "managed-source";
  const managedMain = installation?.kind === "managed-main";
  if (managedMain && (!release.nativeInstallation || installation.releaseDir!==release.releaseDir)) {
    throw new Error("Supervisor rejected native Main without matching signed release admission.");
  }
  const sourceRoot = managedSource ? path.resolve(installation.sourceRoot as string) : release.releaseDir;
  const serverPath = managedSource ? path.join(sourceRoot, "src", "server.js") : path.join(release.releaseDir, "server.js");
  if (managedSource) {
    const [sourceStat, serverStat] = await Promise.all([fs.lstat(sourceRoot), fs.lstat(serverPath)]);
    if (!sourceStat.isDirectory() || sourceStat.isSymbolicLink()) throw new Error("Managed source runtime root is unsafe.");
    if (!serverStat.isFile() || serverStat.isSymbolicLink()) throw new Error("Managed source runtime server is unsafe.");
  }
  const env = supervisorChildEnvironment({ paths, releaseDir: logicalReleaseDir, sourceEnv });
  const tunnelEnv = Object.freeze({ ...env, EQUINOX_LOCAL_SUPERVISOR_MODE: "tunnel" });
  const localOnlyEnv = Object.freeze({ ...env, EQUINOX_LOCAL_SUPERVISOR_MODE: "local-only" });
  const nodeBinary = path.join(release.releaseDir, "runtime", "node", "bin", "node");
  const tunnelBinary = path.join(release.releaseDir, "runtime", "tunnel", "tunnel-client");

  let transport: Transport | null = null;
  try {
    transport = await readSupervisorTransport(paths);
  } catch (error) {
    log(`Tunnel configuration needs attention; starting local-only Control Center: ${error instanceof Error ? error.message : error}`);
  }

  const localOnly=(reconnect?:ManagedChildOptions["reconnect"])=>runChildImpl(nodeBinary,[serverPath],{
    cwd:sourceRoot,env:localOnlyEnv,stdio:["pipe","inherit","inherit"],...(reconnect?{reconnect}:{}),
  });
  if(!transport){
    log("No valid tunnel transport is configured; starting local-only Control Center.");
    return Object.freeze({mode:"local-only",...await localOnly()});
  }
  const initializeTunnel=async()=>{
    await fs.mkdir(paths.profileDir,{recursive:true,mode:0o700});
    await fs.chmod(paths.profileDir,0o700);
    await execFileImpl(tunnelBinary,["--version"],{cwd:sourceRoot,env:tunnelEnv,timeout:15000,maxBuffer:2*1024*1024});
  };
  let failures=0;
  while(true){
    try{
      await initializeTunnel();
      const started=Date.now();
      const result=await runMcpHttpTunnel({nodePath:nodeBinary,serverPath,tunnelPath:tunnelBinary,
        profile:PROFILE_NAME,profileDir:paths.profileDir,tunnelId:transport.tunnelId,keyPath:paths.runtimeKeyPath,cwd:sourceRoot,env:tunnelEnv});
      if(result.terminatingSignal)return Object.freeze({mode:"tunnel",...result});
      if(Date.now()-started>=5*60_000)failures=0;
    }catch{/* Keep local Control Center available between retry attempts. */}
    failures++;
    log("Tunnel unavailable; temporarily starting local-only Control Center.");
    const retry=await localOnly({delayMs:Math.min(600_000,30_000*2**Math.min(failures-1,8)),preflight:async()=>{
      await initializeTunnel();
      await probeMcpTunnelControlPlane({tunnelPath:tunnelBinary,tunnelId:transport!.tunnelId,keyPath:paths.runtimeKeyPath,cwd:sourceRoot,env:tunnelEnv});
    }});
    if(retry.terminatingSignal||!retry.retryRequested)return Object.freeze({mode:"local-only",...retry});
    log("Tunnel retry preflight passed; reconnecting.");
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : null;
if (invokedPath && path.basename(invokedPath) === path.basename(fileURLToPath(import.meta.url))) {
  runManagedSupervisor().catch((error) => {
    log(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
