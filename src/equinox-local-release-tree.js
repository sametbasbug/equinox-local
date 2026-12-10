import fs from "node:fs/promises";
import path from "node:path";
export const MAX_RELEASE_TREE_ENTRIES = 20_000;
export const MAX_RELEASE_TREE_BYTES = 2 * 1024 * 1024 * 1024;
const DEFAULT_ERRORS = Object.freeze({
    entryLimit: "Release tree contains too many entries.",
    byteLimit: "Release tree exceeds the extracted size limit.",
    symlink: "Release tree may not contain symbolic links.",
    unsupportedEntry: "Release tree contains an unsupported filesystem entry.",
});
export async function walkBoundedReleaseTree(root, { fsImpl = fs, countName = "entryCount", errors = {}, } = {}) {
    let entryCount = 0;
    let totalBytes = 0;
    const stack = [root];
    while (stack.length > 0) {
        const directory = stack.pop();
        if (directory === undefined)
            break;
        const current = await fsImpl.lstat(directory);
        if (current.isSymbolicLink())
            throw new Error(errors.symlink ?? DEFAULT_ERRORS.symlink);
        if (!current.isDirectory())
            throw new Error(errors.unsupportedEntry ?? DEFAULT_ERRORS.unsupportedEntry);
        const entries = await fsImpl.readdir(directory, { withFileTypes: true });
        // Bound parallel metadata lookups; count and validate every entry before
        // traversing any admitted directory. No symlink or byte-limit shortcuts.
        for (let offset = 0; offset < entries.length; offset += 8) {
            const batch = entries.slice(offset, offset + 8);
            entryCount += batch.length;
            if (entryCount > MAX_RELEASE_TREE_ENTRIES)
                throw new Error(errors.entryLimit ?? DEFAULT_ERRORS.entryLimit);
            const inspected = await Promise.all(batch.map(async (entry) => {
                const absolute = path.join(directory, entry.name);
                return { absolute, stat: await fsImpl.lstat(absolute) };
            }));
            for (const { absolute, stat } of inspected) {
                if (stat.isSymbolicLink())
                    throw new Error(errors.symlink ?? DEFAULT_ERRORS.symlink);
                if (stat.isDirectory())
                    stack.push(absolute);
                else if (stat.isFile()) {
                    totalBytes += stat.size;
                    if (totalBytes > MAX_RELEASE_TREE_BYTES)
                        throw new Error(errors.byteLimit ?? DEFAULT_ERRORS.byteLimit);
                }
                else
                    throw new Error(errors.unsupportedEntry ?? DEFAULT_ERRORS.unsupportedEntry);
            }
        }
    }
    return Object.freeze({ [countName]: entryCount, totalBytes });
}
