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
        while (entries.size > MAX)
            entries.delete(entries.keys().next().value);
    }
    function observe(owner, input) {
        if (!Array.isArray(input) || input.length > 64)
            return;
        prune();
        for (const row of input) {
            if (!row || typeof row !== "object" || row.conversationId !== owner.conversationId ||
                typeof row.requestId !== "string" || normalizeProviderRequestId(row.requestId) !== row.requestId ||
                !Number.isSafeInteger(row.observedAt) || row.observedAt > now() || now() - row.observedAt >= TTL ||
                typeof owner.userEpoch !== "string" || !owner.userEpoch || typeof owner.assistantTurnKey !== "string" || !owner.assistantTurnKey ||
                !Number.isSafeInteger(owner.generationStartedAtMs) || owner.generationStartedAtMs <= 0 ||
                row.observedAt < owner.generationStartedAtMs - 2_000)
                continue;
            const existing = entries.get(row.requestId);
            if (existing) {
                // Ambiguous ownership cannot authorize a privileged action. Preserve
                // previously established reviewer restrictions for this workflow even
                // if a duplicate observation makes its exact owner unavailable.
                existing.restricted ||= owner.worker === true;
                existing.reviewer ||= owner.reviewer === true;
                if (existing.owner && (existing.owner.conversationId !== owner.conversationId ||
                    existing.owner.instanceId !== owner.instanceId || existing.owner.tabId !== owner.tabId ||
                    existing.owner.canonicalUrl !== owner.canonicalUrl || existing.owner.userEpoch !== owner.userEpoch ||
                    existing.owner.assistantTurnKey !== owner.assistantTurnKey ||
                    existing.owner.generationStartedAtMs !== owner.generationStartedAtMs ||
                    existing.owner.worker !== owner.worker || existing.owner.reviewer !== owner.reviewer)) {
                    existing.owner = null;
                    existing.expiresAt = Math.max(existing.expiresAt, row.observedAt + TTL);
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
