import "./equinox-local-agent-result-projections.js";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import * as z from "zod/v4";
import { readBoundedNormalFile, sameStableFile } from "./equinox-local-safe-file.js";
import { isSensitiveAgentName, hasUnsafeWindowsPathSegment } from "./equinox-local-agent-path-policy.js";
const MAX_FILE_BYTES = 256 * 1024;
const MAX_READ_BYTES = 16 * 1024 * 1024;
const MAX_LINE_CHARS = 1000;
const MAX_DEPTH = 48;
const MAX_SCAN_MS = 5000;
const GENERATED_DIRECTORIES = new Set(["node_modules", ".venv", ".cache", ".next", ".nuxt", "coverage"]);
function normalRelative(input, allowRoot = false) {
    if (allowRoot && input === ".")
        return ".";
    if (!input || path.isAbsolute(input) || path.win32.isAbsolute(input) || /[\u0000-\u001f\u007f:]/u.test(input) ||
        hasUnsafeWindowsPathSegment(input)) {
        throw new Error("Search scope and cursor paths must be project-relative, without traversal.");
    }
    const parts = input.replaceAll("\\", "/").split("/").filter(part => part && part !== ".");
    if (parts.some(part => part === ".." || isSensitiveAgentName(part)))
        throw new Error("Search scope and cursor paths must be project-relative, without traversal.");
    if (!parts.length) {
        if (allowRoot)
            return ".";
        throw new Error("Search cursor must identify a file.");
    }
    return parts.join("/");
}
function validateGlob(value) {
    if (value.startsWith("/") || /[\u0000-\u001f\u007f:]/u.test(value) ||
        ["\\", "[", "]", "{", "}", "!"].some(char => value.includes(char)))
        return false;
    const segments = value.split("/");
    return segments.length <= 20 && segments.every(segment => Boolean(segment) && segment !== "." && segment !== ".." &&
        (!segment.includes("**") || segment === "**"));
}
const globSchema = z.string().min(1).max(160).refine(validateGlob, "Use ordinary relative globs with *, ?, and ** segments; no traversal, regex, or brace expansion.");
export const projectSearchSchema = z.object({
    scope: z.string().min(1).max(1024).default(".").describe("Project-relative directory or exact file; narrow scope for large projects."),
    query: z.string().min(1).max(500).refine(value => !/[\u0000\r\n]/u.test(value), "Use a single-line literal query.").optional().describe("Literal text, not regex. Omit to list matching ordinary file paths without reading contents."),
    include_globs: z.array(globSchema).min(1).max(8).default(["**"]).describe("A pattern without / matches a basename at any depth; / patterns match relative paths."),
    exclude_globs: z.array(globSchema).max(8).default([]).describe("Optional file/dir exclusions; matched directories are skipped."),
    case_sensitive: z.boolean().default(true),
    context_lines: z.number().int().min(0).max(12).default(2).describe("Lines before/after a match; overlapping windows are merged."),
    include_hash: z.boolean().default(false).describe("Return the stable observed whole-file SHA-256 for matched text files."),
    limit: z.number().int().min(1).max(100).default(30).describe("Maximum matching lines (or paths in file-list mode)."),
    max_output_bytes: z.number().int().min(4000).max(96000).default(16000).describe("Bound the UTF-8 JSON receipt, including context; clipped lines are indicated."),
    scan_limit: z.number().int().min(1).max(4000).default(1500).describe("Bound eligible file inspection; a separate time, entry and cumulative byte limit applies."),
    include_hidden: z.boolean().default(false).describe("Include hidden entries; protected paths still refused. An explicitly scoped hidden directory can be searched."),
    include_generated: z.boolean().default(false).describe("Include common bulky generated directories, e.g. node_modules; an explicit scope can also select one."),
    cursor: z.object({ path: z.string().min(1).max(1024), line: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), scan_key: z.string().regex(/^[a-f0-9]{16}$/u) }).strict().optional().describe("Continue a result-limited live scan with the same scope/query/globs; use the returned nextCursor."),
}).strict();
function segmentMatch(pattern, value) {
    // Bounded wildcard matching; no user-supplied regex/backtracking.
    let p = 0, v = 0, star = -1, mark = 0;
    while (v < value.length) {
        if (p < pattern.length && pattern[p] !== "*" && (pattern[p] === "?" || pattern[p] === value[v])) {
            p++;
            v++;
            continue;
        }
        if (pattern[p] === "*") {
            star = p++;
            mark = v;
            continue;
        }
        if (star >= 0) {
            p = star + 1;
            v = ++mark;
            continue;
        }
        return false;
    }
    while (pattern[p] === "*")
        p++;
    return p === pattern.length;
}
function matchesGlob(pattern, relative) {
    const parts = relative.split("/");
    if (!pattern.includes("/"))
        return segmentMatch(pattern, parts.at(-1));
    const glob = pattern.split("/");
    // DP for literal segments and whole-segment **.
    let row = Array(parts.length + 1).fill(false);
    row[0] = true;
    for (const token of glob) {
        const next = Array(parts.length + 1).fill(false);
        if (token === "**") {
            next[0] = row[0];
            for (let i = 1; i <= parts.length; i++)
                next[i] = Boolean(row[i] || next[i - 1]);
        }
        else {
            for (let i = 1; i <= parts.length; i++)
                next[i] = Boolean(row[i - 1] && segmentMatch(token, parts[i - 1]));
        }
        row = next;
    }
    return row[parts.length] === true;
}
function comparePaths(a, b) {
    const A = a.split("/"), B = b.split("/");
    for (let i = 0; i < Math.min(A.length, B.length); i++) {
        if (A[i] < B[i])
            return -1;
        if (A[i] > B[i])
            return 1;
    }
    return A.length - B.length;
}
function isWithin(root, candidate) {
    const rel = path.relative(root, candidate);
    return rel === "" || (!path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep));
}
function sameDirectory(a, b) {
    return a.isDirectory() && b.isDirectory() && !a.isSymbolicLink() && !b.isSymbolicLink() &&
        a.dev === b.dev && a.ino === b.ino && a.mode === b.mode && a.uid === b.uid && a.gid === b.gid &&
        a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}
