import { randomUUID } from "node:crypto";
import { createNativeRequestCorrelation } from "./native-request-correlation.js";
const ID = /^native-[a-f0-9-]{36}$/u;
const CONVERSATION = /^[A-Za-z0-9-]{8,160}$/u;
const MAX_AGE = 3_000;
const bounded = (value, length) => typeof value === "string" && value.length > 0 && value.length <= length && !value.includes("\0");
function canonical(value, id) {
    if (!bounded(value, 500) || typeof id !== "string" || !CONVERSATION.test(id))
        return false;
    try {
        const url = new URL(value);
        return url.origin === "https://chatgpt.com" && !url.username && !url.password && !url.search && !url.hash
            && /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/([A-Za-z0-9-]{8,160})\/?$/u.exec(url.pathname)?.[1] === id;
    }
    catch {
        return false;
    }
}
function projectScope(value) {
    const path = new URL(value).pathname;
    if (path.startsWith("/c/"))
        return "root";
    return /^\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/c\//u.exec(path)?.[1] ?? null;
}
function normalizeState(value) {
    if (value === null)
        return null;
    if (!value || !Number.isSafeInteger(value.tabId) || value.tabId < 1 || !canonical(value.canonicalUrl, value.conversationId)
        || !bounded(value.title, 200) || ![value.userEpoch, value.assistantTurnKey].every(key => key === null || bounded(key, 200))
        || ![value.generationActive, value.composerReady, value.composerEmpty].every(flag => typeof flag === "boolean"))
        throw new Error("Invalid native conversation state.");
    return { tabId: value.tabId, conversationId: value.conversationId, canonicalUrl: value.canonicalUrl, title: value.title,
        userEpoch: value.userEpoch, assistantTurnKey: value.assistantTurnKey, generationActive: value.generationActive,
        composerReady: value.composerReady, composerEmpty: value.composerEmpty,
        generationStartedAtMs: Number.isSafeInteger(value.generationStartedAtMs) && value.generationStartedAtMs > 0 && value.generationStartedAtMs <= Date.now() ? value.generationStartedAtMs : null };
}
/** Current-user authenticated shell exchange; not an MCP capability or renderer API.
 * A reserved mutation is claimed once, never replayed after a lost acknowledgement. */
