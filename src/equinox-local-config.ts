import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

type ConfigObject = Record<string, unknown>;
type ProjectDefinition = Readonly<{ name: string; root: string; worktrees: boolean; relatedFolders?:readonly string[] }>;
type FileRootDefinition = Readonly<{ name: string; root: string; access: "read-only" }>;

type ValidatedConfig = Readonly<{
  version: typeof EQUINOX_LOCAL_CONFIG_VERSION;
  defaultProject: string;
  runtime: Readonly<{ workspaceProject: string; downloadsRoot: string }>;
  projects: Readonly<Record<string, ProjectDefinition>>;
  fileRoots: Readonly<Record<string, FileRootDefinition>>;
  agentAccess: Readonly<{ files: "selected" | "full"; terminal: boolean; desktop: boolean; browser: boolean }>;
  controlCenter: Readonly<{ enabled: boolean }>;
}>;

type ConfigHostOptions = {
  platform?: string;
  arch?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
};

function hasErrorCode(error: unknown, code: string): boolean {
  return error !== null && typeof error === "object" && "code" in error && error.code === code;
}


import {
  readBoundedNormalFile,
  SAFE_FILE_ERROR_CODES,
} from "./equinox-local-safe-file.js";
import { equinoxLocalPlatformPaths } from "./equinox-local-platform.js";

export const EQUINOX_LOCAL_CONFIG_VERSION = 1;
export const MAX_CONFIG_BYTES = 256 * 1024;
export const MAX_CONFIG_PROJECTS = 64;
export const MAX_CONFIG_FILE_ROOTS = 64;
export const CONFIG_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/u;
export const EQUINOX_LOCAL_CONFIG_ERROR_CODES = Object.freeze({
  revisionConflict: "EQUINOX_LOCAL_CONFIG_REVISION_CONFLICT",
});

function assertPlainObject(value: unknown, label: string): ConfigObject {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error(`${label} bir JSON nesnesi olmalı.`);
  }
  return value as ConfigObject;
}

function assertSafeText(value: unknown, label: string, { min = 1, max = 120 }: { min?: number; max?: number } = {}): string {
  if (typeof value !== "string") {
    throw new Error(`${label} metin olmalı.`);
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max || /[\u0000-\u001f\u007f]/u.test(trimmed)) {
    throw new Error(`${label} ${min}-${max} karakterlik kontrol-karaktersiz metin olmalı.`);
  }
  return trimmed;
}

function normalizeId(value: unknown, label: string): string {
  const id = assertSafeText(value, label, { min: 1, max: 64 });
  if (!CONFIG_ID_PATTERN.test(id)) {
    throw new Error(`${label} küçük harf, sayı, nokta, alt çizgi veya tire içeren güvenli bir kimlik olmalı.`);
  }
  return id;
}

function normalizeOptionalBoolean(value: unknown, label: string, defaultValue = true): boolean {
  if (value === undefined) return defaultValue;
  if (typeof value !== "boolean") {
    throw new Error(`${label} true veya false olmalı.`);
  }
  return value;
}

function normalizeAbsoluteRoot(value: unknown, label: string): string {
  const root = assertSafeText(value, label, { min: 1, max: 1024 });
  if (!path.isAbsolute(root)) {
    throw new Error(`${label} mutlak bir dosya yolu olmalı.`);
  }
  const normalized = path.normalize(root);
  if (normalized === path.parse(normalized).root) {
    throw new Error(`${label} doğrudan dosya sistemi kökü olamaz.`);
  }
  return normalized.endsWith(path.sep) ? normalized.slice(0,-1) : normalized;
}

function sortedObject<T>(entries: Array<[string, T]>): Record<string, T> {
  return Object.fromEntries([...entries].sort(([left], [right]) => left.localeCompare(right)));
}

