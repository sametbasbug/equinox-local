import { LATEST_PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS } from "@modelcontextprotocol/sdk/types.js";
import { bindReviewedMcpProfile } from "./authenticated-http-integration.js";
const MAX_BYTES = 256 * 1024;
const object = (v) => {
    if (!v || typeof v !== "object" || Array.isArray(v))
        throw new Error("Invalid MCP response.");
    return v;
};
export function normalizeMcpEndpoint(value) {
    if (typeof value !== "string" || value.length > 1024 || /[\s\u0000-\u001f\u007f]/u.test(value))
        throw new Error("Enter an exact MCP HTTP endpoint.");
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash ||
        (url.protocol !== "https:" && (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))))
        throw new Error("MCP endpoints require HTTPS or literal loopback HTTP, without credentials, query or fragment.");
    if (url.href !== value)
        throw new Error("Use the canonical MCP endpoint URL (including its path).");
    return url.href;
}
// Only the client-initiated, bounded POST form of Streamable HTTP is supported.
// No OAuth navigation, automatic reconnect, remote instructions, sampling,
// roots, elicitation, subscriptions or server-initiated tool execution.
export async function openMcpPluginSession(connection, signal, { fetchImpl = globalThis.fetch, bindProfile = bindReviewedMcpProfile } = {}) {
    const endpoint = normalizeMcpEndpoint(connection.endpoint);
    const auth = connection.profileId ? await bindProfile({ profileId: connection.profileId, endpoint, salt: connection.salt, ...(connection.fingerprint ? { expectedFingerprint: connection.fingerprint } : {}) }) : null;
    signal.throwIfAborted();
    let sessionId, version, sequence = 0, closed = false, changed = false;
    const send = async (method, params, notification = false) => {
        if (closed)
            throw new Error("MCP session closed.");
        signal.throwIfAborted();
        const id = ++sequence;
        const body = JSON.stringify({ jsonrpc: "2.0", ...(notification ? {} : { id }), method, params });
        if (Buffer.byteLength(body) > 64 * 1024)
            throw new Error("MCP request exceeds its bound.");
        if (auth && connection.profileId)
            await bindProfile({ profileId: connection.profileId, endpoint, salt: connection.salt, expectedFingerprint: auth.fingerprint });
        signal.throwIfAborted();
        const headers = new Headers(auth?.headers);
        headers.set("content-type", "application/json");
        headers.set("accept", "application/json, text/event-stream");
        if (sessionId)
            headers.set("mcp-session-id", sessionId);
        if (version)
            headers.set("mcp-protocol-version", version);
        const res = await fetchImpl(endpoint, { method: "POST", headers, body, redirect: "error", credentials: "omit", signal });
        if (!res.ok) {
            await res.body?.cancel();
            throw new Error("MCP endpoint rejected the request (HTTP " + res.status + ").");
        }
        const received = res.headers.get("mcp-session-id");
        if (received !== null) {
            if (!/^[\x21-\x7e]{1,256}$/u.test(received) || (method !== "initialize" && received !== sessionId)) {
                await res.body?.cancel();
                throw new Error("MCP session identity changed.");
            }
            sessionId = received;
        }
        if (notification) {
            await res.body?.cancel();
            if (res.status !== 202 && res.status !== 204)
                throw new Error("MCP notification was not accepted.");
            return null;
        }
        if (!res.body)
            throw new Error("MCP response body missing.");
        const mime = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase(), reader = res.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
        let bytes = 0, buffer = "", eventData = [];
        function interpret(raw) {
            const msg = object(JSON.parse(raw));
            if (msg.jsonrpc !== "2.0")
                throw new Error("MCP response protocol mismatch.");
            if (typeof msg.method === "string") {
                if (msg.id !== undefined)
                    throw new Error("Server-initiated MCP requests are unsupported.");
                if (msg.method === "notifications/tools/list_changed")
                    changed = true;
                return { matched: false };
            }
            if (msg.id !== id)
                throw new Error("MCP response identity mismatch.");
            if (Object.hasOwn(msg, "error"))
                throw new Error("MCP server reported a protocol error.");
            if (!Object.hasOwn(msg, "result"))
                throw new Error("MCP response missing result.");
            return { matched: true, value: msg.result };
        }
        try {
            if (mime !== "application/json" && mime !== "text/event-stream")
                throw new Error("Unsupported MCP response content type.");
            for (;;) {
                const { value, done } = await reader.read();
                if (value) {
                    bytes += value.byteLength;
                    if (bytes > MAX_BYTES)
                        throw new Error("MCP response exceeded its byte limit.");
                    buffer += decoder.decode(value, { stream: true });
                }
                if (done)
                    buffer += decoder.decode();
                if (mime === "application/json" && done) {
                    const result = interpret(buffer);
                    if (!result.matched)
                        throw new Error("MCP response missing matching result.");
                    return result.value;
                }
                if (mime === "text/event-stream") {
                    let nl;
                    while ((nl = buffer.search(/[\r\n]/u)) !== -1) {
                        const cr = buffer[nl] === "\r";
                        if (cr && nl === buffer.length - 1 && !done)
                            break;
                        const line = buffer.slice(0, nl);
                        buffer = buffer.slice(nl + (cr && buffer[nl + 1] === "\n" ? 2 : 1));
                        if (line.startsWith("data:"))
                            eventData.push(line.slice(5).replace(/^ /u, ""));
                        else if (line === "data")
                            eventData.push("");
                        else if (!line && eventData.length) {
                            const result = interpret(eventData.join("\n"));
                            eventData = [];
                            if (result.matched)
                                return result.value;
                        }
                    }
                }
                if (done)
                    throw new Error("MCP stream ended without a matching response.");
            }
        }
        finally {
            await reader.cancel().catch(() => { });
            reader.releaseLock();
        }
    };
    const close = async () => {
        if (closed)
            return;
        closed = true;
        if (sessionId && (!auth || auth.canDelete)) {
            const headers = new Headers(auth?.headers);
            headers.set("mcp-session-id", sessionId);
            if (version)
                headers.set("mcp-protocol-version", version);
            try {
                if (auth && connection.profileId)
                    await bindProfile({ profileId: connection.profileId, endpoint, salt: connection.salt, expectedFingerprint: auth.fingerprint });
                const response = await fetchImpl(endpoint, { method: "DELETE", headers, redirect: "error", credentials: "omit", signal: AbortSignal.timeout(1500) });
                await response.body?.cancel();
            }
            catch { /* best effort session cleanup, never replay */ }
        }
    };
    try {
        const init = object(await send("initialize", { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "Equinox Local MCP", version: "1" } }));
        if (typeof init.protocolVersion !== "string" || !SUPPORTED_PROTOCOL_VERSIONS.includes(init.protocolVersion) || !object(init.capabilities).tools)
            throw new Error("MCP server does not support a compatible tool catalog.");
        version = init.protocolVersion;
        const info = object(init.serverInfo);
        if (typeof info.name !== "string" || !info.name || info.name.length > 160 || typeof info.version !== "string" || info.version.length > 120)
            throw new Error("MCP server identity is invalid.");
        await send("notifications/initialized", {}, true);
        const list = async () => {
            const tools = [];
            let cursor;
            const seen = new Set();
            for (let page = 0; page < 4; page++) {
                const reply = object(await send("tools/list", cursor ? { cursor } : {}));
                if (!Array.isArray(reply.tools) || tools.length + reply.tools.length > 32)
                    throw new Error("MCP tool catalog exceeds 32 tools.");
                tools.push(...reply.tools);
                if (reply.nextCursor === undefined)
                    return tools;
                if (typeof reply.nextCursor !== "string" || !reply.nextCursor || reply.nextCursor.length > 512 || seen.has(reply.nextCursor))
                    throw new Error("MCP catalog pagination is invalid.");
                cursor = reply.nextCursor;
                seen.add(cursor);
            }
            throw new Error("MCP tool catalog exceeds its pagination limit.");
        };
        return { server: { name: info.name, version: info.version }, fingerprint: auth?.fingerprint ?? null, redact: auth?.redact ?? ((text) => text),
            list, call: (name, args) => send("tools/call", { name, arguments: args }), changed: () => changed, close };
    }
    catch (error) {
        await close();
        throw error;
    }
}
