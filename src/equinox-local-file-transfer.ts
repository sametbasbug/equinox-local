import { createHash, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { Readable } from "node:stream";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { TextDecoder } from "node:util";

import { createProtectedAgentPathChecker, hasUnsafeWindowsPathSegment, isSensitiveAgentName } from "./equinox-local-agent-path-policy.js";
import { equinoxLocalPlatformPaths } from "./equinox-local-platform.js";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
import { inspectPrivateStatePath,verifyWindowsPrivateStateAcl,protectWindowsPrivateStatePath } from "./equinox-local-private-state.js";
import { isPathInside } from "./worktree-utils.js";

type TransferFs = typeof fs;
type RootContext = Readonly<{rootRealPath:string}>;
type ResolveRoot = (id:string)=>Promise<RootContext>;
type Attachment = Readonly<{file_id:string;download_url:string;file_name?:string;mime_type?:string}>;
type Collision = "rename" | "replace" | "error";
type PlatformOptions = Readonly<{platform?:string;arch?:string;env?:Readonly<Record<string,unknown>>}>;
type TransferRoots = {
  fullFileAccess?:boolean|undefined;homeDir?:string|undefined;fsImpl?:TransferFs|undefined;
};
type ExportOptions = TransferRoots & {
  filePath?:unknown;fileRootIds?:readonly string[]|undefined;resolveFileRootContext?:ResolveRoot|undefined;
};
type ImportOptions = TransferRoots & {
  file?:unknown;destination?:unknown;collision?:Collision|undefined;
  projectIds?:readonly string[]|undefined;resolveProjectContext?:ResolveRoot|undefined;
  settingsPath?:string|undefined;fetchImpl?:typeof fetch|undefined;
};
type ImportLocationOptions = {
  settingsPath?:string;homeDir?:string;fsImpl?:TransferFs;
};
type DestinationOptions = TransferRoots & {
  destination?:unknown;sourceFileName?:string|undefined;
  projectIds?:readonly string[]|undefined;resolveProjectContext?:ResolveRoot|undefined;
};
type ImportFile = Readonly<{temporaryPath:string;bytes:number;sha256:string}>;
type FileExportToolResult = {content:({type:"text";text:string}|{
  type:"resource";resource:{uri:string;mimeType:string;blob:string};
  annotations:{audience:string[];priority:number};
})[]};
type ImportToolResult = {content:{type:"text";text:string}[]};
type ToolDefinition = {description:string;inputSchema:unknown;annotations:{
  title:string;readOnlyHint:boolean;destructiveHint:boolean;idempotentHint:boolean;openWorldHint:boolean;
}};
type ToolPublication = {capabilityDomain:"files";mcpExposed:false};
type RegisterRawTool = {
  (name:"file_export",definition:ToolDefinition,handler:(input:{path:string})=>Promise<FileExportToolResult>,opts:ToolPublication):unknown;
  (name:"file_import",definition:ToolDefinition,handler:(input:{file:Attachment;destination?:string;collision?:Collision})=>Promise<ImportToolResult>,opts:ToolPublication):unknown;
};
type RegistrationOptions = TransferRoots & {
  registerRawTool:RegisterRawTool;z:typeof import("zod/v4");
  fileRootIds?:readonly string[]|undefined;projectIds?:readonly string[]|undefined;
  resolveFileRootContext?:ResolveRoot|undefined;resolveProjectContext?:ResolveRoot|undefined;
  webImportSettingsPath?:string|undefined;fetchImpl?:typeof fetch|undefined;
};
type ErrorWithCode = {code?:unknown};
function errorCode(error:unknown):unknown {
  return error !== null && (typeof error === "object" || typeof error === "function") ? (error as ErrorWithCode).code : undefined;
}

export const MAX_FILE_EXPORT_BYTES = 128 * 1024 * 1024;
export const MAX_FILE_IMPORT_BYTES = 512 * 1024 * 1024;
export const FILE_IMPORT_TIMEOUT_MS = 3 * 60 * 1000;

function platformPathApi(platform:string):typeof path.posix {
  return platform === "win32" ? path.win32 : path.posix;
}

export function defaultWebImportRoot(homeDir = os.homedir(), { platform = process.platform, arch = process.arch, env = process.env }:PlatformOptions = {}) {
  const paths = equinoxLocalPlatformPaths({ platform, arch, homeDir, env });
  return platformPathApi(platform).join(paths.downloadsRoot, "Equinox Local", "Web");
}

export function defaultWebImportSettingsPath(homeDir = os.homedir(), { platform = process.platform, arch = process.arch, env = process.env }:PlatformOptions = {}) {
  const paths = equinoxLocalPlatformPaths({ platform, arch, homeDir, env });
  return platformPathApi(platform).join(paths.stateRoot, "settings", "web-imports.json");
}

function normalizeWebImportPath(value:unknown):string {
  if (typeof value !== "string" || !path.isAbsolute(value) || value.includes("\0")) throw new Error("Web file transfer folder must be an absolute path.");
  const normalized = path.resolve(value);
  if (normalized === path.parse(normalized).root) throw new Error("Web file transfer folder cannot be the filesystem root.");
  return normalized;
}

async function ensureNormalDirectory(value:unknown, { fsImpl = fs, create = false }:{fsImpl?:TransferFs;create?:boolean} = {}):Promise<string> {
  const normalized = normalizeWebImportPath(value);
  if (create) await fsImpl.mkdir(normalized, { recursive: true, mode: 0o755 });
  const stat = await fsImpl.lstat(normalized);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Web file transfer folder must be a normal local directory.");
  return fsImpl.realpath(normalized);
}

export async function getWebImportSettings({ settingsPath = defaultWebImportSettingsPath(), homeDir = os.homedir(), fsImpl = fs }:ImportLocationOptions = {}) {
  const defaultPath = defaultWebImportRoot(homeDir);
  let parsed: {downloadPath?:unknown}|null = null;
  try { parsed = JSON.parse((await readBoundedNormalFile(settingsPath,{fsImpl,maxBytes:16*1024,encoding:"utf8",requireSingleLink:true})).data as string); }
  catch (error) { if (errorCode(error) !== "ENOENT") throw error; }
  const configuredPath = parsed?.downloadPath ? normalizeWebImportPath(parsed.downloadPath) : defaultPath;
  return Object.freeze({ path: configuredPath, isDefault: configuredPath === defaultPath, autoCleanup: false });
}

export async function setWebImportLocation({ downloadPath = null, settingsPath = defaultWebImportSettingsPath(), homeDir = os.homedir(), fsImpl = fs }:{downloadPath?:unknown}&ImportLocationOptions = {}) {
  const defaultPath = defaultWebImportRoot(homeDir);
  const resetToDefault = downloadPath == null;
  const defaultReal = await ensureNormalDirectory(defaultPath, { fsImpl, create: true });
  const selected = resetToDefault
    ? defaultReal
    : await ensureNormalDirectory(downloadPath, { fsImpl, create: false });
  const parent = path.dirname(settingsPath);
  await fsImpl.mkdir(parent, { recursive: true, mode: 0o700 });
  const parentStat=await fsImpl.lstat(parent);
  if(!parentStat.isDirectory()||parentStat.isSymbolicLink()||(process.platform!=="win32"&&(parentStat.uid!==process.getuid?.()||(parentStat.mode&0o077)!==0)))throw new Error("Web import settings directory is not private.");
  if(process.platform==="win32"){
    const security=await inspectPrivateStatePath(parent,{type:"directory",verifyWindowsAcl:verifyWindowsPrivateStateAcl,fsImpl});
    if(!security.safe){
      // The managed settings folder may be newly created with inherited
      // Windows ACLs. Secure it before publishing its first descriptor.
      await protectWindowsPrivateStatePath({target:parent,type:"directory"});
    }
  }
  const temp=path.join(parent,`.web-imports-${randomUUID()}.tmp`);
  try{
    const handle=await fsImpl.open(temp,"wx",0o600);
    try{
      if(process.platform==="win32")await protectWindowsPrivateStatePath({target:temp,type:"file"});
      await handle.writeFile(`${JSON.stringify({version:1,downloadPath:resetToDefault||selected===defaultReal?null:selected},null,2)}\n`);
      await handle.sync();
    }finally{await handle.close();}
    const previous=await fsImpl.lstat(settingsPath).catch(error=>errorCode(error)==="ENOENT"?null:Promise.reject(error));
    if(previous&&(!previous.isFile()||previous.isSymbolicLink()||previous.nlink!==1))throw new Error("Web import settings must be a normal file.");
    await fsImpl.rename(temp,settingsPath);
  }finally{await fsImpl.rm(temp,{force:true}).catch(()=>{});}
  return getWebImportSettings({ settingsPath, homeDir, fsImpl });
}

const MIME_BY_EXTENSION = new Map([
  [".txt", "text/plain"], [".md", "text/markdown"], [".csv", "text/csv"], [".json", "application/json"],
  [".pdf", "application/pdf"], [".zip", "application/zip"], [".gz", "application/gzip"], [".tar", "application/x-tar"],
  [".png", "image/png"], [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"], [".gif", "image/gif"], [".webp", "image/webp"], [".svg", "image/svg+xml"],
  [".mp4", "video/mp4"], [".mov", "video/quicktime"], [".mp3", "audio/mpeg"], [".wav", "audio/wav"],
  [".ppt", "application/vnd.ms-powerpoint"], [".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  [".doc", "application/msword"], [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  [".xls", "application/vnd.ms-excel"], [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
]);

function expandUserPath(value:unknown, homeDir:string|undefined, label:string):string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) throw new Error(`${label} must be a non-empty local path.`);
  const input = value.trim();
  if(hasUnsafeWindowsPathSegment(value))throw new Error(`${label} contains an unsafe Windows path segment.`);
  const expanded = input === "~" ? homeDir! : input.startsWith("~/") ? path.join(homeDir!, input.slice(2)) : input;
  if (!path.isAbsolute(expanded)) throw new Error(`${label} must be absolute or start with ~/.`);
  return path.normalize(expanded);
}

function assertTransferPathParts(absolutePath:string):void {
  if(hasUnsafeWindowsPathSegment(absolutePath))throw new Error("File transfer path contains an unsafe Windows path segment.");
  for (const part of absolutePath.slice(path.parse(absolutePath).root.length).split(path.sep).filter(Boolean)) {
    if (part.toLowerCase() === ".git") throw new Error("File transfer cannot traverse a .git directory.");
    if (isSensitiveAgentName(part)) throw new Error(`File transfer path contains a protected sensitive name: ${part}`);
  }
}

function inferMimeType(fileName:string):string {
  return MIME_BY_EXTENSION.get(path.extname(fileName).toLowerCase()) ?? "application/octet-stream";
}

function exportMimeType(fileName:string, data:unknown):string {
  const mimeType = inferMimeType(fileName);
  if (!mimeType.startsWith("text/") || !Buffer.isBuffer(data)) return mimeType;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(data);
    return `${mimeType}; charset=utf-8`;
  } catch {
    return mimeType;
  }
}

