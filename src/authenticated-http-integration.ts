import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import {constants as fsConstants} from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  readBoundedNormalFile,
  SAFE_FILE_ERROR_CODES,
} from "./equinox-local-safe-file.js";
import { isSecretOutputField, sanitizeWorkflowOutput } from "./workflow-security.js";
import { equinoxLocalPlatformPaths } from "./equinox-local-platform.js";
import { inspectPrivateStatePath, protectWindowsPrivateStatePath, verifyWindowsPrivateStateAcl } from "./equinox-local-private-state.js";
import {
  applyAuthenticatedHttpResponseBindings,
  createAuthenticatedHttpResponseReferenceStore,
  resolveAuthenticatedHttpResponseReferences,
} from "./authenticated-http-response-references.js";

type Auth=Readonly<{type:"bearer"}|{type:"secret_header";headerName:string}>;
type Profile=Readonly<{id:string;label:string;origin:string;basePath:string;auth:Auth;allowedMethods:readonly string[];allowedPathPrefixes:readonly string[];allowedAgentHeaders:readonly string[];timeoutMs:number}>;
type StoredProfile=Profile&{credential?:string};
type Store={version:number;agentProfileManagementEnabled:boolean;profiles:StoredProfile[]};
type StoreOptions={storePath?:string;fsImpl?:typeof fs;platform?:string;verifyWindowsAcl?:typeof verifyWindowsPrivateStateAcl;protectWindowsAcl?:typeof protectWindowsPrivateStatePath};
type ResponseStore=ReturnType<typeof createAuthenticatedHttpResponseReferenceStore>;
type ProfileUpsert=StoreOptions&{profile:unknown;responseStore?:ResponseStore|null};
type RequestOptions=StoreOptions&{profileId:string;method:string;requestPath?:string;path?:string;query?:Record<string,unknown>;headers?:Record<string,unknown>;body?:unknown;responseBindings?:unknown;response_bindings?:unknown;timeoutMs?:number;timeout_ms?:number|undefined;fetchImpl?:typeof fetch;responseStore?:ResponseStore;captureResponseReference?:boolean};
type TypedError=Error&{code?:string;reason?:string};
type Raw=Record<string,unknown>;
type PrivateOptions={fsImpl?:typeof fs;platform?:string;verifyWindowsAcl?:typeof verifyWindowsPrivateStateAcl;protectWindowsAcl?:typeof protectWindowsPrivateStatePath};
type WindowsInspectOptions={fsImpl:typeof fs;verifyWindowsAcl:typeof verifyWindowsPrivateStateAcl;allowMissing?:boolean};

export const AUTHENTICATED_HTTP_LIMITS = Object.freeze({
  maxProfiles: 32,
  maxStoreBytes: 256 * 1024,
  maxPathChars: 2 * 1024,
  maxQueryEntries: 64,
  maxAgentHeaders: 16,
  maxHeaderValueBytes: 8 * 1024,
  maxRequestBodyBytes: 1024 * 1024,
  maxResponseBodyBytes: 2 * 1024 * 1024,
  defaultTimeoutMs: 10_000,
  maxTimeoutMs: 30_000,
  maxCredentialBytes: 8 * 1024,
});

