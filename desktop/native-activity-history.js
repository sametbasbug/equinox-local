import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isCanonicalPrivateDirectoryPath } from "./private-directory.js";
const MAX_ITEMS = 240;
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_AGE = 30 * 24 * 60 * 60_000;
const routePattern = /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/([A-Za-z0-9-]{8,160})\/?$/u;
// Terminal results only, with the exact already-verified invocation identity.
// Never interpret the projected text as an executable or instruction.
function validated(pathname, input) {
    const route = routePattern.exec(pathname);
    if (!route || !input || typeof input !== "object" || Array.isArray(input))
        return null;
    const { owner, id, signature, placement } = input;
    if (typeof owner !== "string" || owner.length > 1000 || typeof id !== "string" || !id || id.length > 200 ||
        /[\x00-\x1f\x7f]/u.test(id) || typeof signature !== "string" || Buffer.byteLength(signature, "utf8") > 300_000)
        return null;
    try {
        const keys = JSON.parse(owner);
        if (!Array.isArray(keys) || keys.length !== 4 || keys[0] !== route[1] || keys[1] !== keys[3] ||
            keys.some(v => typeof v !== "string" || !v || v.length > 200 || /[\x00-\x1f\x7f]/u.test(v)))
            return null;
        const d = JSON.parse(signature);
        if (!d || d.operation !== "terminal_exec" || !["success", "complete", "failed", "cancelled", "background"].includes(String(d.state)) ||
            typeof d.command !== "string" || !d.command || d.command.length > 12000 ||
            !["stdout", "stderr", "result", "error"].every(k => typeof d[k] === "string" && String(d[k]).length <= 24000) ||
            typeof d.truncated !== "boolean" ||
            !(d.exit === null || Number.isSafeInteger(d.exit)) ||
            !(d.duration === null || (typeof d.duration === "number" && Number.isFinite(d.duration) && d.duration >= 0)))
            return null;
        const anchor = (value) => typeof value === "string" && /^(?:progress|body|selection|prose):[A-Za-z0-9_-]{1,200}$/u.test(value);
        let position;
        if (placement && typeof placement === "object" && !Array.isArray(placement)) {
            const p = placement;
            if ((p.after === null || anchor(p.after)) && (p.before === undefined || anchor(p.before)) && Number.isSafeInteger(p.order) && Number(p.order) > 0) {
                const aliases = (value) => Array.isArray(value) && value.length <= 6 && value.every(anchor) ? [...new Set(value)] : [];
                const afterAliases = p.after ? aliases(p.afterAliases) : [], beforeAliases = p.before ? aliases(p.beforeAliases) : [];
                position = { after: p.after, order: Number(p.order), ...(p.before !== undefined ? { before: p.before } : {}), ...(afterAliases.length ? { afterAliases } : {}), ...(beforeAliases.length ? { beforeAliases } : {}), ...(p.observed === true ? { observed: true } : {}), ...(p.stream === true ? { stream: true } : {}) };
            }
        }
        return { owner, id, ...(position ? { placement: position } : {}), signature: JSON.stringify({ operation: d.operation, state: d.state, command: d.command,
                stdout: d.stdout, stderr: d.stderr, result: d.result, error: d.error, truncated: d.truncated, exit: d.exit, duration: d.duration,
                ...(typeof d.processId === "string" && /^proc-[a-zA-Z0-9_-]{6,80}$/u.test(d.processId) ? { processId: d.processId } : {}) }) };
    }
    catch {
        return null;
    }
}
/** Bounded role-local command history. Invalid storage disables persistence,
 * never the live native activity timeline. No OS credential-store access. */
