import { execFile as execFileCallback } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { readEquinoxLocalCurrentVersionPointer } from "./equinox-local-current-release.js";
import { EQUINOX_LOCAL_BUNDLED_PEEKABOO_SINCE_VERSION, EQUINOX_LOCAL_BUNDLED_WINAPP_SINCE_VERSION } from "./equinox-local-runtime-versions.js";
import { compareEquinoxVersions, equinoxLocalUpdateTarget, parseEquinoxVersion } from "./equinox-local-updater.js";

const execFile = promisify(execFileCallback);
type ActivationExec = typeof execFile;
type ManagedInstallation = {
  selfUpdateSupported?:boolean; platform?:string; arch?:string;
  target?:string|null; releasesRoot?:string; installRoot?:string;
  currentPointer?:string;currentLink?:string;programRoot?:string;
  nativeMessagingManifestRoot?:string;launchAgentLabel?:string;launchAgentPath?:string;
};
type Sleep = (ms:number)=>Promise<unknown>;
type LaunchOptions = {execFileImpl?:ActivationExec;uid?:number|null|undefined;sleepImpl?:Sleep};
function recordOrNull(value:unknown):Record<string,unknown>|null {
 return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : null;
}

function installationPathApi(installation:ManagedInstallation) {
  return installation?.platform === "win32" ? path.win32 : path.posix;
}

function installationTarget(installation:ManagedInstallation) {
  if (typeof installation?.target === "string" && installation.target) return installation.target;
  return equinoxLocalUpdateTarget({
    platform: installation?.platform ?? process.platform,
    arch: installation?.arch ?? process.arch,
  });
}

function releasePathFor(installation:ManagedInstallation,version:string) {
  const normalized = parseEquinoxVersion(version).text;
  const pathApi = installationPathApi(installation);
  const target = pathApi.join(installation.releasesRoot!, normalized);
  if (pathApi.dirname(target) !== installation.releasesRoot) {
    throw new Error("Managed release path escaped the releases root.");
  }
  return target;
}

async function assertReleaseDirectory(installation:ManagedInstallation,version:string) {
  const target = releasePathFor(installation, version);
  const stat = await fs.lstat(target);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`Managed release ${version} is not a normal directory.`);
  }
  const pathApi = installationPathApi(installation);
  const metadata = recordOrNull(JSON.parse(await fs.readFile(pathApi.join(target, "release.json"), "utf8")));
  const expectedTarget = installationTarget(installation);
  if (
    metadata?.schemaVersion !== 1 ||
    metadata?.version !== version ||
    metadata?.target !== expectedTarget ||
    typeof metadata?.nodeVersion !== "string" ||
    !/^\d+\.\d+\.\d+$/u.test(metadata.nodeVersion) ||
    typeof metadata?.tunnelClientVersion !== "string" ||
    !/^\d+\.\d+\.\d+$/u.test(metadata.tunnelClientVersion) ||
    (metadata?.nativeAppShellVersion !== undefined && (typeof metadata.nativeAppShellVersion !== "number" || !Number.isSafeInteger(metadata.nativeAppShellVersion) || metadata.nativeAppShellVersion < 1)) ||
    metadata?.serverEntry !== "server.js"
  ) {
    throw new Error(`Managed release ${version} metadata is invalid for ${expectedTarget}.`);
  }
  const windows = installation?.platform === "win32";
  const requiredExecutables = windows
    ? [
        pathApi.join("runtime", "node", "bin", "node.exe"),
        pathApi.join("runtime", "tunnel", "tunnel-client.exe"),
        pathApi.join("runtime", "tunnel", "cloudflared.exe"),
      ]
    : [
        pathApi.join("runtime", "node", "bin", "node"),
        pathApi.join("runtime", "tunnel", "tunnel-client"),
        pathApi.join("runtime", "tunnel", "cloudflared"),
      ];
  if (!windows && compareEquinoxVersions(version, EQUINOX_LOCAL_BUNDLED_PEEKABOO_SINCE_VERSION) >= 0) {
    requiredExecutables.push(
      pathApi.join("runtime", "peekaboo", "peekaboo"),
      pathApi.join("runtime", "peekaboo", "libswiftCompatibilitySpan.dylib"),
    );
  }
  if (windows && compareEquinoxVersions(version, EQUINOX_LOCAL_BUNDLED_WINAPP_SINCE_VERSION) >= 0) {
    requiredExecutables.push(
      pathApi.join("runtime", "winapp", "winapp.exe"),
      pathApi.join("runtime", "winapp", "libHarfBuzzSharp.dll"),
      pathApi.join("runtime", "winapp", "libSkiaSharp.dll"),
    );
  }
  for (const relative of requiredExecutables) {
    const executable = await fs.lstat(pathApi.join(target, relative));
    if (!executable.isFile() || executable.isSymbolicLink() || (!windows && (executable.mode & 0o111) === 0)) {
      throw new Error(`Managed release ${version} runtime executable is invalid: ${relative}.`);
    }
  }
  return target;
}

