// Role-local, bounded Assistant tab metadata. Never persist drafts, cookies,
// message contents, or worker/reviewer views (their task owner restores them).
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
const MAX_BYTES = 32768;
const MAX_TABS = 24;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const empty = () => ({ version: 1, activeId: null, tabs: [] });
export function restorableAssistantUrl(value) {
    if (typeof value !== "string" || value.length > 400)
        return null;
    try {
        const url = new URL(value);
        if (url.origin !== "https://chatgpt.com" || url.username || url.password ||
            url.searchParams.get("temporary-chat") === "true")
            return null;
        if (url.pathname === "/" || /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9-]{8,160}\/?$/u.test(url.pathname) ||
            /^\/g\/[A-Za-z0-9_-]{8,160}(?:\/project)?\/?$/u.test(url.pathname))
            return url.origin + (url.pathname === "/" ? "/" : url.pathname.replace(/\/$/u, ""));
    }
    catch { /* No arbitrary URL is restored. */ }
    return null;
}
function normalize(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return null;
    const input = value;
    if (input.version !== 1 || !Array.isArray(input.tabs) || input.tabs.length > MAX_TABS)
        return null;
    const tabs = [];
    for (const tab of input.tabs) {
        if (!tab || typeof tab !== "object" || typeof tab.id !== "string" || !UUID.test(tab.id) ||
            typeof tab.instanceId !== "string" || !tab.instanceId.startsWith("native-") || !UUID.test(tab.instanceId.slice(7)) ||
            !Number.isSafeInteger(tab.tabId) || tab.tabId < 1 || !restorableAssistantUrl(tab.url) ||
            tabs.some(row => row.id === tab.id || row.instanceId === tab.instanceId || row.tabId === tab.tabId))
            return null;
        tabs.push({ id: tab.id, instanceId: tab.instanceId, tabId: tab.tabId, url: restorableAssistantUrl(tab.url) });
    }
    if (input.activeId !== null && !tabs.some(tab => tab.id === input.activeId))
        return null;
    return { version: 1, activeId: input.activeId ?? null, tabs };
}
export function openAssistantSession(directory) {
    const file = path.join(directory, "assistant-session.json");
    const noFollow = fs.constants.O_NOFOLLOW || 0;
    let available = true;
    const privateFile = (stat) => stat.isFile() && stat.nlink === 1 && stat.size <= MAX_BYTES &&
        (process.platform === "win32" || (stat.uid === process.getuid?.() && (stat.mode & 0o077) === 0));
    const checkDirectory = () => {
        const stat = fs.lstatSync(directory);
        if (!stat.isDirectory() || stat.isSymbolicLink() || (process.platform === "win32" ? path.win32.relative(directory, fs.realpathSync(directory)) !== "" : fs.realpathSync(directory) !== directory) ||
            (process.platform !== "win32" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)))
            throw new Error("Unsafe Assistant session directory.");
    };
    let current = empty();
    try {
        checkDirectory();
        const fd = fs.openSync(file, fs.constants.O_RDONLY | noFollow | (fs.constants.O_NONBLOCK ?? 0));
        try {
            const stat = fs.fstatSync(fd);
            if (!privateFile(stat))
                throw new Error("Unsafe Assistant session.");
            const buffer = Buffer.alloc(MAX_BYTES + 1);
            let count = 0;
            while (count < buffer.length) {
                const n = fs.readSync(fd, buffer, count, buffer.length - count, count);
                if (!n)
                    break;
                count += n;
            }
            const after = fs.fstatSync(fd);
            if (count !== stat.size || count > MAX_BYTES || !privateFile(after) || after.size !== stat.size ||
                after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs)
                throw new Error("Assistant session changed.");
            const value = normalize(JSON.parse(buffer.subarray(0, count).toString("utf8")));
            if (!value)
                throw new Error("Invalid Assistant session.");
            current = value;
        }
        finally {
            fs.closeSync(fd);
        }
    }
    catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
            available = false;
    }
    return {
        read: () => structuredClone(current),
        write(value) {
            if (!available)
                return false;
            const next = normalize(value);
            if (!next)
                return false;
            const content = JSON.stringify(next) + "\n";
            if (Buffer.byteLength(content) > MAX_BYTES)
                return false;
            if (JSON.stringify(next) === JSON.stringify(current))
                return true;
            const temp = path.join(directory, ".assistant-session-" + randomUUID() + ".tmp");
            try {
                checkDirectory();
                try {
                    if (!privateFile(fs.lstatSync(file)))
                        throw new Error("Unsafe Assistant session target.");
                }
                catch (error) {
                    if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
                        throw error;
                }
                const fd = fs.openSync(temp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | noFollow, 0o600);
                try {
                    fs.writeFileSync(fd, content);
                    fs.fsyncSync(fd);
                }
                finally {
                    fs.closeSync(fd);
                }
                fs.renameSync(temp, file);
                if (process.platform !== "win32") {
                    const parent = fs.openSync(directory, fs.constants.O_RDONLY | noFollow);
                    try {
                        fs.fsyncSync(parent);
                    }
                    finally {
                        fs.closeSync(parent);
                    }
                }
                current = next;
                return true;
            }
            catch {
                available = false;
                return false;
            }
            finally {
                try {
                    fs.unlinkSync(temp);
                }
                catch { /* only our temporary file */ }
            }
        },
    };
}