export function createNativeActivityHistory(directory, initialEnabled) {
    const file = path.join(directory, "native-command-history.json");
    const legacyFile = path.join(directory, "native-command-history.enc");
    let enabled = false, failed = false, epoch = 0, nextPruneAt = 0;
    let received = 0, validCount = 0;
    let tail = Promise.resolve();
    function enqueue(action) {
        const work = tail.then(action);
        tail = work.catch(() => { });
        return work;
    }
    let records = [];
    const privateDirectory = () => {
        if (!isCanonicalPrivateDirectoryPath(directory))
            throw new Error("Unsafe history directory.");
        const stat = fs.lstatSync(directory);
        if (!stat.isDirectory() || stat.isSymbolicLink() || (process.platform !== "win32" &&
            (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)))
            throw new Error("History directory is not private.");
    };
    const checkFile = (target = file) => {
        privateDirectory();
        try {
            const stat = fs.lstatSync(target);
            if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 ||
                (process.platform !== "win32" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)))
                throw new Error("Unsafe history file.");
            return stat;
        }
        catch (error) {
            if (error instanceof Error && "code" in error && error.code === "ENOENT")
                return null;
            throw error;
        }
    };
    function prune() {
        const cutoff = Date.now() - MAX_AGE;
        nextPruneAt = Date.now() + 60 * 60_000;
        records = records.filter(x => x.at >= cutoff && x.at <= Date.now() + 60_000).sort((a, b) => a.at - b.at).slice(-MAX_ITEMS);
        // Bound size without serializing the entire array for each evicted record.
        let bytes = 2 + records.reduce((n, x) => n + Buffer.byteLength(JSON.stringify(x), "utf8") + 1, 0);
        while (records.length && bytes > MAX_BYTES)
            bytes -= Buffer.byteLength(JSON.stringify(records.shift()), "utf8") + 1;
    }
    async function persist() {
        prune();
        checkFile();
        const temporary = path.join(directory, ".native-command-history-" + randomUUID() + ".tmp");
        try {
            const serialized = JSON.stringify(records);
            checkFile();
            const fd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), 0o600);
            try {
                fs.writeFileSync(fd, serialized, "utf8");
                fs.fsyncSync(fd);
            }
            finally {
                fs.closeSync(fd);
            }
            fs.renameSync(temporary, file);
        }
        finally {
            try {
                fs.unlinkSync(temporary);
            }
            catch { /* only owned temporary */ }
        }
    }
    function clearFile() {
        if (checkFile())
            fs.unlinkSync(file);
        if (checkFile(legacyFile))
            fs.unlinkSync(legacyFile);
        records = [];
        failed = false;
    }
    async function activate() {
        const stat = checkFile();
        records = [];
        if (stat) {
            if (stat.size < 1 || stat.size > MAX_BYTES)
                throw new Error("Invalid command history.");
            const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
            let serialized;
            try {
                const opened = fs.fstatSync(fd);
                if (!opened.isFile() || opened.ino !== stat.ino || opened.size !== stat.size || opened.nlink !== 1)
                    throw new Error("History changed.");
                serialized = fs.readFileSync(fd, "utf8");
            }
            finally {
                fs.closeSync(fd);
            }
            const parsed = JSON.parse(serialized);
            if (!Array.isArray(parsed) || parsed.length > MAX_ITEMS)
                throw new Error("Invalid command history.");
            records = parsed.flatMap((x) => {
                const item = typeof x?.pathname === "string" ? validated(x.pathname, x) : null;
                return item && Number.isSafeInteger(x.at) ? [{ ...item, pathname: x.pathname.replace(/\/+$/u, ""), at: x.at }] : [];
            });
            const before = parsed.length;
            prune();
            if (records.length !== before)
                await persist();
        }
        enabled = true;
        failed = false;
    }
    const ready = initialEnabled ? enqueue(async () => { try {
        await activate();
    }
    catch {
        failed = true;
        enabled = false;
        records = [];
    } }) : Promise.resolve();
    const currentRecords = () => records.filter(x => x.at >= Date.now() - MAX_AGE);
    return {
        ready: () => ready,
        epoch: () => epoch,
        diagnostics: () => ({ received, valid: validCount }),
        status: () => ({ enabled, available: !failed, count: currentRecords().length }),
        setEnabled(value) {
            epoch++;
            return enqueue(async () => {
                if (value) {
                    if (!enabled || failed)
                        await activate();
                }
                else {
                    enabled = false;
                    clearFile();
                }
            });
        },
        clear() {
            epoch++;
            return enqueue(async () => clearFile());
        },
        read(pathname) {
            pathname = pathname.replace(/\/+$/u, "");
            if (!enabled || failed || !routePattern.test(pathname))
                return [];
            return currentRecords().filter(x => x.pathname === pathname).map(({ owner, id, signature, placement }) => ({ owner, id, signature, ...(placement ? { placement } : {}) }));
        },
        merge(pathname, input, expectedEpoch) {
            pathname = pathname.replace(/\/+$/u, "");
            if (!enabled || failed || expectedEpoch !== epoch || !Array.isArray(input) || input.length > 32 ||
                (!input.length && Date.now() < nextPruneAt))
                return Promise.resolve();
            return enqueue(async () => {
                if (!enabled || failed || expectedEpoch !== epoch)
                    return;
                const before = records.length;
                if (Date.now() >= nextPruneAt)
                    prune();
                let changed = before !== records.length;
                received = Math.min(10000, received + input.length);
                for (const raw of input) {
                    const item = validated(pathname, raw);
                    if (!item)
                        continue;
                    validCount = Math.min(10000, validCount + 1);
                    const previous = records.find(x => x.pathname === pathname && x.owner === item.owner && x.id === item.id);
                    if (previous?.signature === item.signature && JSON.stringify(previous.placement) === JSON.stringify(item.placement ?? previous.placement))
                        continue;
                    if (previous) {
                        previous.signature = item.signature;
                        if (item.placement)
                            previous.placement = item.placement;
                    }
                    else
                        records.push({ ...item, pathname, at: Date.now() });
                    changed = true;
                }
                if (changed)
                    try {
                        await persist();
                    }
                    catch {
                        failed = true;
                    }
            });
        },
    };
}
