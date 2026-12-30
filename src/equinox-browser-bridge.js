import { randomUUID } from "node:crypto";
import { browserPipeNonce, browserPipeProof, matchesBrowserPipeProof, isBrowserPipeNonce, createBrowserPipeSession, publishBrowserPipeSession, removeBrowserPipeSession } from "./equinox-browser-ipc-auth.js";
import { lstatSync } from "node:fs";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { equinoxBrowserIpcEndpoint, equinoxBrowserSocketDirectory, prepareEquinoxBrowserSocketDirectory, } from "./equinox-browser-socket.js";
export const EQUINOX_BROWSER_HOST_NAME = "dev.equinox.browser";
export const EQUINOX_BROWSER_EXTENSION_ID = "npdneefcobilfkjlihghjgjnknenhfoj";
export const EQUINOX_BROWSER_LEGACY_EXTENSION_ID = "kdjmfldngbfaillaamoinegmogfkhdfn";
export const EQUINOX_BROWSER_EXTENSION_IDS = Object.freeze([EQUINOX_BROWSER_EXTENSION_ID]);
export const EQUINOX_BROWSER_MIGRATION_EXTENSION_IDS = Object.freeze([
    EQUINOX_BROWSER_EXTENSION_ID,
    EQUINOX_BROWSER_LEGACY_EXTENSION_ID,
]);
const DEFAULT_EQUINOX_BROWSER_IPC_ENDPOINT = equinoxBrowserIpcEndpoint();
export const EQUINOX_BROWSER_SOCKET_PATH = DEFAULT_EQUINOX_BROWSER_IPC_ENDPOINT.kind === "unix" && DEFAULT_EQUINOX_BROWSER_IPC_ENDPOINT.implemented
    ? DEFAULT_EQUINOX_BROWSER_IPC_ENDPOINT.endpoint
    : null;
