import { createHash } from "node:crypto";
import { execFile as execFileCallback } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);
type NativeTarget = "darwin-arm64" | "darwin-x64";
type NativeExec = typeof execFile;
type NativeBuildOptions = {
  rootDir?: string;
  releaseDir?: string;
  target?: NativeTarget;
  execFileImpl?: NativeExec;
};
export type NativeAppMetadata = Readonly<{
  schemaVersion: 1;
  shellVersion: number;
  target: NativeTarget;
  executable: string;
  executableSha256: string;
  icon: string;
  iconSha256: string;
  menuIcon: string;
  menuIconSha256: string;
  companionAsset: string;
  companionAssetSha256: string;
}>;

const FILE_PATH = "/usr/bin/file";
const NATIVE_SOURCE_DIR = "app";
const NATIVE_OUTPUT_DIR = path.join("runtime", "app");

// Factory/source preparation deliberately retains the schema-1 Swift shell.
export const EQUINOX_LOCAL_NATIVE_APP_SHELL_VERSION = 24;
export const EQUINOX_LOCAL_DESKTOP_SHELL_VERSION = 25;
export const EQUINOX_LOCAL_DESKTOP_APP_ARCHIVE = "desktop-app.tar.gz";
export type DesktopAppMetadata = Readonly<{
  schemaVersion: 2; kind: "electron"; shellVersion: number;
  sourceSha: string; target: NativeTarget;
  archive: "desktop-app.tar.gz"; sha256: string; bytes: number;
}>;

/** Strict wire validator; archive authentication is performed by extractDesktopBundle. */
export function validateEquinoxLocalDesktopAppMetadata(value: unknown): DesktopAppMetadata {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Electron desktop metadata.");
  const raw = value as Record<string, unknown>;
  const keys = ["schemaVersion", "kind", "shellVersion", "sourceSha", "target", "archive", "sha256", "bytes"];
  if (Object.keys(raw).length !== keys.length || keys.some(key => !Object.hasOwn(raw, key)) ||
      raw.schemaVersion !== 2 || raw.kind !== "electron" ||
      !Number.isSafeInteger(raw.shellVersion) || (raw.shellVersion as number) < EQUINOX_LOCAL_DESKTOP_SHELL_VERSION ||
      typeof raw.sourceSha !== "string" || !/^[a-f0-9]{40}$/u.test(raw.sourceSha) ||
      !["darwin-arm64", "darwin-x64"].includes(raw.target as string) ||
      raw.archive !== EQUINOX_LOCAL_DESKTOP_APP_ARCHIVE ||
      typeof raw.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(raw.sha256) ||
      !Number.isSafeInteger(raw.bytes) || (raw.bytes as number) <= 0 || (raw.bytes as number) > 256 * 1024 * 1024) {
    throw new Error("Invalid Electron desktop metadata.");
  }
  return Object.freeze({ ...raw }) as DesktopAppMetadata;
}
export const EQUINOX_LOCAL_NATIVE_APP_EXECUTABLE = "applet";
export const EQUINOX_LOCAL_NATIVE_APP_ICON = "EquinoxLocal.png";
export const EQUINOX_LOCAL_NATIVE_APP_MENU_ICON = "EquinoxLocalMenuBar.png";
export const EQUINOX_LOCAL_NATIVE_APP_COMPANION_ASSET = "EquinoxCompanionNyx.webp";
export const EQUINOX_LOCAL_NATIVE_APP_METADATA = "native-app.json";

/** Small non-UI helper retained when Electron replaces the AppKit executable. */
export async function buildEquinoxLocalProcessSessionHelper({
  rootDir, outputDir, target,
}: { rootDir: string; outputDir: string; target: NativeTarget }): Promise<string> {
  if (process.platform !== "darwin") throw new Error("The macOS process-session helper requires the native macOS SDK.");
  const source = path.join(path.resolve(rootDir), "native", "macos", "equinox-local-process-session.c");
  await assertNormalFile(source, "Equinox Local process-session helper source");
  const nativeRoot = path.join(path.resolve(outputDir), "native");
  await fs.mkdir(nativeRoot, { recursive: true, mode: 0o700 });
  const executable = path.join(nativeRoot, "equinox-local-process-session");
  await execFile("/usr/bin/xcrun", [
    "clang", "-std=c11", "-O2", "-Wall", "-Wextra", "-Werror",
    "-target", targetTriple(target), source, "-o", executable,
  ], { timeout: 120_000, maxBuffer: 1024 * 1024 });
  await fs.chmod(executable, 0o755);
  const { stdout } = await execFile(FILE_PATH, [executable], { timeout: 5_000, maxBuffer: 16 * 1024 });
  if (!stdout.includes(fileArchitecture(target))) throw new Error("Process-session helper architecture does not match its target.");
  return executable;
}

