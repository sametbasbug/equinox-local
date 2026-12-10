import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { constants } from "node:fs";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
import path from "node:path";
function hasErrorCode(error, code) {
    return error !== null && (typeof error === "object" || typeof error === "function") &&
        "code" in error && error.code === code;
}
export function createRuntimeHistoryStore({ rootDir, fileName, schemaVersion, maxRecords, randomId = randomUUID, fsImpl = fs, rootMode = 0o700, fileMode = 0o600, } = {}) {
    const historyPath = path.join(rootDir, fileName);
    let initialized = false;
    let initialization;
    const maxHistoryBytes = 64 * 1024 * 1024;
    let appendTail = Promise.resolve();
    const initialize = () => {
        if (initialized)
            return Promise.resolve();
        initialization ??= (async () => {
            await fsImpl.mkdir(rootDir, { recursive: true, mode: rootMode });
            if (process.platform === "win32") {
                const rootStat = await fsImpl.lstat(rootDir);
                if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
                    throw new Error("History directory is not a normal directory.");
            }
            else {
                const rootHandle = await fsImpl.open(rootDir, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY);
                try {
                    const opened = await rootHandle.stat();
                    const named = await fsImpl.lstat(rootDir);
                    if (!opened.isDirectory() || !named.isDirectory() || named.isSymbolicLink() || opened.dev !== named.dev || opened.ino !== named.ino)
                        throw new Error("History directory changed.");
                    if ((opened.mode & 0o777) !== rootMode)
                        await rootHandle.chmod(rootMode);
                }
                finally {
                    await rootHandle.close();
                }
            }
            try {
                const created = await fsImpl.open(historyPath, "wx", fileMode);
                try {
                    await created.sync();
                }
                finally {
                    await created.close();
                }
            }
            catch (error) {
                if (!hasErrorCode(error, "EEXIST"))
                    throw error;
            }
            const handle = await fsImpl.open(historyPath, constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK));
            try {
                const opened = await handle.stat();
                const named = await fsImpl.lstat(historyPath);
                if (!named.isFile() || named.isSymbolicLink() || named.nlink !== 1 || !opened.isFile() || opened.nlink !== 1 || opened.dev !== named.dev || opened.ino !== named.ino)
                    throw new Error("History file changed.");
                if (process.platform !== "win32" && (opened.mode & 0o777) !== fileMode)
                    await handle.chmod(fileMode);
            }
            finally {
                await handle.close();
            }
            initialized = true;
        })().finally(() => { initialization = undefined; });
        return initialization;
    };
    const read = async () => {
        let text = "";
        try {
            text = (await readBoundedNormalFile(historyPath, { fsImpl, maxBytes: maxHistoryBytes, encoding: "utf8", requireSingleLink: true, label: "Runtime history" })).data;
        }
        catch (error) {
            if (hasErrorCode(error, "ENOENT"))
                return [];
            throw error;
        }
        const records = [];
        for (const line of text.split(/\r?\n/u)) {
            if (!line.trim())
                continue;
            try {
                const parsed = JSON.parse(line);
                if (parsed?.schemaVersion === schemaVersion) {
                    records.push(parsed);
                }
            }
            catch {
                // Ignore malformed lines so retained history remains readable.
            }
        }
        return records;
    };
    const appendOnce = async (record) => {
        await initialize();
        const existing = await read();
        const next = [...existing, record].slice(-maxRecords);
        const temporaryPath = `${historyPath}.${process.pid}.${randomId()}.tmp`;
        const serialized = next.map((item) => JSON.stringify(item)).join("\n") + (next.length ? "\n" : "");
        if (Buffer.byteLength(serialized) > maxHistoryBytes)
            throw new Error("Runtime history exceeds its storage limit.");
        const handle = await fsImpl.open(temporaryPath, "wx", fileMode);
        let identity;
        try {
            try {
                identity = await handle.stat();
                await handle.writeFile(serialized, "utf8");
                await handle.sync();
            }
            finally {
                await handle.close();
            }
            const named = await fsImpl.lstat(temporaryPath);
            if (!named.isFile() || named.isSymbolicLink() || named.nlink !== 1 || named.dev !== identity.dev || named.ino !== identity.ino)
                throw new Error("History temporary file changed.");
            await fsImpl.rename(temporaryPath, historyPath);
        }
        finally {
            const remaining = await fsImpl.lstat(temporaryPath).catch(() => null);
            if (identity && remaining?.isFile() && !remaining.isSymbolicLink() && remaining.nlink === 1 && remaining.dev === identity.dev && remaining.ino === identity.ino) {
                await fsImpl.rm(temporaryPath, { force: true }).catch(() => { });
            }
        }
    };
    const append = (record) => {
        const operation = appendTail.then(() => appendOnce(record));
        appendTail = operation.catch(() => { });
        return operation;
    };
    return Object.freeze({
        historyPath,
        initialize,
        read,
        append,
    });
}
