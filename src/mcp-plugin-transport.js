import path from "node:path";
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
export function normalizeMcpStdioLaunch(value) {
    const config = object(value);
    const validPath = (v) => typeof v === "string" && v.length <= 4096 &&
        !/[\u0000-\u001f\u007f]/u.test(v) && path.isAbsolute(v) && path.normalize(v) === v &&
        (process.platform !== "win32" || /^[a-z]:\\[^:]*$/iu.test(v));
    if (Object.keys(config).some(key => !["executable", "args", "cwd", "env"].includes(key)) || !validPath(config.executable) || !validPath(config.cwd) ||
        (process.platform === "win32" && !/\.exe$/iu.test(config.executable)) ||
        !Array.isArray(config.args) || config.args.length > 64 ||
        config.args.some(arg => typeof arg !== "string" || arg.length > 4096 || arg.includes("\0")) ||
        Buffer.byteLength(JSON.stringify(config.args)) > 8192)
        throw new Error("Enter an absolute executable and working directory with a bounded argument list. Windows requires a local .exe.");
    const env = Object.create(null);
    const names = new Set();
    if (config.env !== undefined) {
        const entries = Object.entries(object(config.env));
        if (entries.length > 64 || Buffer.byteLength(JSON.stringify(config.env)) > 16384)
            throw new Error("MCP environment exceeds its bounds.");
        for (const [key, value] of entries) {
            const name = process.platform === "win32" ? key.toUpperCase() : key;
            if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/u.test(key) || names.has(name) ||
                /^EQUINOX_LOCAL_/iu.test(key) || typeof value !== "string" || value.includes("\0") || value.length > 8192)
                throw new Error("Invalid MCP environment variable.");
            names.add(name);
            env[key] = value;
        }
    }
    return { executable: config.executable, args: [...config.args], cwd: config.cwd,
        ...(Object.keys(env).length ? { env } : {}) };
}
function requestBody(id, method, params, notification) {
    const body = JSON.stringify({ jsonrpc: "2.0", ...(notification ? {} : { id }), method, params });
    if (Buffer.byteLength(body) > 64 * 1024)
        throw new Error("MCP request exceeds its bound.");
    return body;
}
function interpretResponse(raw, id, onChanged) {
    const msg = object(JSON.parse(raw));
    if (msg.jsonrpc !== "2.0")
        throw new Error("MCP response protocol mismatch.");
    if (typeof msg.method === "string") {
        if (msg.id !== undefined)
            throw new Error("Server-initiated MCP requests are unsupported.");
        if (msg.method === "notifications/tools/list_changed")
            onChanged();
        return { matched: false };
    }
    if (id === undefined || msg.id !== id)
        throw new Error("MCP response identity mismatch.");
    if (Object.hasOwn(msg, "error"))
        throw new Error("MCP server reported a protocol error.");
    if (!Object.hasOwn(msg, "result"))
        throw new Error("MCP response missing result.");
    return { matched: true, value: msg.result };
}
async function openStdioSession(config, signal, openStdio) {
    const launch = normalizeMcpStdioLaunch(config);
    const channel = await openStdio(launch, signal);
    const { stdin, stdout } = channel;
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const frame = Buffer.allocUnsafe(MAX_BYTES);
    let size = 0, bytes = 0, frames = 0, sequence = 0, changed = false, closed = false;
    let pending;
    const closedError = () => new Error("MCP stdio session closed or returned an invalid response.");
    const close = () => {
        if (!closed) {
            closed = true;
            signal.removeEventListener("abort", fail);
            stdout.off("data", read);
            pending?.reject(closedError());
            pending = undefined;
        }
        return channel.close();
    };
    const fail = () => { void close().catch(() => { }); };
    function read(chunk) {
        if (closed)
            return;
        bytes += chunk.length;
        if (bytes > 12 * MAX_BYTES) {
            fail();
            return;
        }
        try {
            for (let offset = 0; offset < chunk.length;) {
                const newline = chunk.indexOf(10, offset);
                const end = newline < 0 ? chunk.length : newline;
                if (size + end - offset > MAX_BYTES)
                    throw closedError();
                size += chunk.copy(frame, size, offset, end);
                if (newline < 0)
                    return;
                if (++frames > 128)
                    throw closedError();
                const response = interpretResponse(decoder.decode(frame.subarray(0, size)), pending?.id, () => { changed = true; });
                size = 0;
                offset = end + 1;
                if (response.matched) {
                    const current = pending;
                    pending = undefined;
                    current.resolve(response.value);
                }
            }
        }
        catch {
            fail();
        }
    }
    signal.addEventListener("abort", fail, { once: true });
    stdin.once("error", fail);
    stdout.once("error", fail).once("end", fail).once("close", fail).on("data", read);
    if (signal.aborted || stdout.destroyed)
        fail();
    const send = async (method, params, notification = false) => {
        signal.throwIfAborted();
        if (closed || pending || method === "tools/call" && changed)
            throw closedError();
        const id = ++sequence;
        const line = requestBody(id, method, params, notification) + "\n";
        return new Promise((resolve, reject) => {
            pending = { id: notification ? undefined : id, resolve, reject };
            stdin.write(line, error => {
                if (error) {
                    fail();
                }
                else if (notification && !closed) {
                    pending = undefined;
                    resolve(null);
                }
            });
        });
    };
    // Environment values stay private; redact literal occurrences in catalog
    // and result strings. Short ordinary flags must not match every digit in
    // version numbers or every character in a tool description.
    const entries = Object.entries(launch.env ?? {}).filter(([, value]) => value);
    const secrets = [...new Set(entries.filter(([key, value]) => value.length >= 8 ||
            /(?:KEY|TOKEN|PASSWORD|PASSWD|SECRET|CREDENTIAL|AUTH)/iu.test(key)).map(([, value]) => value))].sort((a, b) => b.length - a.length);
    const exact = new Set(entries.map(([, value]) => value));
    const redact = (text) => exact.has(text) ? "[REDACTED]" : secrets.reduce((result, value) => result.split(value).join("[REDACTED]"), text);
    return initializeSession(send, close, () => changed, { fingerprint: null, redact });
}
// Only the client-initiated, bounded POST form of Streamable HTTP is supported.
// No OAuth navigation, automatic reconnect, remote instructions, sampling,
// roots, elicitation, subscriptions or server-initiated tool execution.
export async function openMcpPluginSession(connection, signal, { fetchImpl = globalThis.fetch, bindProfile = bindReviewedMcpProfile, openStdio } = {}) {
    if (connection.stdio) {
        if (!openStdio || connection.profileId !== null || connection.endpoint !== undefined || connection.fingerprint !== undefined)
            throw new Error("MCP stdio connection is unavailable or invalid.");
        return openStdioSession(connection.stdio, signal, openStdio);
    }
    const endpoint = normalizeMcpEndpoint(connection.endpoint);
    const auth = connection.profileId ? await bindProfile({ profileId: connection.profileId, endpoint, salt: connection.salt, ...(connection.fingerprint ? { expectedFingerprint: connection.fingerprint } : {}) }) : null;
    signal.throwIfAborted();
    let sessionId, version, sequence = 0, closed = false, changed = false;
    const send = async (method, params, notification = false) => {
        if (closed)
            throw new Error("MCP session closed.");
        signal.throwIfAborted();
        const id = ++sequence;
        const body = requestBody(id, method, params, notification);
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
        const interpret = (raw) => interpretResponse(raw, id, () => { changed = true; });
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
    return initializeSession(send, close, () => changed, auth, v => { version = v; });
}
async function initializeSession(send, close, changed, auth, setVersion) {
    try {
        const init = object(await send("initialize", { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "Equinox Local MCP", version: "1" } }));
        if (typeof init.protocolVersion !== "string" || !SUPPORTED_PROTOCOL_VERSIONS.includes(init.protocolVersion) || !object(init.capabilities).tools)
            throw new Error("MCP server does not support a compatible tool catalog.");
        setVersion?.(init.protocolVersion);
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
            list, call: (name, args) => send("tools/call", { name, arguments: args }), changed, close };
    }
    catch (error) {
        await close();
        throw error;
    }
}