function normalizeProjects(rawProjects: unknown): Record<string, ProjectDefinition> {
  const source = assertPlainObject(rawProjects, "projects");
  const entries = Object.entries(source);
  if (entries.length < 1 || entries.length > MAX_CONFIG_PROJECTS) {
    throw new Error(`projects 1-${MAX_CONFIG_PROJECTS} kayıt içermeli.`);
  }

  return sortedObject(entries.map(([rawId, rawDefinition]) => {
    const id = normalizeId(rawId, "Proje kimliği");
    const definition = assertPlainObject(rawDefinition, `projects.${id}`);
    const allowedKeys = new Set(["name", "root", "worktrees", "relatedFolders"]);
    for (const key of Object.keys(definition)) {
      if (!allowedKeys.has(key)) {
        throw new Error(`projects.${id}.${key} desteklenmiyor.`);
      }
    }
    const related=definition.relatedFolders===undefined?[]:definition.relatedFolders;
    if(!Array.isArray(related)||related.length>12)throw new Error("A project may link at most 12 related authorized folders.");
    const relatedIds=related.map(value=>normalizeId(value,"Related folder ID"));
    if(new Set(relatedIds).size!==relatedIds.length)throw new Error("Related folder IDs must be unique.");
    return [id, Object.freeze({
      ...(relatedIds.length?{relatedFolders:Object.freeze(relatedIds.sort())}:{}),
      name: assertSafeText(definition.name, `projects.${id}.name`, { min: 1, max: 100 }),
      root: normalizeAbsoluteRoot(definition.root, `projects.${id}.root`),
      worktrees: definition.worktrees === undefined ? true : Boolean(definition.worktrees),
    })];
  }));
}

function normalizeFileRoots(rawFileRoots: unknown = {}): Record<string, FileRootDefinition> {
  const source = assertPlainObject(rawFileRoots, "fileRoots");
  const entries = Object.entries(source);
  if (entries.length > MAX_CONFIG_FILE_ROOTS) {
    throw new Error(`fileRoots en fazla ${MAX_CONFIG_FILE_ROOTS} kayıt içerebilir.`);
  }

  return sortedObject(entries.map(([rawId, rawDefinition]) => {
    const id = normalizeId(rawId, "Dosya kökü kimliği");
    const definition = assertPlainObject(rawDefinition, `fileRoots.${id}`);
    const allowedKeys = new Set(["name", "root", "access"]);
    for (const key of Object.keys(definition)) {
      if (!allowedKeys.has(key)) {
        throw new Error(`fileRoots.${id}.${key} desteklenmiyor.`);
      }
    }
    const access = definition.access ?? "read-only";
    if (access !== "read-only") {
      throw new Error(`fileRoots.${id}.access V1'de yalnız read-only olabilir.`);
    }
    return [id, Object.freeze({
      name: assertSafeText(definition.name, `fileRoots.${id}.name`, { min: 1, max: 100 }),
      root: normalizeAbsoluteRoot(definition.root, `fileRoots.${id}.root`),
      access,
    })];
  }));
}

function assertUniqueConfiguredRoots(projects: Record<string, ProjectDefinition>, fileRoots: Record<string, FileRootDefinition>) {
  const seen = new Map<string, {kind: string; id: string}>();
  for (const [kind, definitions] of [["project", projects], ["fileRoot", fileRoots]] as const) {
    for (const [id, definition] of Object.entries(definitions)) {
      const key = process.platform === "darwin" || process.platform === "win32" ? definition.root.toLowerCase() : definition.root;
      const existing = seen.get(key);
      if (existing) {
        throw new Error(`Aynı klasör iki kez tanımlanamaz: ${existing.kind}.${existing.id} ve ${kind}.${id}`);
      }
      seen.set(key, { kind, id });
    }
  }
}

