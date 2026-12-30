// Browser's agent-facing presentation is not the native protocol or a new
// source of authority. Only the final, validated Local receipt is rendered.
// Full machine JSON remains unchanged for explicit full presentation and
// internal callers. Unknown or malformed receipt shapes pass through intact.
import { registerAgentProjector } from "./agent-presentation.js";
const row = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
const id = (value) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const str = (value) => typeof value === "string" && value.length > 0;
const quote = (value) => JSON.stringify(value);
const field = (name, value) => name + "=" + quote(value);
const contextFor = (args) => args.target === "user" ? "user" : "agent";
const isSnapshotId = (value, tabId, generation) => str(value) && value.length <= 240 && value.startsWith(tabId + ":" + generation + ":");
const ref = (value) => typeof value === "string" && /^@[ec]\d+$/u.test(value);
const omittedDefaults = { mode: "balanced", scope: "document", maxNodes: 250, rootRef: null, roles: null, query: null,
    mainFrameOnly: false, excludeAuxiliaryFrames: false, activeLayerOnly: false, frameId: null, pruneUnnamedRefs: false, sensitiveText: "allow" };
const snapshotFields = new Set([
    "tab", "snapshotVersion", "deltaVersion", "restricted", "pageKind", "debuggerSupported", "reason", "snapshot",
    "refCount", "containerRefCount", "privacy", "elementCount", "returnedElementCount", "truncated", "unavailableFrames",
    "deltaOnly", "refLifecycleVersion", "sourceSnapshotId", "sourceDocumentGeneration", "currentSnapshotId",
    "refContextValid", "freshSnapshotRequired", "refContextReason", "currentDocumentGeneration",
    "outputMode", "outputProjectedLocally", "mainFrameImplicit", "text", "delta",
]);
const snapshotMetadataFields = new Set(["id", "documentGeneration", "mainFrameId", "createdAt", "mutationCounter", "filters"]);
const tabFields = new Set(["id", "windowId", "title", "url", "active"]);
const privacyFields = new Set(["sensitiveTextMode", "sensitiveTextRedaction", "sensitiveRedactionCount", "broadMailSummary"]);
function hasOnly(value, keys) { return Object.keys(value).every(k => keys.has(k)); }
// Attribute values and all untrusted page labels stay JSON-quoted in compact
// row metadata; false states are not dropped. A removed row is an observation,
// not an actionable ref. Omit only null attributes and duplicate main frame.
function deltaRow(value, mainFrame) {
    const element = row(value);
    if (!element || !str(element.role))
        return null;
    const fields = Object.fromEntries(Object.entries(element).filter(([key, value]) => value !== null && value !== undefined &&
        !(key === "frameId" && value === mainFrame) && !(key === "frameProcess" && element.frameId === mainFrame && value === "same-process")));
    return quote(fields);
}
function describeDelta(delta, snapshotId, mainFrame) {
    if (delta.snapshotId !== snapshotId || !(delta.baseSnapshotId === null || str(delta.baseSnapshotId)) ||
        !Array.isArray(delta.added) || !Array.isArray(delta.removed) || !Array.isArray(delta.changed) ||
        !Array.isArray(delta.retainedRefs) || !delta.retainedRefs.every(ref) ||
        delta.retainedCount !== delta.retainedRefs.length)
        return null;
    const common = ["version", "baseSnapshotId", "snapshotId", "deltaMode", "reset", "fullReplacement",
        "added", "removed", "changed", "retainedRefs", "retainedCount", "retentionRatio"];
    if (delta.reset === true && delta.deltaMode === "reset" && delta.fullReplacement === true && str(delta.reason)) {
        if (delta.added.length || delta.removed.length || delta.changed.length || delta.retainedRefs.length)
            return null;
        const diagnostics = Object.fromEntries(Object.entries(delta).filter(([key]) => !common.includes(key) && key !== "reason"));
        return ["DELTA RESET " + field("base_snapshot_id", delta.baseSnapshotId) + " " + field("reason", delta.reason),
            "No usable delta refs; take a fresh full snapshot." + (Object.keys(diagnostics).length ? " " + quote(diagnostics) : "")];
    }
    if (delta.reset !== false || delta.fullReplacement !== false || delta.deltaMode !== "incremental" ||
        !hasOnly(delta, new Set(common)))
        return null;
    const lines = ["Delta " + field("base_snapshot_id", delta.baseSnapshotId) +
            (delta.added.length || delta.removed.length || delta.changed.length ? "" : " (no changes)"),
        "retained_refs: " + (delta.retainedRefs.join(", ") || "(none)")];
    for (const [prefix, values] of [["+", delta.added], ["-", delta.removed]]) {
        for (const value of values) {
            const rendered = deltaRow(value, mainFrame);
            if (!rendered)
                return null;
            lines.push(prefix + " " + rendered);
        }
    }
    for (const value of delta.changed) {
        const change = row(value);
        const before = deltaRow(change?.before, mainFrame), after = deltaRow(change?.after, mainFrame);
        if (!change || !before || !after || !hasOnly(change, new Set(["ref", "before", "after"])))
            return null;
        lines.push("~ " + before + " -> " + after);
    }
    return lines;
}
function renderSnapshot(snapshot, context, expectedTab, nested = false) {
    // A restricted/PDF/structured observation has special semantics. Keep its
    // canonical metadata rather than pretending it is an ordinary AX tree.
    if (snapshot.outputMode !== "compact" || snapshot.restricted !== false || snapshot.pageKind !== "web" ||
        snapshot.debuggerSupported !== true || !hasOnly(snapshot, snapshotFields) ||
        !id(snapshot.snapshotVersion) || snapshot.snapshotVersion < 9)
        return null;
    const tab = row(snapshot.tab), meta = row(snapshot.snapshot), privacy = row(snapshot.privacy);
    if (!tab || !meta || !hasOnly(tab, tabFields) || !hasOnly(meta, snapshotMetadataFields) ||
        (privacy && !hasOnly(privacy, privacyFields)) ||
        !id(tab.id) || (expectedTab != null && tab.id !== expectedTab) || !id(meta.documentGeneration) ||
        !isSnapshotId(meta.id, tab.id, meta.documentGeneration) ||
        !str(meta.mainFrameId) || typeof tab.url !== "string" || typeof tab.title !== "string" ||
        typeof snapshot.refContextValid !== "boolean" || typeof snapshot.freshSnapshotRequired !== "boolean" ||
        snapshot.currentDocumentGeneration !== meta.documentGeneration ||
        (snapshot.refContextValid && (snapshot.currentSnapshotId !== meta.id || snapshot.freshSnapshotRequired)) ||
        (!snapshot.refContextValid && !snapshot.freshSnapshotRequired) ||
        typeof snapshot.truncated !== "boolean")
        return null;
    // A nested snapshot is already bound to the exact enclosing action tab.
    const header = (nested ? "After snapshot" : "Browser " + context + " snapshot " + field("tab_id", tab.id)) +
        " " + field("document_generation", meta.documentGeneration) +
        " " + field("snapshot_id", meta.id) + " refs=" + (snapshot.refContextValid ? "current" : "STALE");
    const lines = [header, "URL " + quote(tab.url) + " · " + quote(tab.title),
        "main_frame_id=" + quote(meta.mainFrameId)];
    if (snapshot.sourceSnapshotId != null && snapshot.sourceSnapshotId !== meta.id)
        lines.push(field("source_snapshot_id", snapshot.sourceSnapshotId) + " " + field("source_document_generation", snapshot.sourceDocumentGeneration));
    if (!snapshot.refContextValid)
        lines.push("Fresh full snapshot required: " + quote(snapshot.refContextReason ?? "no current refs"));
    if (snapshot.reason != null)
        lines.push("Observation note: " + quote(snapshot.reason));
    const filters = row(meta.filters);
    if (filters) {
        const nondefault = Object.fromEntries(Object.entries(filters).filter(([key, value]) => !(key === "sensitiveText" && privacy?.sensitiveTextMode === value) &&
            (!Object.hasOwn(omittedDefaults, key) || JSON.stringify(value) !== JSON.stringify(omittedDefaults[key]))));
        if (Object.keys(nondefault).length)
            lines.push("Projection: " + quote(nondefault));
    }
    if (privacy && (privacy.sensitiveTextRedaction || privacy.sensitiveTextMode !== "allow" || privacy.broadMailSummary || privacy.sensitiveRedactionCount))
        lines.push("Privacy: " + field("sensitive_text", privacy.sensitiveTextMode) +
            " " + field("redactions", privacy.sensitiveRedactionCount) + (privacy.broadMailSummary ? " (mail summary)" : "") +
            (privacy.sensitiveTextRedaction === true ? "" : " " + field("redaction_enabled", privacy.sensitiveTextRedaction)));
    if (snapshot.truncated || snapshot.unavailableFrames) {
        lines.push("INCOMPLETE observation: " + quote({ truncated: snapshot.truncated, returnedElementCount: snapshot.returnedElementCount,
            elementCount: snapshot.elementCount, ...(snapshot.unavailableFrames ? { unavailableFrames: snapshot.unavailableFrames } : {}) }));
    }
    if (snapshot.deltaOnly === true) {
        const delta = row(snapshot.delta);
        const rendered = delta && describeDelta(delta, meta.id, meta.mainFrameId);
        if (!rendered)
            return null;
        lines.push(...rendered);
    }
    else {
        if (snapshot.deltaOnly !== false || typeof snapshot.text !== "string" || snapshot.delta != null)
            return null;
        lines.push("Observed page:", snapshot.text || "(no matching elements)");
    }
    return lines;
}
const findFields = new Set(["tab", "query", "role", "exact", "count", "snapshotId", "documentGeneration",
    "refContextValid", "freshSnapshotRequired", "truncated", "unavailableFrames", "matches"]);
