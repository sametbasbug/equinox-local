import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
import { sanitizeWorkflowOutput } from "./workflow-security.js";
import { equinoxLocalGitExecutionEnvironment } from "./equinox-local-toolchain-contract.js";
import { buildGenericExecutionEnvironment } from "./equinox-local-generic-execution.js";
const execFile = promisify(execFileCallback);
const MAX_FILES = 80, MAX_PATCH_BYTES = 96 * 1024;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const hex = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;
const invalidPath = (value) => !value || value.length > 512 || /[\u0000-\u001f\u007f\\:]/u.test(value) || /[\ufffd\u202a-\u202e\u2066-\u2069]/u.test(value) || value.startsWith("/") || value.split("/").some(part => !part || part === "." || part === ".." || part.toLowerCase() === ".git");
const sensitivePath = (value) => value.split("/").some(part => /^(?:\.env(?:\.|$)|\.netrc$|\.npmrc$|\.pypirc$|\.ssh$|\.aws$|\.gnupg$|\.kube$|credentials?(?:\.|$)|secrets?(?:\.|$)|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.|$))|(?:\.(?:pem|key|p12|pfx|jks|kdbx))$/iu.test(part));
function patchSafe(value) {
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value) || value.includes("\ufffd"))
        return false;
    const content = value.split("\n").map(line => /^[+ -]/u.test(line) ? line.slice(1) : line).join("\n");
    return sanitizeWorkflowOutput(content) === content && !/-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}|\b\d{6,}:[A-Za-z0-9_-]{20,}/u.test(content);
}
function numeric(value) {
    return /^\d+$/u.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}
