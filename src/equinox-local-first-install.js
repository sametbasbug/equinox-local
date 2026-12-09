import { isCanonicalNormalPath } from "./equinox-local-safe-file.js";
import { execFile as execFileCallback } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { bootstrapManagedEquinoxUser, EQUINOX_LOCAL_LAUNCH_AGENT_LABEL, } from "./equinox-local-bootstrap.js";
import { equinoxLocalUpdateTarget, parseEquinoxVersion, } from "./equinox-local-updater.js";
import { managedSupervisorPaths } from "./equinox-local-supervisor.js";
import { equinoxLocalManagedSourcePaths } from "./equinox-local-managed-source-installation.js";
import { readEquinoxLocalMainNativePointer, writeEquinoxLocalMainNativePointer } from "./equinox-local-main-native-state.js";
import { createEquinoxLocalMainMacCurrentLinkTransition } from "./equinox-local-main-native-pointer-transition.js";
import { installEquinoxLocalCli } from "./equinox-local-cli-installation.js";
import { validateTrustedMainInstallPointer } from "./equinox-local-main-install-pointer.js";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
import { protectWindowsPrivateStatePath } from "./equinox-local-private-state.js";
import { provisionWindowsGuardianFromRelease } from "./equinox-local-windows-guardian-provision.js";
import { preserveOriginalSignedWindowsArchive } from "./equinox-local-signed-windows-archive.js";
import { initializeManagedOnboardingState } from "./equinox-local-onboarding.js";
import { readEquinoxLocalReleaseRuntimeContract } from "./equinox-local-release-runtime-contract.js";
import { readEquinoxLocalNativeAppMetadata } from "./equinox-local-native-app-host.js";
import { assertMacInstallerStopped, launchMacInstallerElectron, macInstallerLifecycle, preflightMacInstaller } from "./equinox-local-macos-installer.js";
import { launchWindowsStableShell, synchronizeFreshWindowsShell, } from "./equinox-local-windows-stable-shell.js";
import { walkBoundedReleaseTree } from "./equinox-local-release-tree.js";
export { sameWindowsStableShellTree, snapshotWindowsStableShellTree, stageWindowsStableShellForRelease, synchronizeFreshWindowsShell, } from "./equinox-local-windows-stable-shell.js";
export { launchWindowsStableShell as launchFreshWindowsShell } from "./equinox-local-windows-stable-shell.js";
const execFile = promisify(execFileCallback);
const MAX_RELEASE_METADATA_BYTES = 16 * 1024;
const FIRST_INSTALL_HEALTH_ATTEMPTS = 120;
const FIRST_INSTALL_WINDOWS_HEALTH_ATTEMPTS = 180;
const FIRST_INSTALL_HEALTH_DELAY_MS = 500;
export function equinoxLocalFirstInstallHealthBudget({ platform = process.platform, arch = process.arch } = {}) {
    const attempts = platform === "win32" && ["x64", "arm64"].includes(arch)
        ? FIRST_INSTALL_WINDOWS_HEALTH_ATTEMPTS
        : FIRST_INSTALL_HEALTH_ATTEMPTS;
    return Object.freeze({ attempts, delayMs: FIRST_INSTALL_HEALTH_DELAY_MS });
}
function exactKeys(value, expected, label) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`${label} must be an object.`);
    }
    const actual = Object.keys(value).sort();
    const wanted = [...expected].sort();
    if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
        throw new Error(`${label} contains missing or unsupported fields.`);
    }
}
async function assertOwnedNormalDirectory(directory, { uid, platform = process.platform, fsImpl = fs, create = false, mode = 0o700, } = {}) {
    if (create)
        await fsImpl.mkdir(directory, { recursive: true, mode });
    const stat = await fsImpl.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink())
        throw new Error(`Unsafe managed directory: ${directory}`);
    if (platform === "darwin") {
        if (Number.isInteger(uid) && Number.isInteger(stat.uid) && stat.uid !== uid) {
            throw new Error(`Managed directory is not owned by the current user: ${directory}`);
        }
        if ((stat.mode & 0o022) !== 0)
            throw new Error(`Managed directory is writable by group or other users: ${directory}`);
        await fsImpl.chmod(directory, mode).catch(() => { });
    }
    return stat;
}
async function assertNormalFile(filePath, label, { executable = false, maxBytes = null, fsImpl = fs } = {}) {
    const stat = await fsImpl.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink())
        throw new Error(`${label} must be a normal file.`);
    if (Number.isFinite(maxBytes) && (stat.size < 1 || stat.size > maxBytes))
        throw new Error(`${label} has an invalid size.`);
    if (executable && (stat.mode & 0o111) === 0)
        throw new Error(`${label} must be executable.`);
    return stat;
}
async function validateReleaseTree(root, { fsImpl = fs } = {}) {
    return walkBoundedReleaseTree(root, {
        fsImpl,
        countName: "entryCount",
        errors: {
            entryLimit: "Staged Equinox Local release contains too many entries.",
            byteLimit: "Staged Equinox Local release exceeds the extracted size limit.",
            symlink: "Staged Equinox Local release may not contain symbolic links.",
            unsupportedEntry: "Staged Equinox Local release contains an unsupported filesystem entry.",
        },
    });
}
export async function validateFirstInstallMetadata(releaseDir, { target = equinoxLocalUpdateTarget(), expectedMainSourceSha = null, expectedMainVersion = null, fsImpl = fs, } = {}) {
    // A source-SHA installer must not infer identity from a manual 6.x version.
    // The caller's expected SHA/version must originate from the production-
    // signed selector AND its verified archived bytes, not untrusted metadata.
    if (expectedMainSourceSha !== null &&
        (typeof expectedMainSourceSha !== "string" || !/^[a-f0-9]{40}$/u.test(expectedMainSourceSha))) {
        throw new Error("Main native candidate requires a signed exact source SHA.");
    }
    if (expectedMainVersion !== null &&
        (typeof expectedMainVersion !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u.test(expectedMainVersion))) {
        throw new Error("Main native candidate requires an exact signed presentation version.");
    }
    if ((expectedMainSourceSha === null) !== (expectedMainVersion === null)) {
        throw new Error("Main native candidate requires both signed source SHA and version.");
    }
    if (typeof releaseDir !== "string" || !path.isAbsolute(releaseDir)) {
        throw new Error("Staged Equinox Local release path must be absolute.");
    }
    const rootStat = await fsImpl.lstat(releaseDir);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
        throw new Error("Staged Equinox Local release must be a normal directory.");
    const metadataPath = path.join(releaseDir, "release.json");
    await assertNormalFile(metadataPath, "Release metadata", { maxBytes: MAX_RELEASE_METADATA_BYTES, fsImpl });
    const metadata = JSON.parse(await fsImpl.readFile(metadataPath, "utf8"));
    const runtimeContract = await readEquinoxLocalReleaseRuntimeContract(releaseDir, { target, version: metadata.version, fsImpl });
    const sourceIdentityKeys = Object.hasOwn(metadata, "sourceSha") ? ["sourceSha"] : [];
    const metadataKeys = runtimeContract.platform === "darwin"
        ? ["schemaVersion", "version", "target", ...sourceIdentityKeys, "nodeVersion", "tunnelClientVersion", "nativeAppShellVersion", "serverEntry"]
        : ["schemaVersion", "version", "target", ...sourceIdentityKeys, "nodeVersion", "tunnelClientVersion", "serverEntry"];
    exactKeys(metadata, metadataKeys, "Release metadata");
    if (metadata.schemaVersion !== 1 ||
        metadata.target !== target ||
        metadata.serverEntry !== "server.js" ||
        (metadata.sourceSha !== undefined && (typeof metadata.sourceSha !== "string" || !/^[a-f0-9]{40}$/u.test(metadata.sourceSha))) ||
        typeof metadata.nodeVersion !== "string" ||
        !/^\d+\.\d+\.\d+$/u.test(metadata.nodeVersion) ||
        typeof metadata.tunnelClientVersion !== "string" ||
        !/^\d+\.\d+\.\d+$/u.test(metadata.tunnelClientVersion) ||
        (runtimeContract.platform === "darwin" && (!Number.isSafeInteger(metadata.nativeAppShellVersion) || metadata.nativeAppShellVersion < 1))) {
        throw new Error(`Staged Equinox Local release metadata is invalid for ${target}.`);
    }
    parseEquinoxVersion(metadata.version);
    if (expectedMainSourceSha !== null &&
        (metadata.sourceSha !== expectedMainSourceSha || metadata.version !== expectedMainVersion)) {
        throw new Error("Main native release metadata does not match the signed full source SHA/version.");
    }
    for (const relative of runtimeContract.runtimeExecutables) {
        await assertNormalFile(path.join(releaseDir, relative), `Runtime ${relative}`, { executable: runtimeContract.executableModeRequired, fsImpl });
    }
    for (const relative of runtimeContract.runtimeDocuments) {
        await assertNormalFile(path.join(releaseDir, relative), `Runtime ${relative}`, { fsImpl });
    }
    for (const relative of runtimeContract.nativeShellFiles) {
        await assertNormalFile(path.join(releaseDir, relative), `Native shell ${relative}`, { fsImpl });
    }
    if (runtimeContract.nativeAppKind === "macos-app") {
        const native = await readEquinoxLocalNativeAppMetadata(releaseDir, fsImpl);
        if (native.target !== target || native.shellVersion !== metadata.nativeAppShellVersion ||
            ("kind" in native && native.kind === "electron" && native.sourceSha !== metadata.sourceSha)) {
            throw new Error("Native app payload does not match the authenticated release identity.");
        }
    }
    for (const relative of runtimeContract.requiredReleaseFiles) {
        await assertNormalFile(path.join(releaseDir, relative), `Release ${relative}`, { fsImpl });
    }
    return Object.freeze({
        version: metadata.version,
        target: metadata.target,
        releaseDir,
        metadata: Object.freeze({ ...metadata }),
    });
}
export async function validateFirstInstallRelease(releaseDir, options = {}) {
    const metadata = await validateFirstInstallMetadata(releaseDir, options);
    const tree = await validateReleaseTree(releaseDir, { fsImpl: options.fsImpl ?? fs });
    return Object.freeze({ ...metadata, tree: tree });
}
function installationFor(paths, releaseDir, { platform = process.platform, arch = process.arch, target = equinoxLocalUpdateTarget({ platform, arch }), } = {}) {
    const pathApi = platform === "win32" ? path.win32 : path.posix;
    return Object.freeze({
        kind: "managed",
        managed: true,
        selfUpdateSupported: true,
        platform,
        arch,
        target,
        lifecycleKind: platform === "win32" ? "windows-user" : "launch-agent",
        installRoot: paths.installRoot,
        releasesRoot: paths.releasesRoot,
        releaseDir,
        currentLink: platform === "darwin" ? paths.currentLink : null,
        currentPointer: paths.currentPointer,
        programRoot: paths.programRoot,
        nativeMessagingManifestRoot: paths.nativeMessagingManifestRoot,
        stagingRoot: pathApi.join(paths.installRoot, "staging"),
        launchAgentPath: platform === "darwin"
            ? path.posix.join(paths.homeDir, "Library", "LaunchAgents", `${EQUINOX_LOCAL_LAUNCH_AGENT_LABEL}.plist`)
            : null,
        launchAgentLabel: platform === "darwin" ? EQUINOX_LOCAL_LAUNCH_AGENT_LABEL : null,
    });
}
function boundedDiagnostic(value, maxChars = 1200) {
    return String(value ?? "")
        .replace(/[\r\u0000-\u001f\u007f]+/gu, " ")
        .replace(/\n{3,}/gu, "\n\n")
        .trim()
        .slice(-maxChars);
}
// The signed selector belongs to one IMMUTABLE native-store SHA, not a
// mutable global "active selector" slot. Pointer A/B rollback automatically
// reads each SHA's own signed receipt without multi-file CAS.
export async function persistSignedMainNativeStoreSelector({ signedPointer, sourceSha, target, releaseDir, transactionRoot, platform = process.platform, env = process.env, uid = typeof process.getuid === "function" ? process.getuid() : null, fsImpl = fs, verifyPointerImpl = validateTrustedMainInstallPointer, }) {
    const signed = verifyPointerImpl(signedPointer, { expectedSourceSha: sourceSha });
    if (!signed.targets.some(row => row.target === target))
        throw new Error("Signed Main selector does not authorize this native target.");
    const pathApi = platform === "win32" ? path.win32 : path.posix;
    const directory = pathApi.join(transactionRoot, "native-store", target, sourceSha);
    if (typeof releaseDir !== "string" || pathApi.normalize(releaseDir) !== pathApi.join(directory, "release") ||
        !pathApi.isAbsolute(transactionRoot) || !pathApi.isAbsolute(releaseDir)) {
        throw new Error("Signed Main native receipt must belong to its exact source-SHA store.");
    }
    await assertOwnedNormalDirectory(directory, { uid, platform, fsImpl });
    const receiptPath = pathApi.join(directory, "signed-selector.json");
    const content = JSON.stringify(signedPointer) + "\n";
    if (Buffer.byteLength(content, "utf8") > 16 * 1024)
        throw new Error("Signed Main native selector exceeds the bounded size.");
    const readExisting = async () => {
        const { data } = await readBoundedNormalFile(receiptPath, {
            platform, fsImpl, minBytes: 200, maxBytes: 16 * 1024, encoding: "utf8",
            label: "Immutable native Main signed selector",
        });
        if (JSON.stringify(JSON.parse(data)) !== JSON.stringify(signedPointer)) {
            throw new Error("Immutable Main native signed selector differs from its existing SHA.");
        }
    };
    try {
        await readExisting();
    }
    catch (error) {
        if (error.code !== "ENOENT")
            throw error;
        const temporary = pathApi.join(directory, ".signed-selector-" + randomBytes(12).toString("hex") + ".tmp");
        let created = false;
        try {
            const handle = await fsImpl.open(temporary, "wx", 0o600);
            created = true;
            try {
                const file = await handle.stat();
                if (!file.isFile() || file.nlink !== 1)
                    throw new Error("Signed Main selector temporary inode is unsafe.");
                await handle.writeFile(content, "utf8");
                await handle.sync();
            }
            finally {
                await handle.close();
            }
            try {
                await fsImpl.link(temporary, receiptPath);
            }
            catch (error) {
                if (error.code !== "EEXIST")
                    throw error;
                await readExisting(); // Replayed identical publish, never replace.
            }
        }
        finally {
            if (created)
                await fsImpl.rm(temporary, { force: true });
        }
        await readExisting();
    }
    if (platform === "win32") {
        await protectWindowsPrivateStatePath({ target: receiptPath, type: "file", env });
    }
    else {
        const stat = await fsImpl.lstat(receiptPath);
        if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o600) {
            throw new Error("Signed Main native selector is not a private normal file.");
        }
    }
    return receiptPath;
}
// Stage ONLY the production-signed source SHA into the existing inactive A/B
// native store. OS-native WPF/Guardian and macOS restart/rollback are *never*
// performed by this preparation phase, and no current pointer is changed.
export async function stageSignedMainInstallerNativeArchive({ signedPointer, sourceArchivePath, homeDir = os.homedir(), platform = process.platform, arch = process.arch, env = process.env, uid = typeof process.getuid === "function" ? process.getuid() : null, fsImpl = fs, verifyPointerImpl = validateTrustedMainInstallPointer, importArchiveImpl, prepareCandidateImpl, promoteCandidateImpl, persistSelectorImpl = persistSignedMainNativeStoreSelector, persistWindowsArchiveImpl = preserveOriginalSignedWindowsArchive, bootstrapReleaseDir, onPhase, }) {
    const expectedTarget = equinoxLocalUpdateTarget({ platform, arch });
    const pointer = verifyPointerImpl(signedPointer);
    const row = pointer.targets.find(value => value.target === expectedTarget);
    if (!row)
        throw new Error("Signed Main inactive staging requires an admitted native architecture.");
    const pathApi = platform === "win32" ? path.win32 : path.posix;
    if (typeof homeDir !== "string" || !pathApi.isAbsolute(homeDir) ||
        typeof sourceArchivePath !== "string" || !pathApi.isAbsolute(sourceArchivePath)) {
        throw new Error("Signed Main inactive staging paths must be absolute.");
    }
    if (platform === "darwin" && (!Number.isInteger(uid) || uid < 1)) {
        throw new Error("Signed Main staging cannot execute as root.");
    }
    // Do not use Git, the legacy numbered releases directory, or a mutable
    // version number as the installed runtime identity.
    const root = equinoxLocalManagedSourcePaths({ homeDir, platform, arch, env }).mainTransactionRoot;
    const staging = pathApi.join(root, "staging");
    const placedRelease = pathApi.join(root, "native-store", expectedTarget, pointer.sourceSha, "release");
    const freshInPlace = platform === "win32" && bootstrapReleaseDir !== undefined && pathApi.relative(placedRelease, bootstrapReleaseDir) === "";
    const stagingDirectories = freshInPlace ? [root] : [root, staging];
    for (const directory of stagingDirectories) {
        await assertOwnedNormalDirectory(directory, { uid, platform, fsImpl, create: true });
        if (platform === "win32")
            await protectWindowsPrivateStatePath({ target: directory, type: "directory", env });
    }
    for (const directory of stagingDirectories) {
        const actual = await fsImpl.realpath(directory);
        if (platform === "darwin" && actual !== directory)
            throw new Error("Signed Main staging directory is not canonical.");
    }
    try {
        await fsImpl.lstat(pathApi.join(root, "active.json"));
        throw new Error("Main source transaction is active; signed staging cannot race it.");
    }
    catch (error) {
        if (error.code !== "ENOENT")
            throw error;
    }
    const transactionId = "main-" + randomBytes(16).toString("hex");
    const transactionDir = pathApi.join(staging, transactionId);
    if (!freshInPlace)
        await fsImpl.mkdir(transactionDir, { recursive: false, mode: 0o700 });
    try {
        if (!freshInPlace) {
            await assertOwnedNormalDirectory(transactionDir, { uid, platform, fsImpl });
            if (platform === "win32")
                await protectWindowsPrivateStatePath({ target: transactionDir, type: "directory", env });
        }
        onPhase?.("Private staging ready");
        const { stageEquinoxLocalSignedMainLocalArchive } = await import("./equinox-local-main-snapshot.js");
        const { prepareEquinoxLocalMainNativeCandidate } = await import("./equinox-local-main-native-candidate.js");
        const { promoteEquinoxLocalMainNativeCandidate } = await import("./equinox-local-main-native-state.js");
        const input = { sourceSha: pointer.sourceSha, target: expectedTarget,
            expectedRuntimeContractSha256: row.runtimeContractSha256,
            transactionRoot: root, transactionId, fsImpl };
        let candidate;
        if (bootstrapReleaseDir !== undefined) {
            // The maintained external installer verified the production signature
            // and streamed SHA-256 before unpacking this very installer. Reuse its
            // extracted payload, rather than authenticate/copy/unpack the ZIP or
            // tarball again. This path is selected only by the external bootstrap
            // entrypoint; independent staging still authenticates its archive.
            const bootstrapRoot = pathApi.dirname(sourceArchivePath);
            const extractedRoot = pathApi.join(bootstrapRoot, "main-extracted");
            const extractedRelease = pathApi.join(extractedRoot, "release");
            const expectedRelease = freshInPlace ? placedRelease : extractedRelease;
            if (pathApi.relative(expectedRelease, bootstrapReleaseDir) !== "" ||
                pathApi.relative(expectedRelease, pathApi.dirname(fileURLToPath(import.meta.url))) !== "")
                throw new Error("Verified installer payload is not the executing bootstrap release.");
            const directories = freshInPlace ? [bootstrapRoot, pathApi.join(root, "native-store"), pathApi.dirname(pathApi.dirname(placedRelease)), pathApi.dirname(placedRelease), placedRelease] : [bootstrapRoot, extractedRoot, extractedRelease];
            for (const directory of directories) {
                await assertOwnedNormalDirectory(directory, { uid, platform, fsImpl });
                if (!(await isCanonicalNormalPath(directory, await fsImpl.realpath(directory), fsImpl, platform)))
                    throw new Error("Verified installer staging directory is not canonical.");
            }
            const source = await fsImpl.lstat(sourceArchivePath);
            if (!source.isFile() || source.isSymbolicLink() || source.nlink !== 1 || source.size !== row.artifact.bytes)
                throw new Error("Verified installer archive identity or size changed.");
            const releaseDir = freshInPlace ? expectedRelease : pathApi.join(transactionDir, "native-candidate", "release");
            if (freshInPlace) {
                // Directory.Move happened before this module was executed. Keep the
                // installed path stable for lazy imports and inherit the private ACL.
                await protectWindowsPrivateStatePath({ target: pathApi.dirname(releaseDir), type: "directory", env });
            }
            else {
                await fsImpl.mkdir(pathApi.dirname(releaseDir), { recursive: false, mode: 0o700 });
                await fsImpl.cp(bootstrapReleaseDir, releaseDir, { recursive: true, force: false, errorOnExist: true, dereference: false,
                    // macOS keeps its admitted lifecycle paths stable, but APFS can
                    // clone the files without physically copying their contents.
                    ...(platform === "darwin" ? { mode: fsConstants.COPYFILE_FICLONE } : {}) });
            }
            candidate = { sourceSha: pointer.sourceSha, target: expectedTarget,
                runtimeContractSha256: row.runtimeContractSha256, artifactSha256: row.artifact.sha256,
                artifactBytes: row.artifact.bytes, payloadVersion: pointer.version, releaseDir };
        }
        else {
            await (importArchiveImpl ?? stageEquinoxLocalSignedMainLocalArchive)({
                ...input, signedPointer, sourceArchivePath,
            });
            candidate = await (prepareCandidateImpl ?? prepareEquinoxLocalMainNativeCandidate)(input);
        }
        onPhase?.(freshInPlace ? "Verified payload already in store" : "Verified payload staged");
        if (candidate.sourceSha !== pointer.sourceSha ||
            candidate.target !== expectedTarget ||
            candidate.runtimeContractSha256 !== row.runtimeContractSha256 ||
            candidate.artifactSha256 !== row.artifact.sha256 ||
            candidate.artifactBytes !== row.artifact.bytes ||
            candidate.payloadVersion !== pointer.version) {
            throw new Error("Signed Main inactive candidate identity drifted before durable promotion.");
        }
        const stored = await (promoteCandidateImpl ?? promoteEquinoxLocalMainNativeCandidate)({
            candidate, transactionRoot: root, transactionId, fsImpl, ...(freshInPlace ? { freshInPlace: true } : {}),
        });
        if (stored.sourceSha !== pointer.sourceSha || stored.target !== expectedTarget ||
            stored.runtimeContractSha256 !== row.runtimeContractSha256 ||
            stored.payloadVersion !== pointer.version) {
            throw new Error("Signed Main inactive durable release identity drifted.");
        }
        onPhase?.("Durable release fingerprint recorded");
        await persistSelectorImpl({ signedPointer, sourceSha: pointer.sourceSha, target: expectedTarget,
            releaseDir: stored.releaseDir, transactionRoot: root, platform, env, uid, fsImpl,
            verifyPointerImpl });
        onPhase?.("Signed selector persisted");
        if (platform === "win32") {
            await persistWindowsArchiveImpl({ transactionRoot: root, transactionId,
                sourceSha: pointer.sourceSha, target: expectedTarget,
                artifactSha256: row.artifact.sha256, artifactBytes: row.artifact.bytes,
                ...(bootstrapReleaseDir !== undefined ? { bootstrapArchivePath: sourceArchivePath } : {}),
                env, fsImpl });
            onPhase?.("Signed archive retained");
        }
        return Object.freeze({
            status: "staged", sourceSha: pointer.sourceSha, version: pointer.version,
            target: expectedTarget, releaseDir: stored.releaseDir, reused: stored.reused === true,
            admittedStore: stored,
        });
    }
    finally {
        // The native-store is immutable and outside staging. This only removes
        // our exclusively owned short-lived transaction, never A or current.
        if (!freshInPlace)
            await fsImpl.rm(transactionDir, { recursive: true, force: true });
    }
}
// Read-only admission before the SAME signed installer schedules an inactive
// native B. Version is display-only; a healthy exact SHA may be a no-op,
// whereas an unhealthy identical SHA requires repair (not a downgrade).
// A legacy source/Factory Main MUST NOT be mistaken for public Stable A.
export async function installFreshSignedMainRelease({ signedPointer, sourceArchivePath, homeDir = os.homedir(), platform = process.platform, arch = process.arch, env = process.env, uid = process.getuid?.() ?? null, macInstallerContext, desktopLifecycle, bootstrapReleaseDir, }) {
    const phaseStart = performance.now();
    let lastPhase = phaseStart;
    const report = env.EQUINOX_LOCAL_INSTALLER_TIMINGS === "1" ? (phase) => {
        const now = performance.now();
        process.stderr.write(`${phase} (${((now - lastPhase) / 1000).toFixed(2)}s, activation +${((now - phaseStart) / 1000).toFixed(2)}s)\n`);
        lastPhase = now;
    } : undefined;
    const target = equinoxLocalUpdateTarget({ platform, arch });
    const signed = validateTrustedMainInstallPointer(signedPointer);
    const targetRow = signed.targets.find(row => row.target === target);
    if (!targetRow)
        throw new Error("Production signed Main lacks the current native target.");
    if (platform === "win32" && desktopLifecycle !== "electron-v1") {
        throw new Error("Use the maintained external Windows installer for the Electron lifecycle.");
    }
    // Defense in depth: absence of a pointer alone does not prove that the old
    // owner stopped. This gate precedes staging, pointer/config/bootstrap writes.
    if (platform === "darwin") {
        if (homeDir !== os.homedir() || !macInstallerContext || !path.isAbsolute(macInstallerContext)) {
            throw new Error("Use the maintained external macOS installer; a stopped-owner context is required.");
        }
        await assertMacInstallerStopped(macInstallerContext, signed.sourceSha, target);
    }
    const paths = managedSupervisorPaths(homeDir, { platform, arch, env });
    const main = equinoxLocalManagedSourcePaths({ platform, arch, homeDir, env });
    const pointerPath = (platform === "win32" ? path.win32 : path.posix)
        .join(main.mainTransactionRoot, "current-native.json");
    // The external installer must have completed its owned executable-only
    // cleanup BEFORE this operation. Never overwrite a live old Main pointer.
    try {
        await fs.lstat(pointerPath);
        throw new Error("Fresh Main installer requires the old executable owner to stop first.");
    }
    catch (error) {
        if (error?.code !== "ENOENT")
            throw error;
    }
    const staged = await stageSignedMainInstallerNativeArchive({
        signedPointer, sourceArchivePath, homeDir, platform, arch, env, uid,
        ...(bootstrapReleaseDir !== undefined ? { bootstrapReleaseDir } : {}),
        ...(report !== undefined ? { onPhase: report } : {}),
    });
    if (staged.status !== "staged" || staged.sourceSha !== signed.sourceSha ||
        staged.version !== signed.version || staged.target !== target) {
        throw new Error("Fresh Main staged release differs from the production selector.");
    }
    await writeEquinoxLocalMainNativePointer(pointerPath, {
        schemaVersion: 1, channel: "main", sourceSha: signed.sourceSha, target,
        runtimeContractSha256: targetRow.runtimeContractSha256,
    }, { transactionRoot: main.mainTransactionRoot, admittedStore: staged.admittedStore });
    if (platform === "darwin") {
        const link = createEquinoxLocalMainMacCurrentLinkTransition({
            installRoot: paths.installRoot,
            target: { sourceSha: signed.sourceSha, target,
                runtimeContractSha256: targetRow.runtimeContractSha256 },
            previousReleaseDir: null,
        });
        await link.selectTarget();
    }
    report?.("Exact release selected");
    const installation = { ...installationFor(paths, staged.releaseDir, { platform, arch, target }),
        releaseDir: staged.releaseDir };
    const bootstrap = await bootstrapManagedEquinoxUser({ homeDir, platform, arch, env, admittedStore: staged.admittedStore });
    await initializeManagedOnboardingState({ installation, homeDir });
    report?.("Managed user bootstrap complete");
    if (platform === "darwin") {
        const native = await readEquinoxLocalNativeAppMetadata(staged.releaseDir);
        if (!("kind" in native) || native.kind !== "electron" || !("launchAgentPath" in bootstrap) || bootstrap.launchAgentPath !== null)
            throw new Error("Signed Main requires an Electron desktop owner.");
        await launchMacInstallerElectron(macInstallerContext);
    }
    else {
        const shell = await synchronizeFreshWindowsShell({
            releaseDir: staged.releaseDir, programRoot: paths.programRoot,
        });
        report?.("Windows application shell installed");
        await provisionWindowsGuardianFromRelease({ installation });
        report?.("Windows Guardian provisioned");
        await launchWindowsStableShell(shell.shellExecutable);
    }
    report?.("Application launch requested; waiting for exact runtime health");
    const { waitForExactNativeMainHealth } = await import("./equinox-local-main-health.js");
    await waitForExactNativeMainHealth({
        transactionRoot: main.mainTransactionRoot, sourceSha: signed.sourceSha,
        target, version: signed.version,
        runtimeContractSha256: targetRow.runtimeContractSha256,
        readNativePointerImpl: (pointerPath, options) => readEquinoxLocalMainNativePointer(pointerPath, { ...options, admittedStore: staged.admittedStore }),
        // Windows WPF + Node supervisor can need longer than the default 20s.
        // Keep the bound: 180 polls x 500ms = at most 90s for fresh installs.
        attempts: platform === "win32" ? 180 : 120,
    });
    report?.("Exact signed runtime healthy");
    const cliInstalled = await installEquinoxLocalCli({ homeDir, platform, installRoot: paths.installRoot, releaseDir: staged.releaseDir, env })
        .then(() => true).catch((error) => {
        // A CLI PATH registration failure must not turn a healthy signed Main
        // install into a failed/partially reinstalled application.
        console.error(`[Equinox Local] CLI launcher unavailable: ${error instanceof Error ? error.message : String(error)}`);
        return false;
    });
    report?.("CLI registration complete");
    return Object.freeze({ status: "installed", channel: "main",
        version: signed.version, sourceSha: signed.sourceSha, target,
        configCreated: bootstrap.configCreated, cliInstalled });
}
function parseSignedMainInspectionCli(argv) {
    let desktopLifecycle = null;
    if (argv.at(-2) === "--desktop-lifecycle") {
        if (argv.at(-1) !== "electron-v1")
            throw new Error("Unsupported desktop installer lifecycle protocol.");
        desktopLifecycle = "electron-v1";
        argv = argv.slice(0, -2);
    }
    if ((argv.length !== 9 && argv.length !== 11) || argv[0] !== "--inspect-signed-main" ||
        argv[1] !== "--staged-release" || argv[3] !== "--source-sha" ||
        argv[5] !== "--version" || argv[7] !== "--target" ||
        !path.isAbsolute(argv[2]) ||
        (argv.length === 11 && (argv[9] !== "--signed-pointer-file" || !path.isAbsolute(argv[10])))) {
        throw new Error("Signed Main admission requires staged release, full source SHA, version and target.");
    }
    return { releaseDir: argv[2], sourceSha: argv[4], version: argv[6], target: argv[8],
        signedPointerFile: argv.length === 11 ? argv[10] : null, desktopLifecycle };
}
function parseSignedMainStageCli(argv) {
    if (argv.length !== 5 || argv[0] !== "--stage-signed-main" ||
        argv[1] !== "--signed-pointer-file" || argv[3] !== "--archive" ||
        !path.isAbsolute(argv[2]) || !path.isAbsolute(argv[4])) {
        throw new Error("Signed Main inactive staging requires an absolute signed pointer file and archive.");
    }
    return { signedPointerFile: argv[2], sourceArchivePath: argv[4] };
}
// Preserve an authenticated completion marker outside the old executable
// tree. A partially failed recursive removal must not erase the evidence
// that the old tree was retired after a healthy signed installation.
async function retireCompletedReinstall(mode, expectedSha) {
    if (!["commit", "recover"].includes(mode) || mode === "commit" && !/^[a-f0-9]{40}$/u.test(expectedSha ?? "") || mode === "recover" && expectedSha !== undefined)
        throw new Error("Invalid reinstall retirement operation.");
    const paths = equinoxLocalManagedSourcePaths({ homeDir: os.homedir(), platform: process.platform, arch: process.arch, env: process.env });
    const root = paths.mainTransactionRoot;
    const installRoot = managedSupervisorPaths(os.homedir()).installRoot;
    const backup = path.join(installRoot, ".equinox-main-reinstall-preserved");
    const marker = backup + ".completed.json";
    const stat = await fs.lstat(backup).catch(error => { if (error.code === "ENOENT")
        return null; throw error; });
    if (!stat) {
        const existing = await fs.lstat(marker).catch(error => { if (error.code === "ENOENT")
            return null; throw error; });
        if (existing) {
            if (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1)
                throw new Error("Unsafe reinstall retirement marker.");
            await fs.unlink(marker);
        }
        return;
    }
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.ino === 0 ||
        process.platform === "darwin" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0))
        throw new Error("Unsafe preserved executable directory.");
    const pointerPath = path.join(root, "current-native.json");
    const { data } = await readBoundedNormalFile(pointerPath, { minBytes: 1, maxBytes: 16 * 1024, encoding: "utf8", label: "Current native Main identity" });
    const pointer = JSON.parse(data);
    const target = equinoxLocalUpdateTarget({ platform: process.platform, arch: process.arch });
    if (pointer.channel !== "main" || pointer.target !== target || !/^[a-f0-9]{40}$/u.test(pointer.sourceSha))
        throw new Error("Current Main identity is invalid.");
    const selectorFile = path.join(root, "native-store", target, pointer.sourceSha, "signed-selector.json");
    const signedFile = await readBoundedNormalFile(selectorFile, { minBytes: 200, maxBytes: 16 * 1024, encoding: "utf8", label: "Installed signed selector" });
    const signed = validateTrustedMainInstallPointer(JSON.parse(signedFile.data), { expectedSourceSha: pointer.sourceSha });
    const row = signed.targets.find(value => value.target === target);
    if (!row || row.runtimeContractSha256 !== pointer.runtimeContractSha256)
        throw new Error("Current Main signed identity differs.");
    const identity = { sourceSha: pointer.sourceSha, target, version: signed.version, dev: stat.dev, ino: stat.ino };
    if (mode === "commit") {
        if (expectedSha !== identity.sourceSha)
            throw new Error("Retirement does not match the verified installation receipt.");
        const { readEquinoxLocalPrivateStatus } = await import("./equinox-local-ipc-status.js");
        const result = await readEquinoxLocalPrivateStatus();
        const installed = result?.status?.installation;
        if (result?.status?.health?.state !== "HEALTHY" || installed?.mainNativeSha !== identity.sourceSha || installed?.target !== target || result?.status?.server?.version !== identity.version)
            throw new Error("Preserved executable retirement requires the exact healthy runtime.");
        await fs.writeFile(marker, JSON.stringify(identity) + "\n", { flag: "wx", mode: 0o600 });
        if (process.platform === "win32")
            await protectWindowsPrivateStatePath({ target: marker, type: "file" });
    }
    else {
        const saved = await readBoundedNormalFile(marker, { minBytes: 1, maxBytes: 4096, encoding: "utf8", requireSingleLink: true, label: "Completed reinstall marker" });
        const recorded = JSON.parse(saved.data);
        if (Object.entries(identity).some(([key, value]) => recorded[key] !== value))
            throw new Error("Preserved executable identity differs from its completed receipt.");
        const { waitForExactNativeMainHealth } = await import("./equinox-local-main-health.js");
        await waitForExactNativeMainHealth({ transactionRoot: root, sourceSha: identity.sourceSha, target, version: identity.version, runtimeContractSha256: row.runtimeContractSha256, attempts: 3 });
    }
    const current = await fs.lstat(backup);
    if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== stat.dev || current.ino !== stat.ino)
        throw new Error("Preserved executable directory changed during retirement.");
    await fs.rm(backup, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    await fs.unlink(marker);
}
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : null;
if (invokedPath && path.basename(invokedPath) === path.basename(fileURLToPath(import.meta.url))) {
    if (process.argv[2] === "--retire-completed-reinstall") {
        const [mode, sha, ...extra] = process.argv.slice(3);
        Promise.resolve().then(() => {
            if (!mode || extra.length)
                throw new Error("Invalid retirement arguments.");
            return retireCompletedReinstall(mode, sha);
        }).catch(error => { process.stderr.write("Previous executable retirement failed: " + boundedDiagnostic(error instanceof Error ? error.message : error, 300) + "\n"); process.exitCode = 1; });
    }
    else if (process.argv[2] === "--mac-installer") {
        Promise.resolve().then(async () => {
            const [action, contextFile, ...extra] = process.argv.slice(3);
            if (process.platform !== "darwin" || !action || !contextFile || !path.isAbsolute(contextFile) || extra.length ||
                !["preflight", "stop", "stop-replacement", "restart"].includes(action))
                throw new Error("Invalid finite macOS installer operation.");
            if (action === "preflight")
                await preflightMacInstaller(contextFile, release => validateFirstInstallRelease(release, {
                    target: equinoxLocalUpdateTarget({ platform: process.platform, arch: process.arch }),
                }));
            else
                await macInstallerLifecycle(action, contextFile);
        }).catch(() => { process.stderr.write("Managed macOS installer lifecycle verification failed; no unsafe fallback was attempted.\n"); process.exitCode = 1; });
    }
    else if (process.argv[2] === "--install-main-fresh") {
        Promise.resolve().then(async () => {
            const args = process.argv.slice(3);
            let macInstallerContext;
            let desktopLifecycle;
            if (args.at(-2) === "--desktop-lifecycle") {
                if (args.at(-1) !== "electron-v1")
                    throw new Error("Unsupported desktop installer lifecycle protocol.");
                desktopLifecycle = "electron-v1";
                args.splice(-2, 2);
            }
            if (args[0] === "--mac-installer-context") {
                if (process.platform !== "darwin" || !args[1] || !path.isAbsolute(args[1]))
                    throw new Error("Invalid macOS installer context.");
                macInstallerContext = args[1];
                args.splice(0, 2);
            }
            const cli = parseSignedMainStageCli([
                "--stage-signed-main", ...args,
            ]);
            const { data } = await readBoundedNormalFile(cli.signedPointerFile, {
                minBytes: 200, maxBytes: 16 * 1024, encoding: "utf8",
                label: "Original production-signed fresh Main selector",
            });
            const bootstrapRoot = path.dirname(cli.sourceArchivePath);
            const expectedRelease = path.join(bootstrapRoot, "main-extracted", "release");
            const signed = JSON.parse(data);
            const selected = validateTrustedMainInstallPointer(signed);
            const placedRelease = process.platform === "win32" ? path.join(equinoxLocalManagedSourcePaths({ homeDir: os.homedir(), platform: process.platform, arch: process.arch, env: process.env }).mainTransactionRoot, "native-store", equinoxLocalUpdateTarget(), selected.sourceSha, "release") : null;
            const executingRelease = path.dirname(fileURLToPath(import.meta.url));
            const expectedBootstrapRelease = placedRelease !== null && path.relative(placedRelease, executingRelease) === "" ? placedRelease : expectedRelease;
            const archiveName = process.platform === "win32" ? "main-native.zip" : "main-native.tar.gz";
            const bootstrapReleaseDir = (path.basename(cli.sourceArchivePath) === archiveName &&
                /^equinox-local-install[.-][a-zA-Z0-9]+$/u.test(path.basename(bootstrapRoot)) &&
                path.relative(bootstrapRoot, path.dirname(cli.signedPointerFile)) === "" &&
                path.basename(cli.signedPointerFile) === "main-signed-pointer.json" &&
                path.relative(expectedBootstrapRelease, executingRelease) === "")
                ? await fs.realpath(expectedBootstrapRelease) : undefined;
            if (bootstrapReleaseDir !== undefined && path.relative(expectedBootstrapRelease, bootstrapReleaseDir) !== "")
                throw new Error("External installer extraction directory is not canonical.");
            const result = await installFreshSignedMainRelease({
                signedPointer: signed, sourceArchivePath: cli.sourceArchivePath,
                ...(bootstrapReleaseDir !== undefined ? { bootstrapReleaseDir } : {}),
                ...(macInstallerContext ? { macInstallerContext } : {}),
                ...(desktopLifecycle ? { desktopLifecycle } : {}),
            });
            process.stdout.write(JSON.stringify(result) + "\n");
        }).catch((error) => {
            process.stderr.write(`Signed Main fresh installation failed: ${boundedDiagnostic(error instanceof Error ? error.message : error, 500)}. User settings were not cleared.\n`);
            process.exitCode = 1;
        });
    }
    else if (process.argv[2] === "--inspect-signed-main") {
        Promise.resolve().then(async () => {
            const input = parseSignedMainInspectionCli(process.argv.slice(2));
            let signedTarget = null;
            if (input.signedPointerFile !== null) {
                const { data } = await readBoundedNormalFile(input.signedPointerFile, {
                    minBytes: 200, maxBytes: 16 * 1024, encoding: "utf8", label: "Private production-signed Main selector",
                });
                const signed = validateTrustedMainInstallPointer(JSON.parse(data), { expectedSourceSha: input.sourceSha });
                if (signed.version !== input.version)
                    throw new Error("Signed Main presentation version differs from native candidate.");
                signedTarget = signed.targets.find(row => row.target === input.target) ?? null;
                if (!signedTarget)
                    throw new Error("Signed Main selector does not admit this native architecture.");
            }
            const candidate = await (signedTarget && input.desktopLifecycle === "electron-v1"
                ? validateFirstInstallMetadata : validateFirstInstallRelease)(input.releaseDir, {
                target: input.target,
                expectedMainSourceSha: input.sourceSha,
                expectedMainVersion: input.version,
            });
            // Read-only compatibility admission MUST precede the old immutable
            // installer's stop/move sequence. Never hand off or mutate from inspection.
            let electron = false;
            if (candidate.target.startsWith("darwin-")) {
                const native = await readEquinoxLocalNativeAppMetadata(candidate.releaseDir);
                electron = "kind" in native && native.kind === "electron";
            }
            else if (candidate.target.startsWith("win32-")) {
                const contract = await readEquinoxLocalReleaseRuntimeContract(candidate.releaseDir, { target: candidate.target, version: candidate.version });
                electron = contract.nativeShellFiles.includes(path.join("runtime", "shell", "resources", "app.asar"));
            }
            if (electron && input.desktopLifecycle !== "electron-v1") {
                throw Object.assign(new Error("Use the maintained external installer once to migrate to Electron; this old installer cannot perform the lifecycle handoff."), { code: "EQUINOX_INSTALLER_LIFECYCLE_REQUIRED" });
            }
            process.stdout.write(JSON.stringify({
                status: "admitted", sourceSha: candidate.metadata.sourceSha,
                version: candidate.version, target: candidate.target,
                ...(signedTarget ? {
                    runtimeContractSha256: signedTarget.runtimeContractSha256,
                    artifactSha256: signedTarget.artifact.sha256,
                    artifactBytes: signedTarget.artifact.bytes,
                    retirementRecovery: "v1",
                    ...(process.platform === "win32" && input.desktopLifecycle === "electron-v1" ? { freshPlacement: "native-store-v1" } : {}),
                } : {}),
            }) + "\n");
        }).catch((error) => {
            process.stderr.write(error?.code === "EQUINOX_INSTALLER_LIFECYCLE_REQUIRED"
                ? "Electron migration requires the maintained external installer. No installed owner was stopped by candidate inspection.\n"
                : "Signed Main native candidate admission failed.\n");
            process.exitCode = 1;
        });
    }
    else if (process.argv.length === 3 && process.argv[2] === "--help") {
        process.stdout.write("Use the maintained external signed Main installer. Internal operations: --inspect-signed-main, --install-main-fresh, --mac-installer.\n");
    }
    else {
        process.stderr.write("The historical Stable/A-B installer is retired. Use the current external signed Main installer.\n");
        process.exitCode = 1;
    }
}