function renderFind(payload, context, expectedTab) {
    const tab = row(payload.tab);
    if (!hasOnly(payload, findFields) || !tab || !hasOnly(tab, tabFields) || !id(tab.id) ||
        (expectedTab != null && tab.id !== expectedTab) || typeof tab.url !== "string" || typeof tab.title !== "string" || !id(payload.documentGeneration) ||
        !isSnapshotId(payload.snapshotId, tab.id, payload.documentGeneration) ||
        !Array.isArray(payload.matches) || payload.count !== payload.matches.length ||
        typeof payload.query !== "string" || typeof payload.exact !== "boolean" ||
        typeof payload.refContextValid !== "boolean" || typeof payload.freshSnapshotRequired !== "boolean" ||
        typeof payload.truncated !== "boolean")
        return null;
    const lines = ["Browser " + context + " find " + field("tab_id", tab.id) +
            " " + field("document_generation", payload.documentGeneration) + " " + field("snapshot_id", payload.snapshotId) +
            " refs=" + (payload.refContextValid && !payload.freshSnapshotRequired ? "current" : "STALE"),
        "URL " + quote(tab.url) + " · " + quote(tab.title),
        field("query", payload.query) + " " + field("role", payload.role) + " " + field("exact", payload.exact) + " " + field("matches", payload.count)];
    if (payload.truncated || payload.unavailableFrames)
        lines.push("INCOMPLETE match search: " + quote({ truncated: payload.truncated, unavailableFrames: payload.unavailableFrames }));
    if (!payload.refContextValid || payload.freshSnapshotRequired)
        lines.push("Fresh observation required before using refs.");
    for (const element of payload.matches) {
        const evidence = deltaRow(element, undefined);
        if (!evidence)
            return null;
        lines.push(evidence);
    }
    return lines.join("\n");
}
// These are diagnostic implementation/version fields, not operation claims.
// All other fields are either rendered with domain semantics or retained as
// explicit additional evidence. Nothing from an unknown result is guessed.
const diagnosticFields = new Set(["clickVersion", "actionabilityVersion", "compoundActionVersion", "refLifecycleVersion",
    "viewAfterVersion", "formFillVersion", "inputVersion", "navigationVersion", "waitVersion", "touchGestureVersion",
    "pointerDragVersion", "doubleClickVersion", "rangeSetVersion", "knownClickVersion"]);