export async function buildEquinoxLocalWindowCaptureHelper({
  rootDir,outputDir,target,
}:{rootDir:string;outputDir:string;target:NativeTarget}):Promise<string>{
  if(process.platform!=="darwin")throw new Error("The window capture helper requires the native macOS SDK.");
  const source=path.join(path.resolve(rootDir),"native","macos","equinox-local-window-capture.swift");
  await assertNormalFile(source,"Equinox Local exact-window capture helper source");
  const nativeRoot=path.join(path.resolve(outputDir),"native");
  await fs.mkdir(nativeRoot,{recursive:true,mode:0o700});
  const executable=path.join(nativeRoot,"equinox-local-window-capture");
  await execFile("/usr/bin/xcrun",["swiftc","-swift-version","5","-parse-as-library","-O",
    "-target",targetTriple(target),source,"-o",executable],{timeout:120_000,maxBuffer:1024*1024});
  await normalizeMachOUuid(executable);
  await fs.chmod(executable,0o755);
  // UUID normalization changes the Mach-O bytes; sign the helper before
  // packaging it as a resource, then the outer stable app signs normally.
  await execFile("/usr/bin/codesign",["--force","--sign","-",executable],{timeout:10000,maxBuffer:64*1024});
  await execFile("/usr/bin/codesign",["--verify","--strict",executable],{timeout:5000,maxBuffer:64*1024});
  const {stdout}=await execFile(FILE_PATH,[executable],{timeout:5000,maxBuffer:16*1024});
  if(!stdout.includes(fileArchitecture(target)))throw new Error("Window capture helper architecture does not match its target.");
  return executable;
}

function targetTriple(target: unknown): string {
  if (target === "darwin-arm64") return "arm64-apple-macos13.0";
  if (target === "darwin-x64") return "x86_64-apple-macos13.0";
  throw new Error(`Unsupported Equinox Local native app target: ${target}.`);
}

function fileArchitecture(target: unknown): string {
  if (target === "darwin-arm64") return "arm64";
  if (target === "darwin-x64") return "x86_64";
  throw new Error(`Unsupported Equinox Local native app target: ${target}.`);
}

async function sha256File(filePath: string): Promise<string> {
  const data = await fs.readFile(filePath);
  return createHash("sha256").update(data).digest("hex");
}