export function createNativeChatChannel({ assertMutationAllowed = () => { } } = {}) {
    let closed = false;
    const observed = new Map();
    let primaryId = null;
    const pendingByView = new Map();
    const requestCorrelation = createNativeRequestCorrelation();
    const workerPending = new Map();
    let workerController = null;
    // Fixed local preflight messages are safe to show in the Control Center.
    const workerError = (message, code) => Object.assign(new Error(message), { code, statusCode: 409 });
    function finishWorker(entry, error, value) {
        clearTimeout(entry.timer);
        workerPending.delete(entry.command.id);
        if (error)
            entry.reject(error);
        else
            entry.resolve(value);
    }
    function workerExchange(input) {
        if (closed || !input || typeof input.controllerId !== "string" || !ID.test(input.controllerId) ||
            Object.keys(input).some(key => !["controllerId", "reply", "ownedTasks"].includes(key)))
            throw new Error("Invalid worker controller exchange.");
        if (workerController && workerController.id !== input.controllerId) {
            if (Date.now() - workerController.at <= MAX_AGE)
                throw new Error("A native worker controller is already connected.");
            for (const entry of workerPending.values())
                if (entry.claimedBy)
                    finishWorker(entry, new Error("Native worker controller changed after dispatch."));
        }
        if (input.ownedTasks !== undefined && (!Array.isArray(input.ownedTasks) || input.ownedTasks.length > 24 ||
            input.ownedTasks.some((id) => typeof id !== "string" || !/^task-[a-z0-9-]{6,80}$/u.test(id))))
            throw new Error("Invalid owned worker list.");
        workerController = { id: input.controllerId, at: Date.now() };
        if (input.reply !== undefined) {
            const reply = input.reply;
            if (!reply || typeof reply.id !== "string" || !["confirmed", "not_started", "ambiguous"].includes(reply.outcome))
                throw new Error("Invalid worker receipt.");
            const entry = workerPending.get(reply.id);
            if (entry && entry.claimedBy === input.controllerId) {
                const command = entry.command;
                const reason = typeof reply.reason === "string" && (["view_unavailable", "view_load_timeout", "model_not_confirmed", "composer_not_empty", "composer_unavailable", "draft_insert_uncertain", "send_not_ready", "send_uncertain", "receipt_missing", "binding_unavailable"].includes(reply.reason) || /^model_not_confirmed:(before-send|context|route|deadline|composer-not-ready|composer-not-empty|evaluation-failed|evaluation-timeout|picker(?:-trigger(?:-absent|-layout|-excluded|-ambiguous|-unproven|-changed)?|-context|-unmounted|-closed)?|catalog|choice|selection|effort|close)$/u.test(reply.reason)) ? " (" + reply.reason + ")" : "";
                if (reply.outcome === "not_started")
                    finishWorker(entry, workerError("Native worker preflight refused; no message was sent." + reason, command.method === "start" ? "CHAT_BRIDGE_CREATE_NOT_STARTED" : "CHAT_BRIDGE_NOT_READY"));
                else if (reply.outcome !== "confirmed")
                    finishWorker(entry, new Error("Native worker delivery was not confirmed." + reason));
                else if (command.method === "sleep")
                    finishWorker(entry, null, { confirmed: true });
                else {
                    const binding = reply.binding;
                    const view = binding && current(binding.browserInstanceId);
                    const valid = binding?.browserContext === "native" && view && observed.get(view.instanceId)?.worker && observed.get(view.instanceId)?.reviewer === (command.reviewer === true) &&
                        view.state.tabId === binding.tabId && view.state.conversationId === binding.conversationId && view.state.canonicalUrl === binding.canonicalUrl &&
                        (command.method === "start" || Boolean(command.binding && binding.browserContext === command.binding.browserContext &&
                            binding.browserInstanceId === command.binding.browserInstanceId && binding.tabId === command.binding.tabId &&
                            binding.conversationId === command.binding.conversationId && binding.canonicalUrl === command.binding.canonicalUrl));
                    if (!valid)
                        finishWorker(entry, new Error("Native worker receipt does not match an observed conversation."));
                    else if (command.method === "read") {
                        const result = reply.result;
                        if (result?.status === "waiting")
                            finishWorker(entry, null, { status: "waiting" });
                        else if (result?.status === "ready" && !view.state.generationActive &&
                            typeof result.text === "string" && result.text.length > 0 && result.text.length <= 12000 &&
                            result.userEpoch === view.state.userEpoch && result.assistantTurnKey === view.state.assistantTurnKey &&
                            result.userEpoch && result.assistantTurnKey)
                            finishWorker(entry, null, { status: "ready", text: result.text, truncated: result.truncated === true, userEpoch: result.userEpoch, assistantTurnKey: result.assistantTurnKey });
                        else
                            finishWorker(entry, new Error("Native worker result did not match the latest turn."));
                    }
                    else
                        finishWorker(entry, null, { confirmed: true, binding, tabId: binding.tabId });
                }
            }
        }
        for (const entry of workerPending.values()) {
            if (entry.claimedBy)
                continue;
            try {
                if (entry.command.method !== "read")
                    assertMutationAllowed();
            }
            catch {
                finishWorker(entry, workerError("Native worker stopped before dispatch.", entry.command.method === "start" ? "CHAT_BRIDGE_CREATE_NOT_STARTED" : "CHAT_BRIDGE_NOT_READY"));
                continue;
            }
            entry.claimedBy = input.controllerId;
            return { request: entry.command };
        }
        return { request: null };
    }
    function workerCall(input) {
        const refusal = input.method === "start" ? "CHAT_BRIDGE_CREATE_NOT_STARTED" : "CHAT_BRIDGE_NOT_READY";
        if (input.method !== "read")
            assertMutationAllowed();
        if (!workerController || Date.now() - workerController.at > MAX_AGE)
            throw workerError("Native worker controller is not connected.", refusal);
        if (workerPending.size >= 16 || [...workerPending.values()].some(x => x.command.taskId === input.taskId))
            throw workerError("Native worker is busy.", refusal);
        const command = { ...input, id: randomUUID(), expiresAt: Date.now() + 60_000 };
        return new Promise((resolve, reject) => {
            const entry = { command, claimedBy: null, resolve, reject, timer: setTimeout(() => {
                    finishWorker(entry, entry.claimedBy ? new Error("Native worker receipt timed out; do not retry.") : workerError("Native worker was not dispatched.", refusal));
                }, 60_000) };
            entry.timer.unref?.();
            workerPending.set(command.id, entry);
        });
    }
    const currentView = (instanceId = primaryId) => {
        const view = instanceId ? observed.get(instanceId) : null;
        return view && Date.now() - view.at <= MAX_AGE ? view : null;
    };
    const current = (instanceId) => {
        const view = currentView(instanceId);
        return view?.state ? { instanceId: view.instanceId, state: view.state, viewVisible: view.viewVisible } : null;
    };
    const views = () => [...observed.keys()].flatMap(id => {
        const view = current(id);
        return view ? [view] : [];
    });
    function prune() {
        for (const [id, view] of observed)
            if (Date.now() - view.at > MAX_AGE)
                observed.delete(id);
    }
    function finish(instanceId, error, result) {
        const entry = pendingByView.get(instanceId);
        if (!entry)
            return;
        pendingByView.delete(instanceId);
        clearTimeout(entry.timer);
        if (error)
            entry.reject(error);
        else
            entry.resolve(result);
    }
    function normalizeQuota(value) {
        const now = Date.now();
        if (!value || !Number.isSafeInteger(value.observedAt) || value.observedAt > now || now - value.observedAt >= 15 * 60_000 || !Array.isArray(value.rows) || value.rows.length > 80 || !value.rows.length)
            return null;
        const rows = [];
        for (const row of value.rows) {
            if (!row || typeof row.label !== "string" || !/^[a-zA-Z0-9_. /-]{1,100}$/u.test(row.label) || !["model", "feature"].includes(row.scope) ||
                !(row.remaining === null || typeof row.remaining === "number" && Number.isFinite(row.remaining) && row.remaining >= 0) ||
                !(row.resetAt === null || Number.isSafeInteger(row.resetAt) && row.resetAt > 0 && row.resetAt <= 8640000000000000) || row.remaining === null && row.resetAt === null)
                return null;
            rows.push({ label: row.label, scope: row.scope, remaining: row.remaining, resetAt: row.resetAt });
        }
        return { observedAt: value.observedAt, rows };
    }
    // Retain only live native Assistant observations; never persist account data.
    function providerQuota() {
        prune();
        const values = [...observed.values()].filter(v => !v.worker).map(v => normalizeQuota(v.quota)).filter((q) => q !== null);
        return values.sort((a, b) => b.observedAt - a.observedAt)[0] ?? null;
    }
    function exchange(input) {
        if (closed)
            throw new Error("Native Chat channel is closed.");
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !["instanceId", "viewVisible", "state", "reply", "requestEvidence", "worker", "reviewer", "quota"].includes(key))
            || typeof input.instanceId !== "string" || !ID.test(input.instanceId) || typeof input.viewVisible !== "boolean")
            throw new Error("Invalid native exchange envelope.");
        const state = normalizeState(input.state);
        if (input.worker !== undefined && typeof input.worker !== "boolean")
            throw new Error("Invalid native view role.");
        const worker = input.worker === true, reviewer = input.reviewer === true;
        if (input.reviewer !== undefined && (typeof input.reviewer !== "boolean" || reviewer && !worker))
            throw new Error("Invalid reviewer role.");
        prune();
        if (observed.has(input.instanceId) && (observed.get(input.instanceId)?.worker !== worker || observed.get(input.instanceId)?.reviewer !== reviewer))
            throw new Error("Native view role cannot change.");
        // Keep every live tab independently addressable. Background polls
        // cannot replace the foreground conversation or erase its ownership.
        if (input.viewVisible || !primaryId && !worker)
            primaryId = input.instanceId;
        if (observed.size >= 64 && !observed.has(input.instanceId))
            throw new Error("Native view capacity reached.");
        observed.set(input.instanceId, { instanceId: input.instanceId, viewVisible: input.viewVisible, state, at: Date.now(), worker, reviewer, quota: worker ? null : normalizeQuota(input.quota) });
        if (state)
            requestCorrelation.observe({ instanceId: input.instanceId, tabId: state.tabId,
                conversationId: state.conversationId, canonicalUrl: state.canonicalUrl, worker, reviewer }, input.requestEvidence);
        const pending = pendingByView.get(input.instanceId);
        if (input.reply !== undefined && input.reply !== null) {
            const reply = input.reply;
            if (!reply || typeof reply !== "object" || typeof reply.id !== "string" || typeof reply.confirmed !== "boolean")
                throw new Error("Invalid native delivery receipt.");
            if (pending?.claimed && pending.request.id === reply.id && pending.request.instanceId === input.instanceId) {
                const request = pending.request;
                if (request.method === "resume.create" && reply.confirmed) {
                    if (!Number.isSafeInteger(reply.destinationTabId) || !canonical(reply.destinationCanonicalUrl, reply.destinationConversationId)
                        || !state || state.tabId !== reply.destinationTabId || state.conversationId !== reply.destinationConversationId
                        || state.canonicalUrl !== reply.destinationCanonicalUrl || state.conversationId === request.args.conversationId
                        || !projectScope(String(request.args.canonicalUrl)) || projectScope(state.canonicalUrl) !== projectScope(String(request.args.canonicalUrl)))
                        finish(input.instanceId, new Error("Native fresh destination was not observed."));
                    else
                        finish(input.instanceId, null, { confirmed: true, destinationTabId: state.tabId, destinationConversationId: state.conversationId, destinationCanonicalUrl: state.canonicalUrl });
                }
                else if (reply.confirmed && (!state || state.tabId !== request.args.tabId || state.conversationId !== request.args.conversationId
                    || state.canonicalUrl !== request.args.canonicalUrl || !state.userEpoch || state.userEpoch === request.args.userEpoch))
                    finish(input.instanceId, new Error("Native continuation destination was not observed."));
                else
                    finish(input.instanceId, null, { confirmed: reply.confirmed });
            }
        }
        if (!pending || pending.claimed || pending.request.instanceId !== input.instanceId)
            return { request: null };
        if (!state || Date.now() >= pending.request.expiresAt) {
            finish(input.instanceId, new Error("Native view is unavailable before delivery."));
            return { request: null };
        }
        try {
            assertMutationAllowed();
        }
        catch {
            finish(input.instanceId, new Error("Native Chat delivery was stopped by the mutation guard."));
            return { request: null };
        }
        pending.claimed = true;
        return { request: pending.request };
    }
    async function call(method, args, timeoutMs) {
        const requestedInstance = typeof args?.browserInstanceId === "string" ? args.browserInstanceId : null;
        const requestedTab = args?.tabId ?? args?.sourceTabId;
        const matches = Number.isSafeInteger(requestedTab) ? views().filter(view => view.state.tabId === requestedTab) : [];
        const target = requestedInstance ? current(requestedInstance) : Number.isSafeInteger(requestedTab) ? matches.length === 1 ? matches[0] : null : current();
        if (method === "continuation.target.resolve") {
            const state = target?.state;
            return { mode: "task-tab", status: state?.generationActive && state.userEpoch && state.assistantTurnKey ? "ready" : "idle",
                target: state ? { ...state, autoContinueVersion: 1 } : null };
        }
        if (!target)
            throw new Error("Native Chat is not open on an exact conversation.");
        const state = target.state;
        if (method === "tabs.list")
            return views().map(view => ({ id: view.state.tabId, url: view.state.canonicalUrl }));
        if (method === "continuation.inspect") {
            if (args?.tabId !== state.tabId)
                throw new Error("Native Chat view changed.");
            return { ...state, autoContinueVersion: 1 };
        }
        if (method !== "continuation.deliver" && method !== "resume.create")
            throw new Error("Unsupported native Chat operation.");
        assertMutationAllowed();
        if (pendingByView.has(target.instanceId))
            throw new Error("Native Chat already has a delivery in progress.");
        const fresh = method === "resume.create";
        if (args?.browserInstanceId !== target.instanceId || (fresh ? args?.sourceTabId : args?.tabId) !== state.tabId
            || (fresh ? args?.sourceConversationId : args?.conversationId) !== state.conversationId
            || args.userEpoch !== state.userEpoch || args.assistantTurnKey !== state.assistantTurnKey
            || !state.userEpoch || !state.assistantTurnKey || state.generationActive || !state.composerReady || !state.composerEmpty
            || !bounded(args.prompt, 2000) || !/^Continue task task-[a-z0-9-]{6,80} from checkpoint [1-9][0-9]*(?: in this fresh chat)?\./u.test(args.prompt)
            || !bounded(fresh ? args.resumeId : args.continuationId, 100)
            || !new RegExp(fresh ? "^resume-[a-z0-9-]{6,80}$" : "^cont-[a-z0-9-]{6,80}$", "u").test(fresh ? args.resumeId : args.continuationId))
            throw new Error("Native Chat delivery identity or draft changed.");
        const request = { id: randomUUID(), instanceId: target.instanceId, method, args: {
                tabId: state.tabId, conversationId: state.conversationId, canonicalUrl: state.canonicalUrl,
                userEpoch: state.userEpoch, assistantTurnKey: state.assistantTurnKey, prompt: args.prompt,
            }, expiresAt: Date.now() + Math.min(40_000, Math.max(1_000, timeoutMs)) };
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => finish(target.instanceId, new Error("Native delivery was not confirmed; do not retry.")), request.expiresAt - Date.now());
            timer.unref?.();
            pendingByView.set(target.instanceId, { request, claimed: false, resolve, reject, timer });
        });
    }
    // Only continuity controllers use this adapter. The Chrome/Telegram bridge
    // and public Browser capabilities never receive a synthetic Chrome context.
    function adapt(browser, callerRequestId = () => null) {
        return {
            snapshot: target => {
                const snapshot = browser.snapshot();
                const owner = requestOwner(callerRequestId());
                const native = target?.browserContext === "native" && target.browserInstanceId
                    ? currentView(target.browserInstanceId) : owner ? currentView(owner.instanceId) : currentView();
                return { ...snapshot, contexts: { ...snapshot?.contexts, ...(native ? { native: {
                                ready: Boolean(native.state), nativeViewVisible: native.viewVisible, nativeViewAvailable: Boolean(native.state),
                                extension: { instanceId: native.instanceId, capabilityVersions: { autoContinue: 1, freshChatResume: 1 } },
                            } } : {}) } };
            },
            call: (method, args, options) => {
                if (options.context !== "native")
                    return browser.call(method, args, options);
                const owner = method === "continuation.target.resolve" ? requestOwner(callerRequestId()) : null;
                if (method === "continuation.target.resolve" && !owner && views().filter(view => view.state.generationActive).length > 1)
                    return Promise.resolve({ mode: "task-tab", status: "idle", target: null });
                return call(method, owner ? { ...args, browserInstanceId: owner.instanceId } : args, options.timeoutMs);
            },
        };
    }
    const hasFreshObservation = () => Boolean(currentView());
    const status = () => {
        const state = current()?.state;
        // Diagnostics do not expose conversation identifiers, titles, prompts or drafts.
        return { connected: hasFreshObservation(), viewVisible: currentView()?.viewVisible ?? false, conversationReady: Boolean(state),
            turnIdentityReady: Boolean(state?.userEpoch && state.assistantTurnKey),
            generationActive: state?.generationActive === true, composerReady: state?.composerReady === true,
            composerEmpty: state?.composerEmpty === true, deliveryPending: pendingByView.size > 0 };
    };
    const requestOwner = (requestId) => {
        const owner = requestCorrelation.lookup(requestId), view = owner ? current(owner.instanceId) : null;
        return owner && view && view.instanceId === owner.instanceId && view.state.tabId === owner.tabId &&
            view.state.conversationId === owner.conversationId && view.state.canonicalUrl === owner.canonicalUrl ? owner : null;
    };
    const requestRole = requestCorrelation.role;
    const hasLiveWorker = () => [...observed.values()].some(view => view.worker && view.state?.generationActive && Date.now() - view.at <= MAX_AGE) ||
        [...workerPending.values()].some(entry => entry.command.method === "start" || entry.command.method === "send");
    return { exchange, workerExchange, workerCall, current, views, hasFreshObservation, status, adapt, requestOwner, requestRole, hasLiveWorker, providerQuota,
        close: () => { closed = true; observed.clear(); primaryId = null; requestCorrelation.clear(); for (const entry of workerPending.values())
            finishWorker(entry, new Error("Native channel closed.")); for (const id of pendingByView.keys())
            finish(id, new Error("Native channel closed.")); } };
}