const renderedActionFields = new Set(["tabId", "ref", "actionDispatched", "primaryActionSucceeded", "outcomeUncertain",
    "after", "harnessOutcome", "sourceSnapshotId", "sourceDocumentGeneration", "currentSnapshotId", "currentDocumentGeneration",
    "refContextValid", "freshSnapshotRequired", "refContextReason", "actionabilityRecovered", "actionabilityReason",
    "revalidationAttempted", "revalidatedSnapshotId", "revalidatedRef", "revalidationStatus", "retryableStale",
    "tabCreationSequenceBefore", "tabCreationSequenceAfter", "openedTabs", "downloadCreationSequenceBefore", "downloadCreationSequenceAfter",
    "downloadCreationsObserved", "downloadsStartedTruncated", "downloadsStarted", "dialogOpened", "blockedByDialog",
    "preparationDispatched", "preparationOutcome", "next", "reason", "point", "frameId", "sessionScope"]);
const navActions = new Set(["new_tab", "open", "navigate", "reload", "back", "forward"]);
const inputActions = new Set(["fill", "type_text", "press"]);
const actionOps = ["click", "click_known", ...navActions, "hover", "scroll", "scroll_into_view", "wait",
    "form_fill", ...inputActions, "select", "check", "tap", "double_click", "range_set"];
