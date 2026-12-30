// The model-facing view is intentionally independent of the canonical
// capability receipt used by CLI, replay, task recovery and batch hashes.
// Project only confirmed, recognizable results; preserve unknown fields.
import { registerAgentProjector } from "./agent-presentation.js";
function record(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function exactId(value, prefix) {
    return typeof value === "string" && value.startsWith(prefix) && value.length <= 80;
}
function failedProcess(row) {
    return Boolean(row.spawnError || row.signal) || row.running === false && row.exitCode !== 0;
}
function falseFlags(row, keys) {
    for (const key of keys)
        if (row[key] === false)
            delete row[key];
}
function emptyValues(row, keys) {
    for (const key of keys)
        if (row[key] === null || row[key] === "" || row[key] === false || row[key] === 0)
            delete row[key];
}
function omit(row, keys) { for (const key of keys)
    delete row[key]; }
function trimCursorPage(row) {
    // The effective raw offset and next cursor stay authoritative. Preserve
    // the originally requested position whenever clamping/loss occurred.
    if (row.requestedCursor === row.effectiveCursor && row.cursorWasClamped !== true && row.cursorWasDropped !== true)
        delete row.requestedCursor;
    falseFlags(row, ["cursorWasDropped", "cursorWasClamped"]);
}
function merge(out, row) {
    for (const [key, value] of Object.entries(row)) {
        if (Object.hasOwn(out, key) && out[key] !== value)
            return false;
        out[key] = value;
    }
    return true;
}
const processRoutine = ["projectName", "createdAt", "startedAt", "lastActivityAt", "exitedAt", "command", "args", "memoryBaseCursor", "archivedChars", "bufferedChars"];
const processIdentity = ["projectId", "label", "cwd", "purpose", "pid", "expectedPorts"];
const sessionRoutine = ["projectName", "createdAt", "lastActivityAt", "exitedAt", "bufferedChars", "tty"];
const sessionIdentity = ["projectId", "label", "cwd", "shell", "pid", "cols", "rows"];
function processView(value, inventory = false) {
    const row = { ...value };
    omit(row, processRoutine);
    if (!inventory)
        omit(row, processIdentity);
    if (Array.isArray(row.expectedPorts) && !row.expectedPorts.length)
        delete row.expectedPorts;
    emptyValues(row, ["signal", "spawnError", "baseCursor", "droppedChars"]);
    // An active process has no exit code; a completed unknown exit stays null.
    if (row.running === true && row.exitCode === null)
        delete row.exitCode;
    return row;
}
function sessionView(value, inventory = false, dimensions = false) {
    const row = { ...value };
    omit(row, sessionRoutine);
    if (!inventory)
        omit(row, sessionIdentity.filter(key => !dimensions || key !== "cols" && key !== "rows"));
    emptyValues(row, ["signal", "baseCursor", "droppedChars"]);
    if (row.running === true && row.exitCode === null)
        delete row.exitCode;
    if (row.shellExited === false)
        delete row.shellExited;
    if (row.running === true && row.cleanupVerified === null)
        delete row.cleanupVerified;
    if (row.cleanupError === null || row.cleanupError === "")
        delete row.cleanupError;
    return row;
}
function projectTerminalExec(payload, input) {
    if (payload.ok !== true || typeof payload.completed !== "boolean" || payload.status === "uncertain" ||
        payload.spawnError || payload.signal || payload.outputLifecycleError)
        return null;
    if (payload.completed && (payload.exitCode !== 0 || typeof payload.stdout !== "string" && !payload.unchanged && !payload.comparison))
        return null;
    const out = { ...payload };
    const process = record(out.process);
    if (!payload.completed && (!process || !exactId(process.processId, "proc-") || process.running !== true))
        return null;
    // The caller supplied the project/cwd; the canonical receipt still
    // contains its exact identity. Preserve recovery even if a preview clipped.
    omit(out, ["projectId", "projectName", "initialCwd", "message"]);
    if (process) {
        delete out.process;
        const row = processView(process);
        if (row.cursor === out.nextCursor)
            delete row.cursor;
        if (!merge(out, row))
            return null;
    }
    delete out.combinedOutput; // its actual truncation flags remain below
    emptyValues(out, ["stdoutTruncated", "stderrTruncated", "combinedOutputTruncated",
        "stdoutDroppedChars", "stderrDroppedChars", "combinedOutputDroppedChars", "signal", "spawnError", "stderr"]);
    if (out.promoted === false)
        delete out.promoted;
    // A baseline hash remains in any explicit retention/comparison workflow.
    // Ordinary successful output need not echo its calculated internal digest.
    const ref = record(out.outputRef);
    if (!ref && input.arguments.retain_output !== true && !input.arguments.if_output_hash && !input.arguments.compare_to_process_id &&
        !out.comparison && !out.unchanged)
        delete out.outputHash;
    if (ref && exactId(ref.processId, "proc-")) {
        // Exact expiry, raw range and loss counters survive. The static prose
        // duplicates tool documentation; it is not a retention guarantee.
        const projectedRef = { ...ref };
        if (projectedRef.retention === "temporary memory/disk; expires, evicts at capacity, or clears on runtime restart")
            projectedRef.retention = "bounded; expiry, eviction or restart";
        out.outputRef = projectedRef;
        if (out.outputHint === "Use process_logs with outputRef.processId, cursor and optional literal query. Retention is bounded; already dropped output cannot be recovered.")
            out.outputHint = "Recover with process_logs using processId/cursor/query; dropped output is unrecoverable.";
    }
    return out;
}
function projectProcess(payload, operation) {
    if (payload.ok === false || payload.status === "uncertain")
        return null;
    if (operation === "process_list") {
        if (!Array.isArray(payload.processes))
            return null;
        const rows = payload.processes.map(item => {
            const row = record(item);
            return row && exactId(row.processId, "proc-") && !failedProcess(row) ? processView(row, true) : item;
        });
        return { ...payload, processes: rows };
    }
    const process = record(payload.process);
    if (!process || !exactId(process.processId, "proc-") ||
        (operation !== "process_stop" && failedProcess(process)))
        return null;
    const out = { ...payload };
    delete out.process;
    const row = processView(process, operation === "process_start");
    if (operation === "process_start") {
        // Preserve the admitted identity, actual state and requested ports, but
        // not the environment, command echo, or routine explanatory sentence.
        omit(row, ["projectId", "cwd", "purpose"]);
        if (typeof out.message === "string")
            delete out.message;
        if (typeof out.next === "string" && out.next === "Use process_logs with nextCursor for additional output.")
            delete out.next;
    }
    if (row.cursor === out.nextCursor)
        delete row.cursor;
    if (!merge(out, row))
        return null;
    trimCursorPage(out);
    falseFlags(out, ["waitExpired"]);
    emptyValues(out, ["combinedOutputTruncated", "combinedOutputDroppedChars"]);
    return out;
}
function projectPty(payload, operation) {
    if (payload.ok === false || payload.status === "uncertain" || payload.status === "partial")
        return null;
    if (operation === "terminal_list") {
        if (!Array.isArray(payload.sessions))
            return null;
        const sessions = payload.sessions.map(item => {
            const row = record(item);
            return row && exactId(row.sessionId, "term-") && !row.cleanupError ? sessionView(row, true) : item;
        });
        return { ...payload, sessions };
    }
    const session = record(payload.session);
    // A successful Stop may naturally exit by signal. Keep that signal and
    // its exact cleanup result; never project a failed cleanup/observation.
    if (!session || !exactId(session.sessionId, "term-") || session.cleanupError || session.cleanupVerified === false ||
        operation !== "terminal_stop" && session.running === false && (session.exitCode !== 0 || session.signal))
        return null;
    const after = record(payload.after);
    if (after?.ok === false)
        return null;
    const out = { ...payload };
    delete out.session;
    const row = sessionView(session, operation === "terminal_start", operation === "terminal_resize");
    if (operation === "terminal_start") {
        omit(row, ["projectId", "cwd", "shell"]);
        if (typeof out.message === "string")
            delete out.message;
        if (out.next === "Use terminal_write to send input or terminal_read to read the same session.")
            delete out.next;
    }
    if (row.cursor === out.nextCursor || row.cursor === after?.nextCursor)
        delete row.cursor;
    if (!merge(out, row))
        return null;
    if (after) {
        const page = { ...after };
        trimCursorPage(page);
        out.after = page;
    }
    trimCursorPage(out);
    return out;
}
export function projectRuntimeAgentResult(input) {
    if (!input.payload || input.texts.length !== 1 ||
        (input.outcome !== "returned" && input.outcome !== "in_progress"))
        return null;
    const payload = { ...input.payload };
    let out;
    if (input.operation === "terminal_exec")
        out = projectTerminalExec(payload, input);
    else if (input.operation.startsWith("process_"))
        out = projectProcess(payload, input.operation);
    else
        out = projectPty(payload, input.operation);
    return out ? JSON.stringify(out) : null;
}
export function projectFilesAgentResult(input) {
    if (!input.payload || input.texts.length !== 1 || input.outcome !== "returned")
        return null;
    const payload = { ...input.payload };
    // Missing/incomplete rows, coverage failures, and their exact recovery
    // information are deliberately not projected.
    if (payload.complete !== true)
        return null;
    if (input.operation === "file_excerpt") {
        if (!Array.isArray(payload.ranges) || !payload.ranges.every(item => {
            const row = record(item);
            return row?.ok === true && row.rangeComplete === true;
        }))
            return null;
        payload.ranges = payload.ranges.map(item => {
            const row = { ...record(item) };
            // Top-level complete:true already proves every returned range is OK
            // and complete. Keep paths, absolute line ranges and hashes intact.
            omit(row, ["ok", "rangeComplete"]);
            return row;
        });
    }
    else if (input.operation === "project_search") {
        const skipped = record(payload.skipped);
        if (!skipped)
            return null;
        // Still report any exclusions and exact completeness/coverage/cursor.
        payload.skipped = Object.fromEntries(Object.entries(skipped).filter(([, n]) => n !== 0));
    }
    else
        return null;
    return JSON.stringify(payload);
}
registerAgentProjector("runtime", [
    "terminal_exec", "terminal_start", "terminal_read", "terminal_write", "terminal_list", "terminal_resize", "terminal_stop",
    "process_start", "process_logs", "process_wait", "process_list", "process_stop",
], projectRuntimeAgentResult);
registerAgentProjector("files", ["file_excerpt", "project_search"], projectFilesAgentResult);