// A successful ordinary root admission is sufficient. Avoid resolving every
// remaining independent configured root for an already-contained transfer.
async function assertAllowedByConfiguredRoots(targetPath:string,ids:readonly string[]|undefined,resolver:ResolveRoot|undefined,label:string):Promise<void>{
  if(resolver){
    for(const id of ids??[]){
      try{
        const {rootRealPath}=await resolver(id);
        if(isPathInside(rootRealPath,targetPath))return;
      }catch{/* Unavailable configured roots do not broaden access. */}
    }
  }
  throw new Error(`${label} is outside the configured Selected Agent Access roots.`);
}

export async function resolveFileExportPath({ filePath, fullFileAccess, fileRootIds, resolveFileRootContext, homeDir = os.homedir(), fsImpl = fs }:ExportOptions = {}) {
  const candidate = expandUserPath(filePath, homeDir, "file_export path");
  assertTransferPathParts(candidate);
  const isProtectedPath = createProtectedAgentPathChecker(homeDir);
  if (isProtectedPath(candidate)) throw new Error("File export path is inside a protected credential or application-data area.");
  const stats = await fsImpl.lstat(candidate);
  if (!stats.isFile() || stats.isSymbolicLink()) throw new Error("file_export requires a normal, non-symlink file.");
  if (stats.size > MAX_FILE_EXPORT_BYTES) throw new Error(`file_export supports files up to ${MAX_FILE_EXPORT_BYTES / 1024 / 1024} MiB.`);
  const realCandidate = await fsImpl.realpath(candidate);
  assertTransferPathParts(realCandidate);
  if (isProtectedPath(realCandidate)) throw new Error("File export resolves into a protected credential or application-data area.");
  if (!fullFileAccess) await assertAllowedByConfiguredRoots(realCandidate,fileRootIds,resolveFileRootContext,"File export path");
  return Object.freeze({ absolutePath: realCandidate, bytes: stats.size, stat:stats });
}

