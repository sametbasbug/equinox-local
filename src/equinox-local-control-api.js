import path from "node:path";
import { EQUINOX_LOCAL_CONFIG_ERROR_CODES } from "./equinox-local-config.js";
import { TASK_CAPSULE_ERROR_CODES } from "./task-capsule-store.js";
import { REPAIR_RECIPE_IDS } from "./repair-engine.js";
import { normalizeTurnBudgetSettings } from "./turn-budget-controller.js";
import { AUTHENTICATED_HTTP_LIMITS, validateAuthenticatedHttpProfileInput, } from "./authenticated-http-integration.js";
const MAX_REQUEST_BYTES = 256 * 1024;
const REPAIR_RECIPE_ID_SET = new Set(REPAIR_RECIPE_IDS);
// IPC auto-refresh is read-only. It must not increment interactive request
// counters, but it does not grant a broader action to the renderer.
const CONTROL_CENTER_BACKGROUND_REFRESH_PATHS = new Set([
    "/api/v1/health", "/api/v1/status", "/api/v1/activity", "/api/v1/tasks", "/api/v1/assistant-task", "/api/v1/workspace/terminals", "/api/v1/workspace/skills", "/api/v1/workspace/mcp-plugins", "/api/v1/workspace/connector-refresh",
    "/api/v1/onboarding", "/api/v1/doctor", "/api/v1/doctor/repairs",
    "/api/v1/integrations/peekaboo", "/api/v1/integrations/telegram",
    "/api/v1/files/import-settings", "/api/v1/integrations/telegram/pair",
    "/api/v1/integrations/http-profiles", "/api/v1/config", "/api/v1/update",
]);
function redactErrorMessage(value) {
    return String(value ?? "")
        .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+=*/giu, "Bearer [REDACTED]")
        .replace(/\b(authorization|token|secret|password|api[_-]?key|credential(?:token)?)\s*[:=]\s*[^\s,;]+/giu, "$1=[REDACTED]")
        .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)\b/gu, "[REDACTED_GITHUB_SECRET]")
        .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/gu, "[REDACTED_TELEGRAM_TOKEN]")
        .replace(/(?:\/Users\/|\/private\/var\/folders\/|\/var\/folders\/|\/tmp\/)[^\s"'`;,]*/gu, "[REDACTED_PATH]");
}
function safeErrorMessage(error) {
    const message = error instanceof Error ? error.message : String(error);
    return redactErrorMessage(message)
        .replace(/[\r\n\u0000-\u001f\u007f]+/gu, " ")
        .replace(/\s+/gu, " ")
        .trim()
        .slice(0, 1000);
}
function publicErrorMessage(error, statusCode) {
    if (statusCode === 500)
        return "Control Center request failed.";
    return safeErrorMessage(error);
}
function badRequest(message) {
    const error = new Error(message);
    error.statusCode = 400;
    return error;
}
function validateReplaceEnvelope(body) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw badRequest("Config güncelleme gövdesi JSON nesnesi olmalı.");
    }
    const keys = Object.keys(body);
    if (keys.some((key) => !["expectedRevision", "config"].includes(key))) {
        throw badRequest("Config güncelleme gövdesinde desteklenmeyen alan var.");
    }
    if (typeof body.expectedRevision !== "string" || !/^[a-f0-9]{64}$/u.test(body.expectedRevision)) {
        throw badRequest("expectedRevision 64 karakterlik SHA-256 olmalı.");
    }
    if (body.config === null || typeof body.config !== "object" || Array.isArray(body.config)) {
        throw badRequest("config JSON nesnesi olmalı.");
    }
    return body;
}
function validateBrowserSettings(body) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw badRequest("Browser settings body must be a JSON object.");
    }
    const keys = Object.keys(body);
    if (keys.some((key) => !["context", "expectedConnectionId", "enabled", "agentCursorEnabled", "agentCursorName"].includes(key)) ||
        !["enabled", "agentCursorEnabled", "agentCursorName"].some((key) => Object.hasOwn(body, key))) {
        throw badRequest("Browser settings body has no supported settings or contains an unsupported field.");
    }
    if (!["agent", "user"].includes(body.context)) {
        throw badRequest("Browser settings context must be agent or user.");
    }
    if (typeof body.expectedConnectionId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(body.expectedConnectionId)) {
        throw badRequest("Browser connection changed. Review settings before applying changes.");
    }
    if (Object.hasOwn(body, "enabled") && typeof body.enabled !== "boolean") {
        throw badRequest("enabled must be boolean.");
    }
    if (Object.hasOwn(body, "agentCursorEnabled") && typeof body.agentCursorEnabled !== "boolean") {
        throw badRequest("agentCursorEnabled must be boolean.");
    }
    if (Object.hasOwn(body, "agentCursorName")) {
        if (typeof body.agentCursorName !== "string" || body.agentCursorName.length > 64 || /[\u0000-\u001f\u007f]/u.test(body.agentCursorName)) {
            throw badRequest("agentCursorName must be bounded control-character-free text.");
        }
    }
    return body;
}
function validateEmptyObject(body, label) {
    if (body === null || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 0) {
        throw badRequest(`${label} body must be an empty JSON object.`);
    }
    return body;
}
function validateExactObject(body, allowedKeys, label) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw badRequest(`${label} body must be a JSON object.`);
    }
    if (Object.keys(body).some((key) => !allowedKeys.includes(key))) {
        throw badRequest(`${label} body contains an unsupported field.`);
    }
    return body;
}
function validateHttpProfileControlUpsert(body) {
    const value = validateExactObject(body, ["profile", "credential"], "Authenticated HTTP profile");
    if (value.profile === null || typeof value.profile !== "object" || Array.isArray(value.profile)) {
        throw badRequest("Authenticated HTTP profile metadata must be a JSON object.");
    }
    let profile;
    try {
        profile = validateAuthenticatedHttpProfileInput(value.profile);
    }
    catch (error) {
        throw badRequest(error instanceof Error ? error.message : String(error));
    }
    let credential;
    if (Object.hasOwn(value, "credential")) {
        if (typeof value.credential !== "string" ||
            /[\u0000-\u001f\u007f]/u.test(value.credential) ||
            Buffer.byteLength(value.credential, "utf8") > AUTHENTICATED_HTTP_LIMITS.maxCredentialBytes) {
            throw badRequest("Authenticated HTTP credential must be bounded control-character-free text.");
        }
        credential = value.credential;
    }
    return { profile, ...(credential !== undefined ? { credential } : {}) };
}
function validateTurnBudgetRequest(body) {
    const value = validateExactObject(body, ["enabled", "warningMinutes", "checkpointMinutes", "cutoffMinutes", "fallbackResetMinutes", "autoContinueMaxHops", "managedChatLimit", "workerLimit"], "Turn Budget settings");
    if (typeof value.enabled !== "boolean" || !Number.isInteger(value.cutoffMinutes))
        throw badRequest("Turn Budget enabled and integer cutoffMinutes are required.");
    try {
        return normalizeTurnBudgetSettings(value);
    }
    catch (error) {
        throw badRequest(error instanceof Error ? error.message : String(error));
    }
}
function validateHttpProfileManagementRequest(body) {
    const value = validateExactObject(body, ["enabled"], "Authenticated HTTP profile management");
    if (typeof value.enabled !== "boolean") {
        throw badRequest("Authenticated HTTP profile management enabled must be boolean.");
    }
    return { enabled: value.enabled };
}
function validateHttpProfileDeleteRequest(body) {
    const value = validateExactObject(body, ["profileId"], "Authenticated HTTP profile delete");
    if (typeof value.profileId !== "string" || !/^[a-z][a-z0-9._-]{0,63}$/u.test(value.profileId)) {
        throw badRequest("Authenticated HTTP profile id is invalid.");
    }
    return { profileId: value.profileId };
}
function validateHttpProfileTestRequest(body) {
    const value = validateExactObject(body, ["profileId", "method", "path", "query", "headers", "body", "timeoutMs"], "Authenticated HTTP profile test");
    if (typeof value.profileId !== "string" || !/^[a-z][a-z0-9._-]{0,63}$/u.test(value.profileId)) {
        throw badRequest("Authenticated HTTP profile id is invalid.");
    }
    if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(value.method)) {
        throw badRequest("Authenticated HTTP test method is invalid.");
    }
    if (typeof value.path !== "string" ||
        value.path.length < 1 ||
        value.path.length > AUTHENTICATED_HTTP_LIMITS.maxPathChars) {
        throw badRequest("Authenticated HTTP test path is invalid.");
    }
    if (value.query !== undefined && (value.query === null || typeof value.query !== "object" || Array.isArray(value.query))) {
        throw badRequest("Authenticated HTTP test query must be a JSON object.");
    }
    if (value.headers !== undefined && (value.headers === null || typeof value.headers !== "object" || Array.isArray(value.headers))) {
        throw badRequest("Authenticated HTTP test headers must be a JSON object.");
    }
    if (value.timeoutMs !== undefined &&
        (!Number.isInteger(value.timeoutMs) || value.timeoutMs < 1000 || value.timeoutMs > AUTHENTICATED_HTTP_LIMITS.maxTimeoutMs)) {
        throw badRequest("Authenticated HTTP test timeout is invalid.");
    }
    return value;
}
function validateDoctorRepairRequest(body) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw badRequest("Doctor repair body must be a JSON object.");
    }
    const keys = Object.keys(body).sort();
    if (keys.length !== 2 || keys[0] !== "incidentId" || keys[1] !== "recipeId") {
        throw badRequest("Doctor repair accepts only incidentId and recipeId.");
    }
    const incidentId = String(body.incidentId ?? "");
    const recipeId = String(body.recipeId ?? "");
    if (!/^inc-[a-z0-9-]{4,176}$/u.test(incidentId))
        throw badRequest("Doctor repair incidentId is invalid.");
    if (!REPAIR_RECIPE_ID_SET.has(recipeId))
        throw badRequest("Doctor repair recipeId is invalid.");
    return Object.freeze({ incidentId, recipeId });
}
function validateUninstallRequest(body) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw badRequest("Uninstall body must be a JSON object.");
    }
    const keys = Object.keys(body).sort();
    if (keys.length !== 2 || keys[0] !== "confirm" || keys[1] !== "removeUserData") {
        throw badRequest("Uninstall accepts only confirm and removeUserData.");
    }
    if (body.confirm !== "UNINSTALL")
        throw badRequest("Uninstall confirmation is invalid.");
    if (typeof body.removeUserData !== "boolean")
        throw badRequest("removeUserData must be boolean.");
    return Object.freeze({ removeUserData: body.removeUserData });
}
function parseTaskRoute(pathname) {
    const match = /^\/api\/v1\/tasks\/(task-[a-z0-9-]{6,80})(?:\/(complete|cancel|delete|continuation\/cancel|fresh-resume\/cancel|fresh-resume\/abandon|human-step\/resolve|steering|admission|worker|goal|reviewer|schedule))?$/u.exec(pathname);
    if (!match)
        return null;
    return Object.freeze({ taskId: match[1], action: match[2] || null });
}
function validateTaskUpdateRequest(body) {
    if (body === null || typeof body !== "object" || Array.isArray(body))
        throw badRequest("Task update body must be a JSON object.");
    const allowed = new Set(["expectedRevision", "title", "objective", "completed", "next", "references"]);
    const keys = Object.keys(body);
    if (keys.some((key) => !allowed.has(key)))
        throw badRequest("Task update body contains an unsupported field.");
    if (!Number.isInteger(body.expectedRevision) || body.expectedRevision < 1)
        throw badRequest("expectedRevision must be a positive integer.");
    if (typeof body.title !== "string" || body.title.trim().length < 1 || body.title.trim().length > 160)
        throw badRequest("Task title must be 1-160 characters.");
    if (typeof body.objective !== "string" || body.objective.trim().length < 1 || Buffer.byteLength(body.objective.trim(), "utf8") > 12 * 1024)
        throw badRequest("Task objective is invalid or too large.");
    for (const field of ["completed", "next"]) {
        if (!Array.isArray(body[field]) || body[field].length > 64)
            throw badRequest(`${field} must be an array with at most 64 items.`);
        if (body[field].some((item) => typeof item !== "string" || !item.trim() || Buffer.byteLength(item.trim(), "utf8") > 1024))
            throw badRequest(`${field} contains an invalid item.`);
    }
    if (!Array.isArray(body.references) || body.references.length > 32)
        throw badRequest("references must be an array with at most 32 items.");
    for (const reference of body.references) {
        if (!reference || typeof reference !== "object" || Array.isArray(reference))
            throw badRequest("Each task reference must be an object.");
        if (Object.keys(reference).some((key) => !["type", "label", "value"].includes(key)))
            throw badRequest("Task reference contains an unsupported field.");
        if (!["project", "branch", "commit", "file", "url", "note"].includes(reference.type))
            throw badRequest("Task reference type is unsupported.");
        if (typeof reference.label !== "string" || !reference.label.trim() || reference.label.trim().length > 120)
            throw badRequest("Task reference label is invalid.");
        if (typeof reference.value !== "string" || !reference.value.trim() || Buffer.byteLength(reference.value.trim(), "utf8") > 2048)
            throw badRequest("Task reference value is invalid.");
    }
    return body;
}
export function createEquinoxLocalControlApi({ configManager, getStatus = async () => ({}), getTurnBudget = null, updateTurnBudget = null, getDoctorStatus = async () => ({}), getDoctorRepairs = null, applyDoctorRepair = null, getConnectorRefresh = null, configureConnectorRefresh = null, disableConnectorRefresh = null, getWorkspaceMcpPlugins = null, previewWorkspaceMcpPlugin = null, approveWorkspaceMcpPlugin = null, dismissWorkspaceMcpPlugin = null, changeWorkspaceMcpPlugin = null, getWorkspaceSkills = null, previewWorkspaceSkill = null, readWorkspaceSkill = null, importWorkspaceSkill = null, enableWorkspaceSkill = null, removeWorkspaceSkill = null, getWorkspaceUsage = null, getWorkspaceReview = null, getTerminalDock = null, readTerminalDock = null, stopTerminalDock = null, getActivity = async () => [], getAssistantTask = null, getUpdateStatus = async () => ({}), getOnboardingStatus = async () => ({ available: false }), getTasks = null, getTask = null, updateTask = null, resolveTaskHumanStep = null, updateTaskSteering = null, updateTaskSchedule = null, updateTaskAdmission = null, updateTaskWorker = null, updateTaskGoal = null, updateTaskReviewer = null, completeTask = null, cancelTask = null, deleteTask = null, cancelTaskContinuation = null, cancelTaskFreshResume = null, abandonTaskFreshResume = null, checkForUpdates = null, applyUpdate = null, configureTunnel = null, pauseAgent = null, resumeAgent = null, restartRuntime = null, scheduleUninstall = null, chooseFolder = null, updateBrowserSettings = null, openAgentBrowser = null, checkGitHub = null, getPeekabooStatus = null, getTelegramStatus = null, getWebImportSettings = null, updateWebImportDownloads = null, updateTelegramRemoteControl = null, updateTelegramDownloads = null, configureTelegram = null, startTelegramPairing = null, pollTelegramPairing = null, confirmTelegramPairing = null, cancelTelegramPairing = null, testTelegram = null, disconnectTelegram = null, getHttpProfiles = null, getPlugins = null, connectBrain = null, installBrain = null, disconnectBrain = null, setBrainSearch = null, setBrainWrite = null, setBrainLifecycle = null, setBrainBrowserLifecycle = null, syncBrain = null, brainPreferences = null, brainDiagnostics = null, brainPlanUpdate = null, brainApplyUpdate = null, brainContextReview = null, openBrainWeb = null, stopBrainWeb = null, setHttpProfileManagement = null, upsertHttpProfile = null, testHttpProfile = null, deleteHttpProfile = null, recordInternalError = null, } = {}) {
    if (!configManager?.snapshot || !configManager?.replacePersisted) {
        throw new Error("Control Center API için configManager gerekli.");
    }
    if (typeof getStatus !== "function") {
        throw new Error("Control Center API getStatus fonksiyonu gerekli.");
    }
    if (typeof getDoctorStatus !== "function") {
        throw new Error("Control Center API getDoctorStatus fonksiyonu gerekli.");
    }
    if (typeof getActivity !== "function") {
        throw new Error("Control Center API getActivity fonksiyonu gerekli.");
    }
    if (recordInternalError != null && typeof recordInternalError !== "function") {
        throw new Error("Control Center API recordInternalError fonksiyonu geçersiz.");
    }
    if (typeof getUpdateStatus !== "function") {
        throw new Error("Control Center API getUpdateStatus fonksiyonu gerekli.");
    }
    if (typeof getOnboardingStatus !== "function") {
        throw new Error("Control Center API getOnboardingStatus fonksiyonu gerekli.");
    }
    const state = {
        active: false, startedAt: null, requestCount: 0, mutationCount: 0,
    };
    const snapshot = () => Object.freeze({
        active: state.active,
        transport: "ipc",
        host: null,
        configuredPort: null,
        port: null,
        startedAt: state.startedAt,
        requestCount: state.requestCount,
        mutationCount: state.mutationCount,
    });
    const dispatchControlOperation = async (method, pathname, readBody, authorizeMutation, send) => {
        try {
            if (method === "GET" && pathname === "/api/v1/workspace/connector-refresh") {
                if (!getConnectorRefresh)
                    throw Object.assign(new Error("Connector refresh is unavailable."), { statusCode: 503 });
                send(200, { ok: true, refresh: await getConnectorRefresh() });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/workspace/connector-refresh") {
                authorizeMutation();
                const body = validateExactObject(await readBody(), ["action", "context", "url", "expectedRevision", "expectedHash", "enabled", "confirmed"], "Connector refresh");
                if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0)
                    throw badRequest("Invalid connector refresh revision.");
                let result;
                if (body.action === "configure" && configureConnectorRefresh) {
                    if (!["user", "agent"].includes(body.context) || typeof body.url !== "string" || body.url.length > 256 || typeof body.expectedHash !== "string" || !/^[a-f0-9]{64}$/u.test(body.expectedHash) || typeof body.enabled !== "boolean" || body.confirmed !== true)
                        throw badRequest("Invalid connector refresh configuration.");
                    result = await configureConnectorRefresh(body);
                }
                else if (body.action === "disable" && disableConnectorRefresh) {
                    if (Object.keys(body).some(key => !["action", "expectedRevision"].includes(key)))
                        throw badRequest("Invalid connector refresh disable.");
                    result = await disableConnectorRefresh(body.expectedRevision);
                }
                else
                    throw badRequest("Connector refresh action unavailable.");
                state.mutationCount += 1;
                send(200, { ok: true, refresh: result });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/workspace/mcp-plugins") {
                if (!getWorkspaceMcpPlugins)
                    throw Object.assign(new Error("MCP Plugin Manager is unavailable."), { statusCode: 503 });
                send(200, { ok: true, manager: await getWorkspaceMcpPlugins() });
                return;
            }
            if (method === "POST" && pathname.startsWith("/api/v1/workspace/mcp-plugins/")) {
                authorizeMutation();
                const action = pathname.slice("/api/v1/workspace/mcp-plugins/".length);
                const callback = action === "preview" ? previewWorkspaceMcpPlugin : action === "approve" ? approveWorkspaceMcpPlugin : action === "change" ? changeWorkspaceMcpPlugin : action === "dismiss" ? dismissWorkspaceMcpPlugin : null;
                if (!callback)
                    throw badRequest("MCP plugin action is unavailable.");
                const body = validateExactObject(await readBody(), action === "preview" ? ["id", "endpoint", "profileId", "expectedRevision", "rebindCredential"] : action === "dismiss" ? ["token"] : action === "approve" ? ["token", "expectedRevision", "label", "projectId", "approved", "autoRefresh"] : ["id", "expectedRevision", "action"], "MCP plugin action");
                if (action !== "dismiss" && (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0))
                    throw badRequest("Invalid MCP settings revision.");
                const validId = (id) => typeof id === "string" && /^mcp-[a-f0-9-]{36}$/u.test(id);
                if (action === "dismiss") {
                    if (typeof body.token !== "string" || !/^[a-f0-9-]{36}$/u.test(body.token))
                        throw badRequest("Invalid MCP review token.");
                }
                else if (action === "preview") {
                    if (body.rebindCredential !== undefined && (typeof body.rebindCredential !== "boolean" || body.id === undefined))
                        throw badRequest("Invalid MCP credential review.");
                    if (body.id !== undefined ? (!validId(body.id) || body.endpoint !== undefined || body.profileId !== undefined) :
                        (typeof body.endpoint !== "string" || body.endpoint.length > 1024 || (body.profileId !== null && (typeof body.profileId !== "string" || !/^[a-z][a-z0-9._-]{0,63}$/u.test(body.profileId)))))
                        throw badRequest("Invalid MCP connection selection.");
                }
                else if (action === "approve") {
                    if (typeof body.token !== "string" || !/^[a-f0-9-]{36}$/u.test(body.token) || typeof body.label !== "string" || !body.label.trim() || body.label.length > 100 ||
                        (body.projectId !== null && (typeof body.projectId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/u.test(body.projectId))) || !Array.isArray(body.approved) || body.approved.length < 1 || body.approved.length > 32 ||
                        body.approved.some((v) => typeof v !== "string" || !/^[a-f0-9]{64}$/u.test(v)) || typeof body.autoRefresh !== "boolean")
                        throw badRequest("Invalid MCP tool approval.");
                }
                else if (!validId(body.id) || !["disable", "enable", "remove", "acknowledge", "auto_refresh_on", "auto_refresh_off"].includes(body.action))
                    throw badRequest("Invalid MCP plugin action.");
                const result = await callback(body);
                if (action !== "preview")
                    state.mutationCount += 1;
                send(200, { ok: true, ...(action === "preview" ? { preview: result } : { manager: result }) });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/workspace/skills") {
                if (!getWorkspaceSkills)
                    throw Object.assign(new Error("Skill library is unavailable."), { statusCode: 503 });
                send(200, { ok: true, library: await getWorkspaceSkills() });
                return;
            }
            if (method === "POST" && pathname.startsWith("/api/v1/workspace/skills/")) {
                authorizeMutation();
                const action = pathname.slice("/api/v1/workspace/skills/".length);
                const callbacks = { preview: previewWorkspaceSkill, read: readWorkspaceSkill, import: importWorkspaceSkill, enable: enableWorkspaceSkill, remove: removeWorkspaceSkill };
                if (!Object.hasOwn(callbacks, action) || !callbacks[action])
                    throw badRequest("Skill action is unavailable.");
                const body = validateExactObject(await readBody(), action === "preview" ? ["source"] : action === "read" ? ["id"] : action === "import" ? ["source", "sha256", "name", "projectId", "id", "expectedRevision"] : action === "enable" ? ["id", "enabled", "expectedRevision"] : ["id", "expectedRevision"], "Skill library");
                if (action === "preview" || action === "import") {
                    if (typeof body.source !== "string" || body.source.length > 1024 || !path.isAbsolute(body.source))
                        throw badRequest("Choose an absolute skill folder.");
                }
                if (action !== "preview" && (action !== "import" || body.id !== undefined) &&
                    (typeof body.id !== "string" || !/^skill-[a-f0-9-]{36}$/u.test(body.id)))
                    throw badRequest("Invalid skill selection.");
                if (["import", "enable", "remove"].includes(action) && (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0))
                    throw badRequest("Invalid skill revision.");
                if (action === "import" && (typeof body.name !== "string" || !body.name.trim() || body.name.length > 100 || typeof body.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(body.sha256) ||
                    (body.projectId !== null && (typeof body.projectId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/u.test(body.projectId)))))
                    throw badRequest("Invalid skill import.");
                if (action === "enable" && typeof body.enabled !== "boolean")
                    throw badRequest("Invalid skill permission.");
                const result = await callbacks[action](action === "preview" ? body.source : action === "read" ? body.id : body);
                if (["import", "enable", "remove"].includes(action))
                    state.mutationCount += 1;
                send(200, { ok: true, ...(["preview", "read"].includes(action) ? { skill: result } : { library: result }) });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/workspace/usage") {
                authorizeMutation();
                if (typeof getWorkspaceUsage !== "function")
                    throw Object.assign(new Error("Usage dashboard is unavailable."), { statusCode: 503 });
                const body = validateExactObject(await readBody(), ["windowMinutes"], "Usage dashboard");
                if (![60, 1440].includes(body.windowMinutes))
                    throw badRequest("Unsupported usage time window.");
                send(200, { ok: true, usage: await getWorkspaceUsage(body) });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/workspace/terminals") {
                if (typeof getTerminalDock !== "function")
                    throw Object.assign(new Error("Terminal Dock is unavailable."), { statusCode: 503 });
                send(200, { ok: true, dock: await getTerminalDock() });
                return;
            }
            if (method === "POST" && ["/api/v1/workspace/terminal-output", "/api/v1/workspace/terminal-stop"].includes(pathname)) {
                authorizeMutation();
                const stop = pathname.endsWith("/terminal-stop");
                const callback = stop ? stopTerminalDock : readTerminalDock;
                if (typeof callback !== "function")
                    throw Object.assign(new Error("Terminal Dock is unavailable."), { statusCode: 503 });
                const body = validateExactObject(await readBody(), stop ? ["kind", "id", "createdAt"] : ["kind", "id", "createdAt", "cursor", "fromStart"], "Managed session");
                if (!["process", "terminal"].includes(body.kind) || typeof body.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/u.test(body.id) ||
                    typeof body.createdAt !== "string" || body.createdAt.length > 40 || !Number.isFinite(Date.parse(body.createdAt)) ||
                    (body.cursor !== undefined && (!Number.isSafeInteger(body.cursor) || body.cursor < 0)) ||
                    (body.fromStart !== undefined && (typeof body.fromStart !== "boolean" || body.cursor !== undefined)))
                    throw badRequest("Invalid managed session selection.");
                const result = await callback(body);
                if (stop)
                    state.mutationCount += 1;
                send(200, { ok: true, dock: result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/workspace/review") {
                authorizeMutation();
                if (typeof getWorkspaceReview !== "function")
                    throw Object.assign(new Error("Workspace review is unavailable."), { statusCode: 503 });
                const body = validateExactObject(await readBody(), ["projectId", "base", "file", "snapshot"], "Workspace review");
                if (typeof body.projectId !== "string" || !/^[a-zA-Z0-9._-]{1,64}$/u.test(body.projectId) ||
                    (body.base !== undefined && (typeof body.base !== "string" || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(body.base))) ||
                    (body.file !== undefined && (typeof body.file !== "string" || body.file.length < 1 || body.file.length > 512 || typeof body.snapshot !== "string" || !/^[a-f0-9]{64}$/u.test(body.snapshot))) ||
                    (body.file === undefined && body.snapshot !== undefined))
                    throw badRequest("Invalid workspace review selection.");
                send(200, { ok: true, review: await getWorkspaceReview(body) });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/health") {
                send(200, { ok: true, controlCenter: snapshot() });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/config") {
                const configSnapshot = configManager.snapshot();
                send(200, {
                    ok: true,
                    revision: configSnapshot.revision,
                    loadedAt: configSnapshot.loadedAt,
                    config: configSnapshot.config,
                });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/status") {
                send(200, { ok: true, status: await getStatus() });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/turn-budget") {
                if (typeof getTurnBudget !== "function") {
                    const error = new Error("Turn Budget is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, turnBudget: await getTurnBudget() });
                return;
            }
            if (method === "PUT" && pathname === "/api/v1/turn-budget") {
                authorizeMutation();
                if (typeof updateTurnBudget !== "function") {
                    const error = new Error("Turn Budget settings are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const turnBudget = await updateTurnBudget(validateTurnBudgetRequest(await readBody()));
                state.mutationCount += 1;
                send(200, { ok: true, turnBudget });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/doctor") {
                send(200, { ok: true, doctor: await getDoctorStatus() });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/doctor/repairs") {
                if (typeof getDoctorRepairs !== "function") {
                    const error = new Error("Doctor repair planning is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, repairs: await getDoctorRepairs() });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/doctor/repair") {
                authorizeMutation();
                if (typeof applyDoctorRepair !== "function") {
                    const error = new Error("Doctor repair is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                const request = validateDoctorRepairRequest(await readBody());
                const result = await applyDoctorRepair(request);
                state.mutationCount += 1;
                send(200, { ok: true, result });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/activity") {
                send(200, { ok: true, events: await getActivity() });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/update") {
                send(200, { ok: true, update: await getUpdateStatus() });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/onboarding") {
                send(200, { ok: true, onboarding: await getOnboardingStatus() });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/assistant-task") {
                if (typeof getAssistantTask !== "function") {
                    send(503, { ok: false, error: "Assistant task panel is unavailable." });
                    return;
                }
                send(200, { ok: true, panel: await getAssistantTask() });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/tasks") {
                if (typeof getTasks !== "function") {
                    const error = new Error("Task controls are unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, tasks: await getTasks() });
                return;
            }
            const taskRoute = parseTaskRoute(pathname);
            if (method === "GET" && taskRoute?.action === null) {
                if (typeof getTask !== "function") {
                    const error = new Error("Task controls are unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, task: await getTask(taskRoute.taskId) });
                return;
            }
            if (method === "PUT" && taskRoute?.action === null) {
                authorizeMutation();
                if (typeof updateTask !== "function") {
                    const error = new Error("Task editing is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                const task = await updateTask(taskRoute.taskId, validateTaskUpdateRequest(await readBody()));
                state.mutationCount += 1;
                send(200, { ok: true, task });
                return;
            }
            if (method === "POST" && taskRoute?.action === "reviewer") {
                authorizeMutation();
                if (typeof updateTaskReviewer !== "function") {
                    const error = new Error("Reviewer controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = validateExactObject(await readBody(), ["action", "expectedRevision", "expectedReviewerRevision", "profileId", "model", "note", "decisions"], "Reviewer action");
                if (!["start", "stop", "dismiss", "disposition"].includes(body.action) || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !Number.isSafeInteger(body.expectedReviewerRevision) || body.expectedReviewerRevision < 1)
                    throw badRequest("Invalid reviewer action.");
                if (body.action === "start") {
                    if (typeof body.profileId !== "string" || !/^[a-z][a-z0-9._-]{0,63}$/u.test(body.profileId) || typeof body.model !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/u.test(body.model) || body.note !== undefined || body.decisions !== undefined)
                        throw badRequest("A specific reviewer profile and model are required.");
                }
                else if (body.action === "disposition") {
                    if (body.profileId !== undefined || body.model !== undefined || typeof body.note !== "string" || !body.note.trim() || body.note.length > 800 ||
                        !Array.isArray(body.decisions) || body.decisions.length > 6)
                        throw badRequest("Invalid reviewer disposition.");
                    for (const raw of body.decisions) {
                        const item = validateExactObject(raw, ["decision", "note"], "Reviewer decision");
                        if (!["addressed", "deferred", "not_applicable"].includes(item.decision) || typeof item.note !== "string" || !item.note.trim() || item.note.length > 400)
                            throw badRequest("Invalid reviewer finding decision.");
                    }
                }
                else if (body.profileId !== undefined || body.model !== undefined || body.note !== undefined || body.decisions !== undefined)
                    throw badRequest("Unexpected reviewer action fields.");
                const result = await updateTaskReviewer(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action === "goal") {
                authorizeMutation();
                if (typeof updateTaskGoal !== "function") {
                    const error = new Error("Goal controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = validateExactObject(await readBody(), ["action", "expectedRevision", "expectedGoalRevision", "configuration"], "Goal action");
                if (!["configure", "pause", "resume", "stop", "accept", "manual"].includes(body.action) || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !Number.isSafeInteger(body.expectedGoalRevision) || body.expectedGoalRevision < 0)
                    throw badRequest("Invalid goal action.");
                if (body.action === "configure") {
                    const c = validateExactObject(body.configuration, ["objective", "criteria", "maxTurns", "maxAttempts", "minutes"], "Goal configuration");
                    if (typeof c.objective !== "string" || !c.objective.trim() || c.objective.length > 1600 || !Array.isArray(c.criteria) || c.criteria.length < 1 || c.criteria.length > 8 ||
                        c.criteria.some((item) => typeof item !== "string" || !item.trim() || item.length > 400) ||
                        !Number.isInteger(c.maxTurns) || c.maxTurns < 1 || c.maxTurns > 20 || !Number.isInteger(c.maxAttempts) || c.maxAttempts < c.maxTurns || c.maxAttempts > 40 ||
                        !Number.isInteger(c.minutes) || c.minutes < 5 || c.minutes > 240)
                        throw badRequest("Invalid goal configuration.");
                }
                else if (body.configuration !== undefined)
                    throw badRequest("Goal configuration is only allowed when configuring.");
                const result = await updateTaskGoal(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action === "worker") {
                authorizeMutation();
                if (typeof updateTaskWorker !== "function") {
                    const error = new Error("Worker controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = validateExactObject(await readBody(), ["action", "expectedRevision", "expectedWorkerRevision", "expectedAdmissionRevision", "text", "outcome"], "Worker action");
                if (!["approve", "handoff", "message", "dismiss_suggestion"].includes(body.action) || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !Number.isSafeInteger(body.expectedWorkerRevision) || body.expectedWorkerRevision < 1 ||
                    (["approve", "dismiss_suggestion"].includes(body.action) ? (body.text !== undefined || body.outcome !== undefined || body.expectedAdmissionRevision !== undefined) :
                        typeof body.text !== "string" || !body.text.trim() || body.text.length > 2400 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(body.text) ||
                            (body.action === "handoff" ? (!["done", "blocked"].includes(body.outcome) || body.expectedAdmissionRevision !== undefined) :
                                body.outcome !== undefined || !Number.isSafeInteger(body.expectedAdmissionRevision) || body.expectedAdmissionRevision < 1)))
                    throw badRequest("Invalid worker action.");
                const result = await updateTaskWorker(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action === "admission") {
                authorizeMutation();
                if (typeof updateTaskAdmission !== "function") {
                    const error = new Error("Managed admission controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = validateExactObject(await readBody(), ["action", "expectedRevision", "expectedAdmissionRevision"], "Managed admission");
                if (!["request", "sleep", "acknowledge", "start"].includes(body.action) || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !Number.isSafeInteger(body.expectedAdmissionRevision) || body.expectedAdmissionRevision < 0)
                    throw badRequest("Invalid managed admission action.");
                const result = await updateTaskAdmission(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action === "schedule") {
                authorizeMutation();
                if (!updateTaskSchedule)
                    throw Object.assign(new Error("Scheduled tasks are unavailable."), { statusCode: 503 });
                const body = validateExactObject(await readBody(), ["action", "expectedRevision", "expectedScheduleRevision", "configuration"], "Schedule action");
                if (!["configure", "cancel", "run_now"].includes(body.action) || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !Number.isSafeInteger(body.expectedScheduleRevision) || body.expectedScheduleRevision < 0)
                    throw badRequest("Invalid schedule action.");
                if (body.action === "configure") {
                    const c = validateExactObject(body.configuration, ["localStart", "timeZone", "repeat", "missed", "text", "notifyTelegram"], "Schedule configuration");
                    if (typeof c.localStart !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(c.localStart) || typeof c.timeZone !== "string" || c.timeZone.length > 100 ||
                        !["once", "daily", "weekly"].includes(c.repeat) || !["skip", "run-once"].includes(c.missed) || typeof c.text !== "string" || !c.text.trim() || c.text.length > 1200 || typeof c.notifyTelegram !== "boolean")
                        throw badRequest("Invalid schedule configuration.");
                }
                else if (body.configuration !== undefined)
                    throw badRequest("Configuration is only allowed when scheduling.");
                const result = await updateTaskSchedule(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action === "steering") {
                authorizeMutation();
                if (typeof updateTaskSteering !== "function") {
                    const error = new Error("Steering controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = await readBody();
                if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !["action", "expectedRevision", "expectedSteeringRevision", "text", "itemId"].includes(key)) ||
                    !["enqueue", "cancel", "acknowledge", "arm"].includes(body.action) || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !Number.isSafeInteger(body.expectedSteeringRevision) || body.expectedSteeringRevision < 0 ||
                    (body.action === "enqueue" ? (typeof body.text !== "string" || !body.text.trim() || body.text.length > 1200 || body.itemId !== undefined) :
                        body.action === "arm" ? (body.text !== undefined || body.itemId !== undefined) :
                            (body.text !== undefined || typeof body.itemId !== "string" || !/^steer-[a-z0-9-]{6,80}$/u.test(body.itemId))))
                    throw badRequest("Invalid steering action.");
                const result = await updateTaskSteering(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action === "human-step/resolve") {
                authorizeMutation();
                if (typeof resolveTaskHumanStep !== "function") {
                    const error = new Error("Human step controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = await readBody();
                if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !["stepId", "expectedRevision", "outcome", "note", "resume"].includes(key)) ||
                    typeof body.stepId !== "string" || !/^step-[a-z0-9-]{6,80}$/u.test(body.stepId) || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !["done", "skipped"].includes(body.outcome) || typeof body.resume !== "boolean" ||
                    (body.note !== undefined && (typeof body.note !== "string" || Buffer.byteLength(body.note, "utf8") > 2048)))
                    throw badRequest("Invalid human step resolution.");
                const result = await resolveTaskHumanStep(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action) {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Task action");
                if (taskRoute.action === "delete") {
                    if (typeof deleteTask !== "function") {
                        const error = new Error("Task deletion is unavailable on this installation.");
                        error.statusCode = 503;
                        throw error;
                    }
                    const deleted = await deleteTask(taskRoute.taskId);
                    state.mutationCount += 1;
                    send(200, { ok: true, deleted });
                    return;
                }
                let task;
                if (taskRoute.action === "complete") {
                    if (typeof completeTask !== "function") {
                        const error = new Error("Task completion is unavailable on this installation.");
                        error.statusCode = 503;
                        throw error;
                    }
                    task = await completeTask(taskRoute.taskId);
                }
                else if (taskRoute.action === "cancel") {
                    if (typeof cancelTask !== "function") {
                        const error = new Error("Task cancellation is unavailable on this installation.");
                        error.statusCode = 503;
                        throw error;
                    }
                    task = await cancelTask(taskRoute.taskId);
                }
                else if (taskRoute.action === "continuation/cancel") {
                    if (typeof cancelTaskContinuation !== "function") {
                        const error = new Error("Auto Continue cancellation is unavailable on this installation.");
                        error.statusCode = 503;
                        throw error;
                    }
                    task = await cancelTaskContinuation(taskRoute.taskId);
                }
                else if (taskRoute.action === "fresh-resume/cancel") {
                    if (typeof cancelTaskFreshResume !== "function") {
                        const error = new Error("Fresh Chat Resume cancellation is unavailable on this installation.");
                        error.statusCode = 503;
                        throw error;
                    }
                    task = await cancelTaskFreshResume(taskRoute.taskId);
                }
                else {
                    if (typeof abandonTaskFreshResume !== "function") {
                        const error = new Error("Fresh Chat Resume recovery is unavailable on this installation.");
                        error.statusCode = 503;
                        throw error;
                    }
                    task = await abandonTaskFreshResume(taskRoute.taskId);
                }
                state.mutationCount += 1;
                send(200, { ok: true, task });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/agent/pause") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Agent pause");
                if (typeof pauseAgent !== "function") {
                    const error = new Error("Agent emergency stop is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                const agentControl = await pauseAgent();
                state.mutationCount += 1;
                send(200, { ok: true, agentControl });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/agent/resume") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Agent resume");
                if (typeof resumeAgent !== "function") {
                    const error = new Error("Agent resume is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                const agentControl = await resumeAgent();
                state.mutationCount += 1;
                send(200, { ok: true, agentControl });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/onboarding/tunnel") {
                authorizeMutation();
                if (typeof configureTunnel !== "function") {
                    const error = new Error("Tunnel onboarding is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                const result = await configureTunnel(await readBody());
                state.mutationCount += 1;
                send(202, { ok: true, result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/runtime/restart") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Runtime restart");
                if (typeof restartRuntime !== "function") {
                    const error = new Error("Equinox Local restart is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                const result = await restartRuntime();
                state.mutationCount += 1;
                send(202, { ok: true, result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/uninstall") {
                authorizeMutation();
                if (typeof scheduleUninstall !== "function") {
                    const error = new Error("Equinox Local uninstall is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                const request = validateUninstallRequest(await readBody());
                const result = await scheduleUninstall(request);
                state.mutationCount += 1;
                send(202, { ok: true, result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/update/check") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Update check");
                if (typeof checkForUpdates !== "function") {
                    const error = new Error("Equinox Local update check is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, update: await checkForUpdates() });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/update/apply") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Update apply");
                if (typeof applyUpdate !== "function") {
                    const error = new Error("Equinox Local update installation is unavailable on this installation.");
                    error.statusCode = 503;
                    throw error;
                }
                const result = await applyUpdate();
                state.mutationCount += 1;
                send(202, { ok: true, result });
                return;
            }
            if (method === "PUT" && pathname === "/api/v1/config") {
                authorizeMutation();
                const body = validateReplaceEnvelope(await readBody());
                const result = await configManager.replacePersisted(body.config, {
                    expectedRevision: body.expectedRevision,
                });
                state.mutationCount += 1;
                send(200, {
                    ok: true,
                    previousRevision: result.previousRevision,
                    persistedRevision: result.persistedRevision,
                    restartRequired: true,
                });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/folder-picker") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Folder picker");
                if (typeof chooseFolder !== "function") {
                    const error = new Error("Visual folder selection is unavailable on this installation.");
                    error.statusCode = 501;
                    throw error;
                }
                const selectedPath = await chooseFolder();
                send(200, { ok: true, cancelled: selectedPath === null, path: selectedPath });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/browser/agent/open") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Agent Browser open");
                if (typeof openAgentBrowser !== "function") {
                    const error = new Error("Agent Browser launch control is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const agentBrowser = await openAgentBrowser();
                state.mutationCount += 1;
                send(200, { ok: true, agentBrowser });
                return;
            }
            if (method === "PUT" && pathname === "/api/v1/browser/settings") {
                authorizeMutation();
                if (typeof updateBrowserSettings !== "function") {
                    const error = new Error("Equinox Browser settings control is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const settings = validateBrowserSettings(await readBody());
                const result = await updateBrowserSettings(settings);
                state.mutationCount += 1;
                send(200, { ok: true, settings: result });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/integrations/github") {
                if (typeof checkGitHub !== "function") {
                    const error = new Error("GitHub integration status is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, github: await checkGitHub() });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/integrations/peekaboo") {
                if (typeof getPeekabooStatus !== "function") {
                    const error = new Error("Peekaboo integration status is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, peekaboo: await getPeekabooStatus() });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/integrations/github/check") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "GitHub check");
                if (typeof checkGitHub !== "function") {
                    const error = new Error("GitHub integration check is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const result = await checkGitHub();
                send(200, {
                    ok: true,
                    github: result,
                });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/plugins") {
                if (!getPlugins)
                    throw badRequest("Plugin catalog is unavailable.");
                send(200, { ok: true, plugins: await getPlugins() });
                return;
            }
            if (method === "POST" && ["/api/v1/plugins/brain/connect", "/api/v1/plugins/brain/install"].includes(pathname)) {
                authorizeMutation();
                const action = pathname.endsWith("/install") ? installBrain : connectBrain;
                const body = await readBody();
                if (!action || !body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => !["vault", "enableMemory"].includes(k)) || typeof body.vault !== "string" || (body.enableMemory !== undefined && typeof body.enableMemory !== "boolean"))
                    throw badRequest("Choose a vault folder.");
                const plugins = await action(body.vault, body.enableMemory === true);
                state.mutationCount += 1;
                send(200, { ok: true, plugins });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/search-access") {
                authorizeMutation();
                const body = await readBody();
                if (!setBrainSearch || !body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean")
                    throw badRequest("Invalid memory search preference.");
                const plugins = await setBrainSearch(body.enabled);
                state.mutationCount += 1;
                send(200, { ok: true, plugins });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/write-access") {
                authorizeMutation();
                const body = await readBody();
                if (!setBrainWrite || !body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean")
                    throw badRequest("Invalid memory writing preference.");
                const plugins = await setBrainWrite(body.enabled);
                state.mutationCount += 1;
                send(200, { ok: true, plugins });
                return;
            }
            if (method === "POST" && ["/api/v1/plugins/brain/lifecycle-access", "/api/v1/plugins/brain/browser-lifecycle-access"].includes(pathname)) {
                authorizeMutation();
                const body = await readBody();
                const change = pathname.endsWith("/browser-lifecycle-access") ? setBrainBrowserLifecycle : setBrainLifecycle;
                if (!change || !body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean")
                    throw badRequest("Invalid memory refresh preference.");
                const plugins = await change(body.enabled);
                state.mutationCount += 1;
                send(200, { ok: true, plugins });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/context-review") {
                authorizeMutation();
                const body = await readBody();
                if (!brainContextReview || !body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => !["query", "project"].includes(k)) || typeof body.query !== "string" || !body.query.trim() || body.query.length > 2000 || (body.project !== undefined && (typeof body.project !== "string" || !body.project.trim() || body.project.length > 160)))
                    throw badRequest("Invalid memory topic.");
                const context = await brainContextReview({ query: body.query.trim(), ...(body.project === undefined ? {} : { project: body.project.trim() }), limit: 5, budget: 5000 });
                send(200, { ok: true, context });
                return;
            }
            if (method === "POST" && ["/api/v1/plugins/brain/web/open", "/api/v1/plugins/brain/web/stop"].includes(pathname)) {
                authorizeMutation();
                const action = pathname.endsWith("/open") ? openBrainWeb : stopBrainWeb;
                if (!action)
                    throw badRequest("Brain web view is unavailable.");
                const body = await readBody();
                if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length)
                    throw badRequest("Invalid web view request.");
                const result = await action();
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/update/plan") {
                authorizeMutation();
                const body = await readBody();
                if (!brainPlanUpdate || !body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length)
                    throw badRequest("Invalid Brain update review request.");
                send(200, { ok: true, ...await brainPlanUpdate() });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/update/apply") {
                authorizeMutation();
                const body = await readBody();
                if (!brainApplyUpdate || !body || Object.keys(body).length !== 1 || typeof body.planId !== "string")
                    throw badRequest("Review the Brain update first.");
                const result = await brainApplyUpdate(body.planId);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/diagnostics") {
                authorizeMutation();
                if (!brainDiagnostics)
                    throw badRequest("Brain diagnostics are unavailable.");
                const result = await brainDiagnostics();
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/preferences") {
                authorizeMutation();
                const body = await readBody();
                if (!brainPreferences || !body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => k !== "profile") || (body.profile !== undefined && !["normal", "economical", "manual"].includes(body.profile)))
                    throw badRequest("Invalid Brain preference request.");
                const result = await brainPreferences(body.profile);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/sync") {
                authorizeMutation();
                if (!syncBrain)
                    throw badRequest("Brain index refresh is unavailable.");
                const result = await syncBrain();
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/disconnect") {
                authorizeMutation();
                if (!disconnectBrain)
                    throw badRequest("Plugin catalog is unavailable.");
                const plugins = await disconnectBrain();
                state.mutationCount += 1;
                send(200, { ok: true, plugins });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/integrations/http-profiles") {
                if (typeof getHttpProfiles !== "function") {
                    const error = new Error("Authenticated HTTP profiles are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, httpProfiles: await getHttpProfiles() });
                return;
            }
            if (method === "PUT" && pathname === "/api/v1/integrations/http-profiles/management") {
                authorizeMutation();
                if (typeof setHttpProfileManagement !== "function") {
                    const error = new Error("Authenticated HTTP profile management is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const request = validateHttpProfileManagementRequest(await readBody());
                const httpProfiles = await setHttpProfileManagement(request);
                state.mutationCount += 1;
                send(200, { ok: true, httpProfiles });
                return;
            }
            if (method === "PUT" && pathname === "/api/v1/integrations/http-profiles/profile") {
                authorizeMutation();
                if (typeof upsertHttpProfile !== "function") {
                    const error = new Error("Authenticated HTTP profile setup is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const request = validateHttpProfileControlUpsert(await readBody());
                const profile = await upsertHttpProfile(request);
                state.mutationCount += 1;
                send(200, { ok: true, profile });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/integrations/http-profiles/test") {
                authorizeMutation();
                if (typeof testHttpProfile !== "function") {
                    const error = new Error("Authenticated HTTP profile test is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const request = validateHttpProfileTestRequest(await readBody());
                const result = await testHttpProfile(request);
                state.mutationCount += 1;
                send(200, { ok: true, result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/integrations/http-profiles/delete") {
                authorizeMutation();
                if (typeof deleteHttpProfile !== "function") {
                    const error = new Error("Authenticated HTTP profile deletion is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const request = validateHttpProfileDeleteRequest(await readBody());
                const result = await deleteHttpProfile(request);
                state.mutationCount += 1;
                send(200, { ok: true, result });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/files/import-settings") {
                if (typeof getWebImportSettings !== "function") {
                    const error = new Error("Web file transfer settings are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, webFileTransfer: await getWebImportSettings() });
                return;
            }
            if (method === "PUT" && pathname === "/api/v1/files/import-settings") {
                authorizeMutation();
                if (typeof updateWebImportDownloads !== "function") {
                    const error = new Error("Web file transfer settings control is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = await readBody();
                const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
                if (keys.length !== 1 || keys[0] !== "path" || !(body.path === null || typeof body.path === "string")) {
                    const error = new Error("Web file transfer settings accept only path as an absolute folder path or null for default.");
                    error.statusCode = 400;
                    throw error;
                }
                const webFileTransfer = await updateWebImportDownloads({ path: body.path });
                state.mutationCount += 1;
                send(200, { ok: true, webFileTransfer });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/integrations/telegram") {
                if (typeof getTelegramStatus !== "function") {
                    const error = new Error("Telegram integration is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, telegram: await getTelegramStatus() });
                return;
            }
            if (method === "PUT" && pathname === "/api/v1/integrations/telegram/remote-control") {
                authorizeMutation();
                if (typeof updateTelegramRemoteControl !== "function") {
                    const error = new Error("Telegram remote-control settings are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = await readBody();
                const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
                if (keys.length !== 1 || keys[0] !== "enabled" || typeof body.enabled !== "boolean") {
                    const error = new Error("Telegram remote-control settings accept only enabled as a boolean.");
                    error.statusCode = 400;
                    throw error;
                }
                const remoteControl = await updateTelegramRemoteControl({ enabled: body.enabled });
                state.mutationCount += 1;
                send(200, { ok: true, remoteControl });
                return;
            }
            if (method === "PUT" && pathname === "/api/v1/integrations/telegram/downloads") {
                authorizeMutation();
                if (typeof updateTelegramDownloads !== "function") {
                    const error = new Error("Telegram download location control is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = await readBody();
                const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
                if (keys.length !== 1 || keys[0] !== "path" || !(body.path === null || typeof body.path === "string")) {
                    const error = new Error("Telegram download settings accept only path as an absolute folder path or null for default.");
                    error.statusCode = 400;
                    throw error;
                }
                const downloads = await updateTelegramDownloads({ path: body.path });
                state.mutationCount += 1;
                send(200, { ok: true, downloads });
                return;
            }
            if (method === "PUT" && pathname === "/api/v1/integrations/telegram") {
                authorizeMutation();
                if (typeof configureTelegram !== "function") {
                    const error = new Error("Telegram integration setup is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const telegram = await configureTelegram(await readBody());
                state.mutationCount += 1;
                send(200, { ok: true, telegram });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/integrations/telegram/pair/start") {
                authorizeMutation();
                if (typeof startTelegramPairing !== "function") {
                    const error = new Error("Telegram pairing is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = await readBody();
                const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
                if (keys.length !== 1 || keys[0] !== "botToken" || typeof body.botToken !== "string") {
                    const error = new Error("Telegram pairing start accepts only botToken.");
                    error.statusCode = 400;
                    throw error;
                }
                const pairing = await startTelegramPairing({ botToken: body.botToken });
                state.mutationCount += 1;
                send(200, { ok: true, pairing });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/integrations/telegram/pair") {
                if (typeof pollTelegramPairing !== "function") {
                    const error = new Error("Telegram pairing status is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, pairing: await pollTelegramPairing() });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/integrations/telegram/pair/confirm") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Telegram pairing confirmation");
                if (typeof confirmTelegramPairing !== "function") {
                    const error = new Error("Telegram pairing confirmation is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const telegram = await confirmTelegramPairing();
                state.mutationCount += 1;
                send(200, { ok: true, telegram });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/integrations/telegram/pair/cancel") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Telegram pairing cancellation");
                if (typeof cancelTelegramPairing !== "function") {
                    const error = new Error("Telegram pairing cancellation is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const result = await cancelTelegramPairing();
                state.mutationCount += 1;
                send(200, { ok: true, result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/integrations/telegram/test") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Telegram test");
                if (typeof testTelegram !== "function") {
                    const error = new Error("Telegram integration test is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const result = await testTelegram();
                state.mutationCount += 1;
                send(200, { ok: true, result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/integrations/telegram/disconnect") {
                authorizeMutation();
                validateEmptyObject(await readBody(), "Telegram disconnect");
                if (typeof disconnectTelegram !== "function") {
                    const error = new Error("Telegram integration disconnect is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const result = await disconnectTelegram();
                state.mutationCount += 1;
                send(200, { ok: true, result });
                return;
            }
            send(404, { ok: false, error: "Control Center API endpoint bulunamadı." });
        }
        catch (error) {
            const statusCode = Number.isInteger(error?.statusCode)
                ? error.statusCode
                : error?.code === EQUINOX_LOCAL_CONFIG_ERROR_CODES.revisionConflict || error?.code === TASK_CAPSULE_ERROR_CODES.revisionConflict || error?.code === TASK_CAPSULE_ERROR_CODES.terminalRequired || ["TASK_ADMISSION_QUEUED", "TASK_ADMISSION_BLOCKED"].includes(error?.code ?? "")
                    ? 409
                    : error?.code === TASK_CAPSULE_ERROR_CODES.notFound
                        ? 404
                        : 500;
            if (statusCode === 500 && recordInternalError) {
                void Promise.resolve(recordInternalError(error)).catch(() => { });
            }
            send(statusCode, { ok: false, error: publicErrorMessage(error, statusCode) });
        }
    };
    // A second permission boundary inside the private IPC server, independent
    // of the renderer and Electron main allowlist. Keep lists synchronized.
    const UI_READ_PATHS = new Set([
        "/api/v1/health", "/api/v1/status", "/api/v1/activity", "/api/v1/tasks", "/api/v1/assistant-task", "/api/v1/workspace/terminals", "/api/v1/workspace/skills", "/api/v1/workspace/mcp-plugins", "/api/v1/workspace/connector-refresh",
        "/api/v1/onboarding", "/api/v1/doctor", "/api/v1/doctor/repairs",
        "/api/v1/config", "/api/v1/update", "/api/v1/turn-budget",
        "/api/v1/integrations/peekaboo", "/api/v1/integrations/telegram",
        "/api/v1/integrations/telegram/pair", "/api/v1/integrations/http-profiles",
        "/api/v1/files/import-settings", "/api/v1/plugins",
    ]);
    const UI_WRITE_PATHS = {
        POST: new Set([
            "/api/v1/workspace/connector-refresh",
            "/api/v1/workspace/mcp-plugins/preview", "/api/v1/workspace/mcp-plugins/approve", "/api/v1/workspace/mcp-plugins/change", "/api/v1/workspace/mcp-plugins/dismiss",
            "/api/v1/workspace/skills/preview", "/api/v1/workspace/skills/read", "/api/v1/workspace/skills/import", "/api/v1/workspace/skills/enable", "/api/v1/workspace/skills/remove",
            "/api/v1/workspace/usage", "/api/v1/workspace/review", "/api/v1/workspace/terminal-output", "/api/v1/workspace/terminal-stop",
            "/api/v1/agent/pause", "/api/v1/agent/resume", "/api/v1/runtime/restart",
            "/api/v1/browser/agent/open", "/api/v1/doctor/repair", "/api/v1/update/check",
            "/api/v1/update/apply", "/api/v1/uninstall", "/api/v1/folder-picker",
            "/api/v1/onboarding/tunnel", "/api/v1/integrations/telegram/pair/start",
            "/api/v1/integrations/telegram/pair/confirm", "/api/v1/integrations/telegram/pair/cancel",
            "/api/v1/integrations/telegram/test", "/api/v1/integrations/telegram/disconnect",
            "/api/v1/integrations/http-profiles/test", "/api/v1/integrations/http-profiles/delete",
            "/api/v1/plugins/brain/connect", "/api/v1/plugins/brain/install", "/api/v1/plugins/brain/disconnect",
            "/api/v1/plugins/brain/search-access", "/api/v1/plugins/brain/sync", "/api/v1/plugins/brain/write-access", "/api/v1/plugins/brain/preferences", "/api/v1/plugins/brain/diagnostics", "/api/v1/plugins/brain/update/plan", "/api/v1/plugins/brain/update/apply", "/api/v1/plugins/brain/lifecycle-access", "/api/v1/plugins/brain/context-review", "/api/v1/plugins/brain/browser-lifecycle-access", "/api/v1/plugins/brain/web/open", "/api/v1/plugins/brain/web/stop",
        ]),
        PUT: new Set([
            "/api/v1/config", "/api/v1/turn-budget", "/api/v1/browser/settings",
            "/api/v1/files/import-settings", "/api/v1/integrations/telegram/downloads",
            "/api/v1/integrations/telegram/remote-control", "/api/v1/integrations/telegram",
            "/api/v1/integrations/http-profiles/management", "/api/v1/integrations/http-profiles/profile",
        ]),
    };
    function allowedDesktopUiOperation(method, route) {
        if (method === "GET" && (UI_READ_PATHS.has(route) || /^\/api\/v1\/tasks\/task-[a-z0-9-]{6,80}$/u.test(route)))
            return true;
        if (UI_WRITE_PATHS[method]?.has(route))
            return true;
        const match = /^\/api\/v1\/tasks\/task-[a-z0-9-]{6,80}(?:\/(complete|cancel|delete|continuation\/cancel|fresh-resume\/cancel|fresh-resume\/abandon|human-step\/resolve|steering|admission|worker|goal|reviewer|schedule))?$/u.exec(route);
        return Boolean(match && ((method === "PUT" && !match[1]) || (method === "POST" && match[1])));
    }
    // This entrypoint is bound only to the existing current-user token-authenticated
    // CLI IPC server. It is never exposed as an HTTP route or an agent capability.
    const executeDesktop = async (value) => {
        if (!value || typeof value !== "object" || Array.isArray(value) ||
            Object.keys(value).some(key => !["method", "path", "body", "backgroundRefresh"].includes(key))) {
            throw badRequest("Invalid desktop operation envelope.");
        }
        const { method, path: route, body, backgroundRefresh = false } = value;
        if (typeof method !== "string" || typeof route !== "string" || route.length > 180 ||
            !allowedDesktopUiOperation(method, route) ||
            typeof backgroundRefresh !== "boolean" || (backgroundRefresh && method !== "GET") ||
            (method === "GET" ? body !== undefined : typeof body !== "string" || Buffer.byteLength(body, "utf8") > MAX_REQUEST_BYTES)) {
            throw badRequest("Invalid desktop operation arguments.");
        }
        if (!(backgroundRefresh && CONTROL_CENTER_BACKGROUND_REFRESH_PATHS.has(route)))
            state.requestCount += 1;
        let response;
        const readBody = async () => {
            if (typeof body !== "string" || body.length === 0)
                throw badRequest("JSON request body cannot be empty.");
            try {
                return JSON.parse(body);
            }
            catch {
                throw badRequest("Invalid desktop JSON request body.");
            }
        };
        // A mutation here has the authenticated private IPC token, not a web
        // origin/CSRF token. Its route handler still performs all validation and
        // capability-specific authorization/revision/mutation guards.
        await dispatchControlOperation(method, route, readBody, () => { }, (status, payload) => { response = { status, body: payload }; });
        if (!response)
            throw new Error("Desktop operation produced no result.");
        return response;
    };
    // Management is an in-process dispatcher behind an already-bound private
    // IPC socket. No TCP listener or HTTP dashboard is started by this module.
    const start = async () => {
        if (!state.active) {
            state.active = true;
            state.startedAt = new Date().toISOString();
        }
        return snapshot();
    };
    const close = async () => { state.active = false; };
    return Object.freeze({ start, close, snapshot, executeDesktop });
}