export function validateEquinoxLocalConfig(rawConfig: unknown): ValidatedConfig {
  const raw = assertPlainObject(rawConfig, "Equinox Local config");
  const allowedTopLevel = new Set(["version", "defaultProject", "runtime", "projects", "fileRoots", "agentAccess", "controlCenter"]);
  for (const key of Object.keys(raw)) {
    if (!allowedTopLevel.has(key)) {
      throw new Error(`Config alanı desteklenmiyor: ${key}`);
    }
  }

  if (raw.version !== EQUINOX_LOCAL_CONFIG_VERSION) {
    throw new Error(`Desteklenmeyen config sürümü: ${raw.version}. Beklenen: ${EQUINOX_LOCAL_CONFIG_VERSION}.`);
  }

  const projects = normalizeProjects(raw.projects);
  const fileRoots = normalizeFileRoots(raw.fileRoots ?? {});
  for (const id of Object.keys(fileRoots)) {
    if (Object.hasOwn(projects, id)) {
      throw new Error(`Proje ve dosya kökü kimlikleri çakışamaz: ${id}`);
    }
  }
  assertUniqueConfiguredRoots(projects, fileRoots);

  const defaultProject = normalizeId(raw.defaultProject, "defaultProject");
  if (!Object.hasOwn(projects, defaultProject)) {
    throw new Error(`defaultProject tanımlı bir projeyi göstermeli: ${defaultProject}`);
  }

  const runtimeRaw = assertPlainObject(raw.runtime, "runtime");
  const runtimeKeys = new Set(["workspaceProject", "downloadsRoot"]);
  for (const key of Object.keys(runtimeRaw)) {
    if (!runtimeKeys.has(key)) {
      throw new Error(`runtime.${key} desteklenmiyor.`);
    }
  }
  const workspaceProject = normalizeId(runtimeRaw.workspaceProject, "runtime.workspaceProject");
  if (!Object.hasOwn(projects, workspaceProject)) {
    throw new Error(`runtime.workspaceProject tanımlı bir projeyi göstermeli: ${workspaceProject}`);
  }
  const downloadsRoot = normalizeId(runtimeRaw.downloadsRoot, "runtime.downloadsRoot");
  if (!Object.hasOwn(fileRoots, downloadsRoot)) {
    throw new Error(`runtime.downloadsRoot tanımlı bir read-only fileRoots kaydını göstermeli: ${downloadsRoot}`);
  }

  const accessRaw = raw.agentAccess === undefined
    ? {}
    : assertPlainObject(raw.agentAccess, "agentAccess");
  const accessKeys = new Set(["files", "terminal", "desktop", "browser"]);
  for (const key of Object.keys(accessRaw)) {
    if (!accessKeys.has(key)) {
      throw new Error(`agentAccess.${key} desteklenmiyor.`);
    }
  }
  // Legacy configs predate agentAccess and keep their original selected-root
  // file behavior. Fresh installs explicitly seed full access below.
  const fileAccess = accessRaw.files ?? "selected";
  if (fileAccess !== "selected" && fileAccess !== "full") {
    throw new Error("agentAccess.files yalnız selected veya full olabilir.");
  }
  const agentAccess = Object.freeze({
    files: fileAccess,
    terminal: normalizeOptionalBoolean(accessRaw.terminal, "agentAccess.terminal"),
    desktop: normalizeOptionalBoolean(accessRaw.desktop, "agentAccess.desktop"),
    browser: normalizeOptionalBoolean(accessRaw.browser, "agentAccess.browser"),
  });

  const controlRaw = raw.controlCenter === undefined
    ? {}
    : assertPlainObject(raw.controlCenter, "controlCenter");
  const controlKeys = new Set(["enabled", "port", "localProviderUsage"]);
  for (const key of Object.keys(controlRaw)) {
    if (!controlKeys.has(key)) {
      throw new Error(`controlCenter.${key} desteklenmiyor.`);
    }
  }
  const enabled = controlRaw.enabled === undefined ? true : Boolean(controlRaw.enabled);
  // Accept the retired usage flag for older settings, but never activate or persist it.
  normalizeOptionalBoolean(controlRaw.localProviderUsage, "controlCenter.localProviderUsage", false);
  // Previous HTTP-based installations may still have this key on disk.
  // Admit only its previous validated range, but never expose or persist it
  // in a new Electron-only config. The current runtime opens no TCP port.
  if (controlRaw.port !== undefined &&
      (typeof controlRaw.port !== "number" || !Number.isInteger(controlRaw.port) ||
       controlRaw.port < 1024 || controlRaw.port > 65535)) {
    throw new Error("Legacy controlCenter.port must be an integer between 1024 and 65535.");
  }

  return Object.freeze({
    version: EQUINOX_LOCAL_CONFIG_VERSION,
    defaultProject,
    runtime: Object.freeze({ workspaceProject, downloadsRoot }),
    projects: Object.freeze(projects),
    fileRoots: Object.freeze(fileRoots),
    agentAccess,
    controlCenter: Object.freeze({ enabled }),
  });
}