const meaningful = (value) => value !== null && value !== undefined && (!Array.isArray(value) || value.length > 0);
function renderAction(input, payload, context, expectedTab) {
    if (!id(payload.tabId) || (expectedTab != null && payload.tabId !== expectedTab))
        return null;
    if (payload.ref != null && !ref(payload.ref))
        return null;
    const explicit = typeof payload.actionDispatched === "boolean" && typeof payload.primaryActionSucceeded === "boolean" && typeof payload.outcomeUncertain === "boolean";
    // Legacy editable-input and literal wait receipts have no explicit primary
    // completion booleans. Report only what those receipts establish.
    const editable = inputActions.has(input.operation) && id(payload.inputVersion) && id(payload.compoundActionVersion);
    const wait = input.operation === "wait" && id(payload.waitVersion) && meaningful(payload.matched);
    if (!explicit && !editable && !wait)
        return null;
    if (explicit && payload.primaryActionSucceeded === true && (payload.actionDispatched === false || payload.outcomeUncertain === true))
        return null;
    const observed = row(payload.after);
    if (payload.after != null && !observed)
        return null;
    const fresh = row(observed?.snapshot);
    const snapshotLines = fresh && renderSnapshot(fresh, context, payload.tabId, true);
    // Don't suppress complex/unknown nested snapshots (PDFs, restricted etc.).
    // Falling back to the entire canonical result preserves the action receipt.
    if (observed?.snapshot != null && !snapshotLines)
        return null;
    const head = "Browser " + context + " " + input.operation + " " + field("tab_id", payload.tabId) +
        (payload.ref ? " " + field("ref", payload.ref) : "");
    const lines = [head];
    if (explicit)
        lines.push(field("action_dispatched", payload.actionDispatched) + " " + field("primary_succeeded", payload.primaryActionSucceeded) +
            " " + field("outcome_uncertain", payload.outcomeUncertain));
    else
        lines.push(editable ? "Input receipt returned; not proof of submission or application outcome." : "Wait observation returned.");
    if (typeof payload.sourceSnapshotId === "string")
        lines.push(field("source_snapshot_id", payload.sourceSnapshotId) + (id(payload.sourceDocumentGeneration) ? " " + field("source_document_generation", payload.sourceDocumentGeneration) : ""));
    if (!fresh || payload.currentSnapshotId !== fresh.currentSnapshotId) {
        if (str(payload.currentSnapshotId))
            lines.push(field("current_snapshot_id", payload.currentSnapshotId));
        if (id(payload.currentDocumentGeneration))
            lines.push(field("current_document_generation", payload.currentDocumentGeneration));
        if (typeof payload.refContextValid === "boolean")
            lines.push("refs=" + (payload.refContextValid && !payload.freshSnapshotRequired ? "current" : "STALE") +
                (payload.freshSnapshotRequired ? "; fresh observation required" : ""));
    }
    if (payload.refContextValid === false || payload.freshSnapshotRequired === true)
        lines.push("Fresh observation required: " + quote(payload.refContextReason ?? "refs no longer current"));
    if (payload.preparationDispatched === true && payload.primaryActionSucceeded !== true || meaningful(payload.preparationOutcome))
        lines.push("Preparation: " + quote({ dispatched: payload.preparationDispatched, outcome: payload.preparationOutcome }));
    if (payload.blockedByDialog === true || meaningful(payload.dialogOpened))
        lines.push("Dialog: " + quote({ blocked: payload.blockedByDialog, observed: payload.dialogOpened }));
    if (payload.actionabilityRecovered === true || payload.revalidationAttempted === true || payload.primaryActionSucceeded === false) {
        lines.push("Target status: " + quote({ actionabilityRecovered: payload.actionabilityRecovered,
            reason: payload.actionabilityReason, revalidationAttempted: payload.revalidationAttempted,
            revalidatedSnapshotId: payload.revalidatedSnapshotId, revalidatedRef: payload.revalidatedRef,
            revalidationStatus: payload.revalidationStatus, retryableStale: payload.retryableStale }));
    }
    if (meaningful(payload.point) && input.operation !== "click" && input.operation !== "click_known")
        lines.push("Point: " + quote(payload.point));
    const freshMeta = row(fresh?.snapshot);
    const knownLocator = row(payload.locator);
    const knownMatch = input.operation === "click_known" && payload.matchCount === 1 && knownLocator &&
        str(knownLocator.role) && str(knownLocator.name) && str(payload.matchedFrameId) &&
        hasOnly(knownLocator, new Set(["role", "name", "frameId"]));
    if (knownMatch)
        lines.push("One exact native match: " + quote(knownLocator.role) + " " + quote(knownLocator.name) +
            (knownLocator.frameId != null || payload.matchedFrameId !== freshMeta?.mainFrameId ? " " + field("frame_id", payload.matchedFrameId) : ""));
    if (meaningful(payload.frameId) && (payload.sessionScope === "child" || payload.frameId !== freshMeta?.mainFrameId))
        lines.push("Target frame: " + quote({ frameId: payload.frameId, sessionScope: payload.sessionScope }));
    const tabEvents = payload.tabCreationSequenceBefore !== payload.tabCreationSequenceAfter || meaningful(payload.openedTabs);
    if (tabEvents)
        lines.push("Opened tabs: " + quote({ before: payload.tabCreationSequenceBefore, after: payload.tabCreationSequenceAfter, tabs: payload.openedTabs }));
    const downloadEvents = payload.downloadCreationSequenceBefore !== payload.downloadCreationSequenceAfter ||
        payload.downloadsStartedTruncated === true || meaningful(payload.downloadsStarted) || (typeof payload.downloadCreationsObserved === "number" && payload.downloadCreationsObserved !== 0);
    if (downloadEvents)
        lines.push("Downloads observed: " + quote({ before: payload.downloadCreationSequenceBefore, after: payload.downloadCreationSequenceAfter,
            count: payload.downloadCreationsObserved, truncated: payload.downloadsStartedTruncated, downloads: payload.downloadsStarted }));
    if (observed) {
        // Preserve all unique wait/failure/download evidence, not just a status.
        const rest = Object.fromEntries(Object.entries(observed).filter(([key, value]) => key !== "snapshot" && !(key === "wait" && value === null)));
        if (Object.keys(rest).length > 1 || observed.ok !== true || !snapshotLines)
            lines.push("After: " + quote(rest));
        if (snapshotLines)
            lines.push(...snapshotLines);
    }
    if (meaningful(payload.reason))
        lines.push("Reason: " + quote(payload.reason));
    // Omit only known successful-default click settings and duplicate
    // navigation metadata already represented in the final snapshot.
    const additional = Object.fromEntries(Object.entries(payload).filter(([key, value]) => {
        if (diagnosticFields.has(key) || renderedActionFields.has(key) ||
            (knownMatch && ["locator", "matchCount", "matchedFrameId"].includes(key)))
            return false;
        if (input.operation === "click" || input.operation === "click_known") {
            if (key === "clickCount" && value === 1 || key === "button" && value === "left" ||
                key === "modifiers" && Array.isArray(value) && !value.length || key === "delayMs" && value === 0)
                return false;
        }
        if (navActions.has(input.operation) && fresh && payload.primaryActionSucceeded === true) {
            const tab = row(fresh.tab);
            if (key === "url" && value === tab?.url || key === "title" && value === tab?.title ||
                key === "documentGeneration" && value === freshMeta?.documentGeneration ||
                key === "windowId" && value === tab?.windowId || key === "active" && value === tab?.active ||
                key === "pageKind" && value === fresh.pageKind || key === "debuggerSupported" && value === fresh.debuggerSupported)
                return false;
        }
        return true;
    }));
    if (Object.keys(additional).length)
        lines.push("Details: " + quote(additional));
    const harness = row(payload.harnessOutcome);
    if (harness && harness.state !== "action_completed")
        lines.push("Outcome: " + quote(harness));
    if (str(payload.next) && payload.next !== harness?.next)
        lines.push("Next: " + payload.next);
    return lines.join("\n");
}
export function projectBrowserAgentResult(input) {
    const payload = input.payload;
    if (!payload || input.arguments.value_output === "full")
        return null;
    const context = contextFor(input.arguments);
    const expectedTab = id(input.arguments.tab_id) ? input.arguments.tab_id : undefined;
    if (input.operation === "snapshot")
        return renderSnapshot(payload, context, expectedTab)?.join("\n") ?? null;
    if (input.operation === "find")
        return renderFind(payload, context, expectedTab);
    if (actionOps.includes(input.operation))
        return renderAction(input, payload, context, expectedTab);
    return null;
}
registerAgentProjector("browser", ["snapshot", "find", ...actionOps], projectBrowserAgentResult);