export async function createFileExportResult(options:ExportOptions = {}):Promise<FileExportToolResult> {
  const resolved = await resolveFileExportPath(options);
  const { data, stat } = await readBoundedNormalFile(resolved.absolutePath, {
    fsImpl: options.fsImpl ?? fs, minBytes: 0, maxBytes: MAX_FILE_EXPORT_BYTES, label: "File export",
    expectedStat:resolved.stat,requireStable:true,
  });
  if (!Buffer.isBuffer(data) || data.length !== stat.size || data.length !== resolved.bytes) throw new Error("File changed while it was being exported; retry with a stable file.");
  const fileName = path.basename(resolved.absolutePath);
  const mimeType = exportMimeType(fileName, data);
  const sha256 = createHash("sha256").update(data).digest("hex");
  return { content: [
    { type: "text", text: [`Exported local file: ${fileName}`, `Size: ${data.length} bytes`, `MIME: ${mimeType}`, `SHA-256: ${sha256}`].join("\n") },
    { type: "resource", resource: { uri: `equinox-local://file-export/${sha256}/${encodeURIComponent(fileName)}`, mimeType, blob: data.toString("base64") }, annotations: { audience: ["user"], priority: 1 } },
  ] };
}

function safeAttachmentName(file:unknown):string {
  const attachment = (file && typeof file === "object") ? file as Record<string,unknown> : null;
  const raw = typeof attachment?.file_name === "string" ? attachment.file_name.trim() : "";
  const baseName = path.posix.basename(raw.replaceAll("\\", "/"));
  if (baseName && baseName !== "." && baseName !== ".." && !baseName.includes("\0")) {
    if (isSensitiveAgentName(baseName)) throw new Error(`Attachment filename is protected by the credential policy: ${baseName}`);
    return baseName;
  }
  const safeId = String(attachment?.file_id ?? "file").replace(/[^a-zA-Z0-9._-]/gu, "-").slice(0, 80) || "file";
  return `chatgpt-${safeId}.bin`;
}

