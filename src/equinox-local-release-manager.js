import { execFile as execFileCallback } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { equinoxLocalWindowsPowerShellPath } from "./equinox-local-platform.js";
const execFile = promisify(execFileCallback);
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
const TAR_PATH = "/usr/bin/tar";
const WINDOWS_TARGET_PATTERN = /^win32-(?:arm64|x64)$/u;
const WINDOWS_ZIP_HELPER_PATH = fileURLToPath(new URL("./equinox-local-windows-release-zip.ps1", import.meta.url));
const MAX_ARCHIVE_ENTRIES = 20_000;
const MAX_EXTRACTED_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_ENTRY_NAME = 500;
function validateArchiveEntryName(rawName) {
    if (typeof rawName !== "string" || rawName.length < 1 || rawName.length > MAX_ENTRY_NAME) {
        throw new Error("Update archive contains an invalid entry name.");
    }
    if (rawName.includes("\\") || rawName.includes("\0")) {
        throw new Error("Update archive contains an unsupported entry path.");
    }
    const name = rawName.endsWith("/") ? rawName.slice(0, -1) : rawName;
    if (!name || path.posix.isAbsolute(name)) {
        throw new Error("Update archive entries must be relative paths.");
    }
    const parts = name.split("/");
    if (parts.some((part) => part === "" || part === "." || part === "..")) {
        throw new Error("Update archive contains an unsafe path traversal entry.");
    }
    if (parts[0] !== "release") {
        throw new Error("Update archive must contain only the release/ tree.");
    }
    return name;
}
function parseVerboseEntries(output) {
    return output
        .split("\n")
        .map((line) => line.trimStart())
        .filter(Boolean)
        .map((line) => {
        const match = line.match(/^(\S)\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+/u);
        if (!match)
            throw new Error("Update archive verbose listing is invalid.");
        const size = Number(match[2]);
        if (!Number.isSafeInteger(size) || size < 0) {
            throw new Error("Update archive entry size is invalid.");
        }
        return Object.freeze({ type: match[1], size });
    });
}
function parseWindowsZipSummary(stdout) {
    let value;
    try {
        value = JSON.parse(String(stdout ?? "").trim());
    }
    catch {
        throw new Error("Windows release ZIP helper returned invalid JSON.");
    }
    if (!isRecord(value))
        throw new Error("Windows release ZIP helper returned invalid fields.");
    const keys = Object.keys(value).sort();
    if (keys.length !== 2 || keys[0] !== "entryCount" || keys[1] !== "extractedBytes")
        throw new Error("Windows release ZIP helper returned invalid fields.");
    if (typeof value.entryCount !== "number" || !Number.isSafeInteger(value.entryCount) || value.entryCount < 1 || value.entryCount > MAX_ARCHIVE_ENTRIES)
        throw new Error("Windows release ZIP entry count is outside the allowed bounds.");
    if (typeof value.extractedBytes !== "number" || !Number.isSafeInteger(value.extractedBytes) || value.extractedBytes < 0 || value.extractedBytes > MAX_EXTRACTED_BYTES)
        throw new Error("Windows release ZIP extracted size is outside the allowed bounds.");
    return Object.freeze({ entryCount: value.entryCount, extractedBytes: value.extractedBytes });
}
async function runWindowsZipHelper(mode, archivePath, destinationPath, execFileImpl) {
    const args = [
        "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
        "-File", WINDOWS_ZIP_HELPER_PATH, "-Mode", mode, "-ArchivePath", archivePath,
    ];
    if (destinationPath)
        args.push("-DestinationPath", destinationPath);
    const { stdout } = await execFileImpl(equinoxLocalWindowsPowerShellPath(), args, {
        timeout: mode === "Extract" ? 180_000 : 60_000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
    });
    return parseWindowsZipSummary(stdout);
}
export async function inspectEquinoxReleaseArchive(archivePath, { target = "darwin-arm64", execFileImpl = execFile, } = {}) {
    if (WINDOWS_TARGET_PATTERN.test(target))
        return runWindowsZipHelper("Inspect", archivePath, null, execFileImpl);
    if (!/^darwin-(?:arm64|x64)$/u.test(target))
        throw new Error(`Managed release archive inspection is not implemented for ${target}.`);
    const [{ stdout: namesOutput }, { stdout: verboseOutput }] = await Promise.all([
        execFileImpl(TAR_PATH, ["-tzf", archivePath], {
            timeout: 20_000,
            maxBuffer: 4 * 1024 * 1024,
        }),
        execFileImpl(TAR_PATH, ["-tvzf", archivePath], {
            timeout: 20_000,
            maxBuffer: 8 * 1024 * 1024,
        }),
    ]);
    const names = namesOutput.split("\n").filter(Boolean);
    if (names.length < 1 || names.length > MAX_ARCHIVE_ENTRIES) {
        throw new Error("Update archive entry count is outside the allowed bounds.");
    }
    for (const name of names)
        validateArchiveEntryName(name);
    const verboseEntries = parseVerboseEntries(verboseOutput);
    if (verboseEntries.length !== names.length) {
        throw new Error("Update archive listing is inconsistent.");
    }
    if (verboseEntries.some(({ type }) => type !== "-" && type !== "d")) {
        throw new Error("Update archive may contain only regular files and directories.");
    }
    let extractedBytes = 0;
    for (const entry of verboseEntries) {
        if (entry.type !== "-")
            continue;
        if (entry.size > MAX_EXTRACTED_BYTES - extractedBytes) {
            throw new Error("Update archive exceeds the extracted size limit before extraction.");
        }
        extractedBytes += entry.size;
    }
    return Object.freeze({ entryCount: names.length, extractedBytes });
}
export async function extractEquinoxReleaseArchive(archivePath, destinationPath, { target = "darwin-arm64", execFileImpl = execFile, } = {}) {
    if (WINDOWS_TARGET_PATTERN.test(target))
        return runWindowsZipHelper("Extract", archivePath, destinationPath, execFileImpl);
    if (!/^darwin-(?:arm64|x64)$/u.test(target))
        throw new Error(`Managed release archive extraction is not implemented for ${target}.`);
    await fs.mkdir(destinationPath, { recursive: true, mode: 0o700 });
    await execFileImpl(TAR_PATH, ["-xzf", archivePath, "-C", destinationPath, "--no-same-owner"], {
        timeout: 60_000,
        maxBuffer: 8 * 1024 * 1024,
    });
    return null;
}
