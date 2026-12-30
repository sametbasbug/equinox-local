import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import * as z from "zod/v4";
import { readBoundedNormalFile, writeBoundedUtf8File } from "./equinox-local-safe-file.js";
const MAX_FILE_BYTES = 256 * 1024;
const MAX_INPUT_BYTES = 128 * 1024;
const MAX_TOTAL_FILE_BYTES = 1024 * 1024;
const hunkSchema = z.object({
    before: z.string().min(1).max(24_000).describe("Exact existing text, unique in the file; include enough unchanged context to disambiguate."),
    after: z.string().max(24_000).describe("Replacement including the unchanged context; empty deletes only the matched text."),
}).strict();
export const textPatchSchema = z.object({
    files: z.array(z.object({
        path: z.string().min(1).max(1024).describe("Existing ordinary UTF-8 file, relative to the project root (no symlinks)."),
        expected_sha256: z.string().regex(/^[a-fA-F0-9]{64}$/u).optional().describe("Optional observed whole-file SHA-256, e.g. file_excerpt(include_hash:true)."),
        hunks: z.array(hunkSchema).min(1).max(12).describe("Non-overlapping exact hunks, all matched against the original file."),
    }).strict()).min(1).max(8),
}).strict();
function hash(data) { return createHash("sha256").update(data).digest("hex"); }
function errorMessage(error) { return error instanceof Error ? error.message : String(error); }
function sameIdentity(a, b) {
    return a.dev === b.dev && a.ino === b.ino && a.nlink === 1 && b.nlink === 1 &&
        a.mode === b.mode && a.uid === b.uid && a.gid === b.gid;
}
function isOrdinaryFile(stat) {
    return stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 &&
        stat.ino !== 0 && (stat.mode & 0o7000) === 0;
}
async function inspectPath(relative, options) {
    // Require unambiguous relative path segments even on the other OS.
    if (path.isAbsolute(relative) || path.win32.isAbsolute(relative) || relative.includes(":") ||
        relative.includes("\0") || relative.split(/[\\/]/u).some(part => !part || part === "." || part === "..")) {
        throw new Error("Patch paths must be ordinary project-relative paths without traversal.");
    }
    const requested = path.resolve(options.root, relative);
    const resolved = await options.resolvePath(relative);
    const within = path.relative(options.root, resolved);
    if (!within || path.isAbsolute(within) || within === ".." || within.startsWith(".." + path.sep) ||
        path.relative(requested, resolved) !== "") {
        throw new Error("Patch requires a canonical ordinary file inside the project.");
    }
    // Inspect every component, not just the resolved target; even an in-root
    // symlink/junction is not an ordinary path for an atomic replacement.
    const parts = within.split(path.sep);
    const parents = [];
    let current = options.root;
    for (const part of ["", ...parts.slice(0, -1)]) {
        if (part)
            current = path.join(current, part);
        const st = await fs.lstat(current);
        if (!st.isDirectory() || st.isSymbolicLink() || st.ino === 0)
            throw new Error("Patch parent must be a normal directory.");
        parents.push({ path: current, dev: st.dev, ino: st.ino });
    }
    const stat = await fs.lstat(resolved);
    if (!isOrdinaryFile(stat))
        throw new Error("Patch requires a single-link, ordinary file without special permission bits.");
    if (process.platform !== "win32" && typeof process.getuid === "function" && stat.uid !== process.getuid()) {
        throw new Error("Patch cannot safely preserve ownership of this file.");
    }
    await fs.access(resolved, fsConstants.W_OK);
    return { absolute: resolved, stat, parents };
}
async function validatePath(relative, observed, options) {
    const current = await inspectPath(relative, options);
    if (path.relative(observed.absolute, current.absolute) !== "" || !sameIdentity(observed.stat, current.stat) ||
        current.parents.length !== observed.parents.length ||
        current.parents.some((p, i) => p.dev !== observed.parents[i]?.dev || p.ino !== observed.parents[i]?.ino)) {
        throw new Error("File or parent identity changed; inspect the current file before retrying.");
    }
}
function checkedText(text, label) {
    if (Buffer.from(text, "utf8").toString("utf8") !== text ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text) || text.replace(/\r\n/gu, "").includes("\r")) {
        throw new Error(label + " requires ordinary UTF-8 text without binary control characters or bare CR.");
    }
}
function planHunks(text, hunks) {
    const hasCRLF = text.includes("\r\n");
    if (hasCRLF && text.replace(/\r\n/gu, "").includes("\n"))
        throw new Error("Mixed line endings are not supported by checked patch; inspect with terminal tools.");
    // Preserve a UTF-8 BOM and the original uniform LF/CRLF convention.
    const bom = text.startsWith("\ufeff") ? "\ufeff" : "";
    const body = bom ? text.slice(1) : text;
    const lineEnding = hasCRLF ? "\r\n" : "\n";
    const adapt = (value) => value.replace(/\r\n/gu, "\n").replace(/\n/gu, lineEnding);
    const edits = hunks.map((hunk, index) => {
        checkedText(hunk.before, "Hunk " + (index + 1) + " before");
        checkedText(hunk.after, "Hunk " + (index + 1) + " after");
        const before = adapt(hunk.before), after = adapt(hunk.after);
        if (before === after)
            throw new Error("Hunk " + (index + 1) + " has no changes.");
        const start = body.indexOf(before);
        if (start < 0)
            throw new Error("Hunk " + (index + 1) + " exact context not found; read the current file.");
        if (body.indexOf(before, start + 1) >= 0)
            throw new Error("Hunk " + (index + 1) + " context is ambiguous; add more unchanged context.");
        const lines = (part) => part ? part.split("\n").length : 0;
        return { index, start, end: start + before.length, after,
            summary: { line: body.slice(0, start).split("\n").length, oldLines: lines(before), newLines: lines(after) } };
    }).sort((a, b) => a.start - b.start);
    for (let i = 1; i < edits.length; i++)
        if (edits[i].start < edits[i - 1].end)
            throw new Error("Patch hunks overlap; combine them into one exact hunk.");
    let cursor = 0;
    const pieces = [bom];
    for (const edit of edits) {
        pieces.push(body.slice(cursor, edit.start), edit.after);
        cursor = edit.end;
    }
    pieces.push(body.slice(cursor));
    return { replacement: pieces.join(""), hunks: edits.map(edit => edit.summary) };
}
export async function applyCheckedTextPatch(input, options) {
    const { files } = textPatchSchema.parse(input);
    const inputBytes = files.reduce((sum, file) => sum + file.hunks.reduce((n, h) => n + Buffer.byteLength(h.before) + Buffer.byteLength(h.after), 0), 0);
    if (inputBytes > MAX_INPUT_BYTES)
        throw new Error("Patch input exceeds the 128 KiB text budget.");
    const planned = [];
    const identities = new Set();
    let totalBytes = 0;
    // Preflight ALL paths, complete UTF-8 text, and hunks before first write.
    // No implicit retries, approximate matching, new files, or global replaces.
    for (const file of files) {
        try {
            const observed = await inspectPath(file.path, options);
            const identity = observed.stat.dev + ":" + observed.stat.ino;
            if (identities.has(identity))
                throw new Error("Duplicate file; combine its hunks under one path.");
            identities.add(identity);
            const { data, stat } = await readBoundedNormalFile(observed.absolute, { maxBytes: MAX_FILE_BYTES, label: "Patch file", requireSingleLink: true });
            if (!sameIdentity(stat, observed.stat) || stat.size !== data.length)
                throw new Error("File changed during preflight.");
            const oldSha256 = hash(data);
            if (file.expected_sha256 && file.expected_sha256.toLowerCase() !== oldSha256)
                throw new Error("Whole-file SHA-256 mismatch; read the current file.");
            const text = data.toString("utf8");
            if (!Buffer.from(text, "utf8").equals(data))
                throw new Error("Patch file is not valid UTF-8.");
            checkedText(text, "Patch file");
            const { replacement, hunks } = planHunks(text, file.hunks);
            const bytes = Buffer.byteLength(replacement, "utf8");
            totalBytes += Math.max(bytes, data.length);
            if (bytes > MAX_FILE_BYTES || totalBytes > MAX_TOTAL_FILE_BYTES)
                throw new Error("Patch exceeds the 256 KiB per-file or 1 MiB aggregate file budget.");
            const newSha256 = hash(replacement);
            if (newSha256 === oldSha256)
                throw new Error("Combined patch has no changes.");
            await validatePath(file.path, observed, options);
            planned.push({ relative: file.path, observed, oldSha256, newSha256, replacement, hunks });
        }
        catch (error) {
            return { ok: false, status: "rejected", filesChanged: [], failed: { path: file.path, error: errorMessage(error) }, next: "No files were changed. Inspect the current text/path before retrying." };
        }
    }
    const changed = [];
    for (const [index, edit] of planned.entries()) {
        let publicationAttempted = false;
        const validate = async () => {
            options.assertMutationAllowed();
            await validatePath(edit.relative, edit.observed, options);
        };
        try {
            await validate();
            const receipt = await writeBoundedUtf8File(edit.observed.absolute, {
                content: edit.replacement, expectedSha256: edit.oldSha256, maxBytes: MAX_FILE_BYTES, maxExistingBytes: MAX_FILE_BYTES,
                label: "Patch file", replacementGuard: { stat: edit.observed.stat, validatePath: validate,
                    onPublicationAttempt: () => { publicationAttempted = true; } },
            });
            changed.push({ path: edit.relative, previousSha256: edit.oldSha256, sha256: receipt.sha256, bytes: receipt.bytes, hunks: edit.hunks });
        }
        catch (error) {
            // Before the atomic publication attempt, the target was not changed
            // by this write. Once rename is attempted, the effect may be uncertain.
            return { ok: false, status: publicationAttempted ? "uncertain" : changed.length ? "partial" : "rejected", filesChanged: changed,
                failed: { path: edit.relative, error: errorMessage(error), writeAttempted: publicationAttempted,
                    ...(publicationAttempted ? { previousSha256: edit.oldSha256, plannedSha256: edit.newSha256 } : {}) },
                notAttempted: planned.slice(index + 1).map(item => item.relative),
                next: publicationAttempted ? "Inspect the failed path and prior receipts before retrying. The failed write may have happened." :
                    changed.length ? "Inspect the current path before retrying. Earlier listed files were changed; later files were not attempted." :
                        "No target files were changed by this patch. Inspect the current path before retrying." };
        }
    }
    return { ok: true, status: "applied", filesChanged: changed };
}