async function inspectDestination({ destination, sourceFileName, fullFileAccess, projectIds, resolveProjectContext, homeDir, fsImpl = fs }:DestinationOptions = {}) {
  let candidate = destination === undefined
    ? path.join(homeDir!, "Downloads", sourceFileName!)
    : expandUserPath(destination, homeDir, "file_import destination");
  try {
    const destinationStat = await fsImpl.lstat(candidate);
    if (destinationStat.isSymbolicLink()) throw new Error("file_import destination cannot be a symlink.");
    if (destinationStat.isDirectory()) candidate = path.join(await fsImpl.realpath(candidate), sourceFileName!);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
  assertTransferPathParts(candidate);
  const isProtectedPath = createProtectedAgentPathChecker(homeDir);
  if (isProtectedPath(candidate)) throw new Error("File import destination is inside a protected credential or application-data area.");
  const parentReal = await fsImpl.realpath(path.dirname(candidate));
  const parentStat = await fsImpl.stat(parentReal);
  if (!parentStat.isDirectory()) throw new Error("file_import destination parent must be an existing directory.");
  const target = path.join(parentReal, path.basename(candidate));
  assertTransferPathParts(target);
  if (isProtectedPath(target)) throw new Error("File import destination resolves into a protected credential or application-data area.");
  if (!fullFileAccess) await assertAllowedByConfiguredRoots(target,projectIds,resolveProjectContext,"File import destination");
  return Object.freeze({ target, parentReal });
}

// Attachment imports are public downloads, not the explicitly configured
// authenticated-HTTP integration. Resolve and pin the address actually used
// by HTTPS; pre-resolving and then invoking normal fetch would permit DNS
// rebinding between admission and connection.
const nonPublicAttachmentAddresses=new BlockList();
for(const [address,bits] of [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],
  ["169.254.0.0",16],["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],
  ["192.168.0.0",16],["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],
  ["224.0.0.0",4],["240.0.0.0",4],
] as const)nonPublicAttachmentAddresses.addSubnet(address,bits,"ipv4");
const globalAttachmentIpv6=new BlockList();
globalAttachmentIpv6.addSubnet("2000::",3,"ipv6");
for(const [address,bits] of [["2001::",23],["2001:db8::",32],["2002::",16],["3fff::",20]] as const)nonPublicAttachmentAddresses.addSubnet(address,bits,"ipv6");
function publicAttachmentAddress(address:string):boolean {
  const family=isIP(address);
  if(family===4)return !nonPublicAttachmentAddresses.check(address,"ipv4");
  if(family===6)return globalAttachmentIpv6.check(address,"ipv6")&&!nonPublicAttachmentAddresses.check(address,"ipv6");
  return false;
}
function attachmentHostname(url:URL):string {
  return url.hostname.startsWith("[")?url.hostname.slice(1,-1):url.hostname;
}
function admitAttachmentUrl(url:URL):void {
  const host=attachmentHostname(url).replace(/\.$/u,"").toLowerCase();
  if(url.protocol!=="https:"||url.username||url.password||!host||host==="localhost"||host.endsWith(".localhost")||(isIP(host)!==0&&!publicAttachmentAddress(host)))throw new Error("file_import requires a public HTTPS attachment URL without embedded credentials.");
}
async function requestPublicAttachment(url:URL,signal:AbortSignal):Promise<Response> {
  const hostname=attachmentHostname(url);
  signal.throwIfAborted();
  const addresses=isIP(hostname)?[{address:hostname,family:isIP(hostname)}]:await lookup(hostname,{all:true});
  signal.throwIfAborted();
  const selected=addresses[0];
  if(!selected||addresses.some(row=>!publicAttachmentAddress(row.address)))throw new Error("file_import attachment host did not resolve exclusively to public addresses.");
  return new Promise((resolve,reject)=>{
    const request=https.get(url,{signal,agent:false,
      headers:{"accept-encoding":"identity"},
      lookup:(_hostname,options,callback)=>{
        if(options.all)callback(null,addresses);
        else callback(null,selected.address,selected.family);
      },
    },response=>{
      try {
        const status=response.statusCode??0;
        const headers=new Headers();
        for(const [name,value] of Object.entries(response.headers)){
          if(Array.isArray(value))for(const item of value)headers.append(name,item);
          else if(value!==undefined)headers.set(name,value);
        }
        const encoding=headers.get("content-encoding");
        if(encoding&&encoding!=="identity")throw new Error("file_import received an unsupported content encoding.");
        const noBody=status===204||status===205||status===304;
        if(noBody)response.destroy();
        resolve(new Response(noBody?null:Readable.toWeb(response,{strategy:{highWaterMark:1024*1024,size:(chunk:Uint8Array)=>chunk.byteLength}}) as ReadableStream<Uint8Array>,{status,headers}));
      } catch(error){response.destroy();reject(error);}
    });
    request.on("error",reject);
  });
}
async function fetchAttachment(url:URL,signal:AbortSignal,fetchImpl:typeof fetch):Promise<Response> {
  for(let redirects=0;;redirects++){
    admitAttachmentUrl(url);
    signal.throwIfAborted();
    // The injected fetch seam is for controlled local diagnostics. The
    // production path owns DNS, TLS, redirects and cancellation itself.
    const response=fetchImpl===globalThis.fetch?await requestPublicAttachment(url,signal):await fetchImpl(url.href,{method:"GET",redirect:"manual",signal});
    if([301,302,303,307,308].includes(response.status)){
      const location=response.headers.get("location");
      await response.body?.cancel().catch(()=>{});
      if(!location||redirects>=5)throw new Error("file_import attachment redirect limit or missing location.");
      url=new URL(location,url);
      continue;
    }
    return response;
  }
}

async function downloadAttachmentToTemp({ file, parentReal, fetchImpl = globalThis.fetch, fsImpl = fs, maxBytes = MAX_FILE_IMPORT_BYTES, timeoutMs = FILE_IMPORT_TIMEOUT_MS }:{file:Attachment;parentReal:string;fetchImpl?:typeof fetch;fsImpl?:TransferFs;maxBytes?:number;timeoutMs?:number}):Promise<ImportFile> {
  if (typeof fetchImpl !== "function") throw new Error("file_import requires fetch support.");
  let parsed;
  try { parsed = new URL(file.download_url); } catch { throw new Error("file_import received an invalid download URL."); }
  const signal=AbortSignal.timeout(timeoutMs);
  const response=await fetchAttachment(parsed,signal,fetchImpl);
  if(!response.ok){await response.body?.cancel().catch(()=>{});throw new Error(`file_import download failed with HTTP ${response.status}.`);}
  const declaredLength = Number.parseInt(response.headers?.get?.("content-length") ?? "", 10);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes){await response.body?.cancel().catch(()=>{});throw new Error(`file_import supports attachments up to ${maxBytes / 1024 / 1024} MiB.`);}
  if (!response.body || typeof response.body.getReader !== "function") throw new Error("file_import response body is unavailable.");

  const temporaryPath = path.join(parentReal, `.equinox-import-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const handle = await fsImpl.open(temporaryPath, "wx", 0o644).catch(async error=>{await response.body?.cancel().catch(()=>{});throw error;});
  const hash = createHash("sha256");
  let total = 0;
  let succeeded = false;
  try {
    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        total += chunk.length;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(`file_import supports attachments up to ${maxBytes / 1024 / 1024} MiB.`);
        }
        hash.update(chunk);
        for(let offset=0;offset<chunk.length;){
          const {bytesWritten}=await handle.write(chunk,offset,chunk.length-offset);
          if(bytesWritten<1)throw new Error("file_import disk write made no progress.");
          offset+=bytesWritten;
        }
      }
    } finally {
      await reader.cancel().catch(()=>{});
      reader.releaseLock?.();
    }
    await handle.sync();
    succeeded = true;
  } finally {
    await handle.close().catch(() => {});
    if (!succeeded) await fsImpl.rm(temporaryPath, { force: true }).catch(() => {});
  }
  return Object.freeze({ temporaryPath, bytes: total, sha256: hash.digest("hex") });
}

function suffixedPath(target:string, index:number):string {
  const parsed = path.parse(target);
  return path.join(parsed.dir, `${parsed.name} (${index})${parsed.ext}`);
}

async function publishImportedFile({ temporaryPath, target, collision, fsImpl = fs }:{temporaryPath:string;target:string;collision:Collision;fsImpl?:TransferFs}) {
  if (collision === "replace") {
    let existed = false;
    try {
      const existing = await fsImpl.lstat(target);
      if (existing.isSymbolicLink() || !existing.isFile()) throw new Error("file_import can replace only a normal, non-symlink file.");
      existed = true;
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
    await fsImpl.rename(temporaryPath, target);
    return Object.freeze({ destination: target, renamed: false, replaced: existed });
  }
  const attempts = collision === "rename" ? 10_000 : 1;
  for (let index = 0; index < attempts; index += 1) {
    const candidate = index === 0 ? target : suffixedPath(target, index + 1);
    try {
      await fsImpl.link(temporaryPath, candidate);
      await fsImpl.unlink(temporaryPath);
      return Object.freeze({ destination: candidate, renamed: candidate !== target, replaced: false });
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
      if (collision === "error") throw new Error("file_import destination already exists; use collision=rename or collision=replace.");
    }
  }
  throw new Error("file_import could not find a free destination filename.");
}

export async function importChatGptFile({ file, destination, collision = "rename", fullFileAccess, projectIds, resolveProjectContext, homeDir = os.homedir(), settingsPath = defaultWebImportSettingsPath(homeDir), fetchImpl = globalThis.fetch, fsImpl = fs }:ImportOptions = {}) {
  if (!file || typeof file !== "object") throw new Error("file_import requires one ChatGPT attachment on the same user turn.");
  const incoming = file as Record<string,unknown>;
  if (typeof incoming.file_id !== "string" || !incoming.file_id || typeof incoming.download_url !== "string") throw new Error("file_import received an incomplete ChatGPT file reference.");
  if (!["rename", "replace", "error"].includes(collision)) throw new Error("file_import collision must be rename, replace, or error.");
  const sourceFileName = safeAttachmentName(file);
  const attachment = file as Attachment;
  let effectiveDestination = destination;
  if (effectiveDestination === undefined) {
    const settings = await getWebImportSettings({ settingsPath, homeDir, fsImpl });
    effectiveDestination = await ensureNormalDirectory(settings.path, { fsImpl, create: settings.isDefault });
  }
  const resolved = await inspectDestination({ destination: effectiveDestination, sourceFileName, fullFileAccess, projectIds, resolveProjectContext, homeDir, fsImpl });
  const downloaded = await downloadAttachmentToTemp({ file:attachment, parentReal: resolved.parentReal, fetchImpl, fsImpl });
  try {
    const published = await publishImportedFile({ temporaryPath: downloaded.temporaryPath, target: resolved.target, collision, fsImpl });
    return Object.freeze({ ...published, bytes: downloaded.bytes, sha256: downloaded.sha256, sourceFileId: attachment.file_id, sourceFileName, mimeType: typeof attachment.mime_type === "string" ? attachment.mime_type : null });
  } catch (error) {
    await fsImpl.rm(downloaded.temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

export function registerFileTransferTools({ registerRawTool, z, fullFileAccess, fileRootIds, projectIds, resolveFileRootContext, resolveProjectContext, homeDir = os.homedir(), webImportSettingsPath = defaultWebImportSettingsPath(homeDir), fetchImpl = globalThis.fetch, fsImpl = fs }:RegistrationOptions) {
  registerRawTool("file_export", {
    description: "Intentionally transfer one normal local file from this computer into the current ChatGPT conversation as a native downloadable file result. Do not use this merely to inspect a local PNG/JPEG/WebP; use image_view so the model can inspect the local path directly without a transfer/container-copy workflow. Arbitrary file types are supported up to 128 MiB. Full Agent Access accepts accessible absolute/~/ paths except protected credential/application-data paths; Selected mode stays inside configured roots. Symlinks and .git/sensitive credential paths are blocked.",
    inputSchema: { path: z.string().min(1).max(4096).describe("Absolute local file path or ~/ path to send to ChatGPT") },
    annotations: { title: "Send local file to ChatGPT", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ path: filePath }) => createFileExportResult({ filePath, fullFileAccess, fileRootIds, resolveFileRootContext, homeDir, fsImpl }), { capabilityDomain: "files", mcpExposed: false });

  const chatGptFileSchema = z.object({
    download_url: z.string().url(), file_id: z.string().min(1).max(256), mime_type: z.string().min(1).max(200).optional(), file_name: z.string().min(1).max(255).optional(),
  }).strict();
  registerRawTool("file_import", {
    description: "Save one ChatGPT attachment onto this computer through the native file bridge. Arbitrary file types are accepted up to 512 MiB and streamed to disk. destination is optional and defaults to the Control Center Web file transfer folder (~/Downloads/Equinox Local/Web by default); an existing directory means save inside it. collision defaults to rename and may be replace or error. Full Agent Access supports accessible absolute/~/ destinations except protected paths; Selected mode writes only inside configured project roots.",
    inputSchema: {
      file: chatGptFileSchema,
      destination: z.string().min(1).max(4096).optional().describe("Optional absolute or ~/ destination file/directory path; defaults to the configured Web file transfer folder with the original filename"),
      collision: z.enum(["rename", "replace", "error"]).default("rename").describe("rename preserves an existing file by choosing a free name; replace overwrites a normal file; error refuses collisions"),
    },
    annotations: { title: "Save ChatGPT attachment locally", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  }, async ({ file, destination, collision }) => {
    const result = await importChatGptFile({ file, destination, collision, fullFileAccess, projectIds, resolveProjectContext, homeDir, settingsPath: webImportSettingsPath, fetchImpl, fsImpl });
    return { content: [{ type: "text", text: [
      `Saved ChatGPT attachment to ${result.destination}`,
      `Size: ${result.bytes} bytes`,
      `SHA-256: ${result.sha256}`,
      result.renamed ? "Collision: kept existing file and chose a new filename" : null,
      result.replaced ? "Collision: replaced existing normal file" : null,
    ].filter(Boolean).join("\n") }] };
  }, { capabilityDomain: "files", mcpExposed: false });
}

export const __test = Object.freeze({ inferMimeType, exportMimeType, safeAttachmentName, inspectDestination, downloadAttachmentToTemp, publishImportedFile });