async function assertNormalFile(filePath: string, label: string) {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} is not a safe normal file.`);
  return stat;
}

const MACHO_64_MAGIC = 0xfeedfacf;
const LC_UUID = 0x1b;
const MACHO_64_HEADER_BYTES = 32;

export function normalizeMachOUuidBytes(input: Uint8Array): Buffer {
  const data = Buffer.from(input);
  if (data.length < MACHO_64_HEADER_BYTES || data.readUInt32LE(0) !== MACHO_64_MAGIC) {
    throw new Error("Equinox Local native app executable is not a supported 64-bit Mach-O binary.");
  }
  const commandCount = data.readUInt32LE(16);
  const commandBytes = data.readUInt32LE(20);
  const commandLimit = MACHO_64_HEADER_BYTES + commandBytes;
  if (commandCount > 4096 || commandLimit > data.length) throw new Error("Equinox Local native app Mach-O load commands are invalid.");

  let offset = MACHO_64_HEADER_BYTES;
  for (let index = 0; index < commandCount; index += 1) {
    if (offset + 8 > commandLimit) throw new Error("Equinox Local native app Mach-O load command is truncated.");
    const command = data.readUInt32LE(offset);
    const commandSize = data.readUInt32LE(offset + 4);
    if (commandSize < 8 || offset + commandSize > commandLimit) throw new Error("Equinox Local native app Mach-O load command size is invalid.");
    if (command === LC_UUID) {
      if (commandSize < 24) throw new Error("Equinox Local native app LC_UUID command is invalid.");
      const uuidOffset = offset + 8;
      data.fill(0, uuidOffset, uuidOffset + 16);
      const uuid = Buffer.from(createHash("sha256").update(data).digest().subarray(0, 16));
      uuid[6] = (uuid[6]! & 0x0f) | 0x50;
      uuid[8] = (uuid[8]! & 0x3f) | 0x80;
      uuid.copy(data, uuidOffset);
      return data;
    }
    offset += commandSize;
  }
  throw new Error("Equinox Local native app executable has no LC_UUID command.");
}

async function normalizeMachOUuid(filePath: string): Promise<void> {
  const data = normalizeMachOUuidBytes(await fs.readFile(filePath));
  await fs.writeFile(filePath, data);
}

export async function buildEquinoxLocalNativeAppArtifacts({
  rootDir,
  releaseDir,
  target,
  execFileImpl = execFile,
}: NativeBuildOptions = {}): Promise<NativeAppMetadata> {
  const root = path.resolve(rootDir!);
  const releaseRoot = path.resolve(releaseDir!);
  const source = path.join(root, NATIVE_SOURCE_DIR, "EquinoxLocalApp.swift");
  const icon = path.join(root, NATIVE_SOURCE_DIR, EQUINOX_LOCAL_NATIVE_APP_ICON);
  const menuIcon = path.join(root, NATIVE_SOURCE_DIR, EQUINOX_LOCAL_NATIVE_APP_MENU_ICON);
  const companionAsset = path.join(root, NATIVE_SOURCE_DIR, EQUINOX_LOCAL_NATIVE_APP_COMPANION_ASSET);
  await assertNormalFile(source, "Equinox Local native app source");
  await assertNormalFile(icon, "Equinox Local native app icon");
  await assertNormalFile(menuIcon, "Equinox Local native menu-bar icon");
  await assertNormalFile(companionAsset, "Equinox Local companion asset");

  const outputRoot = path.join(releaseRoot, NATIVE_OUTPUT_DIR);
  await fs.mkdir(outputRoot, { recursive: true, mode: 0o700 });
  const executable = path.join(outputRoot, EQUINOX_LOCAL_NATIVE_APP_EXECUTABLE);
  const outputIcon = path.join(outputRoot, EQUINOX_LOCAL_NATIVE_APP_ICON);
  const outputMenuIcon = path.join(outputRoot, EQUINOX_LOCAL_NATIVE_APP_MENU_ICON);
  const outputCompanionAsset = path.join(outputRoot, EQUINOX_LOCAL_NATIVE_APP_COMPANION_ASSET);

  await execFileImpl("/usr/bin/xcrun", [
    "swiftc",
    "-O",
    "-whole-module-optimization",
    "-target", targetTriple(target),
    "-module-name", "EquinoxLocalApp",
    source,
    "-o", executable,
    "-framework", "AppKit",
    "-framework", "WebKit",
    "-framework", "UserNotifications",
  ], { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });
  await normalizeMachOUuid(executable);
  await fs.chmod(executable, 0o755);

  const { stdout: fileOutput } = await execFileImpl(FILE_PATH, [executable], { timeout: 5_000, maxBuffer: 1024 * 1024 });
  if (!String(fileOutput).includes(fileArchitecture(target))) {
    throw new Error(`Equinox Local native app architecture does not match ${target}.`);
  }

  await fs.copyFile(icon, outputIcon);
  await fs.copyFile(menuIcon, outputMenuIcon);
  await fs.copyFile(companionAsset, outputCompanionAsset);
  const metadata = Object.freeze({
    schemaVersion: 1,
    shellVersion: EQUINOX_LOCAL_NATIVE_APP_SHELL_VERSION,
    target: target!,
    executable: EQUINOX_LOCAL_NATIVE_APP_EXECUTABLE,
    executableSha256: await sha256File(executable),
    icon: EQUINOX_LOCAL_NATIVE_APP_ICON,
    iconSha256: await sha256File(outputIcon),
    menuIcon: EQUINOX_LOCAL_NATIVE_APP_MENU_ICON,
    menuIconSha256: await sha256File(outputMenuIcon),
    companionAsset: EQUINOX_LOCAL_NATIVE_APP_COMPANION_ASSET,
    companionAssetSha256: await sha256File(outputCompanionAsset),
  });
  await fs.writeFile(path.join(outputRoot, EQUINOX_LOCAL_NATIVE_APP_METADATA), `${JSON.stringify(metadata, null, 2)}\n`, { mode: 0o644 });
  return metadata;
}

export function equinoxLocalNativeAppArtifactPaths(releaseDir: string) {
  const root = path.join(path.resolve(releaseDir), NATIVE_OUTPUT_DIR);
  return Object.freeze({
    root,
    executable: path.join(root, EQUINOX_LOCAL_NATIVE_APP_EXECUTABLE),
    icon: path.join(root, EQUINOX_LOCAL_NATIVE_APP_ICON),
    menuIcon: path.join(root, EQUINOX_LOCAL_NATIVE_APP_MENU_ICON),
    companionAsset: path.join(root, EQUINOX_LOCAL_NATIVE_APP_COMPANION_ASSET),
    metadata: path.join(root, EQUINOX_LOCAL_NATIVE_APP_METADATA),
  });
}
