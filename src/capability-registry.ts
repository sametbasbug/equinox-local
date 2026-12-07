import * as z from "zod/v4";
import { createHash,randomUUID } from "node:crypto";
import { previewOutput } from "./process-manager.js";
import { INLINE_RUN_URI } from "./equinox-inline-run.js";
import { normalizeInvocationOutcome,recoveryReceipt } from "./equinox-local-tool-registration.js";

type StableDomainName = "files" | "browser" | "integrations" | "runtime";
type CapabilityDomainDefinition = {
  label: string;
  callTool: string;
  usageHint?: string;
  openWorldHint?: boolean;
};
type CapabilityAnnotations = {
  title?: unknown;
  readOnlyHint?: unknown;
  destructiveHint?: unknown;
  idempotentHint?: unknown;
  openWorldHint?: unknown;
};
type NormalizedAnnotations = {
  title: string | null;
  readOnly: boolean;
  destructive: boolean;
  idempotent: boolean;
  openWorld: boolean;
};
type SchemaShape = Record<string, z.ZodType>;
type CapabilityConfig = {
  description?: unknown;
  annotations?: CapabilityAnnotations;
  inputSchema?: SchemaShape;
};
type RegistryInput = {
  name?: string;
  config?: CapabilityConfig;
  inputSchema?: SchemaShape;
  invoke?: (args: Record<string, unknown>) => unknown | Promise<unknown>;
  domain?: string | null;
};
type CapabilityRecord = {
  name: string;
  domain: string;
  description: string;
  annotations: NormalizedAnnotations;
  inputObjectSchema: z.ZodObject<SchemaShape>;
  invoke: (args: Record<string, unknown>) => unknown | Promise<unknown>;
};
type PublicOperation = {
  name: string;
  title: string;
  description: string;
  readOnly: boolean;
  destructive: boolean;
  idempotent: boolean;
  openWorld: boolean;
};
type PublicCatalog = {
  domain: string;
  label: string;
  usageHint: string | null;
  count: number;
  operations: PublicOperation[];
};
type Registry = {
  register: (input?: RegistryInput) => {registered: boolean;name: string;domain: string | null};
  catalog: (domain: string) => PublicCatalog;
  describe: (domain: string, name: string) => Record<string, unknown>;
  metricOperation: (name:string,domain?:string) => string|null;
  directDefinition: (domain: string, name: string) => GatewayConfig;
  invoke: (domain: string,name: string,rawArguments?: unknown) => Promise<unknown>;
  summary: () => {operationCount: number;domains: Array<{
    domain:string;label:string;count:number;callTool:string;usageHint:string|null
  }>};
};
type GatewayResult = {
  isError?: boolean;
  content?: Array<{type?: string;text?: string;[key: string]: unknown}>;
  structuredContent?: unknown;
  [key: string]: unknown;
};
type GatewayInput = {
  reads?:unknown;
  calls?:unknown;
  concurrency?:unknown;
  max_chars_per_result?:unknown;
  max_total_chars?:unknown;
  domain?: string;
  query?: string;
  view?: "core" | "all";
  operation?: string;
  arguments?: Record<string, unknown>;
  file?: unknown;
};
type GatewayConfig = {
  description: string;
  inputSchema: SchemaShape;
  annotations: CapabilityAnnotations;
  _meta?: Record<string, unknown>;
};
type GatewayRegistration = (
  name: string,
  config: GatewayConfig,
  handler: (input: GatewayInput) => Promise<unknown>,
  options?: {projectAware: boolean;mutationScopes: string[];mcpExposed: boolean;capability: boolean;pauseGuard?: boolean},
) => unknown;
type ExternalProvider = {
  summary?: () => Promise<{count?: number}>;
  catalog: () => Promise<PublicCatalog>;
  describe: (operation: string) => Promise<unknown>;
  invoke?: (operation:string,args:Record<string,unknown>)=>Promise<unknown>;
};
type BudgetController = {
  prepareInvocation?: (toolName: string, input: GatewayInput) => Promise<{input: GatewayInput;firstNotice?: boolean;waitClamped?: boolean}>;
  decorateResult?: (result: unknown,prepared: {input: GatewayInput;firstNotice?: boolean;waitClamped?: boolean}) => unknown;
};
type StableGatewayOptions = {
  registerTextTool: GatewayRegistration;
  registerRawTool?: GatewayRegistration | null;
  registry: Registry;
  textResult: (text: string) => unknown;
  externalDomains?: Record<string, ExternalProvider>;
  readFileExcerpt?:(args:{project:string;path:string;start_line:number;line_count:number})=>Promise<string>;
  authorizeBatchItem?:(domain:string,operation:string,args:Record<string,unknown>,readOnly:boolean)=>Promise<void>;
  batchReceiptScope?:()=>string;
  recordBatchReceipt?:(entry:{operation:string;outcome:string;durationMs:number;recoveryReceipt:NonNullable<ReturnType<typeof recoveryReceipt>>})=>unknown|Promise<unknown>;
  turnBudgetController?: BudgetController | null;
};


