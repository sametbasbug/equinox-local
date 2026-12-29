import path from "node:path";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { checkProject } from "./lib/factory-tooling.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const JSON_FILES = Object.freeze([
  "package.json",
  "tsconfig.json",
  "tsconfig.runtime.json",
  "tsconfig.desktop.json",
  "tsconfig.tooling.json",
  "tsconfig.browser-extension.json",
  "tsconfig.browser-worker.json",
  "extension/manifest.json",
  "examples/equinox-local-config.example.json",
]);

// Handwritten bootstrap/signing entrypoints and the explicitly generated
// commentary preload are intentionally not tsc sibling outputs.
const NON_TSC_JAVASCRIPT = new Set([
  "desktop/chatgpt-commentary-preload.cjs",
  "src/equinox-local-control-routes.mjs",
  "src/equinox-local-windows-runtime-gate.mjs",
  "scripts/eqlocal.mjs",
  "scripts/install-main-verify.mjs",
  "scripts/install-main-verify-v2.mjs",
  "scripts/install-main-verify-v3.mjs",
  "scripts/install-main-verify-v4.mjs",
  "scripts/install-main-verify-v5.mjs",
  "scripts/install-main-verify-v6.mjs",
  "scripts/release/main-signed-r2-store.mjs",
  "scripts/release/prune-main-r2.mjs",
  "scripts/release/publish-main-signed-release.mjs",
  "scripts/release/sign-main-snapshot-set.mjs",
]);
type PublicCheckOptions = {rootDir?: string; spawnSyncImpl?: NonNullable<Parameters<typeof checkProject>[0]>["spawnSyncImpl"]; shellCommand?: string | undefined};
export async function checkPublicProject({ rootDir = root, spawnSyncImpl, shellCommand }: PublicCheckOptions = {}) {
  const report = await checkProject({
    rootDir,
    recursiveDirectories: ["src", "scripts", "extension", "desktop"],
    jsonFiles: JSON_FILES,
    spawnSyncImpl,
    shellCommand,
  });
  if (report.exitCode !== 0) return report;
  for (const file of report.javascriptFiles) {
    if (NON_TSC_JAVASCRIPT.has(file.split(path.sep).join("/"))) continue;
    const source = file.replace(/\.([mc]?)js$/u, ".$1ts");
    if (!await fs.stat(path.join(rootDir, source)).then(stat => stat.isFile()).catch(() => false)) {
      throw new Error(`Orphan JavaScript output: ${file}; expected ${source} or an explicit handwritten entrypoint.`);
    }
  }
  return report;
}

export function parseCheckShellCommand(argv = process.argv.slice(2)) {
  const options = argv.filter((value) => value.startsWith("--shell-command="));
  if (options.length > 1) throw new Error("Only one --shell-command option is allowed.");
  if (options.length === 0) return undefined;
  const shellCommand = options[0]!.slice("--shell-command=".length);
  if (!shellCommand || !path.isAbsolute(shellCommand)) throw new Error("--shell-command must be an absolute path.");
  return shellCommand;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = await checkPublicProject({ shellCommand: parseCheckShellCommand() });
  if (report.exitCode !== 0) process.exit(report.exitCode);
  console.log(`Checked ${report.javascriptFiles.length} JavaScript modules and ${report.shellFiles.length} shell scripts.`);
}
