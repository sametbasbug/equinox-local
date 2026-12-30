import path from "node:path";

import { equinoxLocalPlatformPaths } from "./equinox-local-platform.js";
import { isPathInside } from "./worktree-utils.js";

type Platform = string;
type AgentPathApi = typeof path.posix;
type AgentPathOptions = Readonly<{
  platform?:Platform;
  arch?:string;
  env?:Readonly<Record<string, unknown>>;
  includeAncestors?:boolean;
}>;

const BLOCKED_FILENAMES = new Set([
  ".git",
  ".npmrc",
  ".netrc",
  "auth-profiles.json",
  "credentials.json",
  "secrets.json",
  "service-account.json",
  "id_rsa",
  "id_ed25519",
  "id_dsa",
  "id_ecdsa",
  "id_ecdsa_sk",
  "id_ed25519_sk",
  ".pypirc",
  ".pgpass",
  ".my.cnf",
  ".htpasswd",
]);

const BLOCKED_EXTENSIONS = new Set([
  ".pem",
  ".key",
  ".p12",
  ".pfx",
  ".jks",
  ".kdbx",
  ".ppk",
]);

const AGENT_PROTECTED_HOME_RELATIVE_ROOTS = Object.freeze([
  ".ssh",
  ".gnupg",
  ".aws",
  ".azure",
  ".kube",
  ".docker",
  ".config/gh",
  ".config/gcloud",
  ".config/op",
  ".cargo/credentials",
  ".cargo/credentials.toml",
  ".gem/credentials",
  ".gemini/oauth_creds.json",
  ".gemini/mcp-oauth-tokens.json",
  ".codex/auth.json",
  ".codex/credentials.json",
  ".openclaw/credentials",
  ".openclaw/service-env",
  ".openclaw/identity",
  ".openclaw/devices",
  ".claude/.credentials.json",
  ".claude/session-env",
  ".claude/shell-snapshots",
  ".claude/credentials.json",
]);

const DARWIN_PROTECTED_HOME_RELATIVE_ROOTS = Object.freeze([
  "Library/Keychains",
  "Library/Cookies",
  "Library/Safari",
  "Library/Application Support/Equinox Local Developer",
  "Library/Application Support/Google/Chrome",
  "Library/Application Support/Chromium",
  "Library/Application Support/Microsoft Edge",
  "Library/Application Support/BraveSoftware/Brave-Browser",
]);

const WINDOWS_BROWSER_LOCALAPPDATA_RELATIVE_ROOTS = Object.freeze([
  ["Google", "Chrome", "User Data"],
  ["Chromium", "User Data"],
  ["Microsoft", "Edge", "User Data"],
  ["BraveSoftware", "Brave-Browser", "User Data"],
]);

const SECRET_LIKE_DOTFILE_SUFFIX = /(?:^|[-_.])(?:key|token|secret|credentials?)$/u;
const PUBLIC_KEY_DOTFILE_SUFFIX = /(?:^|[-_.])public[-_]?key$/u;

function pathApiFor(platform:Platform):AgentPathApi {
  return platform === "win32" ? path.win32 : path.posix;
}

function pathComparisonKey(value:string,platform:Platform,pathApi:AgentPathApi):string {
  const normalized = pathApi.normalize(value);
  return platform === "darwin" || platform === "win32" ? normalized.toLowerCase() : normalized;
}

function isInsideComparisonRoot(rootPath:string,targetPath:string,platform:Platform,pathApi:AgentPathApi):boolean {
  const root = pathComparisonKey(rootPath, platform, pathApi);
  const target = pathComparisonKey(targetPath, platform, pathApi);
  const relative = pathApi.relative(root, target);
  return relative === "" || (
    relative !== ".." &&
    !relative.startsWith(`..${pathApi.sep}`) &&
    !pathApi.isAbsolute(relative)
  );
}

