import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { prepareEquinoxBrowserSocketDirectory } from "./equinox-browser-socket.js";
import { verifyWindowsPrivateStateAcl, inspectPrivateStatePath, protectWindowsPrivateStatePath } from "./equinox-local-private-state.js";
const MAX_REQUEST_BYTES = 256 * 1024 * 2 + 4096; // double-escaped desktop JSON envelope; decoded body remains 256 KiB
const MAX_LEGACY_CLI_REQUEST_BYTES = 128 * 1024;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const TASK_ID = /^task-[a-z0-9-]{6,80}$/u;
const OPERATION = /^[a-z][a-z0-9_.-]{0,159}$/u;
function requiredString(value, label, max = 4096) {
    if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\0"))
        throw new Error(`${label} is invalid.`);
    return value;
}
function taskId(input) {
    const id = requiredString(input.task, "task", 90);
    if (!TASK_ID.test(id))
        throw new Error("Expected an exact Task Capsule id.");
    return id;
}
function parseJsonText(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) || typeof value.text !== "string")
        return value;
    let parsed;
    try {
        parsed = JSON.parse(value.text);
    }
    catch {
        return value;
    }
    if (!parsed || typeof parsed !== "object")
        return value;
    return Object.keys(value).length === 1 ? parsed : { ...value, text: parsed };
}
function unpack(result) {
    if (!result || typeof result !== "object" || !Array.isArray(result.content))
        return parseJsonText(result);
    if (result.isError)
        throw new Error(result.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") || "Capability failed.");
    if (result.structuredContent !== undefined)
        return parseJsonText(result.structuredContent);
    if (result.content.length === 1 && result.content[0]?.type === "text") {
        const text = result.content[0].text;
        if (typeof text === "string") {
            try {
                return JSON.parse(text);
            }
            catch {
                return text;
            }
        }
    }
    return result;
}
export function createEquinoxLocalCliBridge({ stateRoot, platform = process.platform, namespace = null, registry, desktop, tasks, chat, control, assertMutationAllowed, nativeChatExchange, nativeWorkerExchange }) {
    const discoveryPath = path.join(stateRoot, "cli-ipc.json");
    let server = null;
    let socketPath = null;
    let session = null;
    const inflight = new Set();
    const connections = new Set();
    async function summary() {
        const base = registry.summary();
        let extra;
        try {
            const catalog = await desktop.catalog();
            extra = { domain: "desktop", label: catalog.label || "Desktop", count: catalog.count || 0, callTool: "desktop_call" };
        }
        catch {
            extra = { domain: "desktop", label: "Desktop", count: 0, callTool: "desktop_call", available: false };
        }
        return { ...base, operationCount: (base.operationCount || 0) + Number(extra.count || 0), domains: [...(base.domains || []), extra] };
    }
    async function dispatch(input) {
        const action = requiredString(input.action, "action", 64);
        if (action === "status")
            return { connected: true, protocol: 1, capabilities: await summary() };
        if (action === "native-chat.exchange") {
            if (!nativeChatExchange || Object.keys(input).some(key => !["token", "action", "exchange"].includes(key)))
                throw new Error("Unsupported native Chat exchange.");
            return { status: 200, body: { ok: true, ...nativeChatExchange(input.exchange) } };
        }
        if (action === "native-worker.exchange") {
            if (!nativeWorkerExchange || Object.keys(input).some(key => !["token", "action", "exchange"].includes(key)))
                throw new Error("Unsupported native worker exchange.");
            return { status: 200, body: { ok: true, ...await nativeWorkerExchange(input.exchange) } };
        }
        if (action === "task.return") {
            // Private current-user socket only. The renderer never provides or
            // receives a conversation URL or a browser target to substitute.
            if (Object.keys(input).some(key => !["token", "action", "taskId", "checkpointRevision"].includes(key)) ||
                !Number.isSafeInteger(input.checkpointRevision))
                throw new Error("Invalid task return request.");
            const task = await tasks.readInternal(taskId({ task: input.taskId }));
            if (task.status !== "active" || task.checkpointRevision !== input.checkpointRevision)
                throw new Error("The task checkpoint changed. Refresh before returning.");
            const binding = task.chatBinding;
            if (!binding)
                throw new Error("This task has no verified conversation.");
            if (task.freshResume?.status === "creating" || task.continuation?.status === "delivering")
                throw new Error("A conversation transition is in progress.");
            if (binding.browserContext === "native")
                return { status: 200, body: { ok: true, context: "native", canonicalUrl: binding.canonicalUrl, conversationId: binding.conversationId, ...(task.worker ? { worker: true, reviewer: task.worker.reviewer === true, binding } : {}) } };
            if (binding.browserContext !== "agent" && binding.browserContext !== "user")
                throw new Error("Unsupported conversation context.");
            await chat.focusBinding(binding);
            return { status: 200, body: { ok: true, context: binding.browserContext } };
        }
        if (action === "control.request") {
            // A private CLI socket token is required by the framing server before
            // dispatch. Only the existing bounded Control Center operation set is
            // accepted inside the shared Control API, not arbitrary HTTP requests.
            if (Object.keys(input).some(key => !["token", "action", "method", "path", "body", "backgroundRefresh"].includes(key))) {
                throw new Error("Unsupported desktop control request field.");
            }
            return control.executeDesktop({ method: input.method, path: input.path,
                ...(input.body === undefined ? {} : { body: input.body }),
                ...(input.backgroundRefresh === undefined ? {} : { backgroundRefresh: input.backgroundRefresh }) });
        }
        if (action === "tools.list") {
            if (input.domain === undefined)
                return summary();
            const domain = requiredString(input.domain, "domain", 32);
            return domain === "desktop" ? desktop.catalog() : registry.catalog(domain);
        }
        if (action === "tools.describe") {
            const domain = requiredString(input.domain, "domain", 32);
            const operation = requiredString(input.operation, "operation", 160);
            if (!OPERATION.test(operation))
                throw new Error("Invalid operation name.");
            return domain === "desktop" ? desktop.describe(operation) : registry.describe(domain, operation);
        }
        if (action === "tools.call") {
            const domain = requiredString(input.domain, "domain", 32);
            const operation = requiredString(input.operation, "operation", 160);
            if (!OPERATION.test(operation))
                throw new Error("Invalid operation name.");
            const args = input.args ?? {};
            if (!args || typeof args !== "object" || Array.isArray(args))
                throw new Error("Capability arguments must be a JSON object.");
            if (domain === "desktop") {
                if (!desktop.call && !desktop.invoke)
                    throw new Error("Desktop capability invocation is unavailable.");
                return unpack(await (desktop.call ? desktop.call(operation, args) : desktop.invoke(operation, args)));
            }
            return unpack(await registry.invoke(domain, operation, args));
        }
        if (action === "tasks.list")
            return tasks.list({ limit: Number.isInteger(input.limit) ? input.limit : 50, ...(input.status ? { status: input.status } : {}) });
        if (action === "tasks.read")
            return tasks.read(taskId(input));
        if (action === "tasks.delete") {
            assertMutationAllowed("cli_task_delete");
            return tasks.remove(taskId(input));
        }
        if (action === "tasks.create") {
            assertMutationAllowed("cli_task_create");
            const objective = requiredString(input.objective, "objective", 12 * 1024);
            const title = requiredString(input.title ?? objective.slice(0, 120), "title", 160);
            return tasks.checkpoint({ title, objective, completed: [], next: [], references: [] });
        }
        if (action === "chat.start") {
            assertMutationAllowed("cli_chat_start");
            const id = taskId(input);
            if (inflight.has(id))
                throw new Error("A CLI chat operation is in progress for this task.");
            inflight.add(id);
            try {
                const task = await tasks.readInternal(id);
                if (task.status !== "active" || task.chatBinding)
                    throw new Error("Task must be active and not already bound to ChatGPT.");
                // CLI chat creation is conversational by default. The Telegram Task
                // starter still executes the original objective unless explicitly
                // given a neutral initial message by this CLI surface.
                const initialMessage = input.runTask === true ? undefined
                    : `Equinox Local CLI chat for ${id} is connected. Reply only EQL_CLI_READY. Do not run the Task Capsule objective yet or invoke tools; wait for the next CLI message.`;
                const started = await chat.startTaskChat({ taskId: id, checkpointRevision: task.checkpointRevision, ...(initialMessage ? { initialMessage } : {}) });
                if (!started?.confirmed || !started.binding)
                    throw new Error("Chat creation was not confirmed; inspect the task before retrying.");
                const updated = await tasks.bindChat({ taskId: id, binding: started.binding });
                const receipt = { userEpoch: started.userEpoch, previousAssistantTurnKey: started.previousAssistantTurnKey };
                return { task: updated, receipt, initialTurn: receipt };
            }
            finally {
                inflight.delete(id);
            }
        }
        if (action === "chat.send") {
            assertMutationAllowed("cli_chat_send");
            const id = taskId(input);
            if (inflight.has(id))
                throw new Error("A CLI delivery is in progress for this task.");
            const task = await tasks.readInternal(id);
            if (task.status !== "active" || !task.chatBinding) {
                const error = new Error("An active task with a verified ChatGPT binding is required.");
                error.code = "CLI_CHAT_NOT_BOUND";
                throw error;
            }
            const agent = input.agent === undefined ? null : requiredString(input.agent, "agent", 80);
            const rawMessage = requiredString(input.message, "message", 3800);
            const message = agent ? `[Equinox Local CLI · Agent: ${agent}] ${rawMessage}` : rawMessage;
            const idempotency = input.requestId === undefined ? randomBytes(12).toString("hex") : requiredString(input.requestId, "requestId", 64);
            if (!/^[a-z0-9-]{8,64}$/u.test(idempotency))
                throw new Error("requestId must contain 8–64 lowercase alphanumeric/hyphen characters.");
            inflight.add(id);
            try {
                const delivered = await chat.deliverText({ taskId: id, checkpointRevision: task.checkpointRevision, binding: task.chatBinding, deliveryId: `tgb-${idempotency}`, text: message });
                return { taskId: id, ...delivered };
            }
            finally {
                inflight.delete(id);
            }
        }
        if (action === "chat.initial") {
            const task = await tasks.readInternal(taskId(input));
            if (!task.chatBinding)
                throw new Error("Task does not have a ChatGPT binding.");
            const state = await chat.inspectTurnIdentity({ binding: task.chatBinding });
            return { status: state.status, userEpoch: state.userEpoch, previousAssistantTurnKey: null };
        }
        if (action === "chat.read") {
            const task = await tasks.readInternal(taskId(input));
            if (!task.chatBinding)
                throw new Error("Task does not have a ChatGPT binding.");
            const userEpoch = requiredString(input.userEpoch, "userEpoch", 200);
            const previousAssistantTurnKey = input.previousAssistantTurnKey === null ? null : requiredString(input.previousAssistantTurnKey, "previousAssistantTurnKey", 200);
            return chat.readFinal({ binding: task.chatBinding, userEpoch, previousAssistantTurnKey });
        }
        throw new Error(`Unknown CLI action: ${action}`);
    }
    async function start() {
        if (server)
            throw new Error("CLI bridge is already started.");
        await fs.mkdir(stateRoot, { recursive: true, mode: 0o700 });
        if (platform === "win32") {
            const state = await inspectPrivateStatePath(stateRoot, { platform, type: "directory", verifyWindowsAcl: verifyWindowsPrivateStateAcl });
            if (!state.safe) {
                // Migrate existing inherited application-state ACLs once. The
                // native helper refuses reparse points and verifies the result.
                await protectWindowsPrivateStatePath({ target: stateRoot, type: "directory" });
            }
        }
        const token = randomBytes(32).toString("hex");
        const tokenBytes = Buffer.from(token, "hex");
        const endpoint = platform === "darwin"
            ? path.join(await prepareEquinoxBrowserSocketDirectory({ namespace }), "cli.sock")
            : `\\\\.\\pipe\\equinox-local-cli-${randomBytes(16).toString("hex")}`;
        if (platform !== "darwin" && platform !== "win32")
            throw new Error("Unsupported CLI bridge host platform.");
        if (platform === "darwin") {
            const stat = await fs.lstat(endpoint).catch((error) => error.code === "ENOENT" ? null : Promise.reject(error));
            if (stat) {
                if (!stat.isSocket() || stat.isSymbolicLink() || stat.uid !== process.getuid?.())
                    throw new Error("CLI socket is occupied by an unsafe entry.");
                const active = await new Promise((resolve) => {
                    const probe = net.connect(endpoint);
                    const timer = setTimeout(() => { probe.destroy(); resolve(false); }, 250);
                    probe.once("connect", () => { clearTimeout(timer); probe.destroy(); resolve(true); });
                    probe.once("error", () => { clearTimeout(timer); resolve(false); });
                });
                if (active)
                    throw new Error("Another CLI bridge is active.");
                await fs.unlink(endpoint);
            }
        }
        const instance = net.createServer((socket) => {
            connections.add(socket);
            socket.once("close", () => connections.delete(socket));
            socket.setTimeout(5_000, () => socket.destroy());
            const authDeadline = setTimeout(() => socket.destroy(), 5_000);
            authDeadline.unref?.();
            socket.once("close", () => clearTimeout(authDeadline));
            socket.setEncoding("utf8");
            let input = "";
            let handled = false;
            socket.on("data", (chunk) => {
                if (handled)
                    return;
                input += chunk;
                if (Buffer.byteLength(input) > MAX_REQUEST_BYTES) {
                    handled = true;
                    socket.destroy();
                    return;
                }
                const newline = input.indexOf("\n");
                if (newline < 0)
                    return;
                handled = true;
                void (async () => {
                    let response;
                    try {
                        const request = JSON.parse(input.slice(0, newline));
                        if (!request || typeof request !== "object" || Array.isArray(request) || typeof request.token !== "string" || !/^[a-f0-9]{64}$/u.test(request.token) || !timingSafeEqual(Buffer.from(request.token, "hex"), tokenBytes))
                            throw new Error("CLI request authentication failed.");
                        clearTimeout(authDeadline);
                        socket.setTimeout(150_000);
                        if (request.action !== "control.request" && Buffer.byteLength(input.slice(0, newline), "utf8") > MAX_LEGACY_CLI_REQUEST_BYTES) {
                            throw new Error("CLI request exceeds its original size limit.");
                        }
                        response = { ok: true, result: await dispatch(request) };
                    }
                    catch (error) {
                        const candidateTabId = error?.candidateTabId;
                        response = { ok: false, error: { code: typeof error?.code === "string" ? error.code : "CLI_ERROR", message: error instanceof Error ? error.message.slice(0, 800) : "CLI request failed.", ...(Number.isSafeInteger(candidateTabId) && candidateTabId > 0 ? { candidateTabId } : {}) } };
                    }
                    const data = JSON.stringify(response);
                    if (Buffer.byteLength(data) > MAX_RESPONSE_BYTES)
                        socket.end(JSON.stringify({ ok: false, error: { code: "RESPONSE_TOO_LARGE", message: "CLI response exceeds 8 MiB." } }) + "\n");
                    else
                        socket.end(data + "\n");
                })();
            });
            socket.on("error", () => { });
        });
        // Match the existing MCP ingress connection bound; ordinary polling
        // and independent tool calls stay concurrent.
        instance.maxConnections = 128;
        try {
            await new Promise((resolve, reject) => { instance.once("error", reject); instance.listen(endpoint, () => { instance.removeListener("error", reject); resolve(); }); });
            if (platform === "darwin")
                await fs.chmod(endpoint, 0o600);
            const tempPath = `${discoveryPath}.${randomBytes(8).toString("hex")}.tmp`;
            try {
                const handle = await fs.open(tempPath, "wx", 0o600);
                try {
                    // Protect the empty descriptor before writing a token; the private
                    // parent prevents substitution during protection and publication.
                    if (platform === "win32")
                        await protectWindowsPrivateStatePath({ target: tempPath, type: "file" });
                    await handle.writeFile(JSON.stringify({ version: 1, endpoint, token, pid: process.pid }) + "\n");
                }
                finally {
                    await handle.close();
                }
                await fs.rename(tempPath, discoveryPath);
            }
            finally {
                await fs.unlink(tempPath).catch(() => { });
            }
            socketPath = endpoint;
            session = token;
            server = instance;
        }
        catch (error) {
            await new Promise((resolve) => instance.close(() => resolve())).catch(() => { });
            throw error;
        }
    }
    async function close() {
        const instance = server;
        if (!instance)
            return;
        server = null;
        // Shutdown must not wait for a long-running CLI request. Its client
        // receives a disconnect and can recover with its recorded receipt.
        for (const connection of connections)
            connection.destroy();
        await new Promise((resolve) => instance.close(() => resolve()));
        const snapshot = await fs.readFile(discoveryPath, "utf8").catch(() => "");
        try {
            if (snapshot && JSON.parse(snapshot).token === session)
                await fs.unlink(discoveryPath);
        }
        catch { }
        if (socketPath && platform === "darwin")
            await fs.unlink(socketPath).catch(() => { });
        socketPath = null;
        session = null;
    }
    return Object.freeze({ start, close });
}
