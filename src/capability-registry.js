import * as z from "zod/v4";
import { createHash, randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { previewOutput } from "./process-manager.js";
import { rankCapabilities, suggestCapabilityNames, capabilityExample, capabilityTaskGuidance, explicitCapabilityIntent } from "./capability-discovery.js";
import { INLINE_RUN_URI } from "./equinox-inline-run.js";
import { normalizeInvocationOutcome, recoveryReceipt } from "./equinox-local-tool-registration.js";
import { activeAgentExecution, agentOperationDefaults, withAgentExecution } from "./agent-presentation.js";
import { fileExcerptSchema as excerptSchema } from "./equinox-local-file-excerpt.js";
export const STABLE_CAPABILITY_DOMAINS = Object.freeze({
    files: Object.freeze({
        label: "Projects & assets",
        callTool: "files_call",
        openWorldHint: false,
        usageHint: "Use project_search for bounded project path/literal text search with matching lines and optional file hashes; file_excerpt for one known plain-text range or multiple ranges in the same project. apply_patch provides checked UTF-8 replacements on macOS only; on Windows use authorized terminal_exec for edits. Use terminal_exec for regex, Git filters, exhaustive custom scans, general files and structured documents. Inspect local PNG/JPEG/WebP directly with image_view (region/zoom), not file_export or container copies. file_export is intentional file transfer. file_import uses an actual ChatGPT attachment. Use task-scoped attachment readers for opaque Task Capsule references only when contents are needed.",
    }),
    browser: Object.freeze({
        label: "Equinox Browser",
        callTool: "browser_call",
        openWorldHint: true,
        usageHint: "Use exact tab/current refs. click_known(tab_id,role,name) requires one exact known native accessible match and reads the result; no fuzzy retry. links returns observed destinations; table_read returns AX rows; form_fill prepares known fields without submitting; new_tab/open(url,after:{snapshot:\"full\"}) or click/fill/hover/scroll(after:{snapshot:\"delta\"}) can return fresh state with the action; wait(semantic_ready,snapshot:\"full\") waits and reads; find filters a fresh capped snapshot and replaces refs; snapshot(query,roles) is preferred for targeted discovery; screenshot(tab_id,inline:true) returns a bounded PNG. Default isolated Agent Browser; target=user only when personal Chrome is explicitly required. Dev/diagnostics: reload_extension reloads an unpacked worker, not a page or Store update; status({}) shows both contexts. Never silently switch contexts.",
    }),
    integrations: Object.freeze({
        label: "Integrations",
        callTool: "integrations_call",
        openWorldHint: true,
    }),
    runtime: Object.freeze({
        label: "Runtime & diagnostics",
        callTool: "runtime_call",
        openWorldHint: false,
    }),
});
export const EXTERNAL_CAPABILITY_DOMAINS = Object.freeze({
    desktop: Object.freeze({
        label: "macOS desktop",
        callTool: "desktop_call",
        usageHint: "Background-safe macOS automation through Peekaboo. Use browser_call for web content instead of desktop automation.",
    }),
});
export function externalCapabilityDomainDefinition(domain, platform = process.platform) {
    const definition = externalDomainDefinitions[domain];
    if (!definition)
        return null;
    if (domain === "desktop" && platform === "win32") {
        return Object.freeze({ ...definition, label: "Windows desktop",
            usageHint: "Windows UI automation through pinned Microsoft winapp. Use browser_call for web content instead of desktop automation." });
    }
    return definition;
}
const stableDomainDefinitions = STABLE_CAPABILITY_DOMAINS;
const externalDomainDefinitions = EXTERNAL_CAPABILITY_DOMAINS;
export const CAPABILITY_DOMAIN_NAMES = Object.freeze([
    ...Object.keys(STABLE_CAPABILITY_DOMAINS),
    ...Object.keys(EXTERNAL_CAPABILITY_DOMAINS),
]);
const RETIRED_TERMINAL_FIRST_OPERATION_NAMES = new Set([
    "copy_between_projects",
    "create_directory",
    "create_file",
    "delete_file",
    "file_hash",
    "list_files",
    "move_file",
    "project_info",
    "read_file",
    "remove_empty_directory",
    "replace_text",
    "search_text",
    "write_file",
    "checkout_main",
    "checkout_work_branch",
    "cleanup_work_branch",
    "commit_changes",
    "create_branch",
    "git_diff",
    "git_head",
    "git_log",
    "git_show",
    "git_status",
    "list_work_branches",
    "push_branch",
    "revert_commit",
    "sync_main",
    "worktree_create",
    "worktree_list",
    "worktree_remove",
    "list_package_scripts",
    "npm_audit",
    "npm_ci",
    "npm_install_package",
    "npm_outdated",
    "npm_project_info",
    "npm_remove_package",
    "npm_view_package",
    "dns_status",
    "port_status",
    "run_build",
    "run_project_script",
    "workflow_cancel",
    "workflow_list",
    "workflow_logs",
    "workflow_recipes",
    "workflow_resume",
    "workflow_start",
    "workflow_status",
    "authenticated_command",
    "close_pull_request",
    "create_pull_request",
    "get_pull_request",
    "get_pull_request_checks",
    "merge_pull_request",
    "set_pull_request_draft",
    "update_pull_request",
    "cancel_workflow_run",
    "get_workflow_run",
    "list_workflow_runs",
    "rerun_failed_workflow",
    "delete_inbox_asset",
    "export_asset",
    "import_asset",
    "inspect_inbox_asset",
    "list_asset_inbox",
    "rollback_snapshot",
    "recovery_history",
    "recovery_policies",
    "repair_recipes",
]);
const FILE_OPERATION_NAMES = new Set([
    "file_excerpt",
    "project_search",
    "apply_patch",
    "file_export",
    "file_import",
    "image_view",
    "telegram_attachment_open",
    "list_projects",
    "project_context",
]);
const INTEGRATION_OPERATION_NAMES = new Set([
    "authenticated_http_request",
    "http_profile_delete",
    "http_profile_upsert",
    "http_profiles",
    "telegram_send_message",
    "telegram_send_file",
]);
const EXCLUDED_PREFIXES = Object.freeze([
    "desktop_",
    "visual_",
]);
const RETIRED_TERMINAL_FIRST_PREFIXES = Object.freeze([
    "git_",
    "worktree_",
    "npm_",
    "workflow_",
]);
const RETIRED_TOP_LEVEL_GATEWAY_NAMES = new Set([
    "desktop_status", "desktop_tools", "release_call",
    "files_tools", "git_tools", "git_call",
    "browser_tools", "automation_tools", "automation_call",
    "services_tools", "services_call", "runtime_tools",
]);
function isStableGatewayName(name) {
    return name === "capabilities" ||
        Object.values(STABLE_CAPABILITY_DOMAINS).some((domain) => domain.callTool === name) ||
        Object.values(EXTERNAL_CAPABILITY_DOMAINS).some((domain) => domain.callTool === name) ||
        RETIRED_TOP_LEVEL_GATEWAY_NAMES.has(name);
}
export function inferCapabilityDomain(name) {
    if (typeof name !== "string" || !name)
        return null;
    if (isStableGatewayName(name))
        return null;
    if (EXCLUDED_PREFIXES.some((prefix) => name.startsWith(prefix)))
        return null;
    if (RETIRED_TERMINAL_FIRST_PREFIXES.some((prefix) => name.startsWith(prefix)))
        return null;
    if (RETIRED_TERMINAL_FIRST_OPERATION_NAMES.has(name))
        return null;
    if (name.startsWith("equinox_browser_"))
        return "browser";
    if (FILE_OPERATION_NAMES.has(name))
        return "files";
    if (name.startsWith("release_") || name.startsWith("deployment_") ||
        name === "baseline_promote" || name === "credential_status")
        return null;
    if (INTEGRATION_OPERATION_NAMES.has(name)) {
        return "integrations";
    }
    return "runtime";
}
function serializeInputSchema(schema) {
    try {
        // Advertise inputs accepted by Zod, not the post-parse object. Fields
        // filled by defaults are optional to the caller.
        return JSON.stringify(z.toJSONSchema(schema, { io: "input" }));
    }
    catch (error) {
        return JSON.stringify({
            type: "object",
            additionalProperties: false,
            schemaSerializationError: error instanceof Error ? error.message : String(error),
        });
    }
}
function normalizeAnnotations(annotations = {}) {
    return {
        title: typeof annotations.title === "string" && annotations.title.trim()
            ? annotations.title.trim()
            : null,
        readOnly: annotations.readOnlyHint === true,
        destructive: annotations.destructiveHint === true,
        idempotent: annotations.idempotentHint === true,
        openWorld: annotations.openWorldHint === true,
    };
}
function publicOperationName(record) {
    if (record.domain === "browser" && record.name.startsWith("equinox_browser_")) {
        return record.name.slice("equinox_browser_".length);
    }
    return record.name;
}
function publicSummary(record) {
    const name = publicOperationName(record);
    return {
        name,
        title: record.annotations.title ?? name,
        description: record.description,
        readOnly: record.annotations.readOnly,
        destructive: record.annotations.destructive,
        idempotent: record.annotations.idempotent,
        openWorld: record.annotations.openWorld,
    };
}
export function createCapabilityRegistry({ inferDomain = inferCapabilityDomain } = {}) {
    const records = new Map();
    // Static registrations are immutable for one runtime. Domain-qualified
    // aliases must be exact and remain separate across domains.
    const aliasIndexes = new Map();
    const descriptorSchemas = new WeakMap();
    function register({ name, config = {}, inputSchema, invoke, domain } = {}) {
        if (typeof name !== "string" || !/^[a-z][a-z0-9_.-]{0,159}$/.test(name)) {
            throw new Error(`Capability operation adı geçersiz: ${String(name)}`);
        }
        if (typeof invoke !== "function") {
            throw new Error(`Capability invoke handler eksik: ${name}`);
        }
        if (records.has(name)) {
            throw new Error(`Capability operation zaten kayıtlı: ${name}`);
        }
        const resolvedDomain = domain ?? inferDomain(name);
        if (resolvedDomain === null) {
            return { registered: false, name, domain: null };
        }
        if (!Object.hasOwn(STABLE_CAPABILITY_DOMAINS, resolvedDomain)) {
            throw new Error(`Bilinmeyen capability domain: ${resolvedDomain}`);
        }
        const rawShape = inputSchema ?? config.inputSchema ?? {};
        const inputObjectSchema = z.strictObject(rawShape);
        const record = Object.freeze({
            name,
            domain: resolvedDomain,
            description: typeof config.description === "string" && config.description.trim()
                ? config.description.trim()
                : "",
            annotations: Object.freeze(normalizeAnnotations(config.annotations)),
            inputObjectSchema,
            invoke,
        });
        records.set(name, record);
        const aliases = aliasIndexes.get(resolvedDomain) ?? new Map();
        // Preserve the original first-registered alias behavior. A raw-name
        // match within the requested domain still takes precedence.
        const alias = publicOperationName(record);
        if (!aliases.has(alias))
            aliases.set(alias, record);
        aliasIndexes.set(resolvedDomain, aliases);
        return { registered: true, name, domain: resolvedDomain };
    }
    function findRecord(domain, name) {
        if (typeof name !== "string")
            return undefined;
        const direct = records.get(name);
        return direct?.domain === domain ? direct : aliasIndexes.get(domain)?.get(name);
    }
    function getRecord(domain, name) {
        if (!Object.hasOwn(STABLE_CAPABILITY_DOMAINS, domain)) {
            throw new Error(`Bilinmeyen capability domain: ${domain}`);
        }
        const aliased = findRecord(domain, name);
        if (!aliased) {
            const alternatives = suggestCapabilityNames(domain, catalog(domain).operations, name);
            const exactElsewhere = [...records.values()].filter(r => r.domain !== domain && publicOperationName(r) === name)
                .map(r => stableDomainDefinitions[r.domain].callTool + "({operation:" + JSON.stringify(name) + ",arguments:{...}})");
            const taskGuidance = capabilityTaskGuidance(name, process.platform);
            const taskRoutes = taskGuidance?.routes.filter(route => [...records.values()].some(r => r.domain + "." + publicOperationName(r) === route)) ?? [];
            throw new Error(`Unknown operation ${domain}.${name}. No action was taken.` +
                (exactElsewhere.length ? ` Exact name available through ${exactElsewhere.join(" or ")}.` : "") +
                (alternatives.length ? ` Did you mean: ${alternatives.join(", ")}?` : "") +
                (taskRoutes.length ? ` Suggested existing route: ${taskRoutes.join(", ")}. ${taskGuidance.note}` : "") +
                ` Search capabilities({query:${JSON.stringify(name)}}) across domains, or request an exact current schema.`);
        }
        return aliased;
    }
    function catalog(domain) {
        if (!Object.hasOwn(STABLE_CAPABILITY_DOMAINS, domain)) {
            throw new Error(`Bilinmeyen capability domain: ${domain}`);
        }
        const operations = [...records.values()]
            .filter((record) => record.domain === domain)
            .sort((a, b) => publicOperationName(a).localeCompare(publicOperationName(b)))
            .map(publicSummary);
        return {
            domain,
            label: stableDomainDefinitions[domain].label,
            usageHint: stableDomainDefinitions[domain].usageHint ?? null,
            count: operations.length,
            operations,
        };
    }
    function invocationMetadata(domain, name) {
        const record = findRecord(domain, name);
        return record ? { operation: record.domain + "." + publicOperationName(record), readOnly: record.annotations.readOnly } : null;
    }
    function metricOperation(name, domain) {
        const record = domain ? findRecord(domain, name) : records.get(name);
        return record ? record.domain + "." + publicOperationName(record) : null;
    }
    function describe(domain, name) {
        const record = getRecord(domain, name);
        let schema = descriptorSchemas.get(record);
        if (schema === undefined) {
            schema = serializeInputSchema(record.inputObjectSchema);
            descriptorSchemas.set(record, schema);
        }
        // Retain the immutable serialized descriptor, not a shared mutable
        // object. Callers get a fresh JSON projection; dispatch uses live Zod.
        return { ...publicSummary(record), domain: record.domain, inputSchema: JSON.parse(schema) };
    }
    function directDefinition(domain, name) {
        const record = getRecord(domain, name);
        return {
            description: record.description,
            inputSchema: record.inputObjectSchema.shape,
            annotations: {
                title: record.annotations.title ?? name,
                readOnlyHint: record.annotations.readOnly,
                destructiveHint: record.annotations.destructive,
                idempotentHint: record.annotations.idempotent,
                openWorldHint: record.annotations.openWorld,
            },
        };
    }
    async function invoke(domain, name, rawArguments = {}) {
        const record = getRecord(domain, name);
        let parsedArguments;
        try {
            parsedArguments = await record.inputObjectSchema.parseAsync(rawArguments ?? {});
        }
        catch (error) {
            if (!(error instanceof z.ZodError))
                throw error;
            const fields = Object.keys(record.inputObjectSchema.shape);
            const issues = error.issues.slice(0, 8).map(issue => {
                const field = issue.path.map(String).join(".") || "(arguments)";
                if (issue.code === "unrecognized_keys") {
                    const suggestions = issue.keys.map(key => {
                        const best = suggestCapabilityNames(domain, fields.map(name => ({ name })), key)[0];
                        return best ? key + " → " + best : key;
                    });
                    return "Unknown field(s): " + suggestions.join(", ");
                }
                return field + ": " + issue.message;
            });
            throw new Error("Invalid arguments for " + domain + "." + publicOperationName(record) + ". No action was taken. " +
                issues.join("; ") + "\nCurrent fields: " + fields.join(", ") +
                ". Current schema: capabilities(" + JSON.stringify({ domain, operation: publicOperationName(record) }) + "). Use the dynamic gateway if a directly typed connector schema is stale." +
                (domain === "runtime" && name === "terminal_exec"
                    ? (process.platform === "win32" ? " Use Windows PowerShell syntax with shell: powershell (5.1), pwsh if installed, or cmd with CMD syntax." : " Use zsh syntax on macOS.") + " project is a project ID or directory; cwd must resolve to a directory, not a file."
                    : domain === "files" && name === "file_export" ? " path must be an accessible absolute or ~/ file path, not an attachment ID or directory." : ""));
        }
        return record.invoke(parsedArguments);
    }
    function summary() {
        const domains = Object.keys(STABLE_CAPABILITY_DOMAINS).map((domain) => {
            const count = [...records.values()].filter((record) => record.domain === domain).length;
            return {
                domain,
                label: stableDomainDefinitions[domain].label,
                count,
                callTool: stableDomainDefinitions[domain].callTool,
                usageHint: stableDomainDefinitions[domain].usageHint ?? null,
            };
        });
        return {
            operationCount: domains.reduce((total, domain) => total + domain.count, 0),
            domains,
        };
    }
    return Object.freeze({
        register,
        catalog,
        describe,
        invocationMetadata,
        metricOperation,
        directDefinition,
        invoke,
        summary,
    });
}
function normalizeGatewayInvocationResult(result, textResult) {
    if (!result || result.isError)
        return result;
    if (result.structuredContent === null) {
        // A null placeholder is not a second structured result contract.
        const { structuredContent: _, ...rest } = result;
        result = rest;
    }
    const content = Array.isArray(result.content) ? result.content : [];
    // Canonical gateway delivery keeps existing content blocks and distinct
    // structured/metadata fields. Presentation happens only at the admitted
    // public MCP boundary, never while executing a registry or batch item.
    if (content.length)
        return result;
    if (result.structuredContent !== undefined) {
        const rendered = textResult(JSON.stringify(result.structuredContent, null, 2));
        return { ...result, content: rendered.content };
    }
    return textResult(JSON.stringify(result, null, 2));
}
// A small, typed MCP surface for common workflows. The existing gateways and
// CLI continue to invoke the same validated records; no second backend.
// Some MCP hosts repeat the initialize instructions in *every* tool
// description and truncate them. Keep this cross-tool quick start short;
// detailed arguments and recovery rules belong to the relevant operation.
export const HARNESS_INSTRUCTIONS = "Known calls direct; capabilities for live schemas. Recall: brain_context. Browser isolated; personal Chrome explicit. Respect permissions; verify uncertainty. Unfinished: task_checkpoint(auto_continue=true), normal final; task_read resumes.";
const CORE_DIRECT_OPERATIONS = [
    ["runtime", "terminal_exec"], ["runtime", "process_wait"], ["runtime", "process_logs"], ["runtime", "parallel_batch"],
    ["runtime", "task_checkpoint"], ["runtime", "task_read"], ["runtime", "task_plan_update"], ["runtime", "task_finish"],
    ["runtime", "continuation_arm"], ["runtime", "task_resume_fresh"],
    ["files", "list_projects"], ["files", "project_context"], ["files", "file_excerpt"], ["files", "project_search"], ["files", "apply_patch"], ["integrations", "brain_context"],
    ["integrations", "brain_search"], ["integrations", "brain_create"],
];
// The original gateway/CLI schema remains the canonical inputSchema. Surface
// only differing direct defaults beside it, using the exact same override
// values as the typed registration below.
const DIRECT_INPUT_DEFAULTS = {
    terminal_exec: { max_output_chars: 8000 },
    parallel_batch: { view: "compact" },
    process_wait: { max_chars: 8000 },
    process_logs: { max_chars: 8000, detail: "compact" },
};
const directInputDefaults = (domain, operation) => ({ ...agentOperationDefaults(domain, operation), ...DIRECT_INPUT_DEFAULTS[operation] });
// Default discovery favors everyday agent workflows; exact lookups and
// queries always search the full catalog, including advanced diagnostics.
const CORE_CATALOG_OPERATIONS = {
    runtime: new Set(["terminal_exec", "process_wait", "process_logs", "process_stop", "process_start", "process_list",
        "terminal_start", "terminal_write", "terminal_read", "terminal_stop",
        "task_checkpoint", "task_read", "task_plan_update", "task_goal_report", "task_human_step_request", "task_worker_request", "task_workers", "task_worker_control", "task_worker_result", "task_list", "task_finish", "task_cancel", "continuation_arm", "continuation_cancel", "task_resume_fresh", "task_resume_cancel",
        "system_doctor", "runtime_health", "harness_metrics", "task_recovery_history", "connection_diagnosis", "parallel_batch", "batch_result", "restart_runtime", "update_runtime"]),
    browser: new Set(["status", "tabs", "open", "new_tab", "close", "shutdown", "snapshot", "links", "table_read", "click", "click_known", "fill", "form_fill",
        "press", "select", "check", "scroll", "wait", "screenshot", "screenshot_delete", "upload_file", "download_wait", "bookmarks_search", "bookmark_add"]),
    integrations: new Set(["skills_list", "skill_read", "brain_context", "brain_search", "brain_read", "brain_create", "brain_edit",
        "telegram_send_message", "telegram_send_file", "http_profiles", "authenticated_http_request"]),
};
function compactDirectResult(operation, result, textResult, detail) {
    if (!result || result.isError || !["terminal_exec", "process_wait", "process_logs"].includes(operation)) {
        return normalizeGatewayInvocationResult(result, textResult);
    }
    // Only known JSON tool results are transformed. Preserve errors, all output
    // truncation counters and cursor/exit metadata. Never echo process argv.
    const content = result.content;
    if (!Array.isArray(content) || content.length !== 1 || content[0]?.type !== "text" || typeof content[0].text !== "string") {
        return normalizeGatewayInvocationResult(result, textResult);
    }
    try {
        const payload = JSON.parse(content[0].text);
        if (!payload || typeof payload !== "object" || Array.isArray(payload))
            return normalizeGatewayInvocationResult(result, textResult);
        const failed = payload.ok === false || (payload.process && typeof payload.process.exitCode === "number" && payload.process.exitCode !== 0);
        if (detail !== "full" && !failed && operation === "terminal_exec" && typeof payload.stdout === "string" && typeof payload.stderr === "string") {
            delete payload.combinedOutput;
        }
        if (payload.process && typeof payload.process === "object" && !Array.isArray(payload.process)) {
            delete payload.process.args;
            delete payload.process.command;
        }
        return textResult(JSON.stringify(payload));
    }
    catch {
        return normalizeGatewayInvocationResult(result, textResult);
    }
}
export function registerStableCapabilityGateways({ registerTextTool, registerRawTool = null, registry, textResult, externalDomains = {}, readFileExcerpt, authorizeBatchItem, recordBatchReceipt, batchReceiptScope = () => "local", turnBudgetController = null, } = {}) {
    if (typeof registerTextTool !== "function" || !registry || typeof textResult !== "function") {
        throw new Error("Stable capability gateway registration bağımlılıkları eksik.");
    }
    const rawGatewayRegister = typeof registerRawTool === "function" ? registerRawTool : registerTextTool;
    const batchItem = z.object({
        domain: z.enum(["files", "runtime", "browser", "desktop", "integrations"]),
        operation: z.string().min(1).max(160),
        arguments: z.record(z.string(), z.unknown()).default({}),
        if_result_hash: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
    }).strict();
    // Make the same guarded, bounded excerpt used by batches a first-class
    // read. The registry, permission checks and read implementation are shared;
    // existing batch callers keep their original receipt and argument format.
    if (readFileExcerpt)
        registerTextTool("file_excerpt", {
            description: "Read known plain UTF-8 file lines: one path (legacy receipt) OR ranges of up to 12 in the same accessible project. Default 80 lines; ranges share the project context and stable same-file snapshot. Top-level start_line, line_count, include_hash provide defaults for ranges. Ranges return ordered per-range receipts, complete lines, and explicit omissions/nextStartLine within the combined byte budget. include_hash:true returns the observed full file SHA-256 (for checked macOS apply_patch). Existing ordinary-file path checks; not a document/PDF parser.",
            inputSchema: excerptSchema.shape,
            annotations: { title: "Read file lines", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        }, async (input) => textResult(await readFileExcerpt(excerptSchema.parse(input))), { projectAware: false, mutationScopes: [], mcpExposed: false, capability: true, pauseGuard: false });
    const batchOptions = {
        view: z.enum(["full", "compact"]).default("full").describe("Compact returns complete JSON receipts as objects instead of escaped text; full preserves the legacy output string."),
        concurrency: z.number().int().min(1).max(12).default(6),
        max_chars_per_result: z.number().int().min(500).max(500_000).default(8000),
        max_total_chars: z.number().int().min(2000).max(950_000).default(90_000),
    };
    const batchCalls = z.array(batchItem).min(1).max(32);
    // These are the exact already-authorized textual receipts, not another
    // process log store. Keep only omitted batch items, in a bounded short
    // lived cache. Terminal bytes remain in the existing process archive.
    const batchReceiptTtl = 15 * 60_000;
    const batchReceiptBudget = 16 * 1024 * 1024;
    const batchReceipts = new Map();
    let receiptChars = 0;
    function dropBatchReceipt(id) {
        const entry = batchReceipts.get(id);
        if (!entry)
            return;
        clearTimeout(entry.timer);
        receiptChars -= entry.value.length;
        batchReceipts.delete(id);
    }
    function keepBatchReceipt(value, scope) {
        if (value.length > batchReceiptBudget)
            return undefined;
        while (receiptChars + value.length > batchReceiptBudget && batchReceipts.size)
            dropBatchReceipt(batchReceipts.keys().next().value);
        const id = "batch-" + randomUUID();
        const expiresAt = Date.now() + batchReceiptTtl;
        const timer = setTimeout(() => dropBatchReceipt(id), batchReceiptTtl);
        timer.unref?.();
        batchReceipts.set(id, { value, scope, expiresAt, timer });
        receiptChars += value.length;
        return { id, totalChars: value.length, retainedUntil: new Date(expiresAt).toISOString() };
    }
    const batchResultShape = {
        result_id: z.string().regex(/^batch-[a-f0-9-]{36}$/u),
        cursor: z.number().int().min(0).default(0),
        max_chars: z.number().int().min(1).max(500_000).default(8000),
    };
    registerTextTool("batch_result", {
        description: "Read the already returned, temporarily retained textual receipt of a truncated parallel_batch item by resultRef.id and cursor. Does not execute the operation again. Terminal raw output is available separately through process_logs. References expire after 15 minutes or capacity eviction.",
        inputSchema: batchResultShape,
        annotations: { title: "Read retained batch receipt", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async (input) => {
        const { result_id, cursor, max_chars } = z.object(batchResultShape).parse(input);
        const entry = batchReceipts.get(result_id);
        if (!entry || entry.expiresAt <= Date.now() || entry.scope !== batchReceiptScope())
            throw new Error("Batch result is unavailable, expired, or belongs to another conversation.");
        let cap = max_chars;
        const start = Math.min(cursor, entry.value.length);
        for (;;) {
            const output = entry.value.slice(start, start + cap), nextCursor = start + output.length;
            const result = JSON.stringify({ resultId: result_id, output, nextCursor, hasMore: nextCursor < entry.value.length, totalChars: entry.value.length });
            if (result.length <= 950_000 || cap <= 1)
                return textResult(result);
            cap = Math.max(1, Math.floor(cap * 0.8));
        }
    }, { projectAware: false, mutationScopes: [], mcpExposed: false, capability: true, pauseGuard: false });
    // Only forwarded by runBudgeted inside this exact admitted outer call.
    // The CLI registry path has no outer context and prepares once itself.
    const batchAdmission = new AsyncLocalStorage();
    async function executeBatch(calls, concurrency, cap, totalCap, view) {
        // Dispatch through the existing per-operation boundary. An invalid or
        // unauthorized item must not prevent unrelated valid items from running.
        // No duplicate catalog lookup or batch-specific operation allowlist.
        const rows = new Array(calls.length);
        const originals = new Map();
        const scope = batchReceiptScope();
        const projectResult = (index, value, hash) => {
            const resultHash = hash ?? createHash("sha256").update(value, "utf16le").digest("hex");
            if (calls[index]?.if_result_hash === resultHash)
                return { output: "", resultHash, unchanged: true };
            originals.set(index, value);
            const preview = previewOutput(value, cap);
            return { output: preview.value, resultHash, ...(preview.omittedChars ? { truncated: true, omittedChars: preview.omittedChars } : {}) };
        };
        const mediaByIndex = new Map();
        // Bound the combined transport, not the supported media of a single tool.
        const mediaBudget = 16 * 1024 * 1024;
        let mediaBytes = 0;
        const budgetContexts = new Map();
        const collect = (prepared) => {
            if (typeof prepared.budgetKey === "string") {
                const old = budgetContexts.get(prepared.budgetKey);
                budgetContexts.set(prepared.budgetKey, { ...prepared, firstNotice: Boolean(old?.firstNotice || prepared.firstNotice), waitClamped: Boolean(old?.waitClamped || prepared.waitClamped) });
            }
            return prepared;
        };
        const prepare = async (gateway, input, admission) => {
            const prepared = await (admission?.prepareRelated?.(gateway, input) ?? turnBudgetController?.prepareInvocation?.(gateway, input) ?? Promise.resolve({ input }));
            return collect(prepared);
        };
        const inherited = batchAdmission.getStore();
        if (inherited)
            inherited.consumed = true;
        const admitted = inherited ? collect(inherited.prepared) : await prepare("runtime_call", { operation: "parallel_batch", arguments: {} });
        const firstWave = Math.min(concurrency, calls.length);
        const nestedNotices = new Set();
        let next = 0;
        async function worker() {
            for (;;) {
                const index = next++;
                const item = calls[index];
                if (!item)
                    return;
                const { domain, operation } = item;
                const base = { index, domain, operation };
                const started = performance.now();
                try {
                    if (domain === "runtime" && ["parallel_batch", "read_batch", "restart_runtime", "update_runtime"].includes(operation))
                        throw new Error("Run runtime lifecycle operations separately; nested batches are not supported.");
                    const excerpt = domain === "files" && operation === "file_excerpt" && Boolean(readFileExcerpt);
                    await authorizeBatchItem?.(domain, operation, item.arguments, excerpt);
                    if (domain === "files" && operation === "file_excerpt" && readFileExcerpt) {
                        const request = excerptSchema.parse(item.arguments);
                        const value = await readFileExcerpt(request);
                        if (request.ranges) {
                            let receipt;
                            try {
                                receipt = JSON.parse(value);
                            }
                            catch { /* Preserve the original unverified receipt below. */ }
                            if (receipt?.complete !== true) {
                                // A partial or unavailable range is not a successful
                                // unchanged receipt. Preserve valid subranges and explicit
                                // failures (including batch_result recovery if truncated).
                                originals.set(index, value);
                                const preview = previewOutput(value, cap);
                                const partial = Array.isArray(receipt?.ranges) && receipt.ranges.some(row => row?.ok === true);
                                rows[index] = { ...base, ok: false, outcome: partial ? "partial" : "reported_failure", output: preview.value,
                                    ...(preview.omittedChars ? { truncated: true, omittedChars: preview.omittedChars } : {}) };
                                continue;
                            }
                        }
                        rows[index] = { ...base, ok: true, ...projectResult(index, value) };
                        continue;
                    }
                    const gateway = domain === "desktop" ? "desktop_call" : stableDomainDefinitions[domain].callTool;
                    const prepared = domain === "desktop" ? { input: { operation, arguments: item.arguments } } : await prepare(gateway, { operation, arguments: item.arguments }, index < firstWave ? admitted : undefined);
                    const args = { ...(prepared.input.arguments ?? item.arguments) };
                    if (domain === "runtime" && operation === "terminal_exec") {
                        // Batch previews can be shortened by the shared transport
                        // budget. Keep the existing bounded recovery reference.
                        if (args.max_output_chars === undefined)
                            args.max_output_chars = Math.max(1000, cap);
                        if (args.retain_output === undefined)
                            args.retain_output = true;
                    }
                    // A batch hashes and retains the existing canonical operation
                    // result. Domain-local agent presentation cannot affect that value.
                    const native = await withAgentExecution("canonical", () => domain === "desktop" ?
                        externalDomains.desktop?.invoke?.(operation, args) :
                        registry.invoke(domain, operation, args));
                    const compacted = domain === "runtime" && ["terminal_exec", "process_wait", "process_logs"].includes(operation) ?
                        compactDirectResult(operation, native, textResult, args.detail) : native;
                    const canonical = domain === "desktop" ? "desktop_call" : registry.metricOperation(operation, domain) ?? domain + "." + operation;
                    const normalized = normalizeInvocationOutcome(compacted, canonical, { operation, arguments: args });
                    const result = normalized.result;
                    const receipt = recoveryReceipt(result, canonical);
                    if (receipt && recordBatchReceipt) {
                        try {
                            await recordBatchReceipt({ operation: canonical, outcome: normalized.outcome, durationMs: Math.round(performance.now() - started), recoveryReceipt: receipt });
                        }
                        catch { /* existing recovery storage is best effort */ }
                    }
                    const blocks = Array.isArray(result?.content) ? result.content : [];
                    let raw = blocks.filter(block => block.type === "text" && typeof block.text === "string").map(block => block.text).join("\n");
                    if (domain === "desktop") {
                        const marker = "\n\n[Equinox Local · Turn Budget]";
                        const noticeAt = raw.indexOf(marker);
                        if (noticeAt >= 0) {
                            nestedNotices.add(raw.slice(noticeAt));
                            raw = raw.slice(0, noticeAt);
                        }
                    }
                    const value = raw || (result?.structuredContent !== undefined ? JSON.stringify(result.structuredContent) : "");
                    let payload = null;
                    try {
                        const parsed = JSON.parse(value.split("\n\n[Equinox Local · Turn Budget]")[0]);
                        if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
                            payload = parsed;
                    }
                    catch { }
                    const process = payload?.process;
                    const outputRef = payload?.outputRef;
                    const id = payload?.processId ?? process?.processId ?? outputRef?.processId;
                    const cursor = payload?.nextCursor ?? outputRef?.nextCursor;
                    const exitCode = payload?.exitCode ?? process?.exitCode;
                    const media = blocks.filter(block => block.type !== "text");
                    const retainedMedia = [];
                    for (const block of media) {
                        const bytes = Buffer.byteLength(JSON.stringify(block));
                        if (mediaBytes + bytes <= mediaBudget) {
                            retainedMedia.push(block);
                            mediaBytes += bytes;
                        }
                    }
                    if (retainedMedia.length)
                        mediaByIndex.set(index, retainedMedia);
                    const ok = Boolean(result) && result.isError !== true && payload?.ok !== false && payload?.primaryActionSucceeded !== false && normalized.outcome !== "uncertain" && normalized.outcome !== "reported_failure";
                    const hash = domain === "runtime" && operation === "terminal_exec" && payload?.completed === true && typeof payload.outputHash === "string" ? payload.outputHash : undefined;
                    const projected = ok && !media.length && normalized.outcome === "returned" ? projectResult(index, value, hash) : (() => {
                        originals.set(index, value);
                        const p = previewOutput(value, cap);
                        return { output: p.value, ...(p.omittedChars ? { truncated: true, omittedChars: p.omittedChars } : {}) };
                    })();
                    rows[index] = { ...base, ok,
                        outcome: normalized.outcome, ...projected,
                        ...(typeof id === "string" && /^proc-[a-zA-Z0-9_-]{6,80}$/u.test(id) ? { processId: id } : {}),
                        ...(typeof cursor === "number" && Number.isSafeInteger(cursor) ? { nextCursor: cursor } : {}),
                        ...(typeof payload?.completed === "boolean" ? { completed: payload.completed } : {}),
                        ...(typeof exitCode === "number" && Number.isSafeInteger(exitCode) ? { exitCode } : {}),
                        ...(media.length ? { mediaCount: retainedMedia.length, ...(media.length > retainedMedia.length ? { mediaOmitted: media.length - retainedMedia.length } : {}) } : {}) };
                }
                catch (error) {
                    const value = error instanceof Error ? error.message : String(error);
                    originals.set(index, value);
                    const p = previewOutput(value, cap);
                    rows[index] = { ...base, ok: false, outcome: "reported_failure", output: p.value, ...(p.omittedChars ? { truncated: true, omittedChars: p.omittedChars } : {}) };
                }
            }
        }
        await Promise.all(Array.from({ length: Math.min(concurrency, calls.length) }, () => worker()));
        const payload = { results: rows, requestedTotalChars: totalCap, note: "Results follow input order. Independent operations may overlap; sequence dependent or conflicting work. Existing per-operation permissions, resource locks and process limits apply. A mediaOmitted count means the combined media transport budget was reached; use an individual read/capture if needed." };
        // Do not hash, preview or retain a different result. Only the final
        // representation changes; the legacy, error, truncated, mixed-media and
        // uncertain receipt forms survive byte-for-byte. A complete plain JSON
        // object is smaller as an object than as an escaped string, and easier
        // for the agent to read. Omit exactly redundant successful terminal
        // fields only when the row carries identical evidence.
        const encodePayload = () => {
            if (view === "full")
                return JSON.stringify(payload);
            let sharedTerminalHint = false, sharedTerminalRetention = false;
            const results = rows.map(row => {
                if (!row.ok || row.truncated || row.unchanged || row.mediaCount || row.mediaOmitted ||
                    (row.outcome !== undefined && row.outcome !== "returned" && row.outcome !== "action_completed"))
                    return row;
                let receipt;
                try {
                    const parsed = JSON.parse(row.output);
                    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || JSON.stringify(parsed) !== row.output)
                        return row;
                    receipt = parsed;
                }
                catch {
                    return row;
                }
                const { output: _, ...identity } = row;
                if (row.domain === "runtime" && row.operation === "terminal_exec" && receipt.ok === true && receipt.completed === true && receipt.exitCode === 0 && row.exitCode === 0 && row.completed === true) {
                    if (receipt.ok === row.ok)
                        delete receipt.ok;
                    if (receipt.completed === row.completed)
                        delete receipt.completed;
                    if (receipt.exitCode === row.exitCode)
                        delete receipt.exitCode;
                    if (receipt.promoted === false)
                        delete receipt.promoted;
                    if (receipt.outputHash === row.resultHash)
                        delete receipt.outputHash;
                    if (receipt.outputHint === "Use process_logs with outputRef.processId, cursor and optional literal query. Retention is bounded; already dropped output cannot be recovered.") {
                        delete receipt.outputHint;
                        sharedTerminalHint = true;
                    }
                    const outputRef = receipt.outputRef;
                    if (outputRef && typeof outputRef === "object" && !Array.isArray(outputRef) &&
                        outputRef.retention === "temporary memory/disk; expires, evicts at capacity, or clears on runtime restart") {
                        // The rule is common to every retained process; preserve all
                        // per-process retention deadlines and recovery identity.
                        const { retention: _, ...fields } = outputRef;
                        receipt.outputRef = fields;
                        sharedTerminalRetention = true;
                    }
                }
                return { ...identity, result: receipt };
            });
            return JSON.stringify({ results, view: "compact", requestedTotalChars: totalCap, note: "Results follow input order. Independent only; normal permissions and limits apply. Complete result objects or original output text; partial/truncated receipts stay explicit. " + (sharedTerminalHint ? "Use process_logs with outputRef.processId and cursor; retention is bounded and dropped output cannot be recovered. " : "") + (sharedTerminalRetention ? "Output retention: temporary memory/disk; expires, evicts at capacity, or clears on runtime restart. " : "") + "If mediaOmitted, read or capture individually." });
        };
        let encoded = encodePayload();
        // Keep the actual MCP transport receipt valid; preserve process IDs and
        // cursors even if a large text preview is shortened.
        while (encoded.length + rows.filter(row => row.truncated).length * 180 > totalCap) {
            const longest = rows.reduce((a, b) => a.output.length >= b.output.length ? a : b);
            if (!longest.output.length)
                break; // mandatory identity/outcome metadata is never silently removed
            const source = originals.get(longest.index) ?? longest.output;
            const next = Math.max(0, Math.floor(longest.output.length * 0.65) - 100);
            const p = next ? previewOutput(source, next) : { value: "", omittedChars: source.length };
            longest.output = p.value;
            longest.truncated = true;
            longest.omittedChars = p.omittedChars;
            encoded = encodePayload();
        }
        // Allocate references only after preview reduction, and never evict an
        // earlier reference in the same response to retain a later one.
        let retainedChars = 0;
        for (const row of rows) {
            const value = originals.get(row.index);
            if (!row.truncated || value === undefined || retainedChars + value.length > batchReceiptBudget)
                continue;
            const ref = keepBatchReceipt(value, scope);
            if (ref) {
                row.resultRef = ref;
                retainedChars += value.length;
            }
        }
        encoded = encodePayload();
        const content = [{ type: "text", text: encoded + [...nestedNotices].join("") }];
        for (const [index, media] of [...mediaByIndex].sort(([a], [b]) => a - b)) {
            content.push({ type: "text", text: "Media for batch item " + index + " (" + calls[index].domain + "." + calls[index].operation + ")." }, ...media);
        }
        let response = { content };
        for (const prepared of budgetContexts.values())
            response = turnBudgetController?.decorateResult?.(response, prepared) ?? response;
        return response;
    }
    const batchAnnotations = { title: "Parallel operations", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };
    registerTextTool("parallel_batch", {
        description: "Run independent local capability operations concurrently, including terminal commands, file operations, browser, desktop, integrations and runtime. Use each operation's normal arguments. Results are ordered; each item reports its own outcome, including validation or access errors. Calls may mutate state; sequence dependent or conflicting work. Use standalone calls for runtime restart/update. file_excerpt reads one known UTF-8 line range or multiple same-project ranges directly. Default concurrency 6, up to 12. Use view:compact for readable JSON result objects and less repeated receipt text; full preserves the legacy output string. Choose per-item and total output budgets; head/tail previews preserve omitted counts and terminal process IDs. Use batch_result for omitted receipt text and process_logs for retained raw terminal output. For known short terminal commands that need no separate raw log beyond the batch receipt, explicitly set retain_output:false per item; terminal_exec raw truncation still auto-retains; batch_result recovers batch receipt truncation. Use compact terminal detail for stable if_result_hash comparisons; minimal omits outputHash. if_result_hash compares a newly executed successful result, never skips execution.",
        inputSchema: { calls: batchCalls, ...batchOptions }, annotations: batchAnnotations,
    }, async (input) => {
        const { calls, concurrency, max_chars_per_result, max_total_chars, view } = z.object({ calls: batchCalls, ...batchOptions }).parse(input);
        return executeBatch(calls, concurrency, max_chars_per_result, max_total_chars, view);
    }, { projectAware: false, mutationScopes: [], mcpExposed: false, capability: true, pauseGuard: false });
    // Keep old clients working without maintaining a second execution path.
    registerTextTool("read_batch", {
        description: "Legacy compatibility alias of parallel_batch: rename reads to calls and prefer parallel_batch. Despite its name, can mutate state; same permissions, concurrency, operation support and legacy full default.",
        inputSchema: { reads: batchCalls, ...batchOptions }, annotations: batchAnnotations,
    }, async (input) => {
        const { reads, concurrency, max_chars_per_result, max_total_chars, view } = z.object({ reads: batchCalls, ...batchOptions }).parse(input);
        return executeBatch(reads, concurrency, max_chars_per_result, max_total_chars, view);
    }, { projectAware: false, mutationScopes: [], mcpExposed: false, capability: true, pauseGuard: false });
    const runBudgeted = async (toolName, input, invoke) => {
        const prepared = turnBudgetController?.prepareInvocation
            ? await turnBudgetController.prepareInvocation(toolName, input)
            : { input, firstNotice: false, waitClamped: false };
        const isBatch = toolName === "runtime_call" && ["parallel_batch", "read_batch"].includes(input.operation ?? "");
        if (isBatch) {
            const admission = { prepared, consumed: false };
            const result = await batchAdmission.run(admission, () => invoke(prepared.input));
            // executeBatch decorates its collected contexts once; it already owns
            // this exact outer admission when consumed.
            if (admission.consumed)
                return result;
            return turnBudgetController?.decorateResult?.(result, prepared) ?? result;
        }
        const result = await invoke(prepared.input);
        return turnBudgetController?.decorateResult
            ? turnBudgetController.decorateResult(result, prepared)
            : result;
    };
    const gatewayName = (domain) => domain === "desktop" ? "desktop_call" : stableDomainDefinitions[domain]?.callTool;
    const directName = (domain, name) => CORE_DIRECT_OPERATIONS.some(([d, n]) => d === domain && n === name) ? name : undefined;
    const brief = (operation, maxDescription = 240) => ({
        name: operation.name, title: operation.title,
        description: operation.description.length > maxDescription ? operation.description.slice(0, maxDescription - 3) + "..." : operation.description,
        readOnly: operation.readOnly, destructive: operation.destructive,
    });
    async function domainCatalog(domain) {
        if (domain === "desktop") {
            const provider = externalDomains.desktop;
            if (!provider)
                throw new Error("Desktop capability provider unavailable.");
            return provider.catalog();
        }
        return registry.catalog(domain);
    }
    async function describeLive(domain, name) {
        const descriptor = (domain === "desktop" ? await externalDomains.desktop.describe(name) : registry.describe(domain, name));
        const canonical = typeof descriptor.name === "string" ? descriptor.name : name;
        const args = capabilityExample(domain, canonical, process.platform);
        // Surface the compact compound routes only when the live schema
        // actually supports them; do not advertise newer arguments to stale
        // or platform-specific operation definitions.
        const properties = descriptor.inputSchema?.properties;
        if (args && domain === "browser" && ["open", "new_tab"].includes(canonical) && properties?.after)
            args.after = { snapshot: "full" };
        const exampleArgs = domain === "browser" && canonical === "screenshot" && properties?.inline ? { tab_id: 123, inline: true } : args;
        const directTool = directName(domain, canonical);
        const agentDefaults = Object.fromEntries(Object.entries(agentOperationDefaults(domain, canonical)).filter(([key, value]) => {
            const property = properties?.[key];
            return property && property.default !== value;
        }));
        const directDefaults = Object.fromEntries(Object.entries(directTool ? directInputDefaults(domain, canonical) : {}).filter(([key, value]) => {
            const property = properties?.[key];
            return property && property.default !== value;
        }));
        return { ...descriptor, domain, callTool: gatewayName(domain), ...(directTool ? { directTool } : {}),
            ...(Object.keys(directDefaults).length ? { directDefaults } : {}), ...(Object.keys(agentDefaults).length ? { agentDefaults } : {}), schemaSource: "live", platform: process.platform,
            ...(domain === "runtime" && canonical === "read_batch" ? { deprecated: true, replacement: { operation: "parallel_batch", callTool: "runtime_call", renameArgument: { reads: "calls" } }, compatibilityNote: "Legacy alias remains executable with the original schema and defaults; use parallel_batch for new calls. Both may mutate state." } : {}),
            ...(domain === "files" && canonical === "apply_patch" ? {
                supportedPlatforms: ["darwin"], available: process.platform === "darwin",
                ...(process.platform !== "darwin" ? { unavailableReason: "Checked text replacement is macOS-only until Windows security metadata preservation is verified. Use authorized terminal_exec instead." } : {}),
            } : {}),
            ...(domain === "files" && canonical === "file_import" ? { attachmentHint: "With ChatGPT's native attachment bridge, pass the actual uploaded attachment through files_call's top-level file field; arguments only need destination/collision if used. arguments.file requires a genuine bridge-supplied download_url/file_id object. Never guess these values." } : {}),
            ...(exampleArgs ? { example: { operation: canonical, arguments: exampleArgs }, exampleNote: "Illustrative arguments; replace placeholder paths, IDs and targets with observed values." } : {}) };
    }
    async function describeMany(operations) {
        // Exact, ordered and bounded; no domain enumeration, fuzzy fallback or
        // automatic invocation. In particular an unavailable Desktop engine
        // does not discard schemas from other domains.
        const schemas = await Promise.all(operations.map(async (requested) => {
            const separator = requested.indexOf(".");
            const domain = requested.slice(0, separator), name = requested.slice(separator + 1);
            try {
                const { platform: _, schemaSource: __, ...descriptor } = await describeLive(domain, name);
                return { ...descriptor, requested, found: true };
            }
            catch {
                return { requested, found: false, error: "Exact operation not registered or its schema unavailable. No action was taken. Search by intent if needed." };
            }
        }));
        // Keep a compound discovery receipt bounded without cutting a schema in
        // half (a truncated schema is unsafe to use). Ordinarily all 8
        // descriptions fit easily; oversized rows keep an exact follow-up key.
        let schemaBytes = 0;
        const bounded = schemas.map(row => {
            if (!row.found)
                return row;
            const bytes = Buffer.byteLength(JSON.stringify(row), "utf8");
            if (schemaBytes + bytes <= 128 * 1024) {
                schemaBytes += bytes;
                return row;
            }
            return { requested: row.requested, found: row.found, schemaOmitted: true, note: "Combined schema budget reached. Request this exact operation individually." };
        });
        return { platform: process.platform, schemaSource: "live", operations: bounded, note: "Exact schemas follow input order. Use directTool if available, or callTool with operation and arguments. No operation was executed." };
    }
    async function discovery(domain, query, operation, view = "core") {
        // names is a lightweight complete catalog, not a guessed schema or
        // operation dispatch. Exact and intent queries still return live schemas.
        if (view === "names" && (query || operation))
            view = "core";
        // Exact scoped lookups need no catalog inventory on the happy path.
        if (operation) {
            const normalized = operation.trim().toLowerCase();
            const separator = normalized.indexOf(".");
            const prefix = separator > 0 ? normalized.slice(0, separator) : "";
            const qualified = CAPABILITY_DOMAIN_NAMES.includes(prefix) && (!domain || domain === prefix);
            if (qualified || domain) {
                try {
                    return await describeLive(qualified ? prefix : domain, qualified ? normalized.slice(separator + 1) : normalized);
                }
                catch { /* Rank alternatives from the live catalog instead. */ }
            }
        }
        if (query && view === "core") {
            const qualified = query.trim().toLowerCase();
            const separator = qualified.indexOf(".");
            const prefix = separator > 0 ? qualified.slice(0, separator) : "";
            if (CAPABILITY_DOMAIN_NAMES.includes(prefix) && (!domain || domain === prefix)) {
                try {
                    const exact = await describeLive(prefix, qualified.slice(separator + 1));
                    return { query, platform: process.platform, schemaSource: "live", count: 1, totalMatches: 1, operations: [exact],
                        note: "Use directTool when available, or callTool with operation and arguments." };
                }
                catch { /* Unknown qualified query falls back to ranked alternatives. */ }
            }
        }
        // A high-precision natural-language intent already supplies its routes.
        // For a multiword query, it cannot be an exact registered operation
        // identifier. Do not spin up or wait for an unrelated Desktop provider.
        // Keep exhaustive/ambiguous name matching and explicit domain filters.
        const routedIntent = !operation && query && /\s/u.test(query.trim())
            ? explicitCapabilityIntent(query, domain) : undefined;
        const domains = domain ? [domain] : routedIntent
            ? CAPABILITY_DOMAIN_NAMES.filter(candidate => routedIntent.routes.some(route => route.startsWith(candidate + ".")))
            : [...CAPABILITY_DOMAIN_NAMES];
        // Optional desktop failure must not break discovery of local commands.
        const settled = await Promise.allSettled(domains.map(domainCatalog));
        const catalogs = settled.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
        const unavailable = settled.flatMap((r, i) => r.status === "rejected" ? [domains[i]] : []);
        if (view === "names") {
            const names = catalogs.map(c => ({ domain: c.domain, callTool: gatewayName(c.domain), count: c.count, operationNames: c.operations.map(o => o.name) }));
            return { platform: process.platform, view: "names", operationCount: names.reduce((sum, d) => sum + d.count, 0), domains: names,
                ...(unavailable.length ? { unavailableDomains: unavailable } : {}),
                note: "Complete current registered names for available domains; listed does not mean enabled, supported or authorized. Native Desktop depends on its engine. For exact arguments use capabilities({operation:'domain.name'}) or operations:[...]. Known operations may be called directly. No action was taken." };
        }
        const candidates = catalogs.flatMap(c => c.operations.map(operation => ({ domain: c.domain, operation })));
        if (operation) {
            const requested = operation.trim().toLowerCase();
            const exact = candidates.filter(c => c.operation.name.toLowerCase() === requested || c.domain + "." + c.operation.name === requested);
            if (exact.length === 1)
                return describeLive(exact[0].domain, exact[0].operation.name);
            if (exact.length > 1)
                return { ambiguous: true, operation, operations: await Promise.all(exact.map(c => describeLive(c.domain, c.operation.name))), note: "Choose the route matching your intended target; no operation was executed." };
            query = operation;
        }
        if (query) {
            const normalizedQuery = query.trim().toLowerCase();
            const exactMatches = candidates.filter(c => c.operation.name === normalizedQuery || c.domain + "." + c.operation.name === normalizedQuery);
            const taskGuidance = !exactMatches.length
                ? (routedIntent ?? explicitCapabilityIntent(query, domain) ?? (!domain || domain === "files" || domain === "runtime" ? capabilityTaskGuidance(query, process.platform) : undefined))
                : undefined;
            // A qualified or underscored operation name is an exact lookup intent
            // in the compact view. Plain words remain cross-domain intent searches
            // (e.g. screenshot can mean either browser or native UI).
            const exactIdentifier = view === "core" && /[._]/u.test(normalizedQuery) && exactMatches.length > 0;
            const ranked = exactIdentifier
                ? exactMatches
                : taskGuidance
                    ? taskGuidance.routes.flatMap(route => candidates.filter(c => c.domain + "." + c.operation.name === route))
                    : rankCapabilities(candidates, query);
            const top = view === "all" ? ranked : ranked.slice(0, 5);
            const schemaCount = view === "all" || taskGuidance ? 3 : 2;
            const operations = await Promise.all(top.map(async (c, i) => {
                const directTool = directName(c.domain, c.operation.name);
                const summary = { ...brief(c.operation), domain: c.domain, callTool: gatewayName(c.domain), ...(directTool ? { directTool } : {}) };
                if (i >= schemaCount)
                    return summary;
                try {
                    return { ...summary, ...await describeLive(c.domain, c.operation.name), description: summary.description };
                }
                catch {
                    return { ...summary, schemaUnavailable: true };
                }
            }));
            const fallback = taskGuidance && domain
                ? await Promise.all(taskGuidance.routes.map(async (route) => {
                    const [targetDomain, name] = route.split(".");
                    if (!targetDomain || !name || targetDomain === domain)
                        return null;
                    try {
                        return await describeLive(targetDomain, name);
                    }
                    catch {
                        return null;
                    }
                })).then(items => items.filter(item => item !== null))
                : [];
            return { query, platform: process.platform, schemaSource: "live", count: operations.length, totalMatches: ranked.length, operations,
                ...(fallback.length ? { fallback } : {}),
                ...(unavailable.length ? { unavailableDomains: unavailable } : {}),
                ...(operation ? { exactMatch: false, requestedOperation: operation } : {}),
                note: taskGuidance
                    ? taskGuidance.note + (operations.length ? " Use the returned callTool and live schema." : "") +
                        (fallback.length ? " The fallback field contains live alternatives outside the requested domain." : !operations.length && taskGuidance.routes.length ? " No matching operation; try searching without the domain filter." : "")
                    : operations.length ? "Use directTool when available, or callTool with operation and arguments. Leading matches include live schemas; look up other exact operations if needed. Known calls need no discovery."
                        : "No matching operation was found; nothing was executed. Try the underlying action or an exact operation name." + (!domain || domain === "files" || domain === "runtime" ? " For general local file or application CLI work, check capabilities({operation:\"terminal_exec\"}); a dedicated operation is not required." : " Remove the domain filter to search other available capabilities.") };
        }
        if (domain) {
            const catalog = catalogs[0];
            if (!catalog)
                throw new Error("Capability catalog unavailable: " + domain);
            const core = CORE_CATALOG_OPERATIONS[domain];
            const operations = catalog.operations.filter(o => view === "all" || !core || core.has(o.name)).map(o => {
                const directTool = directName(domain, o.name);
                return { ...brief(o, view === "all" ? 240 : 160), ...(directTool ? { directTool } : {}) };
            });
            const otherOperationNames = view === "core" && core ? catalog.operations.filter(o => !core.has(o.name)).map(o => o.name) : [];
            return { domain, label: catalog.label, callTool: gatewayName(domain), usageHint: catalog.usageHint ?? null, count: operations.length, totalCount: catalog.count, view, operations,
                ...(otherOperationNames.length ? { otherOperationNames, more: "Additional registered names, not permission or availability; use operation for live schema, view=names for a compact complete list, or view=all for descriptions." } : {}) };
        }
        const summary = catalogs.map(c => ({ domain: c.domain, label: c.label, count: c.count, callTool: gatewayName(c.domain), usageHint: c.usageHint ?? null,
            ...(view === "all" ? { operations: c.operations.map(o => { const directTool = directName(c.domain, o.name); return { ...brief(o), callTool: gatewayName(c.domain), ...(directTool ? { directTool } : {}) }; }) }
                : { operationNames: c.operations.map(o => o.name) }) }));
        return { operationCount: summary.reduce((sum, c) => sum + c.count, 0), domains: summary, platform: process.platform,
            ...(unavailable.length ? { unavailableDomains: unavailable } : {}),
            discoveryHint: "Complete registered names above; listed does not mean enabled, supported or authorized. Use view=names for just the names, or query, one exact operation, or up to 8 qualified names in operations. Current schemas and example routes are returned. Known operations need no lookup; use dynamic gateways when typed connector schemas are stale." };
    }
    registerTextTool("capabilities", {
        description: "Find operations by English/Turkish intent (query), exact name (operation), or up to 8 qualified names (operations). Returns live routes and schemas. view=names lists names; view=all expands results. Known calls need no lookup; use dynamic gateways when typed schemas are stale.",
        inputSchema: {
            domain: z.enum(CAPABILITY_DOMAIN_NAMES).optional().describe("Optional domain filter"),
            query: z.string().min(1).max(160).optional().describe("Search by intent, synonym or operation name across all domains"),
            view: z.enum(["core", "all", "names"]).default("core").describe("Core default; names is compact complete catalog; all expands descriptions. Query/operation still returns live schemas."),
            operation: z.string().min(1).max(160).optional().describe("Exact current operation schema; domain optional"),
            operations: z.array(z.string().regex(/^(?:files|runtime|browser|integrations|desktop)\.[a-z][a-z0-9_.-]{0,159}$/u)).min(1).max(8)
                .refine(names => new Set(names).size === names.length, "Exact operation names must be distinct.").optional()
                .describe("Several exact domain.operation schemas, in one call; omit query, operation and domain."),
        },
        annotations: { title: "Equinox Local capabilities", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async (input) => runBudgeted("capabilities", input, async ({ domain, query, operation, operations, view }) => {
        if (operations) {
            if (query || operation || domain)
                throw new Error("Use operations alone, with domain-qualified exact names.");
            return textResult(JSON.stringify(await describeMany(operations)));
        }
        if (query && operation)
            throw new Error("Use either query or operation, not both.");
        return textResult(JSON.stringify(await discovery(domain, query, operation, view)));
    }), { projectAware: false, mutationScopes: [], mcpExposed: true, capability: false, pauseGuard: false });
    for (const [domain, operation] of CORE_DIRECT_OPERATIONS) {
        if (operation === "file_excerpt" && !readFileExcerpt)
            continue;
        const config = registry.directDefinition(domain, operation);
        if (operation === "parallel_batch")
            config.description = "Run independent known Local operations in one call with ordered compact JSON receipts. Each item uses domain, operation and normal arguments; discover unfamiliar schemas first. Do not batch dependent/conflicting actions or runtime restart/update. Inspect uncertain effects; batch_result recovers omitted receipts and process_logs retained raw output. For known short commands needing no separate raw log, explicitly use terminal_exec retain_output:false; terminal_exec raw truncation still auto-retains; batch_result recovers batch receipt truncation. Use compact terminal detail for if_result_hash comparisons.";
        // Keep the gateway validation/range and apply only the direct defaults.
        for (const [key, value] of Object.entries(directInputDefaults(domain, operation))) {
            const input = config.inputSchema[key];
            if (input)
                config.inputSchema = { ...config.inputSchema, [key]: input.default(value) };
        }
        const toolMeta = operation === "terminal_exec" ? {
            ui: { resourceUri: INLINE_RUN_URI },
            "openai/outputTemplate": INLINE_RUN_URI,
            "openai/toolInvocation/invoking": "Equinox Local running",
            "openai/toolInvocation/invoked": "Equinox Local run finished",
        } : undefined;
        registerTextTool(operation, {
            ...config,
            ...(toolMeta ? { _meta: toolMeta } : {}),
        }, async (input) => runBudgeted(stableDomainDefinitions[domain].callTool, { operation, arguments: input }, async (prepared) => {
            const result = await registry.invoke(domain, operation, prepared.arguments);
            return compactDirectResult(operation, result, textResult, prepared.arguments?.detail);
        }), {
            projectAware: false,
            mutationScopes: [],
            mcpExposed: true,
            capability: false,
            pauseGuard: false,
        });
    }
    for (const [domain, definition] of Object.entries(STABLE_CAPABILITY_DOMAINS)) {
        const callInputSchema = {
            operation: z.string().min(1).max(160).describe("Çağrılacak dinamik Equinox Local operation adı"),
            arguments: z.record(z.string(), z.unknown()).default({}).describe("Seçilen operation'ın güncel JSON giriş şemasına uyan argümanlar"),
        };
        const callMeta = domain === "files" ? {} : {
            ui: { resourceUri: INLINE_RUN_URI },
            "openai/outputTemplate": INLINE_RUN_URI,
            "openai/toolInvocation/invoking": "Equinox Local running",
            "openai/toolInvocation/invoked": "Equinox Local run finished",
        };
        if (domain === "files") {
            callInputSchema.file = z.object({
                download_url: z.string().url(),
                file_id: z.string().min(1).max(256),
                mime_type: z.string().min(1).max(200).optional(),
                file_name: z.string().min(1).max(255).optional(),
            }).strict().optional().describe("ChatGPT tarafından native attachment bridge üzerinden sağlanan isteğe bağlı tek dosya");
            callMeta["openai/fileParams"] = ["file"];
        }
        const registerGateway = domain === "files" ? rawGatewayRegister : registerTextTool;
        const operationNames = registry.catalog(domain).operations.map(o => o.name).join(", ");
        registerGateway(definition.callTool, {
            description: `${definition.label}. Live schema: capabilities({domain:"${domain}",operation:"..."}). ` +
                (domain === "runtime" ? " parallel_batch runs independent calls (read_batch legacy). task_list finds exact IDs; task_read resumes. Native worker control/result require the owning root conversation." : "") +
                (domain === "integrations" ? " Skills: skills_list/skill_read. Recall: brain_context/brain_search; exact record: brain_read/brain_edit; durable note: brain_create. Telegram: human updates." : "") +
                (domain === "files" ? " For file_import select the real attachment in the top-level file field; never invent a download URL or file ID." : "") +
                (stableDomainDefinitions[domain].usageHint ? ` ${stableDomainDefinitions[domain].usageHint}` : "") +
                ` Operations: ${operationNames}.`,
            inputSchema: callInputSchema,
            annotations: {
                title: `${definition.label} capability çağrısı`,
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: definition.openWorldHint,
            },
            _meta: callMeta,
        }, async (input) => runBudgeted(definition.callTool, input, async ({ operation, arguments: operationArguments, file }) => {
            let invocationArguments = domain === "files" && file !== undefined
                ? { ...operationArguments, file }
                : operationArguments;
            // Select agent-friendly existing view defaults before expensive
            // operation-specific reads, but leave explicit arguments, CLI and
            // batch execution alone. Resolve only exact registered fields.
            if (activeAgentExecution() === "mcp") {
                const canonical = registry.metricOperation(operation, domain);
                const defaults = canonical ? agentOperationDefaults(domain, canonical.slice(domain.length + 1)) : {};
                if (Object.keys(defaults).some(key => invocationArguments?.[key] === undefined)) {
                    const shape = registry.directDefinition(domain, operation).inputSchema;
                    invocationArguments = { ...invocationArguments };
                    for (const [key, value] of Object.entries(defaults)) {
                        if (Object.hasOwn(shape, key) && invocationArguments[key] === undefined)
                            invocationArguments[key] = value;
                    }
                }
            }
            const result = await registry.invoke(domain, operation, invocationArguments);
            return normalizeGatewayInvocationResult(result, textResult);
        }), {
            projectAware: false,
            mutationScopes: [],
            mcpExposed: true,
            capability: false,
            pauseGuard: false,
        });
    }
}