function protectedRootsForPlatform(homeDir:string,{platform,arch,env}:Required<Omit<AgentPathOptions,"includeAncestors">>):string[] {
  const pathApi = pathApiFor(platform);
  const roots = AGENT_PROTECTED_HOME_RELATIVE_ROOTS.map((relativePath) =>
    pathApi.resolve(homeDir, relativePath),
  );

  if (platform === "darwin") {
    const layout = equinoxLocalPlatformPaths({ platform, arch, homeDir, env });
    roots.push(layout.appDataRoot);
    roots.push(...DARWIN_PROTECTED_HOME_RELATIVE_ROOTS.map((relativePath) =>
      path.posix.resolve(homeDir, relativePath),
    ));
    return roots;
  }

  if (platform === "win32") {
    const layout = equinoxLocalPlatformPaths({ platform, arch, homeDir, env });
    roots.push(layout.appDataRoot);
    roots.push(path.win32.resolve(homeDir,"AppData/Roaming/Microsoft/Protect"),path.win32.resolve(homeDir,"AppData/Roaming/Microsoft/Credentials"));
    const localAppData = path.win32.dirname(layout.appDataRoot);
    roots.push(...WINDOWS_BROWSER_LOCALAPPDATA_RELATIVE_ROOTS.map((segments) =>
      path.win32.join(localAppData, ...segments),
    ));
  }

  return roots;
}

// Validate the actual Windows path spelling before normalization or I/O.
// A drive or UNC root is parsed separately; colons in every other segment
// are NTFS stream/drive-relative aliases, not normal filenames.
export function hasUnsafeWindowsPathSegment(value:string,platform:string=process.platform):boolean {
  if(platform!=="win32")return false;
  const spelling=value.replaceAll("/","\\");
  const root=path.win32.parse(spelling).root;
  if(root.startsWith("\\\\?\\")||root.startsWith("\\\\.\\"))return true;
  if(root==="\\"||(root&&!path.win32.isAbsolute(value)))return true;
  const segments=(root.startsWith("\\\\")?spelling:spelling.slice(root.length)).split(/\\/u).filter(Boolean);
  return segments.some(segment=>segment!=="."&&segment!==".."&&(/[<>:"|?*\u0000-\u001f]/u.test(segment)||/[ .]$/u.test(segment)||/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(?:[ .]|$)/iu.test(segment)));
}

export function isSensitiveAgentName(name:unknown):boolean {
  const lowerName = String(name ?? "").toLowerCase();
  const dotfileBody = lowerName.startsWith(".") ? lowerName.slice(1) : "";
  const secretLikeDotfile =
    dotfileBody.length > 0 &&
    SECRET_LIKE_DOTFILE_SUFFIX.test(dotfileBody) &&
    !PUBLIC_KEY_DOTFILE_SUFFIX.test(dotfileBody);

  return (
    lowerName === ".env" ||
    lowerName.startsWith(".env.") ||
    BLOCKED_FILENAMES.has(lowerName) ||
    BLOCKED_EXTENSIONS.has(path.extname(lowerName)) ||
    secretLikeDotfile
  );
}

export function createProtectedAgentPathChecker(
  homeDir:unknown,
  { platform = process.platform, arch = process.arch, env = process.env,includeAncestors=false }:AgentPathOptions = {},
): (absolutePath:unknown)=>boolean {
  const pathApi = pathApiFor(platform);
  if (typeof homeDir !== "string" || !pathApi.isAbsolute(homeDir) || hasUnsafeWindowsPathSegment(homeDir,platform)) {
    return () => true;
  }

  const protectedRoots = protectedRootsForPlatform(homeDir, { platform, arch, env });

  return (absolutePath:unknown) => {
    if (typeof absolutePath !== "string" || !pathApi.isAbsolute(absolutePath)) {
      return true;
    }
    if(hasUnsafeWindowsPathSegment(absolutePath,platform))return true;
    return protectedRoots.some((root) =>
      isInsideComparisonRoot(root, absolutePath, platform, pathApi)||(includeAncestors&&isInsideComparisonRoot(absolutePath,root,platform,pathApi)),
    );
  };
}

// Callers must already have resolved and screened the candidate itself. One
// accessible configured root is sufficient; unavailable or malformed root
// entries must never broaden ordinary Selected Agent Access containment.
export async function isInsideConfiguredAgentRoots(target:string,ids:readonly string[]|undefined,resolveRoot:((id:string)=>Promise<Readonly<{rootRealPath:string}>>)|undefined):Promise<boolean>{
  if(!path.isAbsolute(target)||!resolveRoot)return false;
  for(const id of ids??[]){
    try{
      const {rootRealPath}=await resolveRoot(id);
      if(typeof rootRealPath==="string"&&path.isAbsolute(rootRealPath)&&isPathInside(rootRealPath,target))return true;
    }catch{/* Unavailable configured roots do not broaden access. */}
  }
  return false;
}