export async function readManagedCurrentRelease(installation:ManagedInstallation) {
  if (!installation?.selfUpdateSupported) {
    throw new Error("A managed Equinox Local installation is required.");
  }
  if (installation.platform === "win32") {
    if (typeof installation.currentPointer !== "string") throw new Error("Managed Windows current-version pointer is unavailable.");
    const pointer = await readEquinoxLocalCurrentVersionPointer(installation.currentPointer!, {
      platform: "win32",
      target: installationTarget(installation),
    });
    const target = await assertReleaseDirectory(installation, pointer.version);
    return Object.freeze({ version: pointer.version, releaseDir: target });
  }
  if (typeof installation.currentLink !== "string") throw new Error("Managed current symlink is unavailable.");
  const linkStat = await fs.lstat(installation.currentLink!);
  if (!linkStat.isSymbolicLink()) throw new Error("Managed current pointer must be a symbolic link.");
  const rawTarget = await fs.readlink(installation.currentLink!);
  const resolved = path.posix.resolve(path.posix.dirname(installation.currentLink!), rawTarget);
  if (path.posix.dirname(resolved) !== installation.releasesRoot) {
    throw new Error("Managed current pointer escaped the releases root.");
  }
  const version = path.posix.basename(resolved);
  parseEquinoxVersion(version);
  const target = await assertReleaseDirectory(installation, version);
  return Object.freeze({ version, releaseDir: target });
}

export async function kickstartEquinoxLocalLaunchAgent(installation:ManagedInstallation, {
  execFileImpl = execFile,
  uid = process.getuid?.(),
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: LaunchOptions = {}) {
  if (uid === undefined || uid === null || !Number.isInteger(uid) || uid < 1) throw new Error("A non-root user id is required to restart Equinox Local.");
  if (typeof installation?.launchAgentLabel !== "string" || installation.launchAgentLabel !== "dev.equinox.local") {
    throw new Error("Unexpected Equinox Local LaunchAgent label.");
  }
  if (typeof installation?.launchAgentPath !== "string" || !path.isAbsolute(installation.launchAgentPath)) {
    throw new Error("Managed Equinox Local LaunchAgent path is unavailable.");
  }

  const domain = `gui/${uid}`;
  const service = `${domain}/${installation.launchAgentLabel}`;
  let loaded = false;
  let hostPid:number|null = null;
  try {
    const { stdout } = await execFileImpl("/bin/launchctl", ["print", service], {
      encoding: "utf8",
      timeout: 5_000,
      maxBuffer: 1024 * 1024,
    });
    loaded = true;
    const match = String(stdout ?? "").match(/^\s*pid = (\d+)\s*$/mu);
    hostPid = match ? Number(match[1]) : null;
  } catch {
    loaded = false;
  }

  if (hostPid !== null && Number.isInteger(hostPid) && hostPid > 1) {
    let childPids:number[] = [];
    try {
      const { stdout } = await execFileImpl("/usr/bin/pgrep", ["-P", String(hostPid)], {
        encoding: "utf8",
        timeout: 5_000,
        maxBuffer: 64 * 1024,
      });
      childPids = String(stdout ?? "")
        .split(/\r?\n/u)
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isInteger(value) && value > 1);
    } catch {
      childPids = [];
    }

    for (const childPid of childPids) {
      const { stdout } = await execFileImpl("/bin/ps", ["-p", String(childPid), "-o", "uid=,ppid="], {
        encoding: "utf8",
        timeout: 5_000,
        maxBuffer: 16 * 1024,
      });
      const [childUid, childParent] = String(stdout ?? "").trim().split(/\s+/u).map(Number);
      if (childUid === uid && childParent === hostPid) {
        await execFileImpl("/bin/kill", ["-TERM", String(childPid)], { timeout: 5_000, maxBuffer: 16 * 1024 }).catch(() => {});
      }
    }

    for (const childPid of childPids) {
      let alive = true;
      for (let attempt = 0; attempt < 40; attempt += 1) {
        try {
          await execFileImpl("/bin/kill", ["-0", String(childPid)], { timeout: 2_000, maxBuffer: 16 * 1024 });
          await sleepImpl(100);
        } catch {
          alive = false;
          break;
        }
      }
      if (alive) throw new Error("Managed Equinox Local runtime child did not stop cleanly before LaunchAgent reload.");
    }
  }

  if (loaded) {
    await execFileImpl("/bin/launchctl", ["bootout", service], {
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    });
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        await execFileImpl("/bin/launchctl", ["print", service], { timeout: 2_000, maxBuffer: 64 * 1024 });
        await sleepImpl(100);
      } catch {
        loaded = false;
        break;
      }
    }
    if (loaded) throw new Error("Managed Equinox Local LaunchAgent did not finish bootout.");
  }

  await execFileImpl("/bin/launchctl", ["bootstrap", domain, installation.launchAgentPath!], {
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
  });
  await execFileImpl("/bin/launchctl", ["kickstart", service], {
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
  });
}
