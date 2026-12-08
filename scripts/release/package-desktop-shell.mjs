import { packager } from "@electron/packager";
import { execFile as execFileCallback } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { EQUINOX_LOCAL_VERSION } from "../../src/equinox-local-version.js";
import { createIcns, nativePermissionIdentityInfoPlist, nativePermissionDesignatedRequirementSource } from "../../src/equinox-local-native-app-host.js";
import { buildEquinoxLocalProcessSessionHelper, buildEquinoxLocalWindowCaptureHelper } from "../../src/equinox-local-native-app.js";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const execFile = promisify(execFileCallback);
const TARGETS = new Set(["darwin-arm64", "darwin-x64", "win32-arm64", "win32-x64"]);
const SHELL_ASSETS = Object.freeze([
    "THIRD_PARTY_NOTICES.md", "licenses/chat-on-steroids.txt",
    "src/equinox-local-control-routes.mjs",
    "desktop/companion.html", "desktop/companion.css",
    "app/EquinoxLocal.png", "app/EquinoxLocalMenuBar.png", "app/EquinoxCompanionNyx.webp",
    "app/EquinoxCompanionHemera.webp", "app/EquinoxCompanionAsteria.webp", "app/EquinoxCompanionSelene.webp",
]);
// The desktop compiler emits the application modules under desktop/.
// Package its JavaScript output directly instead of maintaining a second
// hand-written module list that can omit a newly imported dependency.
async function desktopShellFiles(rootDir) {
    const desktop = path.join(rootDir, "desktop");
    const entries = await fs.readdir(desktop, { recursive: true, withFileTypes: true });
    const modules = entries.filter(entry => /\.(?:js|cjs)$/u.test(entry.name) && !entry.isDirectory())
        .map(entry => path.relative(rootDir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
        .sort();
    if (!modules.includes("desktop/main.js"))
        throw new Error("Desktop entrypoint is missing.");
    return [...modules, ...SHELL_ASSETS];
}
/** Default CLI stays attach-only; installed artifacts require the explicit managed entrypoint. */
export async function packageDevelopmentDesktopShell({ rootDir = root, outputDir = path.join(root, "artifacts", "desktop"), target = `${process.platform}-${process.arch}`, } = {}) {
    return await packageDesktopShell({ rootDir, outputDir, target });
}
/** Build-only: no installation, signing-key access, publication or Factory conversion. */
export async function packageManagedDesktopShell({ rootDir = root, outputDir = path.join(root, "artifacts", "desktop"), target = `${process.platform}-${process.arch}`, sourceSha, shellVersion, }) {
    if (!/^[a-f0-9]{40}$/u.test(sourceSha) || !Number.isSafeInteger(shellVersion) || shellVersion < 1) {
        throw new Error("Managed desktop build requires exact source and shell identities.");
    }
    const options = { timeout: 10_000, maxBuffer: 1024 * 1024 };
    const head = await execFile("git", ["-C", rootDir, "rev-parse", "HEAD"], options);
    const status = await execFile("git", ["-C", rootDir, "status", "--porcelain=v1", "--untracked-files=all"], options);
    if (String(head.stdout).trim() !== sourceSha || String(status.stdout).trim())
        throw new Error("Managed desktop source must match the exact clean checkout.");
    return await packageDesktopShell({ rootDir, outputDir, target }, { sourceSha, shellVersion });
}
/** Explicit source preparation only; never the default development CLI or a managed artifact. */
export async function packageSourceDesktopShell({ rootDir = root, outputDir = path.join(root, "artifacts", "desktop"), target = `${process.platform}-${process.arch}`, sourceSha, shellVersion, }) {
    if (process.platform !== "darwin" || target !== `darwin-${process.arch}`)
        throw new Error("Source desktop packaging requires its native Darwin host.");
    if (!/^[a-f0-9]{40}$/u.test(sourceSha) || !Number.isSafeInteger(shellVersion) || shellVersion < 1)
        throw new Error("Source desktop build requires exact source and shell identities.");
    const options = { timeout: 10_000, maxBuffer: 1024 * 1024 };
    const head = await execFile("git", ["-C", rootDir, "rev-parse", "HEAD"], options);
    const status = await execFile("git", ["-C", rootDir, "status", "--porcelain=v1", "--untracked-files=all"], options);
    if (String(head.stdout).trim() !== sourceSha || String(status.stdout).trim())
        throw new Error("Source desktop source must match the exact clean checkout.");
    return await packageDesktopShell({ rootDir, outputDir, target }, { sourceSha, shellVersion }, "source");
}
async function packageDesktopShell({ rootDir, outputDir, target }, identity, role = "managed") {
    if (!TARGETS.has(target))
        throw new Error("Unsupported desktop target.");
    if (!path.isAbsolute(outputDir))
        throw new Error("Desktop output must be absolute.");
    const [platform, arch] = target.split("-");
    if (identity && process.platform !== platform)
        throw new Error("Managed desktop packaging requires its native build host.");
    const packageJson = JSON.parse(await fs.readFile(path.join(rootDir, "package.json"), "utf8"));
    // The manifest, lockfile and installed Electron must agree on one exact
    // release. Bind that version into signed shell metadata for runtime checks.
    const lock = JSON.parse(await fs.readFile(path.join(rootDir, "package-lock.json"), "utf8"));
    const installedElectron = JSON.parse(await fs.readFile(path.join(rootDir, "node_modules", "electron", "package.json"), "utf8"));
    const version = installedElectron.version;
    if (typeof version !== "string" || !/^46\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version) || packageJson.devDependencies?.electron !== version || lock.packages?.["node_modules/electron"]?.version !== version) {
        throw new Error("Desktop build requires matching pinned Electron 46 manifest, lockfile and installed versions.");
    }
    await fs.mkdir(outputDir, { recursive: true, mode: 0o700 });
    const outputStat = await fs.lstat(outputDir);
    if (!outputStat.isDirectory() || outputStat.isSymbolicLink() || await fs.realpath(outputDir) !== outputDir) {
        throw new Error("Desktop output directory is unsafe.");
    }
    const expectedOutput = path.join(outputDir, `Equinox Local-${target}`);
    try {
        await fs.lstat(expectedOutput);
        throw new Error("Desktop output already exists; choose a new output directory.");
    }
    catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
            throw error;
    }
    const stage = await fs.mkdtemp(path.join(os.tmpdir(), "equinox-desktop-build-"));
    try {
        const application = path.join(stage, "application");
        await fs.mkdir(application, { mode: 0o700 });
        for (const relative of await desktopShellFiles(rootDir)) {
            const source = path.join(rootDir, relative);
            const stat = await fs.lstat(source);
            if (!stat.isFile() || stat.isSymbolicLink())
                throw new Error(`Desktop build input is not a normal file: ${relative}`);
            const destination = path.join(application, relative);
            await fs.mkdir(path.dirname(destination), { recursive: true });
            await fs.copyFile(source, destination);
        }
        const controlAssets = [
            ["src/equinox-control-center.html", "equinox-control-center.html"],
            ["src/equinox-control-center.css", "equinox-control-center.css"],
            ["src/equinox-control-center.js", "equinox-control-center.js"],
            ["src/equinox-control-center-localization.js", "equinox-control-center-localization.js"],
            ["app/EquinoxLocal.png", "equinox-local.png"],
        ];
        await fs.mkdir(path.join(application, "control-center"), { recursive: true });
        for (const [sourceRelative, destinationName] of controlAssets) {
            const source = path.join(rootDir, sourceRelative);
            const stat = await fs.lstat(source);
            if (!stat.isFile() || stat.isSymbolicLink())
                throw new Error(`Control Center asset is not a normal file: ${sourceRelative}`);
            await fs.copyFile(source, path.join(application, "control-center", destinationName));
        }
        await fs.writeFile(path.join(application, "package.json"), JSON.stringify({
            name: "equinox-local-desktop", productName: "Equinox Local", version: EQUINOX_LOCAL_VERSION,
            type: "module", main: "desktop/main.js", equinoxRuntimeRole: identity ? role : "development",
            equinoxElectronVersion: version,
            ...(identity ? { equinoxDesktopSchema: 1, equinoxSourceSha: identity.sourceSha } : {}),
            description: "Equinox Local Control Center", author: "Samet Basbug", license: "AGPL-3.0-only",
        }, null, 2), { mode: 0o600 });
        let icon;
        let nativeResource;
        if (platform === "darwin" && process.platform === "darwin") {
            icon = path.join(stage, "EquinoxLocal.icns");
            const start = performance.now();
            const prepared = await Promise.allSettled([
                createIcns(path.join(rootDir, "app", "EquinoxLocal.png"), icon, stage),
                buildEquinoxLocalProcessSessionHelper({ rootDir, outputDir: stage, target: `darwin-${arch}` }),
                buildEquinoxLocalWindowCaptureHelper({ rootDir, outputDir: stage, target: `darwin-${arch}` }),
            ]);
            for (const result of prepared)
                if (result.status === "rejected")
                    throw result.reason;
            const helper = prepared[1];
            if (helper.status !== "fulfilled")
                throw helper.reason;
            nativeResource = path.dirname(helper.value);
            process.stderr.write(`macOS desktop phase: native helpers; durationSeconds=${((performance.now() - start) / 1000).toFixed(2)}\n`);
        }
        else if (platform === "win32") {
            icon = path.join(rootDir, "app", "EquinoxLocal.ico");
        }
        const packageStarted = performance.now();
        const outputs = await packager({
            dir: application, name: "Equinox Local", executableName: platform === "darwin" ? "applet" : "EquinoxLocal",
            platform, arch, electronVersion: version, appVersion: EQUINOX_LOCAL_VERSION,
            appBundleId: identity ? "dev.equinox.local" : "dev.equinox.local.development", appCategoryType: "public.app-category.developer-tools",
            asar: true, prune: false, overwrite: false, out: outputDir, ...(icon ? { icon } : {}),
            ...(nativeResource ? { extraResource: nativeResource } : {}),
            extendInfo: { NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
                ...(identity ? { ...nativePermissionIdentityInfoPlist(), EquinoxLocalNativeShellVersion: identity.shellVersion, EquinoxLocalSourceSha: identity.sourceSha, ...(role === "source" ? { EquinoxLocalRuntimeRole: "source", EquinoxLocalDesktopSchema: 1 } : {}) } : {}),
            },
        });
        if (platform === "darwin")
            process.stderr.write(`macOS desktop phase: Electron package; durationSeconds=${((performance.now() - packageStarted) / 1000).toFixed(2)}\n`);
        if (outputs.length !== 1 || outputs[0] !== expectedOutput)
            throw new Error("Desktop packager returned an unexpected target.");
        if (platform === "darwin" && process.platform === "darwin") {
            const signingStarted = performance.now();
            const bundle = path.join(expectedOutput, "Equinox Local.app");
            // Sign nested code first with its own identities; apply the existing stable requirement to the outer app only.
            await execFile("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", bundle], { timeout: 120_000 });
            if (identity)
                await execFile("/usr/bin/codesign", ["--force", "--sign", "-", "-r", `=${nativePermissionDesignatedRequirementSource()}`, bundle], { timeout: 120_000 });
            await execFile("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle], { timeout: 120_000 });
            process.stderr.write(`macOS desktop phase: sign/verify; durationSeconds=${((performance.now() - signingStarted) / 1000).toFixed(2)}\n`);
        }
        const executable = platform === "darwin"
            ? path.join(expectedOutput, "Equinox Local.app", "Contents", "MacOS", "applet")
            : path.join(expectedOutput, "EquinoxLocal.exe");
        const executableStat = await fs.lstat(executable);
        if (!executableStat.isFile() || executableStat.isSymbolicLink())
            throw new Error("Desktop executable is missing.");
        return { target, electron: version, role: identity ? role : "development", output: expectedOutput, executable };
    }
    finally {
        await fs.rm(stage, { recursive: true, force: true });
    }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const allowed = new Set(["--target", "--output"]);
    const options = new Map();
    for (let index = 2; index < process.argv.length; index += 2) {
        const key = process.argv[index];
        const value = process.argv[index + 1];
        if (!allowed.has(key) || !value || options.has(key))
            throw new Error("Use --target <target> and/or --output <absolute directory>.");
        options.set(key, value);
    }
    const result = await packageDevelopmentDesktopShell({
        ...(options.has("--target") ? { target: options.get("--target") } : {}),
        ...(options.has("--output") ? { outputDir: options.get("--output") } : {}),
    });
    console.log(JSON.stringify(result, null, 2));
}
