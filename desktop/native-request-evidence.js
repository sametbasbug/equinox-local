/**
 * Native-only, passive observation of ChatGPT's existing conversation stream.
 * The request-to-conversation join follows the wire metadata documented in
 * Chat On Steroids, extension/usage.js at 6488f3d23b7e5f8f520f66ce062749f7bee2cabe
 * (MIT). This is a fresh implementation: it issues no provider requests,
 * retains no message text, and does not read React's private page model.
 */
export function installNativeRequestEvidence() {
    if (location.origin !== "https://chatgpt.com" || window.top !== window)
        return;
    const scope = window;
    if (scope.__equinoxNativeRequestEvidence)
        return;
    const conversationPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
    const requestPattern = /^(?:wfr_[A-Za-z0-9_-]{1,96}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iu;
    let quota = null, quotaOrder = 0, nextOrder = 0;
    let quotaReaders = 0;
    Object.defineProperty(scope, "__equinoxNativeQuota", { value: () => quota && Date.now() - quota.observedAt < 15 * 60_000 ? quota : null });
    async function inspectQuota(response, order, observedAt) {
        let url;
        try {
            url = new URL(response.url);
        }
        catch {
            return;
        }
        if (url.origin !== location.origin || !/^\/backend-api\/(?:conversation\/(?:init|prepare)|models)$/u.test(url.pathname) || !response.ok || !response.headers.get("content-type")?.includes("application/json") || !response.body || quotaReaders >= 2)
            return;
        let reader;
        try {
            reader = response.clone().body.getReader();
        }
        catch {
            return;
        }
        quotaReaders++;
        const timeout = setTimeout(() => void reader.cancel().catch(() => { }), 10_000);
        try {
            const decoder = new TextDecoder();
            let text = "", bytes = 0;
            while (true) {
                const chunk = await reader.read();
                if (chunk.done)
                    break;
                bytes += chunk.value.byteLength;
                if (bytes > 512 * 1024)
                    return;
                text += decoder.decode(chunk.value, { stream: true });
            }
            const data = JSON.parse(text + decoder.decode()), meta = data?.conversation_detail_metadata ?? data;
            if (!meta || (!Array.isArray(meta.model_limits) && !Array.isArray(meta.limits_progress)) || order < quotaOrder)
                return;
            const rows = [];
            const label = (value) => typeof value === "string" && /^[a-zA-Z0-9_. /-]{1,100}$/u.test(value) ? value : null;
            const remaining = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
            const timestamp = (value) => { const date = typeof value === "string" ? Date.parse(value) : NaN; return Number.isFinite(date) && date > 0 ? date : null; };
            for (const row of (Array.isArray(meta.model_limits) ? meta.model_limits : []).slice(0, 40)) {
                const name = label(row?.model_slug), count = remaining(row?.remaining), reset = timestamp(row?.resets_after);
                if (name && (count !== null || reset !== null))
                    rows.push({ label: name, scope: "model", remaining: count, resetAt: reset });
            }
            for (const row of (Array.isArray(meta.limits_progress) ? meta.limits_progress : []).slice(0, 40)) {
                const model = label(row?.model_slug), name = model ?? label(row?.feature_name), count = remaining(row?.remaining);
                if (name && count !== null)
                    rows.push({ label: name, scope: model ? "model" : "feature", remaining: count, resetAt: timestamp(row?.reset_after) });
            }
            quotaOrder = order;
            quota = rows.length ? { observedAt, rows } : null;
        }
        catch { /* Unrecognized metadata is unavailable. */ }
        finally {
            clearTimeout(timeout);
            quotaReaders--;
            void reader.cancel().catch(() => { });
        }
    }
    const originalFetch = window.fetch;
    const readers = new Set();
    const evidence = new Map();
    const expiry = 15 * 60_000;
    const remember = (row) => {
        const prior = evidence.get(row.requestId);
        if (prior === null)
            return;
        if (prior && prior.conversationId !== row.conversationId)
            evidence.set(row.requestId, null);
        else if (!prior)
            evidence.set(row.requestId, row);
        while (evidence.size > 256)
            evidence.delete(evidence.keys().next().value);
    };
    Object.defineProperty(scope, "__equinoxNativeRequestEvidence", { value: (conversationId) => {
            const now = Date.now();
            for (const [id, row] of evidence)
                if (row && now - row.observedAt > expiry)
                    evidence.delete(id);
            return [...evidence.values()].filter((row) => Boolean(row && row.conversationId === conversationId)).slice(-64);
        } });
    const record = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : null;
    async function inspect(response) {
        let url;
        try {
            url = new URL(response.url);
        }
        catch {
            return;
        }
        if (url.origin !== location.origin || !/^\/backend-api\/(?:conversation|f\/conversation(?:\/resume)?)$/u.test(url.pathname) ||
            !response.ok || !response.headers.get("content-type")?.includes("text/event-stream") || !response.body)
            return;
        let reader;
        try {
            reader = response.clone().body.getReader();
        }
        catch {
            return;
        }
        while (readers.size >= 2) {
            const old = readers.values().next().value;
            readers.delete(old);
            void old.cancel().catch(() => { });
        }
        readers.add(reader);
        let conversationId = null, invalid = false;
        let header = null;
        const frame = (raw) => {
            if (invalid)
                return;
            let type = "", data = "";
            for (const line of raw.split(/\r?\n/u)) {
                if (line.startsWith("event:"))
                    type = line.slice(6).trim();
                else if (line.startsWith("data:"))
                    data += (data ? "\n" : "") + line.slice(5).replace(/^ /u, "");
            }
            if (!data || data === "[DONE]")
                return;
            let parsed;
            try {
                parsed = JSON.parse(data);
            }
            catch {
                header = null;
                return;
            }
            if (type === "delta_encoding") {
                header = parsed === "v1" ? { c: 0, p: "", o: "add" } : null;
                return;
            }
            let event = record(parsed);
            if (!event)
                return;
            if (type === "delta") {
                const c = event.c ?? header?.c ?? 0, p = event.p ?? header?.p, o = event.o ?? header?.o;
                if (typeof c !== "number" || !Number.isInteger(c) || c < 0 || c > 1023 || typeof p !== "string" || typeof o !== "string") {
                    header = null;
                    return;
                }
                header = { c, p, o };
                if (p !== "" || (o !== "add" && o !== "replace"))
                    return;
                event = record(event.v);
            }
            else if (event.o === "add" && (event.p === "" || event.p === undefined))
                event = record(event.v);
            if (!event)
                return;
            const id = event.conversation_id;
            if (id !== undefined) {
                if (typeof id !== "string" || !conversationPattern.test(id) || conversationId && conversationId !== id) {
                    invalid = true;
                    return;
                }
                conversationId = id;
            }
            if (!conversationId)
                return;
            const candidates = [record(event.metadata), record(record(event.message)?.metadata), record(record(event.input_message)?.metadata)];
            for (const meta of candidates) {
                const requestId = meta?.request_id;
                if (typeof requestId === "string" && requestPattern.test(requestId))
                    remember({ requestId, conversationId, observedAt: Date.now() });
            }
        };
        const decoder = new TextDecoder();
        let buffer = "";
        try {
            while (readers.has(reader) && !invalid) {
                const chunk = await reader.read();
                if (chunk.done)
                    break;
                buffer += decoder.decode(chunk.value, { stream: true });
                if (buffer.length > 1024 * 1024)
                    break;
                let match;
                while ((match = /\r?\n\r?\n/u.exec(buffer)) !== null) {
                    frame(buffer.slice(0, match.index));
                    buffer = buffer.slice(match.index + match[0].length);
                }
            }
        }
        catch { /* Provider remains usable. */ }
        finally {
            readers.delete(reader);
            void reader.cancel().catch(() => { });
        }
    }
    window.fetch = function (...args) {
        const result = originalFetch.apply(this, args);
        const order = ++nextOrder;
        void result.then(response => { const observedAt = Date.now(); void inspectQuota(response, order, observedAt).catch(() => { }); return inspect(response); }).catch(() => { });
        return result;
    };
}
