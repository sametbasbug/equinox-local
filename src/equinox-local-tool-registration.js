import { createHash } from "node:crypto";
import { z as schemaZ } from "zod/v4";
import { AsyncLocalStorage } from "node:async_hooks";
import { normalizeMcpCallbackExtra, providerRequestIdFromExtra } from "./native-request-correlation.js";
import { projectAgentResult, withAgentExecution } from "./agent-presentation.js";
import { McpInvocationKeyConflict } from "./mcp-tool-replay-guard.js";
function createGuardedInvocation({ name, config, handler, options, exposeToMcp, beforeHandler, errorResult, runtimeRestartGuardError, agentControl, noteManagedAgentCommand, }) {
    return async (...args) => {
        const restartGuardError = runtimeRestartGuardError(name);
        if (restartGuardError) {
            return errorResult(restartGuardError);
        }
        if (options.pauseGuard !== false &&
            config.annotations?.readOnlyHint !== true) {
            try {
                agentControl.assertMutationAllowed(name);
            }
            catch (error) {
                return errorResult(error);
            }
        }
        if (exposeToMcp) {
            try {
                await noteManagedAgentCommand();
                // Recording the first-use milestone yields to the event loop.
                // Recheck Emergency Stop before dispatching a mutation.
                if (options.pauseGuard !== false && config.annotations?.readOnlyHint !== true) {
                    agentControl.assertMutationAllowed(name);
                }
            }
            catch (error) {
                return errorResult(error);
            }
        }
        return beforeHandler(args, handler);
    };
}
// Count executions inside the replay guard, not duplicate MCP deliveries.
// The callback receives only fixed tool/operation names and numeric metadata.
// A provider workflow ID is not a conversation on its own. Only an
// independently observed exact native ownership join can establish one.
// Keep the ingress ID in invocation-local memory, not event payloads.
export const invocationMetricContext = new AsyncLocalStorage();
export function normalizeInvocationOutcome(result, operation, input) {
    if (!result || typeof result !== "object")
        return { result, outcome: "uncertain" };
    const value = result;
    const blocks = Array.isArray(value.content) ? value.content : [];
    const index = blocks.findIndex(block => block?.type === "text" && typeof block.text === "string");
    const first = index >= 0 ? blocks[index] : null;
    const original = first?.text ?? "";
    const delimiter = "\n\n[Equinox Local · Turn Budget]";
    const split = original.indexOf(delimiter);
    const body = split < 0 ? original : original.slice(0, split);
    const suffix = split < 0 ? "" : original.slice(split);
    let info = null;
    let payload = null;
    if (body.length < 980_000) {
        try {
            const v = JSON.parse(body);
            if (v && typeof v === "object" && !Array.isArray(v))
                payload = v;
        }
        catch { }
    }
    const browser = operation.startsWith("browser.");
    const terminal = operation === "runtime.terminal_exec" || operation === "runtime.process_wait";
    const processStart = operation === "runtime.process_start";
    const processStop = operation === "runtime.process_stop";
    const pty = operation === "runtime.terminal_start" || operation === "runtime.terminal_write";
    if (operation === "desktop_call" && /^\[postcondition satisfied; action receipt ambiguous\]/u.test(body)) {
        info = { state: "partial", next: "Requested state was observed; original action receipt remains ambiguous. Do not replay the action." };
    }
    else if (operation === "desktop_call" && /^(?:\[ambiguous\]|Native action outcome may be uncertain:)/u.test(body)) {
        // Both desktop backends explicitly identify dispatched-but-uncertain
        // actions. Ordinary validation/refusal errors stay reported failures.
        info = { state: "uncertain", next: "Observe the exact target before retrying; do not replay the action." };
    }
    else if (operation === "desktop_call" && /^Window focus completed, but the subsequent capture was unavailable\./u.test(body)) {
        info = { state: "partial", next: "Focus completed; observe the exact window without repeating focus." };
    }
    else if (value.isError === true && ["integrations.telegram_send_message", "integrations.telegram_send_file"].includes(operation) &&
        (payload?.ok === false && (payload.status === "partial" || payload.status === "uncertain") ||
            /^Hata: Telegram (?:message delivery incomplete:|file upload outcome is unconfirmed:)/u.test(body))) {
        // The Telegram adapter provides observed acknowledgements and an
        // unknown delivery tail. Neither a partial send nor an absent ack
        // permits repeating the complete external communication.
        let telegram = payload;
        if (!telegram) {
            const legacy = /^Hata: Telegram (?:message delivery incomplete:|file upload outcome is unconfirmed:)\s*(.*)$/su.exec(body);
            if (legacy?.[1])
                try {
                    const value = JSON.parse(legacy[1]);
                    if (value && typeof value === "object" && !Array.isArray(value))
                        telegram = value;
                }
                catch { }
        }
        const partial = telegram?.status === "partial" && Number.isSafeInteger(telegram.confirmed) && telegram.confirmed > 0;
        info = { state: partial ? "partial" : "uncertain", ...(typeof telegram?.next === "string" && telegram.next.trim() ? {} : {
                next: "Inspect the confirmed messages and uncertain delivery before any further send. Do not replay the original communication."
            }) };
    }
    else if (value.isError === true) {
        // A transport timeout does not prove a dispatched mutation failed.
        const uncertain = browser && /^Hata: Equinox Browser command timed out: /u.test(body) && operation !== "browser.tabs";
        info = uncertain ? { state: "uncertain", next: "Observe the same tab/target before deciding whether to repeat. Do not replay a mutation." } : { state: "reported_failure" };
    }
    else if (browser && payload) {
        if (payload.outcomeUncertain === true || payload.actionDispatched === true && payload.primaryActionSucceeded === false && payload.outcomeUncertain !== false) {
            info = { state: "uncertain", next: "Observe the exact tab/target; never repeat a dispatched action without verifying its effect." };
        }
        else if (operation === "browser.form_fill" && payload.primaryActionSucceeded === false && payload.actionDispatched === true &&
            payload.outcomeUncertain === false && Number.isSafeInteger(payload.completed) && payload.completed > 0) {
            info = { state: "partial", next: "Some form fields were completed. Inspect remaining fields in the exact tab; never replay the whole batch." };
        }
        else if (payload.primaryActionSucceeded === false && payload.actionDispatched === false) {
            info = { state: "not_dispatched", next: payload.blockedByDialog ? "Inspect the dialog on the same tab." : payload.freshSnapshotRequired ? "Take a fresh snapshot of the same tab and target; choose a new ref only after checking its identity." : "Inspect the failure and target state before another action." };
            // Offer an exact bounded read, not an automatic second action or a
            // silent fallback to whatever happens to be the active tab.
            const gateway = input;
            if (!payload.blockedByDialog && payload.freshSnapshotRequired && Number.isSafeInteger(payload.tabId) && payload.tabId > 0) {
                info.recovery = { operation: "snapshot", arguments: { target: gateway?.arguments?.target === "user" ? "user" : "agent", tab_id: payload.tabId, mode: "interactive", max_nodes: 60, sensitive_text: "redact" } };
            }
        }
        else if (payload.primaryActionSucceeded === true) {
            info = payload.after?.ok === false ? { state: "partial", next: "The primary action succeeded; only repeat the failed observation, not the action." } : { state: "action_completed" };
        }
        else if ((operation === "browser.fill" || operation === "browser.type_text") && payload.primaryActionSucceeded === undefined &&
            Number.isSafeInteger(payload.inputVersion) && payload.inputVersion > 0 && Number.isSafeInteger(payload.compoundActionVersion) && payload.compoundActionVersion > 0 &&
            Number.isSafeInteger(payload.tabId) && payload.tabId > 0 && typeof payload.ref === "string" && /^@e[0-9]+$/u.test(payload.ref) && payload.after?.ok === false) {
            // The extension returns this editable input receipt only after its
            // input dispatch. A failed observation is not a failed input and is
            // not evidence of successful submission or final page state.
            info = { state: "partial", next: "Input receipt returned; follow-up observation failed. Observe the same tab; do not repeat input or submission blindly." };
        }
    }
    if (!info && payload) {
        if (payload.autoContinue?.status === "check_saved_state")
            info = { state: "partial", next: "Checkpoint saved; use the returned checkpoint ID/revision/control state and inspect the specific error. Read task_read only if more context is needed; do not re-arm blindly." };
        else if (operation === "files.apply_patch" && payload.ok === false && payload.status === "partial" && Array.isArray(payload.filesChanged) && payload.filesChanged.length > 0) {
            // The guarded patch reports already published files explicitly. A
            // later prepublication failure is not a whole-operation failure.
            info = { state: "partial", ...(typeof payload.next === "string" && payload.next.trim() ? {} : { next: "Inspect the changed file receipts and failed path; do not repeat the whole patch." }) };
        }
        else if (pty && payload.status === "partial" && (payload.startSucceeded === true || payload.input?.status === "partial")) {
            info = { state: "partial", ...(typeof payload.next === "string" && payload.next.trim() ? {} : { next: "Inspect the existing PTY session; do not replay partially accepted input or start." }) };
        }
        else if (payload.status === "ambiguous" || payload.status === "uncertain")
            info = { state: "uncertain",
                ...((terminal || processStart || processStop || pty || operation === "files.apply_patch") && typeof payload.next === "string" && payload.next.trim() ? {} : { next: "Verify the existing result before repeating any mutation." }) };
        else if (pty && payload.after?.ok === false && (payload.writeSucceeded === true || payload.startSucceeded === true))
            info = { state: "partial", ...(typeof payload.after.next === "string" && payload.after.next.trim() ? {} : { next: "The action succeeded; read the existing session, do not replay the action." }) };
        else if (terminal && payload.completed === false && payload.ok !== false)
            info = { state: "in_progress",
                ...(typeof payload.next === "string" && payload.next.trim() ? {} : { next: "Use process_wait or process_logs for the existing process; preserve its ID in the checkpoint." }) };
        else if (terminal && payload.completed === true) {
            const exit = payload.exitCode ?? payload.process?.exitCode;
            const failed = payload.ok === false || (typeof exit === "number" && exit !== 0) || Boolean(payload.signal ?? payload.process?.signal) || Boolean(payload.spawnError ?? payload.process?.spawnError);
            const retained = payload.outputRef?.processId ?? payload.process?.processId;
            // A confirmed zero exit already says the command completed; a second
            // success marker only repeats it. Keep failure/partial/uncertain state
            // and the existing explicit guidance on safe recovery.
            const inputDetail = input;
            if (!failed && exit === 0 && (inputDetail?.arguments?.detail ?? inputDetail?.detail) !== "full")
                return { result, outcome: "returned" };
            info = failed ? { state: "reported_failure", next: "Inspect stdout/stderr" + (retained ? " (process_logs recovers retained output)" : "") +
                    (payload.spawnError ?? payload.process?.spawnError
                        ? "; verify executable, shell and cwd."
                        : "; nonzero exit is the command result, not proof of transport failure.") +
                    " Check actual state and installed commands/libraries before retrying." } : { state: "action_completed" };
        }
        else if (payload.ok === false || payload.primaryActionSucceeded === false || payload.status === "failed")
            info = { state: "reported_failure" };
    }
    if (!info)
        return { result, outcome: "returned" };
    const outcome = info.state === "not_dispatched" ? "reported_failure" : info.state === "action_completed" ? "returned" : info.state;
    // Keep legacy JSON fields, MCP media, error flag and text contract. Only
    // annotate known result states, without wrapping arbitrary page contents.
    if (first && payload && body.length < 980_000) {
        const updated = JSON.stringify({ ...payload, harnessOutcome: info }) + suffix;
        if (updated.length <= 990_000) {
            const content = blocks.map((block, i) => i === index ? { ...block, text: updated } : block);
            const structured = value.structuredContent;
            return { result: { ...value, content, ...(structured?.text === original ? { structuredContent: { ...structured, text: updated } } : {}) }, outcome };
        }
    }
    if (first && info.next && value.isError === true) {
        const updated = original + "\n[Equinox Local · Outcome] " + info.state + ": " + info.next;
        return { result: { ...value, content: blocks.map((block, i) => i === index ? { ...block, text: updated } : block) }, outcome };
    }
    return { result, outcome };
}
// Persist only bounded process/project identifiers from a known terminal
// receipt. Never copy commands, arguments, file contents or stderr into
// durable recovery history (they may contain credentials).
export function recoveryReceipt(result, operation) {
    if (!["runtime.terminal_exec", "runtime.process_start", "runtime.process_wait", "runtime.process_logs"].includes(operation) || !result || typeof result !== "object")
        return;
    const blocks = result.content;
    if (!Array.isArray(blocks))
        return;
    const raw = blocks.find(block => block?.type === "text" && typeof block.text === "string")?.text;
    if (typeof raw !== "string" || raw.length > 990_000)
        return;
    try {
        const data = JSON.parse(raw.split("\n\n[Equinox Local · Turn Budget]")[0]);
        if (!data || typeof data !== "object" || Array.isArray(data))
            return;
        const receipt = {};
        const projectId = data.projectId ?? data.process?.projectId;
        if (typeof projectId === "string" && /^[a-zA-Z0-9_-]{1,80}$/u.test(projectId))
            receipt.projectId = projectId;
        const id = data.processId ?? data.process?.processId ?? data.outputRef?.processId;
        if (typeof id === "string" && /^proc-[a-zA-Z0-9_-]{6,80}$/u.test(id))
            receipt.processId = id;
        const exit = data.exitCode ?? data.process?.exitCode;
        if (Number.isSafeInteger(exit) || exit === null)
            receipt.exitCode = exit;
        if (typeof data.completed === "boolean")
            receipt.completed = data.completed;
        return Object.keys(receipt).length ? receipt : undefined;
    }
    catch {
        return;
    }
}
const invocationKeyPattern = /^[\p{L}\p{N}][\p{L}\p{N} ._:-]{0,79}$/u;
const dynamicMcpGateways = new Set(["runtime_call", "files_call", "browser_call", "desktop_call", "integrations_call"]);
function mcpDeliveryInput(name, input) {
    let canonicalInput = input;
    let presentation = "agent";
    let invocationKey;
    if (input && typeof input === "object" && !Array.isArray(input)) {
        const { presentation: topPresentation, invocation_key: topKey, ...clean } = input;
        let chosenPresentation = topPresentation, chosenKey = topKey;
        if (dynamicMcpGateways.has(name) && clean.arguments && typeof clean.arguments === "object" && !Array.isArray(clean.arguments)) {
            // Older cached gateway schemas already accept operation argument
            // objects. Reserve these two delivery-only fields there as a fallback,
            // and remove them before the live operation's strict validation.
            const { presentation: nestedPresentation, invocation_key: nestedKey, ...operationArguments } = clean.arguments;
            if (topPresentation !== undefined && nestedPresentation !== undefined && topPresentation !== nestedPresentation)
                throw new Error("Conflicting presentation options. No action was taken.");
            if (topKey !== undefined && nestedKey !== undefined && topKey !== nestedKey)
                throw new Error("Conflicting invocation_key options. No action was taken.");
            chosenPresentation ??= nestedPresentation;
            chosenKey ??= nestedKey;
            clean.arguments = operationArguments;
        }
        if (chosenPresentation !== undefined && chosenPresentation !== "agent" && chosenPresentation !== "full")
            throw new Error("presentation must be agent or full. No action was taken.");
        if (chosenPresentation === "full")
            presentation = "full";
        if (chosenKey !== undefined) {
            if (typeof chosenKey !== "string" || !invocationKeyPattern.test(chosenKey.trim()))
                throw new Error("invocation_key must be a nonempty label (up to 80 letters, digits, spaces, period, underscore, colon or hyphen). No action was taken.");
            invocationKey = chosenKey.trim();
        }
        canonicalInput = clean;
    }
    const projectionInput = canonicalInput && typeof canonicalInput === "object" && !Array.isArray(canonicalInput)
        ? { ...canonicalInput, presentation } : canonicalInput;
    return { canonicalInput, projectionInput, presentation, invocationKey };
}
function replayPresentation(result, mode) {
    if (!result || typeof result !== "object")
        return result;
    const value = result;
    const prior = Array.isArray(value.content) ? value.content : [];
    const text = mode === "invocation_key"
        ? "Replay: this invocation_key already ran; the prior receipt is returned, with no new execution."
        : "Replay: the provider reused a delivery identity; the prior receipt is returned, with no new execution. For an intentionally new identical operation use a distinct invocation_key. Do not change the key to retry an uncertain action.";
    // Keep the original text/structured/media receipt intact. The separate
    // block makes conservative reuse visible even on an explicit full view.
    return { ...value, content: [...prior, { type: "text", text }] };
}
function wrapAtMcpBoundary({ name, readOnly, exposeToMcp, handler, mcpToolReplayGuard, authorizeMcpInvocation, errorResult, onInvocation, onInvocationTiming, onInvocationStart, resolveMetricOperation, resolveReplayReadOnly, hasOutputSchema = false, }) {
    if (!exposeToMcp)
        return handler;
    return async (...args) => {
        const entered = performance.now();
        const replayExtra = normalizeMcpCallbackExtra(args[1]);
        const providerRequestId = providerRequestIdFromExtra(replayExtra);
        let delivery;
        try {
            delivery = mcpDeliveryInput(name, args[0]);
        }
        catch (error) {
            return errorResult(error);
        }
        const canonicalInput = delivery.canonicalInput;
        // Authorize before replay lookup or any gateway execution. Delivery
        // options never grant operations or contaminate canonical execution.
        try {
            await authorizeMcpInvocation?.(providerRequestId, name, canonicalInput, readOnly);
        }
        catch (error) {
            return errorResult(error);
        }
        const authorizedAt = performance.now();
        let ownedPresentation = null;
        let suppressed;
        const present = (receipt) => {
            if (hasOutputSchema)
                return receipt.result;
            try {
                return projectAgentResult(receipt.result, name, receipt.operation, delivery.projectionInput, receipt.outcome);
            }
            catch {
                return receipt.result;
            }
        };
        let canonical;
        try {
            canonical = await mcpToolReplayGuard.run({
                toolName: name,
                // Changing presentation alone is not a fresh operation. Retain
                // canonical execution input and the original normalized receipt in
                // the existing replay guard, not the agent-facing representation.
                input: canonicalInput,
                extra: replayExtra,
                ...(delivery.invocationKey ? { invocationKey: delivery.invocationKey } : {}),
                onSuppressed: mode => { suppressed = mode; },
                readOnly: readOnly || resolveReplayReadOnly?.(name, canonicalInput) === true,
                invoke: async () => invocationMetricContext.run({ providerRequestId }, async () => {
                    const started = performance.now();
                    let handlerStarted = started, handlerFinished = started;
                    let outcome = "uncertain";
                    let payloadBytes = null;
                    let recovered;
                    let operation = name;
                    try {
                        operation = resolveMetricOperation?.(name, canonicalInput) ?? name;
                    }
                    catch { }
                    let finishLive = undefined;
                    try {
                        finishLive = onInvocationStart?.({ tool: name, operation });
                    }
                    catch { }
                    try {
                        handlerStarted = performance.now();
                        let raw;
                        try {
                            raw = await withAgentExecution("mcp", () => handler(canonicalInput, ...args.slice(1)));
                        }
                        finally {
                            handlerFinished = performance.now();
                        }
                        const normalized = normalizeInvocationOutcome(raw, operation, canonicalInput);
                        let result = normalized.result;
                        if (!hasOutputSchema && result && typeof result === "object") {
                            const value = result, structured = value.structuredContent;
                            const blocks = Array.isArray(value.content) ? value.content : [];
                            if (structured === null) {
                                const { structuredContent: _, ...rest } = value;
                                result = rest;
                            }
                            else if (structured && typeof structured === "object" && Object.keys(structured).length === 1 &&
                                typeof structured.text === "string" &&
                                blocks.some(block => block?.type === "text" && typeof block.text === "string") &&
                                blocks.filter(block => block?.type === "text" && typeof block.text === "string")
                                    .map(block => block.text).join("\n") === structured.text) {
                                const { structuredContent: _, ...rest } = value;
                                result = rest;
                            }
                        }
                        outcome = normalized.outcome;
                        if (invocationMetricContext.getStore()?.observedTaskId)
                            recovered = recoveryReceipt(result, operation);
                        const receipt = { result, outcome, operation };
                        // The first delivery's actual outward payload size is measured
                        // without caching a second private projection. This closure
                        // belongs only to the owning call; replay callers re-project.
                        const outward = present(receipt);
                        ownedPresentation = { value: outward };
                        try {
                            const encoded = JSON.stringify(outward);
                            if (typeof encoded === "string")
                                payloadBytes = Buffer.byteLength(encoded, "utf8");
                        }
                        catch { }
                        return receipt;
                    }
                    catch (error) {
                        outcome = "reported_failure";
                        throw error;
                    }
                    finally {
                        const receiptStarted = performance.now();
                        try {
                            await onInvocation?.({ tool: name, operation,
                                durationMs: Math.max(0, Math.round(receiptStarted - started)), payloadBytes, outcome,
                                ...(invocationMetricContext.getStore()?.observedTaskId ? { observedTaskId: invocationMetricContext.getStore().observedTaskId } : {}),
                                ...(recovered ? { recoveryReceipt: recovered } : {}) });
                        }
                        catch { /* observability cannot break an owned invocation */ }
                        finally {
                            const finished = performance.now();
                            try {
                                onInvocationTiming?.({
                                    authorizationMs: Math.max(0, authorizedAt - entered),
                                    admissionMs: Math.max(0, handlerStarted - authorizedAt),
                                    handlerMs: Math.max(0, handlerFinished - handlerStarted),
                                    responsePreparationMs: Math.max(0, receiptStarted - handlerFinished),
                                    receiptPersistenceMs: Math.max(0, finished - receiptStarted),
                                    totalMs: Math.max(0, finished - entered),
                                });
                            }
                            catch { /* Ephemeral timing never changes an execution receipt. */ }
                            try {
                                if (typeof finishLive === "function")
                                    finishLive();
                            }
                            catch { }
                        }
                    }
                }),
            });
        }
        catch (error) {
            if (error instanceof McpInvocationKeyConflict)
                return errorResult(error);
            throw error;
        }
        const initial = ownedPresentation;
        const outward = initial ? initial.value : present(canonical);
        return suppressed ? replayPresentation(outward, suppressed) : outward;
    };
}
export function createEquinoxLocalToolRegistrar({ server, capabilityRegistry, runtimeRestartGuardError, errorResult, agentControl, noteManagedAgentCommand, mcpToolReplayGuard, getToolMutationScopes, getMutationLockPlan, withMutationLockPlan, projectContextStorage, defaultProject, projectIdSchema, resolveProjectContext, extractTextContent, authorizeMcpInvocation, onInvocation, onInvocationTiming, onInvocationStart, resolveMetricOperation, resolveReplayReadOnly, } = {}) {
    let registeredToolCount = 0;
    const publishedTools = new Map();
    let publicationUnsupported = false;
    function publicationHash(instructions) {
        if (publicationUnsupported || !publishedTools.size)
            return null;
        function ordered(value) {
            if (Array.isArray(value))
                return value.map(ordered);
            if (value && typeof value === "object")
                return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, ordered(v)]));
            return value;
        }
        return createHash("sha256").update(JSON.stringify(ordered({ instructions, tools: [...publishedTools.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v) }))).digest("hex");
    }
    const registerBoundary = ({ name, inputSchema, registeredConfig, options, wrappedHandler, }) => {
        const exposeToMcp = options.mcpExposed ?? false;
        const registerCapability = options.capability ?? true;
        // The canonical registry and CLI keep their own operation schemas. Only
        // the actually published MCP surface advertises the presentation option.
        // Omission remains compatible with old connector catalogs.
        const mcpConfig = {
            ...registeredConfig,
            inputSchema: { ...registeredConfig.inputSchema, presentation: schemaZ.enum(["agent", "full"]).optional()
                    .describe("Agent text or full chosen receipt; data view is separate."),
                invocation_key: schemaZ.string().trim().min(1).max(80).refine(value => invocationKeyPattern.test(value)).optional()
                    .describe("Intentional repeat: new label; retry: same tool/workflow key (bounded 10 min).") },
        };
        const registration = exposeToMcp
            ? server.registerTool(name, mcpConfig, wrappedHandler)
            : null;
        if (exposeToMcp) {
            registeredToolCount += 1;
            try {
                const { inputSchema, outputSchema, title, description, annotations, execution, _meta } = mcpConfig;
                const schema = (shape, io) => schemaZ.toJSONSchema(schemaZ.object((shape ?? {})), { io });
                publishedTools.set(name, { name, title, description, annotations, execution, _meta, inputSchema: schema(inputSchema, "input"), ...(outputSchema ? { outputSchema: schema(outputSchema, "output") } : {}) });
            }
            catch {
                publicationUnsupported = true;
            }
        }
        if (registerCapability) {
            capabilityRegistry.register({
                name,
                config: registeredConfig,
                inputSchema,
                domain: options.capabilityDomain,
                invoke: (input) => wrappedHandler(input),
            });
        }
        return registration;
    };
    // Both registration forms enter the same authorization/replay/receipt
    // boundary. Only their local dispatch adapters differ (text/project locking
    // versus raw multimodal/domain-owned admission).
    function wrapRegisteredInvocation(name, config, handler, options, beforeHandler) {
        const exposeToMcp = options.mcpExposed ?? false;
        const guardedHandler = createGuardedInvocation({
            name, config, handler, options, exposeToMcp, beforeHandler,
            errorResult, runtimeRestartGuardError, agentControl, noteManagedAgentCommand,
        });
        return wrapAtMcpBoundary({
            name,
            readOnly: config.annotations?.readOnlyHint === true,
            exposeToMcp,
            handler: guardedHandler,
            mcpToolReplayGuard,
            authorizeMcpInvocation,
            errorResult,
            onInvocation,
            onInvocationTiming,
            onInvocationStart,
            resolveMetricOperation,
            resolveReplayReadOnly,
            hasOutputSchema: Boolean(config.outputSchema),
        });
    }
    function registerTextTool(name, config, handler, options = {}) {
        const projectAware = options.projectAware ?? true;
        const projectSchema = options.projectSchema ?? projectIdSchema;
        const resolveContext = options.resolveContext ?? resolveProjectContext;
        const inputSchema = projectAware
            ? {
                project: projectSchema,
                ...(config.inputSchema ?? {}),
            }
            : (config.inputSchema ?? {});
        const mutationScopes = getToolMutationScopes(config, options, projectAware);
        const registeredConfig = { ...config, inputSchema };
        const wrappedHandler = wrapRegisteredInvocation(name, registeredConfig, handler, options, async (args, targetHandler) => {
            const executeHandler = async (forwardedArgs) => {
                // A queued action may have been admitted before the user pressed
                // Emergency Stop. Recheck the actual user state at dispatch.
                if (options.pauseGuard !== false && config.annotations?.readOnlyHint !== true)
                    agentControl.assertMutationAllowed(name);
                const result = await targetHandler(...forwardedArgs);
                if (!registeredConfig.outputSchema || !result || result.isError || result.structuredContent) {
                    return result;
                }
                return {
                    ...result,
                    structuredContent: {
                        text: extractTextContent(result),
                    },
                };
            };
            if (!projectAware) {
                try {
                    const lockPlan = getMutationLockPlan(mutationScopes, undefined, args[0]);
                    return await withMutationLockPlan(lockPlan, () => executeHandler(args));
                }
                catch (error) {
                    return errorResult(error);
                }
            }
            const [rawInput = {}, ...rest] = args;
            const input = rawInput && typeof rawInput === "object"
                ? rawInput
                : {};
            const { project = defaultProject, ...handlerInput } = input;
            try {
                const context = await resolveContext(project);
                const lockPlan = getMutationLockPlan(mutationScopes, context, handlerInput);
                return await projectContextStorage.run(context, () => withMutationLockPlan(lockPlan, () => executeHandler([handlerInput, ...rest])));
            }
            catch (error) {
                return errorResult(error);
            }
        });
        return registerBoundary({
            name,
            inputSchema,
            registeredConfig,
            options,
            wrappedHandler,
        });
    }
    function registerRawTool(name, config, handler, options = {}) {
        const inputSchema = config.inputSchema ?? {};
        const wrappedHandler = wrapRegisteredInvocation(name, config, handler, options, async (args, targetHandler) => {
            try {
                return await targetHandler(...args);
            }
            catch (error) {
                return errorResult(error);
            }
        });
        return registerBoundary({
            name,
            inputSchema,
            registeredConfig: config,
            options,
            wrappedHandler,
        });
    }
    return Object.freeze({
        registerTextTool,
        registerRawTool,
        publicationHash,
        publicationCatalog: () => publicationUnsupported ? null : [...publishedTools.values()],
        get registeredToolCount() {
            return registeredToolCount;
        },
    });
}
