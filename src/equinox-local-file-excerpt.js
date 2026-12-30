import "./equinox-local-agent-result-projections.js";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import * as z from "zod/v4";
import { readBoundedNormalFile, sameStableFile } from "./equinox-local-safe-file.js";
const MAX_FILE_BYTES = 256 * 1024;
const MAX_RANGE_READ_BYTES = 2 * 1024 * 1024;
const DEFAULT_RANGE_OUTPUT_BYTES = 48_000;
const pathSchema = z.string().min(1).max(4096);
const startSchema = z.number().int().min(1).max(1_000_000);
const countSchema = z.number().int().min(1).max(1000);
const rangeSchema = z.object({
    path: pathSchema,
    start_line: startSchema.optional(),
    line_count: countSchema.optional(),
    include_hash: z.boolean().optional(),
}).strict();
export const fileExcerptSchema = z.object({
    project: z.string().min(1).max(1024),
    path: pathSchema.optional().describe("One project-relative ordinary text file. Use path OR ranges, not both."),
    start_line: startSchema.default(1).describe("Single range start, or default start for ranges."),
    line_count: countSchema.default(80).describe("Single range length, or default length for ranges."),
    include_hash: z.boolean().default(false).describe("Include the observed full ordinary-file SHA-256; a range can override this default."),
    ranges: z.array(rangeSchema).min(1).max(12).optional().describe("Known file ranges in the same project; text and optional SHA-256 from stable snapshots, ordered results. Use instead of path."),
    max_output_bytes: z.number().int().min(4000).max(128000).optional().describe("Ranges mode only: combined UTF-8 JSON byte budget (default 48000); never clip a line. Incomplete ranges report nextStartLine."),
}).strict().superRefine((input, context) => {
    if (Boolean(input.path) === Boolean(input.ranges))
        context.addIssue({ code: "custom", message: "Specify either path or ranges, not both." });
    if (input.path && input.max_output_bytes !== undefined)
        context.addIssue({ code: "custom", message: "max_output_bytes is for ranges mode; the existing single-path receipt is unchanged." });
});
function inside(root, candidate) {
    const relative = path.relative(root, candidate);
    return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep));
}
function ordinary(stat) {
    return stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && stat.ino !== 0;
}
async function guarded(relative, options) {
    const absolute = await options.resolvePath(relative);
    if (!inside(options.root, absolute) || path.relative(path.resolve(options.root, relative), absolute) !== "") {
        throw new Error("File excerpt requires an ordinary canonical project file.");
    }
    const stat = await fs.lstat(absolute);
    if (!ordinary(stat))
        throw new Error("File excerpt requires a normal, non-symlink, single-link file.");
    const checked = await options.resolvePath(relative);
    if (!inside(options.root, checked) || path.relative(absolute, checked) !== "")
        throw new Error("File excerpt path redirected.");
    const named = await fs.lstat(checked);
    if (!sameStableFile(stat, named) || !ordinary(named))
        throw new Error("File changed while being inspected.");
    return { absolute: checked, stat: named };
}
async function verifySnapshot(relative, snapshot, options) {
    const after = await guarded(relative, options);
    if (path.relative(snapshot.absolute, after.absolute) !== "" || !sameStableFile(snapshot.stat, after.stat)) {
        throw new Error("File changed or lost access before delivery.");
    }
}
async function readSnapshot(relative, admitted, options, maxBytes = MAX_FILE_BYTES) {
    const { data: bytes, stat } = await readBoundedNormalFile(admitted.absolute, {
        maxBytes, label: "File excerpt", requireSingleLink: true, requireStable: true, expectedStat: admitted.stat,
    });
    const data = bytes.toString("utf8");
    if (!Buffer.from(data, "utf8").equals(bytes) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(data)) {
        throw new Error("File excerpt requires UTF-8 text.");
    }
    const snapshot = { absolute: admitted.absolute, stat, bytes, lines: data.split(/\r?\n/u) };
    await verifySnapshot(relative, snapshot, options);
    return snapshot;
}
function hash(snapshot) {
    return snapshot.sha256 ?? (snapshot.sha256 = createHash("sha256").update(snapshot.bytes).digest("hex"));
}
function legacyReceipt(project, range, snapshot) {
    const start = range.start_line - 1;
    return { project, path: range.path, startLine: range.start_line, totalLines: snapshot.lines.length,
        lines: snapshot.lines.slice(start, start + range.line_count), more: start + range.line_count < snapshot.lines.length,
        ...(range.include_hash ? { sha256: hash(snapshot) } : {}) };
}
function boundedError(error) {
    const message = error instanceof Error ? error.message : String(error);
    return message.slice(0, 500);
}
function budgetRow(range, index) {
    return { index, ok: false, reason: "output_budget", nextStartLine: range.start_line };
}
function rowFor(range, index, snapshot, count, requestedCount) {
    const start = range.start_line - 1;
    return { index, path: range.path, ok: true, startLine: range.start_line, totalLines: snapshot.lines.length,
        lines: snapshot.lines.slice(start, start + count), more: start + count < snapshot.lines.length,
        rangeComplete: count === requestedCount,
        ...(count < requestedCount ? { nextStartLine: range.start_line + count } : {}),
        ...(range.include_hash ? { sha256: hash(snapshot) } : {}) };
}
/** Existing single excerpt and optional same-project multiple ranges. */
export async function readProjectFileExcerpts(input, options) {
    // The legacy single-path response is deliberately byte-for-byte equivalent
    // at rest (including optional hash and EOF/trailing-empty-line semantics).
    if (input.path) {
        const range = { path: input.path, start_line: input.start_line, line_count: input.line_count, include_hash: input.include_hash };
        const admitted = await guarded(range.path, options);
        const snapshot = await readSnapshot(range.path, admitted, options);
        return legacyReceipt(options.projectId, range, snapshot);
    }
    const requested = (input.ranges ?? []).map(range => ({
        path: range.path, start_line: range.start_line ?? input.start_line,
        line_count: range.line_count ?? input.line_count, include_hash: range.include_hash ?? input.include_hash,
    }));
    const budget = input.max_output_bytes ?? DEFAULT_RANGE_OUTPUT_BYTES;
    const rows = requested.map(budgetRow);
    const byPath = new Map();
    const byCanonical = new Map();
    const failedPaths = new Map();
    let readBudgetUsed = 0, filesRead = 0;
    const rootBefore = await fs.lstat(options.root);
    if (!rootBefore.isDirectory() || rootBefore.isSymbolicLink())
        throw new Error("File excerpt project root is unavailable.");
    function receipt() {
        return { project: options.projectId, complete: rows.every(row => row.ok && row.rangeComplete === true),
            filesRead, ranges: rows };
    }
    function fits(index, row) {
        const previous = rows[index];
        rows[index] = row;
        const bytes = Buffer.byteLength(JSON.stringify(receipt()), "utf8");
        rows[index] = previous;
        return bytes <= budget - 48; // reserve filesRead/complete fields' growth during scan
    }
    function putError(index, range, reason, error) {
        const full = { index, path: range.path, ok: false, reason, error };
        const compact = { index, ok: false, reason };
        if (fits(index, full))
            rows[index] = full;
        else if (fits(index, compact))
            rows[index] = compact;
    }
    if (Buffer.byteLength(JSON.stringify(receipt()), "utf8") > budget - 48) {
        return { complete: false, ranges: [], unreturned: requested.length, reason: "output_budget", error: "Increase max_output_bytes; range receipt metadata does not fit." };
    }
    for (const [index, range] of requested.entries()) {
        // If even provenance without lines cannot fit, leave the explicit
        // index-only output-budget receipt without opening another file.
        if (!fits(index, { index, path: range.path, ok: true, startLine: range.start_line, totalLines: 1, lines: [], rangeComplete: false,
            nextStartLine: range.start_line, more: true, ...(range.include_hash ? { sha256: "0".repeat(64) } : {}) }))
            continue;
        let snapshot = byPath.get(range.path);
        if (!snapshot) {
            const priorFailure = failedPaths.get(range.path);
            if (priorFailure) {
                putError(index, range, "unavailable", priorFailure);
                continue;
            }
            try {
                const admitted = await guarded(range.path, options);
                snapshot = byCanonical.get(admitted.absolute);
                if (snapshot && !sameStableFile(admitted.stat, snapshot.stat))
                    throw new Error("File changed between requested ranges.");
                if (!snapshot) {
                    const allowance = Math.min(MAX_FILE_BYTES, MAX_RANGE_READ_BYTES - readBudgetUsed);
                    if (allowance < 1 || admitted.stat.size > allowance) {
                        if (admitted.stat.size > MAX_FILE_BYTES)
                            throw new Error("File excerpt exceeds the 256 KiB file limit.");
                        putError(index, range, "read_budget", "Combined file read budget reached; request fewer files.");
                        continue;
                    }
                    try {
                        snapshot = await readSnapshot(range.path, admitted, options, allowance);
                        readBudgetUsed += snapshot.bytes.length;
                        filesRead++;
                    }
                    catch (error) {
                        // Charge a failed bounded read too; changing files cannot defeat
                        // the aggregate read budget.
                        readBudgetUsed = Math.min(MAX_RANGE_READ_BYTES, readBudgetUsed + allowance);
                        throw error;
                    }
                    byCanonical.set(admitted.absolute, snapshot);
                }
                byPath.set(range.path, snapshot);
            }
            catch (error) {
                const message = boundedError(error);
                failedPaths.set(range.path, message);
                putError(index, range, "unavailable", message);
                continue;
            }
        }
        const start = range.start_line - 1;
        const requestedCount = Math.min(range.line_count, Math.max(0, snapshot.lines.length - start));
        const full = rowFor(range, index, snapshot, requestedCount, requestedCount);
        if (fits(index, full)) {
            rows[index] = full;
            continue;
        }
        // Return only complete original lines. A clipped line is not an exact
        // source excerpt for checked edits. Find largest fitting line prefix.
        let low = 1, high = requestedCount - 1, best;
        while (low <= high) {
            const middle = Math.floor((low + high) / 2);
            const candidate = rowFor(range, index, snapshot, middle, requestedCount);
            if (fits(index, candidate)) {
                best = candidate;
                low = middle + 1;
            }
            else
                high = middle - 1;
        }
        if (best)
            rows[index] = best;
        // Otherwise the initial explicit output-budget row remains; subsequent
        // smaller ranges can still fit. No content is silently lost.
    }
    // Recheck all contributed paths and scope before delivery. This uses the
    // admitted project policy, not a separate live permission authority.
    const invalidatedSnapshots = new Set(), invalidatedPaths = new Set();
    for (const relative of new Set(rows.filter(row => row.ok && row.path).map(row => row.path))) {
        const snapshot = byPath.get(relative);
        if (snapshot && invalidatedSnapshots.has(snapshot))
            continue;
        try {
            if (!snapshot)
                throw new Error("Missing snapshot.");
            await verifySnapshot(relative, snapshot, options);
        }
        catch {
            // Different relative spellings can share a canonical snapshot. If any
            // spelling loses access or changes, all rows from that snapshot are
            // unverified; do not retain a stale row checked earlier under an alias.
            if (snapshot)
                invalidatedSnapshots.add(snapshot);
            else
                invalidatedPaths.add(relative);
        }
    }
    for (const [index, row] of rows.entries()) {
        const snapshot = row.path ? byPath.get(row.path) : undefined;
        if (row.ok && row.path && (invalidatedPaths.has(row.path) || (snapshot && invalidatedSnapshots.has(snapshot)))) {
            rows[index] = { index, ok: false, reason: "changed_before_delivery" };
        }
    }
    try {
        const resolvedRoot = await options.resolvePath(".");
        const currentRoot = await fs.lstat(resolvedRoot);
        if (path.relative(resolvedRoot, options.root) !== "" || !currentRoot.isDirectory() || currentRoot.isSymbolicLink() ||
            currentRoot.dev !== rootBefore.dev || currentRoot.ino !== rootBefore.ino)
            throw new Error("Project root changed.");
    }
    catch {
        return { complete: false, ranges: [], unreturned: requested.length, reason: "scope_changed", error: "File excerpt project lost access or changed before delivery; no content returned." };
    }
    // The final check also covers uncommon, long Unicode project identifiers.
    const result = receipt();
    if (Buffer.byteLength(JSON.stringify(result), "utf8") > budget) {
        return { complete: false, ranges: [], unreturned: requested.length, reason: "output_budget", error: "Increase max_output_bytes; no partial rows returned." };
    }
    return result;
}
