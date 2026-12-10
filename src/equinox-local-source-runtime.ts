type SourceRuntimeConfig = Readonly<{
  launchAgentLabel: string;
  tunnelRuntime: string;
  tunnelClient: string;
  peekabooPath: string;
  sourceLauncher: string;
  sourceLauncherOwnsLifecycle: boolean;
  privateCompositionModule: string;
  privateCompositionRoot: string;
}>;
type SourceRuntimeConfigState =
  | Readonly<{configured: true; configPath: string; config: SourceRuntimeConfig}>
  | Readonly<{configured: false; configPath: string; config: null}>;
type SourceFilesystem = typeof fs;
type RuntimeFileOptions = {
  fsImpl?: SourceFilesystem;
  uid?: number | null;
};
type ReadConfigOptions = RuntimeFileOptions & {configPath?: string | undefined};
type SourceCheckoutOptions = {sourceRoot?: string; fsImpl?: SourceFilesystem};
type RuntimeInspectionOptions = ReadConfigOptions & {
  execFileImpl?: typeof execFile;
  expectedVersion?: string;
};
type RuntimeInspection = Readonly<{
  configured: boolean;
  expectedVersion: string;
  actualVersion: string | null | undefined;
  synchronized: boolean | null;
  needsAttention: boolean;
}>;

import { execFile as execFileCallback } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
import {
  EQUINOX_LOCAL_NODE_VERSION,
  EQUINOX_LOCAL_PEEKABOO_VERSION,
  EQUINOX_LOCAL_TUNNEL_CLIENT_VERSION,
} from "./equinox-local-runtime-versions.js";

const execFile = promisify(execFileCallback);
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_ROOT = path.basename(MODULE_DIR) === "src" ? path.dirname(MODULE_DIR) : MODULE_DIR;
const DEFAULT_CONFIG = path.join(SOURCE_ROOT, ".equinox-local-dev-runtime.conf");
const MAX_CONFIG_BYTES = 16 * 1024;

export function parseSourceRuntimeConfig(text: unknown): SourceRuntimeConfig {
  const values = new Map<string, string>();
  for (const rawLine of String(text).split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index <= 0) throw new Error("Developer runtime config is malformed.");
    const key = line.slice(0, index);
    const value = line.slice(index + 1);
    if (!new Set(["launchAgentLabel", "tunnelRuntime", "tunnelClient", "peekabooPath", "sourceLauncher", "sourceLauncherOwnsLifecycle", "privateCompositionModule", "privateCompositionRoot"]).has(key)) {
      throw new Error("Developer runtime config contains an unsupported field.");
    }
    if (values.has(key)) throw new Error("Developer runtime config contains a duplicate field.");
    values.set(key, value);
  }
  const tunnelClient = values.get("tunnelClient") || "";
  const peekabooPath = values.get("peekabooPath") || "";
  const sourceLauncher = values.get("sourceLauncher") || "";
  const sourceLauncherOwnsLifecycleRaw = values.get("sourceLauncherOwnsLifecycle") || "";
  if (sourceLauncherOwnsLifecycleRaw && sourceLauncherOwnsLifecycleRaw !== "1") throw new Error("Developer source launcher lifecycle flag is invalid.");
  const sourceLauncherOwnsLifecycle = sourceLauncherOwnsLifecycleRaw === "1";
  const privateCompositionModule = values.get("privateCompositionModule") || "";
  const privateCompositionRoot = values.get("privateCompositionRoot") || "";
  if (!path.isAbsolute(tunnelClient)) throw new Error("Developer tunnel-client path is invalid.");
  if (peekabooPath && !path.isAbsolute(peekabooPath)) throw new Error("Developer Peekaboo path is invalid.");
  if (!path.isAbsolute(sourceLauncher)) throw new Error("Developer source launcher path is invalid.");
  if (Boolean(privateCompositionModule) !== Boolean(privateCompositionRoot)) {
    throw new Error("Developer private composition module/root must be configured together.");
  }
  if (privateCompositionModule && !path.isAbsolute(privateCompositionModule)) throw new Error("Developer private composition module path is invalid.");
  if (privateCompositionRoot && !path.isAbsolute(privateCompositionRoot)) throw new Error("Developer private composition root path is invalid.");
  return Object.freeze({
    launchAgentLabel: values.get("launchAgentLabel") || "",
    tunnelRuntime: values.get("tunnelRuntime") || "",
    tunnelClient,
    peekabooPath,
    sourceLauncher,
    sourceLauncherOwnsLifecycle,
    privateCompositionModule,
    privateCompositionRoot,
  });
}

