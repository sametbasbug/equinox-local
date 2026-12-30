import fs from "node:fs/promises";
import path from "node:path";

function packageDirectory(relative: string): string | null {
  const parts = relative.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return null;
  if (parts.includes(".bin")) return null;
  const lastNodeModules = parts.lastIndexOf("node_modules");
  const first = lastNodeModules < 0 ? 0 : lastNodeModules + 1;
  const name = parts[first];
  if (!name || name.startsWith(".") || name === "node_modules") return null;
  const packageEnd = name.startsWith("@") ? first + 2 : first + 1;
  if (name.startsWith("@") && !parts[first + 1]) return null;
  return parts.slice(0, packageEnd).join("/");
}

/**
 * Only production packages from the exact npm lockfile may enter a signed
 * Main release. Development tools such as TypeScript must not be shipped.
 * This deliberately operates on an already-installed, target-native tree:
 * native prebuilds for the actual target survive unchanged; no npm install is run in staging.
 */
type LockPackage = { dev?: boolean; version?: string; dependencies?: Record<string, string> };
type Lockfile = { lockfileVersion?: number; packages?: Record<string, LockPackage | null> };

const REVIEWED_TARGETS = new Set(["darwin-arm64", "darwin-x64", "win32-arm64", "win32-x64"]);
const PTY_PREBUILD_TARGETS = new Set([...REVIEWED_TARGETS, "linux-arm64", "linux-x64"]);
const REVIEWED_PACKAGE_VERSIONS = { "node-pty": "1.2.0-beta.19", "pdfjs-dist": "6.5.438" } as const;

/** Package-specific pruning is an exact-version admission rule, not a
 * generic extension/directory blacklist. Unknown dependency versions or
 * unreviewed targets retain the complete production package. */
function includeReviewedPackagePath(packageRoot: string, version: string | undefined, relative: string, target: string): boolean {
  if (!REVIEWED_TARGETS.has(target)) return true;
  if (packageRoot === "node-pty" && version === REVIEWED_PACKAGE_VERSIONS["node-pty"]) {
    const [directory, platformOrVariant, archOrFile, file] = relative.split("/");
    // The pinned runtime's loadNativeModule selects prebuilds/<platform>-<arch>
    // after build/Release and build/Debug. Preserve those fallback builds.
    if (directory === "prebuilds" && platformOrVariant && PTY_PREBUILD_TARGETS.has(platformOrVariant)) {
      if (platformOrVariant !== target) return false;
      if (archOrFile === "conpty.pdb" || archOrFile === "conpty_console_list.pdb") return false;
    }
    // These are source inputs for node-pty's install script; the selected
    // runtime DLL and OpenConsole.exe are embedded under its prebuild.
    // Keep the selected Windows source pair too, and all other notices/code.
    if (directory === "third_party" && platformOrVariant === "conpty" && archOrFile === "1.25.260303002" &&
        (file === "win10-x64" || file === "win10-arm64") && file !== target.replace("win32-", "win10-")) return false;
  }
  if (packageRoot === "pdfjs-dist" && version === REVIEWED_PACKAGE_VERSIONS["pdfjs-dist"]) {
    // EL imports legacy/build/pdf.mjs and its default pdf.worker.mjs only.
    // Keep their source maps for diagnostics, package types and all shared
    // font/CMap/ICC/WASM/decoder data and associated license files.
    if (relative === "build" || relative.startsWith("build/") ||
        relative === "web" || relative.startsWith("web/") ||
        relative === "legacy/web" || relative.startsWith("legacy/web/")) return false;
    if (/^legacy\/build\/pdf(?:\.worker)?\.min\.mjs$/u.test(relative) ||
        /^legacy\/build\/pdf\.(?:renderer|sandbox)(?:\.min)?\.mjs(?:\.map)?$/u.test(relative)) return false;
  }
  return true;
}