export function serializeEquinoxLocalConfig(config: unknown): string {
  const normalized = validateEquinoxLocalConfig(config);
  return `${JSON.stringify(normalized, null, 2)}\n`;
}

export function equinoxLocalConfigRevision(config: unknown): string {
  return createHash("sha256").update(serializeEquinoxLocalConfig(config), "utf8").digest("hex");
}

export function defaultEquinoxLocalConfigPath(homeDir = os.homedir(), { platform = process.platform, arch = process.arch, env = process.env }: ConfigHostOptions = {}): string {
  return equinoxLocalPlatformPaths({ platform, arch, homeDir, env }).configPath;
}

async function readConfigFile(configPath: string): Promise<ValidatedConfig> {
  let text: string;
  try {
    ({ data: text } = await readBoundedNormalFile(configPath, {
      minBytes: 1,
      maxBytes: MAX_CONFIG_BYTES,
      encoding: "utf8",
      label: "Equinox Local config",
    }));
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      throw new Error(`Equinox Local config bulunamadı: ${configPath}`);
    }
    if (hasErrorCode(error, SAFE_FILE_ERROR_CODES.notNormal)) {
      throw new Error("Equinox Local config normal ve symlink olmayan bir dosya olmalı.");
    }
    if (
      hasErrorCode(error, SAFE_FILE_ERROR_CODES.tooSmall) ||
      hasErrorCode(error, SAFE_FILE_ERROR_CODES.tooLarge)
    ) {
      throw new Error(`Equinox Local config 1-${MAX_CONFIG_BYTES} bayt arasında olmalı.`);
    }
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Equinox Local config geçerli JSON değil: ${error instanceof Error ? error.message : String(error)}`);
  }
  return validateEquinoxLocalConfig(parsed);
}

export function createEquinoxLocalConfigManager({
  platform = process.platform,
  arch = process.arch,
  env = process.env,
  homeDir = os.homedir(),
  configPath = env.EQUINOX_LOCAL_CONFIG_PATH || defaultEquinoxLocalConfigPath(homeDir, { platform, arch, env }),
}: ConfigHostOptions & { configPath?: unknown } = {}) {
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  if (typeof configPath !== "string" || !pathApi.isAbsolute(configPath)) {
    throw new Error("EQUINOX_LOCAL_CONFIG_PATH mutlak bir yol olmalı.");
  }

  const state: {
    configPath: string;
    config: ValidatedConfig | null;
    revision: string | null;
    persistedConfig: ValidatedConfig | null;
    persistedRevision: string | null;
    loadedAt: string | null;
  } = {
    configPath: pathApi.normalize(configPath),
    config: null,
    revision: null,
    persistedConfig: null,
    persistedRevision: null,
    loadedAt: null,
  };
  let replaceTail = Promise.resolve();

  const initialize = async () => {
    const config = await readConfigFile(state.configPath);
    state.config = config;
    state.revision = equinoxLocalConfigRevision(config);
    state.persistedConfig = config;
    state.persistedRevision = state.revision;
    state.loadedAt = new Date().toISOString();
    return snapshot();
  };

  const requireConfig = () => {
    if (!state.config) {
      throw new Error("Equinox Local config manager henüz initialize edilmedi.");
    }
    return state.config;
  };

  const snapshot = () => {
    const config = requireConfig();
    return Object.freeze({
      configPath: state.configPath,
      revision: state.revision,
      loadedAt: state.loadedAt,
      config,
    });
  };

  const persistReplacement = async (nextConfig: unknown, { expectedRevision }: { expectedRevision?: unknown } = {}) => {
    const normalized = validateEquinoxLocalConfig(nextConfig);
    if (typeof expectedRevision !== "string" || !/^[a-f0-9]{64}$/u.test(expectedRevision)) {
      throw new Error("Config güncellemesi için 64 karakterlik expectedRevision zorunludur.");
    }

    const currentOnDisk = await readConfigFile(state.configPath);
    const currentRevision = equinoxLocalConfigRevision(currentOnDisk);
    if (currentRevision !== expectedRevision || currentRevision !== state.persistedRevision) {
      throw Object.assign(
        new Error("Config revision guard eşleşmedi; config başka bir işlem tarafından değiştirilmiş olabilir."),
        { code: EQUINOX_LOCAL_CONFIG_ERROR_CODES.revisionConflict },
      );
    }

    const parent = path.dirname(state.configPath);
    await fs.mkdir(parent, { recursive: true, mode: 0o700 });
    await fs.chmod(parent, 0o700).catch(() => {});
    const tempPath = path.join(parent, `.config.${process.pid}.${randomUUID()}.tmp`);
    const serialized = serializeEquinoxLocalConfig(normalized);
    try {
      await fs.writeFile(tempPath, serialized, { flag: "wx", mode: 0o600 });
      const existing = await fs.lstat(state.configPath);
      if (!existing.isFile() || existing.isSymbolicLink()) {
        throw new Error("Mevcut config güvenli normal dosya değil.");
      }
      await fs.rename(tempPath, state.configPath);
      await fs.chmod(state.configPath, 0o600).catch(() => {});
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => {});
      throw error;
    }

    const persistedRevision = equinoxLocalConfigRevision(normalized);
    const previousRevision = state.persistedRevision;
    state.persistedConfig = normalized;
    state.persistedRevision = persistedRevision;
    return Object.freeze({
      configPath: state.configPath,
      previousRevision,
      persistedRevision,
      restartRequired: true,
      config: normalized,
    });
  };

  function queueWrite<T>(write: () => Promise<T>): Promise<T> {
    const task = replaceTail.then(write);
    replaceTail = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  const replacePersisted = (nextConfig: unknown, options: { expectedRevision?: unknown } = {}) =>
    queueWrite(() => persistReplacement(nextConfig, options));

  return Object.freeze({
    initialize,
    snapshot,
    persistedSnapshot: () => { requireConfig(); return Object.freeze({configPath:state.configPath,revision:state.persistedRevision,loadedAt:state.loadedAt,config:state.persistedConfig!}); },
    replacePersisted,
    get configPath() { return state.configPath; },
    get config() { return requireConfig(); },
    get revision() { requireConfig(); return state.revision; },
    get defaultProjectId() { return requireConfig().defaultProject; },
    get workspaceProjectId() { return requireConfig().runtime.workspaceProject; },
    get downloadsRootId() { return requireConfig().runtime.downloadsRoot; },
    get controlCenter() { return requireConfig().controlCenter; },
    getProjectDefinitions() { return requireConfig().projects; },
    getFileRootDefinitions() {
      const config = requireConfig();
      return Object.freeze({ ...config.projects, ...config.fileRoots });
    },
  });
}

export const __test = Object.freeze({
  assertPlainObject,
  normalizeId,
  normalizeAbsoluteRoot,
  readConfigFile,
});
