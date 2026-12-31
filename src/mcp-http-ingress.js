import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { McpServer, createMcpHandler, isLegacyRequest } from "@modelcontextprotocol/server";
import { NodeStreamableHTTPServerTransport, toNodeHandler, toWebRequest } from "@modelcontextprotocol/node";
// Register tools once against the shared runtime. Each HTTP request gets
// a short-lived SDK protocol instance, not another Local process or task executor.
export function recordMcpRegistrations(primary, create) {
    const registrations = [];
    for (const method of ["registerTool", "registerResource"]) {
        const register = primary[method].bind(primary);
        Object.defineProperty(primary, method, {
            configurable: true,
            value: (...args) => {
                const result = Reflect.apply(register, primary, args);
                registrations.push(server => { Reflect.apply(server[method], server, args); });
                return result;
            },
        });
    }
    return () => {
        const server = create();
        for (const register of registrations)
            register(server);
        return server;
    };
}
export const MCP_HTTP_TOKEN_ENV = "EQUINOX_LOCAL_MCP_HTTP_TOKEN";
export const MCP_HTTP_TOKEN_HEADER = "x-equinox-tunnel-key";
export function normalizeProviderRequestId(value) {
    if (typeof value !== "string" || value.length > 256 || /[,\s]/u.test(value))
        return null;
    const id = value.split("/")[0] ?? "";
    return /^(?:wfr_[A-Za-z0-9_-]{1,96}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iu.test(id) ? id : null;
}
// The tunnel uses independent HTTP calls and does not need retained SDK
// sessions. Bound simultaneous requests, not the historical request count.
const MAX_ACTIVE_REQUESTS = 128;
const MAX_BODY = 2 * 1024 * 1024;
function oneHeader(req, name) {
    const values = req.headersDistinct[name];
    return values?.length === 1 ? values[0] ?? null : null;
}
function fail(res, status, message) {
    if (res.headersSent) {
        res.end();
        return;
    }
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }));
}
async function readBody(req) {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buffer.length;
        if (bytes > MAX_BODY)
            throw new Error("MCP body is too large.");
        chunks.push(buffer);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function sdkTransportReason(error) {
    const message = error.message;
    if (message === "Parse error: Invalid JSON")
        return "invalid_json";
    if (message === "Parse error: Invalid JSON-RPC message")
        return "invalid_jsonrpc";
    if (/^Invalid Request: Batch must not exceed \d+ messages$/u.test(message))
        return "batch_limit";
    if (message === "Invalid Request: Only one initialization request is allowed")
        return "multiple_initialize";
    if (message.startsWith("Bad Request: Unsupported protocol version: "))
        return "unsupported_protocol_version";
    if (message === "Not Acceptable: Client must accept both application/json and text/event-stream")
        return "not_acceptable";
    if (message === "Unsupported Media Type: Content-Type must be application/json")
        return "unsupported_media_type";
    return "sdk_error";
}
export async function startMcpHttpIngress(createMcp, token, onTransportIssue, onTiming) {
    if (!/^[a-f0-9]{64}$/u.test(token))
        throw new Error("Invalid private tunnel token.");
    const key = Buffer.from(token);
    const active = new Set();
    let port = 0;
    let closed = false;
    let shutdown;
    function authorized(req) {
        const value = oneHeader(req, MCP_HTTP_TOKEN_HEADER);
        return req.socket.remoteAddress === "127.0.0.1" &&
            req.headers.host === "127.0.0.1:" + port &&
            value !== null && Buffer.byteLength(value) === key.length &&
            timingSafeEqual(Buffer.from(value), key);
    }
    async function dispatch(req, res) {
        if (closed || !authorized(req)) {
            fail(res, 403, "Private MCP endpoint.");
            return;
        }
        // The transport secret is only for the local listener, never an SDK
        // request header or a value visible to a registered tool.
        delete req.headers[MCP_HTTP_TOKEN_HEADER];
        for (let i = req.rawHeaders.length - 2; i >= 0; i -= 2)
            if (req.rawHeaders[i]?.toLowerCase() === MCP_HTTP_TOKEN_HEADER)
                req.rawHeaders.splice(i, 2);
        if (req.url !== "/mcp") {
            fail(res, 404, "Unknown MCP endpoint.");
            return;
        }
        // Streamable HTTP permits stateless servers to reject GET and DELETE.
        if (req.method !== "POST") {
            res.setHeader("allow", "POST");
            fail(res, 405, "Method not allowed.");
            return;
        }
        // A completed tool invocation does not imply its HTTP response reached
        // the tunnel. Record only anomalous authenticated POST outcomes, once,
        // without payloads, identities, or introducing a retry/restart policy.
        const started = performance.now();
        let sdkCreationMs = 0, bodyMs = 0, transportConnectMs = 0, dispatchStarted = null;
        let phase = "validation", reported = false;
        let reason;
        const report = (status) => {
            if (reported || closed)
                return;
            reported = true;
            try {
                void Promise.resolve(onTransportIssue?.({ status, phase,
                    durationMs: Math.max(0, Math.round(performance.now() - started)),
                    httpStatus: res.headersSent ? res.statusCode : null, ...(reason ? { reason } : {}) })).catch(() => { });
            }
            catch { /* Diagnostics do not affect delivery. */ }
        };
        res.once("finish", () => {
            if (res.statusCode >= 400)
                report("http_error");
            if (!closed && dispatchStarted !== null && res.statusCode >= 200 && res.statusCode < 300) {
                const finished = performance.now();
                try {
                    onTiming?.({ sdkCreationMs, bodyMs, transportConnectMs,
                        dispatchToFinishMs: Math.max(0, finished - dispatchStarted), totalMs: Math.max(0, finished - started) });
                }
                catch { /* Timing does not affect response delivery. */ }
            }
        });
        res.once("close", () => { if (!res.writableFinished)
            report("peer_disconnected"); });
        if (req.headersDistinct["x-request-id"] && !oneHeader(req, "x-request-id")) {
            reason = "ambiguous_request_identity";
            fail(res, 400, "Ambiguous request identity.");
            return;
        }
        // A previously issued stateful session is no longer valid. The client
        // can initialize again without a session ID per Streamable HTTP.
        if (req.headersDistinct["mcp-session-id"]) {
            reason = "obsolete_session";
            fail(res, 404, "MCP session not found.");
            return;
        }
        if (active.size >= MAX_ACTIVE_REQUESTS) {
            reason = "capacity";
            res.setHeader("retry-after", "1");
            fail(res, 503, "MCP concurrent request capacity reached.");
            return;
        }
        const sdkStarted = performance.now();
        const server = createMcp();
        sdkCreationMs = Math.max(0, performance.now() - sdkStarted);
        let transport;
        let modernHandler;
        let closing;
        let resolveDisconnected = () => { };
        const disconnected = new Promise(resolve => { resolveDisconnected = resolve; });
        const entry = { close: () => {
                resolveDisconnected();
                return closing ??= (async () => {
                    // Closing the protocol aborts its in-flight tool signal. Close the
                    // transport as well if disconnect happened before connect completed.
                    await modernHandler?.close().catch(() => { });
                    await server.close().catch(() => { });
                    await transport?.close().catch(() => { });
                })();
            } };
        const onClose = () => { if (!res.writableFinished)
            void entry.close(); };
        active.add(entry);
        res.once("close", onClose);
        try {
            phase = "body";
            let body;
            const bodyStarted = performance.now();
            try {
                body = await readBody(req);
            }
            catch {
                reason = "invalid_body";
                fail(res, 400, "Invalid or oversized MCP request.");
                return;
            }
            bodyMs = Math.max(0, performance.now() - bodyStarted);
            const transportStarted = performance.now();
            if (closed || res.destroyed || closing)
                return;
            phase = "connect";
            // Classify using the official SDK's wire-version and envelope checks.
            // Legacy clients retain the original JSON response behavior, while
            // the modern stateless entry can serve discovery and calls directly.
            const nodeRequest = req;
            const probe = await toWebRequest(nodeRequest, body, { maxRequestBodySize: MAX_BODY });
            const legacy = await isLegacyRequest(probe, body, { maxRequestBodySize: MAX_BODY });
            if (closing || closed || res.destroyed)
                return;
            if (legacy) {
                transport = new NodeStreamableHTTPServerTransport({ enableJsonResponse: true });
                transport.onerror = error => { reason = sdkTransportReason(error); };
                await server.connect(transport);
            }
            else {
                modernHandler = createMcpHandler(() => server, {
                    legacy: "reject", responseMode: "json", maxRequestBodySize: MAX_BODY,
                    // The runtime has no long-lived subscription delivery contract.
                    // Keep the same bounded independent POST lifecycle on both eras.
                    maxSubscriptions: 0,
                    onerror: error => { reason = sdkTransportReason(error); },
                    // The JSON mode intentionally preserves the existing terminal
                    // response-only contract; it needs no per-request SDK warning.
                    logger: { warn: () => { } },
                });
            }
            transportConnectMs = Math.max(0, performance.now() - transportStarted);
            if (closing || closed || res.destroyed) {
                await server.close().catch(() => { });
                return;
            }
            phase = "dispatch";
            dispatchStarted = performance.now();
            const responding = transport
                ? transport.handleRequest(req, res, body)
                : toNodeHandler(modernHandler, { maxRequestBodySize: MAX_BODY,
                    onerror: error => { reason = sdkTransportReason(error); } })(nodeRequest, res, body);
            // The SDK response promise may remain pending after peer disconnect.
            // Race explicit closure rather than imposing a tool execution timeout.
            await Promise.race([responding, disconnected]);
        }
        finally {
            // With JSON responses the SDK resolves only after the response is
            // produced. No idle sessions survive an initialize or tool call.
            res.off("close", onClose);
            active.delete(entry);
            await entry.close();
        }
    }
    const listener = createServer((req, res) => {
        void dispatch(req, res).catch(() => fail(res, 500, "MCP request could not be processed."));
    });
    listener.requestTimeout = 30_000;
    listener.headersTimeout = 10_000;
    await new Promise((resolve, reject) => {
        listener.once("error", reject);
        listener.listen(0, "127.0.0.1", () => { listener.off("error", reject); resolve(); });
    });
    const address = listener.address();
    if (!address || typeof address === "string") {
        listener.close();
        throw new Error("MCP listener unavailable.");
    }
    port = address.port;
    return {
        port,
        close() {
            if (shutdown)
                return shutdown;
            closed = true;
            // Stop accepting sockets before closing existing connections.
            const listenerClosed = new Promise(resolve => listener.close(() => resolve()));
            const closing = [...active].map(entry => entry.close());
            active.clear();
            listener.closeAllConnections();
            shutdown = Promise.allSettled([...closing, listenerClosed]).then(() => { });
            return shutdown;
        },
    };
}
