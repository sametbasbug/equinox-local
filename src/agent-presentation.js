import { AsyncLocalStorage } from "node:async_hooks";
const domains = new Set(["runtime", "files", "browser", "desktop", "integrations"]);
const projectors = new Map();
const executionContext = new AsyncLocalStorage();
/** Public MCP operation defaults are independent of outward presentation.
 * Canonical means internal registry/CLI/batch execution. */
export function activeAgentExecution() { return executionContext.getStore() ?? "canonical"; }
export function withAgentExecution(mode, task) { return executionContext.run(mode, task); }
const operationDefaults = Object.freeze({
    ...Object.fromEntries([
        "task_checkpoint", "continuation_arm", "task_plan_update", "task_goal_report", "task_human_step_request",
        "task_worker_request", "task_worker_control", "task_rebind_chat", "continuation_cancel", "task_resume_fresh",
        "task_resume_cancel", "task_resume_abandon",
    ].map(name => ["runtime." + name, Object.freeze({ view: "receipt" })])),
    "runtime.task_read": Object.freeze({ view: "context" }),
    "runtime.task_list": Object.freeze({ view: "summary" }),
    "runtime.task_workers": Object.freeze({ view: "summary" }),
    "integrations.brain_context": Object.freeze({ detail: "compact" }),
    "integrations.brain_search": Object.freeze({ detail: "compact" }),
    "integrations.brain_read": Object.freeze({ detail: "compact" }),
    "integrations.skill_read": Object.freeze({ detail: "compact" }),
    "integrations.telegram_send_message": Object.freeze({ detail: "receipt" }),
    "integrations.telegram_send_file": Object.freeze({ detail: "receipt" }),
    "files.list_projects": Object.freeze({ detail: "compact" }),
});
export function agentOperationDefaults(domain, operation) {
    return operationDefaults[domain + "." + operation] ?? {};
}
export function registerAgentProjector(domain, operations, projector) {
    if (!domains.has(domain) || typeof projector !== "function")
        throw new Error("Invalid agent presentation projector.");
    for (const operation of operations) {
        if (!/^[a-z][a-z0-9_.-]{0,159}$/u.test(operation))
            throw new Error("Invalid agent presentation operation.");
        const key = domain + "." + operation;
        const existing = projectors.get(key);
        if (existing && existing !== projector)
            throw new Error("Duplicate agent presentation projector: " + key);
        projectors.set(key, projector);
    }
}
function record(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function objectFromText(text) {
    if (text.length > 990_000)
        return null;
    try {
        return record(JSON.parse(text));
    }
    catch {
        return null;
    }
}
function fullRequested(input) {
    return input.presentation === "full" || input.detail === "full" || input.view === "full" ||
        typeof input.output === "string" && ["full", "structured", "both", "text"].includes(input.output);
}
const BUDGET_MARKER = "\n\n[Equinox Local · Turn Budget]";
function splitBudgetNotice(text) {
    const at = text.indexOf(BUDGET_MARKER);
    return at < 0 ? { body: text, suffix: "" } : { body: text.slice(0, at), suffix: text.slice(at) };
}
function projectedTexts(call) {
    if (fullRequested(call.arguments) || (call.outcome !== "returned" && call.outcome !== "in_progress"))
        return null;
    const projector = projectors.get(call.domain + "." + call.operation);
    if (!projector || !call.texts.length)
        return null;
    const parts = call.texts.map(splitBudgetNotice);
    const texts = parts.map(part => part.body);
    const payload = objectFromText(texts[0] ?? "");
    try {
        const value = projector({
            operation: call.operation, arguments: call.arguments, payload,
            text: texts.join("\n"), texts, outcome: call.outcome,
        });
        const projected = typeof value === "string" ? [value] : value;
        if (!Array.isArray(projected) || projected.length !== texts.length ||
            projected.some((part, index) => typeof part !== "string" || (!part.trim() && texts[index].trim())))
            return null;
        const output = projected.map((part, index) => part + parts[index].suffix);
        // Do not expand a result or silently truncate a projector's output.
        // Byte-count comparison includes actual UTF-8 text, not character count.
        const before = call.texts.reduce((sum, text) => sum + Buffer.byteLength(text), 0);
        const after = output.reduce((sum, text) => sum + Buffer.byteLength(text), 0);
        return after < before ? output : null;
    }
    catch {
        // Presentation is optional, and cannot turn a committed operation into
        // a reported failure. Fall through to the canonical result.
        return null;
    }
}
function targetFor(toolName, canonicalOperation, input) {
    if (toolName === "desktop_call" && typeof input.operation === "string") {
        return { domain: "desktop", operation: input.operation, arguments: record(input.arguments) ?? {} };
    }
    const separator = canonicalOperation.indexOf(".");
    if (separator < 1)
        return null;
    const domain = canonicalOperation.slice(0, separator);
    if (!domains.has(domain))
        return null;
    const args = toolName === domain + "_call" ? record(input.arguments) ?? {} : input;
    return { domain, operation: canonicalOperation.slice(separator + 1), arguments: args };
}
/** Build one readable ordered batch report from the canonical retained rows.
 * Never recompute hashes, execute items, drop failure/partial receipts, or
 * shorten data to fit a new budget. Images/resources stay in original blocks.
 */
function projectBatch(text, args) {
    const payload = objectFromText(text);
    const rows = payload?.results;
    const calls = Array.isArray(args.calls) ? args.calls : Array.isArray(args.reads) ? args.reads : null;
    if (!payload || !Array.isArray(rows) || !calls || rows.length !== calls.length || !rows.length)
        return null;
    const lines = [`Batch · ${rows.length} independent operations · input order`];
    let sharedNote;
    if (typeof payload.note === "string")
        sharedNote = payload.note;
    for (let index = 0; index < rows.length; index++) {
        const row = record(rows[index]), call = record(calls[index]);
        if (!row || !call || row.index !== index || typeof row.domain !== "string" || typeof row.operation !== "string" ||
            row.domain !== call.domain || row.operation !== call.operation || typeof row.ok !== "boolean")
            return null;
        const domain = row.domain;
        if (!domains.has(domain))
            return null;
        const { output, result, ...metadata } = row;
        // No nested escaped JSON for a complete row. Leave uncertain, truncated,
        // media and failed receipts exactly as returned, including preview/ref.
        if (row.ok !== true || row.truncated || row.unchanged || row.mediaCount || row.mediaOmitted ||
            (row.outcome !== "returned" && row.outcome !== "action_completed" && row.outcome !== undefined)) {
            lines.push(JSON.stringify(row));
            continue;
        }
        const raw = typeof output === "string" ? output : record(result) ? JSON.stringify(result) : null;
        if (raw === null)
            return null;
        let projectionInput = raw;
        // The existing compact batch encoding removes only duplicated terminal
        // success/exit fields from complete result objects. Make those observed
        // row facts available to the single-operation projector without altering
        // the underlying canonical result or hash (never invent an outputHash).
        const compactReceipt = record(result);
        if (payload.view === "compact" && domain === "runtime" && row.operation === "terminal_exec" &&
            row.ok === true && row.completed === true && row.exitCode === 0 && compactReceipt) {
            projectionInput = JSON.stringify({ ok: true, completed: true, exitCode: 0, ...compactReceipt });
        }
        const view = projectedTexts({ domain, operation: row.operation, arguments: record(call.arguments) ?? {}, texts: [projectionInput], outcome: "returned" });
        const shown = view?.[0] ?? raw;
        // Keep row identity and content scoped even if the operation returned
        // text containing punctuation or apparent report headings.
        lines.push("Item " + index + " · " + JSON.stringify(metadata), "Output (" + shown.length + " chars):", shown);
    }
    // The batch note encodes shared retention and truncation hints; preserve
    // it rather than guessing which per-item diagnostics were omitted.
    if (typeof sharedNote === "string")
        lines.push(sharedNote);
    if (typeof payload.requestedTotalChars === "number")
        lines.push(`Requested receipt budget: ${payload.requestedTotalChars} chars`);
    // Fail closed on additional fields introduced by later runtime versions.
    if (Object.keys(payload).some(key => !["results", "requestedTotalChars", "note", "view"].includes(key)))
        return null;
    return lines.join("\n");
}
/** Query discovery can be read as routes plus exact schemas, not a nested
 * JSON inventory. Keep schemas for all already-returned prerequisite routes
 * (e.g. read before edit). Exact operation and multi-schema discovery, view
 * all, or a bare catalog remain canonical. */
function projectCapabilityIntent(text, input) {
    if (typeof input.query !== "string" || input.operation !== undefined || input.operations !== undefined ||
        input.view === "all" || input.view === "names" || !/[\s]/u.test(input.query.trim()))
        return null;
    const value = objectFromText(text), ops = value?.operations;
    if (!value || value.schemaSource !== "live" || typeof value.platform !== "string" || !Array.isArray(ops) || !ops.length)
        return null;
    if (Object.keys(value).some(key => !["query", "platform", "schemaSource", "count", "totalMatches", "operations", "fallback", "unavailableDomains", "note"].includes(key)))
        return null;
    const lines = [`Live capabilities · ${value.platform} · ${value.count}/${value.totalMatches} matches`];
    const add = (raw, fallback = false) => {
        const row = record(raw);
        if (!row || typeof row.domain !== "string" || typeof row.name !== "string" || typeof row.callTool !== "string")
            return false;
        // Do not silently discard flags unfamiliar to this presentation version.
        if (Object.keys(row).some(key => !["domain", "name", "title", "description", "readOnly", "destructive", "idempotent", "openWorld", "callTool", "directTool", "directDefaults", "agentDefaults", "schemaSource", "platform", "inputSchema", "example", "exampleNote", "schemaUnavailable", "deprecated", "replacement", "compatibilityNote", "supportedPlatforms", "available", "unavailableReason", "attachmentHint"].includes(key)))
            return false;
        const flags = [row.readOnly === true ? "read-only" : row.readOnly === false ? "may mutate" : "",
            typeof row.destructive === "boolean" ? row.destructive ? "destructive" : "not marked destructive" : "",
            typeof row.openWorld === "boolean" ? row.openWorld ? "external effects" : "local scope" : "",
            typeof row.idempotent === "boolean" ? row.idempotent ? "idempotent hint" : "no idempotence hint" : "",
            row.available === false ? "unavailable" : row.available === true ? "available" : "", row.schemaUnavailable === true ? "schema unavailable" : ""].filter(Boolean);
        lines.push(`${fallback ? "Fallback · " : ""}${row.domain}.${row.name} → ${row.directTool ?? row.callTool}${row.directTool ? " (gateway: " + row.callTool + ")" : ""}${flags.length ? " · " + flags.join(", ") : ""}`);
        // Live schema remains complete, not a guessed argument list.
        if (typeof row.description === "string")
            lines.push(row.description);
        if (row.inputSchema !== undefined)
            lines.push(JSON.stringify(row.inputSchema));
        if (row.directDefaults !== undefined)
            lines.push("Typed defaults: " + JSON.stringify(row.directDefaults));
        if (row.agentDefaults !== undefined)
            lines.push("MCP omitted defaults: " + JSON.stringify(row.agentDefaults));
        if (row.example !== undefined)
            lines.push("Example (replace placeholders): " + JSON.stringify(row.example));
        for (const field of ["deprecated", "replacement", "compatibilityNote", "supportedPlatforms", "unavailableReason", "attachmentHint"]) {
            if (row[field] !== undefined)
                lines.push(field + ": " + JSON.stringify(row[field]));
        }
        return true;
    };
    if (!ops.every(row => add(row)))
        return null;
    if (Array.isArray(value.fallback) && !value.fallback.every(row => add(row, true)))
        return null;
    if (Array.isArray(value.unavailableDomains) && value.unavailableDomains.length)
        lines.push("Unavailable domains: " + JSON.stringify(value.unavailableDomains));
    if (typeof value.note === "string")
        lines.push(value.note);
    return lines.join("\n");
}
/** Keep the canonical input/receipt and exact replay identity intact. Change
 * only the MCP text blocks after outcome/recovery metadata is established.
 * Meaningful structured content, images, resources and output schemas stay
 * untouched; callers may request the canonical presentation up front.
 */
export function projectAgentResult(result, toolName, canonicalOperation, input, outcome) {
    const value = record(result), raw = record(input) ?? {};
    if (!value || value.isError === true || fullRequested(raw) ||
        (outcome !== "returned" && outcome !== "in_progress") || !Array.isArray(value.content))
        return result;
    // A structured result is an independent consumer contract. Do not
    // reinterpret its text without evidence that it is exclusively redundant.
    if (value.structuredContent != null)
        return result;
    const blocks = value.content;
    const indexes = [], texts = [];
    for (let index = 0; index < blocks.length; index++) {
        const block = record(blocks[index]);
        if (block?.type === "text" && typeof block.text === "string") {
            indexes.push(index);
            texts.push(block.text);
        }
    }
    if (!texts.length)
        return result;
    let projected = null;
    if (toolName === "capabilities") {
        if (texts.length !== 1)
            return result;
        const first = splitBudgetNotice(texts[0]);
        const intent = projectCapabilityIntent(first.body, raw);
        if (intent && Buffer.byteLength(intent) < Buffer.byteLength(first.body))
            projected = [intent + first.suffix];
    }
    else {
        const call = targetFor(toolName, canonicalOperation, raw);
        if (!call || fullRequested(call.arguments))
            return result;
        if (call.domain === "runtime" && ["parallel_batch", "read_batch"].includes(call.operation)) {
            const first = splitBudgetNotice(texts[0]);
            const batch = projectBatch(first.body, call.arguments);
            if (batch && Buffer.byteLength(batch) < Buffer.byteLength(first.body))
                projected = [batch + first.suffix, ...texts.slice(1)];
        }
        else
            projected = projectedTexts({ ...call, texts, outcome });
    }
    if (!projected)
        return result;
    const content = blocks.slice();
    for (let index = 0; index < indexes.length; index++) {
        const position = indexes[index];
        content[position] = { ...blocks[position], text: projected[index] };
    }
    return { ...value, content };
}
