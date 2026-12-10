import { normalizeProviderRequestId } from "./mcp-http-ingress.js";
const TTL = 2 * 60 * 60_000;
const MAX = 512;
export function providerRequestIdFromExtra(extra) {
    const headers = extra?.requestInfo?.headers;
    // Only the SDK's authenticated HTTP request context supplies this field.
    // A tool argument, JSON-RPC ID or _meta field is not caller evidence.
    return normalizeProviderRequestId(headers?.["x-request-id"]);
}
/** Exact request ownership, retained only in memory. A contradictory
 * observation invalidates the workflow ID instead of selecting a winner. */
export function createNativeRequestCorrelation(now = Date.now) {
    const entries = new Map();
    function prune() {
        const at = now();
        for (const [id, entry] of entries)
            if (entry.expiresAt <= at)
                entries.delete(id);
        while (entries.size > MAX) {
            // Routine Assistant requests must not evict known reviewer evidence.
            const ordinary = [...entries].find(([, entry]) => !entry.restricted);
            entries.delete(ordinary?.[0] ?? entries.keys().next().value);
        }
    }
    function observe(owner, input) {
        if (!Array.isArray(input) || input.length > 64)
            return;
        prune();
        for (const row of input) {
            if (!row || typeof row !== "object" || row.conversationId !== owner.conversationId ||
                typeof row.requestId !== "string" || normalizeProviderRequestId(row.requestId) !== row.requestId ||
                !Number.isSafeInteger(row.observedAt) || row.observedAt > now() || now() - row.observedAt >= TTL)
                continue;
            const hasTurnIdentity = typeof owner.userEpoch === "string" && Boolean(owner.userEpoch)
                && typeof owner.assistantTurnKey === "string" && Boolean(owner.assistantTurnKey)
                && Number.isSafeInteger(owner.generationStartedAtMs) && Number(owner.generationStartedAtMs) > 0;
            if (hasTurnIdentity && row.observedAt < Number(owner.generationStartedAtMs) - 2_000)
                continue;
            const existing = entries.get(row.requestId);
            if (existing) {
                // Ambiguous ownership cannot authorize a privileged action. Preserve
                // previously established reviewer restrictions for this workflow even
                // if a duplicate observation makes its exact owner unavailable.
                existing.restricted ||= owner.worker === true;
                existing.reviewer ||= owner.reviewer === true;
                if (existing.owner) {
                    const prior = existing.owner;
                    const sameView = prior.conversationId === owner.conversationId && prior.instanceId === owner.instanceId
                        && prior.tabId === owner.tabId && prior.canonicalUrl === owner.canonicalUrl
                        && prior.worker === owner.worker && prior.reviewer === owner.reviewer;
                    const priorHasTurn = typeof prior.userEpoch === "string" && Boolean(prior.userEpoch)
                        && typeof prior.assistantTurnKey === "string" && Boolean(prior.assistantTurnKey)
                        && Number.isSafeInteger(prior.generationStartedAtMs) && Number(prior.generationStartedAtMs) > 0;
                    const sameTurn = !priorHasTurn || !hasTurnIdentity || (prior.userEpoch === owner.userEpoch
                        && prior.assistantTurnKey === owner.assistantTurnKey
                        && prior.generationStartedAtMs === owner.generationStartedAtMs);
                    if (!sameView || !sameTurn) {
                        existing.owner = null;
                        existing.expiresAt = Math.max(existing.expiresAt, row.observedAt + TTL);
                    }
                    else if (!priorHasTurn && hasTurnIdentity) {
                        // Upgrade role-only evidence once the exact generation pair appears.
                        existing.owner = { ...owner, observedAt: row.observedAt };
                    }
                }
                continue;
            }
            entries.set(row.requestId, { owner: { ...owner, observedAt: row.observedAt }, expiresAt: row.observedAt + TTL, restricted: owner.worker === true, reviewer: owner.reviewer === true });
        }
        prune();
    }
    function lookup(requestId) {
        if (!requestId)
            return null;
        prune();
        const evidence = entries.get(requestId)?.owner;
        return evidence ? { ...evidence } : null;
    }
    function role(requestId) {
        if (!requestId)
            return null;
        prune();
        const entry = entries.get(requestId);
        return entry ? (entry.reviewer ? "reviewer" : entry.restricted ? "worker" : entry.owner ? "assistant" : "ambiguous") : null;
    }
    return { observe, lookup, role, size: () => { prune(); return entries.size; }, clear: () => entries.clear() };
}