// Shared inspection runner only; explicit terminal Git commands retain their normal semantics.
export async function prepareReadOnlyGit({ git, root, projectId, runtimeEnv = process.env, exec = execFile, timeout = 5000, defaultMaxBuffer = 512 * 1024 }) {
    if (!path.isAbsolute(git))
        throw new Error("Read-only Git inspection requires an absolute executable path.");
    let env = buildGenericExecutionEnvironment({ runtimeEnv, projectId, projectRoot: root });
    for (const key of Object.keys(env))
        if (/^GIT_/iu.test(key))
            delete env[key];
    const nullFile = process.platform === "win32" ? "NUL" : "/dev/null";
    Object.assign(env, { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: nullFile, GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", LC_ALL: "C" });
    env = Object.fromEntries(Object.entries(equinoxLocalGitExecutionEnvironment(git, env)).filter((entry) => typeof entry[1] === "string"));
    const config = ["--no-pager", "--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false", "-c", "core.hooksPath=" + nullFile, "-c", "core.attributesFile=" + nullFile, "-c", "core.quotePath=false", "-c", "diff.renames=false", "-c", "protocol.allow=never", "-c", "protocol.file.allow=never", "-c", "submodule.recurse=false"];
    const run = async (args, maxBuffer = defaultMaxBuffer) => {
        const result = await exec(git, [...config, ...args], { cwd: root, env, timeout, maxBuffer, windowsHide: true });
        return result.stdout;
    };
    // Disable repository-defined clean/smudge/process filters before any
    // operation that reads the worktree. No custom command may be invoked.
    let filterNames = "";
    try {
        filterNames = await run(["config", "--null", "--name-only", "--get-regexp", "^filter\\..*\\.(clean|smudge|process|required)$"], 64 * 1024);
    }
    catch (error) {
        if (error.code !== 1)
            throw new Error("Git filter configuration could not be inspected.");
    }
    const filters = new Set();
    for (const entry of filterNames.split("\0").filter(Boolean)) {
        const match = /^filter\.([a-zA-Z0-9._-]{1,80})\.(?:clean|smudge|process|required)$/u.exec(entry);
        if (!match)
            throw new Error("Git filter configuration is unsupported for safe review.");
        filters.add(match[1]);
    }
    if (filters.size > 32)
        throw new Error("Git filter configuration exceeds the review limit.");
    for (const name of filters)
        for (const property of ["clean", "smudge", "process", "required"])
            config.push("-c", "filter." + name + "." + property + "=" + (property === "required" ? "false" : ""));
    return run;
}
export function createWorkspaceReview({ resolveProject, gitPath, isProtectedPath }) {
    let busy = false;
    async function review(input) {
        if (busy)
            throw new Error("A workspace review is already running.");
        busy = true;
        try {
            const project = await resolveProject(input.projectId);
            if (!project.configured || project.kind !== "git" || isProtectedPath(project.rootRealPath))
                throw new Error("Review requires a configured Git project.");
            const root = project.rootRealPath, git = await gitPath();
            if (!git || !path.isAbsolute(git))
                throw new Error("Git review is unavailable on this installation.");
            const run = await prepareReadOnlyGit({ git, root, projectId: project.id });
            const top = await fs.realpath((await run(["rev-parse", "--show-toplevel"], 4096)).trim());
            const relative = path.relative(top, root);
            if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative))
                throw new Error("Git project root changed.");
            const prefix = relative ? relative.split(path.sep).join("/") + "/" : "";
            const resolveCommit = async (ref) => {
                if (!ref || ref.length > 200 || /[\u0000-\u0020\u007f]/u.test(ref) || ref.startsWith("-"))
                    throw new Error("Choose a local Git branch or commit.");
                try {
                    const commit = (await run(["rev-parse", "--verify", "--quiet", "--end-of-options", ref + "^{commit}"], 4096)).trim();
                    return hex.test(commit) ? commit : null;
                }
                catch (error) {
                    if (error.code === 1)
                        return null;
                    throw error;
                }
            };
            const getHead = () => resolveCommit("HEAD");
            const head = await getHead(), base = input.base ? await resolveCommit(input.base) : head;
            if (input.base && !base)
                throw new Error("The selected local Git branch or commit is unavailable.");
            // An unborn HEAD has an empty tree baseline, not an index-only diff.
            // Hash the canonical empty tree locally without writing a Git object;
            // Git recognizes it in both SHA-1 and SHA-256 repositories.
            let comparisonBase = base;
            if (!comparisonBase) {
                const format = (await run(["rev-parse", "--show-object-format"], 4096)).trim();
                if (format !== "sha1" && format !== "sha256")
                    throw new Error("Git object format is unsupported for review.");
                comparisonBase = createHash(format).update("tree 0\0").digest("hex");
            }
            const compare = [comparisonBase];
            const flags = ["--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=all", "--no-color", "--relative"];
            const safePath = async (file) => {
                if (invalidPath(file) || sensitivePath(file))
                    return null;
                let absolute = root;
                for (const [i, part] of file.split("/").entries()) {
                    absolute = path.join(absolute, part);
                    if (isProtectedPath(absolute))
                        return null;
                    try {
                        const stat = await fs.lstat(absolute);
                        if (stat.isSymbolicLink())
                            return null;
                        if (i === file.split("/").length - 1) {
                            if (!stat.isFile() || stat.nlink > 1)
                                return null;
                            const real = await fs.realpath(absolute);
                            const relative = path.relative(root, real);
                            if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative) ||
                                isProtectedPath(real) || sensitivePath(relative.split(path.sep).join("/")))
                                return null;
                            if (path.relative(absolute, real) !== "") {
                                // A case-insensitive filesystem may canonicalize a Git path
                                // differently. Verify actual file identity rather than case-folding
                                // an arbitrary path (which would be unsafe on case-sensitive APFS).
                                const canonical = await fs.lstat(real);
                                if (!canonical.isFile() || canonical.isSymbolicLink() || canonical.nlink > 1 ||
                                    canonical.dev !== stat.dev || canonical.ino !== stat.ino || !canonical.ino)
                                    return null;
                            }
                            return { absolute: real, stamp: [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":"), exists: true };
                        }
                        if (!stat.isDirectory())
                            return null;
                    }
                    catch (error) {
                        if (error.code === "ENOENT") {
                            const missing = path.join(root, ...file.split("/"));
                            return isProtectedPath(missing) ? null : { absolute: missing, stamp: "missing", exists: false };
                        }
                        return null;
                    }
                }
                return null;
            };
            async function snapshot() {
                const status = await run(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--ignore-submodules=all", "--", "."]);
                const stats = await run(["diff", ...flags, "--numstat", "-z", ...compare, "--", "."]);
                const statuses = new Map(), counts = new Map();
                for (const entry of status.split("\0").filter(Boolean)) {
                    if (entry.length < 4 || entry[2] !== " ")
                        throw new Error("Git status could not be interpreted safely.");
                    const name = entry.slice(3);
                    if (name.startsWith(prefix))
                        statuses.set(name.slice(prefix.length), entry.slice(0, 2));
                }
                for (const entry of stats.split("\0").filter(Boolean)) {
                    const match = /^([0-9]+|-)\t([0-9]+|-)\t([\s\S]+)$/u.exec(entry);
                    if (!match)
                        throw new Error("Git change counts could not be interpreted safely.");
                    counts.set(match[3], [numeric(match[1]), numeric(match[2])]);
                }
                const names = [...new Set([...counts.keys(), ...statuses.keys()])].sort();
                if (names.length > 5000)
                    throw new Error("Project has too many changes for bounded review.");
                const rows = [], stamps = [];
                let hidden = 0;
                for (const name of names) {
                    if (invalidPath(name) || sensitivePath(name) || isProtectedPath(path.join(root, ...name.split("/")))) {
                        hidden++;
                        continue;
                    }
                    if (rows.length >= MAX_FILES)
                        continue;
                    const file = await safePath(name), count = counts.get(name), status = statuses.get(name) ?? "commit", untracked = status === "??";
                    // Tracked counts compare baseline to the working tree. Untracked
                    // files are listed separately; their additions are not invented.
                    rows.push({ path: name, status, additions: count?.[0] ?? null, deletions: count?.[1] ?? null, preview: Boolean(file && (untracked ? file.exists : count?.[0] !== null && count?.[1] !== null && count !== undefined)), untracked });
                    stamps.push(name + "\0" + (file?.stamp ?? "unavailable"));
                }
                const currentHead = await getHead();
                return { head: currentHead, base, files: rows, hidden, omitted: Math.max(0, names.length - hidden - rows.length),
                    snapshot: digest(JSON.stringify([root, currentHead, base, status, stats, stamps])) };
            }
            const before = await snapshot();
            if (before.head !== head)
                throw new Error("Git HEAD changed. Refresh the review.");
            const scope = { projectId: project.id, projectName: project.name, scope: "project", observedAt: new Date().toISOString() };
            if (input.file === undefined)
                return { ...scope, ...before };
            if (input.snapshot !== before.snapshot)
                return { ...scope, ...before, stale: true, patch: null };
            const row = before.files.find(item => item.path === input.file);
            if (!row || !row.preview)
                throw new Error("File preview is unavailable or protected.");
            const file = await safePath(row.path);
            if (!file)
                throw new Error("File preview is unavailable or protected.");
            let patch;
            if (row.untracked) {
                const { data } = await readBoundedNormalFile(file.absolute, { maxBytes: MAX_PATCH_BYTES / 2, encoding: "utf8", requireSingleLink: true, label: "Review file" });
                patch = "Untracked file (not in Git baseline)\n" + data.split("\n").map(line => "+" + line).join("\n");
            }
            else {
                patch = await run(["diff", ...flags, "--unified=3", ...compare, "--", row.path], MAX_PATCH_BYTES);
            }
            const after = await snapshot();
            if (after.snapshot !== before.snapshot)
                return { ...scope, ...after, stale: true, patch: null };
            const allowed = patchSafe(patch) && patch.split("\n").length <= 2400;
            return { ...scope, ...after, stale: false, patch: allowed ? { path: row.path, text: patch, untracked: row.untracked } : null, protected: !allowed };
        }
        catch (error) {
            // Git failures include arbitrary paths, configuration or file content.
            // Do not forward raw child-process diagnostics to the renderer.
            if (error && typeof error === "object" && ("cmd" in error || "stderr" in error))
                throw new Error("Git review failed or exceeded its size/time limit.");
            throw error;
        }
        finally {
            busy = false;
        }
    }
    return Object.freeze({ review });
}
