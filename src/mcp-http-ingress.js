import { createServer } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
// Register tools once against the shared runtime. Each HTTP session gets
// its own SDK protocol instance, not another Local process or task executor.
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
const MAX_SESSIONS = 32;
const SESSION_IDLE_MS = 20 * 60_000;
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
export async function startMcpHttpIngress(createMcp, token) {
    if (!/^[a-f0-9]{64}$/u.test(token))
        throw new Error("Invalid private tunnel token.");
    const key = Buffer.from(token);
    const sessions = new Map();
    let pending = 0;
    let port = 0;
    let closed = false;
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
        if (req.url !== "/mcp" || !["POST", "GET", "DELETE"].includes(req.method ?? "")) {
            fail(res, 404, "Unknown MCP endpoint.");
            return;
        }
        // Multiple or malformed ownership headers never become caller evidence.
        if (req.headersDistinct["x-request-id"] && !oneHeader(req, "x-request-id")) {
            fail(res, 400, "Ambiguous request identity.");
            return;
        }
        const id = oneHeader(req, "mcp-session-id");
        if (req.headersDistinct["mcp-session-id"] && !id) {
            fail(res, 400, "Ambiguous MCP session.");
            return;
        }
        let entry = id ? sessions.get(id) : undefined;
        if (id && !entry) {
            fail(res, 404, "MCP session not found.");
            return;
        }
        let body;
        if (req.method === "POST") {
            try {
                body = await readBody(req);
            }
            catch {
                fail(res, 400, "Invalid or oversized MCP request.");
                return;
            }
        }
        let initializing = false;
        if (!entry) {
            const message = body;
            if (req.method !== "POST" || !message || Array.isArray(message) || message.method !== "initialize") {
                fail(res, 400, "MCP initialize required.");
                return;
            }
            if (sessions.size + pending >= MAX_SESSIONS) {
                fail(res, 503, "MCP session capacity reached.");
                return;
            }
            pending++;
            initializing = true;
            const transport = new StreamableHTTPServerTransport({
                sessionIdGenerator: randomUUID,
                enableJsonResponse: true,
                onsessioninitialized: sessionId => { if (entry)
                    sessions.set(sessionId, entry); },
            });
            let server;
            try {
                server = createMcp();
            }
            catch (error) {
                pending--;
                throw error;
            }
            entry = { transport, server, lastUsed: Date.now(), inFlight: 0 };
            transport.onclose = () => { if (transport.sessionId)
                sessions.delete(transport.sessionId); };
            try {
                await server.connect(transport);
            }
            catch {
                pending--;
                await server.close().catch(() => { });
                throw new Error("MCP session initialization failed.");
            }
        }
        const active = entry;
        active.lastUsed = Date.now();
        active.inFlight++;
        // GET SSE streams do not prevent idle session reclamation.
        if (req.method === "GET")
            active.inFlight--;
        try {
            await active.transport.handleRequest(req, res, body);
        }
        finally {
            if (initializing)
                pending--;
            if (req.method !== "GET")
                active.inFlight--;
            if (!active.transport.sessionId)
                await active.server.close().catch(() => { });
        }
    }
    const listener = createServer((req, res) => {
        void dispatch(req, res).catch(() => fail(res, 500, "MCP request could not be processed."));
    });
    listener.requestTimeout = 30_000;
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
    const sweep = setInterval(() => {
        for (const [id, session] of sessions)
            if (!session.inFlight && Date.now() - session.lastUsed > SESSION_IDLE_MS) {
                sessions.delete(id);
                void session.server.close().catch(() => { });
            }
    }, 60_000);
    sweep.unref();
    return {
        port,
        async close() {
            if (closed)
                return;
            closed = true;
            clearInterval(sweep);
            const closing = [...sessions.values()].map(entry => entry.server.close());
            sessions.clear();
            listener.closeAllConnections();
            await Promise.allSettled(closing);
            await new Promise(resolve => listener.close(() => resolve()));
        },
    };
}