export const STABLE_CAPABILITY_DOMAINS = Object.freeze({
  files: Object.freeze({
    label: "Projects & assets",
    callTool: "files_call",
    openWorldHint: false,
    usageHint: "For a PNG, JPEG or WebP that already exists on this computer, prefer image_view when the task is visual inspection. Do not use file_export or copy the image into ChatGPT/container merely to inspect it; file_export is for intentional file transfer. If you already have a local path, use it directly; for an existing PNG screenshot, image_view region and zoom inspect pixels without recapture. For opaque Task Capsule attachment references, use the exact task-scoped attachment reader only when the task actually needs file contents.",
  }),
  browser: Object.freeze({
    label: "Equinox Browser",
    callTool: "browser_call",
    openWorldHint: true,
    usageHint: "Core arguments: open(url), tabs(), snapshot(tab_id?, mode?, max_nodes?), click(ref), fill(ref,value), press, screenshot(), shutdown(). In click/fill use after:{snapshot: \"delta\"} (or \"full\") for a fresh snapshot in one call. Reuse current snapshot references. Default to isolated Agent Browser; target=user only when personal Chrome is explicitly required. Never silently switch contexts.",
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

export function externalCapabilityDomainDefinition(domain: string, platform = process.platform): CapabilityDomainDefinition | null {
  const definition = externalDomainDefinitions[domain];
  if (!definition) return null;
  if (domain === "desktop" && platform === "win32") {
    return Object.freeze({ ...definition, label: "Windows desktop",
      usageHint: "Windows UI automation through pinned Microsoft winapp. Use browser_call for web content instead of desktop automation." });
  }
  return definition;
}

const stableDomainDefinitions: Record<string, CapabilityDomainDefinition> = STABLE_CAPABILITY_DOMAINS;
const externalDomainDefinitions: Record<string, CapabilityDomainDefinition> = EXTERNAL_CAPABILITY_DOMAINS;

export const CAPABILITY_DOMAIN_NAMES = Object.freeze([
  ...Object.keys(STABLE_CAPABILITY_DOMAINS),
  ...Object.keys(EXTERNAL_CAPABILITY_DOMAINS),
]);

const RETIRED_TERMINAL_FIRST_OPERATION_NAMES = new Set([
  "apply_patch",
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

function isStableGatewayName(name: string): boolean {
  return name === "capabilities" ||
    Object.values(STABLE_CAPABILITY_DOMAINS).some((domain) => domain.callTool === name) ||
    Object.values(EXTERNAL_CAPABILITY_DOMAINS).some((domain) => domain.callTool === name) ||
    RETIRED_TOP_LEVEL_GATEWAY_NAMES.has(name);
}

export function inferCapabilityDomain(name: unknown): StableDomainName | null {
  if (typeof name !== "string" || !name) return null;
  if (isStableGatewayName(name)) return null;
  if (EXCLUDED_PREFIXES.some((prefix) => name.startsWith(prefix))) return null;
  if (RETIRED_TERMINAL_FIRST_PREFIXES.some((prefix) => name.startsWith(prefix))) return null;
  if (RETIRED_TERMINAL_FIRST_OPERATION_NAMES.has(name)) return null;

  if (name.startsWith("equinox_browser_")) return "browser";
  if (FILE_OPERATION_NAMES.has(name)) return "files";
  if (name.startsWith("release_") || name.startsWith("deployment_") ||
      name === "baseline_promote" || name === "credential_status") return null;
  if (INTEGRATION_OPERATION_NAMES.has(name)) {
    return "integrations";
  }

  return "runtime";
}

function cloneJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

function serializeInputSchema(schema: z.ZodType): unknown {
  try {
    return cloneJson(z.toJSONSchema(schema));
  } catch (error) {
    return {
      type: "object",
      additionalProperties: false,
      schemaSerializationError:
        error instanceof Error ? error.message : String(error),
    };
  }
}

function normalizeAnnotations(annotations: CapabilityAnnotations = {}): NormalizedAnnotations {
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

function publicOperationName(record: CapabilityRecord): string {
  if (record.domain === "browser" && record.name.startsWith("equinox_browser_")) {
    return record.name.slice("equinox_browser_".length);
  }
  return record.name;
}

function publicSummary(record: CapabilityRecord): PublicOperation {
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

function publicDescriptor(record: CapabilityRecord): Record<string, unknown> {
  return {
    ...publicSummary(record),
    domain: record.domain,
    inputSchema: serializeInputSchema(record.inputObjectSchema),
  };
}

export function createCapabilityRegistry({ inferDomain = inferCapabilityDomain }: {inferDomain?: (name: string) => StableDomainName | null} = {}): Registry {
  const records = new Map<string, CapabilityRecord>();

  function register({ name, config = {}, inputSchema, invoke, domain }: RegistryInput = {}) {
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

    const rawShape: SchemaShape = inputSchema ?? config.inputSchema ?? {};
    const inputObjectSchema = z.strictObject(rawShape);
    const record: CapabilityRecord = Object.freeze({
      name,
      domain: resolvedDomain,
      description:
        typeof config.description === "string" && config.description.trim()
          ? config.description.trim()
          : "",
      annotations: Object.freeze(normalizeAnnotations(config.annotations)),
      inputObjectSchema,
      invoke,
    });

    records.set(name, record);
    return { registered: true, name, domain: resolvedDomain };
  }

  function getRecord(domain: string, name: string): CapabilityRecord {
    if (!Object.hasOwn(STABLE_CAPABILITY_DOMAINS, domain)) {
      throw new Error(`Bilinmeyen capability domain: ${domain}`);
    }
    const direct = records.get(name);
    if (direct?.domain === domain) return direct;
    const aliased = [...records.values()].find(
      (record) => record.domain === domain && publicOperationName(record) === name,
    );
    if (!aliased) {
      throw new Error(`${domain} capability kataloğunda operation bulunamadı: ${name}`);
    }
    return aliased;
  }

  function catalog(domain: string): PublicCatalog {
    if (!Object.hasOwn(STABLE_CAPABILITY_DOMAINS, domain)) {
      throw new Error(`Bilinmeyen capability domain: ${domain}`);
    }
    const operations = [...records.values()]
      .filter((record) => record.domain === domain)
      .sort((a, b) => publicOperationName(a).localeCompare(publicOperationName(b)))
      .map(publicSummary);
    return {
      domain,
      label: stableDomainDefinitions[domain]!.label,
      usageHint: stableDomainDefinitions[domain]!.usageHint ?? null,
      count: operations.length,
      operations,
    };
  }

  function metricOperation(name:string,domain?:string):string|null {
    try {
      const record=domain?getRecord(domain,name):records.get(name);
      return record?record.domain+"."+publicOperationName(record):null;
    }catch{return null;}
  }

  function describe(domain: string, name: string): Record<string, unknown> {
    return publicDescriptor(getRecord(domain, name));
  }

  function directDefinition(domain: string, name: string): GatewayConfig {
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

  async function invoke(domain: string, name: string, rawArguments: unknown = {}): Promise<unknown> {
    const record = getRecord(domain, name);
    const parsedArguments = await record.inputObjectSchema.parseAsync(rawArguments ?? {});
    return record.invoke(parsedArguments);
  }

  function summary() {
    const domains = Object.keys(STABLE_CAPABILITY_DOMAINS).map((domain) => {
      const count = [...records.values()].filter((record) => record.domain === domain).length;
      return {
        domain,
        label: stableDomainDefinitions[domain]!.label,
        count,
        callTool: stableDomainDefinitions[domain]!.callTool,
        usageHint: stableDomainDefinitions[domain]!.usageHint ?? null,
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
    metricOperation,
    directDefinition,
    invoke,
    summary,
  });
}

function normalizeGatewayInvocationResult(result: GatewayResult | null | undefined, textResult: (text: string) => unknown): unknown {
  if (!result || result.isError) return result;

  const content = Array.isArray(result.content) ? result.content : [];
  const text = content
    .filter((item) => item && item.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n");
  const hasNonTextContent = content.some((item) => item && item.type !== "text");

  if (hasNonTextContent) {
    return {
      ...result,
      content,
    };
  }

  if (text) return textResult(text);

  if (result.structuredContent !== undefined) {
    return textResult(JSON.stringify(result.structuredContent, null, 2));
  }

  return textResult(JSON.stringify(result, null, 2));
}

// A small, typed MCP surface for common workflows. The existing gateways and
// CLI continue to invoke the same validated records; no second backend.
export const HARNESS_INSTRUCTIONS =
  "Equinox Local is the local execution harness. Use terminal_exec for commands on the user's computer. Output previews default to head/tail; increase max_output_chars as needed or use process_logs with the existing outputRef/processId and cursor or literal query instead of re-running. Use if_output_hash for optional unchanged successful receipts or compare_to_process_id against an explicitly retained baseline; use list_projects when a project is unknown, and project_context for an optional single-call briefing on unfamiliar project work. " +
  "For long tasks, save a task_checkpoint with objective, completed work and next steps. If more work remains at the end of a turn, set auto_continue=true on the checkpoint, then send a normal final response. " +
  "Update existing tasks with mode=delta and expected_revision, a maintained working context and only newly completed items. On continuation read task_read; use view=full when older detail is needed; use task_resume_fresh when the current conversation needs a fresh chat, and task_finish when done. " +
  "If Brain is connected, use brain_context or brain_search before relevant work and brain_create only for durable authorized facts. " +
  "Use browser_call for isolated Agent Browser (snapshot, click, fill, open, wait, shutdown) and desktop_call for native UI. Prefer inspect_ui for semantic-only reads, exact-window see with roi for visual regions, macOS capture for short visual transitions, and macOS click after for explicit verification or bounded follow-up without replay. Ambiguous macOS actions with exact pid/window_id return an automatic fresh tree. Never silently switch to personal Chrome. " +
  "Use runtime_call parallel_batch for independent operations (including terminal commands and mutations) across local capability domains. Keep dependent operations sequential; existing permissions and resource-specific locks apply. Use separate calls for runtime restart/update; connection_diagnosis distinguishes local runtime/tunnel/bridge evidence from reported external HTTP failures. A 429 or timeout does not establish device power. Use capabilities only for unfamiliar operations or exact schemas; no catalog call is required before a known valid call. Respect runtime permissions, task bindings and Turn Budget.";

const CORE_DIRECT_OPERATIONS = [
  ["runtime", "terminal_exec"], ["runtime", "process_wait"], ["runtime", "process_logs"],
  ["runtime", "task_checkpoint"], ["runtime", "task_read"], ["runtime", "task_plan_update"], ["runtime", "task_finish"],
  ["runtime", "continuation_arm"], ["runtime", "task_resume_fresh"],
  ["files", "list_projects"], ["files", "project_context"], ["integrations", "brain_context"],
  ["integrations", "brain_search"], ["integrations", "brain_create"],
] as const;

// Default discovery favors everyday agent workflows; exact lookups and
// queries always search the full catalog, including advanced diagnostics.
const CORE_CATALOG_OPERATIONS: Record<string, ReadonlySet<string>> = {
  runtime: new Set(["terminal_exec", "process_wait", "process_logs", "process_stop", "process_start", "process_list",
    "terminal_start", "terminal_write", "terminal_read", "terminal_stop",
    "task_checkpoint", "task_read", "task_plan_update", "task_goal_report", "task_human_step_request", "task_worker_request", "task_workers", "task_list", "task_finish", "task_cancel", "continuation_arm", "continuation_cancel", "task_resume_fresh", "task_resume_cancel",
    "system_doctor", "runtime_health", "harness_metrics", "task_recovery_history", "connection_diagnosis", "parallel_batch", "read_batch", "batch_result", "restart_runtime", "update_runtime"]),
  browser: new Set(["status", "tabs", "open", "new_tab", "close", "shutdown", "snapshot", "click", "fill",
    "press", "select", "check", "scroll", "wait", "screenshot", "screenshot_delete", "upload_file", "download_wait", "bookmarks_search", "bookmark_add"]),
  integrations: new Set(["skills_list","skill_read","brain_context", "brain_search", "brain_read", "brain_create", "brain_edit",
    "telegram_send_message", "telegram_send_file", "http_profiles", "authenticated_http_request"]),
};

function compactDirectResult(operation: string, result: GatewayResult | null | undefined, textResult: (text: string) => unknown, detail?:unknown): unknown {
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
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return normalizeGatewayInvocationResult(result, textResult);
    const failed=payload.ok===false||(payload.process&&typeof payload.process.exitCode==="number"&&payload.process.exitCode!==0);
    if (detail!=="full"&&!failed&&operation === "terminal_exec" && typeof payload.stdout === "string" && typeof payload.stderr === "string") {
      delete payload.combinedOutput;
    }
    if (payload.process && typeof payload.process === "object" && !Array.isArray(payload.process)) {
      delete payload.process.args;
      delete payload.process.command;
    }
    return textResult(JSON.stringify(payload));
  } catch {
    return normalizeGatewayInvocationResult(result, textResult);
  }
}

export function registerStableCapabilityGateways({
  registerTextTool,
  registerRawTool = null,
  registry,
  textResult,
  externalDomains = {},
  readFileExcerpt,
  authorizeBatchItem,
  recordBatchReceipt,
  batchReceiptScope=()=>"local",
  turnBudgetController = null,
}: StableGatewayOptions = {} as StableGatewayOptions): void {
  if (typeof registerTextTool !== "function" || !registry || typeof textResult !== "function") {
    throw new Error("Stable capability gateway registration bağımlılıkları eksik.");
  }
  const rawGatewayRegister = typeof registerRawTool === "function" ? registerRawTool : registerTextTool;
  const batchItem=z.object({
    domain:z.enum(["files","runtime","browser","desktop","integrations"]),
    operation:z.string().min(1).max(160),
    arguments:z.record(z.string(),z.unknown()).default({}),
    if_result_hash:z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  }).strict();
  const excerptSchema=z.object({
    project:z.string().min(1).max(1024),
    path:z.string().min(1).max(4096),
    start_line:z.number().int().min(1).max(1000000).default(1),
    line_count:z.number().int().min(1).max(1000).default(80),
  }).strict();
  const batchOptions={
    concurrency:z.number().int().min(1).max(12).default(6),
    max_chars_per_result:z.number().int().min(500).max(500_000).default(8000),
    max_total_chars:z.number().int().min(2000).max(950_000).default(90_000),
  };
  const batchCalls=z.array(batchItem).min(1).max(32);
  // These are the exact already-authorized textual receipts, not another
  // process log store. Keep only omitted batch items, in a bounded short
  // lived cache. Terminal bytes remain in the existing process archive.
  const batchReceiptTtl=15*60_000;
  const batchReceiptBudget=16*1024*1024;
  type BatchReceipt={value:string;scope:string;expiresAt:number;timer:ReturnType<typeof setTimeout>};
  const batchReceipts=new Map<string,BatchReceipt>();
  let receiptChars=0;
  function dropBatchReceipt(id:string){
    const entry=batchReceipts.get(id);if(!entry)return;
    clearTimeout(entry.timer);receiptChars-=entry.value.length;batchReceipts.delete(id);
  }
  function keepBatchReceipt(value:string,scope:string){
    if(value.length>batchReceiptBudget)return undefined;
    while(receiptChars+value.length>batchReceiptBudget&&batchReceipts.size)
      dropBatchReceipt(batchReceipts.keys().next().value!);
    const id="batch-"+randomUUID();
    const expiresAt=Date.now()+batchReceiptTtl;
    const timer=setTimeout(()=>dropBatchReceipt(id),batchReceiptTtl);timer.unref?.();
    batchReceipts.set(id,{value,scope,expiresAt,timer});receiptChars+=value.length;
    return {id,totalChars:value.length,retainedUntil:new Date(expiresAt).toISOString()};
  }
  const batchResultShape={
    result_id:z.string().regex(/^batch-[a-f0-9-]{36}$/u),
    cursor:z.number().int().min(0).default(0),
    max_chars:z.number().int().min(1).max(500_000).default(8000),
  };
  registerTextTool("batch_result",{
    description:"Read the already returned, temporarily retained textual receipt of a truncated parallel_batch item by resultRef.id and cursor. Does not execute the operation again. Terminal raw output is available separately through process_logs. References expire after 15 minutes or capacity eviction.",
    inputSchema:batchResultShape,
    annotations:{title:"Read retained batch receipt",readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  },async(input)=>{
    const {result_id,cursor,max_chars}=z.object(batchResultShape).parse(input);
    const entry=batchReceipts.get(result_id);
    if(!entry||entry.expiresAt<=Date.now()||entry.scope!==batchReceiptScope())
      throw new Error("Batch result is unavailable, expired, or belongs to another conversation.");
    let cap=max_chars;
    const start=Math.min(cursor,entry.value.length);
    for(;;){
      const output=entry.value.slice(start,start+cap),nextCursor=start+output.length;
      const result=JSON.stringify({resultId:result_id,output,nextCursor,hasMore:nextCursor<entry.value.length,totalChars:entry.value.length});
      if(result.length<=950_000||cap<=1)return textResult(result);
      cap=Math.max(1,Math.floor(cap*0.8));
    }
  },{projectAware:false,mutationScopes:[],mcpExposed:false,capability:true,pauseGuard:false});
  type BatchItem=z.infer<typeof batchItem>;
  type BatchRow={index:number;domain:string;operation:string;ok:boolean;outcome?:string;output:string;truncated?:boolean;omittedChars?:number;resultHash?:string;unchanged?:boolean;mediaCount?:number;
    processId?:string;nextCursor?:number;completed?:boolean;exitCode?:number|null;resultRef?:{id:string;totalChars:number;retainedUntil:string}};
  async function executeBatch(calls:BatchItem[],concurrency:number,cap:number,totalCap:number){
    // Dispatch through the existing per-operation boundary. An invalid or
    // unauthorized item must not prevent unrelated valid items from running.
    // No duplicate catalog lookup or batch-specific operation allowlist.
    const rows:BatchRow[]=new Array(calls.length);
    const originals=new Map<number,string>();
    const scope=batchReceiptScope();
    const projectResult=(index:number,value:string,hash?:string)=>{
      const resultHash=hash??createHash("sha256").update(value,"utf16le").digest("hex");
      if(calls[index]?.if_result_hash===resultHash)return {output:"",resultHash,unchanged:true};
      originals.set(index,value);
      const preview=previewOutput(value,cap);
      return {output:preview.value,resultHash,...(preview.omittedChars?{truncated:true,omittedChars:preview.omittedChars}:{})};
    };
    const mediaByIndex=new Map<number,NonNullable<GatewayResult["content"]>>();
    let next=0;
    async function worker(){
      for(;;){
        const index=next++;
        const item=calls[index];
        if(!item)return;
        const {domain,operation}=item;
        const base={index,domain,operation};
        const started=performance.now();
        try{
          if(domain==="runtime"&&["parallel_batch","read_batch","restart_runtime","update_runtime"].includes(operation))
            throw new Error("Run runtime lifecycle operations separately; nested batches are not supported.");
          const excerpt=domain==="files"&&operation==="file_excerpt"&&Boolean(readFileExcerpt);
          await authorizeBatchItem?.(domain,operation,item.arguments,excerpt);
          if(domain==="files"&&operation==="file_excerpt"&&readFileExcerpt){
            const value=await readFileExcerpt(excerptSchema.parse(item.arguments));
            rows[index]={...base,ok:true,...projectResult(index,value)};
            continue;
          }
          const gateway=domain==="desktop"?"desktop_call":stableDomainDefinitions[domain]!.callTool;
          const prepared=domain==="desktop"?{input:{operation,arguments:item.arguments}}:
            await (turnBudgetController?.prepareInvocation?.(gateway,{operation,arguments:item.arguments})??Promise.resolve({input:{operation,arguments:item.arguments}}));
          const args={...(prepared.input.arguments??item.arguments)};
          if(domain==="runtime"&&operation==="terminal_exec"){
            // Batch previews can be shortened by the shared transport
            // budget. Keep the existing bounded recovery reference.
            if(args.max_output_chars===undefined)args.max_output_chars=Math.max(1000,cap);
            if(args.retain_output===undefined)args.retain_output=true;
          }
          const native=(domain==="desktop"?
            await externalDomains.desktop?.invoke?.(operation,args):
            await registry.invoke(domain,operation,args)) as GatewayResult;
          const compacted=domain==="runtime"&&["terminal_exec","process_wait","process_logs"].includes(operation)?
            compactDirectResult(operation,native,textResult,args.detail):native;
          const canonical=domain==="desktop"?"desktop_call":registry.metricOperation(operation,domain)??domain+"."+operation;
          const normalized=normalizeInvocationOutcome(compacted,canonical,{operation,arguments:args});
          const result=normalized.result as GatewayResult;
          const receipt=recoveryReceipt(result,canonical);
          if(receipt&&recordBatchReceipt){
            try{await recordBatchReceipt({operation:canonical,outcome:normalized.outcome,durationMs:Math.round(performance.now()-started),recoveryReceipt:receipt});}
            catch{/* existing recovery storage is best effort */}
          }
          const blocks=Array.isArray(result?.content)?result.content:[];
          const raw=blocks.filter(block=>block.type==="text"&&typeof block.text==="string").map(block=>block.text).join("\n");
          const value=raw||(result?.structuredContent!==undefined?JSON.stringify(result.structuredContent):"");
          let payload:Record<string,unknown>|null=null;
          try{const parsed=JSON.parse(value.split("\n\n[Equinox Local · Turn Budget]")[0]!);
            if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))payload=parsed;}catch{}
          const process=payload?.process as {processId?:unknown;exitCode?:unknown}|undefined;
          const outputRef=payload?.outputRef as {processId?:unknown;nextCursor?:unknown}|undefined;
          const id=payload?.processId??process?.processId??outputRef?.processId;
          const cursor=payload?.nextCursor??outputRef?.nextCursor;
          const exitCode=payload?.exitCode??process?.exitCode;
          const media=blocks.filter(block=>block.type!=="text");
          if(media.length)mediaByIndex.set(index,media);
          const ok=Boolean(result)&&result.isError!==true&&payload?.ok!==false&&payload?.primaryActionSucceeded!==false&&normalized.outcome!=="uncertain"&&normalized.outcome!=="reported_failure";
          const hash=domain==="runtime"&&operation==="terminal_exec"&&payload?.completed===true&&typeof payload.outputHash==="string"?payload.outputHash:undefined;
          const projected=ok&&!media.length&&normalized.outcome!=="in_progress"?projectResult(index,value,hash):(()=>{
            originals.set(index,value);const p=previewOutput(value,cap);return {output:p.value,...(p.omittedChars?{truncated:true,omittedChars:p.omittedChars}:{})};
          })();
          rows[index]={...base,ok,
            outcome:normalized.outcome,...projected,
            ...(typeof id==="string"&&/^proc-[a-zA-Z0-9_-]{6,80}$/u.test(id)?{processId:id}:{}),
            ...(typeof cursor==="number"&&Number.isSafeInteger(cursor)?{nextCursor:cursor}:{}),
            ...(typeof payload?.completed==="boolean"?{completed:payload.completed}:{}),
            ...(typeof exitCode==="number"&&Number.isSafeInteger(exitCode)?{exitCode}:{}),
            ...(media.length?{mediaCount:media.length}:{})};
        }catch(error){const value=error instanceof Error?error.message:String(error);originals.set(index,value);const p=previewOutput(value,cap);
          rows[index]={...base,ok:false,outcome:"reported_failure",output:p.value,...(p.omittedChars?{truncated:true,omittedChars:p.omittedChars}:{})};}
      }
    }
    await Promise.all(Array.from({length:Math.min(concurrency,calls.length)},()=>worker()));
    const payload={results:rows,requestedTotalChars:totalCap,note:"Results follow input order. Independent operations may overlap; sequence dependent or conflicting work. Existing per-operation permissions, resource locks and process limits apply."};
    const attachRef=(row:BatchRow)=>{
      if(row.truncated&&!row.resultRef&&originals.has(row.index)){
        const ref=keepBatchReceipt(originals.get(row.index)!,scope);
        if(ref)row.resultRef=ref;
      }
    };
    for(const row of rows)attachRef(row);
    let encoded=JSON.stringify(payload);
    // Keep the actual MCP transport receipt valid; preserve process IDs and
    // cursors even if a large text preview is shortened.
    while(encoded.length>totalCap){
      const longest=rows.reduce((a,b)=>a.output.length>=b.output.length?a:b);
      if(!longest.output.length)break; // mandatory identity/outcome metadata is never silently removed
      const source=originals.get(longest.index)??longest.output;
      const next=Math.max(0,Math.floor(longest.output.length*0.65)-100);
      const p=next?previewOutput(source,next):{value:"",omittedChars:source.length};
      longest.output=p.value;
      longest.truncated=true;
      longest.omittedChars=p.omittedChars;
      attachRef(longest);
      encoded=JSON.stringify(payload);
    }
    const content:NonNullable<GatewayResult["content"]>=[{type:"text",text:encoded}];
    for(const [index,media] of [...mediaByIndex].sort(([a],[b])=>a-b)){
      content.push({type:"text",text:"Media for batch item "+index+" ("+calls[index]!.domain+"."+calls[index]!.operation+")."},...media);
    }
    return {content};
  }
  const batchAnnotations={title:"Parallel operations",readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true};
  registerTextTool("parallel_batch",{
    description:"Run independent local capability operations concurrently, including terminal commands, file operations, browser, desktop, integrations and runtime. Use each operation's normal arguments. Results are ordered; each item reports its own outcome, including validation or access errors. Calls may mutate state; sequence dependent or conflicting work. Use standalone calls for runtime restart/update. Batch-only file_excerpt supports a bounded UTF-8 line range in a project. Default concurrency 6, up to 12. Choose per-item and total output budgets; head/tail previews preserve omitted counts and terminal process IDs. Use batch_result for omitted receipt text and process_logs for raw terminal output. Optional per-item if_result_hash compares a newly executed successful result, never skips execution.",
    inputSchema:{calls:batchCalls,...batchOptions},annotations:batchAnnotations,
  },async(input)=>{
    const {calls,concurrency,max_chars_per_result,max_total_chars}=z.object({calls:batchCalls,...batchOptions}).parse(input);
    return executeBatch(calls,concurrency,max_chars_per_result,max_total_chars);
  },{projectAware:false,mutationScopes:[],mcpExposed:false,capability:true,pauseGuard:false});
  // Keep old clients working without maintaining a second execution path.
  registerTextTool("read_batch",{
    description:"Compatibility alias of parallel_batch using reads instead of calls. Same permissions, concurrency and operation support; prefer parallel_batch.",
    inputSchema:{reads:batchCalls,...batchOptions},annotations:batchAnnotations,
  },async(input)=>{
    const {reads,concurrency,max_chars_per_result,max_total_chars}=z.object({reads:batchCalls,...batchOptions}).parse(input);
    return executeBatch(reads,concurrency,max_chars_per_result,max_total_chars);
  },{projectAware:false,mutationScopes:[],mcpExposed:false,capability:true,pauseGuard:false});


  const runBudgeted = async (toolName: string, input: GatewayInput, invoke: (prepared: GatewayInput) => Promise<unknown>): Promise<unknown> => {
    const prepared = turnBudgetController?.prepareInvocation
      ? await turnBudgetController.prepareInvocation(toolName, input)
      : { input, firstNotice: false, waitClamped: false };
    const result = await invoke(prepared.input);
    return turnBudgetController?.decorateResult
      ? turnBudgetController.decorateResult(result, prepared)
      : result;
  };

  const compactCatalog = (catalog: PublicCatalog, query: string | undefined, view: "core" | "all" = "core") => {
    const normalizedQuery = typeof query === "string" ? query.trim().toLocaleLowerCase("en-US") : "";
    const operations = (catalog.operations ?? [])
      .filter((operation) => {
        if (!normalizedQuery) {
          const core = CORE_CATALOG_OPERATIONS[catalog.domain];
          return view === "all" || !core || core.has(operation.name);
        }
        return [operation.name, operation.title, operation.description]
          .filter((value) => typeof value === "string")
          .some((value) => value.toLocaleLowerCase("en-US").includes(normalizedQuery));
      })
      .slice(0, 80)
      .map((operation) => ({
        name: operation.name,
        title: operation.title,
        description: typeof operation.description === "string" && operation.description.length > 240
          ? `${operation.description.slice(0, 237)}...`
          : operation.description,
        readOnly: operation.readOnly,
        destructive: operation.destructive,
      }));
    return {
      domain: catalog.domain,
      label: catalog.label,
      usageHint: catalog.usageHint ?? null,
      count: operations.length,
      totalCount: catalog.count ?? operations.length,
      view: normalizedQuery ? "search" : view,
      ...(view === "core" && !normalizedQuery && operations.length < catalog.count
        ? { more: "Use view=all or query/operation to discover additional operations." } : {}),
      operations,
    };
  };

  registerTextTool(
    "capabilities",
    {
      description:
        "Equinox Local'in agent-facing capability yüzeyini keşfeder. Parametresiz çağrı domain özetlerini; domain çağrısı kompakt operation listesini; query filtreli aramayı; operation ise güncel tam JSON giriş şemasını döndürür. Yeni dinamik operation'lar top-level connector şeması değişmeden görünür. Core tools are directly typed; use this catalog for unfamiliar operations only. Domain lists default to core; view=all lists advanced operations too; query and exact operation search the complete catalog.",
      inputSchema: {
        domain: z.enum(CAPABILITY_DOMAIN_NAMES).optional().describe("İsteğe bağlı capability domain"),
        query: z.string().min(1).max(160).optional().describe("Domain kataloğunda ad, başlık veya açıklama araması"),
        view: z.enum(["core", "all"]).default("core").describe("Core everyday operations or all operations including diagnostics"),
        operation: z.string().min(1).max(160).optional().describe("Tam descriptor ve JSON şeması istenen operation adı"),
      },
      annotations: {
        title: "Equinox Local capabilities",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => runBudgeted("capabilities", input, async ({ domain, query, operation, view }) => {
      if ((query || operation) && !domain) {
        throw new Error("capabilities query/operation kullanırken domain zorunludur.");
      }
      if (query && operation) {
        throw new Error("capabilities query ve operation aynı anda kullanılamaz.");
      }
      if (!domain) {
        const staticSummary = registry.summary();
        const externalSummaries: Array<{domain: string;label: string;count: number;callTool: string;usageHint: string | null}> = [];
        for (const [externalDomain, definition] of Object.entries(EXTERNAL_CAPABILITY_DOMAINS)) {
          const provider = externalDomains[externalDomain];
          const summary = provider?.summary ? await provider.summary() : { count: 0 };
          externalSummaries.push({
            domain: externalDomain,
            label: externalCapabilityDomainDefinition(externalDomain)!.label,
            count: summary.count ?? 0,
            callTool: definition.callTool,
            usageHint: externalCapabilityDomainDefinition(externalDomain)!.usageHint ?? null,
          });
        }
        const domains = [...staticSummary.domains, ...externalSummaries];
        return textResult(JSON.stringify({
          operationCount: domains.reduce((total, item) => total + item.count, 0),
          domains,
        }, null, 2));
      }

      if (Object.hasOwn(EXTERNAL_CAPABILITY_DOMAINS, domain)) {
        const provider = externalDomains[domain];
        if (!provider) throw new Error(`Capability provider unavailable: ${domain}`);
        if (operation) return textResult(JSON.stringify(await provider.describe(operation), null, 2));
        return textResult(JSON.stringify(compactCatalog(await provider.catalog(), query, view), null, 2));
      }

      if (operation) return textResult(JSON.stringify(registry.describe(domain, operation), null, 2));
      return textResult(JSON.stringify(compactCatalog(registry.catalog(domain), query, view), null, 2));
    }),
    {
      projectAware: false,
      mutationScopes: [],
      mcpExposed: true,
      capability: false,
    },
  );

  for (const [domain, operation] of CORE_DIRECT_OPERATIONS) {
    const config = registry.directDefinition(domain, operation);
    // Keep the original validation and range, but use a smaller default for
    // direct model-facing terminal output. Explicit requests retain the range.
    if (operation === "terminal_exec") config.inputSchema = {
      ...config.inputSchema, max_output_chars: config.inputSchema.max_output_chars!.default(8000),
    };
    if (operation === "process_wait" || operation === "process_logs") config.inputSchema = {
      ...config.inputSchema, max_chars: config.inputSchema.max_chars!.default(8000),
    };
    if (operation === "task_read" || operation === "task_checkpoint") config.inputSchema = {
      ...config.inputSchema, view: config.inputSchema.view!.default("context"),
    };
    const toolMeta = operation === "terminal_exec" ? {
      ui: { resourceUri: INLINE_RUN_URI },
      "openai/outputTemplate": INLINE_RUN_URI,
      "openai/toolInvocation/invoking": "Equinox Local running",
      "openai/toolInvocation/invoked": "Equinox Local run finished",
    } : undefined;
    registerTextTool(operation, {
      ...config,
      ...(toolMeta ? { _meta: toolMeta } : {}),
    }, async (input) => runBudgeted(stableDomainDefinitions[domain]!.callTool, { operation, arguments: input as Record<string, unknown> }, async (prepared) => {
      const result = await registry.invoke(domain, operation, prepared.arguments);
      return compactDirectResult(operation, result as GatewayResult | null | undefined, textResult,prepared.arguments?.detail);
    }), {
      projectAware: false,
      mutationScopes: [],
      mcpExposed: true,
      capability: false,
      pauseGuard: false,
    });
  }

  for (const [domain, definition] of Object.entries(STABLE_CAPABILITY_DOMAINS)) {
    const callInputSchema: SchemaShape = {
      operation: z.string().min(1).max(160).describe("Çağrılacak dinamik Equinox Local operation adı"),
      arguments: z.record(z.string(), z.unknown()).default({}).describe("Seçilen operation'ın güncel JSON giriş şemasına uyan argümanlar"),
    };
    const callMeta: Record<string, unknown> = domain === "files" ? {} : {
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
    registerGateway(
      definition.callTool,
      {
        description:
          `${definition.label} domain'indeki tek bir operation'ı çağırır. ` +
          `Bilinen operation'ı doğrudan çağır; bilinmeyenler için capabilities({domain: "${domain}", operation: "..."}) veya domain kataloğunu kullan. ` +
          "Operation adları serbest string'dir; yeni operation'lar connector refresh gerektirmez." +
          (domain === "runtime" ? " Native worker family: task_worker_request proposes, task_workers lists revisions, task_worker_control starts/messages/sleeps, task_worker_result reads the reply. Use these operation names through runtime_call and capabilities for exact schemas. Control/result require the calling native root conversation. Long tasks: task_checkpoint saves progress; set auto_continue=true when work remains at turn end, then final. Read task_read on resume, task_resume_fresh for a fresh chat, task_finish when done. Use terminal_exec for commands; process_wait/process_logs for an existing process; system_doctor for health, update_runtime/restart_runtime for runtime lifecycle." : "") +
          (domain === "integrations" ? " Use skills_list/skill_read for explicitly selected reviewed skill entries; use brain_context/brain_search for relevant shared memory, brain_read/brain_edit for exact records, brain_create for durable authorized notes, telegram_send_message for human updates." : "") +
          (stableDomainDefinitions[domain]!.usageHint ? ` ${stableDomainDefinitions[domain]!.usageHint}` : ""),
        inputSchema: callInputSchema,
        annotations: {
          title: `${definition.label} capability çağrısı`,
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: definition.openWorldHint,
        },
        _meta: callMeta,
      },
      async (input) => runBudgeted(definition.callTool, input, async ({ operation, arguments: operationArguments, file }) => {
        const invocationArguments = domain === "files" && file !== undefined
          ? { ...operationArguments, file }
          : operationArguments;
        const result = await registry.invoke(domain, operation!, invocationArguments);
        return normalizeGatewayInvocationResult(result as GatewayResult | null | undefined, textResult);
      }),
      {
        projectAware: false,
        mutationScopes: [],
        mcpExposed: true,
        capability: false,
        pauseGuard: false,
      },
    );
  }
}