const STORE_VERSION = 1;
const PROFILE_ID_PATTERN = /^[a-z][a-z0-9._-]{0,63}$/u;
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u;
const SUPPORTED_METHODS = Object.freeze(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const SUPPORTED_METHOD_SET = new Set(SUPPORTED_METHODS);
const RESERVED_AGENT_HEADERS = new Set([
  "authorization", "proxy-authorization", "proxy-authenticate", "cookie", "set-cookie",
  "host", "connection", "keep-alive", "transfer-encoding", "content-length", "content-type",
  "upgrade", "te", "trailer", "forwarded", "origin",
]);
const SAFE_RESPONSE_HEADERS = new Set([
  "content-type", "etag", "last-modified", "retry-after", "ratelimit-limit",
  "ratelimit-remaining", "ratelimit-reset", "x-ratelimit-limit", "x-ratelimit-remaining",
  "x-ratelimit-reset",
]);
const CONTROL_PATTERN = /[\u0000-\u001f\u007f]/u;
const ENCODED_SEPARATOR_PATTERN = /%(?:2f|5c|25)/iu;

const DEFAULT_RESPONSE_REFERENCE_STORE = createAuthenticatedHttpResponseReferenceStore();

function profileError(message="Authenticated HTTP profiles need attention."):TypedError {
  const error:TypedError = new Error(message);
  error.code = "EQUINOX_AUTHENTICATED_HTTP_PROFILES";
  return error;
}

function assertPlainObject(value:unknown,label:string):Raw {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return value as Raw;
}

function validateExactKeys(value:Raw,allowed:ReadonlySet<string>,label:string):void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${label} contains unsupported field: ${key}`);
  }
}

function normalizeProfileId(value:unknown):string {
  const id = typeof value === "string" ? value.trim() : "";
  if (!PROFILE_ID_PATTERN.test(id)) {
    throw new Error("HTTP profile id must start with a lowercase letter and contain only lowercase letters, numbers, dot, underscore or dash (max 64 characters).");
  }
  return id;
}

function normalizeLabel(value:unknown):string {
  const label = typeof value === "string" ? value.trim() : "";
  if (!label || label.length > 100 || CONTROL_PATTERN.test(label)) {
    throw new Error("HTTP profile label must contain 1-100 normal text characters.");
  }
  return label;
}

export function normalizeAuthenticatedHttpOrigin(value:unknown):string {
  if (typeof value !== "string" || !value.trim() || value.length > 2048) {
    throw new Error("HTTP profile origin must be a bounded HTTPS origin.");
  }
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("HTTP profile origin is not a valid URL.");
  }
  if (url.protocol !== "https:") throw new Error("HTTP profiles require HTTPS origins.");
  if (url.username || url.password) throw new Error("HTTP profile origin cannot contain user credentials.");
  if (url.search || url.hash) throw new Error("HTTP profile origin cannot contain query or fragment data.");
  if (url.pathname !== "/") throw new Error("HTTP profile origin must not contain an API path; use basePath instead.");
  return url.origin;
}

function decodedPathSegments(candidate:string,label:string):string[] {
  const segments = candidate === "/" ? [] : candidate.slice(1).split("/");
  return segments.map((segment) => {
    let decoded;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      throw new Error(`${label} contains invalid percent encoding.`);
    }
    if (decoded === "." || decoded === "..") throw new Error(`${label} cannot contain dot traversal segments.`);
    if (decoded.includes("/") || decoded.includes("\\")) throw new Error(`${label} cannot hide path separators in encoding.`);
    if (CONTROL_PATTERN.test(decoded)) throw new Error(`${label} contains control characters.`);
    return decoded;
  });
}

export function normalizeAuthenticatedHttpPath(value:unknown,label="HTTP path"):string {
  if (typeof value !== "string" || !value || value.length > AUTHENTICATED_HTTP_LIMITS.maxPathChars) {
    throw new Error(`${label} must contain 1-${AUTHENTICATED_HTTP_LIMITS.maxPathChars} characters.`);
  }
  if (!value.startsWith("/") || value.startsWith("//")) {
    throw new Error(`${label} must begin with exactly one slash.`);
  }
  if (value.includes("\\") || value.includes("?") || value.includes("#") || CONTROL_PATTERN.test(value)) {
    throw new Error(`${label} contains unsupported path characters.`);
  }
  if (ENCODED_SEPARATOR_PATTERN.test(value)) throw new Error(`${label} cannot contain encoded separators or nested percent encoding.`);
  const normalized = value.length > 1 && value.endsWith("/") ? value.replace(/\/+$/u, "") : value;
  decodedPathSegments(normalized, label);
  return normalized || "/";
}

function pathAllowed(requestPath:string,prefix:string):boolean {
  if (prefix === "/") return true;
  const requestSegments = decodedPathSegments(requestPath, "HTTP request path");
  const prefixSegments = decodedPathSegments(prefix, "HTTP allowed path prefix");
  if (prefixSegments.length > requestSegments.length) return false;
  return prefixSegments.every((segment, index) => segment === requestSegments[index]);
}

function normalizeMethodList(value:unknown):string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > SUPPORTED_METHODS.length) {
    throw new Error("HTTP profile must allow between 1 and 5 supported methods.");
  }
  const methods:string[] = [];
  for (const raw of value) {
    const method = typeof raw === "string" ? raw.toUpperCase() : "";
    if (!SUPPORTED_METHOD_SET.has(method)) throw new Error(`Unsupported HTTP profile method: ${raw}`);
    if (!methods.includes(method)) methods.push(method);
  }
  return methods.sort((left, right) => SUPPORTED_METHODS.indexOf(left) - SUPPORTED_METHODS.indexOf(right));
}

function normalizePathPrefixes(value:unknown):string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 32) {
    throw new Error("HTTP profile must define 1-32 allowed path prefixes.");
  }
  return [...new Set(value.map((item) => normalizeAuthenticatedHttpPath(item, "HTTP allowed path prefix")))];
}

function normalizeHeaderName(value:unknown,label="HTTP header"):string {
  const name = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!name || name.length > 128 || !HEADER_NAME_PATTERN.test(name)) throw new Error(`${label} name is invalid.`);
  return name;
}

function assertHeaderIsAgentSafe(name:string,label="HTTP agent header"):void {
  if (RESERVED_AGENT_HEADERS.has(name) || name.startsWith("proxy-") || name.startsWith("x-forwarded-") || name.startsWith("sec-")) {
    throw new Error(`${label} is reserved and cannot be agent-controlled: ${name}`);
  }
}

function normalizeAgentHeaderAllowlist(value:unknown=[]):string[] {
  if (!Array.isArray(value) || value.length > AUTHENTICATED_HTTP_LIMITS.maxAgentHeaders) {
    throw new Error(`HTTP profile may allow at most ${AUTHENTICATED_HTTP_LIMITS.maxAgentHeaders} agent headers.`);
  }
  const headers:string[] = [];
  for (const raw of value) {
    const name = normalizeHeaderName(raw, "HTTP allowed agent header");
    assertHeaderIsAgentSafe(name, "HTTP allowed agent header");
    if (!headers.includes(name)) headers.push(name);
  }
  return headers.sort();
}

function normalizeAuth(value:unknown):Auth {
  const raw = assertPlainObject(value, "HTTP profile auth");
  validateExactKeys(raw, new Set(["type", "headerName", "header_name"]), "HTTP profile auth");
  if (raw.type === "bearer") return Object.freeze({ type: "bearer" });
  if (raw.type !== "secret_header") throw new Error("HTTP profile auth type must be bearer or secret_header.");
  const headerName = normalizeHeaderName(raw.headerName ?? raw.header_name, "HTTP secret header");
  assertHeaderIsAgentSafe(headerName, "HTTP secret header");
  return Object.freeze({ type: "secret_header", headerName });
}

function normalizeTimeoutMs(value:unknown):number {
  if (value === undefined || value === null) return AUTHENTICATED_HTTP_LIMITS.defaultTimeoutMs;
  if (!Number.isInteger(value) || (value as number) < 1000 || (value as number) > AUTHENTICATED_HTTP_LIMITS.maxTimeoutMs) {
    throw new Error(`HTTP profile timeout must be 1000-${AUTHENTICATED_HTTP_LIMITS.maxTimeoutMs} ms.`);
  }
  return value as number;
}

export function validateAuthenticatedHttpProfileInput(value:unknown):Profile {
  const raw = assertPlainObject(value, "HTTP profile");
  validateExactKeys(raw, new Set([
    "id", "label", "origin", "basePath", "base_path", "auth",
    "allowedMethods", "allowed_methods", "allowedPathPrefixes", "allowed_path_prefixes",
    "allowedAgentHeaders", "allowed_agent_headers", "timeoutMs", "timeout_ms",
  ]), "HTTP profile");
  return Object.freeze({
    id: normalizeProfileId(raw.id),
    label: normalizeLabel(raw.label),
    origin: normalizeAuthenticatedHttpOrigin(raw.origin),
    basePath: normalizeAuthenticatedHttpPath(raw.basePath ?? raw.base_path ?? "/", "HTTP profile basePath"),
    auth: normalizeAuth(raw.auth),
    allowedMethods: Object.freeze(normalizeMethodList(raw.allowedMethods ?? raw.allowed_methods)),
    allowedPathPrefixes: Object.freeze(normalizePathPrefixes(raw.allowedPathPrefixes ?? raw.allowed_path_prefixes ?? ["/"])),
    allowedAgentHeaders: Object.freeze(normalizeAgentHeaderAllowlist(raw.allowedAgentHeaders ?? raw.allowed_agent_headers ?? [])),
    timeoutMs: normalizeTimeoutMs(raw.timeoutMs ?? raw.timeout_ms),
  });
}

function validateCredential(value:unknown):string {
  if (typeof value !== "string" || !value || CONTROL_PATTERN.test(value)) {
    throw new Error("HTTP profile credential must be non-empty text without control characters.");
  }
  if (Buffer.byteLength(value, "utf8") > AUTHENTICATED_HTTP_LIMITS.maxCredentialBytes) {
    throw new Error(`HTTP profile credential exceeds ${AUTHENTICATED_HTTP_LIMITS.maxCredentialBytes} bytes.`);
  }
  return value;
}

function credentialIdentity(profile:Profile):string {
  return `${profile.origin}\n${profile.auth.type}\n${profile.auth.type === "secret_header" ? profile.auth.headerName : "authorization"}`;
}

function effectivePrefixes(profile:Profile):string[] {
  return profile.allowedPathPrefixes.map(prefix=>profile.basePath==="/"?prefix:prefix==="/"?profile.basePath:`${profile.basePath}${prefix}`);
}

function trustIdentity(profile:Profile):string {
  return JSON.stringify([credentialIdentity(profile),effectivePrefixes(profile).sort(),[...profile.allowedMethods].sort(),[...profile.allowedAgentHeaders].sort()]);
}

function canRetainAgentCredential(previous:Profile,next:Profile):boolean {
  // An agent may narrow authority or edit metadata, but a credential must
  // not silently gain methods, headers or reachable paths. Compare absolute
  // request prefixes rather than independent base/relative path strings.
  return credentialIdentity(previous)===credentialIdentity(next)&&
    next.allowedMethods.every(method=>previous.allowedMethods.includes(method))&&
    next.allowedAgentHeaders.every(header=>previous.allowedAgentHeaders.includes(header))&&
    effectivePrefixes(next).every(prefix=>effectivePrefixes(previous).some(old=>pathAllowed(prefix,old)));
}

function publicProfile(record:StoredProfile) {
  const ready = typeof record.credential === "string" && record.credential.length > 0;
  return Object.freeze({
    id: record.id, label: record.label, origin: record.origin, basePath: record.basePath,
    authType: record.auth.type,
    authHeader: record.auth.type === "secret_header" ? record.auth.headerName : "authorization",
    allowedMethods: [...record.allowedMethods], allowedPathPrefixes: [...record.allowedPathPrefixes],
    allowedAgentHeaders: [...record.allowedAgentHeaders], timeoutMs: record.timeoutMs,
    ready, needsCredential: !ready,
  });
}

export function defaultAuthenticatedHttpStorePath(homeDir=os.homedir(),{platform=process.platform,env=process.env}:{platform?:string;env?:NodeJS.ProcessEnv}={}):string {
  const paths = equinoxLocalPlatformPaths({ platform, homeDir, env });
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  return pathApi.join(paths.stateRoot, "secrets", "authenticated-http.json");
}

function privateStateError(reason="unsafe"):TypedError {
  const error = profileError("Authenticated HTTP credential storage permissions need attention.");
  error.reason = reason;
  return error;
}

async function inspectWindowsPrivateState(target:string,type:"file"|"directory",{fsImpl,verifyWindowsAcl}:Required<Pick<StoreOptions,"fsImpl"|"verifyWindowsAcl">>) {
  const inspection = await inspectPrivateStatePath(target, { platform: "win32", type, fsImpl, verifyWindowsAcl });
  if (inspection.exists && !inspection.safe) throw privateStateError(inspection.reason ?? "unsafe");
  return inspection;
}

async function ensurePrivateDirectory(directory:string,{
  fsImpl = fs,
  platform = process.platform,
  verifyWindowsAcl = verifyWindowsPrivateStateAcl,
  protectWindowsAcl = protectWindowsPrivateStatePath,
}:PrivateOptions={}) {
  if (platform !== "win32") {
    await fsImpl.mkdir(directory, { recursive: true, mode: 0o700 });
    const handle=await fsImpl.open(directory,fsConstants.O_RDONLY|(fsConstants.O_DIRECTORY??0)|(fsConstants.O_NOFOLLOW??0));
    try {
      const opened=await handle.stat(),named=await fsImpl.lstat(directory);
      if(!opened.isDirectory()||!named.isDirectory()||named.isSymbolicLink()||opened.dev!==named.dev||opened.ino!==named.ino||(typeof process.getuid==="function"&&opened.uid!==process.getuid()))throw profileError("Authenticated HTTP credential directory is unsafe.");
      if((opened.mode&0o777)!==0o700)await handle.chmod(0o700);
      const after=await fsImpl.lstat(directory);
      if(!after.isDirectory()||after.isSymbolicLink()||after.dev!==opened.dev||after.ino!==opened.ino)throw profileError("Authenticated HTTP credential directory changed.");
    } finally { await handle.close(); }
    return;
  }

  let existed = true;
  try { await fsImpl.lstat(directory); }
  catch (error) { if ((error as TypedError)?.code === "ENOENT") existed = false; else throw error; }
  if (existed) {
    await inspectWindowsPrivateState(directory, "directory", { fsImpl, verifyWindowsAcl });
    return;
  }
  const created = await fsImpl.mkdir(directory, { recursive: true });
  if (created === undefined) {
    await inspectWindowsPrivateState(directory, "directory", { fsImpl, verifyWindowsAcl });
    return;
  }
  const stat = await fsImpl.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw privateStateError("type");
  await protectWindowsAcl({ target: directory, type: "directory" });
  await inspectWindowsPrivateState(directory, "directory", { fsImpl, verifyWindowsAcl });
}

async function inspectWindowsPrivateFile(filePath:string,{fsImpl,verifyWindowsAcl,allowMissing=false}:WindowsInspectOptions) {
  const inspection = await inspectWindowsPrivateState(filePath, "file", { fsImpl, verifyWindowsAcl });
  if (!inspection.exists && !allowMissing) throw privateStateError("missing");
  return inspection;
}

function emptyStore():Store {
  return { version: STORE_VERSION, agentProfileManagementEnabled: true, profiles: [] };
}

function validateStoredProfile(rawValue:unknown):StoredProfile {
  const raw = assertPlainObject(rawValue, "Stored HTTP profile");
  const { credential, ...structure } = raw;
  const profile = validateAuthenticatedHttpProfileInput(structure);
  const secret = credential === undefined ? undefined : validateCredential(credential);
  return { ...profile, ...(secret === undefined ? {} : { credential: secret }) };
}

function validateStore(raw:unknown):Store {
  const object = assertPlainObject(raw, "Authenticated HTTP profile store");
  validateExactKeys(object, new Set(["version", "agentProfileManagementEnabled", "profiles"]), "Authenticated HTTP profile store");
  if (object.version !== STORE_VERSION) throw profileError();
  if (typeof object.agentProfileManagementEnabled !== "boolean") throw profileError();
  if (!Array.isArray(object.profiles) || object.profiles.length > AUTHENTICATED_HTTP_LIMITS.maxProfiles) throw profileError();
  const profiles = object.profiles.map(validateStoredProfile);
  const ids = new Set<string>();
  for (const profile of profiles) {
    if (ids.has(profile.id)) throw profileError();
    ids.add(profile.id);
  }
  return { version: STORE_VERSION, agentProfileManagementEnabled: object.agentProfileManagementEnabled, profiles };
}

async function readStore({
  storePath = defaultAuthenticatedHttpStorePath(),
  fsImpl = fs,
  platform = process.platform,
  verifyWindowsAcl = verifyWindowsPrivateStateAcl,
}:StoreOptions={}) :Promise<Store> {
  let text:string;
  let stat;
  let before:Awaited<ReturnType<typeof fs.lstat>>|null=null;
  if (platform === "win32") {
    try{before=await fsImpl.lstat(storePath);}catch(error){if((error as TypedError)?.code==="ENOENT")return emptyStore();throw error;}
    const security = await inspectWindowsPrivateFile(storePath, { fsImpl, verifyWindowsAcl, allowMissing: true });
    if (!security.exists) return emptyStore();
  }
  try {
    ({ data: text, stat } = await readBoundedNormalFile(storePath, {
      fsImpl,
      minBytes: 1,
      maxBytes: AUTHENTICATED_HTTP_LIMITS.maxStoreBytes,
      encoding: "utf8",
      label: "Authenticated HTTP profile store",
      requireSingleLink:true,
    }));
  } catch (error) {
    if ((error as TypedError)?.code === "ENOENT") return emptyStore();
    if ([SAFE_FILE_ERROR_CODES.notNormal, SAFE_FILE_ERROR_CODES.tooSmall, SAFE_FILE_ERROR_CODES.tooLarge].includes((error as TypedError)?.code as typeof SAFE_FILE_ERROR_CODES.notNormal)) {
      throw profileError();
    }
    throw error;
  }
  if (platform === "win32") {
    await inspectWindowsPrivateFile(storePath, { fsImpl, verifyWindowsAcl });
    const after=await fsImpl.lstat(storePath);
    if(!before||before.dev!==stat.dev||before.ino!==stat.ino||before.ctimeMs!==stat.ctimeMs||after.dev!==stat.dev||after.ino!==stat.ino||after.ctimeMs!==stat.ctimeMs)throw privateStateError("identity-changed");
  } else {
    if ((stat.mode & 0o777) !== 0o600) throw profileError();
    const uid = typeof process.getuid === "function" ? process.getuid() : null;
    if (Number.isInteger(uid) && Number.isInteger(stat.uid) && stat.uid !== uid) throw profileError();
  }
  try {
    return validateStore(JSON.parse(text));
  } catch (error) {
    if ((error as TypedError)?.code === "EQUINOX_AUTHENTICATED_HTTP_PROFILES") throw error;
    throw profileError();
  }
}

async function writeStore(store:unknown,{
  storePath = defaultAuthenticatedHttpStorePath(),
  fsImpl = fs,
  platform = process.platform,
  verifyWindowsAcl = verifyWindowsPrivateStateAcl,
  protectWindowsAcl = protectWindowsPrivateStatePath,
}:StoreOptions={}) :Promise<Store> {
  const normalized = validateStore(store);
  const payload = `${JSON.stringify(normalized, null, 2)}\n`;
  if (Buffer.byteLength(payload, "utf8") > AUTHENTICATED_HTTP_LIMITS.maxStoreBytes) {
    throw profileError("Authenticated HTTP profile store is too large.");
  }
  const parent = path.dirname(storePath);
  await ensurePrivateDirectory(parent, { fsImpl, platform, verifyWindowsAcl, protectWindowsAcl });
  if (platform === "win32") {
    await inspectWindowsPrivateFile(storePath, { fsImpl, verifyWindowsAcl, allowMissing: true });
  }
  const temp = path.join(parent, `.equinox-auth-http-${process.pid}-${randomBytes(8).toString("hex")}.tmp`);
  try {
    const handle=await fsImpl.open(temp,"wx",0o600);
    try {
      if(platform==="win32"){
        await protectWindowsAcl({target:temp,type:"file"});
        await inspectWindowsPrivateFile(temp,{fsImpl,verifyWindowsAcl});
      }
      await handle.writeFile(payload);
      await handle.sync();
    }finally{await handle.close();}
    // The private temporary inode already has its required permissions.
    await fsImpl.rename(temp,storePath);
    if(platform==="win32")await inspectWindowsPrivateFile(storePath,{fsImpl,verifyWindowsAcl});
  } catch (error) {
    await fsImpl.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
  return normalized;
}

export async function getAuthenticatedHttpProfiles(options:StoreOptions={}) {
  const store = await readStore(options);
  return Object.freeze({
    agentProfileManagementEnabled: store.agentProfileManagementEnabled,
    profiles: Object.freeze(store.profiles.map(publicProfile)),
  });
}

export async function setAuthenticatedHttpAgentManagement({enabled,...options}:{enabled:boolean}&StoreOptions={} as {enabled:boolean}) {
  if (typeof enabled !== "boolean") throw new Error("HTTP profile agent-management setting must be boolean.");
  const store = await readStore(options);
  const next = await writeStore({ ...store, agentProfileManagementEnabled: enabled }, options);
  return Object.freeze({ agentProfileManagementEnabled: next.agentProfileManagementEnabled });
}

function replaceOrAppendProfile(store:Store,record:StoredProfile):StoredProfile[] {
  const index = store.profiles.findIndex((item) => item.id === record.id);
  if (index < 0) {
    if (store.profiles.length >= AUTHENTICATED_HTTP_LIMITS.maxProfiles) {
      throw new Error(`At most ${AUTHENTICATED_HTTP_LIMITS.maxProfiles} authenticated HTTP profiles may be configured.`);
    }
    return [...store.profiles, record].sort((left, right) => left.id.localeCompare(right.id));
  }
  return store.profiles.map((item, itemIndex) => itemIndex === index ? record : item);
}

export async function upsertAuthenticatedHttpProfileFromAgent({profile,responseStore=DEFAULT_RESPONSE_REFERENCE_STORE,...options}:ProfileUpsert={} as ProfileUpsert) {
  const normalized = validateAuthenticatedHttpProfileInput(profile);
  const store = await readStore(options);
  if (!store.agentProfileManagementEnabled) {
    throw new Error("Agent HTTP profile management is disabled in Equinox Local Control Center.");
  }
  const existing = store.profiles.find((item) => item.id === normalized.id);
  const preserveCredential = existing && canRetainAgentCredential(existing, normalized);
  const record = {
    ...normalized,
    ...(preserveCredential && existing.credential ? { credential: existing.credential } : {}),
  };
  const next = await writeStore({ ...store, profiles: replaceOrAppendProfile(store, record) }, options);
  if (existing && trustIdentity(existing)!==trustIdentity(normalized)) responseStore?.purgeProfile?.(normalized.id);
  return publicProfile(next.profiles.find((item) => item.id === normalized.id)!);
}

export async function upsertAuthenticatedHttpProfileFromControlCenter({profile,credential,responseStore=DEFAULT_RESPONSE_REFERENCE_STORE,...options}:ProfileUpsert&{credential?:unknown}={} as ProfileUpsert) {
  const normalized = validateAuthenticatedHttpProfileInput(profile);
  const store = await readStore(options);
  const existing = store.profiles.find((item) => item.id === normalized.id);
  const sameTrust = existing && credentialIdentity(existing) === credentialIdentity(normalized);
  let nextCredential:string|undefined;
  if (credential !== undefined && credential !== null && credential !== "") nextCredential = validateCredential(credential);
  else if (sameTrust && existing?.credential) nextCredential = existing.credential;
  const record = { ...normalized, ...(nextCredential ? { credential: nextCredential } : {}) };
  const next = await writeStore({ ...store, profiles: replaceOrAppendProfile(store, record) }, options);
  if (existing && (trustIdentity(existing)!==trustIdentity(normalized)||nextCredential!==existing.credential)) responseStore?.purgeProfile?.(normalized.id);
  return publicProfile(next.profiles.find((item) => item.id === normalized.id)!);
}

export async function setAuthenticatedHttpProfileCredential({profileId,credential,responseStore=DEFAULT_RESPONSE_REFERENCE_STORE,...options}:{profileId:string;credential:string;responseStore?:ResponseStore|null}&StoreOptions={} as {profileId:string;credential:string}) {
  const id = normalizeProfileId(profileId);
  const secret = validateCredential(credential);
  const store = await readStore(options);
  const existing = store.profiles.find((item) => item.id === id);
  if (!existing) throw new Error(`Unknown authenticated HTTP profile: ${id}`);
  const record = { ...existing, credential: secret };
  const next = await writeStore({ ...store, profiles: replaceOrAppendProfile(store, record) }, options);
  if (existing.credential !== secret) responseStore?.purgeProfile?.(id);
  return publicProfile(next.profiles.find((item) => item.id === id)!);
}

export async function deleteAuthenticatedHttpProfile({profileId,requireAgentManagement=false,responseStore=DEFAULT_RESPONSE_REFERENCE_STORE,...options}:{profileId:string;requireAgentManagement?:boolean;responseStore?:ResponseStore|null}&StoreOptions={} as {profileId:string}) {
  const id = normalizeProfileId(profileId);
  const store = await readStore(options);
  if (requireAgentManagement && !store.agentProfileManagementEnabled) {
    throw new Error("Agent HTTP profile management is disabled in Equinox Local Control Center.");
  }
  const profiles = store.profiles.filter((item) => item.id !== id);
  if (profiles.length === store.profiles.length) return Object.freeze({ deleted: false, profileId: id });
  await writeStore({ ...store, profiles }, options);
  responseStore?.purgeProfile?.(id);
  return Object.freeze({ deleted: true, profileId: id });
}

function normalizeQuery(value:unknown={}):Array<[string,string]> {
  const raw = assertPlainObject(value, "HTTP request query");
  const entries = Object.entries(raw);
  if (entries.length > AUTHENTICATED_HTTP_LIMITS.maxQueryEntries) {
    throw new Error(`HTTP request query may contain at most ${AUTHENTICATED_HTTP_LIMITS.maxQueryEntries} entries.`);
  }
  return entries.map(([key, rawValue]) => {
    if (!key || key.length > 128 || CONTROL_PATTERN.test(key)) throw new Error("HTTP request query key is invalid.");
    if (!["string", "number", "boolean"].includes(typeof rawValue) || (typeof rawValue === "number" && !Number.isFinite(rawValue))) {
      throw new Error(`HTTP request query value must be string, number or boolean: ${key}`);
    }
    const text = String(rawValue);
    if (text.length > 4096 || CONTROL_PATTERN.test(text)) throw new Error(`HTTP request query value is invalid or too long: ${key}`);
    return [key, text];
  });
}

function normalizeRequestHeaders(value:unknown={},profile:Profile):Record<string,string> {
  const raw = assertPlainObject(value, "HTTP request headers");
  const entries = Object.entries(raw);
  if (entries.length > AUTHENTICATED_HTTP_LIMITS.maxAgentHeaders) {
    throw new Error(`HTTP request may contain at most ${AUTHENTICATED_HTTP_LIMITS.maxAgentHeaders} agent headers.`);
  }
  const allowed = new Set(profile.allowedAgentHeaders);
  const headers:Record<string,string> = {};
  for (const [rawName, rawValue] of entries) {
    const name = normalizeHeaderName(rawName, "HTTP request header");
    assertHeaderIsAgentSafe(name, "HTTP request header");
    if (!allowed.has(name)) throw new Error(`HTTP request header is not allowed by this profile: ${name}`);
    if (typeof rawValue !== "string" || CONTROL_PATTERN.test(rawValue) || Buffer.byteLength(rawValue, "utf8") > AUTHENTICATED_HTTP_LIMITS.maxHeaderValueBytes) {
      throw new Error(`HTTP request header value is invalid or too large: ${name}`);
    }
    headers[name] = rawValue;
  }
  return headers;
}

function serializeRequestBody(value:unknown) {
  if (value === undefined) return { body: undefined, contentType: null };
  if (typeof value === "string") {
    if (Buffer.byteLength(value, "utf8") > AUTHENTICATED_HTTP_LIMITS.maxRequestBodyBytes) throw new Error("HTTP request body is too large.");
    return { body: value, contentType: "text/plain; charset=utf-8" };
  }
  let body;
  try {
    body = JSON.stringify(value);
  } catch {
    throw new Error("HTTP request body must be JSON-compatible or text.");
  }
  if (body === undefined) throw new Error("HTTP request body must be JSON-compatible or text.");
  if (Buffer.byteLength(body, "utf8") > AUTHENTICATED_HTTP_LIMITS.maxRequestBodyBytes) throw new Error("HTTP request body is too large.");
  return { body, contentType: "application/json; charset=utf-8" };
}

function exactOnlyRedact(value:unknown,secrets:ReadonlyArray<string|undefined>=[]):string {
  let text = String(value ?? "");
  for (const secret of secrets) {
    if (typeof secret === "string" && secret) text = text.split(secret).join("[REDACTED]");
  }
  return text;
}

function publicRedact(value:unknown,secrets:ReadonlyArray<string|undefined>=[]):string {
  return exactOnlyRedact(sanitizeWorkflowOutput(String(value ?? "")), secrets);
}

function redactJsonValueExact(value:unknown,secrets:ReadonlyArray<string|undefined>,depth=0):unknown {
  if (depth > 32) return "[TRUNCATED_DEPTH]";
  if (typeof value === "string") return exactOnlyRedact(value, secrets);
  if (Array.isArray(value)) return value.slice(0, 10_000).map((item) => redactJsonValueExact(item, secrets, depth + 1));
  if (value && typeof value === "object") {
    const output:Record<string,unknown> = {};
    for (const [key, item] of Object.entries(value).slice(0, 10_000)) {
      Object.defineProperty(output,exactOnlyRedact(key,secrets),{value:redactJsonValueExact(item,secrets,depth+1),enumerable:true,writable:true,configurable:true});
    }
    return output;
  }
  return value;
}

function redactJsonValuePublic(value:unknown,secrets:ReadonlyArray<string|undefined>,depth=0):unknown {
  if (depth > 32) return "[TRUNCATED_DEPTH]";
  if (typeof value === "string") return publicRedact(value, secrets);
  if (Array.isArray(value)) return value.slice(0, 10_000).map((item) => redactJsonValuePublic(item, secrets, depth + 1));
  if (value && typeof value === "object") {
    const output:Record<string,unknown> = {};
    for (const [key, item] of Object.entries(value).slice(0, 10_000)) {
      // Public output must not lose the parent key context. Keep opaque
      // response references scoped to the same profile for legitimate API
      // chaining, but never expose credential-shaped values to the agent.
      Object.defineProperty(output,publicRedact(key,secrets),{value:isSecretOutputField(key)?"[REDACTED]":redactJsonValuePublic(item,secrets,depth+1),enumerable:true,writable:true,configurable:true});
    }
    return output;
  }
  return value;
}

async function readResponseBody(response:Response,{credential,transientRedactions=[]}:{credential?:string;transientRedactions?:readonly string[]}={}) {
  const publicSecrets = [credential, ...transientRedactions].filter((value) => typeof value === "string" && value);
  const credentialSecrets = typeof credential === "string" && credential ? [credential] : [];
  if (!response?.body || typeof response.body.getReader !== "function") {
    return Object.freeze({ body: null, referenceBody: null, referenceable: false, truncated: false });
  }
  const reader = response.body.getReader();
  const chunks:Buffer[] = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      const remaining = AUTHENTICATED_HTTP_LIMITS.maxResponseBodyBytes - total;
      if (remaining <= 0) {
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }
      if (chunk.length > remaining) {
        chunks.push(chunk.subarray(0, remaining));
        total += remaining;
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(chunk);
      total += chunk.length;
    }
  } finally {
    reader.releaseLock?.();
  }
  if (total === 0) {
    return Object.freeze({ body: null, referenceBody: null, referenceable: false, truncated });
  }
  const text = Buffer.concat(chunks, total).toString("utf8");
  const contentType = response.headers?.get?.("content-type") ?? "";
  if (!truncated && /(?:^|\b|\+)json(?:\b|;|$)/iu.test(contentType)) {
    try {
      const parsed = JSON.parse(text);
      return Object.freeze({
        body: redactJsonValuePublic(parsed, publicSecrets),
        referenceBody: redactJsonValueExact(parsed, credentialSecrets),
        referenceable: true,
        truncated: false,
      });
    } catch {
      // Invalid JSON falls through to bounded text and is not referenceable.
    }
  }
  return Object.freeze({
    body: publicRedact(text, publicSecrets),
    referenceBody: null,
    referenceable: false,
    truncated,
  });
}

function safeResponseHeaders(response:Response,secrets:ReadonlyArray<string|undefined>=[]):Record<string,string> {
  const output:Record<string,string> = {};
  if (!response?.headers || typeof response.headers.entries !== "function") return output;
  for (const [rawName, rawValue] of response.headers.entries()) {
    const name = rawName.toLowerCase();
    if (!SAFE_RESPONSE_HEADERS.has(name)) continue;
    output[name] = publicRedact(rawValue, secrets).slice(0, AUTHENTICATED_HTTP_LIMITS.maxHeaderValueBytes);
  }
  return output;
}

function requestTimeout(inputTimeout:unknown,profileTimeout:number):number {
  if (inputTimeout === undefined || inputTimeout === null) return profileTimeout;
  if (!Number.isInteger(inputTimeout) || (inputTimeout as number) < 1000 || (inputTimeout as number) > profileTimeout) {
    throw new Error(`HTTP request timeout must be 1000-${profileTimeout} ms for this profile.`);
  }
  return inputTimeout as number;
}

// Private transport binding for reviewed MCP endpoints. No agent-facing
// credential retrieval, arbitrary URL, redirect or new credential store.
export async function authenticatedHttpRequest({
  profileId,
  method,
  requestPath,
  path: requestPathAlias,
  query = {},
  headers = {},
  body,
  responseBindings,
  response_bindings: responseBindingsAlias,
  timeoutMs,
  timeout_ms: timeoutMsAlias,
  storePath = defaultAuthenticatedHttpStorePath(),
  fsImpl = fs,
  fetchImpl = globalThis.fetch,
  responseStore = DEFAULT_RESPONSE_REFERENCE_STORE,
  captureResponseReference = true,
}:RequestOptions={} as RequestOptions) {
  if (typeof fetchImpl !== "function") throw new Error("Authenticated HTTP client is unavailable.");
  const id = normalizeProfileId(profileId);
  const store = await readStore({ storePath, fsImpl });
  const profile = store.profiles.find((item) => item.id === id);
  if (!profile) throw new Error(`Unknown authenticated HTTP profile: ${id}`);
  if (!profile.credential) throw new Error(`Authenticated HTTP profile needs a credential: ${id}`);

  const normalizedMethod = typeof method === "string" ? method.toUpperCase() : "";
  if (!profile.allowedMethods.includes(normalizedMethod)) throw new Error(`HTTP method is not allowed by this profile: ${normalizedMethod || method}`);
  const normalizedPath = normalizeAuthenticatedHttpPath(requestPath ?? requestPathAlias, "HTTP request path");
  if (!profile.allowedPathPrefixes.some((prefix) => pathAllowed(normalizedPath, prefix))) {
    throw new Error(`HTTP request path is not allowed by this profile: ${normalizedPath}`);
  }

  const fullPath = profile.basePath === "/"
    ? normalizedPath
    : normalizedPath === "/" ? profile.basePath : `${profile.basePath}${normalizedPath}`;
  const url = new URL(`${profile.origin}${fullPath}`);
  if (url.origin !== profile.origin) throw new Error("Authenticated HTTP request escaped the configured origin.");
  for (const [key, value] of normalizeQuery(query)) url.searchParams.append(key, value);

  const requestHeaders = normalizeRequestHeaders(headers, profile);
  if (normalizedMethod === "GET" && body !== undefined) throw new Error("GET authenticated HTTP requests cannot include a body.");
  const profileTrustIdentity = trustIdentity(profile);
  const resolvedBody = body === undefined
    ? Object.freeze({ value: undefined, redactions: Object.freeze([]) as readonly unknown[], refsResolved: 0 })
    : resolveAuthenticatedHttpResponseReferences(body, {
      profileId: id,
      trustIdentity: profileTrustIdentity,
      responseStore,
    });
  const boundBody = applyAuthenticatedHttpResponseBindings(
    resolvedBody.value,
    responseBindings ?? responseBindingsAlias ?? [],
    {
      profileId: id,
      trustIdentity: profileTrustIdentity,
      responseStore,
    },
  );
  const requestRedactions:readonly string[] = Object.freeze([
    ...new Set([...resolvedBody.redactions, ...boundBody.redactions].filter((value):value is string=>typeof value==="string")),
  ]);
  const serialized = serializeRequestBody(boundBody.value);
  if (serialized.contentType) requestHeaders["content-type"] = serialized.contentType;
  if (profile.auth.type === "bearer") requestHeaders.authorization = `Bearer ${profile.credential}`;
  else requestHeaders[profile.auth.headerName] = profile.credential;

  const effectiveTimeout = requestTimeout(timeoutMs ?? timeoutMsAlias, profile.timeoutMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);
  timer.unref?.();
  const startedAt = Date.now();
  let response;
  try {
    response = await fetchImpl(url, {
      method: normalizedMethod,
      headers: requestHeaders,
      body: serialized.body,
      redirect: "error",
      credentials: "omit",
      signal: controller.signal,
    } as RequestInit);
  } catch (error) {
    if ((error as TypedError)?.name === "AbortError") throw new Error(`Authenticated HTTP request timed out after ${effectiveTimeout} ms.`);
    throw new Error("Authenticated HTTP request failed before a response was received.");
  } finally {
    clearTimeout(timer);
  }

  const responsePayload = await readResponseBody(response, {
    credential: profile.credential,
    transientRedactions: requestRedactions,
  });
  let responseId;
  if (captureResponseReference && responsePayload.referenceable) {
    responseId = responseStore.capture({
      profileId: id,
      trustIdentity: profileTrustIdentity,
      body: responsePayload.referenceBody,
    });
  }
  const responseSecrets:ReadonlyArray<string|undefined> = [profile.credential, ...requestRedactions];
  return Object.freeze({
    ok: Boolean(response.ok),
    status: Number.isInteger(response.status) ? response.status : 0,
    headers: Object.freeze(safeResponseHeaders(response, responseSecrets)),
    body: responsePayload.body,
    truncated: responsePayload.truncated,
    durationMs: Math.max(0, Date.now() - startedAt),
    ...(responseId ? { responseId } : {}),
  });
}