export const EQUINOX_BROWSER_CONTEXTS = Object.freeze(["agent", "user"]);
export const DEFAULT_EQUINOX_BROWSER_CONTEXT = "user";
const MAX_STREAMED_RESPONSE_CHARS = 48 * 1024 * 1024;
const MAX_STREAM_CHUNKS = 128;
const DEFAULT_PAIRING_TIMEOUT_MS = 10 * 60 * 1000;
const INSTANCE_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
const MAX_BRIDGE_LINE_BYTES = 72 * 1024 * 1024;
const MAX_BRIDGE_WRITE_QUEUE_BYTES = 72 * 1024 * 1024;
const MAX_BRIDGE_WRITE_QUEUE_MESSAGES = 128;
const MAX_BRIDGE_CONNECTIONS = 8;
const MAX_BRIDGE_PENDING_CALLS = 128;
const DEFAULT_PARTIAL_LINE_TIMEOUT_MS = 5_000;
function canonicalBrowserSocketDirectoryOptions(socketPath) {
    if (typeof socketPath !== "string" || path.basename(socketPath) !== "browser.sock")
        return null;
    const uid = process.getuid?.();
    if (!Number.isInteger(uid) || uid < 1)
        return null;
    const directory = path.dirname(socketPath);
    const defaultDirectory = equinoxBrowserSocketDirectory({ uid: uid });
    if (directory === defaultDirectory)
        return { uid: uid, namespace: null };
    const namespacePrefix = `${path.basename(defaultDirectory)}-`;
    const directoryName = path.basename(directory);
    if (!directoryName.startsWith(namespacePrefix))
        return null;
    const namespace = directoryName.slice(namespacePrefix.length);
    try {
        if (equinoxBrowserSocketDirectory({ uid: uid, namespace }) !== directory)
            return null;
    }
    catch {
        return null;
    }
    return { uid: uid, namespace };
}
function socketDirectoryIdentity(stat) {
    return {
        dev: stat.dev,
        ino: stat.ino,
        uid: typeof stat.uid === "number" ? stat.uid : null,
    };
}
function sameSocketDirectoryIdentity(stat, identity) {
    return Boolean(stat && stat.isDirectory() && !stat.isSymbolicLink() &&
        stat.dev === identity.dev && stat.ino === identity.ino &&
        (identity.uid == null || stat.uid === identity.uid));
}
function nowIso() {
    return new Date().toISOString();
}
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
function normalizeBrowserContext(value, { allowUnassigned = false } = {}) {
    if (typeof value === "string" && EQUINOX_BROWSER_CONTEXTS.includes(value))
        return value;
    if (allowUnassigned && (value == null || value === "unassigned"))
        return "unassigned";
    throw new Error(`Unknown Equinox Browser context: ${String(value)}`);
}
function normalizeInstanceId(value) {
    if (value == null || value === "")
        return null;
    const normalized = String(value).trim();
    if (!INSTANCE_ID_PATTERN.test(normalized)) {
        throw new Error("Equinox Browser instance id is invalid");
    }
    return normalized.toLowerCase();
}
async function prepareBridgeSocketPath(socketPath, { probeTimeoutMs = 500 } = {}) {
    const existing = await fs.lstat(socketPath).catch((error) => {
        if (error?.code === "ENOENT")
            return null;
        throw error;
    });
    if (!existing)
        return;
    if (!existing.isSocket() || existing.isSymbolicLink()) {
        throw new Error("Equinox Browser socket path is occupied by a non-socket entry.");
    }
    const active = await new Promise((resolve, reject) => {
        const probe = net.createConnection(socketPath);
        let settled = false;
        const timer = setTimeout(() => {
            if (settled)
                return;
            settled = true;
            probe.destroy();
            reject(new Error("Timed out while checking the existing Equinox Browser socket."));
        }, probeTimeoutMs);
        timer.unref?.();
        const finish = (callback) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            callback();
        };
        probe.once("connect", () => finish(() => {
            probe.destroy();
            resolve(true);
        }));
        probe.once("error", (error) => finish(() => {
            if (error?.code === "ECONNREFUSED" || error?.code === "ENOENT") {
                resolve(false);
                return;
            }
            reject(error);
        }));
    });
    if (active) {
        throw new Error("Equinox Browser socket is already owned by another live bridge.");
    }
    await fs.rm(socketPath, { force: true });
}
function sameSocketIdentity(left, right) {
    return Boolean(left && right &&
        left.isSocket?.() && !left.isSymbolicLink?.() &&
        left.dev === right.dev && left.ino === right.ino);
}
export function createEquinoxBrowserBridge({ bridgeEndpoint = null, socketPath = EQUINOX_BROWSER_SOCKET_PATH, expectedExtensionIds = EQUINOX_BROWSER_EXTENSION_IDS, callTimeoutMs = 15_000, recordEvent = () => { }, handleExtensionRequest = null, identifyHostContext, maxTransportLineBytes = MAX_BRIDGE_LINE_BYTES, maxTransportWriteQueueBytes = MAX_BRIDGE_WRITE_QUEUE_BYTES, maxTransportWriteQueueMessages = MAX_BRIDGE_WRITE_QUEUE_MESSAGES, maxConnections = MAX_BRIDGE_CONNECTIONS, maxPendingCalls = MAX_BRIDGE_PENDING_CALLS, partialLineTimeoutMs = DEFAULT_PARTIAL_LINE_TIMEOUT_MS, } = {}) {
    const transportEndpoint = bridgeEndpoint ?? (socketPath
        ? Object.freeze({ kind: "unix", endpoint: socketPath, implemented: true })
        : null);
    if (transportEndpoint && !new Set(["unix", "named-pipe"]).has(transportEndpoint.kind)) {
        throw new Error("Equinox Browser IPC endpoint kind is unsupported.");
    }
    if (transportEndpoint && transportEndpoint.implemented !== true) {
        throw new Error(`Equinox Browser IPC endpoint ${transportEndpoint.kind} is not implemented.`);
    }
    let transportPath = transportEndpoint?.endpoint ?? null;
    let pipeSession = null;
    const canonicalSocketDirectoryOptions = transportEndpoint?.kind === "unix"
        ? canonicalBrowserSocketDirectoryOptions(transportPath)
        : null;
    let canonicalSocketDirectoryIdentity = null;
    let canonicalSocketDirectoryIdentityError = null;
    if (canonicalSocketDirectoryOptions) {
        try {
            canonicalSocketDirectoryIdentity = socketDirectoryIdentity(lstatSync(path.dirname(transportPath)));
        }
        catch (error) {
            if (error?.code !== "ENOENT")
                canonicalSocketDirectoryIdentityError = error;
        }
    }
    async function verifyCanonicalSocketDirectoryIdentity() {
        if (canonicalSocketDirectoryIdentityError)
            throw canonicalSocketDirectoryIdentityError;
        const directory = path.dirname(transportPath);
        const current = await fs.lstat(directory).catch((error) => {
            if (error?.code === "ENOENT")
                return null;
            throw error;
        });
        if (!current || !current.isDirectory() || current.isSymbolicLink()) {
            throw new Error("Equinox Browser socket directory is not a normal directory.");
        }
        if (canonicalSocketDirectoryIdentity) {
            if (!sameSocketDirectoryIdentity(current, canonicalSocketDirectoryIdentity)) {
                throw new Error("Equinox Browser socket directory identity changed before socket preparation.");
            }
            return;
        }
        canonicalSocketDirectoryIdentity = socketDirectoryIdentity(current);
    }
    let server = null;
    let startedAt = null;
    let nextCommandId = 1;
    let pairingExpectation = null;
    let ownedSocketIdentity = null;
    const pending = new Map();
    const connections = new Set();
    const contexts = new Map();
    const acceptedExtensionIds = [...new Set(expectedExtensionIds)];
    if (acceptedExtensionIds.length < 1 || acceptedExtensionIds.some((id) => !/^[a-p]{32}$/.test(id))) {
        throw new Error("Equinox Browser expected extension ids are invalid");
    }
    if (handleExtensionRequest != null && typeof handleExtensionRequest !== "function") {
        throw new Error("Equinox Browser extension request handler is invalid");
    }
    if (!Number.isInteger(maxConnections) || maxConnections < 1 || maxConnections > 64) {
        throw new Error("Equinox Browser connection budget is invalid");
    }
    if (!Number.isInteger(maxPendingCalls) || maxPendingCalls < 1 || maxPendingCalls > 4096) {
        throw new Error("Equinox Browser pending-call budget is invalid");
    }
    if (!Number.isInteger(partialLineTimeoutMs) || partialLineTimeoutMs < 100 || partialLineTimeoutMs > 60_000) {
        throw new Error("Equinox Browser partial-line timeout is invalid");
    }
    const expectedExtensionIdSet = new Set(acceptedExtensionIds);
    const expectedOrigins = acceptedExtensionIds.map((id) => `chrome-extension://${id}/`);
    const expectedOriginSet = new Set(expectedOrigins);
    const expectedExtensionId = acceptedExtensionIds[0];
    const expectedOrigin = expectedOrigins[0];
    function emit(type, data = {}) {
        try {
            const pendingEvent = recordEvent({
                component: "equinox-browser",
                type,
                at: nowIso(),
                ...data,
            });
            if (pendingEvent && typeof pendingEvent.catch === "function") {
                void pendingEvent.catch(() => { });
            }
        }
        catch {
            // Observability must never break browser control.
        }
    }
    function pairingSnapshot() {
        if (!pairingExpectation)
            return null;
        if (Date.now() >= pairingExpectation.expiresAtMs) {
            pairingExpectation = null;
            return null;
        }
        return {
            context: pairingExpectation.context,
            startedAt: pairingExpectation.startedAt,
            expiresAt: new Date(pairingExpectation.expiresAtMs).toISOString(),
        };
    }
    function consumePairingExpectation() {
        const current = pairingSnapshot();
        if (!current)
            return null;
        pairingExpectation = null;
        return current.context;
    }
    function flushStateWrites(state) {
        if (!state || state.closed || state.writeBlocked || state.socket.destroyed)
            return;
        while (state.writeQueue.length > 0) {
            const queued = state.writeQueue.shift();
            state.writeQueueBytes -= queued.length;
            if (!state.socket.write(queued)) {
                state.writeBlocked = true;
                break;
            }
        }
    }
    function writeLine(state, message) {
        if (!state || state.closed || !state.socket || state.socket.destroyed)
            return false;
        const line = Buffer.from(`${JSON.stringify(message)}\n`, "utf8");
        if (line.length > maxTransportLineBytes) {
            clearConnection(state, "native host outbound line exceeded transport budget");
            return false;
        }
        if (state.writeBlocked || state.writeQueue.length > 0) {
            if (state.writeQueue.length >= maxTransportWriteQueueMessages ||
                state.writeQueueBytes + line.length > maxTransportWriteQueueBytes) {
                clearConnection(state, "native host outbound queue exceeded transport budget");
                return false;
            }
            state.writeQueue.push(line);
            state.writeQueueBytes += line.length;
            return true;
        }
        if (!state.socket.write(line))
            state.writeBlocked = true;
        return true;
    }
    function rejectPendingForState(state, reason) {
        for (const [id, waiter] of pending.entries()) {
            if (waiter.state !== state)
                continue;
            clearTimeout(waiter.timer);
            pending.delete(id);
            waiter.reject(new Error(reason));
        }
    }
    function clearPartialLineTimer(state) {
        if (!state?.partialLineTimer)
            return;
        clearTimeout(state.partialLineTimer);
        state.partialLineTimer = null;
    }
    function armPartialLineTimer(state) {
        if (!state || state.closed || state.lineBytes === 0)
            return;
        clearPartialLineTimer(state);
        state.partialLineTimer = setTimeout(() => {
            state.partialLineTimer = null;
            clearConnection(state, "native host partial line timed out");
        }, partialLineTimeoutMs);
        state.partialLineTimer.unref?.();
    }
    function clearConnection(state, reason = "native host disconnected", { destroy = true } = {}) {
        if (!state || state.closed)
            return;
        clearPartialLineTimer(state);
        if (state.authTimer)
            clearTimeout(state.authTimer);
        state.authTimer = null;
        state.authChallenge = null;
        state.closed = true;
        connections.delete(state);
        if (state.context && contexts.get(state.context) === state)
            contexts.delete(state.context);
        rejectPendingForState(state, reason);
        if (destroy && state.socket && !state.socket.destroyed) {
            state.socket.removeAllListeners();
            // A pending transport error may arrive after the close is requested.
            state.socket.on("error", () => { });
            state.socket.destroy();
        }
        emit("disconnected", {
            reason,
            context: state.context ?? null,
            instanceId: state.instanceId ?? null,
        });
    }
    function rejectWaiter(key, waiter, reason) {
        pending.delete(key);
        clearTimeout(waiter.timer);
        waiter.reject(new Error(reason));
    }
    function snapshotState(state) {
        if (!state || state.closed) {
            return {
                ready: false,
                connectedAt: null,
                host: null,
                extension: null,
            };
        }
        return {
            ready: Boolean(state.hostInfo && state.extensionInfo),
            connectedAt: state.connectedAt,
            host: state.hostInfo,
            extension: state.extensionInfo,
        };
    }
    function snapshotContext(context) {
        const normalized = normalizeBrowserContext(context);
        return {
            context: normalized,
            ...snapshotState(contexts.get(normalized) ?? null),
        };
    }
    function contextIsReady(context) {
        const state = contexts.get(normalizeBrowserContext(context));
        return Boolean(state && !state.closed && state.hostInfo && state.extensionInfo);
    }
    function assertContextAvailable(context) {
        const normalized = normalizeBrowserContext(context);
        const state = contexts.get(normalized);
        if (!state || state.closed || !state.hostInfo || !state.extensionInfo || state.socket.destroyed) {
            throw new Error(normalized === "agent"
                ? "Equinox Agent Browser bağlı değil. Control Center'dan Agent Browser'ı açıp Equinox Browser uzantısını bu izole profile kurun."
                : "Equinox Browser kullanıcı profili bağlı değil. Chrome uzantısının yüklü ve Native Messaging host'un kayıtlı olduğundan emin olun.");
        }
        return state;
    }
    async function callOnState(state, method, args = {}, { timeoutMs = callTimeoutMs } = {}) {
        if (!state || state.closed || !state.socket || state.socket.destroyed) {
            throw new Error("Equinox Browser native host bağlı değil.");
        }
        if (pending.size >= maxPendingCalls) {
            throw new Error("Equinox Browser pending command budget exceeded.");
        }
        const id = String(nextCommandId++);
        const command = {
            type: "command",
            id,
            method,
            args: args ?? {},
        };
        return await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`Equinox Browser command timed out: ${method}`));
            }, timeoutMs);
            pending.set(id, { resolve, reject, timer, method, stream: null, state });
            try {
                if (!writeLine(state, { type: "host.send", message: command })) {
                    throw new Error("Equinox Browser native host transport is unavailable.");
                }
            }
            catch (error) {
                pending.delete(id);
                clearTimeout(timer);
                reject(error);
            }
        });
    }
    function persistAssignedContext(state, context) {
        if (!state.instanceId)
            return;
        void callOnState(state, "context.set", { context }, { timeoutMs: 5_000 })
            .then(() => emit("context_persisted", { context, instanceId: state.instanceId }))
            .catch((error) => emit("context_persist_failed", {
            context,
            instanceId: state.instanceId,
            message: errorMessage(error),
        }));
    }
    function assignContext(state, reportedContext, verified) {
        const normalizedReported = normalizeBrowserContext(reportedContext, { allowUnassigned: true });
        const context = verified;
        const shouldPersist = Boolean(state.instanceId) && normalizedReported !== verified;
        if (context === "agent" && !state.instanceId)
            throw new Error("Agent Browser pairing requires per-profile instance identity");
        if (context === "user" && normalizedReported === "unassigned" && contexts.has("user") && contexts.get("user")?.instanceId !== state.instanceId)
            return null;
        const existing = contexts.get(context);
        if (existing && existing !== state) {
            if (state.instanceId && existing.instanceId === state.instanceId) {
                clearConnection(existing, `Equinox Browser ${context} context reconnected`);
            }
            else {
                throw new Error(`Equinox Browser context is already connected: ${context}`);
            }
        }
        // A previously paired profile reports its persisted Agent context directly.
        // Consume the pending launch expectation just as for an unassigned profile.
        if (pairingSnapshot()?.context === context)
            consumePairingExpectation();
        state.context = context;
        contexts.set(context, state);
        if (shouldPersist)
            persistAssignedContext(state, context);
        return context;
    }
    function sendExtensionResponse(state, id, { ok, result = null, error = null }) {
        if (!state?.socket || state.closed || state.socket.destroyed)
            return;
        writeLine(state, {
            type: "host.send",
            message: ok
                ? { type: "extension.response", id, ok: true, result }
                : { type: "extension.response", id, ok: false, error: { message: String(error || "Equinox Local request failed").slice(0, 500) } },
        });
    }
    async function dispatchExtensionRequest(state, message) {
        const id = typeof message?.id === "string" || typeof message?.id === "number"
            ? String(message.id)
            : null;
        if (!id || id.length > 128)
            return;
        try {
            if (!state.hostInfo || !state.extensionInfo || !state.context) {
                throw new Error("Equinox Browser context is not ready for Local actions.");
            }
            const method = typeof message.method === "string" ? message.method : "";
            if (!/^[a-z0-9._-]{1,80}$/u.test(method)) {
                throw new Error("Equinox Local action name is invalid.");
            }
            const args = message.args ?? {};
            if (!args || typeof args !== "object" || Array.isArray(args)) {
                throw new Error("Equinox Local action arguments must be an object.");
            }
            if (typeof handleExtensionRequest !== "function") {
                throw new Error("Equinox Local does not expose extension-initiated actions in this runtime.");
            }
            const result = await handleExtensionRequest({
                context: state.context,
                connectionId: state.id,
                instanceId: state.instanceId,
                method,
                args,
            });
            sendExtensionResponse(state, id, { ok: true, result: result ?? null });
            emit("extension_request", { context: state.context, method, ok: true });
        }
        catch (error) {
            const messageText = errorMessage(error);
            sendExtensionResponse(state, id, { ok: false, error: messageText });
            emit("extension_request", { context: state.context ?? null, method: message?.method ?? null, ok: false, message: messageText.slice(0, 500) });
        }
    }
    async function handleExtensionMessage(state, message) {
        if (message?.type === "extension.hello") {
            if (!expectedExtensionIdSet.has(message.extensionId)) {
                clearConnection(state, `Unexpected extension id: ${message.extensionId || "unknown"}`);
                return;
            }
            if (!state.hostInfo || state.hostInfo.extensionId !== message.extensionId) {
                clearConnection(state, `Extension id does not match native host origin: ${message.extensionId || "unknown"}`);
                return;
            }
            if (state.identifying || state.extensionInfo)
                return;
            state.identifying = true;
            try {
                state.instanceId = normalizeInstanceId(message.instanceId);
                const reportedContext = message.browserContext ?? "unassigned";
                const verified = identifyHostContext ? await identifyHostContext(state.hostInfo.pid) : "user";
                if (state.closed)
                    return;
                const assignedContext = assignContext(state, reportedContext, verified);
                state.id = randomUUID();
                state.extensionInfo = {
                    extensionId: message.extensionId,
                    extensionVersion: message.extensionVersion ?? null,
                    protocolVersion: message.protocolVersion ?? null,
                    capabilities: Array.isArray(message.capabilities) ? message.capabilities : [],
                    capabilityVersions: message.capabilityVersions && typeof message.capabilityVersions === "object" ? message.capabilityVersions : {},
                    lastNativeDisconnectError: message.lastNativeDisconnectError ?? null,
                    instanceId: state.instanceId,
                    browserContext: assignedContext,
                    connectedAt: nowIso(),
                };
                state.connectedAt = nowIso();
                if (!assignedContext) {
                    emit("extension_unassigned", {
                        extensionVersion: state.extensionInfo.extensionVersion,
                        instanceId: state.instanceId,
                    });
                    return;
                }
                emit("extension_ready", {
                    context: assignedContext,
                    instanceId: state.instanceId,
                    extensionVersion: state.extensionInfo.extensionVersion,
                    lastNativeDisconnectError: state.extensionInfo.lastNativeDisconnectError,
                });
            }
            catch (error) {
                clearConnection(state, errorMessage(error));
            }
            return;
        }
        if (message?.type === "extension.request") {
            void dispatchExtensionRequest(state, message);
            return;
        }
        if (message?.type === "response.chunk" && message.id != null) {
            const key = String(message.id);
            const waiter = pending.get(key);
            if (!waiter || waiter.state !== state)
                return;
            const field = message.field;
            const index = Number(message.index);
            const total = Number(message.total);
            const data = message.data;
            if (field !== "data" ||
                !Number.isInteger(index) ||
                !Number.isInteger(total) ||
                total < 1 ||
                total > MAX_STREAM_CHUNKS ||
                index < 0 ||
                index >= total ||
                typeof data !== "string") {
                rejectWaiter(key, waiter, "Equinox Browser streamed response metadata is invalid");
                return;
            }
            if (!waiter.stream) {
                waiter.stream = { field, total, chunks: new Array(total), receivedChars: 0 };
            }
            if (waiter.stream.field !== field || waiter.stream.total !== total) {
                rejectWaiter(key, waiter, "Equinox Browser streamed response changed shape mid-transfer");
                return;
            }
            if (waiter.stream.chunks[index] != null) {
                rejectWaiter(key, waiter, "Equinox Browser streamed response repeated a chunk");
                return;
            }
            waiter.stream.receivedChars += data.length;
            if (waiter.stream.receivedChars > MAX_STREAMED_RESPONSE_CHARS) {
                rejectWaiter(key, waiter, "Equinox Browser streamed response exceeded the safety limit");
                return;
            }
            waiter.stream.chunks[index] = data;
            return;
        }
        if (message?.type !== "response" || message.id == null)
            return;
        const key = String(message.id);
        const waiter = pending.get(key);
        if (!waiter || waiter.state !== state)
            return;
        pending.delete(key);
        clearTimeout(waiter.timer);
        if (message.ok) {
            let result = message.result ?? null;
            const descriptor = result?.streamed;
            if (descriptor) {
                const stream = waiter.stream;
                if (!stream ||
                    descriptor.field !== stream.field ||
                    descriptor.chunks !== stream.total ||
                    stream.chunks.some((chunk) => typeof chunk !== "string")) {
                    waiter.reject(new Error("Equinox Browser streamed response is incomplete"));
                    return;
                }
                const { streamed: _streamed, ...metadata } = result;
                result = { ...metadata, [stream.field]: stream.chunks.join("") };
            }
            else if (waiter.stream) {
                waiter.reject(new Error("Equinox Browser streamed response ended without a descriptor"));
                return;
            }
            waiter.resolve(result);
        }
        else
            waiter.reject(new Error(message.error?.message || message.error || "Browser command failed"));
    }
    const maxUnauthenticatedConnections = Math.min(4, maxConnections);
    function handleHostLine(state, line) {
        if (!line.trim())
            return;
        let message;
        try {
            message = JSON.parse(line);
        }
        catch {
            clearConnection(state, "Native host sent invalid JSON");
            return;
        }
        if (pipeSession && !state.authenticated) {
            if (message?.type === "host.challenge" && !state.authChallenge && isBrowserPipeNonce(message.client)) {
                const challenge = { client: message.client, server: browserPipeNonce() };
                state.authChallenge = challenge;
                state.socket.write(JSON.stringify({ type: "host.challenge.reply", ...challenge, proof: browserPipeProof(pipeSession.secret, "server", challenge.client, challenge.server) }) + "\n");
                return;
            }
            const challenge = state.authChallenge;
            if (message?.type !== "host.hello" || !challenge || !matchesBrowserPipeProof(message.proof, browserPipeProof(pipeSession.secret, "client", challenge.client, challenge.server))) {
                clearConnection(state, "Native host session authentication failed");
                return;
            }
            // Unauthenticated handshakes have a separate small budget. They
            // cannot consume the slots reserved for authenticated native hosts.
            if ([...connections].filter(connection => connection.authenticated).length >= maxConnections) {
                clearConnection(state, "Authenticated native host connection budget exceeded");
                return;
            }
            state.authenticated = true;
            state.authChallenge = null;
            if (state.authTimer)
                clearTimeout(state.authTimer);
            state.authTimer = null;
        }
        if (message?.type === "host.hello") {
            if (state.hostInfo || !expectedOriginSet.has(message.origin)) {
                clearConnection(state, `Unexpected native host origin: ${message.origin || "unknown"}`);
                return;
            }
            const matchedExtensionId = acceptedExtensionIds.find((id) => message.origin === `chrome-extension://${id}/`);
            state.hostInfo = {
                origin: message.origin,
                extensionId: matchedExtensionId,
                pid: message.pid ?? null,
                version: message.version ?? null,
            };
            state.connectedAt = nowIso();
            if (pipeSession)
                state.socket.write(JSON.stringify({ type: "host.authenticated" }) + "\n");
            emit("host_connected", { pid: state.hostInfo.pid });
            return;
        }
        if (message?.type === "extension.message") {
            void handleExtensionMessage(state, message.message).catch(error => clearConnection(state, errorMessage(error)));
        }
    }
    function attachHost(socket) {
        const connectionBudgetExceeded = pipeSession
            ? connections.size >= maxConnections + maxUnauthenticatedConnections ||
                [...connections].filter(connection => !connection.authenticated).length >= maxUnauthenticatedConnections
            : connections.size >= maxConnections;
        if (connectionBudgetExceeded) {
            socket.destroy();
            emit("connection_rejected", { reason: "connection budget exceeded" });
            return;
        }
        const state = {
            socket,
            id: null,
            lineChunks: [],
            lineBytes: 0,
            partialLineTimer: null,
            hostInfo: null,
            authTimer: null, authChallenge: null, authenticated: !pipeSession,
            extensionInfo: null,
            connectedAt: null,
            instanceId: null,
            context: null,
            identifying: false,
            writeQueue: [],
            writeQueueBytes: 0,
            writeBlocked: false,
            closed: false,
        };
        connections.add(state);
        if (pipeSession) {
            state.authTimer = setTimeout(() => clearConnection(state, "Native host authentication timed out"), 5000);
            state.authTimer.unref?.();
        }
        socket.on("data", (chunk) => {
            const buffer = Buffer.from(chunk);
            let offset = 0;
            while (offset < buffer.length && !state.closed) {
                const newline = buffer.indexOf(0x0a, offset);
                const end = newline < 0 ? buffer.length : newline;
                const piece = buffer.subarray(offset, end);
                if (state.lineBytes + piece.length > (state.authenticated ? maxTransportLineBytes : 2048)) {
                    clearConnection(state, "native host inbound line exceeded transport budget");
                    return;
                }
                if (piece.length > 0) {
                    state.lineChunks.push(piece);
                    state.lineBytes += piece.length;
                }
                if (newline < 0) {
                    armPartialLineTimer(state);
                    break;
                }
                clearPartialLineTimer(state);
                const line = state.lineChunks.length === 0
                    ? ""
                    : Buffer.concat(state.lineChunks, state.lineBytes).toString("utf8");
                state.lineChunks = [];
                state.lineBytes = 0;
                handleHostLine(state, line);
                offset = newline + 1;
            }
        });
        socket.on("drain", () => {
            if (state.closed)
                return;
            state.writeBlocked = false;
            flushStateWrites(state);
        });
        socket.on("error", (error) => {
            emit("host_error", {
                context: state.context ?? null,
                instanceId: state.instanceId ?? null,
                message: errorMessage(error),
            });
        });
        socket.on("close", () => {
            clearConnection(state, "native host disconnected", { destroy: false });
        });
    }
    async function start() {
        if (server)
            return snapshot();
        if (!transportPath) {
            throw new Error("Equinox Browser local IPC transport is not implemented on this platform yet.");
        }
        if (transportEndpoint.kind === "unix") {
            if (canonicalSocketDirectoryOptions) {
                if (canonicalSocketDirectoryIdentity || canonicalSocketDirectoryIdentityError) {
                    await verifyCanonicalSocketDirectoryIdentity();
                }
                await prepareEquinoxBrowserSocketDirectory(canonicalSocketDirectoryOptions);
                await verifyCanonicalSocketDirectoryIdentity();
            }
            else {
                await fs.mkdir(path.dirname(transportPath), { recursive: true });
            }
            await prepareBridgeSocketPath(transportPath);
        }
        if (transportEndpoint.kind === "named-pipe") {
            pipeSession = createBrowserPipeSession(transportEndpoint.endpoint);
            transportPath = pipeSession.endpoint;
        }
        server = net.createServer(attachHost);
        const activeServer = server;
        try {
            await new Promise((resolve, reject) => {
                activeServer.once("error", reject);
                activeServer.listen(transportPath, resolve);
            });
            if (transportEndpoint.kind === "unix") {
                await fs.chmod(transportPath, 0o600);
                const socketStat = await fs.lstat(transportPath);
                if (!socketStat.isSocket() || socketStat.isSymbolicLink()) {
                    throw new Error("Equinox Browser bridge did not create a safe Unix socket.");
                }
                ownedSocketIdentity = { dev: socketStat.dev, ino: socketStat.ino };
            }
            else if (pipeSession)
                await publishBrowserPipeSession(transportEndpoint.endpoint, pipeSession);
        }
        catch (error) {
            const failedServer = server;
            server = null;
            for (const state of [...connections])
                clearConnection(state, "Browser IPC startup failed");
            if (pipeSession) {
                await removeBrowserPipeSession(transportEndpoint.endpoint, pipeSession);
                pipeSession = null;
                transportPath = transportEndpoint.endpoint;
            }
            await new Promise((resolve) => failedServer.close(() => resolve())).catch(() => { });
            throw error;
        }
        startedAt = nowIso();
        emit("started", { socketPath: transportPath, transportKind: transportEndpoint.kind });
        return snapshot();
    }
    async function close() {
        for (const state of [...connections]) {
            clearConnection(state, "Equinox Browser bridge closed");
        }
        for (const waiter of pending.values()) {
            clearTimeout(waiter.timer);
            waiter.reject(new Error("Equinox Browser bridge closed"));
        }
        pending.clear();
        contexts.clear();
        pairingExpectation = null;
        if (server) {
            const closingServer = server;
            server = null;
            await new Promise((resolve) => closingServer.close(() => resolve()));
        }
        if (ownedSocketIdentity) {
            const current = await fs.lstat(transportPath).catch((error) => {
                if (error?.code === "ENOENT")
                    return null;
                throw error;
            });
            if (sameSocketIdentity(current, ownedSocketIdentity)) {
                await fs.rm(transportPath, { force: true });
            }
            ownedSocketIdentity = null;
        }
        if (pipeSession) {
            await removeBrowserPipeSession(transportEndpoint.endpoint, pipeSession);
            pipeSession = null;
            transportPath = transportEndpoint.endpoint;
        }
        emit("closed");
    }
    function snapshot() {
        const user = snapshotContext("user");
        const agent = snapshotContext("agent");
        const unassigned = [...connections]
            .filter((state) => !state.closed && !state.context)
            .map((state) => ({
            connectedAt: state.connectedAt,
            host: state.hostInfo,
            extension: state.extensionInfo,
        }));
        return {
            active: Boolean(server),
            ready: user.ready,
            socketPath: transportPath,
            transportKind: transportEndpoint?.kind ?? null,
            expectedExtensionId,
            expectedExtensionIds: acceptedExtensionIds,
            expectedOrigin,
            expectedOrigins,
            startedAt,
            connectedAt: user.connectedAt,
            host: user.host,
            extension: user.extension,
            pendingCount: pending.size,
            connectionCount: connections.size,
            contexts: { agent, user },
            unassigned,
            pairing: pairingSnapshot(),
        };
    }
    async function waitUntilReady(timeoutMs = 8_000, { context = DEFAULT_EQUINOX_BROWSER_CONTEXT } = {}) {
        const normalized = normalizeBrowserContext(context);
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            if (contextIsReady(normalized)) {
                const selected = snapshotContext(normalized);
                return {
                    ...snapshot(),
                    context: normalized,
                    ready: selected.ready,
                    connectedAt: selected.connectedAt,
                    host: selected.host,
                    extension: selected.extension,
                };
            }
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assertContextAvailable(normalized);
    }
    async function call(method, args = {}, { timeoutMs = callTimeoutMs, context = DEFAULT_EQUINOX_BROWSER_CONTEXT, expectedConnectionId, retryRead = false, } = {}) {
        const normalized = normalizeBrowserContext(context);
        if (expectedConnectionId !== undefined) {
            const state = contexts.get(normalized);
            if (!state || state.id !== expectedConnectionId || !contextIsReady(normalized)) {
                const error = new Error("Browser connection changed. Review settings before applying changes.");
                error.statusCode = 409;
                throw error;
            }
            return await callOnState(state, method, args, { timeoutMs });
        }
        if (!contextIsReady(normalized)) {
            await waitUntilReady(Math.min(timeoutMs, 8_000), { context: normalized });
        }
        const state = assertContextAvailable(normalized);
        try {
            return await callOnState(state, method, args, { timeoutMs });
        }
        catch (error) {
            // Only the explicitly opted-in, parameterless tab-list read may be
            // retried. Never reconnect, resolve another target or replay a mutation.
            if (!retryRead || method !== "tabs.list" || Object.keys(args).length !== 0 ||
                !(error instanceof Error) || error.message !== "Equinox Browser command timed out: tabs.list" ||
                contexts.get(normalized) !== state || !contextIsReady(normalized))
                throw error;
            const result = await callOnState(state, method, args, { timeoutMs: Math.min(timeoutMs, 1500) });
            emit("read_recovered", { context: normalized, method, attempts: 2 });
            return result;
        }
    }
    function expectContext(context, { timeoutMs = DEFAULT_PAIRING_TIMEOUT_MS } = {}) {
        const normalized = normalizeBrowserContext(context);
        if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > DEFAULT_PAIRING_TIMEOUT_MS) {
            throw new Error("Equinox Browser pairing timeout is invalid");
        }
        pairingExpectation = {
            context: normalized,
            startedAt: nowIso(),
            expiresAtMs: Date.now() + timeoutMs,
        };
        emit("context_pairing_started", { context: normalized, timeoutMs });
        return pairingSnapshot();
    }
    function cancelExpectedContext() {
        const previous = pairingSnapshot();
        pairingExpectation = null;
        if (previous)
            emit("context_pairing_cancelled", { context: previous.context });
        return previous;
    }
    return {
        start,
        close,
        call,
        snapshot,
        snapshotContext,
        waitUntilReady,
        expectContext,
        cancelExpectedContext,
        readyFor: contextIsReady,
        settingsConnectionId: (context) => contextIsReady(context) ? contexts.get(context)?.id ?? null : null,
        get ready() {
            return contextIsReady(DEFAULT_EQUINOX_BROWSER_CONTEXT);
        },
        get socketPath() {
            return transportPath;
        },
    };
}