function safeDirName(value) {
    return value.length > 0 && value !== "." && value !== ".." && !/[\\/:\u0000-\u001f\u007f]/u.test(value) &&
        !hasUnsafeWindowsPathSegment(value) && !isSensitiveAgentName(value);
}
function utf8Text(data) {
    const text = data.toString("utf8");
    if (!Buffer.from(text, "utf8").equals(data) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text))
        return null;
    return text;
}
function makeRow(relative, data, lines, matchLines, radius, requestedRadius, sha256, query, caseSensitive, lineCap) {
    const intervals = [];
    for (const line of matchLines) {
        const start = Math.max(1, line - radius), end = Math.min(lines.length, line + radius);
        const prior = intervals.at(-1);
        if (prior && start <= prior.end + 1)
            prior.end = Math.max(end, prior.end);
        else
            intervals.push({ start, end });
    }
    const matches = new Set(matchLines);
    const excerpts = intervals.map(({ start, end }) => {
        const clippedLines = [];
        const excerpt = lines.slice(start - 1, end).map((line, index) => {
            if (line.length <= lineCap)
                return line;
            const number = start + index;
            clippedLines.push(number);
            const at = matches.has(number) ? (caseSensitive ? line : line.toLowerCase()).indexOf(query) : -1;
            // Clipped previews are never exact hunk material. Center long matches.
            const from = at >= 0 ? Math.max(0, at - Math.floor(lineCap / 3)) : 0;
            return line.slice(from, from + lineCap);
        });
        return { startLine: start, lines: excerpt, ...(clippedLines.length ? { clippedLines } : {}) };
    });
    return { path: relative, bytes: data.length, totalLines: lines.length, matchLines, excerpts,
        ...(sha256 ? { sha256 } : {}),
        ...(radius < requestedRadius ? { contextReduced: true } : {}) };
}
export async function searchProject(input, options) {
    const args = projectSearchSchema.parse(input);
    if (!options.projectId)
        throw new Error("Search requires the admitted project identity.");
    const scope = normalRelative(args.scope, true);
    const query = args.query ? (args.case_sensitive ? args.query : args.query.toLowerCase()) : null;
    const scanKey = createHash("sha256").update(JSON.stringify({
        project: options.projectId, root: options.root, scope, query, caseSensitive: args.case_sensitive, include: [...args.include_globs].sort(), exclude: [...args.exclude_globs].sort(),
        hidden: args.include_hidden, generated: args.include_generated,
    })).digest("hex").slice(0, 16);
    const cursor = args.cursor ? { path: normalRelative(args.cursor.path), line: args.cursor.line, scan_key: args.cursor.scan_key } : null;
    if (cursor && (cursor.scan_key !== scanKey || (scope !== "." && cursor.path !== scope && !cursor.path.startsWith(scope + "/")) ||
        (args.query ? cursor.line < 1 : cursor.line !== 0)))
        throw new Error("Cursor does not match the search scope/query/filters.");
    if (args.include_hash && !args.query)
        throw new Error("include_hash requires a literal content query.");
    const results = [];
    const observedRows = new Map();
    const skipped = { hidden: 0, generated: 0, protectedOrNonordinary: 0, unverified: 0, nonText: 0, tooLarge: 0, depth: 0, changedOrUnreadable: 0 };
    const started = performance.now();
    const maxEntries = Math.min(24000, Math.max(2000, args.scan_limit * 8));
    let visitedEntries = 0, scannedFiles = 0, readBytes = 0, readBudgetUsed = 0, matchCount = 0, resultBytes = 0;
    let reason = null, lastCursor = null;
    // Keep fixed metadata plus the actual potential cursor path in budget.
    const rowBudget = args.max_output_bytes - 800 - Buffer.byteLength(JSON.stringify(scope), "utf8");
    const timedOut = () => performance.now() - started >= MAX_SCAN_MS;
    const shouldStop = () => {
        if (reason)
            return true;
        if (timedOut()) {
            reason = "time_limit";
            return true;
        }
        return false;
    };
    function beforeCursor(relative) {
        return Boolean(cursor && comparePaths(relative, cursor.path) < 0);
    }
    function pruneDirectory(relative) {
        return Boolean(cursor && relative !== "." && !cursor.path.startsWith(relative + "/") && comparePaths(relative, cursor.path) < 0);
    }
    async function guarded(relative) {
        const absolute = path.resolve(options.root, relative);
        if (!isWithin(options.root, absolute))
            throw new Error("Outside project.");
        const resolved = await options.resolvePath(relative);
        if (!isWithin(options.root, resolved) || path.relative(absolute, resolved) !== "")
            throw new Error("Noncanonical project path.");
        const stat = await fs.lstat(resolved);
        if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()) || stat.ino === 0)
            throw new Error("Not an ordinary project entry.");
        // Verify the canonical name again after lstat. Never read a descriptor
        // that differs from this guarded snapshot even if the name is swapped.
        const verified = await options.resolvePath(relative);
        if (!isWithin(options.root, verified) || path.relative(resolved, verified) !== "")
            throw new Error("Project entry redirected.");
        const named = await fs.lstat(verified);
        if (!(stat.isDirectory() ? sameDirectory(stat, named) : sameStableFile(stat, named)))
            throw new Error("Project entry changed.");
        return { absolute: verified, stat: named };
    }
    function rowFits(row, lastLine) {
        const bytes = Buffer.byteLength(JSON.stringify(row), "utf8") + (results.length ? 1 : 0);
        const cursorBytes = Buffer.byteLength(JSON.stringify({ path: row.path, line: lastLine, scan_key: scanKey }), "utf8");
        return resultBytes + bytes + cursorBytes <= rowBudget;
    }
    function append(row, lastLine, count, observed) {
        if (!rowFits(row, lastLine)) {
            reason = "output_limit";
            return false;
        }
        results.push(row);
        observedRows.set(row.path, observed);
        resultBytes += Buffer.byteLength(JSON.stringify(row), "utf8") + (results.length > 1 ? 1 : 0);
        lastCursor = { path: row.path, line: lastLine, scan_key: scanKey };
        matchCount += count;
        return true;
    }
    async function inspectFile(relative, absolute, stat) {
        if (shouldStop() || beforeCursor(relative) || !args.include_globs.some(g => matchesGlob(g, relative)) ||
            args.exclude_globs.some(g => matchesGlob(g, relative)))
            return;
        if (cursor?.path === relative && !query)
            return;
        if (scannedFiles >= args.scan_limit) {
            reason = "scan_limit";
            return;
        }
        scannedFiles++;
        if (stat.nlink !== 1) {
            skipped.protectedOrNonordinary++;
            return;
        }
        if (!query) {
            if (matchCount >= args.limit) {
                reason = "result_limit";
                return;
            }
            append({ path: relative, bytes: stat.size }, 0, 1, stat);
            return;
        }
        if (stat.size > MAX_FILE_BYTES) {
            skipped.tooLarge++;
            return;
        }
        const allowance = Math.min(MAX_READ_BYTES - readBudgetUsed, MAX_FILE_BYTES);
        if (allowance < 1 || stat.size > allowance) {
            reason = "read_budget";
            return;
        }
        let data, charged = 0;
        try {
            const observed = await readBoundedNormalFile(absolute, { maxBytes: allowance, label: "Project search", requireSingleLink: true, requireStable: true, expectedStat: stat });
            readBytes += observed.data.length;
            charged = observed.data.length;
            readBudgetUsed += charged;
            const after = await guarded(relative);
            if (!sameStableFile(stat, observed.stat) || !sameStableFile(observed.stat, after.stat))
                throw new Error("Changed during read.");
            data = observed.data;
        }
        catch {
            // Charge the possible amount of a failed bounded read too.
            readBudgetUsed = Math.min(MAX_READ_BYTES, readBudgetUsed + allowance - charged);
            skipped.changedOrUnreadable++;
            return;
        }
        if (shouldStop())
            return;
        const value = utf8Text(data);
        if (value === null) {
            skipped.nonText++;
            return;
        }
        // A case-sensitive single-line literal absent from the entire validated
        // string cannot match any line. Avoid allocating thousands of line
        // objects for the common nonmatching file, after all admission checks.
        // Case-insensitive search keeps per-line Unicode case folding unchanged.
        if (args.case_sensitive && !value.includes(query))
            return;
        const lines = value.split(/\r?\n/u);
        const matches = [];
        const start = cursor?.path === relative ? cursor.line : 0;
        const cap = args.limit - matchCount;
        for (let index = start; index < lines.length && matches.length <= cap; index++) {
            const line = lines[index];
            if ((args.case_sensitive ? line : line.toLowerCase()).includes(query))
                matches.push(index + 1);
        }
        if (!matches.length)
            return;
        if (cap === 0) {
            reason = "result_limit";
            return;
        }
        const desired = matches.slice(0, cap);
        // Keep useful results within the budget. Reduce match count first,
        // then context radius for a single match, with explicit clipping.
        let count = desired.length, radius = args.context_lines, lineCap = MAX_LINE_CHARS;
        const sha256 = args.include_hash ? createHash("sha256").update(data).digest("hex") : undefined;
        while (count > 0) {
            const selected = desired.slice(0, count);
            const row = makeRow(relative, data, lines, selected, radius, args.context_lines, sha256, query, args.case_sensitive, lineCap);
            if (rowFits(row, selected.at(-1))) {
                append(row, selected.at(-1), selected.length, stat);
                if (selected.length < desired.length)
                    reason = "output_limit";
                else if (matches.length > cap)
                    reason = "result_limit";
                return;
            }
            if (count > 1) {
                count = Math.max(1, Math.floor(count / 2));
                continue;
            }
            if (radius > 0) {
                radius = Math.floor(radius / 2);
                continue;
            }
            if (lineCap > 125) {
                lineCap = Math.floor(lineCap / 2);
                continue;
            }
            reason = "output_limit";
            return;
        }
    }
    async function walk(relative, depth, known) {
        if (shouldStop())
            return;
        if (depth > MAX_DEPTH) {
            skipped.depth++;
            return;
        }
        if (relative !== scope && args.exclude_globs.some(g => matchesGlob(g, relative)))
            return;
        let candidate;
        try {
            candidate = known ?? await guarded(relative);
        }
        catch {
            skipped.unverified++;
            return;
        }
        if (candidate.stat.isFile()) {
            await inspectFile(relative, candidate.absolute, candidate.stat);
            return;
        }
        if (pruneDirectory(relative))
            return;
        const entries = [];
        try {
            const dir = await fs.opendir(candidate.absolute, { bufferSize: 64 });
            try {
                const openedPath = await guarded(relative);
                if (!sameDirectory(candidate.stat, openedPath.stat))
                    throw new Error("Directory changed while opening.");
                while (!shouldStop()) {
                    if (visitedEntries >= maxEntries) {
                        reason = "entry_limit";
                        break;
                    }
                    const entry = await dir.read();
                    if (!entry)
                        break;
                    visitedEntries++;
                    entries.push(entry);
                }
            }
            finally {
                await dir.close().catch(() => { });
            }
            // Discard a changed/redirected directory listing. Names are only
            // returned after each candidate passes its own path/file checks.
            const after = await guarded(relative);
            if (!sameDirectory(candidate.stat, after.stat)) {
                skipped.changedOrUnreadable++;
                return;
            }
        }
        catch {
            skipped.changedOrUnreadable++;
            return;
        }
        if (reason)
            return;
        entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
        for (const entry of entries) {
            if (shouldStop())
                break;
            if (!safeDirName(entry.name) || entry.isSymbolicLink()) {
                skipped.protectedOrNonordinary++;
                continue;
            }
            if (entry.name.startsWith(".") && !args.include_hidden) {
                skipped.hidden++;
                continue;
            }
            if (entry.isDirectory() && !args.include_generated && GENERATED_DIRECTORIES.has(entry.name.toLowerCase())) {
                skipped.generated++;
                continue;
            }
            const child = relative === "." ? entry.name : relative + "/" + entry.name;
            if (child.length > 1024) {
                skipped.protectedOrNonordinary++;
                continue;
            }
            if (entry.isDirectory() && pruneDirectory(child))
                continue;
            if (entry.isFile() && (beforeCursor(child) || !args.include_globs.some(g => matchesGlob(g, child)) ||
                args.exclude_globs.some(g => matchesGlob(g, child))))
                continue;
            await walk(child, depth + 1);
        }
    }
    const initial = await guarded(scope);
    if (initial.stat.isFile() && scope === ".")
        throw new Error("Project root is not a directory.");
    if (initial.stat.isFile() && cursor && cursor.path !== scope)
        throw new Error("Exact-file search cursor must identify that file.");
    const coverage = cursor ? "after_cursor" : "scope";
    await walk(scope, 0, initial);
    // Recheck the admitted scope and each returned file immediately before
    // delivery; do not emit a row that lost its ordinary path/access or whose
    // observed content/metadata changed during the rest of the scan. The
    // runtime's admitted project policy is still the existing per-call policy,
    // not an independent dynamic permission system.
    try {
        const latest = await guarded(scope);
        if (latest.stat.dev !== initial.stat.dev || latest.stat.ino !== initial.stat.ino ||
            latest.stat.isDirectory() !== initial.stat.isDirectory())
            throw new Error("Scope changed.");
    }
    catch {
        return { complete: false, coverage, files: [], matches: 0, scannedFiles, visitedEntries, readBytes, stopped: "scope_changed",
            guidance: "The search scope lost access or changed before delivery. No rows returned." };
    }
    let rowsInvalidated = 0;
    for (let index = results.length - 1; index >= 0; index--) {
        const row = results[index];
        try {
            const latest = await guarded(row.path);
            const observed = observedRows.get(row.path);
            if (!observed || !sameStableFile(observed, latest.stat))
                throw new Error("Observed file changed.");
        }
        catch {
            rowsInvalidated++;
            matchCount -= row.matchLines?.length ?? 1;
            results.splice(index, 1);
        }
    }
    // Hidden/generated/protected/nonordinary and nontext are ineligible by
    // definition; unverified/unreadable/too-large files and limits are incomplete.
    const coverageComplete = reason === null && skipped.tooLarge === 0 && skipped.depth === 0 && skipped.changedOrUnreadable === 0 && skipped.unverified === 0 && rowsInvalidated === 0;
    const result = {
        scope, mode: query ? "content" : "paths", coverage, complete: coverageComplete, files: results,
        matches: matchCount, scannedFiles, visitedEntries, readBytes, skipped,
        ...(readBudgetUsed !== readBytes ? { readBudgetUsed } : {}),
        ...(reason ? { stopped: reason } : {}),
        ...((reason === "result_limit" || reason === "output_limit") && lastCursor && rowsInvalidated === 0 ? { nextCursor: lastCursor } : {}),
        ...(rowsInvalidated ? { rowsInvalidated, guidance: "Some candidates lost access or changed before delivery; their rows were discarded. Re-run a narrowed read-only search." } : {}),
        ...(!coverageComplete && !rowsInvalidated && reason !== "result_limit" && reason !== "output_limit" ? { guidance: "Narrow scope or globs for fuller coverage. Protected, nonordinary and unreadable entries were not exposed." } : {}),
        ...(reason === "output_limit" && !lastCursor ? { guidance: "Increase max_output_bytes or narrow scope; no matching row fit." } : {}),
    };
    // Never emit truncated/invalid JSON, including rare large Unicode paths.
    if (Buffer.byteLength(JSON.stringify(result), "utf8") > args.max_output_bytes) {
        return { complete: false, coverage, files: [], matches: 0, scannedFiles, visitedEntries, readBytes, stopped: "output_limit",
            guidance: "Receipt exceeds the selected byte budget; increase max_output_bytes or narrow scope. No partial rows returned." };
    }
    return result;
}