export function createProductionNodeModulesFilter(value: unknown, { target = `${process.platform}-${process.arch}` } = {}): (relative: string) => boolean {
  const lock = value as Lockfile | null | undefined;
  if (lock?.lockfileVersion !== 3 || !lock.packages || typeof lock.packages !== "object" ||
      !lock.packages[""] || typeof lock.packages[""] !== "object") {
    throw new Error("Managed production dependency lockfile must use npm lockfile v3.");
  }
  const included = new Set<string>();
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (key === "") continue;
    if (!key.startsWith("node_modules/") || !entry || typeof entry !== "object") {
      throw new Error("Managed production dependency lockfile contains an invalid package entry.");
    }
    const relative = key.slice("node_modules/".length);
    if (!relative || relative.includes("\\") || !packageDirectory(relative) ||
        packageDirectory(relative) !== relative) {
      throw new Error("Managed production dependency lockfile contains an unsafe package path.");
    }
    if (entry.dev !== true) included.add(relative);
  }
  // File-tree filtering runs for each entry: precompute package ancestors once.
  const ancestors = new Set<string>();
  for (const name of included) {
    const parts = name.split("/");
    for (let index = 1; index < parts.length; index += 1) {
      ancestors.add(parts.slice(0, index).join("/"));
    }
  }
  const declared = lock.packages[""].dependencies;
  if (!declared || typeof declared !== "object") throw new Error("Managed production root dependencies are missing.");
  for (const dependency of Object.keys(declared)) {
    if (!included.has(dependency)) {
      throw new Error(`Managed production dependency is missing from the admitted lockfile: ${dependency}`);
    }
  }
  return (relative: string) => {
    if (relative === "") return true;
    if (typeof relative !== "string" || path.isAbsolute(relative)) return false;
    const normalized = relative.replaceAll("\\", "/");
    if (normalized.split("/").some((part) => !part || part === "." || part === ".." || part === ".bin")) return false;
    if (ancestors.has(normalized)) return true; // scoped or nested package ancestors
    const packageRoot = packageDirectory(normalized);
    return packageRoot !== null && included.has(packageRoot) &&
      includeReviewedPackagePath(packageRoot, lock.packages![`node_modules/${packageRoot}`]?.version,
        normalized.slice(packageRoot.length + 1), target);
  };
}

export async function productionNodeModulesFilter(rootDir: string, { fsImpl = fs, target = `${process.platform}-${process.arch}` } = {}) {
  const lock = JSON.parse(await fsImpl.readFile(path.join(rootDir, "package-lock.json"), "utf8"));
  const filter = createProductionNodeModulesFilter(lock, { target });
  if (REVIEWED_TARGETS.has(target)) {
    // Do not apply a version-reviewed payload rule to a stale installed tree.
    // The ordinary package build is already npm ci from this exact lockfile.
    for (const [name, version] of Object.entries(REVIEWED_PACKAGE_VERSIONS)) {
      if (lock.packages?.[`node_modules/${name}`]?.version !== version) continue;
      const installed = JSON.parse(await fsImpl.readFile(path.join(rootDir, "node_modules", name, "package.json"), "utf8"));
      if (installed.name !== name || installed.version !== version)
        throw new Error(`Managed production package does not match the reviewed lockfile: ${name}`);
    }
  }
  // This validator shares the exact admitted lock and target with the
  // filter. Never silently publish a native build with another architecture's
  // prebuild or missing parser/worker, even if its file-tree copy succeeded.
  return Object.assign(filter, {
    async assertStaged(destination: string): Promise<void> {
      if (!REVIEWED_TARGETS.has(target)) return;
      const required: string[] = [];
      if (lock.packages?.["node_modules/node-pty"]?.version === REVIEWED_PACKAGE_VERSIONS["node-pty"]) {
        const prefix = `node-pty/prebuilds/${target}/`;
        const native = target.startsWith("win32-")
          ? ["conpty.node", "conpty_console_list.node", "conpty/conpty.dll", "conpty/OpenConsole.exe"]
          : ["pty.node", "spawn-helper"];
        required.push(...native.map(file => prefix + file), "node-pty/LICENSE");
      }
      if (lock.packages?.["node_modules/pdfjs-dist"]?.version === REVIEWED_PACKAGE_VERSIONS["pdfjs-dist"]) {
        required.push("pdfjs-dist/legacy/build/pdf.mjs", "pdfjs-dist/legacy/build/pdf.worker.mjs", "pdfjs-dist/LICENSE");
      }
      for (const relative of required) {
        const stat = await fsImpl.lstat(path.join(destination, relative)).catch(() => null);
        if (!stat?.isFile() || stat.isSymbolicLink() || stat.size <= 0)
          throw new Error(`Managed production dependency payload is incomplete for ${target}: ${relative}`);
      }
    },
  });
}
