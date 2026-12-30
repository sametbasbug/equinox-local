import { allowedDesktopUiOperation, controlPresentationView } from "./equinox-local-control-routes.mjs";
import path from "node:path";
import { sanitizeWorkflowOutput } from "./workflow-security.js";
import { EQUINOX_LOCAL_CONFIG_ERROR_CODES } from "./equinox-local-config.js";
import { TASK_CAPSULE_ERROR_CODES } from "./task-capsule-store.js";
import { REPAIR_RECIPE_IDS } from "./repair-engine.js";
import { normalizeTurnBudgetSettings } from "./turn-budget-controller.js";
import { AUTHENTICATED_HTTP_LIMITS, validateAuthenticatedHttpProfileInput, } from "./authenticated-http-integration.js";
const integer = (value) => typeof value === "number" && Number.isInteger(value);
const safeInteger = (value) => typeof value === "number" && Number.isSafeInteger(value);
const oneOf = (values, value) => typeof value === "string" && values.includes(value);
const isJsonRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const MAX_REQUEST_BYTES = 256 * 1024;
const REPAIR_RECIPE_ID_SET = new Set(REPAIR_RECIPE_IDS);
// IPC auto-refresh is read-only. It must not increment interactive request
// counters, but it does not grant a broader action to the renderer.
const CONTROL_CENTER_BACKGROUND_REFRESH_PATHS = new Set([
    "/api/v1/health", "/api/v1/status", "/api/v1/activity", "/api/v1/tasks", "/api/v1/assistant-task", "/api/v1/workspace/terminals", "/api/v1/workspace/skills", "/api/v1/workspace/connector-refresh",
    "/api/v1/onboarding", "/api/v1/doctor", "/api/v1/doctor/repairs", "/api/v1/turn-budget", "/api/v1/plugins",
    "/api/v1/integrations/peekaboo", "/api/v1/integrations/telegram",
    "/api/v1/files/import-settings", "/api/v1/integrations/telegram/pair",
    "/api/v1/integrations/http-profiles", "/api/v1/config", "/api/v1/update",
]);
function redactErrorMessage(value) {
    return sanitizeWorkflowOutput(value)
        .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+=*/giu, "Bearer [REDACTED]")
        .replace(/\b(authorization|token|secret|password|api[_-]?key|credential(?:token)?)\s*[:=]\s*[^\s,;]+/giu, "$1=[REDACTED]")
        .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)\b/gu, "[REDACTED_GITHUB_SECRET]")
        .replace(/\b\d{5,}:[A-Za-z0-9_-]{20,}\b/gu, "[REDACTED_TELEGRAM_TOKEN]")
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
    if (!isJsonRecord(body)) {
        throw badRequest("Config güncelleme gövdesi JSON nesnesi olmalı.");
    }
    const keys = Object.keys(body);
    if (keys.some((key) => !["expectedRevision", "config"].includes(key))) {
        throw badRequest("Config güncelleme gövdesinde desteklenmeyen alan var.");
    }
    if (typeof body.expectedRevision !== "string" || !/^[a-f0-9]{64}$/u.test(body.expectedRevision)) {
        throw badRequest("expectedRevision 64 karakterlik SHA-256 olmalı.");
    }
    if (!isJsonRecord(body.config)) {
        throw badRequest("config JSON nesnesi olmalı.");
    }
    return { expectedRevision: body.expectedRevision, config: body.config };
}
function validateBrowserSettings(body) {
    if (!isJsonRecord(body)) {
        throw badRequest("Browser settings body must be a JSON object.");
    }
    const keys = Object.keys(body);
    if (keys.some((key) => !["context", "expectedConnectionId", "enabled", "agentCursorEnabled", "agentCursorName"].includes(key)) ||
        !["enabled", "agentCursorEnabled", "agentCursorName"].some((key) => Object.hasOwn(body, key))) {
        throw badRequest("Browser settings body has no supported settings or contains an unsupported field.");
    }
    if (!oneOf(["agent", "user"], body.context)) {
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
    if (!isJsonRecord(body) || Object.keys(body).length !== 0) {
        throw badRequest(`${label} body must be an empty JSON object.`);
    }
    return body;
}
function validateExactObject(body, allowedKeys, label) {
    if (!isJsonRecord(body)) {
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
    if (typeof value.enabled !== "boolean" || !integer(value.cutoffMinutes))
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
    if (!oneOf(["GET", "POST", "PUT", "PATCH", "DELETE"], value.method)) {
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
        (!integer(value.timeoutMs) || value.timeoutMs < 1000 || value.timeoutMs > AUTHENTICATED_HTTP_LIMITS.maxTimeoutMs)) {
        throw badRequest("Authenticated HTTP test timeout is invalid.");
    }
    return value;
}
function validateDoctorRepairRequest(body) {
    if (!isJsonRecord(body)) {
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
    if (!isJsonRecord(body)) {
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
    const match = /^\/api\/v1\/tasks\/(task-[a-z0-9-]{6,80})(?:\/(complete|cancel|delete|continuation\/cancel|fresh-resume\/cancel|fresh-resume\/abandon|human-step\/resolve|steering|admission|worker|goal|schedule))?$/u.exec(pathname);
    if (!match)
        return null;
    return Object.freeze({ taskId: match[1], action: match[2] || null });
}
function validateTaskUpdateRequest(body) {
    if (!isJsonRecord(body))
        throw badRequest("Task update body must be a JSON object.");
    const allowed = new Set(["expectedRevision", "title", "objective", "completed", "next", "references"]);
    const keys = Object.keys(body);
    if (keys.some((key) => !allowed.has(key)))
        throw badRequest("Task update body contains an unsupported field.");
    if (!integer(body.expectedRevision) || body.expectedRevision < 1)
        throw badRequest("expectedRevision must be a positive integer.");
    if (typeof body.title !== "string" || body.title.trim().length < 1 || body.title.trim().length > 160)
        throw badRequest("Task title must be 1-160 characters.");
    if (typeof body.objective !== "string" || body.objective.trim().length < 1 || Buffer.byteLength(body.objective.trim(), "utf8") > 12 * 1024)
        throw badRequest("Task objective is invalid or too large.");
    for (const field of ["completed", "next"]) {
        const limit = field === "completed" ? 128 : 64;
        if (!Array.isArray(body[field]) || body[field].length > limit)
            throw badRequest(`${field} must be an array with at most ${limit} items.`);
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
        if (!oneOf(["project", "branch", "commit", "file", "url", "note"], reference.type))
            throw badRequest("Task reference type is unsupported.");
        if (typeof reference.label !== "string" || !reference.label.trim() || reference.label.trim().length > 120)
            throw badRequest("Task reference label is invalid.");
        if (typeof reference.value !== "string" || !reference.value.trim() || Buffer.byteLength(reference.value.trim(), "utf8") > 2048)
            throw badRequest("Task reference value is invalid.");
    }
    return body;
}
export function createEquinoxLocalControlApi({ configManager, getStatus = async () => ({}), getPresentation = null, getTurnBudget = null, updateTurnBudget = null, getDoctorStatus = async () => ({}), getDoctorRepairs = null, applyDoctorRepair = null, getConnectorRefresh = null, configureConnectorRefresh = null, disableConnectorRefresh = null, getWorkspaceSkills = null, previewWorkspaceSkill = null, readWorkspaceSkill = null, importWorkspaceSkill = null, enableWorkspaceSkill = null, removeWorkspaceSkill = null, getAssistantProjectContext = null, getWorkspaceReview = null, getTerminalDock = null, readTerminalDock = null, stopTerminalDock = null, getActivity = async () => [], getAssistantTask = null, getUpdateStatus = async () => ({}), getOnboardingStatus = async () => ({ available: false }), getTasks = null, getTask = null, updateTask = null, resolveTaskHumanStep = null, updateTaskSteering = null, updateTaskSchedule = null, updateTaskAdmission = null, updateTaskWorker = null, updateTaskGoal = null, completeTask = null, cancelTask = null, deleteTask = null, cancelTaskContinuation = null, cancelTaskFreshResume = null, abandonTaskFreshResume = null, checkForUpdates = null, applyUpdate = null, configureTunnel = null, pauseAgent = null, resumeAgent = null, restartRuntime = null, scheduleUninstall = null, chooseFolder = null, updateBrowserSettings = null, openAgentBrowser = null, getPeekabooStatus = null, getTelegramStatus = null, getWebImportSettings = null, updateWebImportDownloads = null, updateTelegramRemoteControl = null, updateTelegramDownloads = null, configureTelegram = null, startTelegramPairing = null, pollTelegramPairing = null, confirmTelegramPairing = null, cancelTelegramPairing = null, testTelegram = null, disconnectTelegram = null, getHttpProfiles = null, getPlugins = null, connectBrain = null, installBrain = null, disconnectBrain = null, setBrainSearch = null, setBrainWrite = null, setBrainLifecycle = null, setBrainBrowserLifecycle = null, syncBrain = null, brainPreferences = null, brainDiagnostics = null, brainPlanUpdate = null, brainApplyUpdate = null, brainContextReview = null, openBrainWeb = null, stopBrainWeb = null, setHttpProfileManagement = null, upsertHttpProfile = null, testHttpProfile = null, deleteHttpProfile = null, recordInternalError = null, } = {}) {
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
    const dispatchControlOperation = async (method, pathname, readBody, send) => {
        try {
            if (method === "GET" && pathname === "/api/v1/workspace/connector-refresh") {
                if (!getConnectorRefresh)
                    throw Object.assign(new Error("Connector refresh is unavailable."), { statusCode: 503 });
                send(200, { ok: true, refresh: await getConnectorRefresh() });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/workspace/connector-refresh") {
                const body = validateExactObject(await readBody(), ["action", "context", "url", "expectedRevision", "expectedHash", "enabled", "confirmed"], "Connector refresh");
                if (!safeInteger(body.expectedRevision) || body.expectedRevision < 0)
                    throw badRequest("Invalid connector refresh revision.");
                let result;
                if (body.action === "configure" && configureConnectorRefresh) {
                    if (!oneOf(["user", "agent"], body.context) || typeof body.url !== "string" || body.url.length > 256 || typeof body.expectedHash !== "string" || !/^[a-f0-9]{64}$/u.test(body.expectedHash) || typeof body.enabled !== "boolean")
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
            if (method === "GET" && pathname === "/api/v1/workspace/skills") {
                if (!getWorkspaceSkills)
                    throw Object.assign(new Error("Skill library is unavailable."), { statusCode: 503 });
                send(200, { ok: true, library: await getWorkspaceSkills() });
                return;
            }
            if (method === "POST" && pathname.startsWith("/api/v1/workspace/skills/")) {
                const action = pathname.slice("/api/v1/workspace/skills/".length);
                const callbacks = { preview: previewWorkspaceSkill, read: readWorkspaceSkill, import: importWorkspaceSkill, enable: enableWorkspaceSkill, remove: removeWorkspaceSkill };
                if (!Object.hasOwn(callbacks, action) || !callbacks[action])
                    throw badRequest("Skill action is unavailable.");
                const body = validateExactObject(await readBody(), action === "preview" ? ["source", "path"] : action === "read" ? ["id", "path"] : action === "import" ? ["source", "sha256", "name", "projectId", "id", "expectedRevision"] : action === "enable" ? ["id", "enabled", "expectedRevision"] : ["id", "expectedRevision"], "Skill library");
                if (action === "preview" || action === "import") {
                    if (typeof body.source !== "string" || body.source.length > 1024 || !path.isAbsolute(body.source))
                        throw badRequest("Choose an absolute skill folder.");
                }
                if (action !== "preview" && (action !== "import" || body.id !== undefined) &&
                    (typeof body.id !== "string" || !/^skill-[a-f0-9-]{36}$/u.test(body.id)))
                    throw badRequest("Invalid skill selection.");
                if (["import", "enable", "remove"].includes(action) && (!safeInteger(body.expectedRevision) || body.expectedRevision < 0))
                    throw badRequest("Invalid skill revision.");
                if (action === "import" && (typeof body.name !== "string" || !body.name.trim() || body.name.length > 100 || typeof body.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(body.sha256) ||
                    (body.projectId !== null && (typeof body.projectId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/u.test(body.projectId)))))
                    throw badRequest("Invalid skill import.");
                if (action === "enable" && typeof body.enabled !== "boolean")
                    throw badRequest("Invalid skill permission.");
                if (body.path !== undefined && (typeof body.path !== "string" || !body.path.length || body.path.length > 512))
                    throw badRequest("Invalid skill file.");
                const result = await callbacks[action](action === "preview" ? body.source : action === "read" ? body.id : body, body.path);
                if (["import", "enable", "remove"].includes(action))
                    state.mutationCount += 1;
                send(200, { ok: true, ...(["preview", "read"].includes(action) ? { skill: result } : { library: result }) });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/workspace/terminals") {
                if (typeof getTerminalDock !== "function")
                    throw Object.assign(new Error("Terminal Dock is unavailable."), { statusCode: 503 });
                send(200, { ok: true, dock: await getTerminalDock() });
                return;
            }
            if (method === "POST" && ["/api/v1/workspace/terminal-output", "/api/v1/workspace/terminal-stop"].includes(pathname)) {
                const stop = pathname.endsWith("/terminal-stop");
                const callback = stop ? stopTerminalDock : readTerminalDock;
                if (typeof callback !== "function")
                    throw Object.assign(new Error("Terminal Dock is unavailable."), { statusCode: 503 });
                const body = validateExactObject(await readBody(), stop ? ["kind", "id", "createdAt"] : ["kind", "id", "createdAt", "cursor", "fromStart"], "Managed session");
                if (!oneOf(["process", "terminal"], body.kind) || typeof body.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/u.test(body.id) ||
                    typeof body.createdAt !== "string" || body.createdAt.length > 40 || !Number.isFinite(Date.parse(body.createdAt)) ||
                    (body.cursor !== undefined && (!safeInteger(body.cursor) || body.cursor < 0)) ||
                    (body.fromStart !== undefined && (typeof body.fromStart !== "boolean" || body.cursor !== undefined)))
                    throw badRequest("Invalid managed session selection.");
                const result = await callback(body);
                if (stop)
                    state.mutationCount += 1;
                send(200, { ok: true, dock: result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/workspace/review") {
                if (typeof getWorkspaceReview !== "function")
                    throw Object.assign(new Error("Workspace review is unavailable."), { statusCode: 503 });
                const body = validateExactObject(await readBody(), ["projectId", "base", "file", "snapshot"], "Workspace review");
                if (typeof body.projectId !== "string" || !/^[a-zA-Z0-9._-]{1,64}$/u.test(body.projectId) ||
                    (body.base !== undefined && (typeof body.base !== "string" || !body.base || body.base.length > 200 || /[\u0000-\u0020\u007f]/u.test(body.base) || body.base.startsWith("-"))) ||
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
                const configSnapshot = configManager.persistedSnapshot();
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
            const presentationView = controlPresentationView(pathname);
            if (method === "GET" && presentationView) {
                if (typeof getPresentation !== "function")
                    throw Object.assign(new Error("Presentation projection unavailable."), { statusCode: 503 });
                send(200, { ok: true, ...await getPresentation(presentationView), controlCenter: snapshot() });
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
            if (method === "POST" && pathname === "/api/v1/workspace/assistant-project-context") {
                const body = validateExactObject(await readBody(), ["projectId"], "Assistant project context");
                if (!getAssistantProjectContext || typeof body.projectId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/u.test(body.projectId))
                    throw badRequest("Invalid Assistant project selection.");
                send(200, { ok: true, project: await getAssistantProjectContext(body.projectId) });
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
            if (method === "POST" && taskRoute?.action === "goal") {
                if (typeof updateTaskGoal !== "function") {
                    const error = new Error("Goal controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = validateExactObject(await readBody(), ["action", "expectedRevision", "expectedGoalRevision", "configuration"], "Goal action");
                if (!oneOf(["configure", "pause", "resume", "stop"], body.action) || !safeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !safeInteger(body.expectedGoalRevision) || body.expectedGoalRevision < 0)
                    throw badRequest("Invalid goal action.");
                if (body.action === "configure") {
                    const c = validateExactObject(body.configuration, ["objective", "reviewer", "reviewerModel"], "Goal configuration");
                    if (typeof c.objective !== "string" || !c.objective.trim() || c.objective.length > 1600 || c.reviewer !== undefined && typeof c.reviewer !== "boolean" || c.reviewerModel !== undefined && (c.reviewer !== true || typeof c.reviewerModel !== "string" || !c.reviewerModel.trim() || c.reviewerModel.length > 80))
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
                if (typeof updateTaskWorker !== "function") {
                    const error = new Error("Worker controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = validateExactObject(await readBody(), ["action", "expectedRevision", "expectedWorkerRevision", "expectedAdmissionRevision", "text"], "Worker message");
                if (body.action !== "message" || !safeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !safeInteger(body.expectedWorkerRevision) || body.expectedWorkerRevision < 1 ||
                    !safeInteger(body.expectedAdmissionRevision) || body.expectedAdmissionRevision < 1 ||
                    typeof body.text !== "string" || !body.text.trim() || body.text.length > 2400 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(body.text))
                    throw badRequest("Invalid worker message.");
                const result = await updateTaskWorker(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action === "admission") {
                if (typeof updateTaskAdmission !== "function") {
                    const error = new Error("Managed admission controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = validateExactObject(await readBody(), ["action", "expectedRevision", "expectedAdmissionRevision"], "Managed admission");
                if (!oneOf(["sleep", "start"], body.action) || !safeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !safeInteger(body.expectedAdmissionRevision) || body.expectedAdmissionRevision < 0)
                    throw badRequest("Invalid managed admission action.");
                const result = await updateTaskAdmission(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action === "schedule") {
                if (!updateTaskSchedule)
                    throw Object.assign(new Error("Scheduled tasks are unavailable."), { statusCode: 503 });
                const body = validateExactObject(await readBody(), ["action", "expectedRevision", "expectedScheduleRevision", "configuration"], "Schedule action");
                if (!oneOf(["configure", "cancel", "pause", "resume", "run_now"], body.action) || !safeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !safeInteger(body.expectedScheduleRevision) || body.expectedScheduleRevision < 0)
                    throw badRequest("Invalid schedule action.");
                if (body.action === "configure") {
                    const c = validateExactObject(body.configuration, ["localStart", "repeat", "missed", "text", "timeZone", "intervalHours"], "Schedule configuration");
                    if (typeof c.localStart !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(c.localStart) ||
                        (c.timeZone !== undefined && (typeof c.timeZone !== "string" || !c.timeZone.length || c.timeZone.length > 100)) ||
                        (c.repeat === "hours" ? (!integer(c.intervalHours) || c.intervalHours < 1 || c.intervalHours > 24) : c.intervalHours !== undefined) ||
                        !oneOf(["once", "hours", "daily", "weekdays", "weekly"], c.repeat) || !oneOf(["skip", "run-once"], c.missed) || typeof c.text !== "string" || !c.text.trim() || c.text.length > 1200)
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
                if (typeof updateTaskSteering !== "function") {
                    const error = new Error("Steering controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = await readBody();
                if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !["action", "expectedRevision", "expectedSteeringRevision", "text", "itemId"].includes(key)) ||
                    !oneOf(["enqueue", "cancel"], body.action) || !safeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !safeInteger(body.expectedSteeringRevision) || body.expectedSteeringRevision < 0 ||
                    (body.action === "enqueue" ? (typeof body.text !== "string" || !body.text.trim() || body.text.length > 1200 || body.itemId !== undefined) :
                        (body.text !== undefined || typeof body.itemId !== "string" || !/^steer-[a-z0-9-]{6,80}$/u.test(body.itemId))))
                    throw badRequest("Invalid steering action.");
                const result = await updateTaskSteering(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action === "human-step/resolve") {
                if (typeof resolveTaskHumanStep !== "function") {
                    const error = new Error("Human step controls are unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                const body = await readBody();
                if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !["stepId", "expectedRevision", "outcome", "note", "resume"].includes(key)) ||
                    typeof body.stepId !== "string" || !/^step-[a-z0-9-]{6,80}$/u.test(body.stepId) || !safeInteger(body.expectedRevision) || body.expectedRevision < 1 ||
                    !oneOf(["done", "skipped"], body.outcome) || typeof body.resume !== "boolean" ||
                    (body.note !== undefined && (typeof body.note !== "string" || Buffer.byteLength(body.note, "utf8") > 2048)))
                    throw badRequest("Invalid human step resolution.");
                const result = await resolveTaskHumanStep(taskRoute.taskId, body);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && taskRoute?.action) {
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
            if (method === "GET" && pathname === "/api/v1/integrations/peekaboo") {
                if (typeof getPeekabooStatus !== "function") {
                    const error = new Error("Peekaboo integration status is unavailable.");
                    error.statusCode = 503;
                    throw error;
                }
                send(200, { ok: true, peekaboo: await getPeekabooStatus() });
                return;
            }
            if (method === "GET" && pathname === "/api/v1/plugins") {
                if (!getPlugins)
                    throw badRequest("Plugin catalog is unavailable.");
                send(200, { ok: true, plugins: await getPlugins() });
                return;
            }
            if (method === "POST" && ["/api/v1/plugins/brain/connect", "/api/v1/plugins/brain/install"].includes(pathname)) {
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
                const body = await readBody();
                if (!setBrainSearch || !body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean")
                    throw badRequest("Invalid memory search preference.");
                const plugins = await setBrainSearch(body.enabled);
                state.mutationCount += 1;
                send(200, { ok: true, plugins });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/write-access") {
                const body = await readBody();
                if (!setBrainWrite || !body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean")
                    throw badRequest("Invalid memory writing preference.");
                const plugins = await setBrainWrite(body.enabled);
                state.mutationCount += 1;
                send(200, { ok: true, plugins });
                return;
            }
            if (method === "POST" && ["/api/v1/plugins/brain/lifecycle-access", "/api/v1/plugins/brain/browser-lifecycle-access"].includes(pathname)) {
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
                const body = await readBody();
                if (!brainContextReview || !body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => !["query", "project"].includes(k)) || typeof body.query !== "string" || !body.query.trim() || body.query.length > 2000 || (body.project !== undefined && (typeof body.project !== "string" || !body.project.trim() || body.project.length > 160)))
                    throw badRequest("Invalid memory topic.");
                const context = await brainContextReview({ query: body.query.trim(), ...(body.project === undefined ? {} : { project: body.project.trim() }), limit: 5, budget: 5000 });
                send(200, { ok: true, context });
                return;
            }
            if (method === "POST" && ["/api/v1/plugins/brain/web/open", "/api/v1/plugins/brain/web/stop"].includes(pathname)) {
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
                const body = await readBody();
                if (!brainPlanUpdate || !body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length)
                    throw badRequest("Invalid Brain update review request.");
                send(200, { ok: true, ...await brainPlanUpdate() });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/update/apply") {
                const body = await readBody();
                if (!brainApplyUpdate || !body || Object.keys(body).length !== 1 || typeof body.planId !== "string")
                    throw badRequest("Review the Brain update first.");
                const result = await brainApplyUpdate(body.planId);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/diagnostics") {
                if (!brainDiagnostics)
                    throw badRequest("Brain diagnostics are unavailable.");
                const result = await brainDiagnostics();
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/preferences") {
                const body = await readBody();
                if (!brainPreferences || !body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => k !== "profile") || (body.profile !== undefined && !oneOf(["normal", "economical", "manual"], body.profile)))
                    throw badRequest("Invalid Brain preference request.");
                const result = await brainPreferences(body.profile);
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/sync") {
                if (!syncBrain)
                    throw badRequest("Brain index refresh is unavailable.");
                const result = await syncBrain();
                state.mutationCount += 1;
                send(200, { ok: true, ...result });
                return;
            }
            if (method === "POST" && pathname === "/api/v1/plugins/brain/disconnect") {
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
    // This entrypoint is bound only to the existing current-user token-authenticated
    // CLI IPC server. It is never exposed as an HTTP route or an agent capability.
    const executeDesktop = async (value) => {
        if (!isJsonRecord(value) ||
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
        if (!(backgroundRefresh && (CONTROL_CENTER_BACKGROUND_REFRESH_PATHS.has(route) || controlPresentationView(route) !== null || /^\/api\/v1\/tasks\/task-[a-z0-9-]{6,80}$/u.test(route))))
            state.requestCount += 1;
        let response;
        const readBody = async () => {
            if (typeof body !== "string" || body.length === 0)
                throw badRequest("JSON request body cannot be empty.");
            try {
                const parsed = JSON.parse(body);
                if (!isJsonRecord(parsed))
                    throw new Error("Object required");
                return parsed;
            }
            catch {
                throw badRequest("Invalid desktop JSON request body; expected an object.");
            }
        };
        // A mutation here has the authenticated private IPC token, not a web
        // origin/CSRF token. Its route handler still performs all validation and
        // capability-specific authorization/revision/mutation guards.
        await dispatchControlOperation(method, route, readBody, (status, payload) => { response = { status, body: payload }; });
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
