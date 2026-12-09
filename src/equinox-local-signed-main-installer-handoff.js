import { isCanonicalNormalPath } from "./equinox-local-safe-file.js";
import { randomBytes } from "node:crypto";
import { spawn, execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { launchDetachedHelper } from "./equinox-local-detached-helper.js";
import { inspectEquinoxLocalMainNativeStoredRelease, readEquinoxLocalMainNativePointer } from "./equinox-local-main-native-state.js";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
import { validateTrustedMainInstallPointer } from "./equinox-local-main-install-pointer.js";
const SHA = /^[a-f0-9]{40}$/u;
const TARGET = /^darwin-(arm64|x64)$/u;
// Launches only the original signed external installer. An acknowledged spawn
// is not a claim that the reinstallation has completed.
export async function scheduleEquinoxLocalSignedNativeMacInstaller({ installation, homeDir = os.homedir(), sourceEnv = process.env, fsImpl = fs, inspectStoredImpl = inspectEquinoxLocalMainNativeStoredRelease, readPointerImpl = readEquinoxLocalMainNativePointer, verifyPointerImpl = validateTrustedMainInstallPointer, launchHelperImpl = launchDetachedHelper, spawnImpl = spawn, }) {
    const target = installation?.target;
    const sha = installation?.sourceSha;
    if (installation?.kind !== "managed-main" || installation.platform !== "darwin" ||
        !TARGET.test(target) || target !== "darwin-" + installation.arch ||
        !SHA.test(sha) || installation.mainNativeSha !== sha ||
        typeof homeDir !== "string" || !path.posix.isAbsolute(homeDir) ||
        path.posix.normalize(homeDir) !== homeDir ||
        installation.installRoot !== path.posix.join(homeDir, "Library", "Application Support", "Equinox Local") ||
        installation.mainTransactionRoot !== path.posix.join(installation.installRoot, "main-update") ||
        installation.releaseDir !== path.posix.join(installation.mainTransactionRoot, "native-store", target, sha, "release") ||
        process.platform !== "darwin" || !Number.isSafeInteger(process.getuid?.()) || process.getuid() === 0) {
        throw new Error("Main native updater requires the exact installed signed Mac SHA and non-root user.");
    }
    const root = installation.mainTransactionRoot;
    const stored = await inspectStoredImpl({
        transactionRoot: root, sourceSha: sha, target, fsImpl,
    });
    if (stored.releaseDir !== installation.releaseDir || stored.sourceSha !== sha ||
        stored.target !== target || !/^[a-f0-9]{64}$/u.test(stored.runtimeContractSha256)) {
        throw new Error("Original installed Main release fingerprint or identity drifted.");
    }
    const pointer = await readPointerImpl(path.posix.join(root, "current-native.json"), {
        transactionRoot: root, fsImpl,
    });
    if (pointer.sourceSha !== sha || pointer.target !== target ||
        pointer.runtimeContractSha256 !== stored.runtimeContractSha256 ||
        pointer.releaseDir !== installation.releaseDir) {
        throw new Error("Current signed Main native SHA pointer is not the installed release.");
    }
    const signedFile = path.posix.join(path.posix.dirname(installation.releaseDir), "signed-selector.json");
    const original = await readBoundedNormalFile(signedFile, {
        fsImpl, minBytes: 200, maxBytes: 16 * 1024, encoding: "utf8",
        label: "Original installed production-signed Main selector",
    });
    const signed = verifyPointerImpl(JSON.parse(original.data), { expectedSourceSha: sha });
    const row = signed.targets.find(item => item.target === target);
    if (!row || signed.version !== stored.payloadVersion ||
        row.runtimeContractSha256 !== stored.runtimeContractSha256 ||
        row.artifact.sha256 !== stored.manifest.artifactSha256 ||
        row.artifact.bytes !== stored.manifest.artifactBytes) {
        throw new Error("Original Main signed install selector differs from the immutable installed release.");
    }
    const installer = path.posix.join(installation.releaseDir, "scripts", "install-equinox-local.sh");
    // Open the signed original once, without following symlinks. Launching
    // its pathname after lstat would allow replacement between check and exec.
    const originalInstaller = await readBoundedNormalFile(installer, {
        fsImpl, minBytes: 1, maxBytes: 128 * 1024, requireSingleLink: true,
        label: "Original signed Mac installer",
    });
    const stat = originalInstaller.stat;
    if (stat.uid !== process.getuid?.() || (stat.mode & 0o022) !== 0 ||
        await fsImpl.realpath(installer) !== installer) {
        throw new Error("Original native Main installer is not an owned, unchanged release file.");
    }
    const handoffRoot = path.posix.join(installation.installRoot, "installer-handoff");
    await fsImpl.mkdir(handoffRoot, { recursive: true, mode: 0o700 });
    const handoffStat = await fsImpl.lstat(handoffRoot);
    if (!handoffStat.isDirectory() || handoffStat.isSymbolicLink() ||
        handoffStat.uid !== process.getuid?.() || (handoffStat.mode & 0o077) !== 0) {
        throw new Error("Native Main detached installer logs directory is unsafe.");
    }
    // Bounded private per-request log. A successful spawn is NOT proof that
    // bootstrap or full-SHA installed health later succeeded.
    const requestId = "main-" + randomBytes(16).toString("hex");
    const logPath = path.posix.join(handoffRoot, requestId + ".original-installer.log");
    // The private, create-only detached copy is EXACTLY the original script
    // bytes read through the checked file descriptor. No pathname swap can
    // change the code run by the detached process, even after the release moves.
    const detachedScript = path.posix.join(handoffRoot, requestId + ".original-installer.sh");
    const scriptHandle = await fsImpl.open(detachedScript, fsConstants.O_WRONLY | fsConstants.O_CREAT |
        fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0), 0o600);
    try {
        await scriptHandle.writeFile(originalInstaller.data);
        await scriptHandle.sync();
    }
    finally {
        await scriptHandle.close();
    }
    const fd = await fsImpl.open(logPath, fsConstants.O_WRONLY | fsConstants.O_CREAT |
        fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0), 0o600);
    try {
        await launchHelperImpl({
            spawnImpl, command: "/bin/bash", args: ["-c", 'trap \'/bin/rm -f -- "$1"\' EXIT; /bin/bash "$1"', "equinox-installer", detachedScript],
            options: {
                cwd: handoffRoot, detached: true,
                stdio: ["ignore", fd.fd, fd.fd],
                env: {
                    HOME: homeDir, PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
                    USER: sourceEnv.USER ?? os.userInfo().username,
                    LOGNAME: sourceEnv.LOGNAME ?? os.userInfo().username,
                    TMPDIR: "/tmp",
                },
            },
            label: "Original signed native Main external installer",
        });
    }
    finally {
        await fd.close();
    }
    return Object.freeze({ scheduled: true, requestId, targetSha: null,
        handoff: "original-signed-main-shell", logPath });
}
// Windows uses the SAME shipped PowerShell installer as a terminal user.
// The script itself independently downloads and verifies the newest signed
// Main, then replaces only product executables. No Guardian update session.
export async function scheduleEquinoxLocalSignedNativeWindowsInstaller({ installation, homeDir = os.homedir(), sourceEnv = process.env, fsImpl = fs, inspectStoredImpl = inspectEquinoxLocalMainNativeStoredRelease, readPointerImpl = readEquinoxLocalMainNativePointer, verifyPointerImpl = validateTrustedMainInstallPointer, launchHelperImpl = launchDetachedHelper, spawnImpl = spawn, }) {
    const target = installation?.target;
    const sha = installation?.sourceSha;
    const root = installation?.mainTransactionRoot;
    const expectedRoot = path.win32.join(sourceEnv.LOCALAPPDATA ?? "", "Equinox Local");
    if (process.platform !== "win32" || installation?.platform !== "win32" ||
        !/^win32-(x64|arm64)$/u.test(target) || target !== "win32-" + installation.arch ||
        !SHA.test(sha) || installation.mainNativeSha !== sha ||
        typeof homeDir !== "string" || !path.win32.isAbsolute(homeDir) ||
        typeof sourceEnv.LOCALAPPDATA !== "string" || !path.win32.isAbsolute(sourceEnv.LOCALAPPDATA) ||
        installation.installRoot !== expectedRoot ||
        root !== path.win32.join(expectedRoot, "state", "main-update") ||
        installation.releaseDir !== path.win32.join(root, "native-store", target, sha, "release")) {
        throw new Error("Windows Main installer requires exact owned native SHA and LOCALAPPDATA.");
    }
    const stored = await inspectStoredImpl({ transactionRoot: root, sourceSha: sha, target, fsImpl });
    const pointer = await readPointerImpl(path.win32.join(root, "current-native.json"), {
        transactionRoot: root, fsImpl,
    });
    if (stored.sourceSha !== sha || stored.target !== target ||
        stored.releaseDir !== installation.releaseDir ||
        pointer.sourceSha !== sha || pointer.target !== target ||
        pointer.runtimeContractSha256 !== stored.runtimeContractSha256 ||
        pointer.releaseDir !== stored.releaseDir) {
        throw new Error("Windows installed signed Main SHA and current native pointer differ.");
    }
    const selector = await readBoundedNormalFile(path.win32.join(path.win32.dirname(installation.releaseDir), "signed-selector.json"), {
        fsImpl, platform: "win32", minBytes: 200, maxBytes: 16 * 1024, encoding: "utf8",
        label: "Original Windows Main production-signed selector",
    });
    const signed = verifyPointerImpl(JSON.parse(selector.data), { expectedSourceSha: sha });
    const row = signed.targets.find(item => item.target === target);
    if (!row || signed.version !== stored.payloadVersion ||
        row.runtimeContractSha256 !== stored.runtimeContractSha256 ||
        row.artifact.sha256 !== stored.manifest.artifactSha256 ||
        row.artifact.bytes !== stored.manifest.artifactBytes) {
        throw new Error("Original Windows Main signed selector differs from installed source.");
    }
    const installer = path.win32.join(installation.releaseDir, "scripts", "install-equinox-local.ps1");
    const originalScript = await readBoundedNormalFile(installer, {
        fsImpl, platform: "win32", minBytes: 1, maxBytes: 128 * 1024, requireSingleLink: true,
        label: "Original signed Windows installer",
    });
    if (!(await isCanonicalNormalPath(installer, await fsImpl.realpath(installer), fsImpl, "win32"))) {
        throw new Error("Original Windows Main PowerShell installer is not a normal product file.");
    }
    const powershell = path.win32.join(sourceEnv.SystemRoot ?? sourceEnv.WINDIR ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const shellStat = await fsImpl.lstat(powershell);
    if (!shellStat.isFile() || shellStat.isSymbolicLink())
        throw new Error("Windows system PowerShell is unavailable.");
    const logs = path.win32.join(expectedRoot, "logs");
    await fsImpl.mkdir(logs, { recursive: true });
    const logStat = await fsImpl.lstat(logs);
    if (!logStat.isDirectory() || logStat.isSymbolicLink())
        throw new Error("Windows Main installer logs directory is unsafe.");
    const requestId = "main-" + randomBytes(16).toString("hex");
    const logPath = path.win32.join(logs, requestId + ".original-installer.log");
    // Keep both the PowerShell script AND its current working directory outside
    // the retired runtime; Windows holds the process working directory open.
    // The original PowerShell installer must run OUTSIDE old executable roots:
    // Clear-ExistingEquinoxExecutables stops product-owned PowerShell scripts that
    // name native-store paths, otherwise the installer kills ITSELF.
    const runner = path.win32.join(logs, requestId + ".original-installer.ps1");
    const runnerHandle = await fsImpl.open(runner, fsConstants.O_WRONLY | fsConstants.O_CREAT |
        fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0), 0o600);
    try {
        await runnerHandle.writeFile(originalScript.data);
        await runnerHandle.sync();
    }
    finally {
        await runnerHandle.close();
    }
    // Windows does not break a detached child out of the parent Win32 Job
    // Object. The installer would be terminated when its own cleanup stops
    // EquinoxLocal.exe. Ask the OS Task Scheduler to run the original immutable
    // script in the currently signed-in user's interactive session instead.
    const taskName = "Equinox-Main-" + randomBytes(12).toString("hex");
    const wrapper = path.win32.join(logs, requestId + ".scheduled-installer.ps1");
    const psQuote = (value) => "'" + value.replace(/'/gu, "''") + "'";
    const wrapperSource = `$ErrorActionPreference='Stop'
try {
` +
        ` Start-Transcript -LiteralPath ${psQuote(logPath)} -Force | Out-Null
` +
        ` & ${psQuote(runner)}
` +
        ` if (-not $?) { throw 'Signed Main installer failed' }
` +
        `} catch { Write-Host ('Signed Main installer failed: '+$_.Exception.Message); throw }
` +
        `finally {
 try { Stop-Transcript | Out-Null } catch {}
` +
        ` try { Unregister-ScheduledTask -TaskName ${psQuote(taskName)} -Confirm:$false -ErrorAction SilentlyContinue } catch {}
` +
        ` try { Remove-Item -LiteralPath ${psQuote(runner)},${psQuote(wrapper)} -Force -ErrorAction Stop } catch {}
}
`;
    const wrapperHandle = await fsImpl.open(wrapper, fsConstants.O_WRONLY | fsConstants.O_CREAT |
        fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0), 0o600);
    try {
        await wrapperHandle.writeFile(wrapperSource);
        await wrapperHandle.sync();
    }
    finally {
        await wrapperHandle.close();
    }
    // A past one-shot trigger cannot unexpectedly rerun after a crash/reboot.
    // Start-ScheduledTask launches it immediately via the Windows service.
    const launcher = `$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
` +
        `$action=New-ScheduledTaskAction -Execute ${psQuote(powershell)} -Argument ${psQuote(`-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${wrapper}"`)} -WorkingDirectory ${psQuote(logs)}
` +
        `$trigger=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(-5)
` +
        `$principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
` +
        `Register-ScheduledTask -TaskName ${psQuote(taskName)} -Action $action -Trigger $trigger -Principal $principal -Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries) -ErrorAction Stop | Out-Null
` +
        `try { Start-ScheduledTask -TaskName ${psQuote(taskName)} -ErrorAction Stop } catch { Unregister-ScheduledTask -TaskName ${psQuote(taskName)} -Confirm:$false -ErrorAction SilentlyContinue; throw }
`;
    const encoded = Buffer.from(launcher, "utf16le").toString("base64");
    const run = promisify(execFileCallback);
    await run(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
        cwd: logs, windowsHide: true, timeout: 20_000, maxBuffer: 8192,
        env: { ...sourceEnv, PATH: path.win32.join(sourceEnv.SystemRoot ?? sourceEnv.WINDIR ?? "C:\\Windows", "System32") },
    });
    return Object.freeze({ scheduled: true, requestId, targetSha: null,
        handoff: "original-signed-main-scheduled-powershell", logPath });
}