export async function readSourceRuntimeConfig({
  configPath = process.env.EQUINOX_LOCAL_DEV_RUNTIME_CONFIG || DEFAULT_CONFIG,
  fsImpl = fs,
  uid = typeof process.getuid === "function" ? process.getuid() : null,
}: ReadConfigOptions = {}): Promise<SourceRuntimeConfigState> {
  const resolvedConfigPath = path.resolve(configPath);
  try {
    const { data, stat } = await readBoundedNormalFile(resolvedConfigPath, {
      fsImpl,
      maxBytes: MAX_CONFIG_BYTES,
      encoding: "utf8",
      label: "Developer runtime config",
    });
    const mode = stat.mode & 0o777;
    if (Number.isInteger(uid) && stat.uid !== uid) throw new Error("Developer runtime config ownership is invalid.");
    if (mode !== 0o600 && mode !== 0o400) throw new Error("Developer runtime config permissions are invalid.");
    return Object.freeze({ configured: true, configPath: resolvedConfigPath, config: parseSourceRuntimeConfig(data) });
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return Object.freeze({ configured: false, configPath: resolvedConfigPath, config: null });
    throw error;
  }
}

export async function updateSourceRuntimeTunnelClient(configPath: string, tunnelClient: string, {
  fsImpl = fs,
  uid = typeof process.getuid === "function" ? process.getuid() : null,
}: RuntimeFileOptions = {}) {
  if (typeof configPath !== "string" || !path.isAbsolute(configPath)) throw new Error("Developer runtime config path is invalid.");
  if (typeof tunnelClient !== "string" || !path.isAbsolute(tunnelClient)) throw new Error("Developer tunnel-client path is invalid.");
  const { data, stat } = await readBoundedNormalFile(configPath, {
    fsImpl,
    maxBytes: MAX_CONFIG_BYTES,
    encoding: "utf8",
    label: "Developer runtime config",
  });
  const mode = stat.mode & 0o777;
  if (Number.isInteger(uid) && stat.uid !== uid) throw new Error("Developer runtime config ownership is invalid.");
  if (mode !== 0o600 && mode !== 0o400) throw new Error("Developer runtime config permissions are invalid.");

  let replacements = 0;
  const next = data.split(/\r?\n/u).map((line) => {
    if (!line.startsWith("tunnelClient=")) return line;
    replacements += 1;
    return `tunnelClient=${tunnelClient}`;
  }).join("\n");
  if (replacements !== 1) throw new Error("Developer runtime config must contain exactly one tunnelClient field.");

  const parent = path.dirname(configPath);
  const parentStat = await fsImpl.lstat(parent);
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) throw new Error("Developer runtime config parent is unsafe.");
  if (Number.isInteger(uid) && parentStat.uid !== uid) throw new Error("Developer runtime config parent ownership is invalid.");
  if ((parentStat.mode & 0o022) !== 0) throw new Error("Developer runtime config parent must not be group/world writable.");

  const temporary = path.join(parent, `.equinox-local-dev-runtime-${randomBytes(8).toString("hex")}.tmp`);
  const handle = await fsImpl.open(temporary, "wx", 0o600);
  try {
    try {
      await handle.writeFile(next, "utf8");
      await handle.sync();
      await handle.chmod(mode);
    } finally {
      await handle.close();
    }
    await fsImpl.rename(temporary, configPath);
  } catch (error) {
    await fsImpl.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

export async function updateSourceRuntimePeekabooPath(configPath: string, peekabooPath: string, {
  fsImpl = fs,
  uid = typeof process.getuid === "function" ? process.getuid() : null,
}: RuntimeFileOptions = {}) {
  if (typeof configPath !== "string" || !path.isAbsolute(configPath)) throw new Error("Developer runtime config path is invalid.");
  if (typeof peekabooPath !== "string" || !path.isAbsolute(peekabooPath)) throw new Error("Developer Peekaboo path is invalid.");
  const { data, stat } = await readBoundedNormalFile(configPath, {
    fsImpl,
    maxBytes: MAX_CONFIG_BYTES,
    encoding: "utf8",
    label: "Developer runtime config",
  });
  const mode = stat.mode & 0o777;
  if (Number.isInteger(uid) && stat.uid !== uid) throw new Error("Developer runtime config ownership is invalid.");
  if (mode !== 0o600 && mode !== 0o400) throw new Error("Developer runtime config permissions are invalid.");

  let replacements = 0;
  const lines = data.split(/\r?\n/u).map((line) => {
    if (!line.startsWith("peekabooPath=")) return line;
    replacements += 1;
    return `peekabooPath=${peekabooPath}`;
  });
  if (replacements > 1) throw new Error("Developer runtime config contains duplicate peekabooPath fields.");
  if (replacements === 0) {
    const insertion = lines.findIndex((line) => line.startsWith("sourceLauncher="));
    if (insertion < 0) throw new Error("Developer runtime config must contain sourceLauncher before adding peekabooPath.");
    lines.splice(insertion, 0, `peekabooPath=${peekabooPath}`);
  }
  const next = lines.join("\n");

  const parent = path.dirname(configPath);
  const parentStat = await fsImpl.lstat(parent);
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) throw new Error("Developer runtime config parent is unsafe.");
  if (Number.isInteger(uid) && parentStat.uid !== uid) throw new Error("Developer runtime config parent ownership is invalid.");
  if ((parentStat.mode & 0o022) !== 0) throw new Error("Developer runtime config parent must not be group/world writable.");

  const temporary = path.join(parent, `.equinox-local-dev-runtime-${randomBytes(8).toString("hex")}.tmp`);
  const handle = await fsImpl.open(temporary, "wx", 0o600);
  try {
    try {
      await handle.writeFile(next, "utf8");
      await handle.sync();
      await handle.chmod(mode);
    } finally {
      await handle.close();
    }
    await fsImpl.rename(temporary, configPath);
  } catch (error) {
    await fsImpl.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

export function parsePeekabooVersion(text: unknown) {
  const match = String(text).trim().match(/(?:Peekaboo\s+)?(\d+\.\d+\.\d+)(?:\s|$)/u);
  return match ? match[1] : null;
}

export function parseTunnelClientVersion(text: unknown) {
  const match = String(text).trim().match(/^(\d+\.\d+\.\d+)(?:\+|\s|$)/u);
  return match ? match[1] : null;
}

export function parseSourceCheckoutVersion(text: unknown) {
  const match = String(text).match(/EQUINOX_LOCAL_VERSION\s*=\s*["'](\d+\.\d+\.\d+)["']/u);
  return match ? match[1] : null;
}

export async function inspectSourceCheckoutVersion({
  sourceRoot = MODULE_DIR,
  fsImpl = fs,
}: SourceCheckoutOptions = {}) {
  try {
    const versionPath = path.join(path.resolve(sourceRoot), "equinox-local-version.js");
    const { data } = await readBoundedNormalFile(versionPath, {
      fsImpl,
      maxBytes: 4 * 1024,
      encoding: "utf8",
      label: "Equinox Local source version",
    });
    const version = parseSourceCheckoutVersion(data);
    return Object.freeze({ available: Boolean(version), version });
  } catch {
    return Object.freeze({ available: false, version: null });
  }
}

export async function inspectSourceNodeRuntime({
  homeDir = process.env.HOME,
  fsImpl = fs,
  execFileImpl = execFile,
  expectedVersion = EQUINOX_LOCAL_NODE_VERSION,
}: {
  homeDir?: string | undefined;
  fsImpl?: SourceFilesystem;
  execFileImpl?: typeof execFile;
  expectedVersion?: string;
} = {}): Promise<RuntimeInspection> {
  const configured = await readSourceRuntimeConfig({ fsImpl }).then(value => value.configured).catch(() => false);
  if (!configured) return Object.freeze({ configured: false, expectedVersion, actualVersion: null, synchronized: null, needsAttention: false });
  let actualVersion: string | null = null;
  let synchronized = false;
  try {
    if (!homeDir || !path.isAbsolute(homeDir) || process.platform !== "darwin") throw new Error("Invalid Source Node host.");
    const nodeRoot = path.join(homeDir, "Library", "Application Support", "Equinox Local Developer", "runtime", "node");
    const pointer = path.join(nodeRoot, "current");
    const stat = await fsImpl.lstat(pointer);
    if (!stat.isSymbolicLink() || stat.uid !== process.getuid!()) throw new Error("Source Node pointer is unsafe.");
    const relative = await fsImpl.readlink(pointer);
    if (!/^versions\/\d+\.\d+\.\d+-darwin-(?:arm64|x64)$/u.test(relative)) throw new Error("Source Node pointer is not admitted.");
    const binary = path.join(nodeRoot, "current", "bin", "node");
    const { stdout } = await execFileImpl(binary, ["--version"], { timeout: 5_000, maxBuffer: 1024 * 1024 });
    actualVersion = String(stdout).trim().replace(/^v/u, "");
    synchronized = relative === `versions/${expectedVersion}-darwin-${process.arch}` && actualVersion === expectedVersion;
  } catch {
    // Report drift without revealing developer runtime paths.
  }
  return Object.freeze({ configured: true, expectedVersion, actualVersion, synchronized, needsAttention: !synchronized });
}

export async function inspectSourceTunnelRuntime({
  configPath,
  fsImpl = fs,
  execFileImpl = execFile,
  expectedVersion = EQUINOX_LOCAL_TUNNEL_CLIENT_VERSION,
  uid = typeof process.getuid === "function" ? process.getuid() : null,
}: RuntimeInspectionOptions = {}): Promise<RuntimeInspection> {
  try {
    const loaded = await readSourceRuntimeConfig({ configPath, fsImpl, uid });
    if (!loaded.configured) {
      return Object.freeze({
        configured: false,
        expectedVersion,
        actualVersion: null,
        synchronized: null,
        needsAttention: false,
      });
    }
    let actualVersion = null;
    try {
      const binaryStat = await fsImpl.lstat(loaded.config.tunnelClient);
      if (!binaryStat.isFile() || binaryStat.isSymbolicLink()) throw new Error("Developer tunnel-client is unsafe.");
      if (Number.isInteger(uid) && binaryStat.uid !== uid) throw new Error("Developer tunnel-client ownership is invalid.");
      if ((binaryStat.mode & 0o022) !== 0) throw new Error("Developer tunnel-client must not be group/world writable.");
      const { stdout = "" } = await execFileImpl(loaded.config.tunnelClient, ["--version"], {
        timeout: 5_000,
        maxBuffer: 1024 * 1024,
      });
      actualVersion = parseTunnelClientVersion(stdout);
    } catch {
      // Keep diagnostics bounded and do not expose the configured executable path.
    }
    return Object.freeze({
      configured: true,
      expectedVersion,
      actualVersion,
      synchronized: actualVersion === expectedVersion,
      needsAttention: actualVersion !== expectedVersion,
    });
  } catch {
    return Object.freeze({
      configured: true,
      expectedVersion,
      actualVersion: null,
      synchronized: false,
      needsAttention: true,
    });
  }
}

export async function inspectSourcePeekabooRuntime({
  configPath,
  fsImpl = fs,
  execFileImpl = execFile,
  expectedVersion = EQUINOX_LOCAL_PEEKABOO_VERSION,
  uid = typeof process.getuid === "function" ? process.getuid() : null,
}: RuntimeInspectionOptions = {}): Promise<RuntimeInspection> {
  try {
    const loaded = await readSourceRuntimeConfig({ configPath, fsImpl, uid });
    if (!loaded.configured) {
      return Object.freeze({ configured: false, expectedVersion, actualVersion: null, synchronized: null, needsAttention: false });
    }
    if (!loaded.config.peekabooPath) {
      return Object.freeze({ configured: true, expectedVersion, actualVersion: null, synchronized: false, needsAttention: true });
    }
    let actualVersion = null;
    try {
      const binaryStat = await fsImpl.lstat(loaded.config.peekabooPath);
      if (!binaryStat.isFile() || binaryStat.isSymbolicLink()) throw new Error("Developer Peekaboo binary is unsafe.");
      if (Number.isInteger(uid) && binaryStat.uid !== uid) throw new Error("Developer Peekaboo binary ownership is invalid.");
      if ((binaryStat.mode & 0o022) !== 0 || (binaryStat.mode & 0o111) === 0) throw new Error("Developer Peekaboo binary permissions are invalid.");
      const { stdout = "" } = await execFileImpl(loaded.config.peekabooPath, ["--version"], {
        timeout: 10_000,
        maxBuffer: 1024 * 1024,
      });
      actualVersion = parsePeekabooVersion(stdout);
    } catch {
      // Keep diagnostics bounded and never expose the configured executable path.
    }
    return Object.freeze({
      configured: true,
      expectedVersion,
      actualVersion,
      synchronized: actualVersion === expectedVersion,
      needsAttention: actualVersion !== expectedVersion,
    });
  } catch {
    return Object.freeze({ configured: true, expectedVersion, actualVersion: null, synchronized: false, needsAttention: true });
  }
}
