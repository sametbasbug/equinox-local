import { localeForLanguage, normalizeLanguage, SUPPORTED_LANGUAGES, translateDoctorDetail, translateRuntimeEventMessage, translateUiText, } from "./equinox-control-center-localization.js";
const instructionFieldIds = ["instructions", "nickname", "occupation", "about"];
const instructionFieldLabels = { instructions: "ChatGPT instructions", nickname: "Nickname", occupation: "Occupation", about: "More about you" };
const pluginPermissionLevel = (id) => /^plugin-permission:[0-3]$/u.test(id) ? Number(id.slice(-1)) : null;
const narrowerPluginPermission = (from, to) => from > 0 && to === 0 || from === 3 && to < 3;
const pluginPermissionLabels = ["Always ask", "Allow read-only tools", "Allow low-risk tools (Default)", "Allow all tools (High risk)"];
const $ = (id) => document.getElementById(id);
const LANGUAGE_STORAGE_KEY = "equinox-local-control-center-language";
const THEME_STORAGE_KEY = "equinox-local-control-center-theme";
const CHAT_ACCENT_STORAGE_KEY = "equinox-local-control-center-accent";
const DEFAULT_CHAT_ACCENT = "#8B6CF0";
const SECTION_STORAGE_KEY = "equinox-local-control-center-last-section";
const NAVIGATION_SHORTCUTS = Object.freeze({
    Digit1: "dashboard",
    Digit2: "projects",
    Digit3: "tasks",
    Digit4: "browser",
    Digit5: "chat",
    Digit6: "permissions",
    Digit7: "integrations",
    Digit8: "activity",
});
const SUPPORTED_THEMES = new Set(["system", "light", "dark"]);
const systemThemeMedia = window.matchMedia("(prefers-color-scheme: dark)");
const compactTaskMedia = window.matchMedia("(max-width: 1000px)");
const EQUINOX_BROWSER_STORE_URL = "https://chromewebstore.google.com/detail/equinox-browser/npdneefcobilfkjlihghjgjnknenhfoj";
function isAbsoluteLocalFolderPath(value) {
    if (typeof value !== "string" || !value || value.length > 1024)
        return false;
    if (value.startsWith("/") && value !== "/")
        return true;
    if (/^[A-Za-z]:[\\/](?!$)/u.test(value))
        return true;
    return /^\\\\[^\\/]+[\\/][^\\/]+[\\/].+/u.test(value);
}
async function pickLocalFolder() {
    if (!window.equinoxShell?.pickFolder)
        throw new Error("Native folder selection is unavailable.");
    return window.equinoxShell.pickFolder();
}
function normalizeTheme(value) {
    return SUPPORTED_THEMES.has(value) ? value : "system";
}
function initialTheme() {
    try {
        const stored = localStorage.getItem(THEME_STORAGE_KEY);
        if (SUPPORTED_THEMES.has(stored))
            return stored;
    }
    catch {
        // A blocked localStorage must not prevent Control Center from loading.
    }
    return "system";
}
function resolvedTheme(theme = state?.theme || "system") {
    return theme === "system" ? (systemThemeMedia.matches ? "dark" : "light") : theme;
}
function applyTheme() {
    const preference = normalizeTheme(state.theme);
    const resolved = resolvedTheme(preference);
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themePreference = preference;
    document.documentElement.style.colorScheme = resolved;
    // Synchronize Electron's app-scoped color scheme for the separate preview
    // window; the provider's own explicit theme setting remains authoritative.
    window.equinoxShell?.setAppearance(preference);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta)
        themeMeta.content = resolved === "dark" ? "#222224" : "#f5f5f5";
    for (const button of document.querySelectorAll("[data-theme-value]")) {
        const active = button.dataset.themeValue === preference;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", active ? "true" : "false");
    }
}
function setTheme(nextTheme, { persist = true } = {}) {
    state.theme = normalizeTheme(nextTheme);
    if (persist) {
        try {
            localStorage.setItem(THEME_STORAGE_KEY, state.theme);
        }
        catch {
            // Theme selection still applies for the current page if storage is unavailable.
        }
    }
    applyTheme();
}
function normalizeChatAccent(value) {
    return typeof value === "string" && /^#[0-9a-fA-F]{6}$/u.test(value) ? value.toUpperCase() : DEFAULT_CHAT_ACCENT;
}
function initialChatAccent() {
    try {
        return normalizeChatAccent(localStorage.getItem(CHAT_ACCENT_STORAGE_KEY));
    }
    catch {
        return DEFAULT_CHAT_ACCENT;
    }
}
let chatAccent = initialChatAccent();
function applyChatAccent() {
    document.documentElement.style.setProperty("--equinox-user-accent", chatAccent);
    for (const button of document.querySelectorAll("[data-chat-accent]")) {
        const active = button.dataset.chatAccent?.toUpperCase() === chatAccent;
        button.setAttribute("aria-pressed", String(active));
        button.classList.toggle("is-active", active);
    }
    const input = document.getElementById("chat-accent-custom");
    if (input)
        input.value = chatAccent.toLowerCase();
    void window.equinoxShell?.setChatAccent(chatAccent).catch(() => { });
}
function setChatAccent(value) {
    chatAccent = normalizeChatAccent(value);
    try {
        localStorage.setItem(CHAT_ACCENT_STORAGE_KEY, chatAccent);
    }
    catch { /* The selected color still works for this session. */ }
    applyChatAccent();
}
function initialLanguage() {
    try {
        const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
        if (SUPPORTED_LANGUAGES.includes(stored))
            return stored;
    }
    catch {
        // A blocked localStorage must not prevent Control Center from loading.
    }
    try {
        const native = window.equinoxShell?.getLanguage();
        if (native === "en" || native === "tr")
            return native;
    }
    catch { /* Native preference is optional; locale remains the fallback. */ }
    return String(navigator.language || "").toLowerCase().startsWith("tr") ? "tr" : "en";
}
function notifyNativeLanguage() {
    try {
        window.equinoxShell?.setLanguage(state.language);
    }
    catch {
        // The embedded UI keeps local preference even if the native bridge fails.
    }
}
const state = {
    language: initialLanguage(),
    theme: initialTheme(),
    activeSection: "dashboard",
    plugins: null, pluginsLoaded: false, pluginsBusy: false, pluginsError: "",
    setupMode: false,
    lastRefreshedAt: null,
    refreshAllBusy: false,
    config: null,
    revision: null,
    status: null,
    health: null,
    doctor: null,
    doctorBusy: false,
    doctorRepairs: null,
    doctorRepairBusy: false,
    doctorRepairResult: null,
    activity: [],
    tasks: [],
    selectedTaskId: null,
    taskDraft: null,
    taskDraftDirty: false,
    taskBusy: false,
    taskReadGeneration: 0, // Reject list reads spanning an explicit task action.
    update: null,
    updateBusy: false,
    updateApplyBusy: false,
    onboarding: null,
    onboardingBusy: false,
    onboardingReconnectTimer: null,
    uninstallBusy: false,
    uninstallScheduled: false,
    telegram: null,
    webFileTransfer: null,
    telegramBotToken: "",
    telegramPairingPollBusy: false,
    telegramSetupSkipped: false,
    httpProfiles: null,
    httpProfileDraft: null,
    httpProfileBusy: false,
    httpProfileTestResults: {},
    browserDraft: null,
    browserDraftBaseline: null,
    browserSettingsTarget: "user",
    browserSettingsDirty: false,
    browserSettingsBusy: false,
    agentBrowserBusy: false,
    integrationBusy: false,
    pickerBusy: false,
    restartBusy: false,
    agentControlBusy: false,
    turnBudget: null,
    turnBudgetDraft: null,
    turnBudgetDirty: false,
    turnBudgetBusy: false,
    runtimeRestartTimer: null,
    dirty: false,
    restartRequired: false,
    dialogMode: null,
    dialogKind: "project",
    editingId: null,
    toastTimer: null,
    autoRefreshLiveBusy: false,
    autoRefreshMediumBusy: false,
    autoRefreshSlowBusy: false,
    lastAutoRefreshAt: 0,
};
// A section change invalidates old view-specific replies. The current view
// obtains its own bounded snapshot immediately, not when the next timer fires.
let liveViewEpoch = 0;
let browserViewReady = false;
let liveStatusAvailable = false;
let agentOwnerReceipt = null;
let agentStatusKnown = false;
let agentSafetyPending = null;
function observeAgentSafety(response) {
    agentOwnerReceipt = typeof response.agentOwnerReceipt === "string" ? response.agentOwnerReceipt : null;
    agentStatusKnown = response.agentStatusKnown === true;
    agentSafetyPending = response.agentSafetyPending === "pause" || response.agentSafetyPending === "resume"
        ? response.agentSafetyPending : null;
}
let legacyDevelopmentRuntime = false;
const AUTO_REFRESH_LIVE_MS = 3_000;
const AUTO_REFRESH_MEDIUM_MS = 60_000;
const AUTO_REFRESH_SLOW_MS = 60_000;
const AUTO_REFRESH_FOCUS_DEBOUNCE_MS = 750;
function localizeUiText(value) {
    return translateUiText(value, state.language);
}
const DYNAMIC_TEXT_IDS = new Set([
    "sidebar-health-label", "sidebar-version", "sidebar-update-indicator", "section-title", "section-summary", "last-refreshed",
    "task-return-context", "task-return-checkpoint", "task-return-next", "task-return-reason", "chat-identity-feedback", "command-history-status", "native-turn-budget", "agent-control-button", "restart-runtime-button", "onboarding-copy", "onboarding-badge", "setup-runtime-status",
    "setup-workspace-status", "setup-browser-status", "setup-tunnel-status", "setup-telegram-status", "setup-telegram-detail", "onboarding-connect-button",
    "runtime-health-badge", "overview-copy", "runtime-version", "runtime-uptime", "browser-status", "browser-version",
    "peekaboo-status", "peekaboo-detail", "api-status", "api-detail", "project-count", "folder-count",
    "default-project", "health-event-count",
    "health-evaluated-at", "doctor-title", "doctor-badge", "doctor-copy", "doctor-list", "doctor-summary",
    "doctor-checked-at", "doctor-fix-title", "doctor-fix-summary", "doctor-fix-copy", "doctor-repair-list", "doctor-repair-result", "update-title", "update-badge", "update-copy", "update-version", "update-target-version", "update-checked-at",
    "update-main-current", "update-main-target", "update-main-distance", "update-main-summaries",
    "check-update-button", "install-update-button", "root-count-label", "dirty-state", "project-list",
    "default-project-select", "workspace-project-select", "downloads-root-select",
    "save-config-button", "agent-browser-page-badge", "agent-browser-page-version", "agent-browser-connected-at",
    "agent-browser-control-state", "open-agent-browser-button", "agent-browser-note", "browser-page-badge", "browser-page-version", "browser-connected-at",
    "browser-control-state", "apply-browser-settings", "browser-settings-note", "permissions-list", "agent-access-badge",
    "draft-dialog-copy", "draft-dialog-save", "task-draft-note", "chat-provider-status",
    "assistant-native-title", "assistant-native-status", "assistant-native-history-note", "assistant-native-welcome",
    "assistant-native-work-test", "assistant-native-work-test-status", "assistant-native-work-test-prepare", "assistant-native-work-test-inspect", "assistant-native-work-test-submit", "assistant-native-work-test-observe", "assistant-native-work-test-close", "assistant-native-empty-note", "assistant-native-notice", "assistant-native-home-avatar", "assistant-native-home-name",
    "assistant-native-account-name", "assistant-native-account-avatar", "assistant-native-account-caption",
    "assistant-native-progress-label", "assistant-native-model-label", "assistant-native-effort-label", "assistant-provider-note", "assistant-native-reconcile-note",
    "agent-control-badge", "agent-control-copy", "active-terminal-count", "active-process-count", "active-work-count",
    "turn-budget-badge", "turn-budget-copy", "turn-budget-elapsed", "turn-budget-remaining", "turn-budget-stage", "turn-budget-fallback-reset", "auto-continue-max-hops", "save-turn-budget-button",
    "local-execution-badge", "save-agent-access-button", "uninstall-badge",
    "uninstall-confirmation-help", "uninstall-button", "integration-list", "request-count", "mutation-count",
    "activity-event-count", "activity-timeline", "dialog-title", "dialog-error", "choose-folder-button",
    "error-message", "toast",
]);
const staticTextEntries = [];
const staticAttributeEntries = [];
function captureStaticTranslatables() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
        const node = walker.currentNode;
        const source = node.nodeValue || "";
        if (!source.trim())
            continue;
        const owner = node.parentElement?.closest?.("[id]");
        if (owner && DYNAMIC_TEXT_IDS.has(owner.id))
            continue;
        staticTextEntries.push({ node, source });
    }
    for (const element of document.querySelectorAll("[placeholder], [aria-label], [title]")) {
        for (const attribute of ["placeholder", "aria-label", "title"]) {
            const source = element.getAttribute(attribute);
            if (source)
                staticAttributeEntries.push({ element, attribute, source });
        }
    }
}
function applyStaticLanguage() {
    document.documentElement.lang = state.language;
    document.title = localizeUiText("Equinox Local Control Center");
    renderChatLoadState();
    for (const entry of staticTextEntries) {
        const leading = entry.source.match(/^\s*/u)?.[0] || "";
        const trailing = entry.source.match(/\s*$/u)?.[0] || "";
        entry.node.nodeValue = `${leading}${localizeUiText(entry.source.trim())}${trailing}`;
    }
    for (const entry of staticAttributeEntries) {
        entry.element.setAttribute(entry.attribute, localizeUiText(entry.source));
    }
    const select = $("language-select");
    if (select)
        select.value = state.language;
    renderAssistantPresentation();
}
function renderLastRefreshed() {
    setText("last-refreshed", state.lastRefreshedAt
        ? `Refreshed ${new Intl.DateTimeFormat(localeForLanguage(state.language), { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(state.lastRefreshedAt)}`
        : "Not refreshed yet");
}
function localizeDoctorDetail(item) {
    return translateDoctorDetail(item, state.language);
}
function localizeRuntimeEventMessage(message) {
    return translateRuntimeEventMessage(message, state.language);
}
function setLanguage(nextLanguage, { persist = true } = {}) {
    const language = normalizeLanguage(nextLanguage);
    state.language = language;
    notifyNativeLanguage();
    if (persist) {
        try {
            localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
        }
        catch {
            // Language selection still applies for the current page if storage is unavailable.
        }
    }
    applyStaticLanguage();
    if (state.config)
        renderAll();
    const draftStatus = state.dirty ? "Unsaved changes" : state.restartRequired ? "Saved · restart required" : "No unsaved changes";
    setBadge("dirty-state", draftStatus, state.dirty || state.restartRequired ? "warn" : "neutral");
    setText("save-config-button", "Save configuration");
    switchSection(state.activeSection);
    renderLastRefreshed();
    if (state.dialogMode) {
        const isProject = state.dialogKind === "project";
        const isEdit = state.dialogMode === "edit";
        setText("dialog-title", `${isEdit ? "Edit" : "Add"} ${isProject ? "project" : "read-only folder"}`);
    }
}
const sections = {
    setup: { title: "Setup Equinox Local" },
    dashboard: { title: "Overview" },
    projects: {
        title: "Projects & folders",
        summary: "Manage named projects and read-only folders for structured tools.",
    },
    tasks: {
        title: "Tasks",
        summary: "Review saved checkpoints and manage how tasks continue.",
    },
    browser: {
        title: "Browser",
        summary: "Manage the agent’s isolated browser and your personal Chrome separately.",
    },
    chat: { title: "Assistant" },
    plugins: { title: "Catalog", summary: "Manage connected tools, skills and shared memory." },
    brain: { title: "Equinox Brain", summary: "Manage your connected memory vault." },
    permissions: {
        title: "Safety & access",
        summary: "Review active work and decide what the agent can access.",
    },
    integrations: {
        title: "Services",
        summary: "Check local capabilities and manage their connections.",
    },
    activity: {
        title: "Activity",
        summary: "See live tool calls, managed sessions and recent runtime events.",
    },
};
function clone(value) {
    return structuredClone(value);
}
function setText(id, value) {
    const element = $(id);
    if (element)
        element.textContent = localizeUiText(value ?? "—");
}
function setDot(id, tone) {
    const element = $(id);
    if (!element)
        return;
    element.className = `status-dot is-${tone}`;
}
function setBadge(elementOrId, text, tone = "neutral") {
    const element = typeof elementOrId === "string" ? $(elementOrId) : elementOrId;
    if (!element)
        return;
    element.textContent = localizeUiText(text);
    element.className = `badge ${tone}`;
}
function toneForHealth(healthState) {
    if (healthState === "HEALTHY")
        return "good";
    if (healthState === "RECOVERING" || healthState === "DEGRADED")
        return "warn";
    if (healthState === "ATTENTION REQUIRED")
        return "bad";
    return "neutral";
}
function dotToneForHealth(healthState) {
    const tone = toneForHealth(healthState);
    return tone === "good" ? "good" : tone === "warn" ? "warn" : tone === "bad" ? "bad" : "neutral";
}
function formatDate(value) {
    if (!value)
        return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return String(value);
    return new Intl.DateTimeFormat(localeForLanguage(state.language), {
        dateStyle: "medium",
        timeStyle: "short",
    }).format(date);
}
function formatUptime(totalSeconds) {
    if (!Number.isFinite(totalSeconds) || totalSeconds < 0)
        return localizeUiText("Uptime unavailable");
    const seconds = Math.round(totalSeconds);
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (days > 0)
        return localizeUiText(`${days}d ${hours}h uptime`);
    if (hours > 0)
        return localizeUiText(`${hours}h ${minutes}m uptime`);
    return localizeUiText(`${Math.max(1, minutes)}m uptime`);
}
async function requestJson(path, options = {}) {
    const native = window.equinoxShell?.requestJson;
    if (!native)
        throw new Error("The Equinox Local desktop IPC bridge is unavailable.");
    const result = await native({
        path,
        method: options.method || "GET",
        backgroundRefresh: options.backgroundRefresh === true,
        ...(options.body !== undefined ? { body: options.body } : {}),
        ...(options.ownerReceipt !== undefined ? { ownerReceipt: options.ownerReceipt } : {}),
    });
    if (![200, 202].includes(result.status) || result.body?.ok === false) {
        throw new Error(result.body?.error || `${path} failed with status ${result.status}.`);
    }
    return result.body;
}
async function mutationJson(path, method, body) {
    return requestJson(path, { method, body: JSON.stringify(body) });
}
function showError(error) {
    setText("error-message", error instanceof Error ? error.message : String(error));
    $("error-banner").hidden = false;
}
function clearError() {
    $("error-banner").hidden = true;
    setText("error-message", "");
}
function chooseDraftAction(message, saveLabel, canSave) {
    const dialog = $("draft-dialog");
    if (dialog.open)
        return Promise.resolve("stay");
    setText("draft-dialog-copy", message);
    setText("draft-dialog-save", saveLabel);
    $("draft-dialog-save").hidden = !canSave;
    dialog.returnValue = "stay";
    dialog.showModal();
    return new Promise(resolve => dialog.addEventListener("close", () => resolve(dialog.returnValue), { once: true }));
}
function showToast(message) {
    const toast = $("toast");
    toast.textContent = localizeUiText(message);
    toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
        toast.hidden = true;
    }, 3200);
}
function markDirty() {
    if (state.restartRequired)
        return;
    state.dirty = true;
    setBadge("dirty-state", "Unsaved changes", "warn");
    setText("save-config-button", "Save configuration");
    $("save-config-button").disabled = false;
    if ($("save-agent-access-button")) {
        setText("save-agent-access-button", "Save access settings");
        $("save-agent-access-button").disabled = false;
    }
}
function markClean() {
    state.dirty = false;
    setBadge("dirty-state", "No unsaved changes", "neutral");
    setText("save-config-button", "Save configuration");
    $("save-config-button").disabled = true;
    if ($("save-agent-access-button")) {
        setText("save-agent-access-button", "Save access settings");
        $("save-agent-access-button").disabled = true;
    }
}
function setConfigEditingEnabled(enabled) {
    const ids = [
        "add-folder-button",
        "add-project-button",
        "default-project-select",
        "workspace-project-select",
        "downloads-root-select",
        "agent-files-access",
        "agent-terminal-access",
        "agent-desktop-access",
        "agent-web-access",
    ];
    for (const id of ids) {
        const element = $(id);
        if (element)
            element.disabled = !enabled;
    }
    for (const button of document.querySelectorAll(".project-actions button")) {
        button.disabled = !enabled || button.dataset.locked === "true";
    }
    if (!enabled)
        $("save-config-button").disabled = true;
    if (!enabled && $("save-agent-access-button"))
        $("save-agent-access-button").disabled = true;
}
// Keep the native view aligned with this document's actual host rectangle.
// Local modal dialogs must never be covered by the remote child view.
let lastEmbeddedLayout = "null";
let chatStatusRevision = 0;
let chatLoadState = "loading";
let nativeBudgetExpiry;
function renderNativeTurnBudget(remainingMs) {
    clearTimeout(nativeBudgetExpiry);
    const label = $("native-turn-budget");
    if (remainingMs === null || state.activeSection !== "chat" || !assistantPresentationActive || (assistantProviderOpen ? chatLoadState !== "ready" : !assistantReadySnapshot(assistantPresentationSnapshot?.snapshot))) {
        label.hidden = true;
        label.textContent = "";
        return;
    }
    const minutes = Math.ceil(remainingMs / 60_000);
    label.textContent = state.language === "tr" ? `${minutes} dk kaldı` : `${minutes} min left`;
    label.hidden = false;
    nativeBudgetExpiry = setTimeout(() => renderNativeTurnBudget(null), 2_500);
}
function renderChatLoadState(value = chatLoadState) {
    chatLoadState = value;
    if (value !== "ready" && assistantProviderOpen)
        renderNativeTurnBudget(null);
    $("chat-provider-fallback").hidden = value === "ready";
    $("chat-provider-retry").hidden = value !== "offline" && value !== "failed";
    setText("chat-provider-status", value === "offline"
        ? "The computer appears to be offline. Check your network connection and try again."
        : value === "failed" ? "ChatGPT could not be opened." : "Loading ChatGPT…");
}
function syncEmbeddedChatLayout() {
    const bridge = window.equinoxShell?.setEmbeddedChatBounds;
    if (!bridge)
        return;
    const host = $("chat-provider-host");
    syncAssistantPresentation();
    const visible = assistantPresentationActive && assistantProviderOpen && !assistantNativeAction && !!assistantSelectedTab;
    const r = host.getBoundingClientRect();
    const bounds = visible && r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    const key = bounds ? JSON.stringify([assistantSelectedTab, bounds]) : "null";
    if (!assistantPresentationActive)
        renderNativeTurnBudget(null);
    if (key === lastEmbeddedLayout)
        return;
    lastEmbeddedLayout = key;
    const revision = chatStatusRevision;
    void bridge(bounds, assistantSelectedTab).then(value => {
        if (value && lastEmbeddedLayout === key && revision === chatStatusRevision) {
            renderChatLoadState(value);
            renderAssistantPresentation();
        }
    }).catch(() => {
        if (lastEmbeddedLayout !== key)
            return;
        lastEmbeddedLayout = "";
        if (bounds) {
            renderChatLoadState("failed");
            renderAssistantPresentation();
        }
    });
}
let assistantPresentationActive = false, assistantPresentationDisposed = false;
let assistantPresentationEpoch = 0, assistantPresentationBusy = false;
let assistantPresentationTimer;
let assistantPresentationSnapshot = null;
// Rendering evidence is separately retained only for the exact selected route.
// Mutations always use the fresh current snapshot/token, never this display.
let assistantDisplaySnapshot = null;
let assistantAwaitingRefresh = "";
const assistantMenuAnchors = {
    model: "assistant-native-model", effort: "assistant-native-effort", files: "assistant-native-attachments", account: "assistant-native-account", history: "assistant-native-history"
};
const assistantMenuRecoveryTargets = new Map();
let assistantLastMenuDiagnostic = null;
const assistantMenuReasonCodes = new Set([
    "unavailable", "selection_changed", "composer_busy", "provider_unavailable", "provider-changed",
    "native-menu-unavailable", "native-menu-active", "native-menu-stale", "native-menu-choice", "native-menu-document",
    "native-menu-trigger", "native-menu-unconfirmed", "native-menu-content", "native-menu-catalog", "native-menu-close",
    "native-menu-selection", "native-menu-selection-unconfirmed", "native-menu-effort-unconfirmed", "native-menu-tool-unconfirmed",
    "native-menu-remove-stale", "native-menu-remove-unconfirmed", "native-history-query-stale", "native-history-query-unconfirmed",
    "native-history-stale", "native-history-navigation-unconfirmed", "native-history-route-changed", "native-menu-recovery-unconfirmed", "native-menu-recovery-refused",
    "native-menu-recover-unconfirmed", "native-menu-recover-refused", "native-menu-recover-unavailable", "native-menu-recovery-unavailable",
    "account-settings-unavailable", "settings-unavailable", "settings-stale", "settings-choice", "settings-request", "settings-popup-close-unconfirmed",
    "settings-page-unavailable", "settings-selection-unconfirmed", "settings-selection-stale", "settings-navigation-unconfirmed",
    "settings-options-unconfirmed", "settings-multiselect-unconfirmed", "settings-value-unconfirmed", "unknown-menu-receipt"
]);
function assistantMenuReasonCode(reason) {
    // These diagnostics come from our fixed local adapter, not the provider.
    // Admit only its bounded static namespaces and the known main codes.
    return typeof reason === "string" && reason.length <= 100 && /^[a-z0-9_:-]+$/u.test(reason) &&
        (assistantMenuReasonCodes.has(reason) || /^(?:settings-|native-menu-|native-history-|pet-|voice-|project-menu-|sidebar-project-|project-rename-|project-pin-|project-settings-)[a-z0-9_:-]+$/u.test(reason)) ? reason : "unknown-menu-receipt";
}
function exactAssistantMenuRecovery() {
    const value = assistantPresentationSnapshot ?? assistantDisplaySnapshot, tabId = assistantSelectedTab;
    const target = tabId ? assistantMenuRecoveryTargets.get(tabId) : undefined;
    return target && value?.tabId === tabId && value.snapshot.route === target.route ? target : null;
}
function rememberAssistantMenuRecovery(target) {
    if (target.kind !== "account")
        assistantMenuRecoveryTargets.set(target.tabId, { tabId: target.tabId, route: target.route, kind: target.kind });
}
function clearAssistantMenuRecovery(target) {
    const previous = assistantMenuRecoveryTargets.get(target.tabId);
    if (previous?.route === target.route && previous.kind === target.kind)
        assistantMenuRecoveryTargets.delete(target.tabId);
}
function renderAssistantMenuDiagnostic(id, code) {
    const status = $(id);
    status.hidden = !code;
    status.textContent = code ? localizeUiText("Menu diagnostic") + ": " + code : "";
}
let assistantMenuState = null;
let assistantSendKeyPreference = null;
const assistantSendKeyField = "Send message";
function assistantSendKeyMode(value) {
    if (value === "Enter")
        return "enter";
    if (value === "⌘ + Enter for multiline prompts" || value === "Ctrl + Enter for multiline prompts")
        return "multiline";
    if (value === "⌘ + Enter always" || value === "Ctrl + Enter always")
        return "modified";
    return null;
}
function observedAssistantSendKey(menu) {
    if (menu.title !== "General" && menu.title !== "Genel" && menu.title !== assistantSendKeyField)
        return null;
    if (menu.title === assistantSendKeyField) {
        const rows = menu.items.filter(row => /^option:\d+$/u.test(row.id) && row.selected === true && row.kind === "choice");
        return { mode: rows.length === 1 ? assistantSendKeyMode(rows[0].label) : null };
    }
    const rows = menu.items.filter(row => /^control:\d+$/u.test(row.id) && row.label === assistantSendKeyField && row.kind === "submenu");
    return { mode: rows.length === 1 ? assistantSendKeyMode(rows[0].detail) : null };
}
function currentAssistantSendKeyMode() {
    const preference = assistantSendKeyPreference, current = assistantPresentationSnapshot ?? assistantDisplaySnapshot;
    if (!preference || !current || current.snapshot.reason === "sign-in")
        return "modified";
    return preference;
}
function assistantMacShortcut() { return /Mac/i.test(navigator.platform); }
function assistantKeySends(event, mode, text, mac) {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229 || event.altKey)
        return false;
    const modified = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    const plain = !event.metaKey && !event.ctrlKey;
    if (mode === "enter")
        return plain;
    if (mode === "multiline")
        return modified || plain && !/[\r\n]/u.test(text);
    return modified;
}
function renderAssistantSendShortcut(input) {
    const shortcut = document.querySelector(".assistant-native-shortcut");
    const mode = currentAssistantSendKeyMode();
    const modifier = assistantMacShortcut() ? "⌘ + Enter to send" : "Ctrl + Enter to send";
    shortcut.textContent = localizeUiText(mode === "enter" || mode === "multiline" && !/[\r\n]/u.test(input.value) ? "Enter to send" : modifier);
    shortcut.hidden = !input.value.trim();
}
let assistantAccountInertOwned = false;
let assistantDraftPanelOpen = false;
let assistantRequiredReview = null;
let assistantSignInBusy = false;
let assistantSelectedTab = null;
const assistantEphemeralTabs = new Set();
let temporaryDraftTab = null;
const temporaryDrafts = new Map();
const temporaryPending = new Map();
let assistantProviderOpen = false, assistantProviderReason = "";
let assistantProviderDetail = null;
let assistantInitialHydration = null;
const assistantHydratedTabs = new Set(), assistantHydrationDeadlines = new Map();
let assistantNativeAction = null;
let assistantReconcileBusy = false;
let assistantNativeNotice = "";
let assistantVisibleDraftKey = null;
let assistantProviderDraftKey = null;
let assistantAgentIdentity = { name: "Equinox", avatar: null };
let assistantHomeComposition = "portrait";
try {
    assistantHomeComposition = window.equinoxShell?.getAssistantHome?.() ?? "portrait";
}
catch { /* Default until Settings is available. */ }
const assistantDrafts = new Map();
const assistantUncertain = new Map();
const assistantExternalDraftTabs = new Set();
let assistantAttachmentReceiptView = null;
const assistantAttachmentPresence = new Set();
const assistantAttachmentPending = new Map();
const assistantAttachmentAcknowledged = new Map();
const assistantAttachmentTerminalSeen = new Map();
function assistantAttachmentRoute(value) {
    return typeof value === "string" && /^https:\/\/chatgpt\.com\/(?:|(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160})$/u.test(value);
}
function verifiedAssistantAttachment(value) {
    if (!value || !assistantAttachmentRoute(value.route) || typeof value.token !== "string" || !value.token || value.token.length > 256 || /[\u0000-\u001f\u007f]/u.test(value.token) ||
        !["pending", "ready", "uncertain", "sent", "removed"].includes(value.state) || !Array.isArray(value.files) || value.files.length > 20 ||
        value.state === "ready" && !value.files.length)
        return null;
    const names = new Set();
    let bytes = 0;
    for (const file of value.files) {
        if (!file || typeof file.name !== "string" || !file.name || file.name.length > 255 || /[\u0000-\u001f\u007f]/u.test(file.name) || file.name.includes("/") || file.name.includes("\\") ||
            names.has(file.name) || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > 512 * 1024 * 1024)
            return null;
        names.add(file.name);
        bytes += file.size;
    }
    if (bytes > 512 * 1024 * 1024)
        return null;
    return value;
}
function attachmentBlocksTab(tabId) {
    return !!tabId && (assistantAttachmentPresence.has(tabId) || assistantAttachmentPending.has(tabId));
}
function currentAssistantAttachment(freshOnly = false) {
    const current = assistantPresentationSnapshot;
    if (current?.tabId === assistantSelectedTab) {
        const attachment = verifiedAssistantAttachment(current.snapshot.attachment);
        return attachment?.route === current.snapshot.route ? attachment : null;
    }
    if (!freshOnly && assistantAttachmentReceiptView?.tabId === assistantSelectedTab)
        return assistantAttachmentReceiptView.attachment;
    return null;
}
function exactAttachmentRemainder(pending, next) {
    if (pending.operation !== "remove" || !pending.name || !pending.files || next.token === pending.token || next.route !== pending.route || next.state !== "ready")
        return false;
    const expected = pending.files.filter(file => file.name !== pending.name);
    return expected.length === pending.files.length - 1 && next.files.length === expected.length && expected.every(file => next.files.some(other => other.name === file.name && other.size === file.size));
}
function reconcileAttachmentObservation(tabId, attachment, route, ready = false) {
    const pending = assistantAttachmentPending.get(tabId);
    if (!attachment) {
        if (pending && pending.route === route && (pending.operation === "acknowledge" || pending.operation === "pick" && pending.recovered && ready)) {
            assistantAttachmentPending.delete(tabId);
            assistantAttachmentPresence.delete(tabId);
        }
        else if (!pending)
            assistantAttachmentPresence.delete(tabId);
        return;
    }
    assistantAttachmentPresence.add(tabId);
    if (attachment.state === "ready" && pending?.operation === "pick" && pending.route === attachment.route && pending.token !== attachment.token ||
        pending && exactAttachmentRemainder(pending, attachment))
        assistantAttachmentPending.delete(tabId);
    if (attachment.state !== "sent" && attachment.state !== "removed")
        return;
    const terminal = attachment.token + ":" + attachment.state;
    if (pending && (pending.token !== attachment.token || pending.route !== attachment.route && !(pending.operation === "send" && pending.route === "https://chatgpt.com/" && /^https:\/\/chatgpt\.com\/c\//u.test(attachment.route)) ||
        pending.operation !== "acknowledge" && (pending.operation !== "send" || attachment.state !== "sent") && (pending.operation !== "remove" || attachment.state !== "removed")))
        return;
    if (assistantAttachmentTerminalSeen.get(tabId) !== terminal) {
        assistantAttachmentTerminalSeen.set(tabId, terminal);
        if (attachment.state === "sent" && pending?.operation === "send" && pending.key && assistantDrafts.get(pending.key) === pending.text) {
            assistantDrafts.delete(pending.key);
            syncAssistantDraftPresence(tabId);
            if (assistantVisibleDraftKey === pending.key) {
                $("assistant-native-input").value = "";
                resizeAssistantInput();
            }
        }
        if (assistantSelectedTab === tabId)
            assistantNativeNotice = attachment.state === "sent" ? "Message and files sent." : "Selected files removed.";
    }
    if (pending?.operation !== "acknowledge")
        assistantAttachmentPending.delete(tabId);
}
function assistantAttachmentCanSend(attachment, text) {
    return attachment?.state === "ready" && !assistantAttachmentPending.has(assistantSelectedTab ?? "") && !!text.trim() && text.length <= 12000 && !/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(text);
}
const assistantDraftPresence = new Map();
const assistantMessageBlocks = new WeakMap();
const assistantMessageEvidence = new WeakMap();
const assistantActivityEvidence = new WeakMap();
function syncAssistantDraftPresence(tabId) {
    const hasDraft = hasAssistantTabDraft(tabId);
    if (assistantDraftPresence.get(tabId) === hasDraft)
        return;
    assistantDraftPresence.set(tabId, hasDraft);
    // Dirty state is a per-tab boolean only, never the draft text. Sending
    // changes in renderer order protects automatic continuation while typing.
    void window.equinoxShell?.assistantDraftPresence?.({ tabId, hasDraft }).catch(() => {
        // Retry only latest boolean presence on the next eligible render, never
        // the text or an assistant action.
        if (assistantDraftPresence.get(tabId) === hasDraft)
            assistantDraftPresence.delete(tabId);
    });
}
const assistantDraftKey = (tabId, route) => JSON.stringify([tabId, route]);
function hasAssistantTabDraft(tabId) {
    for (const key of assistantDrafts.keys())
        if (JSON.parse(key)[0] === tabId)
            return true;
    return false;
}
function currentAssistantDraftKey() {
    const value = assistantPresentationSnapshot;
    return value && value.snapshot.route !== null ? assistantDraftKey(value.tabId, value.snapshot.route) : null;
}
function currentAssistantDraft() {
    const key = currentAssistantDraftKey() ?? assistantVisibleDraftKey;
    return key ? assistantDrafts.get(key) ?? "" : "";
}
function saveAssistantDraft() {
    const input = $("assistant-native-input");
    if (!input || !assistantVisibleDraftKey)
        return;
    if (input.value)
        assistantDrafts.set(assistantVisibleDraftKey, input.value);
    else
        assistantDrafts.delete(assistantVisibleDraftKey);
    syncAssistantDraftPresence(JSON.parse(assistantVisibleDraftKey)[0]);
}
function setAssistantDraftKey(next) {
    if (next === assistantVisibleDraftKey)
        return;
    saveAssistantDraft();
    assistantVisibleDraftKey = next;
    const input = $("assistant-native-input");
    input.value = next ? assistantDrafts.get(next) ?? "" : "";
    if (next)
        syncAssistantDraftPresence(JSON.parse(next)[0]);
    resizeAssistantInput();
}
function resizeAssistantInput() {
    const input = $("assistant-native-input");
    if (!input)
        return;
    input.style.height = "auto";
    input.style.height = Math.min(180, Math.max(40, input.scrollHeight)) + "px";
}
function assistantPresentationEligible() {
    const dialogs = Array.from(document.querySelectorAll("dialog[open]"));
    // The catalogue is an app-owned, read-only modal. Keeping its exact
    // selected tab projection active is necessary for the hidden read's
    // owner guard. All other dialogs still suspend the provider.
    const onlyOwnedCatalogue = dialogs.length === 1 && assistantWorkspaceDialog?.dialog === dialogs[0] && assistantWorkspaceDialog?.tabId === assistantSelectedTab;
    return !assistantPresentationDisposed && state.activeSection === "chat" && !state.setupMode &&
        document.visibilityState !== "hidden" && !document.body.classList.contains("control-loading") && (dialogs.length === 0 || onlyOwnedCatalogue);
}
function assistantReadySnapshot(snapshot) {
    return snapshot?.status === "ready" && snapshot.route !== null && typeof snapshot.token === "string" && !!snapshot.token;
}
function assistantDisplayOnlySnapshot(snapshot) {
    // Provider snapshots can retain bounded, verified transcript and history
    // rows while action eligibility is withheld. They never acquire a token
    // or become a source of delivery/navigation authority in the renderer.
    return snapshot?.status === "provider" && snapshot.route !== null && snapshot.token === null && snapshot.reason !== "sign-in" &&
        Array.isArray(snapshot.messages) && Array.isArray(snapshot.conversations) && (snapshot.messages.length > 0 || snapshot.conversations.length > 0 || !!snapshot.sidebar?.groups.length);
}
function assistantDisplayableSnapshot(snapshot) {
    return assistantReadySnapshot(snapshot) || assistantDisplayOnlySnapshot(snapshot);
}
function observedAssistantUser(snapshot) {
    const name = snapshot?.userName?.trim() || snapshot?.user?.name?.trim() || "";
    return { name: name || localizeUiText("You"), avatar: snapshot?.userAvatar ?? snapshot?.user?.avatar ?? null, known: !!name };
}
function assistantIcon(pathData) {
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "1.6");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    icon.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pathData);
    icon.append(path);
    return icon;
}
function applyAssistantAvatar(element, identity, fallback) {
    // Only verified profile image data from the desktop shell is admitted.
    // Never perform a request for a provider URL inside the local renderer.
    const image = identity.avatar && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/u.test(identity.avatar) && identity.avatar.length <= 750000
        ? identity.avatar : null;
    const person = fallback === "person" && !image;
    const initial = Array.from(identity.name.trim())[0] ?? fallback;
    const label = image || person ? "" : initial.toLocaleUpperCase();
    const background = image ? "url(" + JSON.stringify(image) + ")" : "";
    element.classList.toggle("has-portrait", !!image);
    if (person) {
        if (!element.querySelector("svg"))
            element.replaceChildren(assistantIcon("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8m-7 7v-1c0-3 3-5 7-5s7 2 7 5v1"));
    }
    else if (element.textContent !== label || element.firstElementChild)
        element.textContent = label;
    if (element.style.backgroundImage !== background)
        element.style.backgroundImage = background;
}
// The legacy flat conversation projection remains compatible. It never
// establishes project membership or pin status; only the provider's
// explicitly structured sidebar can supply those semantics.
const assistantSidebarCollapsed = new Set();
function assistantSidebarGroups(snapshot) {
    if (snapshot?.sidebar && Array.isArray(snapshot.sidebar.groups))
        return snapshot.sidebar.groups;
    const groups = [];
    for (const row of snapshot?.conversations ?? []) {
        const label = typeof row.group === "string" && row.group.trim() ? row.group.trim() : localizeUiText("Displayed chats");
        let group = groups.at(-1);
        if (!group || group.label !== label) {
            group = { id: "legacy:" + label + ":" + groups.length, kind: "other", label, items: [] };
            groups.push(group);
        }
        group.items.push({ id: row.id, title: row.title, kind: "chat", active: row.active });
    }
    return groups;
}
const assistantProjectPending = new Map();
const assistantProjectDiagnostics = new Map();
const assistantProjectReasonCodes = new Set([
    "sidebar-project-stale", "sidebar-project-unavailable", "sidebar-project-trigger-unconfirmed",
    "sidebar-project-menu-owner", "sidebar-project-menu-not-open", "sidebar-project-menu-conflict", "sidebar-project-menu-link", "sidebar-project-menu-items", "sidebar-project-menu-unconfirmed",
    "sidebar-project-home-label", "sidebar-project-settings-label", "sidebar-project-home-control", "sidebar-project-home-control-paint", "sidebar-project-home-route-unconfirmed", "sidebar-project-home-route-mismatch", "sidebar-project-home-page-unconfirmed",
    "sidebar-project-page-context", "sidebar-project-page-owner", "sidebar-project-page-main", "sidebar-project-page-heading", "sidebar-project-page-title",
    "sidebar-project-disclosure-unconfirmed", "sidebar-project-tab-unconfirmed", "sidebar-project-unconfirmed"
]);
function verifiedProjectReason(value) { return typeof value === "string" && assistantProjectReasonCodes.has(value) ? value : ""; }
function verifiedProjectDiagnostic(value) {
    return typeof value === "string" && value.length <= 160 && /^project-home-gate items=\d{1,2} home=\d{1,2} settings=\d{1,2} tag=(?:a|button|div|other|none) hrefs=\d{1,2}\/\d{1,2} bits=[01](?:\/[01]){11}$/u.test(value) ? value : "";
}
function currentSidebarProject(id, snapshot = assistantPresentationSnapshot?.snapshot) {
    if (!snapshot?.sidebar || typeof id !== "string" || !/^project:g-p-[a-f0-9]{32}$/u.test(id))
        return null;
    const rows = snapshot.sidebar.groups.flatMap(group => group.items).filter(item => item.kind === "project" && item.id === id && item.projectId === id.slice("project:".length));
    return rows.length === 1 && rows[0].actionable !== false ? rows[0] : null;
}
function currentSidebarGroup(id, snapshot = assistantPresentationSnapshot?.snapshot) {
    if (!snapshot?.sidebar || !/^group:(?:pinned|projects|recent)$/u.test(id))
        return null;
    const groups = snapshot.sidebar.groups.filter(group => group.id === id.slice(6));
    return groups.length === 1 && groups[0].kind === id.slice(6) && groups[0].actionable !== false && typeof groups[0].expanded === "boolean" ? groups[0] : null;
}
function verifiedProjectPage(snapshot) {
    const page = snapshot?.sidebar?.projectPage, route = /^https:\/\/chatgpt\.com\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.exec(snapshot?.route ?? "");
    return assistantReadySnapshot(snapshot) && page && route && page.id === "project:" + route[1] && typeof page.title === "string" && page.title.length > 0 && page.title.length <= 200 ? page : null;
}
function verifiedProjectTabs(page) {
    const tabs = page?.tabs;
    return Array.isArray(tabs) && tabs.length === 2 && tabs.every(tab => tab &&
        (tab.id === "project-tab:chats" && /^(?:Chats|Sohbetler)$/iu.test(tab.label) || tab.id === "project-tab:sources" && /^(?:Sources|Kaynaklar)$/iu.test(tab.label)) &&
        typeof tab.selected === "boolean") && new Set(tabs.map(tab => tab.id)).size === 2 && tabs.filter(tab => tab.selected).length === 1 ? tabs : [];
}
function currentProjectTab(id, snapshot = assistantPresentationSnapshot?.snapshot) {
    return verifiedProjectTabs(verifiedProjectPage(snapshot)).find(tab => tab.id === id) ?? null;
}
function projectOperationBlocked(tabId) { return !!tabId && assistantProjectPending.has(tabId); }
function reconcileSidebarProject(result) {
    const pending = assistantProjectPending.get(result.tabId), snapshot = result.snapshot;
    // Only main's subsequent positive ready snapshot can release ambiguous
    // project navigation. Never infer success from unchanged/counter-state.
    if (!pending || !assistantReadySnapshot(snapshot))
        return;
    const row = currentSidebarProject(pending.id, snapshot), group = currentSidebarGroup(pending.id, snapshot), page = verifiedProjectPage(snapshot), tab = currentProjectTab(pending.id, snapshot);
    const projectRoute = /^https:\/\/chatgpt\.com\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.exec(snapshot.route ?? "");
    const observed = pending.operation === "open" ? snapshot.sidebar?.projectPage?.id === pending.id && snapshot.sidebar.projectPage.title === pending.title &&
        projectRoute?.[1] === pending.id.slice("project:".length) :
        pending.operation === "select" ? snapshot.route === pending.route && page?.id === pending.projectId && tab?.label === pending.title && tab.selected === true :
            snapshot.route === pending.route && (group ? group.label === pending.title && group.expanded === (pending.operation === "expand") : row?.title === pending.title && row.expanded === (pending.operation === "expand"));
    if (observed) {
        assistantProjectPending.delete(result.tabId);
        assistantProjectDiagnostics.delete(result.tabId);
        if (assistantSelectedTab === result.tabId)
            assistantNativeNotice = "";
    }
}
async function invokeAssistantSidebarProject(id, operation) {
    const bridge = window.equinoxShell, current = assistantPresentationSnapshot, snapshot = current?.snapshot;
    if (!bridge?.assistantSidebarProject || !current || current.tabId !== assistantSelectedTab || !assistantReadySnapshot(snapshot) || !snapshot?.route || !snapshot.token || !assistantPresentationEligible() ||
        assistantNativeAction || assistantMenuState || assistantProviderOpen || assistantReconcileBusy || assistantUncertain.has(current.tabId) || attachmentBlocksTab(current.tabId) || projectOperationBlocked(current.tabId) || operation === "open" && hasAssistantTabDraft(current.tabId) || assistantAuxiliaryBlocksTab(current.tabId))
        return;
    const row = currentSidebarProject(id, snapshot), group = currentSidebarGroup(id, snapshot), page = verifiedProjectPage(snapshot), tab = currentProjectTab(id, snapshot);
    const target = group ?? row;
    if (operation === "select" ? (!tab || tab.selected || !page) : (!target || operation === "open" && (!row || row.active) || operation !== "open" && (typeof target.expanded !== "boolean" || target.expanded === (operation === "expand"))))
        return;
    saveAssistantDraft();
    const pending = { tabId: current.tabId, route: snapshot.route, id, title: tab?.label ?? group?.label ?? row.title, operation, ...(operation === "select" && page ? { projectId: page.id } : {}) };
    assistantNativeAction = { tabId: current.tabId, key: currentAssistantDraftKey(), kind: operation === "open" ? "project-open" : operation === "select" ? "project-tab" : "project-disclosure" };
    assistantProjectDiagnostics.delete(pending.tabId);
    assistantNativeNotice = "";
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderAssistantPresentation();
    let receipt = null;
    try {
        receipt = await bridge.assistantSidebarProject({ tabId: pending.tabId, route: pending.route, token: snapshot.token, id, operation });
    }
    catch { /* A lost provider navigation receipt is never replayed. */ }
    finally {
        const code = verifiedProjectReason(receipt?.reason), detail = verifiedProjectDiagnostic(receipt?.diagnostic);
        if ((code || detail) && receipt?.outcome !== "confirmed")
            assistantProjectDiagnostics.set(pending.tabId, { route: pending.route, code, ...(detail ? { detail } : {}) });
        if (receipt?.outcome !== "confirmed" && receipt?.outcome !== "refused") {
            assistantProjectPending.set(pending.tabId, pending);
            if (assistantSelectedTab === pending.tabId)
                assistantNativeNotice = "Sidebar navigation could not be verified. Close this tab and reopen it to continue.";
        }
        else if (receipt.outcome === "refused" && assistantSelectedTab === pending.tabId)
            assistantNativeNotice = "The sidebar action was not accepted.";
        assistantNativeAction = null;
        if (operation === "open" && receipt?.outcome === "confirmed")
            closeCompactAssistantSidebar();
        invalidateAssistantPresentation(operation !== "open");
        syncEmbeddedChatLayout();
    }
}
let assistantSidebarRowMenu = null;
let assistantSidebarRowRefusal = null;
// Debug output is strictly structural and bounded. Never include provider
// labels, route identifiers, or arbitrary receipt error text.
function sidebarSafeDiagnostic(value) {
    return typeof value === "string" && value.length <= 180 && /^project-gate nav=\d{1,3} out=\d{1,3}\/\d{1,3}\/\d{1,3} markers=\d{1,3}\/\d{1,3}\/\d{1,3} reject=\d{1,3}(?:\/\d{1,3}){10} ok=\d{1,3}$/u.test(value) ? value : "";
}
function sidebarSafeWorkspaceDiagnostic(value) {
    return typeof value === "string" && value.length <= 260 && /^workspace-gate sidebar=\d{1,3}\/[01] roots=\d{1,3}(?:\/\d{1,3}){3} primary=\d{1,3}(?:\/\d{1,3}){4} dest=\d{1,3}(?:\/\d{1,3}){3} project=\d{1,3}\/\d{1,3}\/[01] header=\d{1,3}\/\d{1,3}\/[01]\/[01]\/\d{1,3} admitted=[01](?:\/[01]){9}$/u.test(value) ? value : "";
}
function sidebarSafeHistoryWake(value) {
    return typeof value === "string" && value.length <= 200 && /^(?:history-wake events=\d{1,3}\/\d{1,3} notify=[01] frame=[01] observer=\d{1,3}\/[01] visibility=(?:visible|hidden|other)(?: )?)?(?:fallback=(?:primary-(?:selection|readiness|prefix|uncertain|not-render)|post-(?:selection|primary|rows)|admission|window|load|selection|exception|unreported|adapter-(?:admission|selection|route|sidebar|idle|owner|rows|hydration|prefix|loaded|at-end|limit|scroll|verify|final|timeout))(?: paints=\d{1,3})?)?$/u.test(value) && value.length > 0 ? value : "";
}
function sidebarSafeHistoryDiagnostic(value) {
    return typeof value === "string" && value.length <= 220 && /^history-gate group=[01]\/[01]\/[01] scroll=\d{1,3}\/\d{1,3}\/[01] section=\d{1,3}(?:\/[01]){4} metrics=\d{1,6}(?:\/\d{1,6}){5}\/[01] rows=\d{1,3}\/\d{1,3}\/\d{1,3}\/[01]\/[01] overflow=(?:auto|scroll|other) state=(?:available|at-end|limit|unavailable)$/u.test(value) ? value : "";
}
function sidebarPinDetail(value) {
    return typeof value === "string" && /^(?:sidebar-pin-menu-control|sidebar-pin-row-owner|sidebar-pin-(?:source|destination)-(?:section|marker|heading|toggle|label|expanded|content|project|physical|multiple|group-mismatch|collapsed)|sidebar-archive-(?:menu-control|source-unverified|active-conversation|project-conversation))$/u.test(value) ? value : "";
}
function sidebarSafeActionReason(value) {
    return typeof value === "string" && new Set([
        "sidebar-unavailable", "sidebar-selection-changed", "sidebar-row-unavailable", "sidebar-token-unavailable", "sidebar-action-unavailable", "composer_busy",
        "sidebar-action-changed", "sidebar-action-pending", "sidebar-action-unadmitted", "sidebar-menu-shape", "sidebar-popup-conflict", "sidebar-rename-changed", "sidebar-rename-input",
        "sidebar-route", "sidebar-row-changed", "sidebar-row-identity", "sidebar-session", "sidebar-trigger-state", "sidebar-busy", "sidebar-close-unadmitted", "sidebar-recovery-unadmitted",
        "sidebar-menu-unavailable", "sidebar-action-refused", "sidebar-copy-failed", "sidebar-copy-not-performed", "sidebar-archive-source-unverified", "sidebar-archive-result-unverified"
    ]).has(value) ? value : "";
}
function sidebarSafeProjectionReason(value) {
    return typeof value === "string" && new Set([
        "provider-route", "provider-hydrating", "provider-changed", "provider-draft", "provider-draft-text", "provider-attachment", "provider-selection-changed", "provider-controls",
        "provider-approval-button", "provider-unowned-activity", "provider-opaque-working", "conversation-unavailable", "project-catalog-unavailable", "load_failed",
        "rich-content", "active-interactive", "transcript-owner-ambiguous", "transcript-owner-bounded", "transcript-owner-unmarked", "message-id-unavailable", "message-id-duplicate",
        "user-body-unavailable", "assistant-body-unavailable", "action_uncertain", "sidebar-menu-active", "sign-in"
    ]).has(value) ? value : "";
}
function sidebarRowBlocksTab(tabId) { return !!tabId && assistantSidebarRowMenu?.tabId === tabId; }
function assistantAuxiliaryBlocksTab(tabId) { return sidebarRowBlocksTab(tabId) || transcriptBlocksTab(tabId); }
function currentSidebarChat(id) {
    const current = assistantPresentationSnapshot;
    if (!current || current.tabId !== assistantSelectedTab || !assistantReadySnapshot(current.snapshot) || !/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}$/u.test(id))
        return null;
    const matches = current.snapshot.conversations.filter(item => item.id === id);
    return matches.length === 1 ? matches[0] : null;
}
function sidebarRowMenuAvailable(itemId) {
    return !!currentSidebarChat(itemId) && assistantPresentationSnapshot?.snapshot.working !== true && !assistantExternalDraftTabs.has(assistantSelectedTab ?? "");
}
function currentProjectMenuOwner(id) {
    const current = assistantPresentationSnapshot, snapshot = current?.snapshot;
    if (!current || current.tabId !== assistantSelectedTab || !assistantReadySnapshot(snapshot) || !snapshot?.route || !snapshot.token || snapshot.working ||
        assistantExternalDraftTabs.has(current.tabId))
        return null;
    const row = currentSidebarProject(id, snapshot);
    return row?.projectMenuOwner === true ? row : null;
}
function projectMenuAvailable(id) {
    return !!window.equinoxShell?.assistantProjectMenu && !!currentProjectMenuOwner(id) && assistantPresentationEligible() &&
        !assistantNativeAction && !assistantMenuState && !assistantProviderOpen && !assistantReconcileBusy && !assistantUncertain.has(assistantSelectedTab ?? "") &&
        !attachmentBlocksTab(assistantSelectedTab) && !projectOperationBlocked(assistantSelectedTab) && !assistantAuxiliaryBlocksTab(assistantSelectedTab) && !hasAssistantTabDraft(assistantSelectedTab ?? "");
}
function verifiedProjectMenu(menu) {
    return menu && typeof menu.token === "string" && menu.token.length > 0 && menu.token.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(menu.token) &&
        Array.isArray(menu.items) && menu.items.length <= 12 && menu.items.every(item => item && ["settings", "pin", "unpin", "share", "rename", "home", "delete"].includes(item.id) &&
        typeof item.label === "string" && item.label.length > 0 && item.label.length <= 120 && typeof item.disabled === "boolean") && new Set(menu.items.map(item => item.id)).size === menu.items.length ? menu : null;
}
function projectMenuActionAvailable(menu, item) {
    return !item.disabled && !hasAssistantTabDraft(menu.tabId) && ["home", "rename", "pin", "unpin", "settings"].includes(item.id) &&
        (item.id !== "home" || verifiedProjectPage(assistantPresentationSnapshot?.snapshot)?.id !== menu.id);
}
function verifiedProjectEditor(editor, original) {
    return editor && typeof editor.token === "string" && editor.token.length > 0 && editor.token.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(editor.token) && editor.label === "Project name" && typeof editor.value === "string" && editor.value.length > 0 && !/[\u0000-\u001f\u007f]/u.test(editor.value) && (original === undefined || editor.value === original) &&
        Number.isInteger(editor.maxLength) && editor.maxLength > 0 && editor.maxLength <= 200 && editor.value.length <= editor.maxLength ? editor : null;
}
function verifiedProjectSettings(value, original) {
    if (!value || value.title !== "Project settings" || typeof value.token !== "string" || !value.token || value.token.length > 256 || /[\u0000-\u001f\u007f]/u.test(value.token) || !Array.isArray(value.fields) || value.fields.length !== 2 || !Array.isArray(value.preferences) || value.preferences.length !== 5)
        return null;
    const name = value.fields.find(f => f?.id === "name"), instructions = value.fields.find(f => f?.id === "instructions");
    if (!name || name.label !== "Project name" || name.readOnly !== true || typeof name.value !== "string" || !name.value || name.value.length > 200 || /[\u0000-\u001f\u007f]/u.test(name.value) || (name.unavailableReason !== undefined && name.unavailableReason !== "Use Rename in the project menu.") || name.disclosureAvailable !== undefined || original !== undefined && name.value !== original ||
        !instructions || instructions.label !== "Project instructions" || instructions.readOnly !== true ||
        (typeof instructions.value === "string" ? (instructions.value.length > 12000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(instructions.value) || (instructions.unavailableReason !== undefined && instructions.unavailableReason !== "Editing requires a verified provider Save action.") || instructions.disclosureAvailable !== undefined) : instructions.value !== undefined ||
            (instructions.disclosureAvailable === true ? instructions.unavailableReason !== "Show project instructions to read them." : instructions.disclosureAvailable !== undefined || instructions.unavailableReason !== "Provider instructions exceed the native read-only limit.")))
        return null;
    const labels = { memory: "Memory", "space-access": "Space access", "icon-color": "Icon and color", sources: "Add sources", delete: "Delete project" };
    if (new Set(value.preferences.map(p => p?.id)).size !== 5 || value.preferences.some(p => !p || !Object.hasOwn(labels, p.id) || p.label !== labels[p.id] || p.disabled !== true ||
        (p.id === "memory" ? !["Default", "Varsayılan", "Project-only", "Yalnızca proje", "Unavailable"].includes(p.detail ?? "") || p.selected !== undefined : p.id === "space-access" ? typeof p.selected !== "boolean" || p.detail !== undefined : p.selected !== undefined || p.detail !== undefined)))
        return null;
    const evidence = value.editEvidence;
    if (evidence && (evidence.name !== "separate-rename" || !["not-disclosed", "no-explicit-save", "save-observed-unverified"].includes(evidence.instructions) || typeof evidence.fieldsWritable?.name !== "boolean" || evidence.fieldsWritable.instructions !== null && typeof evidence.fieldsWritable.instructions !== "boolean" || !evidence.controls || ![evidence.controls.save, evidence.controls.enabledSave, evidence.controls.cancel, evidence.controls.enabledCancel, evidence.controls.submit, evidence.controls.foreignAssociated].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 99) || evidence.controls.enabledSave > evidence.controls.save || evidence.controls.enabledCancel > evidence.controls.cancel))
        return null;
    return value;
}
function projectRenameTextValid(menu, text) {
    return !!menu.projectEditor && typeof text === "string" && text.length > 0 && text.length <= menu.projectEditor.maxLength && text === text.trim() && text !== menu.projectEditor.value && !/[\u0000-\u001f\u007f]/u.test(text);
}
async function invokeAssistantProjectMenu(menu, operation, action, text) {
    const bridge = window.equinoxShell, current = assistantPresentationSnapshot;
    const currentPage = current?.snapshot.sidebar?.projectPage;
    const recoveryRoute = operation === "recover" && menu.projectReview?.action === "home" && currentPage?.id === menu.id && currentPage.title === menu.projectReview.expected &&
        /^https:\/\/chatgpt\.com\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.exec(current?.snapshot.route ?? "")?.[1] === menu.id.slice(8);
    if (!bridge?.assistantProjectMenu || menu.project !== true || assistantSidebarRowMenu !== menu || menu.busy || menu.tabId !== assistantSelectedTab ||
        !assistantPresentationEligible() || assistantNativeAction || assistantMenuState || assistantProviderOpen || assistantReconcileBusy || transcriptBlocksTab(menu.tabId) ||
        assistantUncertain.has(menu.tabId) || attachmentBlocksTab(menu.tabId) || projectOperationBlocked(menu.tabId) || current?.tabId !== menu.tabId || current.snapshot.route !== menu.route && !recoveryRoute)
        return false;
    if (operation === "open") {
        if (menu.uncertain || menu.projectMenu || hasAssistantTabDraft(menu.tabId) || !currentProjectMenuOwner(menu.id) || current?.snapshot.token !== menu.projectSnapshotToken)
            return false;
    }
    else if (operation === "act") {
        const item = menu.projectMenu?.items.find(item => item.id === action);
        if (menu.uncertain || menu.projectSettings || menu.projectEditor || !item || !projectMenuActionAvailable(menu, item) || !menu.projectMenu?.token)
            return false;
    }
    else if (operation === "rename-save" || operation === "rename-cancel") {
        if (menu.uncertain || !menu.projectEditor || operation === "rename-save" && (hasAssistantTabDraft(menu.tabId) || !projectRenameTextValid(menu, text ?? "")))
            return false;
    }
    else if (operation === "settings-close" || operation === "settings-show-instructions") {
        if (menu.uncertain || !menu.projectSettings || operation === "settings-show-instructions" && (!menu.projectInstructionsRequested || menu.projectInstructionsRecoverOnly || hasAssistantTabDraft(menu.tabId) || !menu.projectSettings.fields.some(field => field.id === "instructions" && field.disclosureAvailable === true)))
            return false;
    }
    else if (operation === "close") {
        if (menu.uncertain || !menu.projectMenu?.token || menu.projectEditor || menu.projectSettings)
            return false;
    }
    const token = operation === "open" ? menu.projectSnapshotToken : operation === "act" || operation === "close" ? menu.projectMenu?.token : operation === "rename-save" || operation === "rename-cancel" ? menu.projectEditor?.token : (operation === "settings-close" || operation === "settings-show-instructions") ? menu.projectSettings?.token : undefined;
    if (operation === "rename-save")
        menu.projectReview = { action: "rename", expected: text };
    else if (operation === "act" && (action === "home" || action === "pin" || action === "unpin"))
        menu.projectReview = { action, expected: menu.title };
    menu.busy = true;
    menu.notice = "";
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderSidebarRowMenu();
    renderAssistantPresentation();
    let receipt = null;
    try {
        receipt = await bridge.assistantProjectMenu({ tabId: menu.tabId, route: menu.route, id: menu.id, operation, ...(token ? { token } : {}), ...(action ? { action } : {}), ...(operation === "rename-save" && text !== undefined ? { text } : {}) });
    }
    catch { /* A lost project menu receipt cannot authorize another action. */ }
    if (assistantSidebarRowMenu !== menu)
        return false;
    menu.busy = false;
    const fresh = verifiedProjectMenu(receipt?.menu), knownTitle = menu.projectEditor?.value ?? (menu.projectTitleKnown || menu.projectSnapshotToken ? menu.title : undefined);
    const editor = verifiedProjectEditor(receipt?.editor, knownTitle), settings = verifiedProjectSettings(receipt?.settings, knownTitle);
    const rotated = (candidate) => candidate !== menu.projectMenu?.token && candidate !== menu.projectEditor?.token && candidate !== menu.projectSettings?.token && candidate !== menu.projectSnapshotToken;
    if (receipt?.outcome === "confirmed" && fresh && !receipt.editor && !receipt.settings && (operation === "open" || operation === "recover" && !menu.projectReview && !menu.projectEditor && !menu.projectSettings && rotated(fresh.token))) {
        menu.projectMenu = fresh;
        menu.uncertain = false;
        menu.projectReviewPolling = false;
        menu.notice = fresh.items.length ? "" : "No verified project actions are currently available. (" + assistantMenuReasonCode(receipt.reason) + ")";
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (receipt?.outcome === "confirmed" && editor && !receipt.menu && !receipt.settings && !menu.projectSettings && (operation === "act" && action === "rename" || operation === "recover" && !menu.projectReview && rotated(editor.token))) {
        const preserved = menu.projectEditor ? sidebarRenameInput().value : editor.value;
        menu.projectEditor = editor;
        menu.title = editor.value;
        menu.projectTitleKnown = true;
        menu.rename = true;
        menu.uncertain = false;
        menu.projectReviewPolling = false;
        menu.notice = "";
        sidebarRenameInput().value = preserved;
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (receipt?.outcome === "confirmed" && settings && !receipt.menu && !receipt.editor && !receipt.menuClosed && !menu.projectEditor && rotated(settings.token) &&
        (operation === "act" && action === "settings" || operation === "recover" && !menu.projectReview || operation === "settings-show-instructions" && !!menu.projectInstructionsRequested && !settings.fields.some(field => field.disclosureAvailable))) {
        const instructions = settings.fields.find(field => field.id === "instructions");
        // A reopened renderer may recover an already disclosed provider form.
        // Do not display/store its text until an explicit native Show gesture.
        const recoverOnly = operation === "recover" && !menu.projectInstructionsRequested && instructions.value !== undefined;
        if (instructions.value !== undefined && !menu.projectInstructionsRequested && !recoverOnly) {
            menu.uncertain = true;
            menu.notice = "The project action could not be verified. Recover the menu before continuing. No action will be repeated.";
            renderSidebarRowMenu(true);
            renderAssistantPresentation();
            return false;
        }
        if (recoverOnly) {
            menu.projectInstructionsRecoverOnly = true;
            menu.projectSettings = { ...settings, fields: settings.fields.map(field => field.id === "instructions" ? { id: "instructions", label: "Project instructions", readOnly: true, unavailableReason: "Show project instructions to read them." } : field) };
        }
        else {
            delete menu.projectInstructionsRecoverOnly;
            menu.projectSettings = settings;
        }
        delete menu.projectMenu;
        menu.rename = false;
        menu.uncertain = false;
        menu.notice = "";
        menu.projectReviewPolling = false;
        const name = settings.fields.find(field => field.id === "name").value;
        menu.title = name;
        menu.projectTitleKnown = true;
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (receipt?.outcome === "confirmed" && receipt.menuClosed === true && receipt.pending !== true && !receipt.menu && !receipt.editor && !receipt.settings && operation !== "open" && operation !== "settings-show-instructions" && !(operation === "act" && (action === "rename" || action === "settings"))) {
        const navigation = operation === "act" && action === "home" || operation === "recover" && menu.projectReview?.action === "home";
        forgetSidebarRowMenu();
        if (navigation)
            closeCompactAssistantSidebar();
        invalidateAssistantPresentation(!navigation);
        syncEmbeddedChatLayout();
        return true;
    }
    if (receipt?.outcome === "refused" && receipt.menuClosed === true && !receipt.menu && !receipt.editor && !receipt.settings) {
        assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "The project action was not accepted." };
        forgetSidebarRowMenu();
        invalidateAssistantPresentation(true);
        return true;
    }
    if (receipt?.outcome === "refused" && !receipt.pending && operation !== "settings-show-instructions") {
        if (operation === "open") {
            assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "Project actions could not be opened. Try again after the sidebar refreshes." };
            forgetSidebarRowMenu();
            invalidateAssistantPresentation(true);
            return true;
        }
        if (operation === "act" || operation === "rename-save")
            delete menu.projectReview;
        menu.notice = "The project action was not accepted.";
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    menu.uncertain = true;
    menu.projectReviewPolling = !!menu.projectReview;
    menu.notice = "The project action could not be verified. Recover the menu before continuing. No action will be repeated. (" + assistantMenuReasonCode(receipt?.reason) + ")";
    renderSidebarRowMenu(true);
    renderAssistantPresentation();
    if (menu.projectReviewPolling)
        scheduleAssistantPresentation(0);
    return false;
}
async function openAssistantProjectMenu(id, anchor) {
    const current = assistantPresentationSnapshot, row = currentProjectMenuOwner(id);
    if (!current?.snapshot.route || !current.snapshot.token || !row || !projectMenuAvailable(id))
        return;
    assistantSidebarRowRefusal = null;
    assistantSidebarRowMenu = { tabId: current.tabId, route: current.snapshot.route, id, title: row.title, anchor, busy: false, uncertain: false, notice: "", project: true, projectTitleKnown: true, projectSnapshotToken: current.snapshot.token };
    renderSidebarRowMenu();
    await invokeAssistantProjectMenu(assistantSidebarRowMenu, "open");
}
function canOpenAssistantProjectCreate() {
    const current = assistantPresentationSnapshot, snapshot = current?.snapshot;
    return !!window.equinoxShell?.assistantProjectCreate && !!current && current.tabId === assistantSelectedTab && assistantReadySnapshot(snapshot) && !!snapshot?.route && !!snapshot.token &&
        snapshot.sidebar?.projectCreateAvailable === true && verifiedAssistantWorkspace(snapshot.sidebar.workspace).some(item => item.id === "new-project") && !snapshot.working &&
        assistantPresentationEligible() && !assistantNativeAction && !assistantMenuState && !assistantProviderOpen && !assistantReconcileBusy && !assistantUncertain.has(current.tabId) &&
        !assistantExternalDraftTabs.has(current.tabId) && !hasAssistantTabDraft(current.tabId) && !attachmentBlocksTab(current.tabId) && !projectOperationBlocked(current.tabId) &&
        !assistantAuxiliaryBlocksTab(current.tabId) && !$("assistant-native-search").value.trim();
}
function verifiedProjectCreateEditor(editor) {
    return editor && typeof editor.token === "string" && editor.token.length > 0 && editor.token.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(editor.token) &&
        editor.label === "Project name" && editor.value === "" && editor.memory === "Default memory" && Number.isInteger(editor.maxLength) && editor.maxLength > 0 && editor.maxLength <= 200 ? editor : null;
}
function projectCreateTextValid(menu, text) {
    return !!menu.createEditor && typeof text === "string" && text.length > 0 && text.length <= menu.createEditor.maxLength && text.trim() === text && !/[\u0000-\u001f\u007f]/u.test(text);
}
function verifiedCreatedProject(value, baseline) {
    const route = /^https:\/\/chatgpt\.com\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.exec(value?.route ?? "");
    return value && route && value.id === "project:" + route[1] && !baseline?.includes(value.id) ? value : null;
}
function createdProjectReviewRoute(menu, snapshot) {
    const page = snapshot?.sidebar?.projectPage;
    return !!menu.createExpected && !!snapshot?.route && snapshot.route !== menu.route && page?.title === menu.createExpected &&
        !!verifiedCreatedProject({ id: page.id, route: snapshot.route }, menu.createBaselineIds);
}
async function invokeAssistantProjectCreate(menu, operation, text) {
    const current = assistantPresentationSnapshot, bridge = window.equinoxShell;
    const recoveryRoute = operation === "recover" && createdProjectReviewRoute(menu, current?.snapshot);
    if (!bridge?.assistantProjectCreate || menu.projectCreate !== true || assistantSidebarRowMenu !== menu || menu.busy || menu.tabId !== assistantSelectedTab || current?.tabId !== menu.tabId ||
        !assistantPresentationEligible() || assistantNativeAction || assistantMenuState || assistantProviderOpen || assistantReconcileBusy || transcriptBlocksTab(menu.tabId) ||
        assistantUncertain.has(menu.tabId) || attachmentBlocksTab(menu.tabId) || projectOperationBlocked(menu.tabId) || current.snapshot.route !== menu.route && !recoveryRoute)
        return false;
    if (operation === "open" && (menu.uncertain || menu.createEditor || !assistantReadySnapshot(current.snapshot) || current.snapshot.token !== menu.projectSnapshotToken ||
        current.snapshot.sidebar?.projectCreateAvailable !== true || !verifiedAssistantWorkspace(current.snapshot.sidebar.workspace).some(item => item.id === "new-project") ||
        current.snapshot.working || hasAssistantTabDraft(menu.tabId) || assistantExternalDraftTabs.has(menu.tabId)))
        return false;
    if (operation === "save" && (menu.uncertain || menu.createExpected !== undefined || !projectCreateTextValid(menu, text ?? "") || hasAssistantTabDraft(menu.tabId)))
        return false;
    if (operation === "cancel" && (menu.uncertain || !menu.createEditor || menu.createExpected !== undefined))
        return false;
    const token = operation === "open" ? menu.projectSnapshotToken : operation === "save" || operation === "cancel" ? menu.createEditor?.token : undefined;
    if (operation !== "recover" && !token)
        return false;
    if (operation === "save")
        menu.createExpected = text;
    menu.busy = true;
    menu.notice = "";
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderSidebarRowMenu();
    renderAssistantPresentation();
    let receipt = null;
    try {
        receipt = await bridge.assistantProjectCreate({ tabId: menu.tabId, route: menu.route, operation, ...(token ? { token } : {}), ...(operation === "save" && text !== undefined ? { text } : {}) });
    }
    catch { /* The exact name form may have submitted. Never repeat the create. */ }
    if (assistantSidebarRowMenu !== menu)
        return false;
    menu.busy = false;
    const editor = verifiedProjectCreateEditor(receipt?.editor), project = verifiedCreatedProject(receipt?.project, menu.createBaselineIds);
    if (receipt?.outcome === "confirmed" && editor && !receipt.project && !receipt.menuClosed && (operation === "open" ||
        operation === "recover" && editor.token !== menu.createEditor?.token && editor.token !== menu.projectSnapshotToken)) {
        const preserved = menu.createEditor ? sidebarRenameInput().value : menu.createExpected ?? "";
        // The adapter only returns a recovered editor when the genuine provider
        // input is still blank and no submission was admitted. Keep the local
        // name, but only a fresh explicit Create can ever insert or submit it.
        menu.createEditor = editor;
        menu.rename = true;
        menu.uncertain = false;
        menu.createReviewPolling = false;
        delete menu.createExpected;
        menu.notice = "";
        sidebarRenameInput().value = preserved;
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (receipt?.outcome === "confirmed" && receipt.menuClosed === true && receipt.pending !== true && !receipt.editor && operation !== "open") {
        if (project && (operation === "save" || operation === "recover") && project.route !== menu.route) {
            forgetSidebarRowMenu();
            assistantNativeNotice = "Project created.";
            closeCompactAssistantSidebar();
            invalidateAssistantPresentation(false);
            syncEmbeddedChatLayout();
            return true;
        }
        if (!receipt.project && (operation === "cancel" || operation === "recover" && menu.createExpected === undefined)) {
            forgetSidebarRowMenu();
            invalidateAssistantPresentation(true);
            syncEmbeddedChatLayout();
            return true;
        }
        if (!receipt.project && operation === "recover" && menu.createExpected !== undefined) {
            // Closed without a verified new project is not a confirmed creation.
            // Retire only the closed provider form; never assert it was created.
            forgetSidebarRowMenu();
            assistantNativeNotice = "Project creation could not be verified. No request was repeated.";
            invalidateAssistantPresentation(true);
            syncEmbeddedChatLayout();
            return true;
        }
    }
    if (receipt?.outcome === "refused" && receipt.pending !== true && operation === "open") {
        assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "New project could not be opened. Try again after the sidebar refreshes." };
        forgetSidebarRowMenu();
        invalidateAssistantPresentation(true);
        return true;
    }
    if (receipt?.outcome === "refused" && receipt.pending === false && operation === "save") {
        // No positive proof of a completed create; retain the typed name.
        menu.notice = "Project creation could not be verified. No request was repeated.";
    }
    else
        menu.notice = "The project creation form could not be verified. Recover it before continuing.";
    menu.uncertain = true;
    menu.createReviewPolling = menu.createExpected !== undefined;
    renderSidebarRowMenu(true);
    renderAssistantPresentation();
    if (menu.createReviewPolling)
        scheduleAssistantPresentation(0);
    return false;
}
async function openAssistantProjectCreate(anchor) {
    if (!canOpenAssistantProjectCreate())
        return;
    const current = assistantPresentationSnapshot, snapshot = current.snapshot;
    const ids = snapshot.sidebar?.groups.flatMap(group => group.items.filter(item => item.kind === "project").map(item => item.id)) ?? [];
    assistantSidebarRowRefusal = null;
    assistantSidebarRowMenu = { tabId: current.tabId, route: snapshot.route, id: "project:create", title: localizeUiText("New project"), anchor, busy: false, uncertain: false, notice: "", projectCreate: true, projectSnapshotToken: snapshot.token, createBaselineIds: [...new Set(ids)] };
    renderSidebarRowMenu();
    await invokeAssistantProjectCreate(assistantSidebarRowMenu, "open");
}
function currentProjectSourceOwner(id) {
    const current = assistantPresentationSnapshot, snapshot = current?.snapshot, page = verifiedProjectPage(snapshot);
    return current?.tabId === assistantSelectedTab && page?.id === id && page.sourceCatalogue?.menuAvailable === true &&
        currentProjectTab("project-tab:sources", snapshot)?.selected === true && !snapshot?.working &&
        !assistantExternalDraftTabs.has(current.tabId) ? page : null;
}
function projectSourceMenuAvailable(id) {
    return !!window.equinoxShell?.assistantProjectSources && !!currentProjectSourceOwner(id) && assistantPresentationEligible() &&
        !assistantNativeAction && !assistantMenuState && !assistantProviderOpen && !assistantReconcileBusy && !assistantUncertain.has(assistantSelectedTab ?? "") &&
        !attachmentBlocksTab(assistantSelectedTab) && !projectOperationBlocked(assistantSelectedTab) && !assistantAuxiliaryBlocksTab(assistantSelectedTab);
}
function verifiedProjectSourceMenu(menu) {
    return menu && typeof menu.token === "string" && menu.token.length > 0 && menu.token.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(menu.token) &&
        Array.isArray(menu.items) && menu.items.length === 5 && menu.items.every(item => item && ["upload-file", "paste-text", "space", "slack", "google-drive"].includes(item.id) &&
        typeof item.label === "string" && item.label.length > 0 && item.label.length <= 120 && typeof item.disabled === "boolean" && (item.id === "upload-file" || item.disabled === true)) && new Set(menu.items.map(item => item.id)).size === 5 ? menu : null;
}
function verifiedProjectSourceUpload(upload, target) {
    if (!upload || upload.route !== target.route || upload.id !== target.id || typeof upload.token !== "string" || !upload.token || upload.token.length > 256 ||
        /[\u0000-\u001f\u007f]/u.test(upload.token) || !["choosing", "staged", "uploading", "uncertain"].includes(upload.state) ||
        !Array.isArray(upload.files) || upload.files.length > 20 || (upload.state === "choosing" ? upload.files.length !== 0 : upload.files.length === 0))
        return null;
    const names = new Set();
    let total = 0;
    for (const file of upload.files) {
        if (!file || typeof file.name !== "string" || !file.name || file.name.length > 255 || /[\u0000-\u001f\u007f/\\]/u.test(file.name) ||
            !Number.isSafeInteger(file.size) || file.size < 0 || file.size > 512 * 1024 * 1024)
            return null;
        const key = file.name.normalize("NFC").toLocaleLowerCase("en-US");
        if (names.has(key))
            return null;
        names.add(key);
        total += file.size;
    }
    return total <= 512 * 1024 * 1024 ? upload : null;
}
function sameProjectSourceFiles(a, b) {
    return a.files.length === b.files.length && a.files.every((file, index) => file.name === b.files[index]?.name && file.size === b.files[index]?.size);
}
function canDispatchProjectSourceUpload(menu) {
    return menu.projectSources === true && menu.sourceUpload?.state === "staged" && !menu.busy && !menu.uncertain && !menu.sourceUploadAttempted;
}
async function invokeAssistantProjectSources(menu, operation) {
    const bridge = window.equinoxShell, current = assistantPresentationSnapshot;
    if (!bridge?.assistantProjectSources || menu.projectSources !== true || assistantSidebarRowMenu !== menu || menu.busy || menu.tabId !== assistantSelectedTab ||
        !assistantPresentationEligible() || assistantNativeAction || assistantMenuState || assistantProviderOpen || assistantReconcileBusy || transcriptBlocksTab(menu.tabId) ||
        assistantUncertain.has(menu.tabId) || attachmentBlocksTab(menu.tabId) || projectOperationBlocked(menu.tabId) || current?.tabId !== menu.tabId || current.snapshot.route !== menu.route)
        return false;
    if (operation === "open" && (menu.uncertain || menu.sourceMenu || menu.sourceUpload || !currentProjectSourceOwner(menu.id) || current?.snapshot.token !== menu.projectSnapshotToken))
        return false;
    if (operation === "close" && (menu.uncertain || menu.sourceUpload || !menu.sourceMenu?.token))
        return false;
    if (operation === "choose-files" && (menu.uncertain || menu.sourceUpload || !menu.sourceMenu?.items.some(item => item.id === "upload-file" && !item.disabled)))
        return false;
    if ((operation === "upload-files" || operation === "cancel-files") && !canDispatchProjectSourceUpload(menu))
        return false;
    const priorUpload = menu.sourceUpload;
    const token = operation === "open" ? menu.projectSnapshotToken : operation === "close" || operation === "choose-files" ? menu.sourceMenu?.token :
        operation === "upload-files" || operation === "cancel-files" ? priorUpload?.token : undefined;
    if (operation !== "recover" && !token)
        return false;
    menu.busy = true;
    menu.notice = "";
    menu.sourceOperation = operation;
    if (operation === "upload-files")
        menu.sourceUploadAttempted = true;
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderSidebarRowMenu();
    renderAssistantPresentation();
    let receipt = null;
    try {
        receipt = await bridge.assistantProjectSources({ tabId: menu.tabId, route: menu.route, id: menu.id, operation, ...(token ? { token } : {}) });
    }
    catch { /* A lost chooser or upload receipt cannot authorize a second action. */ }
    if (assistantSidebarRowMenu !== menu)
        return false;
    menu.busy = false;
    delete menu.sourceOperation;
    const fresh = verifiedProjectSourceMenu(receipt?.menu), upload = verifiedProjectSourceUpload(receipt?.upload, menu);
    if (receipt?.outcome === "confirmed" && fresh && !receipt.upload && !menu.sourceUpload && !menu.sourceUploadAttempted && (operation === "open" || operation === "recover")) {
        menu.sourceMenu = fresh;
        menu.uncertain = false;
        menu.notice = "";
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (upload && !receipt?.menu && (operation === "choose-files" || operation === "recover" || operation === "upload-files" || operation === "cancel-files")) {
        // A stage is admitted only by a verified native chooser receipt or
        // an exact read-only recovery. The provider is never sent a local path.
        const same = !priorUpload || priorUpload.token === upload.token && (sameProjectSourceFiles(priorUpload, upload) ||
            priorUpload.state === "choosing" && priorUpload.files.length === 0 && upload.state === "staged");
        if (same && (receipt?.outcome === "confirmed" && upload.state === "staged" && (operation === "recover" || operation === "choose-files" && receipt.menuClosed === true) ||
            receipt?.outcome === "refused" && upload.state === "staged" && !!priorUpload && (operation === "upload-files" || operation === "cancel-files"))) {
            menu.sourceUpload = upload;
            delete menu.sourceMenu;
            if (receipt.outcome === "refused" && operation === "upload-files") {
                // The main process expressly refused before any provider dispatch.
                menu.sourceUploadAttempted = false;
            }
            menu.uncertain = !!menu.sourceUploadAttempted;
            menu.notice = menu.uncertain ? "Files may have been uploaded; the result is unverified. No upload will be repeated." :
                receipt.outcome === "refused" ? (operation === "cancel-files" ? "The selected files could not be cancelled." : "The upload was not started.") : "";
            renderSidebarRowMenu(true);
            renderAssistantPresentation();
            return false;
        }
        if (same && (upload.state === "choosing" || upload.state === "uploading" || upload.state === "uncertain")) {
            menu.sourceUpload = upload;
            delete menu.sourceMenu;
            if (upload.state === "uploading" || upload.state === "uncertain" && !(operation === "cancel-files" && receipt?.reason === "project-source-cleanup-pending"))
                menu.sourceUploadAttempted = true;
            menu.uncertain = true;
            menu.notice = menu.sourceUploadAttempted ? "Files may have been uploaded; the result is unverified. No upload will be repeated." :
                receipt?.reason === "project-source-cleanup-pending" ? "Selected file cleanup could not be verified. Close this tab if recovery remains unavailable." : "The file chooser is not yet verified. Recover the source controls before continuing.";
            renderSidebarRowMenu(true);
            renderAssistantPresentation();
            return false;
        }
    }
    if (!receipt?.menu && !receipt?.upload && receipt?.menuClosed === true &&
        (receipt.outcome === "cancelled" && (operation === "choose-files" || operation === "cancel-files" || operation === "recover") ||
            receipt.outcome === "refused" && (operation === "choose-files" || operation === "recover")) && !menu.sourceUploadAttempted) {
        if (receipt.outcome === "refused")
            assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "No project source files were selected." };
        forgetSidebarRowMenu();
        invalidateAssistantPresentation(true);
        syncEmbeddedChatLayout();
        return true;
    }
    if (receipt?.outcome === "confirmed" && !receipt.menu && !receipt.upload && !menu.sourceUploadAttempted &&
        (operation === "close" && !menu.sourceUpload || operation === "recover" && menu.sourceUpload?.state !== "uploading")) {
        // The exact owner reports no retained stage. This can settle a lost
        // local cancellation, but can never establish that an attempted upload succeeded.
        forgetSidebarRowMenu();
        invalidateAssistantPresentation(true);
        syncEmbeddedChatLayout();
        return true;
    }
    if (receipt?.outcome === "refused" && !receipt.pending && operation === "open") {
        assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "Source choices could not be opened. Try again after the project refreshes." };
        forgetSidebarRowMenu();
        invalidateAssistantPresentation(true);
        return true;
    }
    if (receipt?.outcome === "refused" && !receipt.pending && !menu.uncertain && operation === "close") {
        menu.notice = "The source menu could not be closed.";
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    menu.uncertain = true;
    menu.notice = menu.sourceUploadAttempted ? "Files may have been uploaded; the result is unverified. No upload will be repeated." : "The source menu could not be verified. Recover the menu before continuing.";
    renderSidebarRowMenu(true);
    renderAssistantPresentation();
    return false;
}
async function openAssistantProjectSources(id, anchor) {
    const current = assistantPresentationSnapshot, page = currentProjectSourceOwner(id);
    if (!current?.snapshot.route || !current.snapshot.token || !page || !projectSourceMenuAvailable(id))
        return;
    assistantSidebarRowRefusal = null;
    assistantSidebarRowMenu = { tabId: current.tabId, route: current.snapshot.route, id, title: localizeUiText("Add source"), anchor, busy: false, uncertain: false, notice: "", projectSources: true, projectSnapshotToken: current.snapshot.token, sourceProjectTitle: page.title };
    renderSidebarRowMenu();
    await invokeAssistantProjectSources(assistantSidebarRowMenu, "open");
}
function verifiedSidebarOptions(value) {
    const choices = { root: ["sort", "arrangement", "filters", "sections", "expand-all"], sort: ["updated", "manual"], arrangement: ["by-project", "single-list"], filters: ["chatgpt", "codex", "pages", "slides", "spreadsheets", "files", "project-chats", "dot-chats", "scheduled"], sections: ["pinned", "projects"] };
    if (!value || typeof value.token !== "string" || !value.token || value.token.length > 256 || !Object.hasOwn(choices, value.level) || !Array.isArray(value.items) || value.items.length === 0 || value.items.length > 9 ||
        new Set(value.items.map(row => row.id)).size !== value.items.length)
        return null;
    const ids = choices[value.level];
    if (!value.items.every(row => row && ids.includes(row.id) && typeof row.label === "string" && row.label.length > 0 && row.label.length <= 120 && typeof row.disabled === "boolean" &&
        (value.level === "root" ? row.id === "expand-all" ? row.kind === "unavailable" && row.disabled : row.kind === "submenu" && row.selected === undefined :
            value.level === "sort" || value.level === "arrangement" ? row.kind === "choice" && typeof row.selected === "boolean" : row.kind === "toggle" && typeof row.selected === "boolean")))
        return null;
    if (value.level !== "root" && value.items.length !== ids.length || ["sort", "arrangement"].includes(value.level) && value.items.filter(row => row.selected).length !== 1)
        return null;
    return value;
}
function sidebarOptionsAvailable(id) {
    const current = assistantPresentationSnapshot, snapshot = current?.snapshot, kind = id === "group:projects-options" ? "projects" : id === "group:recent-options" ? "recent" : null;
    return Boolean(kind && current && current.tabId === assistantSelectedTab && assistantReadySnapshot(snapshot) && snapshot?.route && snapshot.sidebar?.groups.filter(group => group.kind === kind && group.optionsAvailable === true).length === 1 &&
        !snapshot.working && assistantPresentationEligible() && !assistantNativeAction && !assistantMenuState && !assistantProviderOpen && !assistantReconcileBusy && !assistantUncertain.has(current.tabId) &&
        !assistantExternalDraftTabs.has(current.tabId) && !attachmentBlocksTab(current.tabId) && !projectOperationBlocked(current.tabId) && !assistantAuxiliaryBlocksTab(current.tabId) && !hasAssistantTabDraft(current.tabId));
}
async function invokeSidebarOptions(menu, operation, choice) {
    const bridge = window.equinoxShell;
    if (!bridge?.assistantSidebarAction || !menu.sectionOptions || assistantSidebarRowMenu !== menu || menu.busy || menu.tabId !== assistantSelectedTab || !assistantPresentationEligible() ||
        assistantNativeAction || assistantMenuState || assistantProviderOpen || assistantReconcileBusy || transcriptBlocksTab(menu.tabId) || assistantUncertain.has(menu.tabId) || attachmentBlocksTab(menu.tabId) ||
        projectOperationBlocked(menu.tabId) || assistantPresentationSnapshot?.snapshot.route !== menu.route)
        return false;
    const old = menu.optionMenu;
    if (operation === "options-open" && (old || menu.uncertain))
        return false;
    if (operation !== "options-open" && operation !== "options-recover" && (!old || menu.uncertain))
        return false;
    if (operation === "options-submenu" && (!old || old.level !== "root" || !old.items.some(row => row.id === choice && row.kind === "submenu" && !row.disabled)))
        return false;
    if (operation === "options-select" && (!old || old.level === "root" || !old.items.some(row => row.id === choice && !row.disabled && (row.kind === "choice" || row.kind === "toggle"))))
        return false;
    if (operation === "options-back" && old?.level === "root" || operation === "options-close" && old?.level !== "root")
        return false;
    menu.busy = true;
    menu.notice = "";
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderSidebarRowMenu();
    renderAssistantPresentation();
    let receipt = null;
    try {
        receipt = await bridge.assistantSidebarAction({ tabId: menu.tabId, route: menu.route, id: menu.id, operation, ...(operation !== "options-open" && operation !== "options-recover" ? { token: old.token } : {}), ...(choice ? { choice } : {}) });
    }
    catch { /* Never replay a preference change. */ }
    if (assistantSidebarRowMenu !== menu)
        return false;
    menu.busy = false;
    const verified = verifiedSidebarOptions(receipt?.options);
    if (verified && (receipt?.outcome === "confirmed" || receipt?.outcome === "uncertain" && receipt.pending === false)) {
        menu.optionMenu = verified;
        menu.uncertain = false;
        menu.notice = receipt.outcome === "uncertain" ? "Sidebar preference could not be verified. No change was repeated." : "";
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (receipt?.menuClosed === true && !receipt.options && (receipt.outcome === "confirmed" || receipt.outcome === "uncertain" && receipt.pending === false)) {
        if (receipt.outcome === "uncertain")
            assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "Sidebar preference could not be verified. No change was repeated." };
        forgetSidebarRowMenu();
        invalidateAssistantPresentation(true);
        return true;
    }
    if (receipt?.outcome === "refused" && !receipt.pending && !menu.uncertain) {
        if (operation === "options-open") {
            assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "Sidebar options could not be opened. Try again after the sidebar refreshes." };
            forgetSidebarRowMenu();
            invalidateAssistantPresentation(true);
            return true;
        }
        menu.notice = "The sidebar preference was not accepted.";
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    menu.uncertain = true;
    menu.notice = "Sidebar preference could not be verified. Recover the menu before continuing. No change will be repeated.";
    renderSidebarRowMenu(true);
    renderAssistantPresentation();
    return false;
}
async function openSidebarOptions(id, anchor) {
    if (!sidebarOptionsAvailable(id) || !window.equinoxShell?.assistantSidebarAction)
        return;
    const current = assistantPresentationSnapshot;
    assistantSidebarRowRefusal = null;
    assistantSidebarRowMenu = { tabId: current.tabId, route: current.snapshot.route, id, title: localizeUiText(id === "group:projects-options" ? "Project sidebar options" : "Chat sidebar options"), anchor, busy: false, uncertain: false, notice: "", sectionOptions: true };
    renderSidebarRowMenu();
    await invokeSidebarOptions(assistantSidebarRowMenu, "options-open");
}
function closeOrRecoverSidebarMenu(menu) {
    if (menu.sectionOptions)
        return invokeSidebarOptions(menu, menu.uncertain ? "options-recover" : menu.optionMenu?.level === "root" ? "options-close" : "options-back");
    if (menu.archiveConfirm && !menu.busy && !menu.uncertain) {
        menu.archiveConfirm = false;
        renderSidebarRowMenu(true);
        return;
    }
    return menu.projectCreate ? invokeAssistantProjectCreate(menu, menu.uncertain ? "recover" : "cancel") : menu.projectSources ? menu.sourceUpload && !menu.uncertain ? Promise.resolve(false) : invokeAssistantProjectSources(menu, menu.uncertain ? "recover" : "close") : menu.project ? invokeAssistantProjectMenu(menu, menu.uncertain ? "recover" : menu.projectSettings ? "settings-close" : menu.projectEditor ? "rename-cancel" : "close") : invokeSidebarRowMenu(menu, menu.uncertain ? "recover" : "close");
}
function verifiedSidebarRowMenu(value) {
    const allowed = ["pin", "unpin", "rename", "archive", "share", "copy-link", "lock", "move-project", "delete"];
    return value && typeof value.token === "string" && value.token.length > 0 && value.token.length <= 256 && Array.isArray(value.items) && value.items.length <= 20 &&
        value.items.every(item => item && allowed.includes(item.id) && typeof item.label === "string" && item.label.length > 0 && item.label.length <= 100 && typeof item.disabled === "boolean") &&
        new Set(value.items.map(item => item.id)).size === value.items.length &&
        (value.projectTargets === undefined || value.items.length === 0 && Array.isArray(value.projectTargets) && value.projectTargets.length <= 96 &&
            value.projectTargets.every(target => target && typeof target.id === "string" && (/^project:g-p-[a-f0-9]{32}$/u.test(target.id) || target.disabled === true && /^unavailable:\d{1,2}$/u.test(target.id)) && typeof target.label === "string" && target.label.length > 0 && target.label.length <= 200 && typeof target.disabled === "boolean") &&
            new Set(value.projectTargets.map(target => target.id)).size === value.projectTargets.length) ? value : null;
}
function sidebarRowActionEnabled(item) {
    return !item.disabled && (item.id === "archive" ? item.confirmation === true : (item.id === "pin" || item.id === "unpin" || item.id === "rename" || item.id === "move-project" || item.id === "copy-link") && !item.confirmation);
}
function sidebarRenameInput() { return $("assistant-native-sidebar-rename-value"); }
function placeSidebarRowMenu() {
    const state = assistantSidebarRowMenu, popup = $("assistant-native-sidebar-menu");
    if (!state || popup.hidden)
        return;
    const rect = (state.anchor.isConnected ? state.anchor : $("assistant-native-sidebar")).getBoundingClientRect(), width = Math.min(state.projectSettings ? 520 : 250, innerWidth - 12), gap = 5;
    if (state.projectSettings) {
        popup.style.width = width + "px";
        popup.style.left = Math.max(6, (innerWidth - width) / 2) + "px";
        popup.style.top = Math.max(6, (innerHeight - Math.min(innerHeight - 12, popup.scrollHeight)) / 2) + "px";
        popup.style.maxHeight = Math.max(100, innerHeight - 12) + "px";
        return;
    }
    popup.style.width = width + "px";
    popup.style.left = Math.max(6, Math.min(innerWidth - width - 6, rect.right + gap)) + "px";
    const height = Math.min(390, Math.max(100, popup.scrollHeight));
    popup.style.top = Math.max(6, Math.min(innerHeight - height - 6, rect.top)) + "px";
    popup.style.maxHeight = Math.max(100, innerHeight - 12) + "px";
}
function renderSidebarRowMenu(focus = false) {
    const menu = assistantSidebarRowMenu, popup = $("assistant-native-sidebar-menu"), rows = $("assistant-native-sidebar-menu-items"), rename = $("assistant-native-sidebar-rename");
    popup.hidden = !menu;
    popup.classList.toggle("is-project-settings", !!menu?.projectSettings);
    if (!menu) {
        rows.replaceChildren();
        sidebarRenameInput().value = "";
        rename.hidden = true;
        return;
    }
    $("assistant-native-sidebar-menu-title").textContent = menu.projectSettings ? localizeUiText(menu.projectSettings.title) : menu.sourceUpload ? localizeUiText("Project source files") : menu.menu?.projectTargets !== undefined ? localizeUiText("Move to project") : menu.title;
    popup.setAttribute("aria-busy", String(menu.busy));
    const status = $("assistant-native-sidebar-menu-status");
    status.hidden = !menu.busy && !menu.notice;
    setText("assistant-native-sidebar-menu-status", menu.busy ? (menu.sourceOperation === "choose-files" ? "Choosing project files…" : menu.sourceOperation === "upload-files" ? "Uploading project files…" : menu.sourceOperation === "cancel-files" ? "Cancelling selected files…" : "Loading options…") : menu.notice);
    const operationLocked = menu.busy || !!assistantNativeAction || !!assistantMenuState || assistantProviderOpen || projectOperationBlocked(menu.tabId) || transcriptBlocksTab(menu.tabId);
    const close = $("assistant-native-sidebar-menu-close"), submenu = menu.menu?.projectTargets !== undefined || !!menu.optionMenu && menu.optionMenu.level !== "root";
    close.hidden = (!!menu.sourceUpload || !!menu.createEditor) && !menu.uncertain;
    close.disabled = operationLocked;
    close.textContent = menu.uncertain ? "↻" : submenu ? "‹" : "×";
    close.title = localizeUiText(menu.uncertain ? "Recover menu" : submenu ? menu.sectionOptions ? "Back" : "Back to conversation actions" : "Close");
    close.setAttribute("aria-label", close.title);
    $("assistant-native-sidebar-menu-recover").hidden = !menu.uncertain;
    $("assistant-native-sidebar-menu-recover").disabled = operationLocked;
    rename.hidden = !menu.rename;
    rows.hidden = !!menu.rename;
    setText("assistant-native-sidebar-rename-label", menu.project || menu.projectCreate ? "Project name" : "Rename conversation");
    const renameInput = sidebarRenameInput();
    renameInput.maxLength = menu.createEditor?.maxLength ?? menu.projectEditor?.maxLength ?? 200;
    const memory = $("assistant-native-project-create-memory");
    memory.hidden = !menu.createEditor;
    if (menu.createEditor)
        setText("assistant-native-project-create-memory", "Default memory");
    $("assistant-native-sidebar-rename-save").textContent = localizeUiText(menu.projectCreate ? "Create project" : "Save");
    renameInput.disabled = !menu.projectEditor && !menu.createEditor && (operationLocked || menu.uncertain);
    renameInput.readOnly = (!!menu.projectEditor || !!menu.createEditor) && (operationLocked || menu.uncertain);
    $("assistant-native-sidebar-rename-save").disabled = operationLocked || menu.uncertain || (menu.projectCreate ? !projectCreateTextValid(menu, renameInput.value) || menu.createExpected !== undefined : menu.project ? !projectRenameTextValid(menu, renameInput.value) : !renameInput.value.trim() || renameInput.value === menu.title || renameInput.value.length > 200);
    $("assistant-native-sidebar-rename-cancel").disabled = operationLocked || (!!menu.projectEditor || !!menu.createEditor) && menu.uncertain;
    const options = [];
    rows.setAttribute("aria-label", localizeUiText(menu.sectionOptions ? menu.title : menu.projectCreate ? "New project" : menu.projectSources ? "Add source" : menu.projectSettings ? "Project settings" : menu.project ? "Project actions" : "Conversation actions"));
    if (menu.sectionOptions) {
        for (const item of menu.optionMenu?.items ?? []) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "assistant-native-menu-item";
            button.disabled = operationLocked || menu.uncertain || item.disabled;
            if (item.kind === "choice" || item.kind === "toggle") {
                button.setAttribute("role", item.kind === "choice" ? "menuitemradio" : "menuitemcheckbox");
                button.setAttribute("aria-checked", String(item.selected === true));
            }
            const text = document.createElement("span");
            text.textContent = localizeUiText(item.label);
            button.append(text);
            if (item.kind === "submenu" || item.selected === true || item.kind === "unavailable") {
                const indicator = document.createElement("small");
                indicator.textContent = item.kind === "submenu" ? "›" : item.selected === true ? "✓" : localizeUiText("Unavailable");
                button.append(indicator);
            }
            button.addEventListener("click", event => { if (event.isTrusted && !button.disabled && assistantSidebarRowMenu === menu)
                void invokeSidebarOptions(menu, item.kind === "submenu" ? "options-submenu" : "options-select", item.id); });
            options.push(button);
        }
    }
    if (menu.projectSettings) {
        const settings = menu.projectSettings, notice = document.createElement("p");
        notice.className = "assistant-native-inline-note";
        notice.textContent = localizeUiText(settings.editEvidence?.instructions === "save-observed-unverified" ? "Read-only project settings. A Save control was observed but editing is not verified." : "Read-only project settings. The provider has no verified explicit save action.");
        options.push(notice);
        for (const field of settings.fields) {
            const holder = document.createElement("div"), label = document.createElement("label");
            holder.className = "assistant-native-project-setting-field";
            label.textContent = localizeUiText(field.label);
            holder.append(label);
            if (field.value !== undefined) {
                const control = field.id === "instructions" ? document.createElement("textarea") : document.createElement("input");
                control.id = "assistant-project-setting-" + field.id;
                control.value = field.value;
                control.readOnly = true;
                control.spellcheck = false;
                label.htmlFor = control.id;
                if (control instanceof HTMLTextAreaElement)
                    control.rows = 5;
                holder.append(control);
                if (field.unavailableReason) {
                    const hint = document.createElement("p");
                    hint.className = "assistant-native-inline-note";
                    hint.textContent = localizeUiText(field.unavailableReason);
                    holder.append(hint);
                }
            }
            else {
                const unavailable = document.createElement("p");
                unavailable.className = "assistant-native-inline-note";
                unavailable.textContent = localizeUiText(field.unavailableReason);
                holder.append(unavailable);
                if (field.id === "instructions" && (field.disclosureAvailable === true || menu.projectInstructionsRecoverOnly)) {
                    const show = document.createElement("button");
                    show.type = "button";
                    show.className = "button secondary compact assistant-project-instructions-show";
                    show.textContent = localizeUiText("Show project instructions");
                    show.disabled = operationLocked || menu.uncertain || hasAssistantTabDraft(menu.tabId);
                    show.addEventListener("click", event => { if (!event.isTrusted || show.disabled || assistantSidebarRowMenu !== menu || menu.busy || menu.uncertain)
                        return; menu.projectInstructionsRequested = true; void invokeAssistantProjectMenu(menu, menu.projectInstructionsRecoverOnly ? "recover" : "settings-show-instructions"); });
                    holder.append(show);
                }
            }
            options.push(holder);
        }
        const preferences = document.createElement("div");
        preferences.className = "assistant-native-project-settings-preferences";
        for (const item of settings.preferences) {
            const row = document.createElement("div"), label = document.createElement("strong"), detail = document.createElement("small");
            label.textContent = localizeUiText(item.label);
            detail.textContent = localizeUiText(item.id === "space-access" ? (item.selected ? "On" : "Off") : item.detail ?? "Unavailable");
            row.append(label, detail);
            preferences.append(row);
        }
        options.push(preferences);
    }
    else if (menu.project) {
        for (const item of menu.projectMenu?.items ?? []) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "assistant-native-menu-item";
            button.disabled = operationLocked || menu.uncertain || !projectMenuActionAvailable(menu, item);
            const label = document.createElement("span");
            label.textContent = localizeUiText(item.label);
            button.append(label);
            if (button.disabled && !operationLocked && !menu.uncertain) {
                const unavailable = document.createElement("small");
                unavailable.textContent = localizeUiText("Unavailable");
                button.append(unavailable);
            }
            button.addEventListener("click", event => { if (event.isTrusted && !button.disabled && assistantSidebarRowMenu === menu && (item.id === "home" || item.id === "rename" || item.id === "pin" || item.id === "unpin" || item.id === "settings"))
                void invokeAssistantProjectMenu(menu, "act", item.id); });
            options.push(button);
        }
        if (menu.projectMenu && !menu.projectMenu.items.length) {
            const note = document.createElement("p");
            note.className = "assistant-native-inline-note";
            note.textContent = localizeUiText("No verified project actions are currently available.");
            options.push(note);
        }
    }
    if (menu.projectSources) {
        if (menu.sourceUpload) {
            const upload = menu.sourceUpload, head = document.createElement("p");
            head.className = "assistant-native-inline-note";
            head.textContent = menu.sourceProjectTitle ? localizeUiText("Destination project") + ": " + menu.sourceProjectTitle : localizeUiText("Destination: this project");
            options.push(head);
            if (upload.files.length) {
                const files = document.createElement("div");
                files.className = "assistant-native-project-upload-files";
                files.setAttribute("aria-label", localizeUiText("Selected project files"));
                for (const file of upload.files) {
                    const row = document.createElement("div");
                    row.className = "assistant-native-project-upload-file";
                    const name = document.createElement("span");
                    name.textContent = file.name;
                    name.title = file.name;
                    const size = document.createElement("small");
                    size.textContent = file.size >= 1024 * 1024 ? (file.size / (1024 * 1024)).toFixed(1) + " MiB" : Math.ceil(file.size / 1024) + " KiB";
                    row.append(assistantIcon("M6 3h8l4 4v14H6zM14 3v5h4"), name, size);
                    files.append(row);
                }
                options.push(files);
            }
            const detail = document.createElement("p");
            detail.className = "assistant-native-inline-note";
            detail.textContent = localizeUiText(menu.sourceUploadAttempted || upload.state === "uploading" ?
                "Files may have been uploaded; the result is unverified. Do not upload them again." :
                upload.state === "uncertain" ? "Selected file cleanup could not be verified. Close this tab if recovery remains unavailable." : upload.state === "choosing" ? "The native file chooser has not finished." : "Files are staged locally and have not been uploaded. Upload sends these files to this project.");
            options.push(detail);
            if (upload.state === "staged" && !menu.sourceUploadAttempted) {
                const controls = document.createElement("div");
                controls.className = "assistant-native-project-upload-controls";
                const cancel = document.createElement("button");
                cancel.type = "button";
                cancel.className = "button secondary compact";
                cancel.textContent = localizeUiText("Cancel selected files");
                const send = document.createElement("button");
                send.type = "button";
                send.className = "button primary compact";
                send.textContent = localizeUiText("Upload to this project");
                cancel.disabled = send.disabled = operationLocked || !canDispatchProjectSourceUpload(menu);
                cancel.addEventListener("click", event => { if (event.isTrusted && !cancel.disabled && assistantSidebarRowMenu === menu)
                    void invokeAssistantProjectSources(menu, "cancel-files"); });
                send.addEventListener("click", event => { if (event.isTrusted && !send.disabled && assistantSidebarRowMenu === menu)
                    void invokeAssistantProjectSources(menu, "upload-files"); });
                controls.append(cancel, send);
                options.push(controls);
            }
        }
        else {
            for (const item of menu.sourceMenu?.items ?? []) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "assistant-native-menu-item";
                const available = item.id === "upload-file" && !item.disabled;
                button.disabled = operationLocked || menu.uncertain || !available;
                const label = document.createElement("span");
                label.textContent = localizeUiText(item.label);
                button.append(label);
                if (!available) {
                    const unavailable = document.createElement("small");
                    unavailable.textContent = localizeUiText("Unavailable");
                    button.append(unavailable);
                }
                button.addEventListener("click", event => { if (event.isTrusted && !button.disabled && assistantSidebarRowMenu === menu && available)
                    void invokeAssistantProjectSources(menu, "choose-files"); });
                options.push(button);
            }
            if (menu.sourceMenu) {
                const note = document.createElement("p");
                note.className = "assistant-native-inline-note";
                note.textContent = localizeUiText(menu.sourceMenu.items.some(item => item.id === "upload-file" && !item.disabled) ?
                    "Choose files first, then explicitly upload them to this project." : "These source choices are visible, but adding sources is not yet available in Assistant.");
                options.push(note);
            }
        }
    }
    if (menu.archiveConfirm) {
        const warning = document.createElement("p");
        warning.className = "assistant-native-inline-note";
        warning.textContent = localizeUiText("Archive this conversation? It will leave your recent chats if the provider accepts the action. This does not delete it; the result may need checking in archived conversations.");
        options.push(warning);
        const confirm = document.createElement("button");
        confirm.type = "button";
        confirm.className = "assistant-native-menu-item";
        confirm.textContent = localizeUiText("Archive conversation");
        confirm.disabled = operationLocked || menu.uncertain || !!menu.archiveAttempted;
        confirm.addEventListener("click", event => { if (event.isTrusted && !confirm.disabled && assistantSidebarRowMenu === menu && menu.archiveConfirm)
            void invokeSidebarRowMenu(menu, "act", "archive"); });
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "assistant-native-menu-item";
        cancel.textContent = localizeUiText("Cancel");
        cancel.disabled = operationLocked || menu.uncertain;
        cancel.addEventListener("click", event => { if (event.isTrusted && !cancel.disabled && assistantSidebarRowMenu === menu) {
            menu.archiveConfirm = false;
            renderSidebarRowMenu(true);
        } });
        options.push(confirm, cancel);
    }
    for (const item of menu.project || menu.projectSources || menu.archiveConfirm || menu.sectionOptions ? [] : menu.menu?.items ?? []) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "assistant-native-menu-item";
        button.disabled = operationLocked || menu.uncertain || !sidebarRowActionEnabled(item) || item.id === "copy-link" && !!menu.copyAttempted || item.id === "archive" && !!menu.archiveAttempted;
        const label = document.createElement("span");
        label.textContent = localizeUiText(item.id === "copy-link" ? "Copy conversation link" : item.id === "archive" ? "Archive conversation" : item.label);
        button.append(label);
        if (item.id === "copy-link")
            button.title = localizeUiText("Copies the conversation link, not a public share link.");
        if (!sidebarRowActionEnabled(item)) {
            const unavailable = document.createElement("small");
            unavailable.textContent = localizeUiText("Unavailable");
            button.append(unavailable);
            const detail = sidebarPinDetail(item.detail);
            if (detail) {
                button.title = detail;
                button.setAttribute("aria-label", label.textContent + " " + unavailable.textContent + "; " + detail);
            }
        }
        button.addEventListener("click", event => {
            if (!event.isTrusted || button.disabled || assistantSidebarRowMenu !== menu)
                return;
            if (item.id === "rename") {
                menu.rename = true;
                sidebarRenameInput().value = menu.title;
                renderSidebarRowMenu(true);
            }
            else if (item.id === "archive") {
                menu.archiveConfirm = true;
                renderSidebarRowMenu(true);
            }
            else
                void invokeSidebarRowMenu(menu, "act", item.id);
        });
        options.push(button);
    }
    if (menu.menu?.projectTargets !== undefined) {
        const intro = document.createElement("p");
        intro.className = "assistant-native-inline-note";
        intro.textContent = localizeUiText("Choose the destination for this conversation.");
        options.push(intro);
        if (!menu.menu.projectTargets.length) {
            const empty = document.createElement("p");
            empty.className = "assistant-native-inline-note";
            empty.textContent = localizeUiText("No verified project destinations are currently available.");
            options.push(empty);
        }
        for (const target of menu.menu.projectTargets) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "assistant-native-menu-item";
            button.disabled = operationLocked || menu.uncertain || target.disabled;
            const label = document.createElement("span");
            label.textContent = target.label;
            button.append(assistantIcon("M3 6h7l2 2h9v12H3z"), label);
            if (target.disabled) {
                const unavailable = document.createElement("small");
                unavailable.textContent = localizeUiText("Unavailable");
                button.append(unavailable);
            }
            button.addEventListener("click", event => { if (event.isTrusted && !button.disabled && assistantSidebarRowMenu === menu)
                void invokeSidebarRowMenu(menu, "move-project", undefined, undefined, target.id); });
            options.push(button);
        }
    }
    rows.replaceChildren(...options);
    placeSidebarRowMenu();
    if (focus)
        requestAnimationFrame(() => {
            if (assistantSidebarRowMenu !== menu)
                return;
            if (menu.rename && !menu.uncertain)
                sidebarRenameInput().focus();
            else if (menu.archiveConfirm) {
                (rows.querySelectorAll("button:not(:disabled)")[1] ?? $("assistant-native-sidebar-menu-close")).focus();
            }
            else
                (popup.querySelector(menu.uncertain ? "#assistant-native-sidebar-menu-recover:not(:disabled)" : "#assistant-native-sidebar-menu-items button:not(:disabled)") ?? $("assistant-native-sidebar-menu-close")).focus();
        });
}
function forgetSidebarRowMenu(restoreFocus = true) {
    const menu = assistantSidebarRowMenu;
    assistantSidebarRowMenu = null;
    renderSidebarRowMenu();
    renderAssistantPresentation();
    if (restoreFocus && menu?.anchor.isConnected)
        menu.anchor.focus();
    scheduleAssistantPresentation(0);
}
async function invokeSidebarRowMenu(menu, operation, action, text, projectId) {
    const bridge = window.equinoxShell;
    if (!bridge?.assistantSidebarAction || menu.project || menu.projectSources || menu.projectCreate || assistantSidebarRowMenu !== menu || menu.busy || menu.tabId !== assistantSelectedTab || !assistantPresentationEligible() ||
        assistantNativeAction || assistantMenuState || assistantProviderOpen || assistantReconcileBusy || transcriptBlocksTab(menu.tabId) || assistantUncertain.has(menu.tabId) || attachmentBlocksTab(menu.tabId) ||
        projectOperationBlocked(menu.tabId) || assistantPresentationSnapshot?.snapshot.route !== menu.route)
        return false;
    if (operation === "open" && (menu.uncertain || menu.menu))
        return false;
    if (operation === "act") {
        const item = menu.menu?.items.find(row => row.id === action);
        if (menu.uncertain || !item || !sidebarRowActionEnabled(item) || action === "copy-link" && menu.copyAttempted || action === "archive" && (!menu.archiveConfirm || menu.archiveAttempted || item.confirmation !== true) || action === "rename" && (!menu.rename || typeof text !== "string" || !text.trim() || text.length > 200 || text === menu.title || /[\u0000-\u001f\u007f]/u.test(text)))
            return false;
    }
    if (operation === "move-project" && (menu.uncertain || typeof projectId !== "string" || !/^project:g-p-[a-f0-9]{32}$/u.test(projectId) || !menu.menu?.projectTargets?.some(target => target.id === projectId && !target.disabled)))
        return false;
    if (operation !== "move-project" && projectId !== undefined)
        return false;
    if ((operation === "act" || operation === "close" || operation === "move-project") && !menu.menu?.token)
        return false;
    if (operation === "close" && menu.uncertain)
        return false;
    menu.busy = true;
    menu.notice = "";
    if (operation === "act" && action === "copy-link")
        menu.copyAttempted = true;
    if (operation === "act" && action === "archive") {
        menu.archiveAttempted = true;
        menu.archiveConfirm = false;
    }
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderSidebarRowMenu();
    renderAssistantPresentation();
    let receipt = null;
    try {
        receipt = await bridge.assistantSidebarAction({ tabId: menu.tabId, route: menu.route, id: menu.id, operation,
            ...(operation === "act" || operation === "close" || operation === "move-project" ? { token: menu.menu.token } : {}), ...(action ? { action } : {}), ...(text !== undefined ? { text } : {}), ...(projectId !== undefined ? { projectId } : {}), ...(operation === "act" && action === "archive" ? { confirmed: true } : {}) });
    }
    catch { /* No retry of an ambiguous provider action. */ }
    if (assistantSidebarRowMenu !== menu)
        return false;
    menu.busy = false;
    const fresh = verifiedSidebarRowMenu(receipt?.menu);
    const restoredParent = menu.menu?.projectTargets !== undefined && fresh?.projectTargets === undefined && !!fresh && fresh.token !== menu.menu.token;
    if (receipt?.outcome === "confirmed" && fresh && (operation === "open" && fresh.projectTargets === undefined ||
        operation === "recover" && (menu.menu?.projectTargets === undefined || fresh.projectTargets !== undefined || restoredParent) ||
        operation === "act" && action === "move-project" && fresh.projectTargets !== undefined || operation === "close" && restoredParent)) {
        menu.menu = fresh;
        menu.rename = false;
        menu.archiveConfirm = false;
        menu.uncertain = false;
        menu.notice = menu.archiveAttempted ? "Archive could not be verified. No action was repeated." : menu.copyAttempted ? "Copy could not be verified. No action was repeated." : "";
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (receipt?.menuClosed === true && receipt.outcome === "uncertain" && receipt.pending === false && !receipt.menu && receipt.reason === "sidebar-archive-result-unverified") {
        assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "Archive could not be verified. No action was repeated. Check archived conversations." };
        forgetSidebarRowMenu();
        invalidateAssistantPresentation(true);
        return true;
    }
    if (receipt?.menuClosed === true && !receipt.menu && (receipt.outcome === "confirmed" && operation === "act" && action === "copy-link" ||
        receipt.outcome === "refused" && (receipt.reason === "sidebar-copy-failed" || receipt.reason === "sidebar-copy-not-performed"))) {
        assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: receipt.outcome === "confirmed" ? "Conversation link copied." : "The conversation link was not copied.", ...(receipt.outcome === "refused" ? { reason: receipt.reason } : {}) };
        forgetSidebarRowMenu();
        invalidateAssistantPresentation(true);
        return true;
    }
    if (receipt?.outcome === "confirmed" && !receipt.menu && operation !== "open" && !(operation === "act" && (action === "copy-link" || action === "move-project"))) {
        // A read-only recovery proves closure, not that a clipboard write occurred.
        if (menu.archiveAttempted)
            assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "Archive could not be verified. No action was repeated." };
        else if (menu.copyAttempted)
            assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, notice: "Copy could not be verified. No action was repeated." };
        forgetSidebarRowMenu();
        invalidateAssistantPresentation(true);
        return true;
    }
    if (receipt?.outcome === "refused" && !receipt.pending) {
        if (operation === "open") {
            const reason = sidebarSafeActionReason(receipt.reason);
            assistantSidebarRowRefusal = { tabId: menu.tabId, route: menu.route, ...(reason ? { reason } : {}) };
            forgetSidebarRowMenu();
            invalidateAssistantPresentation(true);
            return true;
        }
        if (operation === "act" && action === "copy-link")
            menu.copyAttempted = false;
        if (operation === "act" && action === "archive")
            menu.archiveAttempted = false;
        menu.notice = "The conversation action was not accepted.";
        renderSidebarRowMenu(true);
        renderAssistantPresentation();
        return false;
    }
    menu.uncertain = true;
    menu.notice = "The conversation action could not be verified. Recover the menu before continuing. No action will be repeated.";
    renderSidebarRowMenu(true);
    renderAssistantPresentation();
    return false;
}
async function openSidebarRowMenu(id, anchor) {
    const current = assistantPresentationSnapshot, chat = currentSidebarChat(id);
    if (!window.equinoxShell?.assistantSidebarAction || !chat || !sidebarRowMenuAvailable(id) || !current?.snapshot.route || !assistantPresentationEligible() || assistantSidebarRowMenu || transcriptBlocksTab(current.tabId) || assistantNativeAction || assistantMenuState || assistantProviderOpen || assistantReconcileBusy || assistantUncertain.has(current.tabId) || attachmentBlocksTab(current.tabId) || projectOperationBlocked(current.tabId))
        return;
    assistantSidebarRowRefusal = null;
    assistantSidebarRowMenu = { tabId: current.tabId, route: current.snapshot.route, id, title: chat.title, anchor, busy: false, uncertain: false, notice: "" };
    renderSidebarRowMenu();
    await invokeSidebarRowMenu(assistantSidebarRowMenu, "open");
}
let assistantHistoryLoad = null;
let assistantHistoryNotice = null;
function verifiedHistoryCatalogue(snapshot) {
    const catalogue = snapshot?.historyCatalogue, groups = snapshot?.sidebar?.groups.filter(group => group.kind === "recent" && group.expanded === true);
    if (!catalogue || !catalogue.token || catalogue.token.length > 256 || !Array.isArray(catalogue.rows) || !catalogue.rows.length || catalogue.rows.length > 120 ||
        !["available", "at-end", "limit", "unavailable"].includes(catalogue.state) || groups?.length !== 1)
        return null;
    const primary = new Set(snapshot.conversations.map(row => row.id)), seen = new Set();
    for (const row of catalogue.rows) {
        if (!row || typeof row.id !== "string" || !/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}$/u.test(row.id) || typeof row.title !== "string" || !row.title || row.title.length > 300 || /[\u0000-\u001f\u007f]/u.test(row.title) || primary.has(row.id) || seen.has(row.id))
            return null;
        seen.add(row.id);
    }
    return catalogue;
}
async function openAssistantHistoryCatalogue(id) {
    const current = assistantPresentationSnapshot, snapshot = current?.snapshot, catalogue = verifiedHistoryCatalogue(snapshot), bridge = window.equinoxShell;
    if (!current || !snapshot?.route || !snapshot.token || !assistantReadySnapshot(snapshot) || !catalogue?.rows.some(row => row.id === id) || !bridge?.assistantHistoryCatalogueOpen ||
        !assistantPresentationEligible() || assistantProviderOpen || assistantNativeAction || assistantMenuState || assistantUncertain.has(current.tabId) || snapshot.working || currentAssistantDraft().trim() ||
        assistantExternalDraftTabs.has(current.tabId) || assistantAuxiliaryBlocksTab(current.tabId) || projectOperationBlocked(current.tabId) || attachmentBlocksTab(current.tabId))
        return;
    const pending = { tabId: current.tabId, key: currentAssistantDraftKey(), kind: "open", actionToken: snapshot.token };
    saveAssistantDraft();
    assistantNativeAction = pending;
    assistantNativeNotice = "";
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderAssistantPresentation();
    let outcome = "uncertain";
    try {
        const receipt = await bridge.assistantHistoryCatalogueOpen({ tabId: current.tabId, route: snapshot.route, token: snapshot.token, catalogueToken: catalogue.token, id });
        if (receipt?.outcome === "confirmed" || receipt?.outcome === "refused")
            outcome = receipt.outcome;
    }
    catch { /* No retry after a lost navigation reply. */ }
    finally {
        if (outcome === "uncertain")
            assistantUncertain.set(current.tabId, pending);
        if (outcome === "refused" && assistantSelectedTab === current.tabId)
            assistantNativeNotice = "The action was not submitted. Review your conversation and try again.";
        if (outcome === "confirmed" && assistantSelectedTab === current.tabId)
            closeCompactAssistantSidebar();
        assistantNativeAction = null;
        invalidateAssistantPresentation(false);
        syncEmbeddedChatLayout();
    }
}
function recentSidebarIds(snapshot) {
    const groups = snapshot?.sidebar?.groups.filter(group => group.id === "recent" && group.kind === "recent");
    if (groups?.length !== 1 || groups[0]?.expanded !== true)
        return null;
    const rows = groups[0].items;
    if (!rows.length || rows.some(row => row.kind !== "chat" || !/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}$/u.test(row.id)))
        return null;
    const ids = [...rows.map(row => row.id), ...(verifiedHistoryCatalogue(snapshot)?.rows.map(row => row.id) ?? [])];
    return new Set(ids).size === ids.length ? ids : null;
}
function projectChildIds(snapshot, projectId) {
    const project = currentSidebarProject(projectId, snapshot);
    if (!project || project.expanded !== true || !project.children?.length || project.children.some(row => row.kind !== "chat" || row.projectId !== project.projectId ||
        !/^\/g\/g-p-[a-f0-9]{32}(?:-[a-z0-9][a-z0-9-]{0,126})?\/c\/[A-Za-z0-9_-]{8,160}$/u.test(row.id)))
        return null;
    const ids = project.children.map(row => row.id);
    return new Set(ids).size === ids.length ? ids : null;
}
function canLoadAssistantHistory(projectId) {
    const current = assistantPresentationSnapshot, snapshot = current?.snapshot;
    return !!window.equinoxShell?.assistantSidebarLoadMore && !!current && current.tabId === assistantSelectedTab && assistantReadySnapshot(snapshot) &&
        !!snapshot?.route && !!snapshot.token && (projectId === undefined ? (verifiedHistoryCatalogue(snapshot)?.state ?? snapshot.sidebar?.pagination?.state) === "available" && !!recentSidebarIds(snapshot) :
        currentSidebarProject(projectId, snapshot)?.childPagination?.state === "available" && !!projectChildIds(snapshot, projectId)) && !snapshot.working && assistantPresentationEligible() &&
        !assistantHistoryLoad && !assistantNativeAction && !assistantMenuState && !assistantProviderOpen && !assistantReconcileBusy && !assistantUncertain.has(current.tabId) &&
        !assistantExternalDraftTabs.has(current.tabId) && !attachmentBlocksTab(current.tabId) && !projectOperationBlocked(current.tabId) && !assistantAuxiliaryBlocksTab(current.tabId) &&
        !$("assistant-native-search").value.trim();
}
async function loadAssistantHistory(projectId) {
    if (!canLoadAssistantHistory(projectId))
        return;
    const current = assistantPresentationSnapshot, snapshot = current.snapshot, bridge = window.equinoxShell;
    const ids = (projectId === undefined ? recentSidebarIds(snapshot) : projectChildIds(snapshot, projectId));
    const pending = { tabId: current.tabId, route: snapshot.route, previous: { ...snapshot, messages: [], activity: [] }, ids, ...(projectId ? { projectId } : {}) };
    assistantHistoryLoad = pending;
    assistantHistoryNotice = null;
    assistantSidebarRowRefusal = null;
    saveAssistantDraft();
    assistantNativeAction = { tabId: pending.tabId, key: currentAssistantDraftKey(), kind: "history-more" };
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderAssistantPresentation();
    let receipt = null;
    try {
        receipt = await bridge.assistantSidebarLoadMore({ tabId: pending.tabId, route: pending.route, token: snapshot.token, ...(pending.projectId ? { projectId: pending.projectId } : {}) });
    }
    catch { /* A scroll receipt can be lost; never dispatch it again automatically. */ }
    finally {
        if (assistantHistoryLoad === pending) {
            pending.outcome = receipt?.outcome === "confirmed" ? "confirmed" : receipt?.outcome === "refused" ? "refused" : "uncertain";
            const diagnostic = sidebarSafeHistoryWake(receipt?.diagnostic);
            assistantHistoryNotice = { tabId: pending.tabId, route: pending.route, ...(diagnostic ? { diagnostic } : {}), text: pending.outcome === "confirmed" ? "Refreshing the conversation list…" :
                    receipt?.reason === "sidebar-history-render-unavailable" ? "The hidden conversation view could not load more. Use Search all chats." : receipt?.reason === "sidebar-history-no-new-rows" ? "No additional conversations appeared in this view." : pending.outcome === "refused" ? "More conversations could not be loaded." : "Additional conversations could not be verified. No request was repeated." };
        }
        assistantNativeAction = null;
        invalidateAssistantPresentation(true);
        syncEmbeddedChatLayout();
    }
}
function reconcileAssistantHistory(result) {
    const snap = result.snapshot;
    if (assistantHistoryNotice && (assistantHistoryNotice.tabId !== result.tabId || snap.route !== null && snap.route !== assistantHistoryNotice.route || snap.reason === "sign-in"))
        assistantHistoryNotice = null;
    const pending = assistantHistoryLoad;
    if (!pending)
        return;
    if (pending.tabId !== result.tabId || snap.route !== null && snap.route !== pending.route || snap.reason === "sign-in") {
        assistantHistoryLoad = null;
        return;
    }
    if (!pending.outcome || !assistantReadySnapshot(snap) || snap.route !== pending.route)
        return;
    const ids = pending.projectId ? projectChildIds(snap, pending.projectId) : recentSidebarIds(snap);
    // Retain the prior projection during refresh. No stale ID gains a mutation
    // token: action buttons still require the separate exact current snapshot.
    if (!ids || ids.length < pending.ids.length || pending.ids.some((id, index) => ids[index] !== id)) {
        const diagnostic = assistantHistoryNotice?.tabId === pending.tabId && assistantHistoryNotice.route === pending.route ? sidebarSafeHistoryWake(assistantHistoryNotice.diagnostic) : "";
        assistantHistoryNotice = { tabId: pending.tabId, route: pending.route, ...(diagnostic ? { diagnostic } : {}), text: "Additional conversations could not be verified. No request was repeated." };
        if (pending.projectId)
            assistantHistoryLoad = null;
        return;
    }
    assistantHistoryLoad = null;
    if (ids.length > pending.ids.length) {
        assistantHistoryNotice = { tabId: pending.tabId, route: pending.route, text: "More conversations are now displayed." };
    }
    else if (pending.outcome === "confirmed") {
        assistantHistoryNotice = { tabId: pending.tabId, route: pending.route, text: "Additional conversations could not be verified. No request was repeated." };
    }
}
let assistantWorkspaceDialog = null;
function verifiedWorkspaceCatalogue(value, kind) {
    const text = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/u.test(v);
    return value && value.kind === kind && text(value.title, 100) && typeof value.partial === "boolean" && Array.isArray(value.items) && value.items.length <= (kind === "plugins" || kind === "images" ? 160 : 100) && value.items.every(item => item && text(item.title, 200) && (item.detail === undefined || text(item.detail, 500)) && (item.status === undefined || text(item.status, 100)) && (item.group === undefined || text(item.group, 100)) && (kind !== "images" || Object.keys(item).length === 1)) && (kind !== "images" || value.partial === true && ["Your images", "Görsellerin", "Yours"].includes(value.title)) ? value : null;
}
function canReadAssistantWorkspace(kind) {
    const current = assistantPresentationSnapshot, snapshot = current?.snapshot;
    return !!window.equinoxShell?.assistantWorkspace && !!current && current.tabId === assistantSelectedTab && assistantReadySnapshot(snapshot) && !!snapshot?.route && !!snapshot.token &&
        !snapshot.working && verifiedAssistantWorkspace(snapshot.sidebar?.workspace).some(item => item.id === kind) && assistantPresentationEligible() &&
        !assistantNativeAction && !assistantMenuState && !assistantProviderOpen && !assistantReconcileBusy && !assistantUncertain.has(current.tabId) && !assistantExternalDraftTabs.has(current.tabId) &&
        !attachmentBlocksTab(current.tabId) && !projectOperationBlocked(current.tabId) && !assistantAuxiliaryBlocksTab(current.tabId);
}
async function openAssistantWorkspace(kind, anchor) {
    if (!canReadAssistantWorkspace(kind) || assistantWorkspaceDialog)
        return;
    const current = assistantPresentationSnapshot, snapshot = current.snapshot, bridge = window.equinoxShell;
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-workspace-catalogue";
    dialog.setAttribute("aria-labelledby", "assistant-workspace-catalogue-title");
    const header = document.createElement("header"), title = document.createElement("h2"), close = document.createElement("button");
    title.id = "assistant-workspace-catalogue-title";
    title.textContent = anchor.querySelector("span")?.textContent || localizeUiText(kind === "scheduled" ? "Scheduled" : kind === "plugins" ? "Plugins" : kind === "space" ? "Space" : "Images");
    close.type = "button";
    close.className = "assistant-native-icon";
    close.textContent = "×";
    close.setAttribute("aria-label", localizeUiText("Close"));
    header.append(title, close);
    const note = document.createElement("p");
    note.className = "assistant-workspace-catalogue-note";
    note.setAttribute("role", "status");
    note.textContent = localizeUiText("Reading provider catalogue…");
    const body = document.createElement("div");
    body.className = "assistant-workspace-catalogue-list";
    dialog.append(header, note, body);
    document.body.append(dialog);
    close.addEventListener("click", event => { if (event.isTrusted)
        dialog.close(); });
    dialog.addEventListener("close", () => {
        const owned = assistantWorkspaceDialog?.dialog === dialog;
        if (owned)
            assistantWorkspaceDialog = null;
        dialog.replaceChildren();
        dialog.remove();
        if (anchor.isConnected)
            anchor.focus();
        if (owned && assistantSelectedTab === current.tabId && !assistantPresentationDisposed)
            invalidateAssistantPresentation(true);
    });
    try {
        dialog.showModal();
        assistantWorkspaceDialog = { dialog, tabId: current.tabId, route: snapshot.route };
        // A background poll must not retire the exact projection while its
        // catalogue request holds the provider mutation lane.
        ++assistantPresentationEpoch;
        clearTimeout(assistantPresentationTimer);
    }
    catch {
        dialog.remove();
        return;
    }
    let receipt = null;
    try {
        receipt = await bridge.assistantWorkspace({ tabId: current.tabId, route: snapshot.route, token: snapshot.token, kind });
    }
    catch { }
    if (!dialog.open || !dialog.isConnected)
        return;
    const latest = assistantPresentationSnapshot;
    if (latest?.tabId !== current.tabId || latest.snapshot.route !== snapshot.route) {
        dialog.close();
        return;
    }
    const catalogue = receipt?.outcome === "confirmed" ? verifiedWorkspaceCatalogue(receipt.catalogue, kind) : null;
    if (!catalogue) {
        note.textContent = localizeUiText("The provider catalogue could not be verified. No changes were made.");
        const stage = receipt?.diagnostic;
        const lines = [];
        if (typeof stage === "string" && /^workspace-stage=(?:workspace|plugins-workspace|images-workspace)-[a-z0-9-]{1,64} paints=\d{1,3}(?: viewport=\d{1,4}\/\d{1,4} main=\d{1,3}\/\d{1,3} headings=\d{1,3} rows=\d{1,3} tiles=\d{1,3})?$/u.test(stage))
            lines.push(stage);
        else if (typeof receipt?.reason === "string" && /^(?:workspace|plugins-workspace|images-workspace)-[a-z0-9-]{1,64}$/u.test(receipt.reason))
            lines.push("workspace-stage=" + receipt.reason);
        const labels = receipt?.observedTabLabels;
        if (kind === "images" && Array.isArray(labels) && labels.length > 0 && labels.length <= 2 && labels.every(v => typeof v === "string" && v.length > 0 && v.length <= 80 && !/https?:|www\.|@|[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/iu.test(v)))
            lines.push(localizeUiText("Provider tabs") + ": " + labels.join(" / "));
        // Keep implementation diagnostics available for a developer without
        // turning an ordinary product error into a screen of internal codes.
        if (lines.length) {
            const details = document.createElement("details");
            details.className = "assistant-workspace-diagnostics";
            const summary = document.createElement("summary");
            summary.textContent = localizeUiText("Technical details");
            const content = document.createElement("code");
            content.textContent = lines.join("\n");
            details.append(summary, content);
            body.append(details);
        }
        return;
    }
    title.textContent = kind === "plugins" ? localizeUiText(catalogue.title) : catalogue.title;
    note.textContent = localizeUiText(kind === "space" ? "Selected Space items only. Documents cannot be opened or modified here." : kind === "images" ? "Verified image titles only. Thumbnails, generation, viewing and downloads are unavailable here." : catalogue.partial ? "Only verified visible entries are shown. Changes are unavailable in Assistant." : "Read-only provider catalogue. Changes are unavailable in Assistant.");
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = localizeUiText("Filter displayed entries");
    search.setAttribute("aria-label", search.placeholder);
    search.className = "assistant-workspace-catalogue-search";
    dialog.insertBefore(search, body);
    function renderCatalogue() {
        body.replaceChildren();
        const query = search.value.trim().toLocaleLowerCase(state.language === "tr" ? "tr-TR" : "en-US");
        const items = catalogue.items.filter(item => !query || [item.title, item.detail, item.status, item.group].some(value => value?.toLocaleLowerCase(state.language === "tr" ? "tr-TR" : "en-US").includes(query)));
        if (!items.length) {
            const empty = document.createElement("p");
            empty.textContent = localizeUiText(query ? "No matching displayed entries." : catalogue.partial ? "No entries could be verified." : "No entries in the observed catalogue.");
            body.append(empty);
            return;
        }
        let lastGroup = "";
        for (const item of items) {
            if (item.group && item.group !== lastGroup) {
                const heading = document.createElement("h3");
                heading.textContent = item.group;
                body.append(heading);
                lastGroup = item.group;
            }
            const row = document.createElement("article"), label = document.createElement("strong");
            label.textContent = item.title;
            row.append(label);
            if (item.detail) {
                const detail = document.createElement("span");
                detail.textContent = item.detail;
                row.append(detail);
            }
            if (item.status) {
                const status = document.createElement("small");
                status.textContent = item.status;
                row.append(status);
            }
            body.append(row);
        }
    }
    search.addEventListener("input", renderCatalogue);
    renderCatalogue();
}
const assistantWorkspaceKinds = {
    scheduled: "navigation", space: "navigation", plugins: "navigation", images: "navigation", more: "menu", temporary: "toggle",
    "new-project": "create", "new-space": "menu", "mode-chat": "mode", "mode-work": "mode"
};
function verifiedAssistantWorkspace(catalogue) {
    const items = catalogue?.items;
    if (!Array.isArray(items) || items.length > 10 || items.some(item => !item || !Object.hasOwn(assistantWorkspaceKinds, item.id) ||
        assistantWorkspaceKinds[item.id] !== item.kind || typeof item.label !== "string" || !item.label || item.label.length > 100 ||
        /[\u0000-\u001f\u007f]/u.test(item.label) || item.enabled !== false || item.selected !== undefined &&
        (typeof item.selected !== "boolean" || item.kind !== "mode" && item.kind !== "toggle")) || new Set(items.map(item => item.id)).size !== items.length)
        return [];
    const modes = items.filter(item => item.kind === "mode");
    // Do not claim a selected mode from a partial or contradictory pair.
    return modes.length && (modes.length !== 2 || modes.filter(item => item.selected === true).length !== 1 || modes.filter(item => item.selected === false).length !== 1) ?
        items.filter(item => item.kind !== "mode") : items;
}
const assistantWorkspaceIcons = {
    scheduled: "M5 5h14v15H5zM8 3v4m8-4v4M5 9h14m-7 3v4l3 1",
    space: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    plugins: "M8 7h8v6a4 4 0 0 1-8 0zM10 3v4m4-4v4m-2 10v4",
    images: "M4 5h16v14H4zM7 15l4-4 3 3 2-2 4 4M15 9h.01",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    temporary: "M12 3a9 9 0 1 0 9 9m-9-5v5l3 2m3-10 3 3m0-4v4h-4",
    "new-project": "M3 6h7l2 2h9v12H3zM12 11v6m-3-3h6",
    "new-space": "M4 4h16v16H4zM12 8v8m-4-4h8",
    "mode-chat": "M4 5h16v12H9l-5 4z",
    "mode-work": "M4 7h16v13H4zM9 7V4h6v3m-11 5h16"
};
async function openNativeTemporary() {
    const bridge = window.equinoxShell, current = assistantPresentationSnapshot, snapshot = current?.snapshot;
    if (!bridge?.assistantTemporaryOpen || !current || current.tabId !== assistantSelectedTab || !snapshot?.temporaryAvailable || snapshot.route !== "https://chatgpt.com/" || !snapshot.token || !assistantPresentationEligible() || assistantNativeAction || assistantMenuState || assistantProviderOpen || currentAssistantDraft().trim())
        return;
    const action = { tabId: current.tabId, key: null, kind: "temporary-open" };
    assistantNativeAction = action;
    try {
        const pending = bridge.assistantTemporaryOpen({ tabId: current.tabId, route: snapshot.route, token: snapshot.token });
        renderAssistantPresentation();
        await pending;
    }
    catch { /* No retry: the tab may already be private. */ }
    finally {
        if (assistantNativeAction === action)
            assistantNativeAction = null;
        invalidateAssistantPresentation(false);
        renderAssistantPresentation();
    }
}
async function switchAssistantConversationMode(mode) {
    const current = assistantPresentationSnapshot, proof = current?.snapshot.conversationMode, bridge = window.equinoxShell;
    if (!bridge?.assistantModeSwitch || !current || current.tabId !== assistantSelectedTab || !proof?.token || proof.mode === mode || !assistantPresentationEligible() || assistantNativeAction || assistantMenuState || assistantProviderOpen || assistantSidebarRowMenu || currentAssistantDraft().trim() || hasAssistantTabDraft(current.tabId))
        return;
    const action = { tabId: current.tabId, key: null, kind: "mode-switch" };
    assistantNativeAction = action;
    try {
        const pending = bridge.assistantModeSwitch({ tabId: current.tabId, token: proof.token, mode });
        renderAssistantPresentation();
        await pending;
    }
    catch { /* The old admission is never replayed. */ }
    finally {
        if (assistantNativeAction === action)
            assistantNativeAction = null;
        invalidateAssistantPresentation(false);
        renderAssistantPresentation();
    }
}
function renderAssistantSidebar(snapshot) {
    const host = $("assistant-native-conversations"), search = ($("assistant-native-search").value || "").trim().toLocaleLowerCase(state.language === "tr" ? "tr-TR" : "en-US");
    const current = assistantSelectedTab && assistantEphemeralTabs.has(assistantSelectedTab) ? undefined : assistantPresentationSnapshot?.tabId === assistantSelectedTab ? assistantPresentationSnapshot?.snapshot : undefined;
    const pendingHistory = assistantHistoryLoad?.tabId === assistantSelectedTab && (!current?.route || current.route === assistantHistoryLoad.route) && current?.reason !== "sign-in" ? assistantHistoryLoad : null;
    if (pendingHistory)
        snapshot = pendingHistory.previous;
    const ready = assistantReadySnapshot(current), groups = assistantSidebarGroups(snapshot);
    const diagnostic = sidebarSafeDiagnostic(snapshot?.sidebar?.diagnostic), historyDiagnostic = sidebarSafeHistoryDiagnostic(snapshot?.sidebar?.historyDiagnostic), historyWake = sidebarSafeHistoryWake(assistantHistoryNotice?.diagnostic) || sidebarSafeHistoryWake(snapshot?.sidebar?.historyWakeDiagnostic);
    const refusal = assistantSidebarRowRefusal?.tabId === assistantSelectedTab && assistantSidebarRowRefusal.route === (current?.route ?? snapshot?.route) ? assistantSidebarRowRefusal : null;
    const old = new Map([...host.children].map(node => [node.dataset.listKey, node]));
    const wanted = new Set();
    let position = 0, shownRows = 0;
    const locked = !ready || !!assistantNativeAction || !!assistantMenuState || !!assistantUncertain.get(assistantSelectedTab ?? "") || !!currentAssistantDraft().trim() || attachmentBlocksTab(assistantSelectedTab) || projectOperationBlocked(assistantSelectedTab) || assistantAuxiliaryBlocksTab(assistantSelectedTab);
    $("assistant-native-search").disabled = assistantAuxiliaryBlocksTab(assistantSelectedTab);
    const visibleChat = (item) => !search || item.title.toLocaleLowerCase(state.language === "tr" ? "tr-TR" : "en-US").includes(search);
    function place(node, key) { if (host.children[position] !== node)
        host.insertBefore(node, host.children[position] ?? null); wanted.add(key); ++position; }
    const verifiedWorkspace = verifiedAssistantWorkspace(snapshot?.sidebar?.workspace);
    const modeProof = current?.conversationMode;
    const workspace = modeProof ? [...verifiedWorkspace.filter(item => item.kind !== "mode"), { id: "mode-chat", label: "Chat", kind: "mode", enabled: false, selected: modeProof.mode === "chat" }, { id: "mode-work", label: "Work", kind: "mode", enabled: false, selected: modeProof.mode === "work" }] : verifiedWorkspace;
    const projectCreate = workspace.find(item => item.id === "new-project");
    const projectSection = groups.some(group => group.kind === "projects" && group.id === "projects");
    function workspaceHeading(key, label) {
        let heading = old.get(key);
        if (!heading) {
            heading = document.createElement("p");
            heading.dataset.listKey = key;
            heading.className = "assistant-native-workspace-heading";
        }
        heading.textContent = localizeUiText(label);
        place(heading, key);
    }
    function workspaceEntry(item, key, inProject = false) {
        let row = old.get(key);
        if (!row) {
            row = document.createElement("button");
            row.type = "button";
            row.dataset.listKey = key;
            row.className = "assistant-native-workspace-entry";
            const label = document.createElement("span"), status = document.createElement("small");
            row.append(assistantIcon(assistantWorkspaceIcons[item.id]), label, status);
            row.addEventListener("click", event => { if (!event.isTrusted || row.disabled)
                return; if (row.dataset.workspaceId === "new-project")
                void openAssistantProjectCreate(row);
            else if (row.dataset.workspaceId === "scheduled" || row.dataset.workspaceId === "plugins" || row.dataset.workspaceId === "space" || row.dataset.workspaceId === "images")
                void openAssistantWorkspace(row.dataset.workspaceId, row); });
        }
        row.classList.toggle("is-project-create", inProject);
        row.dataset.workspaceId = item.id;
        row.querySelector("span").textContent = localizeUiText(item.label);
        const scheduled = (item.id === "scheduled" || item.id === "plugins" || item.id === "space" || item.id === "images") && !!window.equinoxShell?.assistantWorkspace;
        const supported = scheduled || item.id === "new-project" && snapshot?.sidebar?.projectCreateAvailable === true && !!window.equinoxShell?.assistantProjectCreate;
        const status = row.querySelector("small");
        status.hidden = supported;
        status.textContent = localizeUiText("Unavailable");
        const createReady = scheduled ? canReadAssistantWorkspace(item.id) : supported && canOpenAssistantProjectCreate();
        row.title = localizeUiText(item.label) + (supported ? (createReady ? "" : " · " + localizeUiText(hasAssistantTabDraft(assistantSelectedTab ?? "") ? "Finish your draft before creating a project." : "Finish the active Assistant interaction first.")) : " · " + localizeUiText("Unavailable in Assistant"));
        row.setAttribute("aria-label", row.title);
        row.disabled = !createReady;
        if (supported) {
            row.setAttribute("aria-haspopup", "dialog");
            if (scheduled)
                row.removeAttribute("aria-expanded");
            else
                row.setAttribute("aria-expanded", String(assistantSidebarRowMenu?.projectCreate === true));
        }
        else {
            row.removeAttribute("aria-haspopup");
            row.removeAttribute("aria-expanded");
        }
        const canTemporary = item.id === "temporary" && current?.temporaryAvailable === true && !locked && !!window.equinoxShell?.assistantTemporaryOpen;
        if (canTemporary) {
            row.disabled = false;
            row.title = localizeUiText(item.label) + " · " + localizeUiText("Text only");
            row.setAttribute("aria-label", row.title);
            status.hidden = false;
            status.textContent = localizeUiText("Text only");
        }
        row.onclick = event => { if (!event.isTrusted || row.disabled || item.id !== "temporary")
            return; void openNativeTemporary(); };
        if (item.kind === "toggle" && item.selected !== undefined)
            row.setAttribute("aria-pressed", String(item.selected));
        else
            row.removeAttribute("aria-pressed");
        // These are real provider-observed controls, not a fallback navigation
        // path. No action is dispatched before its own typed adapter exists.
        place(row, key);
    }
    if (!search && workspace.length) {
        const modes = workspace.filter(item => item.kind === "mode");
        if (modes.length === 2) {
            const key = "workspace:modes";
            let mode = old.get(key);
            if (!mode) {
                mode = document.createElement("div");
                mode.dataset.listKey = key;
                mode.className = "assistant-native-workspace-modes";
                mode.setAttribute("role", "group");
            }
            mode.setAttribute("aria-label", localizeUiText("Provider conversation mode"));
            const currentModes = new Map([...mode.children].map(node => [node.dataset.modeId, node]));
            for (const item of modes) {
                let control = currentModes.get(item.id);
                if (!control) {
                    control = document.createElement("button");
                    control.type = "button";
                    control.dataset.modeId = item.id;
                    control.append(assistantIcon(assistantWorkspaceIcons[item.id]), document.createElement("span"));
                    mode.append(control);
                }
                control.lastElementChild.textContent = localizeUiText(item.label);
                const modeReady = !!modeProof?.token && !!window.equinoxShell?.assistantModeSwitch && !assistantNativeAction && !assistantMenuState && !assistantSidebarRowMenu && !assistantProviderOpen && assistantPresentationEligible() && !currentAssistantDraft().trim() && !hasAssistantTabDraft(assistantSelectedTab ?? "");
                control.disabled = item.selected === true || !modeReady;
                control.setAttribute("aria-pressed", String(item.selected === true));
                control.onclick = event => { if (event.isTrusted && !control.disabled)
                    void switchAssistantConversationMode(item.id === "mode-chat" ? "chat" : "work"); };
                control.title = localizeUiText(item.label) + " · " + localizeUiText(item.selected ? "Current provider mode" : modeReady ? "Switch synchronized provider mode" : "Unavailable in Assistant");
                control.setAttribute("aria-label", control.title);
            }
            place(mode, key);
        }
        const top = workspace.filter(item => item.kind !== "mode" && (item.id !== "new-project" || !projectSection));
        if (top.length) {
            workspaceHeading("workspace:heading", "Workspace");
            for (const item of top)
                workspaceEntry(item, "workspace:" + item.id);
        }
        if (groups.length)
            workspaceHeading("workspace:history-heading", "Conversation history");
    }
    function rowButton(item, key, level) {
        let wrapper = old.get(key);
        if (!wrapper) {
            wrapper = document.createElement("div");
            wrapper.dataset.listKey = key;
            wrapper.className = "assistant-native-chat-row";
            const button = document.createElement("button");
            button.type = "button";
            button.className = "assistant-native-conversation";
            button.append(document.createElement("span"));
            const more = document.createElement("button");
            more.type = "button";
            more.className = "assistant-native-row-overflow";
            more.textContent = "⋯";
            more.setAttribute("aria-haspopup", "menu");
            button.addEventListener("click", () => { const id = button.dataset.conversationId; if (id)
                void actAssistantPresentation("open", id); });
            more.addEventListener("click", event => { if (event.isTrusted && more.dataset.conversationId)
                void openSidebarRowMenu(more.dataset.conversationId, more); });
            wrapper.append(button, more);
        }
        const button = wrapper.querySelector(".assistant-native-conversation"), more = wrapper.querySelector(".assistant-native-row-overflow");
        wrapper.style.setProperty("--sidebar-depth", String(level));
        button.dataset.conversationId = item.id;
        more.dataset.conversationId = item.id;
        const label = button.querySelector("span");
        if (label.textContent !== item.title)
            label.textContent = item.title;
        button.title = item.title;
        button.setAttribute("aria-label", item.title);
        if (item.active)
            button.setAttribute("aria-current", "page");
        else
            button.removeAttribute("aria-current");
        const admitted = currentSidebarChat(item.id);
        button.disabled = locked || assistantAuxiliaryBlocksTab(assistantSelectedTab) || item.active || item.actionable === false || !admitted;
        more.hidden = !window.equinoxShell?.assistantSidebarAction;
        more.disabled = item.actionable === false || !sidebarRowMenuAvailable(item.id) || !!assistantNativeAction || !!assistantMenuState || assistantProviderOpen || !!assistantUncertain.get(assistantSelectedTab ?? "") || attachmentBlocksTab(assistantSelectedTab) || projectOperationBlocked(assistantSelectedTab) || assistantAuxiliaryBlocksTab(assistantSelectedTab);
        more.title = localizeUiText(current?.working ? "Conversation actions unavailable while responding." : assistantExternalDraftTabs.has(assistantSelectedTab ?? "") ? "Conversation actions unavailable while a provider draft is present." : "Conversation actions") + ": " + item.title;
        more.setAttribute("aria-label", more.title);
        more.setAttribute("aria-expanded", String(assistantSidebarRowMenu?.id === item.id));
        if (!item.active && attachmentBlocksTab(assistantSelectedTab))
            button.title = localizeUiText("Finish this attachment batch before switching conversations.");
        else if (!item.active && currentAssistantDraft().trim())
            button.title = localizeUiText("Finish this draft or start a new tab before switching chats.");
        place(wrapper, key);
        shownRows++;
    }
    for (const group of groups) {
        if (!group || typeof group.id !== "string" || typeof group.label !== "string" || !Array.isArray(group.items))
            continue;
        const available = group.items.filter(item => item && typeof item.title === "string" && typeof item.id === "string" &&
            (visibleChat(item) || item.kind === "project" && item.children?.some(visibleChat)));
        const catalogueMatches = group.kind === "recent" && verifiedHistoryCatalogue(snapshot)?.rows.some(item => !search || item.title.toLocaleLowerCase(state.language === "tr" ? "tr-TR" : "en-US").includes(search));
        if (!available.length && !catalogueMatches && (search || !snapshot?.sidebar))
            continue;
        const groupKey = "section:" + group.id;
        let head = old.get(groupKey);
        if (!head || !head.matches(".assistant-native-group-header")) {
            head = document.createElement("div");
            head.dataset.listKey = groupKey;
            head.className = "assistant-native-group-header";
            const heading = document.createElement("button");
            heading.type = "button";
            heading.className = "assistant-native-conversation-group";
            const caption = document.createElement("span"), chevron = document.createElement("span");
            chevron.className = "assistant-native-group-chevron";
            chevron.setAttribute("aria-hidden", "true");
            heading.append(caption, chevron);
            heading.addEventListener("click", event => {
                if (!event.isTrusted)
                    return;
                const id = heading.dataset.providerGroup, operation = heading.dataset.operation;
                if (id && (operation === "expand" || operation === "collapse")) {
                    void invokeAssistantSidebarProject(id, operation);
                    return;
                }
                if (heading.dataset.localDisclosure !== "true")
                    return;
                if (assistantSidebarCollapsed.has(groupKey))
                    assistantSidebarCollapsed.delete(groupKey);
                else
                    assistantSidebarCollapsed.add(groupKey);
                renderAssistantSidebar(assistantDisplaySnapshot?.snapshot ?? assistantPresentationSnapshot?.snapshot);
            });
            const options = document.createElement("button");
            options.type = "button";
            options.className = "assistant-native-row-overflow assistant-native-group-options";
            options.setAttribute("aria-haspopup", "menu");
            options.append(assistantIcon("M4 7h16M4 17h16M9 4v6m6 4v6"));
            options.addEventListener("click", event => { const id = options.dataset.optionsId; if (event.isTrusted && id && !options.disabled)
                void openSidebarOptions(id, options); });
            head.append(heading, options);
        }
        const heading = head.querySelector(".assistant-native-conversation-group"), options = head.querySelector(".assistant-native-group-options");
        const observed = typeof group.expanded === "boolean", actualGroup = currentSidebarGroup("group:" + group.id);
        const localDisclosure = !observed && group.kind === "other" && available.length > 0;
        const expanded = observed ? group.expanded === true : !localDisclosure || !!search || !assistantSidebarCollapsed.has(groupKey);
        const disclosureLocked = !ready || !!assistantNativeAction || !!assistantMenuState || assistantProviderOpen || !!assistantUncertain.get(assistantSelectedTab ?? "") || attachmentBlocksTab(assistantSelectedTab) || projectOperationBlocked(assistantSelectedTab) || assistantAuxiliaryBlocksTab(assistantSelectedTab);
        const admitted = observed && group.actionable !== false && !!actualGroup && actualGroup.expanded === group.expanded && actualGroup.label === group.label && !!window.equinoxShell?.assistantSidebarProject;
        heading.dataset.providerGroup = admitted ? "group:" + group.id : "";
        heading.dataset.operation = expanded ? "collapse" : "expand";
        heading.dataset.localDisclosure = String(localDisclosure);
        heading.className = "assistant-native-conversation-group is-" + group.kind;
        heading.setAttribute("aria-expanded", String(expanded));
        heading.disabled = !!search || disclosureLocked || (observed ? !admitted : !localDisclosure);
        heading.firstElementChild.textContent = group.label;
        heading.lastElementChild.textContent = observed || localDisclosure ? expanded ? "⌄" : "›" : "";
        const optionsId = group.kind === "projects" ? "group:projects-options" : group.kind === "recent" ? "group:recent-options" : "";
        options.dataset.optionsId = optionsId;
        options.hidden = !optionsId || group.optionsAvailable !== true;
        options.disabled = !!search || !sidebarOptionsAvailable(optionsId);
        options.title = localizeUiText(group.kind === "projects" ? "Project sidebar options" : "Chat sidebar options");
        options.setAttribute("aria-label", options.title);
        options.setAttribute("aria-expanded", String(assistantSidebarRowMenu?.id === optionsId));
        place(head, groupKey);
        if (!search && group.kind === "projects" && group.id === "projects" && projectCreate)
            workspaceEntry(projectCreate, groupKey + ":new-project", true);
        if (!expanded)
            continue;
        if (!search && snapshot?.sidebar && available.length === 0) {
            const emptyKey = groupKey + ":empty";
            let empty = old.get(emptyKey);
            if (!empty) {
                empty = document.createElement("p");
                empty.dataset.listKey = emptyKey;
                empty.className = "assistant-native-sidebar-empty";
            }
            empty.textContent = localizeUiText(group.kind === "projects" || group.kind === "pinned" ? "No verified items in this section." : "No displayed chats in this section.");
            place(empty, emptyKey);
        }
        for (const item of available) {
            if (item.kind === "project") {
                const projectKey = groupKey + ":project:" + item.id, children = (item.children ?? []).filter(visibleChat);
                // Projects with no admitted destination remain a read-only heading;
                // a local disclosure never claims to fetch hidden provider content.
                // Keep project navigation and local collapse separate. A project
                // link is an admitted destination, not a pretend fetch of children.
                let wrapper = old.get(projectKey);
                if (!wrapper) {
                    wrapper = document.createElement("div");
                    wrapper.dataset.listKey = projectKey;
                    wrapper.className = "assistant-native-project-row";
                    const toggle = document.createElement("button");
                    toggle.type = "button";
                    toggle.className = "assistant-native-project-toggle";
                    const link = document.createElement("button");
                    link.type = "button";
                    link.className = "assistant-native-conversation is-project";
                    const folder = document.createElement("span");
                    folder.className = "assistant-native-project-icon";
                    folder.setAttribute("aria-hidden", "true");
                    folder.textContent = "▱";
                    link.append(folder, document.createElement("span"));
                    const more = document.createElement("button");
                    more.type = "button";
                    more.className = "assistant-native-row-overflow assistant-native-project-overflow";
                    more.textContent = "⋯";
                    more.setAttribute("aria-haspopup", "dialog");
                    more.addEventListener("click", event => { const id = more.dataset.projectId; if (event.isTrusted && id && !more.disabled)
                        void openAssistantProjectMenu(id, more); });
                    wrapper.append(toggle, link, more);
                    toggle.addEventListener("click", event => { const id = toggle.dataset.projectId, operation = toggle.dataset.operation; if (event.isTrusted && id && (operation === "expand" || operation === "collapse"))
                        void invokeAssistantSidebarProject(id, operation); });
                    link.addEventListener("click", event => { const id = link.dataset.projectId; if (event.isTrusted && id)
                        void invokeAssistantSidebarProject(id, "open"); });
                }
                const toggle = wrapper.querySelector(".assistant-native-project-toggle"), link = wrapper.querySelector(".assistant-native-conversation"), more = wrapper.querySelector(".assistant-native-project-overflow");
                const projectOpen = item.expanded === true, actual = currentSidebarProject(item.id);
                const admitted = item.actionable !== false && !!actual && !!window.equinoxShell?.assistantSidebarProject;
                toggle.hidden = typeof item.expanded !== "boolean";
                const disclosureLocked = !ready || !!assistantNativeAction || !!assistantMenuState || !!assistantUncertain.get(assistantSelectedTab ?? "") || attachmentBlocksTab(assistantSelectedTab) || projectOperationBlocked(assistantSelectedTab) || assistantAuxiliaryBlocksTab(assistantSelectedTab);
                toggle.disabled = disclosureLocked || !!search || !admitted || actual?.expanded !== item.expanded;
                toggle.dataset.projectId = item.id;
                toggle.dataset.operation = projectOpen ? "collapse" : "expand";
                toggle.setAttribute("aria-expanded", String(projectOpen));
                toggle.setAttribute("aria-label", localizeUiText(projectOpen ? "Collapse project chats" : "Expand project chats") + ": " + item.title);
                toggle.textContent = projectOpen ? "⌄" : "›";
                link.dataset.projectId = item.id;
                link.lastElementChild.textContent = item.title;
                link.title = item.title;
                if (item.active)
                    link.setAttribute("aria-current", "page");
                else
                    link.removeAttribute("aria-current");
                link.disabled = locked || item.active || !admitted;
                more.dataset.projectId = item.id;
                more.hidden = item.projectMenuOwner !== true || item.actionable === false || !window.equinoxShell?.assistantProjectMenu;
                more.disabled = !projectMenuAvailable(item.id);
                more.title = localizeUiText("Project actions") + ": " + item.title;
                more.setAttribute("aria-label", more.title);
                more.setAttribute("aria-expanded", String(assistantSidebarRowMenu?.project === true && assistantSidebarRowMenu.id === item.id));
                place(wrapper, projectKey);
                shownRows++;
                if (projectOpen || item.expanded === undefined && children.length > 0)
                    for (const child of children)
                        rowButton(child, projectKey + ":chat:" + child.id, 1);
                if (!search && projectOpen && item.childPagination?.state === "available" && window.equinoxShell?.assistantSidebarLoadMore) {
                    const key = projectKey + ":load-more";
                    let moreChildren = old.get(key);
                    if (!moreChildren) {
                        moreChildren = document.createElement("button");
                        moreChildren.type = "button";
                        moreChildren.dataset.listKey = key;
                        moreChildren.className = "assistant-native-history-more";
                        moreChildren.style.marginInlineStart = "18px";
                        moreChildren.addEventListener("click", event => { const id = moreChildren.dataset.projectId; if (event.isTrusted && !moreChildren.disabled && id)
                            void loadAssistantHistory(id); });
                    }
                    moreChildren.dataset.projectId = item.id;
                    const loading = pendingHistory?.projectId === item.id && !pendingHistory.outcome;
                    moreChildren.textContent = localizeUiText(loading ? "Loading more project chats…" : "Load more project chats");
                    moreChildren.setAttribute("aria-label", localizeUiText("Load more project chats") + ": " + item.title);
                    moreChildren.setAttribute("aria-busy", String(loading));
                    moreChildren.disabled = !canLoadAssistantHistory(item.id);
                    place(moreChildren, key);
                }
            }
            else if (item.kind === "chat")
                rowButton(item, groupKey + ":chat:" + item.id, 0);
        }
        if (group.kind === "recent" && group.expanded === true)
            for (const item of verifiedHistoryCatalogue(snapshot)?.rows ?? []) {
                if (search && !item.title.toLocaleLowerCase(state.language === "tr" ? "tr-TR" : "en-US").includes(search))
                    continue;
                const key = groupKey + ":catalogue:" + item.id;
                let row = old.get(key);
                if (!row) {
                    row = document.createElement("div");
                    row.dataset.listKey = key;
                    row.className = "assistant-native-chat-row";
                    const button = document.createElement("button");
                    button.type = "button";
                    button.className = "assistant-native-conversation";
                    button.append(document.createElement("span"));
                    button.addEventListener("click", event => { if (event.isTrusted && !button.disabled && button.dataset.conversationId)
                        void openAssistantHistoryCatalogue(button.dataset.conversationId); });
                    row.append(button);
                }
                const button = row.querySelector("button");
                button.dataset.conversationId = item.id;
                button.querySelector("span").textContent = item.title;
                button.title = item.title;
                button.setAttribute("aria-label", item.title);
                button.disabled = locked || !verifiedHistoryCatalogue(current)?.rows.some(candidate => candidate.id === item.id && candidate.title === item.title) || !window.equinoxShell?.assistantHistoryCatalogueOpen;
                // No overflow: additional rows are not a physical primary owner.
                place(row, key);
                shownRows++;
            }
    }
    const pagination = verifiedHistoryCatalogue(snapshot)?.state ?? snapshot?.sidebar?.pagination?.state;
    if (!search && pagination === "available" && window.equinoxShell?.assistantSidebarLoadMore) {
        const key = "history:load-more";
        let button = old.get(key);
        if (!button) {
            button = document.createElement("button");
            button.type = "button";
            button.dataset.listKey = key;
            button.className = "assistant-native-history-more";
            button.addEventListener("click", event => { if (event.isTrusted && !button.disabled)
                void loadAssistantHistory(); });
        }
        const loading = !!pendingHistory && !pendingHistory.projectId && !pendingHistory.outcome;
        button.textContent = localizeUiText(loading ? "Loading more conversations…" : "Load more conversations");
        button.setAttribute("aria-busy", String(loading));
        button.disabled = !canLoadAssistantHistory();
        place(button, key);
    }
    else if (!search && (pagination === "at-end" || pagination === "limit" || pagination === "unavailable")) {
        const key = "history:pagination-note";
        let footer = old.get(key);
        if (!footer) {
            footer = document.createElement("p");
            footer.dataset.listKey = key;
            footer.className = "assistant-native-sidebar-empty";
        }
        footer.textContent = localizeUiText(pagination === "unavailable" ? "The hidden conversation view could not load more. Use Search all chats." : pagination === "at-end" ? (/^history-wake events=\d{1,3}\/0 notify=1 frame=0 observer=0\/0 /u.test(historyWake) ? "The hidden conversation view could not load more. Use Search all chats." : "No more conversations are currently available in this view.") : "The displayed history limit has been reached. Use Search all chats to find earlier conversations.");
        place(footer, key);
    }
    for (const [key, node] of old)
        if (!key || !wanted.has(key))
            node.remove();
    const historyNotice = assistantHistoryNotice?.tabId === assistantSelectedTab && assistantHistoryNotice.route === (current?.route ?? snapshot?.route) ? assistantHistoryNotice.text : "";
    const note = refusal ? refusal.notice ?? "Conversation actions could not be opened. Try again after the sidebar refreshes." : historyNotice || (!pendingHistory?.outcome && pendingHistory ? "Loading more conversations…" : "") || (projectOperationBlocked(assistantSelectedTab) ? "Sidebar navigation could not be verified. Close this tab and reopen it to continue." : !snapshot ? (current?.status === "provider" ? "The conversation list is currently unavailable in Assistant." : "Loading conversations…") : search && !shownRows ? "No matching displayed chats." : (snapshot.sidebar?.partial || diagnostic) ? "Only the sidebar content currently available from ChatGPT is displayed." : !position ? "No chats available in this view." : "");
    $("assistant-native-history-note").hidden = !note;
    setText("assistant-native-history-note", note);
    const projectDiagnostic = assistantSelectedTab ? assistantProjectDiagnostics.get(assistantSelectedTab) : undefined;
    const diagnosticParts = [diagnostic, historyDiagnostic, historyWake, sidebarSafeWorkspaceDiagnostic(snapshot?.sidebar?.workspaceDiagnostic), refusal?.reason, projectDiagnostic?.code, projectDiagnostic?.detail, verifiedProjectReason(current?.eligibilityReason) || verifiedProjectReason(current?.reason), !snapshot && current?.status === "provider" ? sidebarSafeProjectionReason(current.eligibilityReason) || sidebarSafeProjectionReason(current.reason) : ""].filter(Boolean);
    const details = $("assistant-native-sidebar-diagnostic");
    details.hidden = diagnosticParts.length === 0;
    details.textContent = diagnosticParts.length ? localizeUiText("Sidebar diagnostic") + ": " + diagnosticParts.join("; ") : "";
    const user = observedAssistantUser(snapshot);
    $("assistant-native-account").hidden = !snapshot && !assistantPresentationSnapshot?.snapshot.route;
    $("assistant-native-account").disabled = transcriptBlocksTab(assistantSelectedTab) || !!assistantNativeAction || !!assistantMenuState?.busy;
    $("assistant-native-account-name").textContent = user.known ? user.name : localizeUiText("ChatGPT account");
    setText("assistant-native-account-caption", user.known ? "ChatGPT account" : "Open account controls");
    applyAssistantAvatar($("assistant-native-account-avatar"), user, user.known ? "U" : "person");
}
function addAssistantInlineRuns(element, block) {
    if (!block.runs?.length || block.runs.map(run => run.text).join("") !== (block.text ?? "")) {
        element.textContent = block.text ?? "";
        return;
    }
    for (const run of block.runs) {
        if (run.format === "plain") {
            element.append(document.createTextNode(run.text));
            continue;
        }
        const part = document.createElement(run.format === "strong" ? "strong" : run.format === "emphasis" ? "em" : run.format === "code" ? "code" : "span");
        if (run.format === "link")
            part.className = "assistant-native-provider-link";
        part.textContent = run.text;
        element.append(part);
    }
}
function assistantHasOpaqueBlocks(item) {
    return Boolean(item.blocks?.some(block => block.kind === "opaque"));
}
function assistantVerifiedCopyText(item) {
    if (!assistantHasOpaqueBlocks(item))
        return item.complex ? "" : item.text;
    // Reconstruct copyable visible text exclusively from recognized siblings.
    // The omission card is local UI, not model content, and never copied.
    return (item.blocks ?? []).flatMap(block => {
        if (block.kind === "opaque")
            return [];
        if (block.kind === "list")
            return [(block.items ?? []).join("\n")];
        if (block.kind === "table")
            return [(block.rows ?? []).map(row => row.join("\t")).join("\n")];
        if (block.kind === "paragraph" || block.kind === "heading" || block.kind === "quote" || block.kind === "code")
            return [block.text ?? ""];
        return [];
    }).filter(text => !!text).join("\n\n");
}
function renderAssistantMessageBlocks(host, item) {
    const partial = assistantHasOpaqueBlocks(item), wholeComplex = item.complex && !partial;
    const signature = JSON.stringify([state.language, item.complex, item.projectionReason, item.providerControls, wholeComplex ? "" : item.blocks?.length ? item.blocks : item.text]);
    if (assistantMessageBlocks.get(host) === signature)
        return false;
    assistantMessageBlocks.set(host, signature);
    if (wholeComplex) {
        host.classList.remove("is-plain");
        const placeholder = document.createElement("div");
        placeholder.className = "assistant-native-interactive";
        if (item.projectionReason && /^[a-z0-9_-]{1,80}$/u.test(item.projectionReason))
            placeholder.title = item.projectionReason;
        const description = document.createElement("p");
        description.textContent = localizeUiText("This message contains interactive ChatGPT content.");
        const note = document.createElement("p");
        note.textContent = localizeUiText("Interactive content is not available in Assistant yet.");
        placeholder.append(description, note);
        host.replaceChildren(placeholder);
        return true;
    }
    if (!item.blocks?.length) {
        host.textContent = item.text;
        host.classList.add("is-plain");
        return true;
    }
    host.classList.remove("is-plain");
    const nodes = [];
    for (const block of item.blocks) {
        if (block.kind === "opaque") {
            const placeholder = document.createElement("div");
            placeholder.className = "assistant-native-interactive assistant-native-opaque-block";
            // The adapter emits fixed omission categories, never provider content.
            // A visible title alone is not necessarily exposed by accessibility.
            const reason = typeof block.omissionReason === "string" && block.omissionReason.length <= 80 &&
                /^(?:code-[a-z0-9-]+|interactive-code|interactive-content|inline-role|inline-shape|provider-island)$/u.test(block.omissionReason) ? block.omissionReason : null;
            const isCode = reason?.startsWith("code-") || reason === "interactive-code";
            const note = document.createElement("p");
            note.textContent = localizeUiText(isCode ? "Code block could not be verified." : "This part of the message is not available in Assistant yet.");
            placeholder.append(note);
            if (reason) {
                const diagnostic = localizeUiText("Block diagnostic") + ": " + reason;
                placeholder.title = reason;
                placeholder.setAttribute("role", "group");
                placeholder.setAttribute("aria-label", diagnostic);
                const text = document.createElement("span");
                text.className = "assistant-screen-reader-only";
                text.textContent = diagnostic;
                placeholder.append(text);
            }
            nodes.push(placeholder);
        }
        else if (block.kind === "paragraph" || block.kind === "heading" || block.kind === "quote") {
            const element = document.createElement(block.kind === "heading" ? "h3" : block.kind === "quote" ? "blockquote" : "p");
            if (block.kind === "heading") {
                const level = Number.isInteger(block.level) ? Math.max(1, Math.min(6, block.level)) : 3;
                element.setAttribute("aria-level", String(level));
                element.dataset.level = String(level);
            }
            addAssistantInlineRuns(element, block);
            nodes.push(element);
        }
        else if (block.kind === "code") {
            const box = document.createElement("div");
            box.className = "assistant-native-code";
            const bar = document.createElement("div");
            bar.className = "assistant-native-code-head";
            const label = document.createElement("span");
            label.textContent = block.language?.trim() || localizeUiText("Code");
            const copy = document.createElement("button");
            copy.type = "button";
            copy.className = "assistant-native-subtle";
            copy.textContent = localizeUiText("Copy code");
            const text = block.text ?? "";
            copy.addEventListener("click", () => { void window.equinoxShell?.copyText(text).then(ok => { if (ok) {
                copy.textContent = localizeUiText("Copied");
                setTimeout(() => { if (copy.isConnected)
                    copy.textContent = localizeUiText("Copy code"); }, 1400);
            } }).catch(() => { }); });
            bar.append(label, copy);
            const pre = document.createElement("pre"), code = document.createElement("code");
            code.textContent = text;
            pre.append(code);
            box.append(bar, pre);
            nodes.push(box);
        }
        else if (block.kind === "list") {
            const list = document.createElement(block.ordered ? "ol" : "ul");
            for (const item of block.items ?? []) {
                const li = document.createElement("li");
                li.textContent = item;
                list.append(li);
            }
            nodes.push(list);
        }
        else if (block.kind === "table") {
            const scroller = document.createElement("div");
            scroller.className = "assistant-native-table";
            scroller.tabIndex = 0;
            const table = document.createElement("table"), head = document.createElement("thead"), body = document.createElement("tbody");
            for (const [index, row] of (block.rows ?? []).entries()) {
                const tr = document.createElement("tr");
                for (const cell of row) {
                    const td = document.createElement(index === 0 ? "th" : "td");
                    td.textContent = cell;
                    if (index === 0)
                        td.setAttribute("scope", "col");
                    tr.append(td);
                }
                (index === 0 ? head : body).append(tr);
            }
            table.append(head, body);
            scroller.append(table);
            nodes.push(scroller);
        }
    }
    if (nodes.length)
        host.replaceChildren(...nodes);
    else {
        host.textContent = item.text;
        host.classList.add("is-plain");
    }
    return true;
}
function updateAssistantLatest() {
    const feed = $("assistant-native-feed"), button = $("assistant-native-latest");
    const distance = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
    button.hidden = assistantProviderOpen || distance < 100;
}
function labelAssistantActivityState(value) {
    const labels = { running: "Running", success: "Succeeded", complete: "Completed", failed: "Failed", cancelled: "Cancelled", background: "Background" };
    return localizeUiText(labels[value] ?? "");
}
function renderAssistantActivity(host, items) {
    const signature = JSON.stringify([state.language, items]);
    if (assistantActivityEvidence.get(host) === signature)
        return false;
    assistantActivityEvidence.set(host, signature);
    const opened = new Set([...host.querySelectorAll("details[open]")].map(element => element.dataset.activityKey));
    host.hidden = !items.length;
    const rows = [];
    for (const item of items) {
        const row = document.createElement("details");
        row.className = "assistant-native-activity-row";
        row.dataset.activityKey = item.scopeId + ":" + item.id;
        row.open = opened.has(row.dataset.activityKey);
        const summary = document.createElement("summary");
        const glyph = assistantIcon("M4 5h16v14H4zM7 9l3 3-3 3m5 0h5");
        summary.append(glyph);
        const label = document.createElement("span");
        label.className = "assistant-native-activity-operation";
        label.textContent = (typeof item.command === "string" ? item.command.trim() : "") || item.operation;
        summary.append(label);
        const stateLabel = labelAssistantActivityState(item.state);
        if (stateLabel) {
            const status = document.createElement("span");
            status.className = "assistant-native-activity-state";
            status.dataset.state = item.state;
            status.textContent = stateLabel;
            summary.append(status);
        }
        if (typeof item.duration === "number" && Number.isFinite(item.duration) && item.duration >= 0) {
            const duration = document.createElement("span");
            duration.className = "assistant-native-activity-duration";
            duration.textContent = item.duration < 1000 ? Math.round(item.duration) + " ms" : (item.duration / 1000).toFixed(1) + " s";
            summary.append(duration);
        }
        summary.append(assistantIcon("m9 6 6 6-6 6"));
        row.append(summary);
        const detail = document.createElement("div");
        detail.className = "assistant-native-activity-detail";
        for (const [name, text] of [["Command", item.command], ["Output", item.stdout], ["Standard error", item.stderr], ["Result", item.result], ["Error", item.error]]) {
            if (typeof text !== "string" || !text)
                continue;
            const section = document.createElement("section"), head = document.createElement("div"), caption = document.createElement("strong"), pre = document.createElement("pre"), copy = document.createElement("button");
            caption.textContent = localizeUiText(name);
            copy.type = "button";
            copy.className = "assistant-native-subtle";
            copy.textContent = localizeUiText("Copy");
            copy.addEventListener("click", () => void window.equinoxShell?.copyText(text).then(ok => { if (ok) {
                copy.textContent = localizeUiText("Copied");
                setTimeout(() => { if (copy.isConnected)
                    copy.textContent = localizeUiText("Copy"); }, 1400);
            } }).catch(() => { }));
            pre.textContent = text;
            head.append(caption, copy);
            section.append(head, pre);
            detail.append(section);
        }
        if (typeof item.exit === "number" && Number.isInteger(item.exit)) {
            const exit = document.createElement("p");
            exit.textContent = localizeUiText("Exit code") + ": " + item.exit;
            detail.append(exit);
        }
        if (item.truncated) {
            const warning = document.createElement("p");
            warning.textContent = localizeUiText("Output truncated.");
            detail.append(warning);
        }
        row.append(detail);
        rows.push(row);
    }
    host.replaceChildren(...rows);
    return true;
}
let assistantTranscriptAction = null;
function transcriptBlocksTab(tabId) { return !!tabId && assistantTranscriptAction?.tabId === tabId; }
function transcriptBoundId(value) { return typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(value); }
function transcriptRoute(value) { return typeof value === "string" && /^https:\/\/chatgpt\.com\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}$/u.test(value); }
function currentTranscriptMessage(item) {
    const current = assistantPresentationSnapshot, snapshot = current?.snapshot;
    if (!current || current.tabId !== assistantSelectedTab || !assistantReadySnapshot(snapshot) || !transcriptRoute(snapshot?.route) || snapshot?.working || snapshot?.toolMode || !transcriptBoundId(item.id) || item.turnId !== undefined && !transcriptBoundId(item.turnId))
        return null;
    const matches = snapshot.messages.filter(row => row.id === item.id && row.role === item.role && row.turnId === item.turnId);
    return matches.length === 1 && matches[0]?.text === item.text ? matches[0] : null;
}
function transcriptActionAvailable(item) {
    return !!window.equinoxShell?.assistantTranscriptActions && !!currentTranscriptMessage(item) && assistantPresentationEligible() &&
        !assistantAuxiliaryBlocksTab(assistantSelectedTab) && !assistantNativeAction && !assistantMenuState && !assistantProviderOpen && !assistantReconcileBusy &&
        !assistantUncertain.has(assistantSelectedTab ?? "") && !attachmentBlocksTab(assistantSelectedTab) && !projectOperationBlocked(assistantSelectedTab) &&
        !assistantExternalDraftTabs.has(assistantSelectedTab ?? "") && !hasAssistantTabDraft(assistantSelectedTab ?? "");
}
function transcriptMenuDiagnostic(value) {
    const token = "(?:owner|group|geometry|disabled|local|label|popup|id-missing|id-conflict|expanded-other|expanded-missing|state-other|state-missing|closed-controls-empty|closed-controls-present|closed-controls-unresolved|semantic|ready|absent)";
    return typeof value === "string" && value.length <= 600 && new RegExp("^more=" + token + "(?:," + token + "){0,8}; feedback=" + token + "(?:," + token + "){0,8}$", "u").test(value) ? value : "";
}
function verifiedTranscriptMenu(menu) {
    return menu && transcriptBoundId(menu.token) && (menu.kind === undefined || ["message", "response", "more", "feedback", "fork"].includes(menu.kind)) && typeof menu.title === "string" && menu.title.length <= 160 && Array.isArray(menu.items) && menu.items.length <= 30 &&
        menu.items.every(row => row && transcriptBoundId(row.id) && typeof row.label === "string" && row.label.length > 0 && row.label.length <= 160 && ["edit", "more", "feedback", "fork", "copy", "retry", "unavailable", "information"].includes(row.kind) && typeof row.disabled === "boolean") && new Set(menu.items.map(row => row.id)).size === menu.items.length ? menu : null;
}
function transcriptMenuMatchesRole(menu, role) {
    return menu.kind === undefined || role === "user" && menu.kind === "message" || role === "assistant" && ["response", "more", "feedback", "fork"].includes(menu.kind);
}
function verifiedTranscriptEditor(editor) {
    return editor && transcriptBoundId(editor.token) && typeof editor.text === "string" && Number.isInteger(editor.maxLength) && editor.maxLength > 0 && editor.maxLength <= 12000 && editor.text.length <= editor.maxLength && typeof editor.canSubmit === "boolean" ? editor : null;
}
function verifiedTranscriptConfirmation(confirmation) {
    return confirmation && confirmation.kind === "retry" && confirmation.label === "Regenerate response" && transcriptBoundId(confirmation.token) ? confirmation : null;
}
function forgetAssistantTranscriptAction() { if (assistantTranscriptAction) {
    assistantTranscriptAction.text = undefined;
    assistantTranscriptAction.editor = undefined;
    assistantTranscriptAction.retryConfirmation = undefined;
    assistantTranscriptAction = null;
} }
function restoreAssistantTranscriptAction(result) {
    const observed = result.snapshot.transcriptAction;
    if (observed && observed.route === result.snapshot.route && transcriptRoute(observed.route) && transcriptBoundId(observed.messageId) && transcriptBoundId(observed.token) &&
        (observed.role === "user" || observed.role === "assistant") && (observed.turnId === undefined || transcriptBoundId(observed.turnId)) && ["menu", "more", "feedback", "fork", "retry-confirm", "editing", "uncertain"].includes(observed.phase)) {
        const previous = assistantTranscriptAction;
        if (previous && previous.tabId === result.tabId && previous.route === observed.route && previous.messageId === observed.messageId && previous.role === observed.role && previous.turnId === observed.turnId) {
            previous.token = observed.token;
            previous.needsMeta = false;
            previous.uncertain = true;
            previous.notice = "Recover the message controls before continuing.";
        }
        else {
            forgetAssistantTranscriptAction();
            assistantTranscriptAction = { tabId: result.tabId, route: observed.route, messageId: observed.messageId, role: observed.role, turnId: observed.turnId, token: observed.token, busy: false, uncertain: true, notice: "Recover the message controls before continuing." };
        }
        return true;
    }
    return !!assistantTranscriptAction && assistantTranscriptAction.tabId === result.tabId;
}
function assistantTranscriptCanSubmit(state) {
    return !state.busy && !state.uncertain && !state.submitted && !!state.editor?.canSubmit && typeof state.text === "string" && !!state.text.trim() &&
        state.text !== state.editor.text && state.text.length <= state.editor.maxLength && !/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(state.text);
}
async function invokeAssistantTranscript(state, operation) {
    const bridge = window.equinoxShell;
    if (!bridge?.assistantTranscriptActions || assistantTranscriptAction !== state || state.tabId !== assistantSelectedTab || !assistantPresentationEligible() || state.busy ||
        assistantNativeAction || assistantMenuState || assistantSidebarRowMenu || assistantProviderOpen || projectOperationBlocked(state.tabId) || attachmentBlocksTab(state.tabId) ||
        assistantUncertain.has(state.tabId) || assistantReconcileBusy || state.uncertain && operation !== "recover" || operation !== "menu" && !state.token)
        return;
    if (operation === "begin-edit" && (state.submitted || state.role !== "user" || (state.menu?.kind !== undefined && state.menu.kind !== "message") || !state.menu?.items.some(row => row.kind === "edit" && !row.disabled)))
        return;
    const rootMenu = state.menu?.kind === undefined || state.menu.kind === "message" || state.menu.kind === "response";
    if (operation === "open-more" && (state.role !== "assistant" || !rootMenu || !state.menu?.items.some(row => row.kind === "more" && !row.disabled)))
        return;
    if (operation === "open-feedback" && (state.role !== "assistant" || !rootMenu || !state.menu?.items.some(row => row.kind === "feedback" && !row.disabled)))
        return;
    if (operation === "open-fork" && (state.role !== "assistant" || state.menu?.kind !== "more" || !state.menu.items.some(row => row.kind === "fork" && !row.disabled)))
        return;
    if (operation === "prepare-retry" && (state.role !== "assistant" || state.menu?.kind !== "more" || state.retryAttempted || !state.menu.items.some(row => row.kind === "retry" && !row.disabled)))
        return;
    if (operation === "confirm-retry" && (state.role !== "assistant" || state.retryAttempted || !state.retryConfirmation))
        return;
    if (operation === "cancel-retry" && !state.retryConfirmation)
        return;
    if (state.retryConfirmation && operation !== "confirm-retry" && operation !== "cancel-retry" && operation !== "recover")
        return;
    if (operation === "copy" && (!rootMenu || state.copyAttempted || !state.menu?.items.some(row => row.kind === "copy" && !row.disabled)))
        return;
    if (operation === "submit-edit" && !assistantTranscriptCanSubmit(state))
        return;
    if (operation === "cancel-edit" && !state.editor)
        return;
    if (operation === "abandon-edit" && (!state.editor || state.submitted || (state.text ?? state.editor.text) !== state.editor.text))
        return;
    if (operation === "close" && !state.menu)
        return;
    const base = { tabId: state.tabId, route: state.route };
    const request = operation === "menu" ? { ...base, operation, messageId: state.messageId, role: state.role, ...(state.turnId ? { turnId: state.turnId } : {}) } :
        operation === "submit-edit" ? { ...base, operation, token: state.token, text: state.text } : operation === "confirm-retry" || operation === "cancel-retry" ? { ...base, operation, token: state.token, confirmationToken: state.retryConfirmation.token } : { ...base, operation, token: state.token };
    state.busy = true;
    state.notice = "";
    if (operation === "submit-edit")
        state.submitted = true;
    if (operation === "copy")
        state.copyAttempted = true;
    if (operation === "confirm-retry")
        state.retryAttempted = true;
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderAssistantPresentation();
    let receipt = null;
    try {
        receipt = await bridge.assistantTranscriptActions(request);
    }
    catch { /* Lost receipt cannot establish a provider action. */ }
    if (assistantTranscriptAction !== state)
        return;
    state.busy = false;
    const menu = verifiedTranscriptMenu(receipt?.menu), editor = verifiedTranscriptEditor(receipt?.editor), confirmation = verifiedTranscriptConfirmation(receipt?.confirmation);
    if (receipt?.outcome === "confirmed" && confirmation && !menu && !editor && state.role === "assistant" && (operation === "prepare-retry" || operation === "recover")) {
        state.retryConfirmation = confirmation;
        state.menu = undefined;
        state.editor = undefined;
        state.uncertain = false;
        state.needsMeta = false;
        if (state.retryAttempted)
            state.notice = "Previous retry could not be verified. No action was repeated.";
    }
    else if (receipt?.outcome === "confirmed" && menu && !editor && !confirmation && transcriptMenuMatchesRole(menu, state.role) && (operation === "menu" && (menu.kind === undefined || menu.kind === "message" || menu.kind === "response") || operation === "open-more" && (menu.kind === undefined || menu.kind === "more") || operation === "open-feedback" && menu.kind === "feedback" || operation === "open-fork" && menu.kind === "fork" || (operation === "close" || operation === "cancel-retry") && menu.kind === "more" || operation === "recover")) {
        state.menu = menu;
        state.token = menu.token;
        state.editor = undefined;
        state.retryConfirmation = undefined;
        if (!state.submitted)
            state.text = undefined;
        state.uncertain = false;
        state.needsMeta = false;
        // Never repeat a previously submitted edit even if a menu was recovered.
        if (state.submitted)
            state.notice = "Previous edit could not be verified. No action was repeated.";
        if (state.copyAttempted)
            state.notice = "Copy could not be verified. No action was repeated.";
        if (state.retryAttempted)
            state.notice = "Previous retry could not be verified. No action was repeated.";
    }
    else if (receipt?.outcome === "confirmed" && editor && !menu && !confirmation && state.role === "user" && (operation === "begin-edit" || operation === "recover")) {
        state.menu = undefined;
        state.token = editor.token;
        state.editor = editor;
        state.text = state.text ?? editor.text;
        state.uncertain = false;
        state.needsMeta = false;
        if (state.submitted)
            state.notice = "Previous edit could not be verified. No action was repeated.";
    }
    else if (receipt?.outcome === "confirmed" && !receipt.menu && !receipt.editor && !receipt.confirmation && receipt.retried === true && transcriptBoundId(receipt.responseMessageId) && receipt.responseMessageId.endsWith(":assistant") && (operation === "confirm-retry" || operation === "recover")) {
        forgetAssistantTranscriptAction();
        assistantNativeNotice = "A regenerated response was received.";
        invalidateAssistantPresentation(true);
        syncEmbeddedChatLayout();
        return;
    }
    else if (receipt?.outcome === "confirmed" && !receipt.menu && !receipt.editor && !receipt.confirmation && receipt.copied === true && (operation === "copy" || operation === "recover")) {
        forgetAssistantTranscriptAction();
        assistantNativeNotice = "Message copied.";
        invalidateAssistantPresentation(true);
        syncEmbeddedChatLayout();
        return;
    }
    else if (receipt?.outcome === "confirmed" && !receipt.menu && !receipt.editor && !receipt.confirmation &&
        ((operation === "submit-edit" || operation === "recover" && state.submitted) && transcriptBoundId(receipt.deliveredMessageId) && receipt.deliveredMessageId !== state.messageId ||
            (operation === "close" || operation === "cancel-edit" || operation === "abandon-edit" || operation === "recover" && !state.submitted && !state.retryAttempted))) {
        forgetAssistantTranscriptAction();
        if (state.copyAttempted)
            assistantNativeNotice = "Copy could not be verified. No action was repeated.";
        invalidateAssistantPresentation(true);
        syncEmbeddedChatLayout();
        return;
    }
    else if (receipt?.outcome === "refused" && receipt.reason !== "transcript-selection-changed" && !receipt.menu && !receipt.editor && operation === "menu") {
        forgetAssistantTranscriptAction();
        // Only fixed bounded gate identifiers can reach the user-visible
        // diagnostic. Never include transcript text, ids, selectors or raw DOM.
        const code = receipt.reason && /^(?:transcript|prompt|assistant|message|provider|copy|edit|more)-[a-z0-9-]{1,100}$/u.test(receipt.reason) ? receipt.reason : null;
        assistantNativeNotice = code ? localizeUiText("Message actions are unavailable for this message.") + " (" + code + ")" : "Message actions are unavailable for this message.";
        invalidateAssistantPresentation(true);
        syncEmbeddedChatLayout();
        return;
    }
    else if (receipt?.outcome === "refused" && receipt.reason !== "transcript-selection-changed" && !receipt.menu && !receipt.editor && operation !== "recover") {
        if (operation === "submit-edit")
            state.submitted = false;
        if (operation === "copy")
            state.copyAttempted = false;
        if (operation === "confirm-retry")
            state.retryAttempted = false;
        const code = receipt.reason && /^(?:transcript|prompt|assistant|message|provider|copy|edit|more|fork|feedback|retry)-[a-z0-9-]{1,100}$/u.test(receipt.reason) ? receipt.reason : null;
        state.notice = code ? localizeUiText("The message action was not accepted.") + " (" + code + ")" : "The message action was not accepted.";
    }
    else {
        state.uncertain = true;
        state.needsMeta = true;
        state.notice = state.retryAttempted ? "Previous retry could not be verified. No action was repeated." : "The message action could not be verified. Your edit is preserved and no action was repeated.";
    }
    renderAssistantPresentation();
    syncEmbeddedChatLayout();
    if (state.uncertain && state.needsMeta)
        scheduleAssistantPresentation(0);
    if (editor && !state.uncertain && !state.submitted && operation === "begin-edit")
        document.querySelector(".assistant-native-transcript-panel textarea:not(:disabled)")?.focus();
}
async function openAssistantTranscript(item) {
    if (!transcriptActionAvailable(item))
        return;
    const current = assistantPresentationSnapshot;
    assistantTranscriptAction = { tabId: current.tabId, route: current.snapshot.route, messageId: item.id, role: item.role, turnId: item.turnId, busy: false, uncertain: false, notice: "" };
    await invokeAssistantTranscript(assistantTranscriptAction, "menu");
}
function renderAssistantTranscriptPanel(host, state) {
    const previouslyFocused = host.contains(document.activeElement) ? document.activeElement : null;
    const panel = document.createElement("section");
    panel.className = "assistant-native-transcript-panel";
    panel.setAttribute("aria-label", localizeUiText("Message actions"));
    panel.addEventListener("keydown", event => {
        if (!event.isTrusted || event.isComposing || event.key !== "Escape" || state.busy || state.uncertain)
            return;
        event.preventDefault();
        event.stopPropagation();
        void invokeAssistantTranscript(state, state.editor ? "cancel-edit" : state.retryConfirmation ? "cancel-retry" : "close");
    });
    const title = document.createElement("h3");
    title.textContent = localizeUiText(state.editor ? "Edit message" : state.retryConfirmation ? "Regenerate response" : state.menu?.title ?? "Message actions");
    panel.append(title);
    if (state.notice) {
        const note = document.createElement("p");
        note.className = "assistant-native-inline-note";
        note.setAttribute("role", "status");
        note.textContent = localizeUiText(state.notice);
        panel.append(note);
    }
    if (state.busy) {
        const note = document.createElement("p");
        note.textContent = localizeUiText("Checking message controls…");
        note.setAttribute("role", "status");
        panel.append(note);
    }
    function button(label, operation, disabled = false, primary = false) {
        const node = document.createElement("button");
        node.type = "button";
        node.className = primary ? "assistant-native-send" : "assistant-native-outline";
        node.textContent = localizeUiText(label);
        node.disabled = disabled || state.busy;
        node.dataset.transcriptOperation = operation;
        node.addEventListener("click", event => { if (event.isTrusted)
            void invokeAssistantTranscript(state, operation); });
        return node;
    }
    if (state.retryConfirmation) {
        const explanation = document.createElement("p");
        explanation.className = "assistant-native-inline-note";
        explanation.textContent = localizeUiText("Regenerating this response may change the conversation from this point.");
        panel.append(explanation);
        const footer = document.createElement("div");
        footer.className = "assistant-native-transcript-footer";
        footer.append(button("Cancel", "cancel-retry", state.uncertain), button("Regenerate response", "confirm-retry", state.uncertain || !!state.retryAttempted, true));
        panel.append(footer);
    }
    else if (state.editor) {
        const input = document.createElement("textarea");
        input.value = state.text ?? state.editor.text;
        input.maxLength = state.editor.maxLength;
        input.setAttribute("aria-label", localizeUiText("Edited message"));
        input.readOnly = state.busy || state.uncertain || !!state.submitted;
        const send = button("Send edited message", "submit-edit", !assistantTranscriptCanSubmit(state), true);
        input.addEventListener("input", event => { if (event.isTrusted && !input.readOnly && assistantTranscriptAction === state) {
            state.text = input.value;
            send.disabled = !assistantTranscriptCanSubmit(state);
            const abandon = panel.querySelector('[data-transcript-operation="abandon-edit"]');
            if (abandon)
                abandon.disabled = state.text !== state.editor?.text;
        } });
        panel.append(input);
        const explanation = document.createElement("p");
        explanation.className = "assistant-native-inline-note";
        explanation.textContent = localizeUiText("Sending an edited message may change the conversation from this point.");
        panel.append(explanation);
        const footer = document.createElement("div");
        footer.className = "assistant-native-transcript-footer";
        footer.append(button("Cancel", "cancel-edit", state.uncertain), send);
        if (!state.uncertain && !state.submitted && (state.text ?? state.editor.text) === state.editor.text)
            footer.append(button("Close tab without sending", "abandon-edit"));
        panel.append(footer);
    }
    else if (state.menu) {
        if (state.submitted && state.text !== undefined) {
            const preserved = document.createElement("textarea");
            preserved.readOnly = true;
            preserved.value = state.text;
            preserved.setAttribute("aria-label", localizeUiText("Edited message"));
            panel.append(preserved);
        }
        const diagnostic = transcriptMenuDiagnostic(state.menu.diagnostic);
        if (diagnostic) {
            const hint = document.createElement("p");
            hint.className = "assistant-native-inline-note";
            hint.textContent = diagnostic;
            panel.append(hint);
        }
        for (const item of state.menu.items) {
            const root = state.menu.kind === undefined || state.menu.kind === "message" || state.menu.kind === "response";
            const operation = root && item.kind === "edit" && state.role === "user" && !state.submitted ? "begin-edit" :
                root && item.kind === "more" && state.role === "assistant" ? "open-more" : root && item.kind === "feedback" && state.role === "assistant" ? "open-feedback" :
                    state.menu.kind === "more" && item.kind === "fork" && state.role === "assistant" ? "open-fork" : state.menu.kind === "more" && item.kind === "retry" && state.role === "assistant" && !state.retryAttempted ? "prepare-retry" : root && item.kind === "copy" && !state.copyAttempted ? "copy" : null;
            if (operation) {
                panel.append(button(item.label, operation, item.disabled || state.uncertain));
            }
            else {
                const row = document.createElement("p");
                row.className = "assistant-native-transcript-information";
                row.textContent = item.label;
                row.setAttribute("aria-disabled", "true");
                panel.append(row);
            }
        }
        panel.append(button(state.menu.kind === "fork" ? "Back" : "Close", "close", state.uncertain));
    }
    if (state.uncertain) {
        if (state.token)
            panel.append(button("Recover message controls", "recover"));
        else {
            const note = document.createElement("p");
            note.className = "assistant-native-inline-note";
            note.textContent = localizeUiText("Close this tab if message controls cannot be recovered.");
            panel.append(note);
        }
    }
    // Repeated rendering never changes the stored input; focus/selection are
    // preserved when the same editor remains mounted.
    const oldInput = host.querySelector("textarea"), selection = oldInput && previouslyFocused === oldInput ? [oldInput.selectionStart, oldInput.selectionEnd] : null;
    host.replaceChildren(panel);
    if (previouslyFocused) {
        if (selection) {
            const current = panel.querySelector("textarea");
            if (current && !current.disabled) {
                current.focus();
                current.setSelectionRange(selection[0], selection[1]);
            }
        }
        else {
            const operation = previouslyFocused.dataset.transcriptOperation;
            Array.from(panel.querySelectorAll("button")).find(node => node.dataset.transcriptOperation === operation && !node.disabled)?.focus();
        }
    }
}
function createAssistantMessageRow(role) {
    const row = document.createElement("article");
    row.className = "assistant-native-message";
    row.dataset.role = role;
    const avatar = document.createElement("span");
    avatar.className = "assistant-native-avatar assistant-native-message-avatar";
    avatar.setAttribute("aria-hidden", "true");
    const body = document.createElement("div");
    body.className = "assistant-native-message-body";
    const meta = document.createElement("header");
    meta.className = "assistant-native-message-meta";
    const name = document.createElement("span");
    name.className = "assistant-native-message-name";
    const actions = document.createElement("div");
    actions.className = "assistant-native-message-actions";
    const copyAction = document.createElement("button");
    copyAction.type = "button";
    copyAction.className = "assistant-native-message-action";
    copyAction.dataset.action = "copy";
    copyAction.append(assistantIcon("M8 7h11v13H8zM5 16H4V4h12v1"));
    copyAction.addEventListener("click", () => {
        const message = assistantMessageEvidence.get(row), text = message ? assistantVerifiedCopyText(message) : "";
        if (!message || !text)
            return;
        void window.equinoxShell?.copyText(text).then(ok => {
            if (ok) {
                copyAction.classList.add("is-copied");
                copyAction.title = localizeUiText("Copied");
                copyAction.setAttribute("aria-label", copyAction.title);
                setTimeout(() => { if (copyAction.isConnected) {
                    copyAction.classList.remove("is-copied");
                    const current = assistantMessageEvidence.get(row);
                    copyAction.title = localizeUiText(current && (current.projectionReason || assistantHasOpaqueBlocks(current)) ? "Copy displayed text" : "Copy message");
                    copyAction.setAttribute("aria-label", copyAction.title);
                } }, 1400);
            }
        }).catch(() => { });
    });
    const more = document.createElement("button");
    more.type = "button";
    more.className = "assistant-native-message-action";
    more.dataset.action = "transcript";
    more.setAttribute("aria-haspopup", "dialog");
    more.append(assistantIcon("M5 12h.01M12 12h.01M19 12h.01"));
    more.title = localizeUiText("Message actions");
    more.setAttribute("aria-label", more.title);
    more.addEventListener("click", event => { const item = assistantMessageEvidence.get(row); if (event.isTrusted && item)
        void openAssistantTranscript(item); });
    actions.append(copyAction, more);
    meta.append(name, actions);
    const before = document.createElement("div");
    before.className = "assistant-native-activity";
    before.dataset.placement = "before";
    before.hidden = true;
    const copy = document.createElement("div");
    copy.className = "assistant-native-message-copy";
    const after = document.createElement("div");
    after.className = "assistant-native-activity";
    after.dataset.placement = "after";
    after.hidden = true;
    const genuine = document.createElement("p");
    genuine.className = "assistant-native-inline-note";
    genuine.textContent = localizeUiText("Some message features are not available in Assistant yet.");
    genuine.hidden = true;
    const controls = document.createElement("div");
    controls.className = "assistant-native-transcript-host";
    controls.hidden = true;
    body.append(meta, before, copy, after, genuine, controls);
    row.append(avatar, body);
    return row;
}
function renderAssistantProjectHome(snapshot) {
    const host = $("assistant-native-project-home"), page = verifiedProjectPage(snapshot);
    host.hidden = !page;
    if (!page)
        return false;
    $("assistant-native-project-home-title").textContent = page.title;
    const more = $("assistant-native-project-home-overflow");
    const owner = currentProjectMenuOwner(page.id);
    more.hidden = !owner || owner.title !== page.title || !window.equinoxShell?.assistantProjectMenu;
    more.disabled = !projectMenuAvailable(page.id);
    more.dataset.projectId = page.id;
    more.title = localizeUiText("Project actions") + ": " + page.title;
    more.setAttribute("aria-label", more.title);
    more.setAttribute("aria-expanded", String(assistantSidebarRowMenu?.project === true && assistantSidebarRowMenu.id === page.id));
    const tabs = verifiedProjectTabs(page), tabHost = $("assistant-native-project-tabs"), panel = $("assistant-native-project-panel");
    const selected = tabs.find(tab => tab.selected), current = assistantPresentationSnapshot?.tabId === assistantSelectedTab ? assistantPresentationSnapshot?.snapshot : undefined;
    const actualPage = verifiedProjectPage(current), routeMatches = actualPage?.id === page.id && current?.route === snapshot?.route;
    const locked = !routeMatches || !assistantPresentationEligible() || !window.equinoxShell?.assistantSidebarProject ||
        !!assistantNativeAction || !!assistantMenuState || assistantProviderOpen || assistantReconcileBusy || assistantUncertain.has(assistantSelectedTab ?? "") ||
        attachmentBlocksTab(assistantSelectedTab) || projectOperationBlocked(assistantSelectedTab) || assistantAuxiliaryBlocksTab(assistantSelectedTab);
    tabHost.hidden = tabs.length === 0;
    for (const tabId of ["project-tab:chats", "project-tab:sources"]) {
        const control = $(tabId === "project-tab:chats" ? "assistant-project-tab-chats" : "assistant-project-tab-sources");
        const tab = tabs.find(item => item.id === tabId), actual = currentProjectTab(tabId, current);
        control.hidden = !tab;
        control.textContent = tab ? localizeUiText(tab.label) : "";
        control.setAttribute("aria-selected", String(tab?.selected === true));
        control.tabIndex = tab?.selected ? 0 : -1;
        control.disabled = !tab || locked || !actual || actual.label !== tab.label || actual.selected !== tab.selected;
    }
    if (selected)
        panel.setAttribute("aria-labelledby", selected.id === "project-tab:chats" ? "assistant-project-tab-chats" : "assistant-project-tab-sources");
    else
        panel.removeAttribute("aria-labelledby");
    panel.setAttribute("role", selected ? "tabpanel" : "region");
    const list = $("assistant-native-project-list"), note = $("assistant-native-project-note"), source = $("assistant-native-project-sources");
    const showSources = selected?.id === "project-tab:sources";
    source.hidden = !showSources;
    list.hidden = showSources;
    const addSource = $("assistant-native-project-add-source");
    addSource.hidden = !showSources || page.sourceCatalogue?.menuAvailable !== true || !window.equinoxShell?.assistantProjectSources;
    addSource.disabled = !projectSourceMenuAvailable(page.id);
    addSource.dataset.projectId = page.id;
    addSource.setAttribute("aria-expanded", String(assistantSidebarRowMenu?.projectSources === true && assistantSidebarRowMenu.id === page.id));
    if (showSources) {
        const empty = page.sourceCatalogue?.state === "empty";
        setText("assistant-native-project-sources-title", empty ? "No sources in the displayed section" : "Sources unavailable in Assistant");
        setText("assistant-native-project-sources-note", empty ? (page.sourceCatalogue?.menuAvailable ? "Open source choices to see currently supported actions." : "Adding project sources is not yet available in Assistant.") : "This source catalogue cannot be verified for display. Existing sources are preserved.");
        note.hidden = true;
        list.replaceChildren();
    }
    else {
        const projectId = page.id.slice("project:".length), parents = snapshot.sidebar.groups.flatMap(group => group.items).filter(item => item.kind === "project" && item.id === page.id && item.projectId === projectId && item.actionable !== false);
        const children = parents.length === 1 ? parents[0].children ?? [] : [];
        const known = new Set(snapshot.conversations.map(row => row.id)), unique = new Map();
        for (const child of children) {
            if (child.kind === "chat" && child.projectId === projectId && child.actionable !== false && typeof child.title === "string" && child.title.length > 0 && child.title.length <= 200 &&
                /^\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/c\/[A-Za-z0-9_-]{8,160}$/u.exec(child.id)?.[1] === projectId && known.has(child.id) && !unique.has(child.id))
                unique.set(child.id, child);
        }
        const prior = new Map([...list.children].map(node => [node.dataset.projectChatId, node]));
        let pos = 0;
        for (const child of unique.values()) {
            let row = prior.get(child.id);
            if (!row) {
                row = document.createElement("button");
                row.type = "button";
                row.className = "assistant-native-project-conversation";
                row.dataset.projectChatId = child.id;
                row.append(assistantIcon("M4 5h16v12H9l-5 4z"), document.createElement("span"), assistantIcon("m9 5 6 7-6 7"));
                row.addEventListener("click", event => { const id = row.dataset.projectChatId; if (event.isTrusted && id && !row.disabled)
                    void actAssistantPresentation("open", id); });
            }
            row.querySelector("span").textContent = child.title;
            row.title = child.title;
            row.disabled = locked || !!currentAssistantDraft().trim() || !currentSidebarChat(child.id);
            if (list.children[pos] !== row)
                list.insertBefore(row, list.children[pos] ?? null);
            pos++;
            prior.delete(child.id);
        }
        for (const row of prior.values())
            row.remove();
        note.hidden = false;
        note.textContent = localizeUiText(!tabs.length ? "Project section controls could not be verified." : unique.size ? "Choose a displayed conversation in this project. Starting a project chat is not yet available in Assistant." : "No verified conversations are currently displayed in this project.");
    }
    return true;
}
function renderAssistantMessages(snapshot) {
    const host = $("assistant-native-messages"), feed = $("assistant-native-feed");
    // Only verified projected messages are shown. Passive rows are safe to
    // render without conveying any authority to interact with the conversation.
    const messages = snapshot?.ephemeral && snapshot.temporary?.verified ? snapshot.temporary.messages : assistantDisplayableSnapshot(snapshot) ? snapshot.messages : [];
    const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 100;
    const old = new Map([...host.children].map(node => [node.dataset.messageId, node]));
    const user = observedAssistantUser(snapshot);
    const activityKeys = new Set();
    const activity = (snapshot?.activity ?? []).filter(item => {
        if (!item.id || !item.turnId || !item.scopeId || !Number.isFinite(item.order) || (item.placement !== "before" && item.placement !== "after"))
            return false;
        const key = JSON.stringify([item.turnId, item.scopeId, item.id]);
        if (activityKeys.has(key))
            return false;
        activityKeys.add(key);
        return true;
    }).sort((a, b) => a.order - b.order);
    const want = new Set();
    const firstUserTurnCount = new Map(), assistantTurnCount = new Map();
    for (const item of messages)
        if (item.turnId) {
            const counts = item.role === "user" ? firstUserTurnCount : assistantTurnCount;
            counts.set(item.turnId, (counts.get(item.turnId) ?? 0) + 1);
        }
    let index = 0, changed = false, transcriptMounted = false;
    function mount(row, key) { want.add(key); if (host.children[index] !== row) {
        host.insertBefore(row, host.children[index] ?? null);
        changed = true;
    } ++index; }
    for (const item of messages) {
        const key = "message:" + item.id;
        let row = old.get(key);
        if (!row) {
            row = createAssistantMessageRow(item.role);
            row.dataset.messageId = key;
            changed = true;
        }
        row.dataset.role = item.role;
        assistantMessageEvidence.set(row, item);
        const identity = item.role === "user" ? user : assistantAgentIdentity;
        const name = row.querySelector(".assistant-native-message-name");
        const avatar = row.querySelector(".assistant-native-avatar");
        const copy = row.querySelector(".assistant-native-message-copy");
        const copyAction = row.querySelector('[data-action="copy"]');
        const genuine = row.querySelector(".assistant-native-message-body > .assistant-native-inline-note");
        if (name.textContent !== identity.name)
            name.textContent = identity.name;
        applyAssistantAvatar(avatar, identity, item.role === "user" ? (user.known ? "U" : "person") : "E");
        copyAction.hidden = !assistantVerifiedCopyText(item);
        if (!copyAction.classList.contains("is-copied")) {
            copyAction.title = localizeUiText(item.projectionReason || assistantHasOpaqueBlocks(item) ? "Copy displayed text" : "Copy message");
            copyAction.setAttribute("aria-label", copyAction.title);
        }
        const transcriptButton = row.querySelector('[data-action="transcript"]'), controls = row.querySelector(".assistant-native-transcript-host");
        const active = assistantTranscriptAction;
        const owns = !!active && active.tabId === assistantSelectedTab && active.route === snapshot?.route && active.messageId === item.id && active.role === item.role && active.turnId === item.turnId;
        transcriptButton.hidden = !owns && !currentTranscriptMessage(item) || !window.equinoxShell?.assistantTranscriptActions;
        transcriptButton.disabled = !transcriptActionAvailable(item);
        transcriptButton.setAttribute("aria-expanded", String(owns));
        controls.hidden = !owns;
        if (owns && active) {
            transcriptMounted = true;
            renderAssistantTranscriptPanel(controls, active);
        }
        else if (controls.childElementCount)
            controls.replaceChildren();
        genuine.hidden = item.complex || !item.providerControls || assistantHasOpaqueBlocks(item);
        if (renderAssistantMessageBlocks(copy, item))
            changed = true;
        const matching = item.role === "assistant" && item.turnId && assistantTurnCount.get(item.turnId) === 1 && firstUserTurnCount.get(item.turnId) === 1 ? activity.filter(entry => entry.turnId === item.turnId) : [];
        if (renderAssistantActivity(row.querySelector('[data-placement="before"]'), matching.filter(entry => entry.placement === "before")))
            changed = true;
        if (renderAssistantActivity(row.querySelector('[data-placement="after"]'), matching.filter(entry => entry.placement === "after")))
            changed = true;
        mount(row, key);
        // A still-running verified user turn can precede the assistant prose.
        // Attach only actual before-activity to that exact turn, not another row.
        if (item.role === "user" && item.turnId && firstUserTurnCount.get(item.turnId) === 1 && !assistantTurnCount.has(item.turnId) && snapshot?.working) {
            const before = activity.filter(entry => entry.turnId === item.turnId && entry.placement === "before");
            if (before.length) {
                const activityKey = "activity:" + item.turnId;
                let group = old.get(activityKey);
                if (!group) {
                    group = document.createElement("div");
                    group.className = "assistant-native-pending-activity";
                    group.dataset.messageId = activityKey;
                    const inner = document.createElement("div");
                    inner.className = "assistant-native-activity";
                    group.append(inner);
                    changed = true;
                }
                if (renderAssistantActivity(group.firstElementChild, before))
                    changed = true;
                mount(group, activityKey);
            }
        }
    }
    const transcript = assistantTranscriptAction;
    if (transcript && !transcriptMounted && transcript.tabId === assistantSelectedTab) {
        const key = "transcript-controls";
        const panel = old.get(key) ?? document.createElement("div");
        panel.className = "assistant-native-transcript-host";
        panel.dataset.messageId = key;
        renderAssistantTranscriptPanel(panel, transcript);
        mount(panel, key);
    }
    for (const [key, node] of old)
        if (!key || !want.has(key)) {
            node.remove();
            changed = true;
        }
    const nativeProject = renderAssistantProjectHome(snapshot);
    $("assistant-native-empty").hidden = messages.length > 0 || nativeProject || transcriptBlocksTab(assistantSelectedTab);
    $("assistant-native-partial-note").hidden = !assistantDisplayOnlySnapshot(snapshot);
    const home = messages.length === 0 && !nativeProject && !transcriptBlocksTab(assistantSelectedTab);
    const main = $("assistant-native-layout").querySelector(".assistant-native-main");
    main?.classList.toggle("is-project-home", nativeProject);
    main?.classList.toggle("has-project-compose", !!(snapshot?.sidebar?.projectPage?.canCompose && snapshot.canSend));
    if (main && main.classList.contains("is-home") !== home) {
        main.classList.toggle("is-home", home);
        resizeAssistantInput();
    }
    const projectPage = snapshot?.sidebar?.projectPage;
    const portrait = $("assistant-native-home-avatar");
    portrait.hidden = !!projectPage || assistantHomeComposition === "type";
    applyAssistantAvatar(portrait, assistantAgentIdentity, "E");
    $("assistant-native-home-name").textContent = projectPage ? localizeUiText("Project") : assistantAgentIdentity.name;
    const unavailable = !snapshot && (chatLoadState === "offline" || chatLoadState === "failed");
    const displayReady = assistantReadySnapshot(snapshot), unsupported = assistantPresentationSnapshot?.snapshot.status === "provider" && !assistantProviderOpen;
    const signedOut = assistantPresentationSnapshot?.snapshot.reason === "sign-in";
    setText("assistant-native-welcome", displayReady ? "What can we work on?" : signedOut ? "Sign in" : unsupported ? "Conversation not available in Assistant" : unavailable ? "ChatGPT connection unavailable" : "Connecting to ChatGPT…");
    if (projectPage)
        $("assistant-native-welcome").textContent = projectPage.title;
    $("assistant-native-empty-note").hidden = displayReady && !projectPage;
    setText("assistant-native-empty-note", signedOut ? "Sign in securely to continue." : unsupported ? "This conversation cannot be verified for display in Assistant. Your draft is preserved." : unavailable ? "ChatGPT could not be opened. Try reconnecting." : "Connecting to your ChatGPT session.");
    if (projectPage) {
        const composeReady = projectPage.canCompose && snapshot?.canSend;
        const notice = composeReady ? "Start a new conversation in this project or choose an existing one." : "Choose a displayed conversation in this project. The new-chat composer is unavailable.";
        const code = !composeReady && typeof projectPage.composeReason === "string" && /^project-compose-[a-z0-9-]{1,80}$/u.test(projectPage.composeReason) ? projectPage.composeReason : null;
        setText("assistant-native-empty-note", code ? localizeUiText(notice) + " (" + code + ")" : notice);
    }
    $("assistant-native-retry").hidden = !!projectPage || signedOut || !unavailable && !unsupported;
    $("assistant-native-sign-in").hidden = !signedOut;
    $("assistant-native-sign-in").disabled = assistantSignInBusy || !window.equinoxShell?.assistantSignIn;
    if (changed && nearBottom && !assistantProviderOpen)
        feed.scrollTop = feed.scrollHeight;
    updateAssistantLatest();
}
function renderAssistantSavedDrafts() {
    const entries = [...assistantDrafts.entries()].filter(([key]) => JSON.parse(key)[0] === assistantSelectedTab);
    const key = currentAssistantDraftKey() ?? assistantVisibleDraftKey, select = $("assistant-provider-draft-select");
    if (!entries.some(([draftKey]) => draftKey === assistantProviderDraftKey)) {
        assistantProviderDraftKey = entries.find(([draftKey]) => draftKey === key)?.[0] ?? entries[0]?.[0] ?? null;
    }
    const old = new Map([...select.options].map(option => [option.value, option]));
    const keys = new Set(entries.map(([draftKey]) => draftKey));
    let position = 0;
    for (const [draftKey, text] of entries) {
        const option = old.get(draftKey) ?? new Option("", draftKey);
        const caption = localizeUiText(draftKey === key ? "This conversation" : "Another conversation") + " · " + text.replace(/\s+/gu, " ").trim().slice(0, 48);
        if (option.textContent !== caption)
            option.textContent = caption;
        if (select.options[position] !== option)
            select.add(option, position);
        ++position;
    }
    for (const [draftKey, option] of old)
        if (!keys.has(draftKey))
            option.remove();
    select.hidden = !entries.length || entries.length === 1 && entries[0]?.[0] === key;
    select.disabled = !!assistantNativeAction || assistantReconcileBusy;
    select.value = assistantProviderDraftKey ?? "";
    $("assistant-native-saved-drafts").hidden = !entries.some(([draftKey]) => draftKey !== key);
    $("assistant-native-saved-drafts").disabled = !!assistantNativeAction;
    return assistantProviderDraftKey ? assistantDrafts.get(assistantProviderDraftKey) ?? "" : "";
}
function isAssistantAttachmentOption(menu, item) {
    return menu.kind === "files" && item.kind === "dialog" && typeof item.id === "string" && /^attach:[A-Za-z0-9_:.-]{1,200}$/u.test(item.id) && !item.disabled && !!window.equinoxShell?.assistantAttachment;
}
async function invokeAssistantAttachment(operation, name, pickMenu, pickId) {
    const bridge = window.equinoxShell, current = assistantPresentationSnapshot;
    const tabId = assistantSelectedTab;
    if (assistantAuxiliaryBlocksTab(assistantSelectedTab) || !bridge?.assistantAttachment || !tabId || !assistantPresentationEligible() || assistantProviderOpen || assistantNativeAction || assistantReconcileBusy || assistantUncertain.has(tabId))
        return false;
    const observed = currentAssistantAttachment(true);
    let request;
    const key = currentAssistantDraftKey(), input = $("assistant-native-input");
    if (operation === "pick") {
        if (!pickMenu || !sameAssistantMenu(pickMenu) || pickMenu.busy || attachmentBlocksTab(tabId) || !pickMenu.menu?.token || !pickMenu.menu.items.some(item => item.id === pickId && isAssistantAttachmentOption(pickMenu, item)))
            return false;
        request = { tabId, route: pickMenu.route, operation, token: pickMenu.menu.token, id: pickId };
    }
    else {
        if (assistantMenuState || !current || current.tabId !== tabId || !observed || observed.route !== current.snapshot.route)
            return false;
        const previous = assistantAttachmentPending.get(tabId);
        if (operation === "acknowledge") {
            if (observed.state !== "sent" && observed.state !== "removed" || previous && previous.operation !== "acknowledge")
                return false;
            request = { tabId, route: observed.route, operation, token: observed.token };
        }
        else {
            if (observed.state !== "ready" || previous)
                return false;
            if (operation === "remove") {
                if (!name || !observed.files.some(file => file.name === name))
                    return false;
                request = { tabId, route: observed.route, operation, token: observed.token, name };
            }
            else {
                if (!assistantAttachmentCanSend(observed, input.value))
                    return false;
                request = { tabId, route: observed.route, operation, token: observed.token, text: input.value };
            }
        }
    }
    saveAssistantDraft();
    const pending = { tabId, route: request.route, operation, token: request.token, key,
        ...(operation === "send" && request.operation === "send" ? { text: request.text } : {}),
        ...(operation === "remove" && request.operation === "remove" && observed ? { name: request.name, files: observed.files.map(file => ({ ...file })) } : {}) };
    assistantAttachmentPending.set(tabId, pending);
    assistantNativeAction = { tabId, key, kind: operation === "pick" ? "attachment-pick" : operation === "remove" ? "attachment-remove" : operation === "send" ? "attachment-send" : "attachment-acknowledge" };
    assistantNativeNotice = "";
    if (pickMenu) {
        pickMenu.busy = true;
        renderAssistantMenu();
    }
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderAssistantPresentation();
    let receipt = null;
    try {
        receipt = await bridge.assistantAttachment(request);
    }
    catch { /* An unknown provider operation is never replayed. */ }
    finally {
        const candidate = verifiedAssistantAttachment(receipt?.attachment);
        const validRoute = candidate && (candidate.route === request.route || operation === "send" && request.route === "https://chatgpt.com/" && candidate.state === "sent" && /^https:\/\/chatgpt\.com\/c\//u.test(candidate.route));
        const validToken = candidate && (operation === "pick" ? candidate.token !== request.token : operation === "remove" && candidate.state === "ready" ? exactAttachmentRemainder(pending, candidate) || candidate.token === request.token : candidate.token === request.token);
        const attachment = validRoute && validToken ? candidate : null;
        // Only a positively closed picker menu can be marked verified closed.
        // An authoritative staged batch also proves the adapter closed its menu.
        if (pickMenu && sameAssistantMenu(pickMenu)) {
            pickMenu.busy = false;
            forgetAssistantMenu(false, receipt?.menuClosed === true || !!attachment);
        }
        if (assistantAttachmentPending.get(tabId) === pending) {
            if (receipt?.outcome === "cancelled" || receipt?.outcome === "refused") {
                assistantAttachmentPending.delete(tabId);
                if (!attachment && operation === "pick")
                    assistantAttachmentPresence.delete(tabId);
                if (assistantSelectedTab === tabId && receipt.outcome === "refused")
                    assistantNativeNotice = "The attachment operation was not accepted. Check the current conversation.";
            }
            else if (receipt?.outcome === "confirmed" && operation === "acknowledge" && !attachment) {
                assistantAttachmentPending.delete(tabId);
                assistantAttachmentPresence.delete(tabId);
            }
            else if (receipt?.outcome === "confirmed" && attachment) {
                if (operation === "pick" && attachment.state === "ready" && attachment.route === pending.route && attachment.token !== pending.token || operation === "remove" && exactAttachmentRemainder(pending, attachment)) {
                    assistantAttachmentPending.delete(tabId);
                }
                else if (operation === "remove" && attachment.state === "ready" || operation === "send" && attachment.state === "ready")
                    pending.uncertain = true;
            }
            else
                pending.uncertain = true;
            if (attachment) {
                if (assistantSelectedTab === tabId)
                    assistantAttachmentReceiptView = { tabId, attachment };
                reconcileAttachmentObservation(tabId, attachment);
            }
            // A lost pick with no staged state remains blocked until explicit
            // exact menu recovery and a fresh ready snapshot prove no attachment.
            if (operation === "pick" && pending.uncertain && !attachment && assistantAttachmentPending.get(tabId) === pending && pickMenu) {
                rememberAssistantMenuRecovery(pickMenu);
            }
        }
        assistantNativeAction = null;
        invalidateAssistantPresentation(assistantSelectedTab === tabId);
        syncEmbeddedChatLayout();
    }
    return receipt?.outcome === "confirmed";
}
function sendAssistantComposer(event) {
    if (!attachmentBlocksTab(assistantSelectedTab))
        return actAssistantPresentation("send");
    // A synthetic event can run during a real gesture elsewhere and inherit
    // transient activation. Require the real event on the exact native Send
    // button or composer Enter handler, never a form submission/requestSubmit.
    const trustedEnter = event.isTrusted && event.type === "keydown" && event.currentTarget === $("assistant-native-input") && event instanceof KeyboardEvent && event.key === "Enter";
    const trustedClick = event.isTrusted && event.type === "click" && event.currentTarget === $("assistant-native-send");
    if (!trustedEnter && !trustedClick)
        return Promise.resolve(false);
    return invokeAssistantAttachment("send");
}
function renderAssistantAttachment() {
    const tabId = assistantSelectedTab, attachment = currentAssistantAttachment(), fresh = currentAssistantAttachment(true), pending = tabId ? assistantAttachmentPending.get(tabId) : undefined;
    const locked = attachmentBlocksTab(tabId), panel = $("assistant-native-attachment-panel"), chips = $("assistant-native-attachment-chips");
    panel.hidden = !locked;
    if (!locked) {
        chips.replaceChildren();
        return;
    }
    const terminal = !!attachment && (attachment.state === "sent" || attachment.state === "removed") && assistantAttachmentTerminalSeen.get(tabId ?? "") === attachment.token + ":" + attachment.state;
    const busy = !!assistantNativeAction || !!assistantMenuState || assistantProviderOpen || !assistantPresentationActive;
    const rows = [];
    for (const file of attachment?.files ?? []) {
        if (terminal)
            break;
        const chip = document.createElement("div");
        chip.className = "assistant-native-attachment-chip";
        const icon = document.createElement("span");
        icon.className = "assistant-native-file-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = "▤";
        const content = document.createElement("span");
        content.className = "assistant-native-attachment-content";
        const name = document.createElement("strong");
        name.textContent = file.name;
        name.title = file.name;
        const size = document.createElement("small");
        size.textContent = file.size >= 1024 * 1024 ? (file.size / (1024 * 1024)).toFixed(1) + " MiB" : Math.ceil(file.size / 1024) + " KiB";
        content.append(name, size);
        chip.append(icon, content);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "assistant-native-icon assistant-native-attachment-remove";
        remove.textContent = "×";
        remove.title = localizeUiText("Remove attached file") + ": " + file.name;
        remove.setAttribute("aria-label", remove.title);
        remove.disabled = busy || fresh?.state !== "ready" || !!pending;
        remove.addEventListener("click", event => { if (event.isTrusted)
            void invokeAssistantAttachment("remove", file.name); });
        chip.append(remove);
        rows.push(chip);
    }
    chips.replaceChildren(...rows);
    $("assistant-native-attachment-chips").hidden = !rows.length;
    const status = terminal ? (attachment.state === "sent" ? "Message and files sent." : "Selected files removed.") :
        attachment?.state === "uncertain" || pending?.uncertain || attachment?.state === "sent" || attachment?.state === "removed" || !attachment && !pending ? "Attachment operation could not be verified. No action was repeated." :
            attachment?.state === "ready" ? "Files attached to ChatGPT. Add a message to send them." : "Preparing files for ChatGPT…";
    setText("assistant-native-attachment-status", status);
    $("assistant-native-attachment-check").hidden = !!terminal || (!pending?.uncertain && attachment?.state !== "uncertain" && !!attachment);
    $("assistant-native-attachment-check").disabled = busy || assistantPresentationBusy;
    $("assistant-native-attachment-ack").hidden = !terminal;
    $("assistant-native-attachment-ack").disabled = busy || !fresh || fresh.state !== attachment?.state;
    // Local terminal acknowledgement releases only the exact verified batch
    // state, not a provider mutation. Attempt once after the DOM has displayed
    // the proof; a lost acknowledgement has an explicit idempotent retry.
    if (terminal && fresh && tabId && !busy && !pending && assistantAttachmentAcknowledged.get(tabId) !== fresh.token) {
        assistantAttachmentAcknowledged.set(tabId, fresh.token);
        requestAnimationFrame(() => { if (assistantSelectedTab === tabId && currentAssistantAttachment(true)?.token === fresh.token && !assistantNativeAction)
            void invokeAssistantAttachment("acknowledge"); });
    }
}
let factoryWorkTestUi = null;
let factoryWorkTestBusy = false;
let factoryWorkTestNotice = null;
function renderFactoryWorkTest(workMode, snapshot) {
    const panel = $("assistant-native-work-test"), current = assistantSelectedTab;
    if (factoryWorkTestUi && factoryWorkTestUi.tabId !== current) {
        factoryWorkTestUi = null;
        factoryWorkTestNotice = null;
    }
    const state = factoryWorkTestUi, available = Boolean(workMode && window.equinoxShell?.assistantWorkTest && (snapshot?.workTestAvailable || state));
    panel.hidden = !available;
    if (!available)
        return;
    const receipt = state?.receipt ?? factoryWorkTestNotice, controls = receipt?.controls, observation = receipt?.observation;
    const safeReason = typeof receipt?.reason === "string" && /^[a-z0-9-]{1,100}$/u.test(receipt.reason) ? receipt.reason : "";
    const parts = [];
    if (factoryWorkTestBusy)
        parts.push(localizeUiText("Checking Work test…"));
    else if (observation?.phase === "answered" && observation.answer === "4")
        parts.push(localizeUiText("Verified task answer:") + " 4");
    else if (observation)
        parts.push(localizeUiText("Task observation") + ": " + observation.phase + " (" + observation.route + ")");
    else if (receipt)
        parts.push(localizeUiText("Test status") + ": " + receipt.outcome + (safeReason ? " (" + safeReason + ")" : ""));
    else
        parts.push(localizeUiText("No task has been sent."));
    if (controls && Array.isArray(controls.unknownTypes) && controls.unknownTypes.length === 4 && [controls.total, controls.submit, controls.buttons, controls.send, controls.safeSend, controls.startWork, controls.attach, controls.project, controls.skills, controls.desktop, controls.tools, controls.model, controls.popup, controls.unknown, controls.disabled, controls.fileInputs, ...(Array.isArray(controls.unknownTypes) ? controls.unknownTypes : [])].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 128)) {
        parts.push("Controls: total=" + controls.total + " submit=" + controls.submit + " send=" + controls.send + " safe=" + controls.safeSend + " start=" + controls.startWork + " attachments=" + controls.attach + " project=" + controls.project + " skills=" + controls.skills + " desktop=" + controls.desktop + " tools=" + controls.tools + " model=" + controls.model + " popup=" + controls.popup + " unknown=" + controls.unknown + " disabled=" + controls.disabled + " files=" + controls.fileInputs + " unknown type=" + controls.unknownTypes.join("/"));
        if (Array.isArray(controls.publicLabels) && controls.publicLabels.length <= 32 && controls.publicLabels.every(v => typeof v === "string" && v.length <= 80 && !/https?:|www\.|@|[\u0000-\u001f\u007f]/iu.test(v)))
            parts.push(controls.publicLabels.join(" / "));
        if (Array.isArray(controls.controlEvidence) && controls.controlEvidence.length <= 12 && controls.controlEvidence.every(v => typeof v === "string" && v.length <= 360 && /^[a-z0-9çğıöşü /_-]+$/iu.test(v)))
            parts.push("Unclassified controls: " + controls.controlEvidence.join(" | "));
    }
    if (observation && typeof observation.diagnostic === "string" && /^[a-z0-9-]{1,80}$/u.test(observation.diagnostic))
        parts.push(observation.diagnostic);
    $("assistant-native-work-test-status").textContent = parts.join("\n");
    const prepare = $("assistant-native-work-test-prepare"), inspect = $("assistant-native-work-test-inspect"), submit = $("assistant-native-work-test-submit"), observe = $("assistant-native-work-test-observe"), close = $("assistant-native-work-test-close");
    prepare.hidden = !!state;
    prepare.disabled = factoryWorkTestBusy || !snapshot?.conversationMode?.token;
    inspect.hidden = !state || state.attempted || receipt?.outcome !== "prepared";
    inspect.disabled = factoryWorkTestBusy;
    submit.hidden = !state || state.attempted || receipt?.outcome !== "prepared" || receipt.ready !== true;
    submit.disabled = factoryWorkTestBusy;
    observe.hidden = !state?.attempted;
    observe.disabled = factoryWorkTestBusy;
    close.hidden = !state;
    close.disabled = factoryWorkTestBusy;
}
async function invokeFactoryWorkTest(operation) {
    const bridge = window.equinoxShell, current = assistantPresentationSnapshot, snapshot = current?.snapshot, state = factoryWorkTestUi;
    if (!bridge?.assistantWorkTest || !current || current.tabId !== assistantSelectedTab || !snapshot?.modeRestricted || factoryWorkTestBusy)
        return;
    const token = operation === "prepare" ? snapshot.conversationMode?.token : state?.tabId === current.tabId ? state.token : undefined;
    if (!token || operation === "prepare" && (!snapshot.workTestAvailable || state) || operation === "submit" && (!state || state.attempted || state.receipt.ready !== true || state.receipt.outcome !== "prepared"))
        return;
    factoryWorkTestBusy = true;
    factoryWorkTestNotice = null;
    if (operation === "submit" && state)
        state.attempted = true;
    renderFactoryWorkTest(true, snapshot);
    try {
        const receipt = await bridge.assistantWorkTest({ tabId: current.tabId, operation, token });
        if (assistantSelectedTab !== current.tabId)
            return;
        if (operation === "close" && (receipt.outcome === "confirmed" || receipt.reason === "work-test-owner")) {
            factoryWorkTestUi = null;
            return;
        }
        const publicToken = receipt.token ?? state?.token;
        if (publicToken && typeof publicToken === "string" && publicToken.length <= 128)
            factoryWorkTestUi = { tabId: current.tabId, token: publicToken, receipt, attempted: operation === "submit" || state?.attempted === true };
        else if (operation === "prepare")
            factoryWorkTestNotice = receipt;
    }
    catch {
        if (state)
            state.receipt = { outcome: "uncertain", reason: "work-test-ipc-uncertain" };
        else
            factoryWorkTestNotice = { outcome: "uncertain", reason: "work-test-ipc-uncertain" };
    }
    finally {
        factoryWorkTestBusy = false;
        renderAssistantPresentation();
    }
}
function renderTemporaryComposer(ephemeral, snapshot) {
    const form = $("assistant-native-temporary-form"), input = $("assistant-native-temporary-input"), send = $("assistant-native-temporary-send"), note = $("assistant-native-temporary-note");
    if (!ephemeral || temporaryDraftTab !== assistantSelectedTab) {
        if (temporaryDraftTab && assistantEphemeralTabs.has(temporaryDraftTab))
            temporaryDrafts.set(temporaryDraftTab, input.value);
        temporaryDraftTab = ephemeral ? assistantSelectedTab : null;
        input.value = temporaryDraftTab ? temporaryDrafts.get(temporaryDraftTab) ?? "" : "";
    }
    form.hidden = !ephemeral;
    if (!ephemeral || !assistantSelectedTab)
        return;
    const state = snapshot?.temporary, pending = temporaryPending.get(assistantSelectedTab);
    if (pending && state?.verified && state.messages.length > pending.prefix.length && pending.prefix.every((id, i) => state.messages[i]?.id === id) && state.messages.slice(pending.prefix.length).filter(m => m.role === "user").length === 1 && state.messages.slice(pending.prefix.length).find(m => m.role === "user")?.text === pending.text) {
        if (input.value === pending.text)
            input.value = "";
        temporaryDrafts.delete(assistantSelectedTab);
        temporaryPending.delete(assistantSelectedTab);
    }
    input.readOnly = !state?.verified || state.uncertain === true || !!assistantNativeAction || state.working || !state.canSend || temporaryPending.has(assistantSelectedTab);
    send.disabled = input.readOnly || !state?.token || !input.value.trim();
    note.textContent = localizeUiText(state?.uncertain || temporaryPending.has(assistantSelectedTab) && !assistantNativeAction ? "Temporary send could not be verified. No message will be repeated. Close this tab to leave." : state?.working ? "Agent is responding…" : state?.verified ? (state.canSend ? "Temporary chat message" : "Temporary message controls unavailable.") : "Temporary chat could not be verified.");
    const copy = state?.privacyCopy;
    if (state && !state.verified && !state.working && Array.isArray(copy) && copy.length <= 3 && copy.every(v => typeof v === "string" && v.length >= 20 && v.length <= 360 && !/https?:|www\.|@|[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/iu.test(v)))
        note.textContent += " " + localizeUiText("Provider disclosure (unverified):") + " " + copy.join(" ");
    const diagnostic = state?.diagnostic;
    if (typeof diagnostic === "string" && diagnostic.length <= 120 && /^(?:open=(?:route|header|toggle|composer(?:-(?:shape-[0-9]-[0-9]|owner|name|paint|draft|files|controls|history))?|heading|notice|retention|blank|dispatched|admission|receipt|selection)(?: blank=(?:route|header|toggle|composer(?:-(?:shape-[0-9]-[0-9]|owner|name|paint|draft|files|controls|history))?|heading|notice|retention|blank|dispatched|admission|receipt|selection|host-load|host-context))? )?snapshot=(?:route|main|gate|home-marker|thread-marker|messages|composer|submit-state|grant|transition|noncanonical|receipt|unavailable)$/u.test(diagnostic)) {
        note.dataset.temporaryDiagnostic = diagnostic;
        if (state && !state.verified && !state.working)
            note.textContent += " (" + diagnostic + ")";
    }
    else
        delete note.dataset.temporaryDiagnostic;
}
async function sendTemporaryComposer() {
    const bridge = window.equinoxShell, current = assistantPresentationSnapshot, input = $("assistant-native-temporary-input"), state = current?.snapshot.temporary;
    const text = input.value;
    if (!bridge?.assistantTemporarySend || !current || !assistantEphemeralTabs.has(current.tabId) || current.tabId !== assistantSelectedTab || !state?.verified || !state.canSend || !state.token || state.uncertain || !!assistantNativeAction || input.readOnly || temporaryPending.has(current.tabId) || !text.trim())
        return;
    const pending = { text, prefix: state.messages.map(m => m.id) };
    temporaryPending.set(current.tabId, pending);
    const action = { tabId: current.tabId, key: null, kind: "temporary-send" };
    assistantNativeAction = action;
    try {
        const request = bridge.assistantTemporarySend({ tabId: current.tabId, token: state.token, text });
        renderAssistantPresentation();
        const result = await request;
        if (result.outcome === "confirmed") {
            if (assistantSelectedTab === current.tabId && input.value === text)
                input.value = "";
            temporaryDrafts.delete(current.tabId);
            if (temporaryPending.get(current.tabId) === pending)
                temporaryPending.delete(current.tabId);
        }
        else if (result.outcome === "refused" && temporaryPending.get(current.tabId) === pending)
            temporaryPending.delete(current.tabId);
    }
    catch { /* No retry: the private send may already have been delivered. */ }
    finally {
        if (assistantNativeAction === action)
            assistantNativeAction = null;
        invalidateAssistantPresentation(false);
        renderAssistantPresentation();
    }
}
function renderAssistantPresentation() {
    if (!$("assistant-presentation"))
        return;
    const privateTab = !!assistantSelectedTab && assistantEphemeralTabs.has(assistantSelectedTab);
    const value = assistantPresentationSnapshot, snapshot = privateTab && value?.snapshot.ephemeral !== true ? undefined : value?.snapshot;
    if (assistantWorkspaceDialog && (privateTab || assistantWorkspaceDialog.tabId !== assistantSelectedTab || snapshot?.reason === "sign-in" || snapshot?.route && snapshot.route !== assistantWorkspaceDialog.route))
        assistantWorkspaceDialog.dialog.close();
    const display = privateTab || snapshot?.ephemeral || snapshot?.modeRestricted ? undefined : assistantDisplaySnapshot?.tabId === assistantSelectedTab ? assistantDisplaySnapshot.snapshot : assistantDisplayableSnapshot(snapshot) ? snapshot : undefined;
    const uncertain = assistantSelectedTab ? assistantUncertain.get(assistantSelectedTab) : undefined;
    const ready = assistantReadySnapshot(snapshot), attachmentLocked = attachmentBlocksTab(assistantSelectedTab);
    const ephemeral = privateTab || snapshot?.ephemeral === true;
    const workMode = snapshot?.modeRestricted === true;
    $("assistant-native-form").hidden = ephemeral || workMode;
    renderTemporaryComposer(ephemeral, snapshot);
    // Keep the app-owned sidebar and tab strip even during a special,
    // explicitly identified provider security or draft interaction.
    const nativeMain = $("assistant-native-layout").querySelector(".assistant-native-main");
    nativeMain.hidden = assistantProviderOpen;
    $("assistant-provider-panel").hidden = !assistantProviderOpen;
    $("assistant-native-title").textContent = ephemeral ? localizeUiText("Temporary chat") : workMode ? localizeUiText("Work mode") : display?.title || snapshot?.title || localizeUiText("New chat");
    const progress = assistantNativeAction ? (assistantNativeAction.kind === "mode-switch" ? "Switching provider mode…" : assistantNativeAction.kind === "temporary-open" ? "Opening temporary chat…" : (assistantNativeAction.kind === "send" || assistantNativeAction.kind === "temporary-send") ? "Sending message…" : assistantNativeAction.kind === "stop" ? "Stopping response…" : assistantNativeAction.kind === "remove-tool" ? "Removing selected tool…" : assistantNativeAction.kind === "attachment-pick" ? "Preparing files for ChatGPT…" : assistantNativeAction.kind === "attachment-remove" ? "Removing attached file…" : assistantNativeAction.kind === "attachment-send" ? "Sending message and files…" : assistantNativeAction.kind === "attachment-acknowledge" ? "Finishing attachment review…" : assistantNativeAction.kind === "project-open" ? "Opening project…" : assistantNativeAction.kind === "project-disclosure" ? "Updating project chats…" : assistantNativeAction.kind === "project-tab" ? "Switching project section…" : assistantNativeAction.kind === "history-more" ? "Loading more conversations…" : "Opening conversation…") :
        snapshot?.working ? "Agent is responding…" : assistantAwaitingRefresh;
    const unsupported = snapshot?.status === "provider" && !assistantProviderOpen;
    const signedOut = snapshot?.reason === "sign-in";
    const stateLabel = ephemeral ? localizeUiText("Temporary chat") : workMode ? localizeUiText("Work mode") : ready || progress || attachmentLocked ? "" : signedOut ? "Sign in" : unsupported ? (assistantDisplayOnlySnapshot(display) ? "Limited conversation view" : "Conversation not available in Assistant") : chatLoadState === "failed" || chatLoadState === "offline" ? "ChatGPT connection unavailable" : "Connecting to ChatGPT…";
    updateAssistantSidebarToggle();
    $("assistant-native-status").title = localizeUiText(stateLabel);
    $("assistant-native-status").hidden = !stateLabel;
    if ($("assistant-native-status").textContent !== localizeUiText(stateLabel))
        setText("assistant-native-status", stateLabel);
    renderAssistantSidebar(display);
    const feed = $("assistant-native-feed"), followLatest = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 100;
    renderAssistantMessages(ephemeral ? snapshot : display);
    if (ephemeral) {
        $("assistant-native-empty").hidden = !!snapshot?.temporary?.messages.length;
        $("assistant-native-welcome").textContent = localizeUiText("Temporary chat");
        $("assistant-native-empty-note").hidden = false;
        setText("assistant-native-empty-note", snapshot?.temporaryVerified ? "Temporary chat is open. It will not be restored by Local. ChatGPT may retain a safety copy for up to 30 days. Only text messages are verified in this mode. Close this tab to leave." : "Temporary chat could not be verified. This tab remains private and cannot be restored or used for ordinary chat. Close this tab to leave.");
        $("assistant-native-retry").hidden = true;
        $("assistant-native-sign-in").hidden = true;
    }
    if (workMode && !ephemeral) {
        $("assistant-native-empty").hidden = false;
        $("assistant-native-welcome").textContent = localizeUiText("Work mode");
        $("assistant-native-empty-note").hidden = false;
        setText("assistant-native-empty-note", "The provider mode is synchronized across tabs. Work sending and task controls are not available in Assistant yet. Switch to Chat to continue.");
        const diagnostic = snapshot?.conversationMode?.mode === "work" ? snapshot.conversationMode.workDiagnostic : undefined;
        if (typeof diagnostic === "string" && diagnostic.length <= 160 && /^work-gate owner=\d{1,3}\/\d{1,3}\/[01]\/[01]\/[01] controls=\d{1,3}(?:\/\d{1,3}){10} flags=[01]\/[01]\/[01]\/[01]\/\d{1,3}\/[01]$/u.test(diagnostic))
            $("assistant-native-empty-note").textContent += " (" + diagnostic + ")";
        $("assistant-native-retry").hidden = true;
        $("assistant-native-sign-in").hidden = true;
    }
    renderFactoryWorkTest(workMode && !ephemeral, snapshot);
    const progressRow = $("assistant-native-progress"), progressLabel = $("assistant-native-progress-label");
    const progressChanged = progressRow.hidden !== (!progress || assistantProviderOpen) || progressLabel.textContent !== localizeUiText(progress);
    progressRow.hidden = !progress || assistantProviderOpen;
    if (progressLabel.textContent !== localizeUiText(progress))
        progressLabel.textContent = localizeUiText(progress);
    if (progressChanged && followLatest && !assistantProviderOpen)
        feed.scrollTop = feed.scrollHeight;
    updateAssistantLatest();
    $("assistant-native-model-label").textContent = display?.modelLabel || localizeUiText("Model");
    $("assistant-native-effort-label").textContent = display?.effortLabel || localizeUiText("Thinking");
    $("assistant-native-model").setAttribute("aria-label", localizeUiText("Choose model") + ": " + $("assistant-native-model-label").textContent);
    $("assistant-native-effort").setAttribute("aria-label", localizeUiText("Thinking options") + ": " + $("assistant-native-effort-label").textContent);
    // The provider adapter owns the exact tool marker and current document.
    // Never display a cached tool selection from an older snapshot.
    const tool = ready && typeof snapshot?.toolLabel === "string" && snapshot.toolLabel.length <= 100 ? snapshot.toolLabel : "";
    const toolButton = $("assistant-native-attachments"), toolText = $("assistant-native-tool-label");
    toolText.textContent = tool;
    toolText.hidden = !tool;
    toolButton.classList.toggle("has-tool", Boolean(tool));
    toolButton.title = localizeUiText("Files and tools") + (tool ? ": " + tool : "");
    toolButton.setAttribute("aria-label", toolButton.title);
    const removeTool = $("assistant-native-remove-tool"), toolGroup = $("assistant-native-tool-group");
    const removable = !!tool && snapshot?.toolRemovable === true && (snapshot.toolMode === "web-search" || snapshot.toolMode === "image");
    removeTool.hidden = !removable;
    removeTool.disabled = transcriptBlocksTab(assistantSelectedTab) || attachmentLocked || !removable || !assistantPresentationActive || !!assistantNativeAction || !!assistantMenuState || !!uncertain || assistantProviderOpen || snapshot?.working === true;
    removeTool.title = localizeUiText("Remove selected tool") + (tool ? ": " + tool : "");
    removeTool.setAttribute("aria-label", removeTool.title);
    toolGroup.classList.toggle("has-removal", removable);
    const key = currentAssistantDraftKey();
    if (key)
        setAssistantDraftKey(key);
    const input = $("assistant-native-input");
    const attachment = currentAssistantAttachment(true);
    const attachmentReady = attachment?.state === "ready" && !assistantAttachmentPending.has(assistantSelectedTab ?? "");
    const projectPage = !!snapshot?.sidebar?.projectPage;
    input.disabled = assistantAuxiliaryBlocksTab(assistantSelectedTab) || projectOperationBlocked(assistantSelectedTab) || projectPage && !(snapshot?.sidebar?.projectPage?.canCompose && snapshot.canSend) || !assistantPresentationActive || (!ready && !attachmentReady) || attachmentLocked && !attachmentReady || !!assistantNativeAction || !!uncertain || assistantProviderOpen || !!assistantMenuState;
    renderAssistantAttachment();
    const working = snapshot?.working === true || (!ready && display?.working === true);
    $("assistant-native-send").hidden = working;
    $("assistant-native-stop").hidden = !working;
    $("assistant-native-send").disabled = input.disabled || (attachmentLocked ? !assistantAttachmentCanSend(attachment, input.value) : !snapshot?.canSend || Boolean(snapshot.toolLabel && !snapshot.toolOwned) || !input.value.trim());
    $("assistant-native-stop").disabled = transcriptBlocksTab(assistantSelectedTab) || attachmentLocked || !assistantPresentationActive || !ready || !snapshot?.canStop || !!assistantNativeAction || !!uncertain || assistantProviderOpen || !!assistantMenuState;
    $("assistant-native-new").disabled = transcriptBlocksTab(assistantSelectedTab) || !!assistantNativeAction || !!assistantMenuState?.busy;
    $("assistant-native-sign-in").disabled = transcriptBlocksTab(assistantSelectedTab) || attachmentLocked || assistantSignInBusy || !window.equinoxShell?.assistantSignIn;
    $("assistant-native-retry").disabled = transcriptBlocksTab(assistantSelectedTab) || attachmentLocked;
    const canOpenMenu = !assistantAuxiliaryBlocksTab(assistantSelectedTab) && !projectOperationBlocked(assistantSelectedTab) && !attachmentLocked && assistantPresentationActive && !!snapshot?.route && !assistantProviderOpen && !assistantNativeAction && !uncertain && !!window.equinoxShell?.assistantNativeMenu;
    for (const [kind, id] of Object.entries(assistantMenuAnchors)) {
        const button = $(id);
        const providerDraftLocked = kind !== "account" && !!assistantSelectedTab && assistantExternalDraftTabs.has(assistantSelectedTab);
        button.disabled = (projectPage && (kind === "model" || kind === "effort" || kind === "files") || !canOpenMenu || providerDraftLocked) && assistantMenuState?.kind !== kind || !!assistantMenuState?.busy;
        button.setAttribute("aria-haspopup", kind === "account" ? "dialog" : "menu");
        button.setAttribute("aria-controls", kind === "account" ? "assistant-native-menu" : "assistant-native-menu-items");
        button.setAttribute("aria-expanded", String(assistantMenuState?.kind === kind));
    }
    renderAssistantSendShortcut(input);
    const placeholder = attachmentReady ? localizeUiText("Add a message to your files…") : projectPage && snapshot?.sidebar?.projectPage?.canCompose ? localizeUiText("New chat in {name}…").replace("{name}", snapshot.sidebar.projectPage.title) : localizeUiText("Message {name}…").replace("{name}", assistantAgentIdentity.name);
    input.placeholder = placeholder;
    if (assistantSelectedTab && assistantPresentationActive)
        syncAssistantDraftPresence(assistantSelectedTab);
    const recovery = exactAssistantMenuRecovery();
    $("assistant-native-recover-menu").hidden = !recovery || !!assistantMenuState || assistantProviderOpen;
    $("assistant-native-recover-menu").disabled = !!assistantNativeAction || !!uncertain;
    const diagnostic = assistantLastMenuDiagnostic;
    const diagnosticCode = diagnostic?.tabId === assistantSelectedTab && diagnostic.route === (snapshot?.route ?? display?.route) ? diagnostic.code : undefined;
    renderAssistantMenuDiagnostic("assistant-native-recovery-diagnostic", assistantMenuState ? undefined : diagnosticCode);
    const externalDraft = !attachmentLocked && !!assistantSelectedTab && assistantExternalDraftTabs.has(assistantSelectedTab) && !assistantProviderOpen;
    $("assistant-native-external-draft").hidden = !externalDraft;
    $("assistant-native-check-draft").disabled = !!assistantNativeAction || !!assistantMenuState || !!uncertain || assistantPresentationBusy;
    $("assistant-native-recover-test-draft").hidden = !externalDraft || snapshot?.route !== "https://chatgpt.com/" || !snapshot?.factoryTestRecovery;
    $("assistant-native-recover-test-draft").disabled = $("assistant-native-check-draft").disabled;
    const notice = assistantNativeNotice || (projectOperationBlocked(assistantSelectedTab) ? "Sidebar navigation could not be verified. Close this tab and reopen it to continue." : "") || (recovery && !ready ? "A menu needs recovery before conversation actions can continue." : externalDraft ? "The provider draft is preserved." : tool && !snapshot?.toolOwned ? "Confirm the selected tool in Files and tools before sending." : unsupported && !attachmentLocked && !assistantRequiredReview && !signedOut ? (assistantDisplayOnlySnapshot(display) ? "Conversation actions are unavailable until the current state can be verified." : "This conversation cannot be verified for display in Assistant. Your draft is preserved.") : "");
    $("assistant-native-notice").hidden = !notice;
    setText("assistant-native-notice", notice);
    const draft = renderAssistantSavedDrafts();
    const reason = assistantProviderReason || "Complete the required interaction.";
    setText("assistant-provider-title", "Approval required");
    let providerNote = localizeUiText(reason);
    if (draft)
        providerNote += " " + localizeUiText("Your Assistant draft is saved separately.");
    $("assistant-provider-note").textContent = providerNote;
    const detail = assistantProviderDetail;
    $("assistant-provider-note").title = detail && detail.tabId === assistantSelectedTab && detail.route === snapshot?.route ? detail.code : "";
    $("assistant-provider-copy-draft").hidden = !draft;
    $("assistant-provider-discard-draft").hidden = !draft || !!uncertain;
    $("assistant-provider-close").disabled = !!assistantNativeAction || !!uncertain || assistantReconcileBusy;
    $("assistant-native-drafts-panel").hidden = !assistantDraftPanelOpen;
    $("assistant-native-reconcile").hidden = !uncertain || assistantProviderOpen;
    const reconciliationDisabled = !!assistantNativeAction || assistantReconcileBusy || chatLoadState !== "ready" || !assistantPresentationActive || !snapshot?.route;
    $("assistant-native-verify-outcome").disabled = reconciliationDisabled;
    const reconcileNote = uncertain?.kind === "send"
        ? "Delivery could not be confirmed. Your local draft stays saved until a verified outcome is available."
        : uncertain?.kind === "open"
            ? "Conversation navigation could not be confirmed. It will not be repeated."
            : uncertain?.kind === "remove-tool" ? "Tool removal could not be confirmed. Your local draft is safe. Removal will not be repeated." : "The last action could not be confirmed. It will not be repeated.";
    setText("assistant-native-reconcile-note", localizeUiText(reconcileNote) + (uncertain && snapshot?.eligibilityReason === "provider-approval-button" ? " " + localizeUiText("An approval is pending, but cannot be opened until the action outcome is verified.") : ""));
    setText("assistant-native-verify-outcome", assistantReconcileBusy ? "Checking action outcome…" : "Verify action outcome");
    positionAssistantMenu();
}
function sameAssistantMenu(menu) {
    return assistantMenuState === menu && assistantSelectedTab === menu.tabId && assistantPresentationActive;
}
function positionAssistantMenu() {
    const popup = $("assistant-native-menu"), menu = assistantMenuState, anchor = menu ? $(assistantMenuAnchors[menu.kind]) : null;
    if (!menu || !anchor || popup.hidden)
        return;
    if (menu.kind === "account") {
        // Account preferences have their own Settings-size window, never a
        // composer dropdown. Clear any previous anchor positioning.
        for (const property of ["width", "maxHeight", "left", "top", "bottom"])
            popup.style.removeProperty(property.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase()));
        return;
    }
    const rect = anchor.getBoundingClientRect(), space = 8;
    const width = Math.min(menu.kind === "history" ? 410 : menu.kind === "model" ? 326 : 288, Math.max(150, innerWidth - space * 2));
    popup.style.width = width + "px";
    const left = Math.max(space, Math.min(rect.left, innerWidth - width - space));
    const below = innerHeight - rect.bottom - space * 2, above = rect.top - space * 2;
    const opensUp = above > below;
    popup.style.maxHeight = Math.max(90, Math.min(405, opensUp ? above : below)) + "px";
    popup.style.left = left + "px";
    popup.style.top = opensUp ? "auto" : Math.max(space, rect.bottom + space) + "px";
    popup.style.bottom = opensUp ? Math.max(space, innerHeight - rect.top + space) + "px" : "auto";
}
function isCustomInstructionsItem(item) {
    return (item.id === "custom-instructions" && item.label === "Custom Instructions" || item.id === "voice-dictionary-add" && item.label === "Voice dictionary") && item.kind === "dialog" && item.control === "text" && !item.disabled;
}
function assistantTextInput(id = "instructions") { return $(id === "instructions" ? "assistant-native-account-text-value" : `assistant-native-account-text-${id}`); }
function assistantInstructionValues() { return Object.fromEntries(instructionFieldIds.map(id => [id, assistantTextInput(id).value])); }
function validAssistantInstructionFields(fields) {
    return Array.isArray(fields) && fields.length === 4 && instructionFieldIds.every(id => fields.filter(field => field?.id === id && field.label === instructionFieldLabels[id] &&
        typeof field.value === "string" && Number.isInteger(field.maxLength) && field.maxLength > 0 && field.maxLength <= 8192 && field.value.length <= field.maxLength && !field.value.includes("\0")).length === 1);
}
function assistantInstructionDraftValid(editor) {
    if (!editor.fields)
        return false;
    const values = assistantInstructionValues(), fields = editor.fields;
    return instructionFieldIds.every(id => values[id].length <= fields[id].maxLength && !values[id].includes("\0")) && instructionFieldIds.some(id => values[id] !== fields[id].original);
}
function clearAssistantAccountText(menu) {
    if (menu) {
        delete menu.editor;
        delete menu.privacy;
        delete menu.shortcut;
        delete menu.pluginTool;
    }
    $("assistant-native-account-shortcut-editor").hidden = true;
    $("assistant-native-account-shortcut-capture").value = "";
    $("assistant-native-account-privacy-confirmation").hidden = true;
    $("assistant-native-account-plugin-tool-confirmation").hidden = true;
    for (const id of instructionFieldIds) {
        const input = assistantTextInput(id);
        input.value = "";
        input.removeAttribute("maxlength");
    }
    $("assistant-native-account-text-profile").hidden = true;
    setText("assistant-native-account-text-label", "Custom Instructions");
    $("assistant-native-account-text-editor").hidden = true;
}
function updateAssistantAccountTextControls(menu) {
    const editor = menu.editor, input = assistantTextInput();
    for (const id of instructionFieldIds)
        assistantTextInput(id).readOnly = !!editor?.failed || menu.busy;
    $("assistant-native-account-text-profile").hidden = !editor?.fields;
    $("assistant-native-account-text-save").disabled = !editor || !!editor.failed || menu.busy || (editor.fields ? !assistantInstructionDraftValid(editor) : !input.value.trim() || input.value === editor.original || input.value.length > editor.maxLength);
    $("assistant-native-account-text-save").hidden = !!editor?.failed;
    setText("assistant-native-account-text-save", editor?.dictionary ? "Add word" : "Save");
    if (editor?.dictionary && (input.value !== input.value.trim() || /[\u0000-\u001f\u007f]/u.test(input.value)))
        $("assistant-native-account-text-save").disabled = true;
    $("assistant-native-account-text-cancel").disabled = menu.busy;
    setText("assistant-native-account-text-cancel", editor?.failed ? "Close" : "Cancel");
    $("assistant-native-account-text-count").textContent = editor ? String(input.value.length) + " / " + String(editor.maxLength) : "";
    for (const id of instructionFieldIds.slice(1)) {
        const field = editor?.fields?.[id];
        $(`assistant-native-account-text-${id}-count`).textContent = field ? String(assistantTextInput(id).value.length) + " / " + String(field.maxLength) : "";
    }
    $("assistant-native-account-text-clear-note").hidden = !editor || !!editor.fields || !!editor.failed || !!input.value.trim() || !editor.original.trim();
}
function freshAccountTextMenu(menu, oldToken) {
    return menu && typeof menu.token === "string" && !!menu.token && menu.token.length <= 256 && menu.token !== oldToken &&
        typeof menu.title === "string" && Array.isArray(menu.items) && menu.items.length <= 100 && menu.items.every(item => typeof item.id === "string" && typeof item.label === "string") ? menu : null;
}
async function recoverAssistantAccountText(menu, restoreFocus = true) {
    if (!sameAssistantMenu(menu) || menu.kind !== "account" || menu.busy)
        return false;
    menu.accountTextRecovery = true;
    menu.busy = true;
    delete menu.menu;
    renderAssistantMenu();
    renderAssistantPresentation();
    let receipt;
    try {
        receipt = await window.equinoxShell?.assistantNativeMenu?.({ tabId: menu.tabId, route: menu.route, kind: "account", operation: "recover" });
    }
    catch { /* A missing recovery receipt does not establish closure. */ }
    if (!sameAssistantMenu(menu))
        return false;
    menu.busy = false;
    if (receipt?.outcome === "confirmed" && !receipt.menu) {
        const notice = menu.accountRecoveryNotice;
        forgetAssistantMenu(restoreFocus, true);
        invalidateAssistantPresentation(true);
        if (notice) {
            assistantNativeNotice = notice;
            showToast(notice);
            renderAssistantPresentation();
        }
        return true;
    }
    menu.notice = "The settings could not be released. Retry recovery before continuing. No change will be repeated.";
    renderAssistantMenu(true);
    renderAssistantPresentation();
    return false;
}
async function invokeAssistantAccountText(menu, operation, restoreFocus = true, option) {
    const bridge = window.equinoxShell;
    if (!bridge?.assistantAccountText || !sameAssistantMenu(menu) || menu.kind !== "account" || menu.busy || menu.accountTextRecovery || menu.privacy || menu.shortcut || menu.pluginTool)
        return false;
    const editor = menu.editor, token = operation === "open" ? menu.menu?.token : editor?.token;
    const target = operation === "open" ? option : undefined;
    if (!token || operation === "open" && (editor || !target || !isCustomInstructionsItem(target) || !menu.menu?.items.some(item => item.id === target.id && isCustomInstructionsItem(item))))
        return false;
    if (operation !== "open" && (!editor || editor.failed))
        return false;
    const text = operation === "save" ? (editor?.fields ? assistantInstructionValues() : assistantTextInput().value) : undefined;
    if (operation === "save" && (editor?.fields ? !assistantInstructionDraftValid(editor) : typeof text !== "string" || !text.trim() || text === editor.original || text.length > editor.maxLength || text.includes("\0") || editor.dictionary && (text !== text.trim() || /[\u0000-\u001f\u007f]/u.test(text))))
        return false;
    menu.busy = true;
    menu.notice = "";
    delete menu.reasonCode;
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    // Bind the trusted gesture to its exact owner before rendering/focusing
    // controls or synchronizing a draft can enqueue other bridge operations.
    let pending;
    try {
        pending = bridge.assistantAccountText({ tabId: menu.tabId, route: menu.route, operation, token,
            ...(operation === "open" ? { id: target.id } : {}), ...(text !== undefined ? { text } : {}) });
    }
    catch { /* Never retry a lost save receipt. */ }
    renderAssistantMenu();
    renderAssistantPresentation();
    let receipt = { outcome: "uncertain" };
    try {
        if (pending)
            receipt = await pending;
    }
    catch { /* Never retry a lost save receipt. */ }
    if (!sameAssistantMenu(menu))
        return false;
    menu.busy = false;
    if (!receipt || typeof receipt !== "object")
        receipt = { outcome: "uncertain" };
    const observed = receipt.editor;
    if (receipt.outcome === "confirmed" && operation === "open" && observed && typeof observed.token === "string" && observed.token !== token && observed.token.length > 0 && observed.token.length <= 256 &&
        observed.label === target?.label && typeof observed.value === "string" && Number.isInteger(observed.maxLength) && observed.maxLength > 0 && observed.maxLength <= 8192 &&
        observed.value.length <= observed.maxLength && !observed.value.includes("\0")) {
        const fields = observed.fields;
        if (target?.id === "voice-dictionary-add" && (observed.label !== "Voice dictionary" || observed.value !== "" || observed.maxLength !== 100 || fields !== undefined))
            return recoverAssistantAccountText(menu, restoreFocus);
        if (fields !== undefined && (!validAssistantInstructionFields(fields) || fields.find(field => field.id === "instructions")?.value !== observed.value || fields.find(field => field.id === "instructions")?.maxLength !== observed.maxLength)) {
            menu.notice = "Custom instructions could not be opened.";
            return recoverAssistantAccountText(menu, restoreFocus);
        }
        menu.editor = { token: observed.token, maxLength: observed.maxLength, original: observed.value, ...(target?.id === "voice-dictionary-add" ? { dictionary: true } : {}), ...(fields ? { fields: Object.fromEntries(fields.map(field => [field.id, { original: field.value, maxLength: field.maxLength }])) } : {}) };
        delete menu.menu;
        const input = assistantTextInput();
        input.maxLength = observed.maxLength;
        input.value = observed.value;
        if (fields) {
            setText("assistant-native-account-text-label", "ChatGPT instructions");
            for (const field of fields) {
                const target = assistantTextInput(field.id);
                target.maxLength = field.maxLength;
                target.value = field.value;
            }
        }
        else
            setText("assistant-native-account-text-label", menu.editor.dictionary ? "Add a word or phrase" : "Custom Instructions");
        renderAssistantMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (receipt.outcome === "confirmed" && operation !== "open" && !observed) {
        const fresh = freshAccountTextMenu(receipt.menu, token);
        clearAssistantAccountText(menu);
        if (operation === "save")
            showToast(editor?.dictionary ? "Dictionary word added." : "Custom instructions saved.");
        if (fresh) {
            menu.menu = fresh;
            delete menu.failed;
            menu.notice = "";
            renderAssistantMenu(true);
            renderAssistantPresentation();
            return false;
        }
        forgetAssistantMenu(restoreFocus, true);
        invalidateAssistantPresentation(true);
        return true;
    }
    if (editor) {
        // Keep only the visible local draft for manual copying; no retry, no
        // provider pane, and no reusing a potentially consumed editor token.
        editor.failed = true;
        editor.original = "";
        editor.token = "";
        if (editor.fields)
            for (const id of instructionFieldIds)
                editor.fields[id].original = "";
        menu.notice = operation === "save" ? "The save could not be verified. No save was repeated. Copy your text if needed, then close and reopen settings to check the current value." : "The editor could not be closed normally. Close and reopen settings.";
        renderAssistantMenu(true);
        renderAssistantPresentation();
        return false;
    }
    // Opening may have happened even if its reply was lost. Release only
    // this exact hidden settings owner, and retain the recovery panel until
    // a confirmed receipt establishes that it is no longer active.
    const diagnostic = typeof receipt.reason === "string" && /^(?:instruction-(?:gate-[a-z0-9-]{1,80}|editor-stale|editor-unverified)|account-text-(?:user-activation-required|selection-changed(?:-(?:entry|lock|receipt)-[a-z-]{1,40})?|token-changed|unverified))$/u.test(receipt.reason) ? receipt.reason : "";
    const baseNotice = target?.id === "voice-dictionary-add" ? "The voice dictionary could not be opened." : "Custom instructions could not be opened.";
    const notice = diagnostic ? `${baseNotice} (${diagnostic})` : baseNotice;
    menu.notice = notice;
    const released = await recoverAssistantAccountText(menu, restoreFocus);
    if (released) {
        assistantNativeNotice = notice;
        showToast(assistantNativeNotice);
        renderAssistantPresentation();
    }
    return released;
}
function isAccountShortcutItem(item) {
    return /^(?:keyboard-catalog:\d+|voice-dictation-shortcut)$/u.test(item.id) && item.kind === "dialog" && item.control === "shortcut" && !item.disabled;
}
function shortcutDisplay(chord) { return [...(chord.metaKey ? ["Meta"] : []), ...(chord.ctrlKey ? ["Ctrl"] : []), ...(chord.altKey ? ["Alt"] : []), ...(chord.shiftKey ? ["Shift"] : []), chord.key === " " ? "Space" : chord.key].join(" + "); }
function capturedShortcut(event) {
    if (!event.isTrusted || event.isComposing || event.repeat)
        return null;
    const { key, code, altKey, ctrlKey, metaKey, shiftKey } = event;
    if (!(/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(key) || key === " " || /^(?:ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Backspace|Delete|Enter|Escape|Tab|Home|End|PageUp|PageDown|Insert|F(?:[1-9]|1[0-9]|2[0-4]))$/u.test(key)) ||
        !/^(?:Key[A-Z]|Digit[0-9]|Numpad[0-9]|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Backspace|Delete|Enter|Escape|Tab|Home|End|PageUp|PageDown|Insert|Space|F(?:[1-9]|1[0-9]|2[0-4])|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Backquote|Comma|Period|Slash|IntlBackslash|IntlRo|IntlYen|NumpadAdd|NumpadSubtract|NumpadMultiply|NumpadDivide|NumpadDecimal|NumpadEnter)$/u.test(code))
        return null;
    return { key, code, altKey, ctrlKey, metaKey, shiftKey };
}
function renderAssistantShortcut(menu) {
    const editor = menu.shortcut;
    if (!editor)
        return;
    $("assistant-native-account-shortcut-label").textContent = editor.label;
    $("assistant-native-account-shortcut-current").textContent = editor.current ?? localizeUiText("Not assigned");
    const input = $("assistant-native-account-shortcut-capture");
    input.value = editor.chord ? shortcutDisplay(editor.chord) : "";
    input.disabled = menu.busy || !!editor.failed;
    $("assistant-native-account-shortcut-apply").disabled = menu.busy || !!editor.failed || !editor.chord;
    $("assistant-native-account-shortcut-apply").hidden = !!editor.failed;
    $("assistant-native-account-shortcut-cancel").disabled = menu.busy;
    setText("assistant-native-account-shortcut-cancel", editor.failed ? "Close" : "Cancel");
}
async function invokeAssistantShortcut(menu, operation, option, restoreFocus = true) {
    const bridge = window.equinoxShell, editor = menu.shortcut, token = operation === "open" ? menu.menu?.token : editor?.token;
    if (!bridge?.assistantAccountShortcut || !sameAssistantMenu(menu) || menu.kind !== "account" || menu.busy || menu.editor || menu.privacy || menu.pluginTool || menu.accountTextRecovery || !token ||
        (operation === "open" ? !option || !isAccountShortcutItem(option) || !menu.menu?.items.some(item => item.id === option.id && isAccountShortcutItem(item)) : !editor || editor.failed || operation === "apply" && !editor.chord))
        return false;
    menu.busy = true;
    menu.notice = "";
    delete menu.reasonCode;
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    let pending;
    // Bind the trusted gesture before render/focus/draft synchronization,
    // just like the native text and permission confirmation paths.
    try {
        pending = bridge.assistantAccountShortcut({ tabId: menu.tabId, route: menu.route, operation, token, ...(operation === "open" ? { id: option.id } : {}), ...(operation === "apply" ? { chord: editor.chord } : {}) });
    }
    catch { /* Never replay a captured shortcut. */ }
    renderAssistantMenu();
    renderAssistantPresentation();
    let receipt = { outcome: "uncertain" };
    try {
        if (pending)
            receipt = await pending;
    }
    catch { /* Never replay a captured shortcut. */ }
    if (!sameAssistantMenu(menu))
        return false;
    menu.busy = false;
    const observed = receipt?.editor;
    if (receipt?.outcome === "confirmed" && operation === "open" && observed && typeof observed.token === "string" && observed.token !== token && observed.token.length > 0 && observed.token.length <= 256 && observed.label === option.label &&
        (observed.current === undefined || typeof observed.current === "string" && observed.current.length <= 256)) {
        menu.shortcut = { token: observed.token, label: observed.label, ...(observed.current ? { current: observed.current } : {}) };
        delete menu.menu;
        renderAssistantMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (receipt?.outcome === "confirmed" && operation !== "open" && !observed) {
        const fresh = freshAccountTextMenu(receipt.menu, token);
        clearAssistantAccountText(menu);
        if (operation === "apply")
            showToast("Keyboard shortcut updated.");
        if (fresh) {
            menu.menu = fresh;
            menu.notice = "";
            renderAssistantMenu(true);
            renderAssistantPresentation();
            return false;
        }
        forgetAssistantMenu(restoreFocus, true);
        invalidateAssistantPresentation(true);
        return true;
    }
    const diagnostic = typeof receipt.reason === "string" && receipt.reason.length <= 100 && /^(?:account-shortcut-|shortcut-)[a-z0-9:-]+$/u.test(receipt.reason) ? receipt.reason : "";
    if (editor) {
        editor.failed = true;
        editor.token = "";
        menu.notice = "The keyboard shortcut change could not be verified. No key was sent again." + (diagnostic ? ` (${diagnostic})` : "");
        renderAssistantMenu(true);
        renderAssistantPresentation();
        return false;
    }
    menu.accountRecoveryNotice = "The keyboard shortcut editor could not be opened." + (diagnostic ? ` (${diagnostic})` : "");
    return recoverAssistantAccountText(menu, restoreFocus);
}
function modelImprovementItem(item) {
    return item.id === "model-improvement" && item.label === "Improve the model for everyone" && item.kind === "choice" && item.control === "privacy-switch" && typeof item.selected === "boolean" && !item.disabled;
}
function pluginToolItem(item) {
    return item.kind === "choice" && !item.disabled && (/^plugin-tool:\d+$/u.test(item.id) && item.control === "plugin-tool-switch" && typeof item.selected === "boolean" || pluginPermissionLevel(item.id) !== null && item.control === "plugin-permission-choice" && item.selected === false);
}
function renderAssistantPluginTool(menu) {
    const confirmation = menu.pluginTool;
    if (!confirmation)
        return;
    $("assistant-native-account-plugin-tool-app").textContent = confirmation.app;
    $("assistant-native-account-plugin-tool-name").textContent = confirmation.tool;
    if (confirmation.kind === "permission") {
        setText("assistant-native-account-plugin-tool-from", pluginPermissionLabels[confirmation.from]);
        setText("assistant-native-account-plugin-tool-to", pluginPermissionLabels[confirmation.to]);
        setText("assistant-native-account-plugin-tool-consequence", "This makes permission requests more restrictive for this connected app. Other app permissions remain unchanged.");
        setText("assistant-native-account-plugin-tool-confirm", "Restrict permissions");
    }
    else {
        setText("assistant-native-account-plugin-tool-from", confirmation.from ? "On" : "Off");
        setText("assistant-native-account-plugin-tool-to", confirmation.to ? "On" : "Off");
        setText("assistant-native-account-plugin-tool-consequence", confirmation.to ?
            "This makes this tool available to ChatGPT through the connected app. Existing permissions and approvals still apply." :
            "This makes this tool unavailable to ChatGPT through the connected app. The app stays connected.");
        setText("assistant-native-account-plugin-tool-confirm", confirmation.to ? "Turn on" : "Turn off");
    }
    $("assistant-native-account-plugin-tool-confirm").disabled = menu.busy;
    $("assistant-native-account-plugin-tool-cancel").disabled = menu.busy;
}
async function invokeAssistantPluginTool(menu, operation, option, restoreFocus = true) {
    const bridge = window.equinoxShell, confirmation = menu.pluginTool, token = operation === "prepare" ? menu.menu?.token : confirmation?.token, app = menu.menu?.title;
    if (!bridge?.assistantAccountPluginTool || !sameAssistantMenu(menu) || menu.kind !== "account" || menu.busy || menu.editor || menu.privacy || menu.shortcut || menu.accountTextRecovery || !token ||
        (operation === "prepare" ? !app || !option || !pluginToolItem(option) || !menu.menu?.items.some(item => item.id === option.id && pluginToolItem(item)) : !confirmation))
        return false;
    menu.busy = true;
    menu.notice = "";
    delete menu.reasonCode;
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    let pending;
    try {
        pending = bridge.assistantAccountPluginTool({ tabId: menu.tabId, route: menu.route, operation, token, ...(operation === "prepare" ? { id: option.id } : {}) });
    }
    catch { /* Never repeat an uncertain consent action. */ }
    renderAssistantMenu();
    renderAssistantPresentation();
    let receipt = { outcome: "uncertain" };
    try {
        if (pending)
            receipt = await pending;
    }
    catch { /* Never repeat an uncertain consent action. */ }
    if (!sameAssistantMenu(menu))
        return false;
    menu.busy = false;
    const observed = receipt?.confirmation;
    if (receipt?.outcome === "confirmed" && operation === "prepare" && observed && typeof observed.token === "string" && observed.token !== token && observed.token.length > 0 && observed.token.length <= 256) {
        let next = null;
        if (observed.kind === "permission" && option?.control === "plugin-permission-choice" && app === observed.app + " · Permissions" && observed.tool === "Permissions") {
            const selected = menu.menu?.items.filter(item => pluginPermissionLevel(item.id) !== null && item.selected === true);
            const from = selected?.length === 1 ? pluginPermissionLevel(selected[0].id) : null, to = pluginPermissionLevel(option.id);
            if (from !== null && to !== null && observed.from === from && observed.to === to && narrowerPluginPermission(from, to))
                next = { kind: "permission", token: observed.token, app: observed.app, tool: "Permissions", from, to };
        }
        else if (observed.kind === undefined && observed.app === app && observed.tool === option.label && observed.from === option.selected && observed.to === !option.selected)
            next = { token: observed.token, app: observed.app, tool: observed.tool, from: observed.from, to: observed.to };
        if (next) {
            menu.pluginTool = next;
            delete menu.menu;
            renderAssistantMenu(true);
            renderAssistantPresentation();
            return false;
        }
    }
    if (receipt?.outcome === "confirmed" && operation !== "prepare" && !observed) {
        const fresh = freshAccountTextMenu(receipt.menu, token);
        const matching = fresh?.items.filter(item => confirmation?.kind === "permission" ? item.id === `plugin-permission:${confirmation.to}` && item.kind === "choice" && item.selected === true : /^plugin-tool:\d+$/u.test(item.id) && item.label === confirmation.tool && item.kind === "choice" && typeof item.selected === "boolean");
        if (operation === "cancel" || fresh?.title === (confirmation.kind === "permission" ? confirmation.app + " · Permissions" : confirmation.app) && matching?.length === 1 && matching[0].selected === (confirmation.kind === "permission" ? true : confirmation.to)) {
            clearAssistantAccountText(menu);
            if (operation === "confirm")
                showToast(confirmation?.kind === "permission" ? "Connected app permission updated." : "Connected app tool setting updated.");
            if (fresh) {
                menu.menu = fresh;
                menu.notice = "";
                renderAssistantMenu(true);
                renderAssistantPresentation();
                return false;
            }
            forgetAssistantMenu(restoreFocus, true);
            invalidateAssistantPresentation(true);
            return true;
        }
    }
    clearAssistantAccountText(menu);
    menu.accountRecoveryNotice = "The connected app tool setting could not be verified. No change was repeated.";
    return recoverAssistantAccountText(menu, restoreFocus);
}
function renderAssistantPrivacyConfirmation(menu) {
    const confirmation = menu.privacy;
    if (!confirmation)
        return;
    setText("assistant-native-account-privacy-from", confirmation.from ? "On" : "Off");
    setText("assistant-native-account-privacy-to", confirmation.to ? "On" : "Off");
    setText("assistant-native-account-privacy-consequence", confirmation.to ?
        "Turning this on allows eligible chats from your account to be used to improve models." : "Turning this off opts your account out of eligible chats being used to improve models.");
    setText("assistant-native-account-privacy-confirm", confirmation.to ? "Turn on" : "Turn off");
    $("assistant-native-account-privacy-confirm").disabled = menu.busy || !!menu.accountTextRecovery;
    $("assistant-native-account-privacy-cancel").disabled = menu.busy;
}
async function invokeAssistantAccountPrivacy(menu, operation, restoreFocus = true) {
    const bridge = window.equinoxShell;
    if (!bridge?.assistantAccountPrivacy || !sameAssistantMenu(menu) || menu.kind !== "account" || menu.busy || menu.editor || menu.accountTextRecovery)
        return false;
    const selected = operation === "prepare" ? menu.menu?.items.filter(modelImprovementItem) : undefined;
    const expected = selected?.length === 1 ? selected[0].selected : undefined;
    const before = menu.privacy, token = operation === "prepare" ? menu.menu?.token : before?.token;
    if (!token || operation === "prepare" && (before || typeof expected !== "boolean") || operation !== "prepare" && !before)
        return false;
    menu.busy = true;
    menu.notice = "";
    delete menu.reasonCode;
    renderAssistantMenu();
    renderAssistantPresentation();
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    let receipt = null;
    try {
        receipt = await bridge.assistantAccountPrivacy({ tabId: menu.tabId, route: menu.route, operation, token, ...(operation === "prepare" ? { id: "model-improvement" } : {}) });
    }
    catch { /* No replay of any lost confirmation receipt. */ }
    if (!sameAssistantMenu(menu))
        return false;
    menu.busy = false;
    const next = receipt?.confirmation;
    if (receipt?.outcome === "confirmed" && operation === "prepare" && next && typeof next.token === "string" && next.token.length > 0 && next.token.length <= 256 && next.token !== token &&
        next.label === "Improve the model for everyone" && next.from === expected && next.to === !expected) {
        menu.privacy = { token: next.token, label: "Improve the model for everyone", from: next.from, to: next.to };
        delete menu.menu;
        renderAssistantMenu(true);
        renderAssistantPresentation();
        return false;
    }
    if (receipt?.outcome === "confirmed" && operation !== "prepare" && !next) {
        const fresh = freshAccountTextMenu(receipt.menu, token);
        const row = fresh?.items.filter(modelImprovementItem);
        if (operation === "cancel" || fresh && row?.length === 1 && row[0].selected === before.to) {
            delete menu.privacy;
            if (operation === "confirm")
                showToast("Model improvement preference updated.");
            if (fresh) {
                menu.menu = fresh;
                menu.notice = "";
                renderAssistantMenu(true);
                renderAssistantPresentation();
                return false;
            }
            forgetAssistantMenu(restoreFocus, true);
            invalidateAssistantPresentation(true);
            return true;
        }
    }
    // Unknown prepare or confirm may have consumed its token. Release the
    // exact hidden settings view, never replay the consent change. A refused
    // release retains the recovery UI, with no confirm control remaining.
    delete menu.privacy;
    delete menu.menu;
    const notice = operation === "confirm" ? "The privacy preference change could not be verified. No change was repeated. Reopen settings to check the current value." : "The privacy confirmation could not be completed. Reopen settings to try again.";
    menu.notice = notice;
    menu.accountRecoveryNotice = notice;
    return recoverAssistantAccountText(menu, restoreFocus);
}
function validAssistantPetDraft(draft) {
    return !!draft && draft.name === draft.name.trim() && draft.name.length > 0 && draft.name.length <= 80 && !/[\u0000-\u001f\u007f]/u.test(draft.name) && draft.description.length <= 500 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(draft.description);
}
function assistantPetUploadMenu(menu) {
    return menu.kind === "account" && menu.menu?.title === "Upload a pet" && menu.menu.items.filter(item => item.id === "pet-file-pick" && item.kind === "choice").length === 1 && menu.menu.items.filter(item => item.id === "pet-upload-submit" && item.kind === "choice").length === 1;
}
function clearAssistantPetDraft(menu) {
    if (menu)
        delete menu.petDraft;
    $("assistant-native-pet-name").value = "";
    $("assistant-native-pet-description").value = "";
    $("assistant-native-pet-upload-fields").hidden = true;
}
function syncAssistantPetDraft() {
    const menu = assistantMenuState;
    if (!menu || !assistantPetUploadMenu(menu) || menu.busy)
        return;
    menu.petDraft = { name: $("assistant-native-pet-name").value, description: $("assistant-native-pet-description").value };
    const submit = $("assistant-native-menu-items").querySelector('[data-pet-upload-submit]');
    const item = menu.menu?.items.find(row => row.id === "pet-upload-submit");
    if (submit)
        submit.disabled = !item || item.disabled === true || !validAssistantPetDraft(menu.petDraft);
}
function renderAssistantMenu(focus = false, focusHistorySearch = false) {
    const popup = $("assistant-native-menu"), menu = assistantMenuState, account = menu?.kind === "account";
    const shell = document.querySelector(".app-shell");
    popup.hidden = !menu;
    popup.classList.toggle("is-account-settings", account);
    popup.classList.toggle("is-history-search", menu?.kind === "history");
    $("assistant-native-account-backdrop").hidden = !account;
    if (account) {
        popup.setAttribute("role", "dialog");
        popup.setAttribute("aria-modal", "true");
        if (shell && !shell.inert) {
            shell.inert = true;
            assistantAccountInertOwned = true;
        }
    }
    else {
        popup.removeAttribute("role");
        popup.removeAttribute("aria-modal");
        if (assistantAccountInertOwned && shell)
            shell.inert = false;
        assistantAccountInertOwned = false;
    }
    renderAssistantMenuDiagnostic("assistant-native-menu-diagnostic", menu?.reasonCode);
    if (!menu) {
        clearAssistantPetDraft();
        return;
    }
    const heading = $("assistant-native-menu-title"), items = $("assistant-native-menu-items"), status = $("assistant-native-menu-status"), categories = $("assistant-native-account-categories");
    const categoryHeading = $("assistant-native-account-category-title"), scrollHost = $("assistant-native-menu-main");
    const category = localizeUiText(menu.privacy ? "Confirm model improvement preference" : menu.editor ? menu.editor.dictionary ? "Voice dictionary" : "Custom Instructions" : menu.menu?.title || ({ model: "Choose model", effort: "Thinking options", files: "Files and tools", account: "Account settings", history: "All history and search" }[menu.kind]));
    const sameCategory = categoryHeading.textContent === category;
    const previousScroll = sameCategory ? scrollHost.scrollTop : 0;
    heading.textContent = account ? localizeUiText("Account settings") : category;
    $("assistant-native-account-caption-detail").hidden = !account;
    categoryHeading.hidden = !account;
    categoryHeading.textContent = account ? category : "";
    items.setAttribute("role", account ? "group" : "menu");
    items.setAttribute("aria-labelledby", account ? "assistant-native-account-category-title" : "assistant-native-menu-title");
    status.textContent = localizeUiText(menu.busy ? "Loading options…" : menu.notice);
    status.hidden = !status.textContent;
    popup.setAttribute("aria-busy", String(menu.busy));
    $("assistant-native-menu-close").disabled = menu.busy;
    const tokenlessFailure = menu.failed === true && !menu.menu?.token && !account;
    const accountRecovery = account && menu.accountTextRecovery === true;
    $("assistant-native-menu-recovery-controls").hidden = !tokenlessFailure && !accountRecovery;
    setText("assistant-native-menu-recover", accountRecovery ? "Retry recovery" : "Recover menu");
    $("assistant-native-menu-reopen").hidden = accountRecovery;
    $("assistant-native-menu-dismiss").hidden = accountRecovery;
    $("assistant-native-menu-recover").disabled = menu.busy;
    $("assistant-native-menu-reopen").disabled = menu.busy;
    $("assistant-native-menu-dismiss").disabled = menu.busy;
    const history = menu.kind === "history", search = $("assistant-native-history-query");
    $("assistant-native-history-form").hidden = !history;
    search.disabled = !history || menu.busy || !menu.menu?.token;
    $("assistant-native-history-submit").disabled = search.disabled;
    if (history && search.value !== (menu.query ?? ""))
        search.value = menu.query ?? "";
    $("assistant-native-history-empty").hidden = !history || menu.busy || !menu.queried || !menu.menu || menu.menu.items.length > 0;
    const petUpload = assistantPetUploadMenu(menu);
    if (petUpload) {
        menu.petDraft ??= { name: "", description: "" };
        const name = $("assistant-native-pet-name"), description = $("assistant-native-pet-description");
        if (name.value !== menu.petDraft.name)
            name.value = menu.petDraft.name;
        if (description.value !== menu.petDraft.description)
            description.value = menu.petDraft.description;
        name.disabled = description.disabled = menu.busy;
        $("assistant-native-pet-upload-fields").hidden = false;
    }
    else
        clearAssistantPetDraft(menu);
    const textEditor = $("assistant-native-account-text-editor");
    textEditor.hidden = !menu.editor;
    const privacyPanel = $("assistant-native-account-privacy-confirmation");
    privacyPanel.hidden = !menu.privacy;
    const shortcutPanel = $("assistant-native-account-shortcut-editor");
    shortcutPanel.hidden = !menu.shortcut;
    const pluginToolPanel = $("assistant-native-account-plugin-tool-confirmation");
    pluginToolPanel.hidden = !menu.pluginTool;
    items.hidden = !!menu.editor || !!menu.privacy || !!menu.shortcut || !!menu.pluginTool;
    if (menu.pluginTool) {
        categories.replaceChildren();
        categories.hidden = true;
        items.replaceChildren();
        $("assistant-native-account-empty").hidden = true;
        $("assistant-native-account-partial").hidden = true;
        renderAssistantPluginTool(menu);
        positionAssistantMenu();
        if (menu.busy)
            popup.focus();
        else if (focus)
            requestAnimationFrame(() => { if (sameAssistantMenu(menu) && menu.pluginTool)
                $("assistant-native-account-plugin-tool-cancel").focus(); });
        return;
    }
    if (menu.shortcut) {
        categories.replaceChildren();
        categories.hidden = true;
        items.replaceChildren();
        $("assistant-native-account-empty").hidden = true;
        $("assistant-native-account-partial").hidden = true;
        renderAssistantShortcut(menu);
        positionAssistantMenu();
        if (menu.busy)
            popup.focus();
        else if (focus)
            requestAnimationFrame(() => { if (sameAssistantMenu(menu) && menu.shortcut)
                $(menu.shortcut.failed ? "assistant-native-account-shortcut-cancel" : "assistant-native-account-shortcut-capture").focus(); });
        return;
    }
    if (menu.privacy) {
        categories.replaceChildren();
        categories.hidden = true;
        items.replaceChildren();
        $("assistant-native-account-empty").hidden = true;
        $("assistant-native-account-partial").hidden = true;
        renderAssistantPrivacyConfirmation(menu);
        positionAssistantMenu();
        if (menu.busy)
            popup.focus();
        else if (focus)
            requestAnimationFrame(() => { if (sameAssistantMenu(menu) && menu.privacy)
                $("assistant-native-account-privacy-cancel").focus(); });
        return;
    }
    if (menu.editor) {
        categories.replaceChildren();
        categories.hidden = true;
        items.replaceChildren();
        $("assistant-native-account-empty").hidden = true;
        $("assistant-native-account-partial").hidden = true;
        updateAssistantAccountTextControls(menu);
        positionAssistantMenu();
        if (menu.busy)
            popup.focus();
        else if (focus)
            requestAnimationFrame(() => { if (sameAssistantMenu(menu))
                assistantTextInput().focus(); });
        return;
    }
    const rows = [], navigation = [];
    function buildOption(option, categoryRow) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "assistant-native-menu-item";
        const privacySwitch = account && !categoryRow && modelImprovementItem(option) && !!window.equinoxShell?.assistantAccountPrivacy;
        const pluginSwitch = account && !categoryRow && pluginToolItem(option) && !!window.equinoxShell?.assistantAccountPluginTool;
        const accountSwitch = account && !categoryRow && (option.control === "switch" && typeof option.selected === "boolean" || privacySwitch || pluginSwitch && option.control === "plugin-tool-switch");
        if (account) {
            if (categoryRow)
                button.classList.add("assistant-native-account-category");
            if (accountSwitch) {
                button.classList.add("assistant-native-account-switch");
                button.setAttribute("role", "switch");
                button.setAttribute("aria-checked", String(option.selected));
            }
            else if (option.selected !== undefined)
                button.setAttribute(categoryRow ? "aria-current" : "aria-pressed", String(option.selected));
            if (option.selected === true)
                button.classList.add("is-selected");
        }
        else {
            button.setAttribute("role", option.selected === undefined ? "menuitem" : "menuitemradio");
            if (option.selected !== undefined)
                button.setAttribute("aria-checked", String(option.selected));
            button.tabIndex = -1;
        }
        const accountText = account && isCustomInstructionsItem(option) && !!window.equinoxShell?.assistantAccountText;
        const accountShortcut = account && isAccountShortcutItem(option) && !!window.equinoxShell?.assistantAccountShortcut;
        const attachmentOption = isAssistantAttachmentOption(menu, option);
        button.disabled = menu.busy || option.disabled === true || option.kind === "dialog" && !accountText && !attachmentOption && !accountShortcut || option.control === "privacy-switch" && !privacySwitch || (option.control === "plugin-tool-switch" || option.control === "plugin-permission-choice") && !pluginSwitch;
        if (petUpload && option.id === "pet-upload-submit") {
            button.dataset.petUploadSubmit = "";
            button.disabled = button.disabled || !validAssistantPetDraft(menu.petDraft);
        }
        const content = document.createElement("span");
        content.className = "assistant-native-menu-content";
        const label = document.createElement("strong");
        label.textContent = localizeUiText(attachmentOption ? "Add files to ChatGPT" : option.label);
        content.append(label);
        if (attachmentOption) {
            const detail = document.createElement("small");
            detail.textContent = localizeUiText("Choose local files to upload to ChatGPT.");
            content.append(detail);
        }
        else if (!accountText && (option.detail || option.kind === "dialog")) {
            const detail = document.createElement("small");
            detail.textContent = option.detail ? localizeUiText(option.detail) : localizeUiText("Not available in Assistant yet.");
            content.append(detail);
        }
        const mark = document.createElement("span");
        mark.className = "assistant-native-menu-mark";
        mark.setAttribute("aria-hidden", "true");
        mark.textContent = accountSwitch ? "" : option.selected ? "✓" : option.kind === "submenu" || accountText || accountShortcut ? "›" : "";
        if (accountSwitch) {
            mark.classList.add("assistant-native-switch-track");
            const knob = document.createElement("span");
            knob.className = "assistant-native-switch-thumb";
            mark.append(knob);
        }
        button.append(content, mark);
        button.addEventListener("click", event => {
            if (attachmentOption) {
                if (event.isTrusted)
                    void invokeAssistantAttachment("pick", undefined, menu, option.id);
                return;
            }
            if (privacySwitch) {
                if (event.isTrusted)
                    void invokeAssistantAccountPrivacy(menu, "prepare");
                return;
            }
            if (pluginSwitch) {
                if (event.isTrusted)
                    void invokeAssistantPluginTool(menu, "prepare", option);
                return;
            }
            if (accountText) {
                if (event.isTrusted)
                    void invokeAssistantAccountText(menu, "open", true, option);
                return;
            }
            if (accountShortcut) {
                if (event.isTrusted)
                    void invokeAssistantShortcut(menu, "open", option);
                return;
            }
            if (!account || event.isTrusted)
                void invokeAssistantMenu(menu, "select", option.id);
        });
        return button;
    }
    for (const option of menu.menu?.items ?? []) {
        // A settings dropdown is also a submenu, but belongs in the content
        // area. Only the provider category identities and Back are navigation.
        const categoryRow = account && option.kind === "submenu" && (option.id === "back" || /^category:\d+$/u.test(option.id));
        (categoryRow ? navigation : rows).push(buildOption(option, categoryRow));
    }
    categories.replaceChildren(...navigation);
    categories.hidden = !navigation.length;
    items.replaceChildren(...rows);
    $("assistant-native-account-empty").hidden = !account || menu.busy || !!menu.notice || !navigation.length || !!rows.length;
    // Do not infer missing settings merely from a compact category. Report
    // only a positive adapter omission or a declared unsupported row.
    const incomplete = account && !!menu.menu && (menu.menu.partial === true || menu.menu.items.some(option => option.kind === "dialog" && (!isCustomInstructionsItem(option) || !window.equinoxShell?.assistantAccountText)));
    $("assistant-native-account-partial").hidden = !incomplete;
    if (account)
        scrollHost.scrollTop = previousScroll;
    positionAssistantMenu();
    if (account && menu.busy)
        popup.focus();
    else if (focus)
        requestAnimationFrame(() => {
            if (!sameAssistantMenu(menu))
                return;
            if (account) {
                const first = popup.querySelector('button.is-selected:not(:disabled)') || categories.querySelector("button:not(:disabled)") || items.querySelector("button:not(:disabled)") || $("assistant-native-menu-close");
                first.focus();
            }
            else if (history && focusHistorySearch && !search.disabled)
                search.focus();
            else
                (items.querySelector('button[aria-checked="true"]:not(:disabled)') || items.querySelector("button:not(:disabled)") || (history && !search.disabled ? search : $("assistant-native-menu-close"))).focus();
        });
}
function forgetAssistantMenu(restoreFocus = false, verifiedClosed = false) {
    const old = assistantMenuState;
    if (old) {
        if (verifiedClosed)
            clearAssistantMenuRecovery(old);
        else
            rememberAssistantMenuRecovery(old);
    }
    clearAssistantAccountText(old);
    clearAssistantPetDraft(old);
    assistantMenuState = null;
    renderAssistantMenu();
    renderAssistantPresentation();
    if (restoreFocus && old)
        $(assistantMenuAnchors[old.kind]).focus();
    scheduleAssistantPresentation(0);
}
async function invokeAssistantMenu(menu, operation, id, restoreFocus = true, query) {
    const bridge = window.equinoxShell;
    if (!bridge?.assistantNativeMenu || !sameAssistantMenu(menu) || menu.busy || menu.editor || menu.privacy || menu.shortcut)
        return false;
    const token = menu.menu?.token;
    if (operation !== "open" && operation !== "recover" && !token)
        return false;
    if (operation === "recover" && menu.kind === "account")
        return false;
    if (operation === "select" && !menu.menu?.items.some(item => item.id === id && !item.disabled && item.kind !== "dialog" && item.control !== "privacy-switch"))
        return false;
    const petSubmit = operation === "select" && id === "pet-upload-submit";
    if (petSubmit && (!assistantPetUploadMenu(menu) || !validAssistantPetDraft(menu.petDraft)))
        return false;
    if (operation === "query") {
        if (menu.kind !== "history" || typeof query !== "string" || query.length > 160 || query.includes("\0") || hasAssistantTabDraft(menu.tabId))
            return false;
        menu.query = query;
    }
    if (menu.kind === "account" && operation === "select" && menu.menu?.title === assistantSendKeyField && typeof id === "string" && /^option:\d+$/u.test(id))
        assistantSendKeyPreference = null;
    menu.busy = true;
    menu.notice = "";
    delete menu.reasonCode;
    // Initiate the request while the real human gesture still owns it, before
    // local rerender/focus can invalidate transient activation or owner state.
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    let result = { outcome: "uncertain" };
    try {
        const pending = bridge.assistantNativeMenu({ tabId: menu.tabId, route: menu.route, kind: menu.kind, operation, ...(token && operation !== "open" ? { token } : {}), ...(id ? { id } : {}), ...(operation === "query" && query !== undefined ? { query } : {}), ...(petSubmit ? { petDraft: { ...menu.petDraft } } : {}) });
        renderAssistantMenu();
        renderAssistantPresentation();
        result = await pending;
    }
    catch { /* A lost response is not permission to repeat the action. */ }
    if (!sameAssistantMenu(menu))
        return false;
    menu.busy = false;
    if (result.outcome === "confirmed" && !result.menu) {
        const attachmentPending = assistantAttachmentPending.get(menu.tabId);
        if (operation === "recover" && menu.kind === "files" && attachmentPending?.operation === "pick" && attachmentPending.uncertain && attachmentPending.route === menu.route)
            attachmentPending.recovered = true;
        assistantNativeNotice = "";
        assistantLastMenuDiagnostic = null;
        forgetAssistantMenu(restoreFocus, true);
        invalidateAssistantPresentation(true);
        return true;
    }
    const fresh = result.menu && typeof result.menu.token === "string" && !!result.menu.token && result.menu.token.length <= 256 &&
        result.menu.token !== token && typeof result.menu.title === "string" && Array.isArray(result.menu.items) && result.menu.items.length <= 100 &&
        result.menu.items.every(item => typeof item.id === "string" && typeof item.label === "string") ? result.menu : null;
    const confirmed = result.outcome === "confirmed" && !!fresh;
    if (confirmed) {
        if (menu.kind === "account") {
            const observed = observedAssistantSendKey(fresh);
            if (observed) {
                assistantSendKeyPreference = observed.mode;
            }
        }
        menu.menu = fresh;
        delete menu.failed;
        delete menu.reasonCode;
        assistantNativeNotice = "";
        assistantLastMenuDiagnostic = null;
        clearAssistantMenuRecovery(menu);
        if (operation === "query")
            menu.queried = true;
        renderAssistantMenu(true, operation === "open");
        renderAssistantPresentation();
        return false;
    }
    // A failed result must never restore the consumed token, but an
    // independently re-observed fresh receipt may identify the actual open
    // options. The user can inspect those options or close that exact menu.
    if (fresh)
        menu.menu = fresh;
    else
        delete menu.menu;
    menu.failed = true;
    const code = assistantMenuReasonCode(result.reason);
    menu.reasonCode = code;
    assistantLastMenuDiagnostic = { tabId: menu.tabId, route: menu.route, kind: menu.kind, code };
    menu.notice = result.outcome === "uncertain" || result.outcome === "confirmed" ? "The option could not be confirmed. Check the current selection before trying again." : "These options are not available in Assistant yet.";
    if (menu.kind === "account" && !fresh) {
        assistantNativeNotice = menu.notice;
        forgetAssistantMenu(restoreFocus, true);
        invalidateAssistantPresentation(true);
        showToast(menu.notice);
        return false;
    }
    if (!fresh)
        rememberAssistantMenuRecovery(menu);
    renderAssistantMenu(true);
    renderAssistantPresentation();
    return false;
}
async function dismissAssistantMenu(restoreFocus = true) {
    const menu = assistantMenuState;
    if (!menu)
        return true;
    if (menu.busy)
        return false;
    if (menu.accountTextRecovery)
        return recoverAssistantAccountText(menu, restoreFocus);
    if (menu.pluginTool) {
        const closed = await invokeAssistantPluginTool(menu, "cancel", undefined, restoreFocus);
        if (closed)
            return true;
        if (menu.pluginTool || menu.accountTextRecovery)
            return false;
        return dismissAssistantMenu(restoreFocus);
    }
    if (menu.privacy) {
        const closed = await invokeAssistantAccountPrivacy(menu, "cancel", restoreFocus);
        if (closed)
            return true;
        if (menu.privacy || menu.accountTextRecovery)
            return false;
        return dismissAssistantMenu(restoreFocus);
    }
    if (menu.shortcut) {
        if (menu.shortcut.failed)
            return recoverAssistantAccountText(menu, restoreFocus);
        const closed = await invokeAssistantShortcut(menu, "cancel", undefined, restoreFocus);
        if (closed)
            return true;
        if (menu.shortcut)
            return false;
        return dismissAssistantMenu(restoreFocus);
    }
    if (menu.editor) {
        if (menu.editor.failed)
            return recoverAssistantAccountText(menu, restoreFocus);
        const closed = await invokeAssistantAccountText(menu, "cancel", restoreFocus);
        if (closed)
            return true;
        if (menu.editor)
            return false;
        return dismissAssistantMenu(restoreFocus);
    }
    if (!menu.menu) {
        if (menu.kind === "account") {
            forgetAssistantMenu(restoreFocus, true);
            invalidateAssistantPresentation(true);
            return true;
        }
        return invokeAssistantMenu(menu, "recover", undefined, restoreFocus);
    }
    return invokeAssistantMenu(menu, "close", undefined, restoreFocus);
}
async function openAssistantMenu(kind) {
    if (assistantAuxiliaryBlocksTab(assistantSelectedTab) || projectOperationBlocked(assistantSelectedTab) || attachmentBlocksTab(assistantSelectedTab) || assistantNativeAction || assistantProviderOpen || assistantRequiredReview || assistantUncertain.has(assistantSelectedTab ?? ""))
        return;
    if (assistantMenuState?.kind === kind) {
        await dismissAssistantMenu();
        return;
    }
    if (assistantMenuState && !await dismissAssistantMenu(false))
        return;
    const value = assistantPresentationSnapshot ?? assistantDisplaySnapshot;
    if (!value?.snapshot.route || value.tabId !== assistantSelectedTab || !window.equinoxShell?.assistantNativeMenu)
        return;
    if (value.snapshot.sidebar?.projectPage && (kind === "model" || kind === "effort" || kind === "files"))
        return;
    if (kind !== "account" && assistantExternalDraftTabs.has(value.tabId))
        return;
    if (kind === "history" && hasAssistantTabDraft(value.tabId)) {
        assistantNativeNotice = "Finish this draft or start a new tab before switching chats.";
        renderAssistantPresentation();
        return;
    }
    saveAssistantDraft();
    assistantMenuState = { tabId: value.tabId, route: value.snapshot.route, kind, busy: false, notice: "", ...(kind === "history" ? { query: "" } : {}) };
    renderAssistantMenu(true);
    await invokeAssistantMenu(assistantMenuState, "open");
}
function closeAssistantRequiredReview() {
    if (assistantUncertain.has(assistantSelectedTab ?? "") || assistantNativeAction || assistantReconcileBusy)
        return;
    assistantRequiredReview = null;
    assistantProviderOpen = false;
    assistantProviderReason = "";
    invalidateAssistantPresentation(true);
    syncEmbeddedChatLayout();
}
function assistantContextTarget(statusId) {
    const value = assistantPresentationSnapshot;
    if (assistantAuxiliaryBlocksTab(assistantSelectedTab) || !value || !assistantReadySnapshot(value.snapshot) || !value.snapshot.route || value.tabId !== assistantSelectedTab || assistantNativeAction || assistantMenuState || assistantProviderOpen || assistantUncertain.has(value.tabId)) {
        setText(statusId, "The selected conversation is not ready for context.");
        return null;
    }
    saveAssistantDraft();
    return { tabId: value.tabId, route: value.snapshot.route };
}
function appendNativeAssistantContext(result, expected) {
    const key = assistantDraftKey(expected.tabId, expected.route), fresh = assistantPresentationSnapshot;
    if (!result || result.tabId !== expected.tabId || result.route !== expected.route || typeof result.text !== "string" || !result.text.trim() || result.text.includes("\0") ||
        assistantSelectedTab !== expected.tabId || fresh?.tabId !== expected.tabId || fresh.snapshot.route !== expected.route ||
        !assistantReadySnapshot(fresh.snapshot) || assistantUncertain.has(expected.tabId) || assistantProviderOpen || assistantNativeAction || assistantMenuState || assistantVisibleDraftKey !== key)
        return false;
    saveAssistantDraft();
    const previous = assistantDrafts.get(key) ?? "", separator = previous && !previous.endsWith("\n\n") ? "\n\n" : "", combined = previous + separator + result.text;
    if (combined.length > 12000)
        throw new Error("The selected context would exceed the 12,000-character draft limit.");
    assistantDrafts.set(key, combined);
    syncAssistantDraftPresence(expected.tabId);
    $("assistant-native-input").value = combined;
    resizeAssistantInput();
    renderAssistantPresentation();
    return true;
}
function invalidateAssistantPresentation(keepDisplay = false) {
    ++assistantPresentationEpoch;
    assistantPresentationSnapshot = null;
    if (!keepDisplay) {
        assistantDisplaySnapshot = null;
        assistantAwaitingRefresh = "";
        setAssistantDraftKey(null);
    }
    renderAssistantPresentation();
    scheduleAssistantPresentation(0);
}
function acceptAssistantPresentation(result, readinessOnly = false) {
    if (result.snapshot.ephemeral === true)
        rememberAssistantEphemeral(result.tabId);
    if (assistantEphemeralTabs.has(result.tabId) && result.snapshot.ephemeral !== true)
        return;
    if (assistantSidebarRowRefusal && (assistantSidebarRowRefusal.tabId !== result.tabId || result.snapshot.route !== null && assistantSidebarRowRefusal.route !== result.snapshot.route))
        assistantSidebarRowRefusal = null;
    const before = assistantPresentationSnapshot ?? assistantDisplaySnapshot;
    assistantPresentationSnapshot = result;
    const snap = result.snapshot, code = snap.eligibilityReason;
    if (snap.modeRestricted) {
        assistantDisplaySnapshot = null;
        assistantProviderOpen = false;
        assistantRequiredReview = null;
        assistantHistoryLoad = null;
        assistantHistoryNotice = null;
        setAssistantDraftKey(null);
    }
    reconcileSidebarProject(result);
    reconcileAssistantHistory(result);
    const projectDiagnostic = assistantProjectDiagnostics.get(result.tabId);
    if (projectDiagnostic && !projectOperationBlocked(result.tabId) && snap.route !== null && snap.route !== projectDiagnostic.route)
        assistantProjectDiagnostics.delete(result.tabId);
    if (assistantAttachmentReceiptView?.tabId === result.tabId)
        assistantAttachmentReceiptView = null;
    const attachment = verifiedAssistantAttachment(snap.attachment), ownedAttachment = attachment?.route === snap.route ? attachment : null;
    if (snap.attachment && !ownedAttachment)
        assistantAttachmentPresence.add(result.tabId);
    else
        reconcileAttachmentObservation(result.tabId, ownedAttachment, snap.route, assistantReadySnapshot(snap));
    if (ownedAttachment) {
        assistantExternalDraftTabs.delete(result.tabId);
        assistantMenuRecoveryTargets.delete(result.tabId);
    }
    else if (snap.reason === "provider-draft" || code === "provider-draft-text" || code === "provider-attachment")
        assistantExternalDraftTabs.add(result.tabId);
    else if (assistantReadySnapshot(snap))
        assistantExternalDraftTabs.delete(result.tabId);
    if (!readinessOnly) {
        assistantProviderDetail = snap.status === "provider" && snap.route && code && /^[a-z0-9_-]{1,80}$/u.test(code) ? { tabId: result.tabId, route: snap.route, code } : null;
    }
    else if (assistantProviderDetail && (assistantProviderDetail.tabId !== result.tabId || assistantProviderDetail.route !== snap.route))
        assistantProviderDetail = null;
    if (result.snapshot.route !== null && result.tabId === assistantSelectedTab)
        setAssistantDraftKey(assistantDraftKey(result.tabId, result.snapshot.route));
    if (snap.reason === "sign-in") {
        assistantDisplaySnapshot = null;
        assistantSendKeyPreference = null;
        if (assistantMenuState?.editor || assistantMenuState?.privacy)
            forgetAssistantMenu(false, true);
    }
    const providerIdentity = snap.userName ?? snap.user?.name ?? null;
    // A changed projected label can invalidate a preference; matching labels
    // never establish account identity or enable cross-session reuse.
    const previousIdentity = before?.snapshot.userName ?? before?.snapshot.user?.name ?? null;
    if (previousIdentity && providerIdentity && previousIdentity !== providerIdentity)
        assistantSendKeyPreference = null;
    const recovery = assistantMenuRecoveryTargets.get(result.tabId);
    const pendingPick = assistantAttachmentPending.get(result.tabId);
    if (recovery && !(pendingPick?.operation === "pick" && pendingPick.uncertain && !pendingPick.recovered) && ((snap.route !== null && snap.route !== recovery.route) || assistantReadySnapshot(snap))) {
        assistantMenuRecoveryTargets.delete(result.tabId);
        if (assistantNativeNotice === "A menu needs recovery before conversation actions can continue.")
            assistantNativeNotice = "";
    }
    if (result.tabId === assistantSelectedTab && assistantDisplayableSnapshot(result.snapshot)) {
        assistantDisplaySnapshot = result;
        assistantHydratedTabs.add(result.tabId);
        assistantHydrationDeadlines.delete(result.tabId);
        if (assistantInitialHydration?.tabId === result.tabId)
            assistantInitialHydration = null;
        assistantAwaitingRefresh = "";
    }
    else if (!assistantDisplaySnapshot || result.tabId !== assistantDisplaySnapshot.tabId || result.snapshot.route === null || result.snapshot.route !== assistantDisplaySnapshot.snapshot.route ||
        // A fresh, non-readiness provider observation without recognized rows
        // must not keep a now-unverified historical display.
        (!readinessOnly && snap.status === "provider")) {
        assistantDisplaySnapshot = null;
        if (result.snapshot.route === null)
            setAssistantDraftKey(null);
    }
}
function rememberAssistantEphemeral(id) {
    if (assistantEphemeralTabs.has(id))
        return;
    assistantEphemeralTabs.add(id);
    if (assistantSelectedTab !== id)
        return;
    ++assistantPresentationEpoch;
    assistantPresentationSnapshot = null;
    assistantDisplaySnapshot = null;
    assistantHistoryLoad = null;
    assistantHistoryNotice = null;
    assistantSidebarRowRefusal = null;
    assistantAttachmentReceiptView = null;
    assistantProviderDetail = null;
    assistantProviderOpen = false;
    assistantRequiredReview = null;
    assistantProviderReason = "";
    assistantNativeNotice = "";
    assistantAwaitingRefresh = "";
    assistantProviderDraftKey = null;
    if (assistantWorkspaceDialog?.tabId === id)
        assistantWorkspaceDialog.dialog.close();
    if (assistantMenuState?.tabId === id)
        forgetAssistantMenu(false, true);
    if (assistantSidebarRowMenu?.tabId === id)
        forgetSidebarRowMenu(false);
    if (assistantTranscriptAction?.tabId === id)
        forgetAssistantTranscriptAction();
    assistantMenuRecoveryTargets.delete(id);
    assistantUncertain.delete(id);
    assistantProjectPending.delete(id);
    assistantProjectDiagnostics.delete(id);
    assistantExternalDraftTabs.delete(id);
    assistantAttachmentPresence.delete(id);
    assistantAttachmentPending.delete(id);
    assistantAttachmentAcknowledged.delete(id);
    assistantAttachmentTerminalSeen.delete(id);
    setAssistantDraftKey(null);
    $("assistant-native-search").value = "";
    renderAssistantPresentation();
    syncEmbeddedChatLayout();
    scheduleAssistantPresentation(0);
}
function observeAssistantTabSelection(value) {
    const changed = assistantSelectedTab !== value.activeId;
    if (changed) {
        saveAssistantDraft();
        assistantVisibleDraftKey = null;
        $("assistant-native-input").value = "";
    }
    const wanted = new Set(value.tabs.map(tab => tab.id));
    for (const id of assistantEphemeralTabs)
        if (!wanted.has(id)) {
            assistantEphemeralTabs.delete(id);
            temporaryPending.delete(id);
            temporaryDrafts.delete(id);
        }
    for (const tab of value.tabs)
        if (tab.ephemeral === true)
            rememberAssistantEphemeral(tab.id);
    for (const key of assistantDrafts.keys()) {
        const [tabId] = JSON.parse(key);
        if (!wanted.has(tabId))
            assistantDrafts.delete(key);
    }
    for (const tabId of assistantUncertain.keys())
        if (!wanted.has(tabId))
            assistantUncertain.delete(tabId);
    for (const tabId of assistantProjectPending.keys())
        if (!wanted.has(tabId))
            assistantProjectPending.delete(tabId);
    for (const tabId of assistantProjectDiagnostics.keys())
        if (!wanted.has(tabId))
            assistantProjectDiagnostics.delete(tabId);
    for (const tabId of assistantExternalDraftTabs)
        if (!wanted.has(tabId))
            assistantExternalDraftTabs.delete(tabId);
    for (const tabId of assistantAttachmentPresence)
        if (!wanted.has(tabId))
            assistantAttachmentPresence.delete(tabId);
    for (const map of [assistantAttachmentPending, assistantAttachmentAcknowledged, assistantAttachmentTerminalSeen])
        for (const tabId of map.keys())
            if (!wanted.has(tabId))
                map.delete(tabId);
    for (const tabId of assistantMenuRecoveryTargets.keys())
        if (!wanted.has(tabId))
            assistantMenuRecoveryTargets.delete(tabId);
    if (assistantLastMenuDiagnostic && !wanted.has(assistantLastMenuDiagnostic.tabId))
        assistantLastMenuDiagnostic = null;
    for (const tabId of assistantDraftPresence.keys())
        if (!wanted.has(tabId))
            assistantDraftPresence.delete(tabId);
    for (const tabId of assistantHydratedTabs)
        if (!wanted.has(tabId))
            assistantHydratedTabs.delete(tabId);
    for (const tabId of assistantHydrationDeadlines.keys())
        if (!wanted.has(tabId))
            assistantHydrationDeadlines.delete(tabId);
    const selected = value.tabs.find(tab => tab.id === value.activeId);
    // New ordinary tabs may briefly have an uncommitted about:blank document.
    // Wait only once for first hydration, never during worker or user-requested
    // provider interaction, and never indefinitely across selection changes.
    if (changed)
        assistantInitialHydration = null;
    if (selected && !selected.worker && !assistantHydratedTabs.has(selected.id)) {
        const until = assistantHydrationDeadlines.get(selected.id) ?? Date.now() + 7000;
        assistantHydrationDeadlines.set(selected.id, until);
        assistantInitialHydration = until > Date.now() ? { tabId: selected.id, until } : null;
    }
    else if (selected?.worker && assistantInitialHydration?.tabId === selected.id)
        assistantInitialHydration = null;
    if (assistantTranscriptAction && !wanted.has(assistantTranscriptAction.tabId))
        forgetAssistantTranscriptAction();
    if (!changed)
        return;
    if (assistantTranscriptAction)
        forgetAssistantTranscriptAction();
    assistantSelectedTab = value.activeId;
    assistantSidebarRowRefusal = null;
    assistantHistoryLoad = null;
    assistantHistoryNotice = null;
    assistantAttachmentReceiptView = null;
    lastEmbeddedLayout = "";
    if (assistantMenuState)
        forgetAssistantMenu();
    if (assistantSidebarRowMenu)
        forgetSidebarRowMenu(false);
    assistantDraftPanelOpen = false;
    assistantAwaitingRefresh = "";
    if (assistantSelectedTab)
        assistantDraftPresence.delete(assistantSelectedTab);
    assistantProviderOpen = false;
    assistantRequiredReview = null;
    assistantProviderReason = "";
    assistantProviderDetail = null;
    assistantNativeNotice = "";
    assistantProviderDraftKey = null;
    $("assistant-native-search").value = "";
    $("assistant-native-layout").classList.remove("is-sidebar-open");
    updateAssistantSidebarToggle();
    invalidateAssistantPresentation();
    syncEmbeddedChatLayout();
}
function scheduleAssistantPresentation(delay) {
    clearTimeout(assistantPresentationTimer);
    if (!assistantPresentationActive || assistantPresentationDisposed || assistantNativeAction || assistantWorkspaceDialog)
        return;
    assistantPresentationTimer = setTimeout(() => void pollAssistantPresentation(), delay);
}
function deferInitialProviderPane(result) {
    const snap = result.snapshot, grace = assistantInitialHydration;
    if (assistantProviderOpen || assistantUncertain.has(result.tabId) || !grace || grace.tabId !== result.tabId || Date.now() >= grace.until || snap.route !== null)
        return false;
    // Explicit sign-in, provider drafts, genuine controls/approvals and other
    // required states are never suppressed. Only the uncommitted null-route
    // bootstrap can be mistaken for a real provider route.
    return snap.reason === "provider-route" || snap.reason === "provider-hydrating" || snap.reason === "about-blank";
}
function sidebarMenuBlocksPresentationPoll() {
    const menu = assistantSidebarRowMenu;
    return !!menu && !(menu.uncertain && !menu.busy && (menu.project === true && menu.projectReviewPolling === true && !!menu.projectReview || menu.projectCreate === true && menu.createReviewPolling === true && menu.createExpected !== undefined));
}
function projectMenuReviewPositive(menu, result) {
    const snap = result.snapshot, review = menu.projectReview;
    if (!review || menu.tabId !== result.tabId || !assistantReadySnapshot(snap) || !snap.sidebar || snap.projectMenu || snap.projectSources)
        return false;
    const page = verifiedProjectPage(snap), source = currentSidebarProject(menu.id, snap);
    if (review.action === "home")
        return page?.id === menu.id && page.title === review.expected;
    if (review.action === "rename")
        return (snap.route === menu.route || page?.id === menu.id) &&
            (source?.title === review.expected || page?.id === menu.id && page.title === review.expected);
    return snap.route === menu.route && source?.title === review.expected && snap.sidebar.groups.some(group => group.kind === (review.action === "pin" ? "pinned" : "projects") && group.items.some(item => item.kind === "project" && item.id === menu.id && item.title === review.expected && item.actionable !== false));
}
async function pollAssistantPresentation() {
    const bridge = window.equinoxShell;
    if (!assistantPresentationActive || assistantPresentationDisposed || assistantNativeAction || assistantWorkspaceDialog || !bridge?.assistantPresentation)
        return;
    if (assistantMenuState || sidebarMenuBlocksPresentationPoll() || assistantReconcileBusy || assistantTranscriptAction && (assistantTranscriptAction.busy || !assistantTranscriptAction.needsMeta && !!assistantTranscriptAction.token))
        return;
    if (assistantPresentationBusy) {
        scheduleAssistantPresentation(150);
        return;
    }
    assistantPresentationBusy = true;
    const revision = assistantPresentationEpoch;
    let delay = 2_500;
    try {
        // Interactive provider panes need only readiness polling, not a heavy
        // full transcript projection on every provider DOM change.
        const result = await bridge.assistantPresentation(true, assistantProviderOpen);
        if (result && assistantEphemeralTabs.has(result.tabId) && result.snapshot.ephemeral !== true)
            return;
        if (!assistantPresentationActive || assistantPresentationDisposed || assistantNativeAction || assistantWorkspaceDialog || assistantMenuState || sidebarMenuBlocksPresentationPoll() || assistantTranscriptAction && (assistantTranscriptAction.busy || !assistantTranscriptAction.needsMeta && !!assistantTranscriptAction.token) || revision !== assistantPresentationEpoch)
            return;
        if (!result || !result.tabId || !result.snapshot) {
            assistantPresentationSnapshot = null;
            assistantAwaitingRefresh = assistantDisplaySnapshot ? "Reconnecting…" : "";
            delay = 700;
            return;
        }
        if (assistantSelectedTab && assistantSelectedTab !== result.tabId) {
            delay = 500;
            return;
        }
        if (!assistantSelectedTab && result.snapshot.route === null && result.snapshot.reason === "provider-route") {
            // Tab inventory may arrive after the very first projection. Allow a
            // brief null-route grace until its ordinary/worker identity is known.
            assistantInitialHydration = { tabId: result.tabId, until: Date.now() + 1000 };
        }
        assistantSelectedTab = result.tabId;
        if (restoreAssistantTranscriptAction(result)) {
            assistantPresentationSnapshot = result;
            renderAssistantPresentation();
            return;
        }
        const creating = assistantSidebarRowMenu?.projectCreate === true && assistantSidebarRowMenu.createReviewPolling ? assistantSidebarRowMenu : null;
        const observedCreate = result.snapshot.projectCreate;
        if (creating) {
            if (observedCreate && observedCreate.route === creating.route && creating.tabId === result.tabId) {
                creating.createReviewPolling = false;
                assistantPresentationSnapshot = result;
                renderSidebarRowMenu(true);
                renderAssistantPresentation();
                return;
            }
            // Do not assert creation via a visible title alone. Keep the local name
            // and enable explicit observational terminal recovery on the exact new
            // candidate route; only its backend receipt establishes creation.
            assistantPresentationSnapshot = result;
            if (assistantDisplaySnapshot?.snapshot.route && result.snapshot.route && assistantDisplaySnapshot.snapshot.route !== result.snapshot.route)
                assistantDisplaySnapshot = null;
            creating.notice = createdProjectReviewRoute(creating, result.snapshot) ? "A new project is visible. Recover the verified creation result." : "Project creation could not be verified. No request was repeated.";
            renderSidebarRowMenu();
            renderAssistantPresentation();
            delay = 700;
            return;
        }
        if (observedCreate && observedCreate.route === result.snapshot.route) {
            const anchor = document.querySelector('[data-workspace-id="new-project"]') ?? $("assistant-native-sidebar");
            assistantPresentationSnapshot = result;
            assistantSidebarRowMenu = { tabId: result.tabId, route: observedCreate.route, id: "project:create", title: localizeUiText("New project"), anchor, busy: false, uncertain: true, notice: "Recover the project creation form before continuing.", projectCreate: true };
            renderSidebarRowMenu(true);
            renderAssistantPresentation();
            return;
        }
        const reviewing = assistantSidebarRowMenu?.projectReviewPolling && assistantSidebarRowMenu.project === true ? assistantSidebarRowMenu : null;
        if (reviewing) {
            const observed = result.snapshot.projectMenu;
            if (observed && observed.route === reviewing.route && observed.id === reviewing.id && result.tabId === reviewing.tabId) {
                // Existing exact menu still owns the operation; retain the local
                // rename text and let the human explicitly recover that session.
                reviewing.projectReviewPolling = false;
                assistantPresentationSnapshot = result;
                renderSidebarRowMenu(true);
                renderAssistantPresentation();
                return;
            }
            if (projectMenuReviewPositive(reviewing, result)) {
                forgetSidebarRowMenu(false);
                assistantNativeNotice = "Project action verified.";
            }
            else {
                assistantPresentationSnapshot = result;
                if (assistantDisplaySnapshot?.snapshot.route && result.snapshot.route && assistantDisplaySnapshot.snapshot.route !== result.snapshot.route)
                    assistantDisplaySnapshot = null;
                reviewing.notice = "The project action could not be verified. No action will be repeated. Close this tab if verification remains unavailable.";
                renderSidebarRowMenu();
                renderAssistantPresentation();
                delay = 700;
                return;
            }
        }
        const restoredSources = result.snapshot.projectSources;
        if (restoredSources && restoredSources.route === result.snapshot.route && typeof restoredSources.id === "string" && /^project:g-p-[a-f0-9]{32}$/u.test(restoredSources.id)) {
            assistantPresentationSnapshot = result;
            const upload = verifiedProjectSourceUpload(restoredSources.upload, restoredSources);
            const priorPage = verifiedProjectPage(assistantDisplaySnapshot?.tabId === result.tabId ? assistantDisplaySnapshot.snapshot : undefined);
            assistantSidebarRowMenu = { tabId: result.tabId, route: restoredSources.route, id: restoredSources.id, title: localizeUiText("Add source"), anchor: $("assistant-native-project-add-source"), busy: false, uncertain: upload?.state !== "staged", notice: upload?.state === "staged" ? "" : upload?.state === "uploading" || upload?.state === "uncertain" ? "Files may have been uploaded; the result is unverified. No upload will be repeated." : "Recover the source menu before continuing.", projectSources: true,
                ...(upload ? { sourceUpload: upload, sourceUploadAttempted: upload.state === "uploading" || upload.state === "uncertain" } : {}), ...(priorPage?.id === restoredSources.id ? { sourceProjectTitle: priorPage.title } : {}) };
            renderSidebarRowMenu(true);
            renderAssistantPresentation();
            return;
        }
        const projectMenu = result.snapshot.projectMenu;
        if (projectMenu && projectMenu.route === result.snapshot.route && typeof projectMenu.id === "string" && /^project:g-p-[a-f0-9]{32}$/u.test(projectMenu.id)) {
            const owner = assistantDisplaySnapshot?.tabId === result.tabId ? currentSidebarProject(projectMenu.id, assistantDisplaySnapshot.snapshot) : null;
            const anchor = Array.from(document.querySelectorAll(".assistant-native-project-overflow, #assistant-native-project-home-overflow")).find(node => node.dataset.projectId === projectMenu.id) ?? $("assistant-native-sidebar");
            assistantPresentationSnapshot = result;
            assistantSidebarRowMenu = { tabId: result.tabId, route: projectMenu.route, id: projectMenu.id, title: owner?.title ?? localizeUiText("Project actions"), anchor, busy: false, uncertain: true, notice: "Recover the project menu before continuing.", project: true, ...(owner ? { projectTitleKnown: true } : {}) };
            renderSidebarRowMenu(true);
            renderAssistantPresentation();
            return;
        }
        const restored = result.sidebarAction;
        if (restored && restored.route === result.snapshot.route && ["group:projects-options", "group:recent-options"].includes(restored.id)) {
            const anchor = Array.from(document.querySelectorAll(".assistant-native-group-options")).find(node => node.dataset.optionsId === restored.id) ?? $("assistant-native-sidebar");
            assistantPresentationSnapshot = result;
            assistantSidebarRowMenu = { tabId: result.tabId, route: restored.route, id: restored.id, title: localizeUiText(restored.id === "group:projects-options" ? "Project sidebar options" : "Chat sidebar options"), anchor, busy: false, uncertain: true, notice: "Recover the sidebar options before continuing.", sectionOptions: true };
            renderSidebarRowMenu(true);
            renderAssistantPresentation();
            return;
        }
        if (restored && restored.route === result.snapshot.route && typeof restored.id === "string" && /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}$/u.test(restored.id)) {
            const old = assistantDisplaySnapshot?.tabId === result.tabId ? assistantDisplaySnapshot.snapshot.conversations.find(row => row.id === restored.id) : undefined;
            const anchor = Array.from(document.querySelectorAll(".assistant-native-row-overflow")).find(node => node.dataset.conversationId === restored.id) ?? $("assistant-native-sidebar");
            assistantPresentationSnapshot = result;
            assistantSidebarRowMenu = { tabId: result.tabId, route: restored.route, id: restored.id, title: old?.title ?? localizeUiText("Conversation actions"), anchor, busy: false, uncertain: true, notice: "Recover the conversation menu before continuing." };
            renderSidebarRowMenu(true);
            renderAssistantPresentation();
            return;
        }
        acceptAssistantPresentation(result, assistantProviderOpen);
        const snap = result.snapshot;
        if (snap.reason === "action_uncertain" && !assistantUncertain.has(result.tabId) && !projectOperationBlocked(result.tabId)) {
            assistantUncertain.set(result.tabId, { tabId: result.tabId, key: null, kind: "unknown" });
        }
        const deferPane = snap.status === "provider" && deferInitialProviderPane(result);
        const uncertain = assistantUncertain.has(result.tabId), reason = snap.reason || "";
        const mustReview = !uncertain && !attachmentBlocksTab(result.tabId) && reason === "active-interactive" && snap.eligibilityReason === "provider-approval-button";
        if (mustReview && !assistantProviderOpen && !deferPane) {
            // A genuine provider review is not a settings surface; nevertheless
            // remote user interaction there invalidates our signed-in preference.
            assistantSendKeyPreference = null;
            assistantRequiredReview = "approval";
            assistantProviderOpen = true;
            assistantProviderReason = "Complete the required approval before continuing.";
            $("assistant-native-layout").classList.remove("is-sidebar-open");
        }
        else if (assistantProviderOpen && !uncertain && snap.returnReady) {
            // Security review finished. The ordinary workspace is not a manual
            // fallback mode; resume its own projection automatically.
            assistantRequiredReview = null;
            assistantProviderOpen = false;
            assistantProviderReason = "";
            assistantPresentationSnapshot = null;
        }
        if (snap.status === "loading" && assistantDisplaySnapshot && !assistantAwaitingRefresh)
            assistantAwaitingRefresh = "Refreshing conversation…";
        delay = snap.working || snap.status === "loading" || deferPane ? 500 : assistantProviderOpen ? 1000 : 2500;
    }
    catch {
        if (revision === assistantPresentationEpoch) {
            assistantPresentationSnapshot = null;
            assistantAwaitingRefresh = assistantDisplaySnapshot ? "Reconnecting…" : "";
            delay = 2500;
        }
    }
    finally {
        assistantPresentationBusy = false;
        if (assistantPresentationActive && !assistantPresentationDisposed) {
            if (revision === assistantPresentationEpoch && !assistantNativeAction) {
                renderAssistantPresentation();
                syncEmbeddedChatLayout();
            }
            scheduleAssistantPresentation(revision === assistantPresentationEpoch ? delay : 0);
        }
    }
}
function syncAssistantPresentation() {
    const active = assistantPresentationEligible();
    if (active === assistantPresentationActive)
        return;
    assistantPresentationActive = active;
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    saveAssistantDraft();
    assistantPresentationSnapshot = null;
    if (!assistantDisplaySnapshot)
        setAssistantDraftKey(null);
    if (!active) {
        if (assistantTranscriptAction && !assistantTranscriptAction.busy) {
            assistantTranscriptAction.uncertain = true;
            assistantTranscriptAction.needsMeta = true;
            assistantTranscriptAction.notice = "Recover the message controls before continuing.";
        }
        if (assistantSidebarRowMenu) {
            assistantSidebarRowMenu = null;
            renderSidebarRowMenu();
        }
        if (assistantMenuState)
            forgetAssistantMenu();
        void window.equinoxShell?.assistantPresentation?.(false).catch(() => { });
        renderNativeTurnBudget(null);
    }
    else {
        void window.equinoxShell?.getChatIdentity?.().then(identity => { assistantAgentIdentity = identity; renderAssistantPresentation(); }).catch(() => { });
        scheduleAssistantPresentation(0);
    }
    renderAssistantPresentation();
}
function disposeAssistantPresentation() {
    assistantPresentationDisposed = true;
    assistantHistoryLoad = null;
    assistantHistoryNotice = null;
    assistantSidebarRowMenu = null;
    renderSidebarRowMenu();
    forgetAssistantTranscriptAction();
    assistantPresentationActive = false;
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    void window.equinoxShell?.assistantPresentation?.(false).catch(() => { });
    assistantSendKeyPreference = null;
    assistantDrafts.clear();
    assistantUncertain.clear();
    assistantProjectPending.clear();
    assistantProjectDiagnostics.clear();
    assistantExternalDraftTabs.clear();
    assistantAttachmentPresence.clear();
    assistantAttachmentPending.clear();
    assistantAttachmentAcknowledged.clear();
    assistantAttachmentTerminalSeen.clear();
    assistantAttachmentReceiptView = null;
    assistantMenuRecoveryTargets.clear();
    assistantLastMenuDiagnostic = null;
    // A destroyed renderer has no remaining local draft. Clear only the
    // presence bits owned by this presentation, not any provider composer.
    for (const tabId of assistantDraftPresence.keys())
        syncAssistantDraftPresence(tabId);
    assistantDraftPresence.clear();
    clearAssistantAccountText(assistantMenuState);
    assistantPresentationSnapshot = null;
    assistantDisplaySnapshot = null;
    assistantMenuState = null;
    document.removeEventListener("visibilitychange", syncEmbeddedChatLayout);
}
async function actAssistantPresentation(kind, id) {
    const bridge = window.equinoxShell, value = assistantPresentationSnapshot, snapshot = value?.snapshot;
    if (assistantAuxiliaryBlocksTab(assistantSelectedTab) || projectOperationBlocked(assistantSelectedTab) || attachmentBlocksTab(assistantSelectedTab) || !bridge?.assistantPresentationAct || !value || !assistantReadySnapshot(snapshot) || !assistantPresentationEligible() || assistantProviderOpen || assistantNativeAction || assistantMenuState || assistantUncertain.has(value.tabId))
        return;
    const token = snapshot.token;
    const key = currentAssistantDraftKey(), text = kind === "send" ? $("assistant-native-input").value : undefined;
    let action;
    if (kind === "send") {
        const page = snapshot.sidebar?.projectPage;
        if (page && !page.canCompose || !snapshot.canSend || snapshot.toolLabel && !snapshot.toolOwned || snapshot.working || !text?.trim() || text.length > 12000)
            return;
        action = { kind, token, text, ...(page ? { projectId: page.id } : {}) };
    }
    else if (kind === "stop") {
        if (!snapshot.canStop)
            return;
        action = { kind, token };
    }
    else if (kind === "remove-tool") {
        const mode = snapshot.toolMode;
        if (snapshot.toolRemovable !== true || snapshot.working || !(mode === "web-search" || mode === "image"))
            return;
        action = { kind, token, mode };
    }
    else {
        if (currentAssistantDraft().trim() || !id || !snapshot.conversations.some(item => item.id === id && !item.active))
            return;
        action = { kind, token, id };
    }
    saveAssistantDraft();
    const pending = { tabId: value.tabId, key, kind, actionToken: token, ...(text !== undefined ? { text } : {}) };
    assistantNativeAction = pending;
    assistantNativeNotice = "";
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    renderAssistantPresentation();
    let outcome = "uncertain";
    try {
        const receipt = await bridge.assistantPresentationAct({ tabId: value.tabId, action });
        if (receipt && (receipt.outcome === "confirmed" || receipt.outcome === "refused"))
            outcome = receipt.outcome;
    }
    catch { /* A lost reply after dispatch is uncertain, never retry it. */ }
    finally {
        if (outcome === "confirmed" && kind === "send" && key && assistantDrafts.get(key) === text) {
            assistantDrafts.delete(key);
            syncAssistantDraftPresence(value.tabId);
            if (assistantVisibleDraftKey === key) {
                $("assistant-native-input").value = "";
                resizeAssistantInput();
            }
        }
        if (outcome === "uncertain")
            assistantUncertain.set(value.tabId, pending);
        if (outcome === "confirmed" && kind === "remove-tool" && assistantSelectedTab === value.tabId)
            assistantNativeNotice = "Selected tool removed.";
        if (outcome === "refused" && assistantSelectedTab === value.tabId)
            assistantNativeNotice = "The action was not submitted. Review your conversation and try again.";
        if (kind === "open" && assistantSelectedTab === value.tabId && outcome !== "uncertain")
            closeCompactAssistantSidebar();
        assistantNativeAction = null;
        const retain = assistantSelectedTab === value.tabId && kind !== "open" && assistantDisplaySnapshot?.snapshot.route === snapshot.route;
        if (retain && outcome === "confirmed")
            assistantAwaitingRefresh = kind === "send" ? "Confirming conversation…" : "Refreshing conversation…";
        invalidateAssistantPresentation(retain);
        syncEmbeddedChatLayout();
    }
}
async function reconcileAssistantAction() {
    const tabId = assistantSelectedTab, value = assistantPresentationSnapshot, bridge = window.equinoxShell;
    if (!bridge?.assistantPresentationReconcile || !tabId || value?.tabId !== tabId || !value.snapshot.route ||
        !assistantPresentationEligible() || assistantProviderOpen || assistantNativeAction || assistantReconcileBusy || assistantMenuState || chatLoadState !== "ready")
        return;
    const pending = assistantUncertain.get(tabId);
    if (!pending)
        return;
    const route = value.snapshot.route;
    assistantReconcileBusy = true;
    assistantNativeNotice = "";
    renderAssistantPresentation();
    ++assistantPresentationEpoch;
    clearTimeout(assistantPresentationTimer);
    try {
        const result = await bridge.assistantPresentationReconcile({ tabId, route, decision: "verify", ...(pending.actionToken ? { actionToken: pending.actionToken } : {}) });
        if (assistantSelectedTab !== tabId || assistantUncertain.get(tabId) !== pending)
            return;
        if (!result || !["sent", "not-sent", "stopped", "opened", "tool-removed", "refused"].includes(result.outcome)) {
            assistantNativeNotice = "The outcome is still unverified. Your draft remains saved and no action was repeated.";
            return;
        }
        if (result.outcome === "sent" && pending.kind === "send" && pending.key && assistantDrafts.get(pending.key) === pending.text) {
            assistantDrafts.delete(pending.key);
            syncAssistantDraftPresence(tabId);
            if (assistantVisibleDraftKey === pending.key)
                $("assistant-native-input").value = "";
        }
        assistantUncertain.delete(tabId);
        // Only a positive local shell receipt releases quarantine. No old
        // request is replayed and a retained draft is never submitted here.
        assistantNativeNotice = result.outcome === "sent" ? "Message delivery verified." : result.outcome === "not-sent" ? "The message was not submitted. Your local draft remains saved." :
            result.outcome === "stopped" ? "The response is no longer running." : result.outcome === "opened" ? "Conversation navigation verified." : result.outcome === "tool-removed" ? "Selected tool removed." : "The action was not submitted.";
    }
    catch {
        if (assistantSelectedTab === tabId)
            assistantNativeNotice = "The outcome is still unverified. Your draft remains saved and no action was repeated.";
    }
    finally {
        assistantReconcileBusy = false;
        invalidateAssistantPresentation(true);
    }
}
function discardAssistantDraftInProvider() {
    const tabId = assistantSelectedTab, key = assistantProviderDraftKey;
    if (!tabId || !key || !assistantDraftPanelOpen || assistantUncertain.has(tabId) || !assistantDrafts.has(key) || JSON.parse(key)[0] !== tabId)
        return;
    if (!window.confirm(localizeUiText("Discard this saved Assistant draft?")))
        return;
    assistantDrafts.delete(key);
    if (assistantVisibleDraftKey === key) {
        $("assistant-native-input").value = "";
        resizeAssistantInput();
    }
    syncAssistantDraftPresence(tabId);
    renderAssistantPresentation();
}
function assistantCompactSidebar() {
    return $("assistant-presentation").clientWidth <= 760;
}
function updateAssistantSidebarToggle() {
    const toggle = $("assistant-native-sidebar-toggle"), layout = $("assistant-native-layout");
    const visible = assistantCompactSidebar() ? layout.classList.contains("is-sidebar-open") : !layout.classList.contains("is-sidebar-collapsed");
    const caption = localizeUiText(visible ? "Hide conversations" : "Show conversations");
    toggle.setAttribute("aria-expanded", String(visible));
    toggle.setAttribute("aria-label", caption);
    toggle.title = caption;
}
function closeCompactAssistantSidebar() {
    const layout = $("assistant-native-layout");
    if (layout.classList.contains("is-sidebar-open")) {
        layout.classList.remove("is-sidebar-open");
        updateAssistantSidebarToggle();
        if (assistantCompactSidebar())
            $("assistant-native-sidebar-toggle").focus();
    }
}
function bindAssistantPresentation() {
    const input = $("assistant-native-input");
    const toggle = $("assistant-native-sidebar-toggle"), layout = $("assistant-native-layout");
    toggle.addEventListener("click", () => {
        if (assistantCompactSidebar()) {
            const open = layout.classList.toggle("is-sidebar-open");
            if (open)
                $("assistant-native-search").focus();
        }
        else
            layout.classList.toggle("is-sidebar-collapsed");
        updateAssistantSidebarToggle();
    });
    input.addEventListener("input", () => {
        assistantNativeNotice = "";
        saveAssistantDraft();
        resizeAssistantInput();
        const snap = assistantPresentationSnapshot?.snapshot;
        $("assistant-native-send").disabled = input.disabled || (attachmentBlocksTab(assistantSelectedTab) ? !assistantAttachmentCanSend(currentAssistantAttachment(true), input.value) : !snap?.canSend || Boolean(snap.toolLabel && !snap.toolOwned) || !input.value.trim());
        const unownedTool = Boolean(snap?.toolLabel && !snap.toolOwned);
        $("assistant-native-notice").hidden = !unownedTool;
        if (unownedTool)
            setText("assistant-native-notice", "Confirm the selected tool in Files and tools before sending.");
        renderAssistantSendShortcut(input);
        renderAssistantSidebar(assistantDisplaySnapshot?.snapshot ?? snap);
    });
    input.addEventListener("keydown", event => {
        if (assistantKeySends(event, currentAssistantSendKeyMode(), input.value, assistantMacShortcut())) {
            event.preventDefault();
            if (!event.repeat && !$("assistant-native-send").disabled && !$("assistant-native-send").hidden)
                void sendAssistantComposer(event);
        }
    });
    $("assistant-native-send").addEventListener("click", event => {
        if (!attachmentBlocksTab(assistantSelectedTab))
            return;
        event.preventDefault();
        if (!event.isTrusted || $("assistant-native-send").disabled || $("assistant-native-send").hidden)
            return;
        void sendAssistantComposer(event);
    });
    for (const [id, operation] of [["assistant-native-work-test-prepare", "prepare"], ["assistant-native-work-test-inspect", "inspect"], ["assistant-native-work-test-submit", "submit"], ["assistant-native-work-test-observe", "observe"], ["assistant-native-work-test-close", "close"]])
        $(id).addEventListener("click", event => { if (event.isTrusted)
            void invokeFactoryWorkTest(operation); });
    $("assistant-native-temporary-form").addEventListener("submit", event => event.preventDefault());
    $("assistant-native-temporary-send").addEventListener("click", event => { if (event.isTrusted)
        void sendTemporaryComposer(); });
    $("assistant-native-temporary-input").addEventListener("input", () => renderAssistantPresentation());
    $("assistant-native-temporary-input").addEventListener("keydown", event => { if (event.isTrusted && !event.isComposing && !event.repeat && event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void sendTemporaryComposer();
    } });
    $("assistant-native-form").addEventListener("submit", event => {
        event.preventDefault();
        if (!attachmentBlocksTab(assistantSelectedTab))
            void sendAssistantComposer(event);
    });
    $("assistant-native-stop").addEventListener("click", () => void actAssistantPresentation("stop"));
    $("assistant-native-remove-tool").addEventListener("click", () => void actAssistantPresentation("remove-tool"));
    $("assistant-native-attachment-check").addEventListener("click", () => invalidateAssistantPresentation(true));
    $("assistant-native-attachment-ack").addEventListener("click", event => { if (event.isTrusted)
        void invokeAssistantAttachment("acknowledge"); });
    $("assistant-native-project-add-source").addEventListener("click", event => {
        const button = $("assistant-native-project-add-source"), id = button.dataset.projectId;
        if (event.isTrusted && id && !button.disabled)
            void openAssistantProjectSources(id, button);
    });
    $("assistant-native-project-home-overflow").addEventListener("click", event => {
        const button = $("assistant-native-project-home-overflow"), id = button.dataset.projectId;
        if (event.isTrusted && id && !button.disabled)
            void openAssistantProjectMenu(id, button);
    });
    for (const [id, tabId] of [["assistant-project-tab-chats", "project-tab:chats"], ["assistant-project-tab-sources", "project-tab:sources"]]) {
        $(id).addEventListener("click", event => { if (event.isTrusted)
            void invokeAssistantSidebarProject(tabId, "select"); });
        $(id).addEventListener("keydown", event => {
            if (!event.isTrusted || event.isComposing)
                return;
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
                return;
            const other = $(event.key === "Home" ? "assistant-project-tab-chats" : event.key === "End" ? "assistant-project-tab-sources" : id === "assistant-project-tab-chats" ? "assistant-project-tab-sources" : "assistant-project-tab-chats");
            if (other.disabled || other.hidden)
                return;
            event.preventDefault();
            other.focus();
        });
    }
    $("assistant-native-search").addEventListener("input", () => renderAssistantSidebar(assistantDisplaySnapshot?.snapshot ?? assistantPresentationSnapshot?.snapshot));
    $("assistant-native-new").addEventListener("click", () => $("assistant-tab-new").click());
    $("assistant-native-sign-in").addEventListener("click", async () => {
        const value = assistantPresentationSnapshot, bridge = window.equinoxShell;
        if (attachmentBlocksTab(assistantSelectedTab) || assistantSignInBusy || !bridge?.assistantSignIn || value?.snapshot.reason !== "sign-in" || value.tabId !== assistantSelectedTab)
            return;
        assistantSendKeyPreference = null;
        assistantSignInBusy = true;
        renderAssistantPresentation();
        try {
            if (!await bridge.assistantSignIn({ tabId: value.tabId }))
                assistantNativeNotice = "Sign-in could not be opened.";
        }
        catch {
            assistantNativeNotice = "Sign-in could not be opened.";
        }
        finally {
            assistantSignInBusy = false;
            invalidateAssistantPresentation(true);
        }
    });
    $("assistant-native-retry").addEventListener("click", () => {
        if (attachmentBlocksTab(assistantSelectedTab))
            return;
        if (chatLoadState === "offline" || chatLoadState === "failed")
            void window.equinoxShell?.retryEmbeddedChat().catch(() => renderChatLoadState("failed"));
        else
            invalidateAssistantPresentation();
    });
    for (const [kind, id] of Object.entries(assistantMenuAnchors))
        $(id).addEventListener("click", () => void openAssistantMenu(kind));
    $("assistant-native-menu-close").addEventListener("click", () => void dismissAssistantMenu());
    for (const id of instructionFieldIds)
        assistantTextInput(id).addEventListener("input", () => { const menu = assistantMenuState; if (menu?.editor)
            updateAssistantAccountTextControls(menu); });
    $("assistant-native-account-shortcut-capture").addEventListener("keydown", event => {
        const menu = assistantMenuState;
        if (!menu?.shortcut || menu.busy || menu.shortcut.failed || !event.isTrusted)
            return;
        event.preventDefault();
        event.stopPropagation();
        const chord = capturedShortcut(event);
        if (chord) {
            menu.shortcut.chord = chord;
            renderAssistantShortcut(menu);
            $("assistant-native-account-shortcut-apply").focus();
        }
    });
    $("assistant-native-account-shortcut-apply").addEventListener("click", event => { const menu = assistantMenuState; if (event.isTrusted && menu?.shortcut)
        void invokeAssistantShortcut(menu, "apply"); });
    $("assistant-native-account-shortcut-cancel").addEventListener("click", event => { const menu = assistantMenuState; if (event.isTrusted && menu?.shortcut) {
        if (menu.shortcut.failed)
            void dismissAssistantMenu();
        else
            void invokeAssistantShortcut(menu, "cancel");
    } });
    $("assistant-native-pet-name").addEventListener("input", syncAssistantPetDraft);
    $("assistant-native-pet-description").addEventListener("input", syncAssistantPetDraft);
    $("assistant-native-account-text-save").addEventListener("click", event => { const menu = assistantMenuState; if (event.isTrusted && menu?.editor)
        void invokeAssistantAccountText(menu, "save"); });
    $("assistant-native-account-plugin-tool-confirm").addEventListener("click", event => { const menu = assistantMenuState; if (event.isTrusted && menu?.pluginTool)
        void invokeAssistantPluginTool(menu, "confirm"); });
    $("assistant-native-account-plugin-tool-cancel").addEventListener("click", event => { const menu = assistantMenuState; if (event.isTrusted && menu?.pluginTool)
        void invokeAssistantPluginTool(menu, "cancel"); });
    $("assistant-native-account-privacy-confirm").addEventListener("click", event => { const menu = assistantMenuState; if (event.isTrusted && menu?.privacy)
        void invokeAssistantAccountPrivacy(menu, "confirm"); });
    $("assistant-native-account-privacy-cancel").addEventListener("click", event => { const menu = assistantMenuState; if (event.isTrusted && menu?.privacy)
        void invokeAssistantAccountPrivacy(menu, "cancel"); });
    $("assistant-native-sidebar-menu-close").addEventListener("click", event => { const menu = assistantSidebarRowMenu; if (event.isTrusted && menu && !menu.busy)
        void closeOrRecoverSidebarMenu(menu); });
    $("assistant-native-sidebar-menu-recover").addEventListener("click", event => { const menu = assistantSidebarRowMenu; if (event.isTrusted && menu?.uncertain)
        void closeOrRecoverSidebarMenu(menu); });
    sidebarRenameInput().addEventListener("input", () => { if (assistantSidebarRowMenu)
        renderSidebarRowMenu(); });
    $("assistant-native-sidebar-rename-save").addEventListener("click", event => { const menu = assistantSidebarRowMenu; if (event.isTrusted && menu?.rename && !menu.uncertain) {
        if (menu.createEditor)
            void invokeAssistantProjectCreate(menu, "save", sidebarRenameInput().value);
        else if (menu.projectEditor)
            void invokeAssistantProjectMenu(menu, "rename-save", undefined, sidebarRenameInput().value);
        else if (!menu.project && !menu.projectCreate)
            void invokeSidebarRowMenu(menu, "act", "rename", sidebarRenameInput().value);
    } });
    $("assistant-native-sidebar-rename-cancel").addEventListener("click", event => { const menu = assistantSidebarRowMenu; if (event.isTrusted && menu && !menu.busy && !menu.uncertain) {
        if (menu.createEditor)
            void invokeAssistantProjectCreate(menu, "cancel");
        else if (menu.projectEditor)
            void invokeAssistantProjectMenu(menu, "rename-cancel");
        else if (!menu.project && !menu.projectCreate) {
            menu.rename = false;
            renderSidebarRowMenu(true);
        }
    } });
    $("assistant-native-sidebar-menu").addEventListener("keydown", event => { const menu = assistantSidebarRowMenu; if (!event.isTrusted || event.isComposing || event.key !== "Escape" || !menu || menu.busy)
        return; event.preventDefault(); event.stopPropagation(); if (menu.sourceUpload && !menu.uncertain || menu.createEditor && !menu.uncertain)
        return; if (menu.rename && !menu.uncertain && !menu.project && !menu.projectCreate) {
        menu.rename = false;
        renderSidebarRowMenu(true);
    }
    else
        void closeOrRecoverSidebarMenu(menu); });
    document.addEventListener("pointerdown", event => { const menu = assistantSidebarRowMenu; if (!event.isTrusted || !menu || menu.busy || menu.uncertain || menu.sourceUpload || menu.projectCreate || menu.projectSettings || !(event.target instanceof Element) || event.target.closest("#assistant-native-sidebar-menu") || event.target.closest(".assistant-native-row-overflow") || event.target.closest("#assistant-native-project-home-overflow") || event.target.closest("#assistant-native-project-add-source"))
        return; void closeOrRecoverSidebarMenu(menu); });
    window.addEventListener("resize", placeSidebarRowMenu);
    $("assistant-native-account-text-cancel").addEventListener("click", event => { const menu = assistantMenuState; if (event.isTrusted && menu?.editor) {
        if (menu.editor.failed)
            void dismissAssistantMenu();
        else
            void invokeAssistantAccountText(menu, "cancel");
    } });
    $("assistant-native-menu-recover").addEventListener("click", () => { const menu = assistantMenuState; if (menu?.accountTextRecovery && !menu.busy)
        void recoverAssistantAccountText(menu);
    else if (menu?.failed && !menu.menu && !menu.busy)
        void invokeAssistantMenu(menu, "recover"); });
    $("assistant-native-menu-reopen").addEventListener("click", () => { const menu = assistantMenuState; if (menu?.failed && !menu.accountTextRecovery && !menu.menu && !menu.busy)
        void invokeAssistantMenu(menu, "open"); });
    $("assistant-native-menu-dismiss").addEventListener("click", () => {
        const menu = assistantMenuState;
        if (!menu?.failed || menu.accountTextRecovery || menu.menu || menu.busy)
            return;
        assistantNativeNotice = "A menu needs recovery before conversation actions can continue.";
        forgetAssistantMenu(true);
        invalidateAssistantPresentation(true);
    });
    $("assistant-native-recover-menu").addEventListener("click", () => {
        const target = exactAssistantMenuRecovery();
        if (!target || assistantMenuState || assistantNativeAction || assistantProviderOpen || assistantUncertain.has(target.tabId))
            return;
        assistantMenuState = { ...target, busy: false, notice: "A menu needs recovery before conversation actions can continue.", failed: true };
        renderAssistantMenu(true);
        void invokeAssistantMenu(assistantMenuState, "recover");
    });
    $("assistant-native-history-query").addEventListener("input", () => {
        const menu = assistantMenuState;
        if (menu?.kind === "history" && !menu.busy)
            menu.query = $("assistant-native-history-query").value;
    });
    $("assistant-native-history-form").addEventListener("submit", event => {
        event.preventDefault();
        const menu = assistantMenuState, query = $("assistant-native-history-query").value;
        if (menu?.kind === "history" && !menu.busy && menu.menu?.token && query.length <= 160)
            void invokeAssistantMenu(menu, "query", undefined, true, query);
    });
    $("assistant-native-recover-test-draft").addEventListener("click", async () => {
        const current = assistantPresentationSnapshot, bridge = window.equinoxShell, status = $("assistant-native-recover-test-status");
        if (!current || current.tabId !== assistantSelectedTab || !current.snapshot.factoryTestRecovery || !bridge?.assistantWorkTest)
            return;
        $("assistant-native-recover-test-draft").disabled = true;
        const r = await bridge.assistantWorkTest({ tabId: current.tabId, operation: "recover-test-draft", token: "recover-test-draft" }).catch(() => ({ outcome: "uncertain", reason: "work-recovery-ipc" }));
        status.hidden = false;
        status.textContent = r.outcome === "confirmed" ? "Exact Factory test draft cleared." : "Draft preserved: " + r.reason;
        invalidateAssistantPresentation(true);
    });
    $("assistant-native-check-draft").addEventListener("click", () => {
        if (assistantSelectedTab && assistantExternalDraftTabs.has(assistantSelectedTab))
            invalidateAssistantPresentation(true);
    });
    $("assistant-native-menu").addEventListener("keydown", event => {
        if (event.isComposing)
            return;
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            void dismissAssistantMenu();
            return;
        }
        const account = assistantMenuState?.kind === "account";
        if (event.target === $("assistant-native-history-query") && event.key !== "ArrowDown")
            return;
        if (account && event.key === "Tab") {
            const controls = [...$("assistant-native-menu").querySelectorAll("button:not(:disabled),textarea:not(:disabled),input:not(:disabled)")].filter(control => !control.closest("[hidden]"));
            const index = controls.findIndex(control => control === document.activeElement);
            const next = event.shiftKey ? controls[index < 0 ? controls.length - 1 : (index - 1 + controls.length) % controls.length] : controls[(index + 1) % controls.length];
            event.preventDefault();
            (next ?? $("assistant-native-menu")).focus();
            return;
        }
        if (assistantMenuState?.editor || assistantMenuState?.privacy || assistantMenuState?.shortcut || assistantMenuState?.pluginTool)
            return;
        const rows = [...(account ? $("assistant-native-menu") : $("assistant-native-menu-items")).querySelectorAll(account ? ".assistant-native-menu-item:not(:disabled)" : "button:not(:disabled)")];
        if (!rows.length)
            return;
        const index = rows.findIndex(row => row === document.activeElement);
        const next = event.key === "ArrowDown" ? rows[(index + 1) % rows.length] : event.key === "ArrowUp" ? rows[index < 0 ? rows.length - 1 : (index - 1 + rows.length) % rows.length] : event.key === "Home" ? rows[0] : event.key === "End" ? rows.at(-1) : undefined;
        if (next) {
            event.preventDefault();
            next.focus();
        }
    });
    document.addEventListener("pointerdown", event => {
        if (!assistantMenuState || !(event.target instanceof Element) || event.target.closest("#assistant-native-menu") || Object.values(assistantMenuAnchors).some(id => event.target instanceof Element && event.target.closest("#" + id)))
            return;
        void dismissAssistantMenu(false);
    });
    window.addEventListener("resize", positionAssistantMenu);
    const feed = $("assistant-native-feed"), form = $("assistant-native-form");
    const sidebarObserver = new ResizeObserver(updateAssistantSidebarToggle);
    sidebarObserver.observe($("assistant-presentation"));
    feed.addEventListener("scroll", updateAssistantLatest, { passive: true });
    $("assistant-native-latest").addEventListener("click", () => { feed.scrollTop = feed.scrollHeight; input.focus(); });
    const composeObserver = new ResizeObserver(() => {
        form.parentElement?.style.setProperty("--assistant-composer-height", form.getBoundingClientRect().height + "px");
        updateAssistantLatest();
    });
    composeObserver.observe(form);
    window.addEventListener("pagehide", () => { composeObserver.disconnect(); sidebarObserver.disconnect(); }, { once: true });
    $("assistant-native-saved-drafts").addEventListener("click", () => { assistantDraftPanelOpen = !assistantDraftPanelOpen; renderAssistantPresentation(); if (assistantDraftPanelOpen)
        $("assistant-native-drafts-close").focus(); });
    $("assistant-native-drafts-close").addEventListener("click", () => { assistantDraftPanelOpen = false; renderAssistantPresentation(); $("assistant-native-saved-drafts").focus(); });
    $("assistant-provider-draft-select").addEventListener("change", () => {
        const key = $("assistant-provider-draft-select").value;
        if (assistantDrafts.has(key) && JSON.parse(key)[0] === assistantSelectedTab)
            assistantProviderDraftKey = key;
        renderAssistantPresentation();
    });
    $("assistant-provider-copy-draft").addEventListener("click", () => {
        const key = assistantProviderDraftKey, draft = key && JSON.parse(key)[0] === assistantSelectedTab ? assistantDrafts.get(key) : null;
        if (draft)
            void window.equinoxShell?.copyText(draft).then(ok => { if (ok)
                showToast("Saved draft copied."); }).catch(() => { });
    });
    $("assistant-provider-close").addEventListener("click", closeAssistantRequiredReview);
    $("assistant-provider-discard-draft").addEventListener("click", discardAssistantDraftInProvider);
    $("assistant-native-verify-outcome").addEventListener("click", () => void reconcileAssistantAction());
    renderAssistantPresentation();
}
function bindAssistantTabs() {
    const bridge = window.equinoxShell;
    if (!bridge?.assistantTabs)
        return;
    const host = $("assistant-tabs"), add = document.getElementById("assistant-tab-new");
    let pending = false, disposed = false, lastActiveId = null;
    function render(snapshot) {
        if (disposed)
            return;
        if (!snapshot || !Array.isArray(snapshot.tabs))
            return;
        observeAssistantTabSelection(snapshot);
        const existing = new Map([...host.children].map(child => [child.dataset.tabId, child]));
        const wanted = new Set(snapshot.tabs.map(tab => tab.id));
        for (const [id, child] of existing)
            if (!id || !wanted.has(id))
                child.remove();
        for (const tab of snapshot.tabs) {
            let row = existing.get(tab.id);
            if (!row) {
                row = document.createElement("div");
                row.className = "assistant-tab";
                row.dataset.tabId = tab.id;
                const select = document.createElement("button");
                select.type = "button";
                select.className = "assistant-tab-select";
                select.setAttribute("role", "tab");
                const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                icon.setAttribute("viewBox", "0 0 24 24");
                icon.setAttribute("fill", "none");
                icon.setAttribute("stroke", "currentColor");
                icon.setAttribute("stroke-width", "1.6");
                icon.classList.add("assistant-tab-icon");
                icon.setAttribute("aria-hidden", "true");
                const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
                path.setAttribute("d", tab.worker ? "M8 5h8v5H8zM5 10h14v8H5zM9 18v2m6-2v2M9 14h1m4 0h1" : "M20 11a8 8 0 0 1-8 8H5l1.5-4A8 8 0 1 1 20 11Z");
                icon.append(path);
                const label = document.createElement("span");
                label.className = "assistant-tab-label";
                const dot = document.createElement("span");
                dot.className = "assistant-tab-working";
                dot.hidden = true;
                dot.setAttribute("aria-hidden", "true");
                select.append(icon, label, dot);
                const close = document.createElement("button");
                close.type = "button";
                close.className = "assistant-tab-close";
                close.textContent = "×";
                select.addEventListener("click", () => void action("select", tab.id));
                close.addEventListener("click", () => void action("close", tab.id));
                row.append(select, close);
                host.append(row);
            }
            const selected = tab.id === snapshot.activeId;
            row.classList.toggle("is-active", selected);
            const select = row.querySelector("button"), label = row.querySelector(".assistant-tab-label"), dot = row.querySelector(".assistant-tab-working"), close = row.querySelector(".assistant-tab-close");
            const title = tab.title === "New chat" ? localizeUiText("New chat") : tab.title;
            label.textContent = title;
            select.title = title;
            select.setAttribute("aria-selected", String(selected));
            dot.hidden = !tab.working;
            dot.style.display = tab.working ? "block" : "none";
            select.setAttribute("aria-label", tab.working ? title + " · " + localizeUiText("Agent is responding…") : title);
            close.title = localizeUiText("Close tab");
            close.setAttribute("aria-label", localizeUiText("Close tab") + ": " + title);
        }
        if (lastActiveId !== snapshot.activeId) {
            lastActiveId = snapshot.activeId;
            const active = [...host.children].find(child => child.dataset.tabId === snapshot.activeId);
            if (active)
                requestAnimationFrame(() => {
                    if (!active.isConnected || !active.classList.contains("is-active"))
                        return;
                    const tab = active.getBoundingClientRect(), strip = host.getBoundingClientRect();
                    if (tab.left < strip.left)
                        host.scrollLeft += tab.left - strip.left;
                    else if (tab.right > strip.right)
                        host.scrollLeft += tab.right - strip.right;
                });
        }
        add.disabled = snapshot.tabs.length >= 24;
        add.title = localizeUiText("New tab");
        add.setAttribute("aria-label", add.title);
    }
    async function action(action, id) {
        if (pending || assistantNativeAction || assistantReconcileBusy || assistantMenuState?.busy || assistantSidebarRowMenu?.busy || assistantTranscriptAction?.busy)
            return;
        if (assistantTranscriptAction) {
            const session = assistantTranscriptAction;
            if (action !== "close" || id !== session.tabId)
                return;
            if (!session.uncertain) {
                // Offer an explicit escape only for an untouched native edit. Main
                // independently proves the exact provider editor still unchanged.
                if (!session.editor || session.submitted || session.busy || !session.token || (session.text ?? session.editor.text) !== session.editor.text || !bridge?.assistantTranscriptActions ||
                    !window.confirm(localizeUiText("Close this tab without sending the unchanged edit?")))
                    return;
                pending = true;
                try {
                    const receipt = await bridge.assistantTranscriptActions({ tabId: session.tabId, route: session.route, operation: "abandon-edit", token: session.token });
                    if (receipt.outcome === "confirmed") {
                        forgetAssistantTranscriptAction();
                        render(await bridge.assistantTabs({ action: "list" }));
                    }
                    else if (assistantTranscriptAction === session) {
                        const code = receipt.reason && /^edit-[a-z0-9-]{1,100}$/u.test(receipt.reason) ? receipt.reason : null;
                        session.notice = code ? localizeUiText("The message action was not accepted.") + " (" + code + ")" : "The message action was not accepted.";
                        renderAssistantPresentation();
                    }
                }
                catch { /* No provider action is dispatched by this close preflight. */ }
                finally {
                    pending = false;
                }
                return;
            }
            if (!window.confirm(localizeUiText("Close this tab with an unverified message action?")))
                return;
        }
        if (assistantSidebarRowMenu) {
            if (action === "close" && id === assistantSidebarRowMenu.tabId && assistantSidebarRowMenu.uncertain) {
                if (!window.confirm(localizeUiText(assistantSidebarRowMenu.projectCreate ? "Close this tab with unverified project creation? A project may already have been created." : assistantSidebarRowMenu.projectSources && (assistantSidebarRowMenu.sourceUpload || assistantSidebarRowMenu.sourceUploadAttempted) ? "Close this tab with unverified project source files? Files may already have been uploaded." : "Close this tab with an unverified conversation action?")))
                    return;
                forgetSidebarRowMenu(false);
            }
            else
                return;
        }
        if (assistantMenuState && !await dismissAssistantMenu(false))
            return;
        if (action === "close" && id && hasAssistantTabDraft(id) && !window.confirm(localizeUiText("Close this tab and discard its saved draft?")))
            return;
        if (action === "close" && id && projectOperationBlocked(id) && !window.confirm(localizeUiText("Close this tab with unverified project navigation?")))
            return;
        if (action === "close" && id && assistantUncertain.has(id) && !window.confirm(localizeUiText("This tab has an unconfirmed action. Close it without verifying?")))
            return;
        if (action === "close" && id && attachmentBlocksTab(id) && !window.confirm(localizeUiText("Close this tab with attached files or an unverified attachment operation?")))
            return;
        if (action === "close" && id && assistantExternalDraftTabs.has(id) && !window.confirm(localizeUiText("This tab has a provider draft or attachment that may be lost when closed. Close it anyway?")))
            return;
        pending = true;
        try {
            render(await bridge.assistantTabs({ action, ...(id ? { id } : {}) }));
        }
        catch { /* The selected native conversation remains intact. */ }
        finally {
            pending = false;
        }
    }
    const unsubscribe = bridge.onAssistantTabs(render);
    const onNew = () => void action("new");
    add.addEventListener("click", onNew);
    window.addEventListener("pagehide", () => { disposed = true; unsubscribe?.(); add.removeEventListener("click", onNew); }, { once: true });
    void bridge.assistantTabs({ action: "list" }).then(render).catch(() => { });
}
function bindEmbeddedChatLayout() {
    bindAssistantTabs();
    const unsubscribeStatus = window.equinoxShell?.onEmbeddedChatStatus(value => {
        chatStatusRevision += 1;
        renderChatLoadState(value);
        renderAssistantPresentation();
    });
    const unsubscribeBudget = window.equinoxShell?.onNativeTurnBudget(renderNativeTurnBudget);
    const unsubscribeTaskIdentity = window.equinoxShell?.onAssistantConversationChanged(value => {
        if (value?.ephemeral === true)
            rememberAssistantEphemeral(value.tabId);
        invalidateAssistantTaskPanel();
        closeAssistantDraftPanel();
        const same = !!value?.route && value.tabId === assistantSelectedTab && assistantDisplaySnapshot?.tabId === value.tabId && assistantDisplaySnapshot.snapshot.route === value.route;
        if (!same && assistantMenuState && value?.route !== assistantMenuState.route)
            forgetAssistantMenu();
        const ownPending = !!assistantNativeAction && assistantNativeAction.tabId === assistantSelectedTab && assistantNativeAction.kind !== "open" && !value;
        invalidateAssistantPresentation(same || ownPending);
    });
    $("chat-provider-retry").addEventListener("click", () => {
        if (lastEmbeddedLayout)
            void window.equinoxShell?.retryEmbeddedChat().catch(() => renderChatLoadState("failed"));
        else
            syncEmbeddedChatLayout();
    });
    const observer = new ResizeObserver(syncEmbeddedChatLayout);
    observer.observe($("chat-provider-host"));
    observer.observe($("main-content"));
    const visibility = new MutationObserver(syncEmbeddedChatLayout);
    visibility.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    for (const dialog of document.querySelectorAll("dialog"))
        visibility.observe(dialog, { attributes: true, attributeFilter: ["open"] });
    window.addEventListener("resize", syncEmbeddedChatLayout);
    window.addEventListener("scroll", syncEmbeddedChatLayout, { passive: true });
    document.addEventListener("visibilitychange", syncEmbeddedChatLayout);
    bindAssistantPresentation();
    syncEmbeddedChatLayout();
    window.addEventListener("pagehide", () => {
        observer.disconnect();
        visibility.disconnect();
        unsubscribeStatus?.();
        unsubscribeBudget?.();
        unsubscribeTaskIdentity?.();
        renderNativeTurnBudget(null);
        disposeAssistantPresentation();
    }, { once: true });
}
const compactWorkspaceNavMedia = window.matchMedia("(max-width:760px)");
function updateWorkspaceNavigationToggle() {
    const toggle = $("local-sidebar-toggle"), plugin = state.activeSection === "plugins" || state.activeSection === "brain";
    const visible = compactWorkspaceNavMedia.matches ? document.body.classList.contains("secondary-sidebar-open") : !document.body.classList.contains("secondary-sidebar-collapsed");
    const caption = localizeUiText(visible ? "Hide navigation" : "Show navigation");
    toggle.setAttribute("aria-controls", plugin ? "plugins-navigation" : "control-center-nav");
    toggle.setAttribute("aria-expanded", String(visible));
    toggle.setAttribute("aria-label", caption);
    toggle.title = caption;
}
function closeCompactWorkspaceNavigation() {
    if (!document.body.classList.contains("secondary-sidebar-open"))
        return;
    document.body.classList.remove("secondary-sidebar-open");
    updateWorkspaceNavigationToggle();
}
let lastLocalSection = "dashboard";
function switchSection(section, { remember = false } = {}) {
    const page = sections[section];
    if (!page)
        return;
    if (state.setupMode && section !== "setup")
        return;
    if (!state.setupMode && section === "setup")
        return;
    if (section === "brain" && state.pluginsLoaded && !state.plugins?.brain)
        return;
    const changed = state.activeSection !== section;
    if (changed) {
        ++liveViewEpoch;
        browserViewReady = false;
    }
    state.activeSection = section;
    if (section !== "chat") {
        assistantWorkspaceDialog?.dialog.close();
        closeBrainReview();
        closeAssistantDraftPanel();
        closeAssistantTaskPanel();
        closeWorkspaceReview();
        closeTerminalDock();
    }
    const chatActive = section === "chat";
    const pluginsActive = section === "plugins" || section === "brain";
    const localActive = !chatActive && !pluginsActive && section !== "setup";
    document.body.classList.toggle("plugins-workspace-active", pluginsActive);
    if (localActive)
        lastLocalSection = section;
    document.body.classList.toggle("chat-workspace-active", chatActive);
    $("control-center-nav").hidden = !localActive;
    $("plugins-navigation").hidden = !pluginsActive;
    $("local-sidebar-toggle").hidden = !localActive && !pluginsActive;
    if (changed || chatActive || section === "setup")
        closeCompactWorkspaceNavigation();
    updateWorkspaceNavigationToggle();
    $("chat-microphone-button").hidden = !chatActive;
    $("assistant-task-toggle").hidden = !chatActive || state.setupMode;
    $("assistant-draft-toggle").hidden = !chatActive || state.setupMode || !window.equinoxShell?.prepareAssistantDraft;
    $("workspace-review-toggle").hidden = !chatActive || state.setupMode;
    $("terminal-dock-toggle").hidden = !chatActive || state.setupMode;
    renderBrainReviewAvailability();
    if (remember && section !== "setup") {
        try {
            localStorage.setItem(SECTION_STORAGE_KEY, section);
        }
        catch {
            // A disabled storage permission must not block navigation.
        }
    }
    for (const button of document.querySelectorAll(".nav-item")) {
        const active = button.id === "workspace-local" ? localActive : button.id === "workspace-plugins" ? pluginsActive : button.dataset.section === section;
        button.classList.toggle("is-active", active);
        if (active)
            button.setAttribute("aria-current", "page");
        else
            button.removeAttribute("aria-current");
    }
    for (const element of document.querySelectorAll(".page-section")) {
        const active = element.id === `section-${section}`;
        element.hidden = !active;
        element.classList.toggle("is-active", active);
    }
    setText("section-title", page.title);
    const summary = $("section-summary");
    summary.hidden = !page.summary;
    setText(summary.id, page.summary ?? "");
    $("last-refreshed").hidden = section !== "dashboard" && section !== "activity";
    syncEmbeddedChatLayout();
    if (changed) {
        $("main-content").scrollTop = 0;
        if (state.setupMode)
            $("main-content").scrollIntoView({ block: "start", behavior: "instant" });
        if (state.config) {
            // Hidden sections hold cached data. Render them when the user returns,
            // rather than continuously recreating their DOM during live polling.
            if (section === "tasks")
                renderTasks();
            else if (section === "activity") {
                renderActivity();
            }
            else if (section === "browser")
                renderBrowserPage();
            else if (section === "integrations")
                renderIntegrations();
            else if (section === "dashboard") {
                renderDashboard();
                renderDoctor();
            }
            else if (section === "permissions")
                renderAgentControl();
            else if (section === "plugins")
                refreshPluginWorkspace();
            else if (section === "brain")
                void refreshPlugins();
            void refreshLiveState();
            void refreshMediumState();
        }
    }
}
function renderSidebarStatus() {
    const status = state.status || {};
    const health = liveStatusAvailable ? status.health?.state || "UNKNOWN" : "UNKNOWN";
    const channel = state.update || {};
    const onMain = (["source", "managed-source"].includes(channel.installationKind) || (channel.installationKind === "managed-main" && channel.main?.mode === "signed-native")) && channel.main?.checkSupported === true;
    const sha = shortUpdateSha(channel.main?.currentSha || status.installation?.sourceSha);
    setText("sidebar-version", status.server?.version ? `${status.server.version}${onMain && sha ? ` - ${sha}` : ""}${legacyDevelopmentRuntime ? " · " + localizeUiText("Compatibility mode") : ""}` : "Local runtime");
    setText("sidebar-health-label", health === "HEALTHY" ? "Runtime healthy" : health.toLowerCase().replaceAll("_", " "));
    setDot("sidebar-health-dot", dotToneForHealth(health));
}
function renderDashboard() {
    const status = state.status || {};
    const healthSummary = status.health || {};
    const runtimeHealth = liveStatusAvailable ? healthSummary.state || "UNKNOWN" : "UNKNOWN";
    const runtimeTone = toneForHealth(runtimeHealth);
    const browser = status.browser || {};
    const peekaboo = status.peekaboo || {};
    const configStatus = status.config || {};
    const paused = status.agentControl?.paused === true || status.agentControl?.state === "PAUSED";
    const runtimeIssue = Boolean(state.status) && runtimeHealth !== "HEALTHY";
    setBadge("runtime-health-badge", runtimeHealth === "UNKNOWN" ? "Health unavailable" : runtimeHealth, runtimeTone);
    $("overview-attention").hidden = !paused && !runtimeIssue;
    $("overview-safety").hidden = !paused;
    $("overview-runtime-diagnostics").hidden = !runtimeIssue;
    setText("overview-copy", paused
        ? "Local stays connected for read-only status. Resume when you are ready; stopped work will not restart on its own."
        : runtimeHealth === "UNKNOWN" ? "The runtime has not reported its health yet."
            : "Review the recent runtime events or run a full check.");
    const onboarding = state.onboarding;
    const connection = status.chatgptConnection || null;
    const connectionAvailable = connection?.available === true || (!connection && onboarding?.available === true);
    const connectionNeedsAttention = connection
        ? connection.needsAttention === true
        : onboarding?.needsAttention === true;
    const connectionConnected = connection
        ? connection.connected === true
        : onboarding?.connectedThroughTunnel === true;
    const connectionLabel = !connectionAvailable
        ? "Connection status unavailable"
        : connectionNeedsAttention
            ? "Connection needs attention"
            : connectionConnected
                ? (connection?.mode === "source" ? "MCP runtime connected" : "ChatGPT connected")
                : "ChatGPT not connected";
    setBadge("chatgpt-connection-badge", connectionLabel, !connectionAvailable ? "neutral" : connectionNeedsAttention ? "warn" : connectionConnected ? "good" : "neutral");
    $("overview-connection-diagnostics").hidden = !connectionAvailable || (connectionConnected && !connectionNeedsAttention);
    setText("runtime-uptime", formatUptime(status.server?.uptimeSeconds));
    const channel = state.update || {};
    const onMain = (["source", "managed-source"].includes(channel.installationKind) || (channel.installationKind === "managed-main" && channel.main?.mode === "signed-native")) && channel.main?.checkSupported === true;
    const currentSha = shortUpdateSha(channel.main?.currentSha || status.installation?.sourceSha);
    setText("runtime-version", status.server?.version ? `v${status.server.version}${onMain && currentSha ? ` - ${currentSha}` : ""}` : "—");
    renderSidebarStatus();
    const defaultBrowser = browser.contexts?.agent || {};
    const browserView = browserContextLabel(defaultBrowser, { unavailableLabel: browser.agentBrowser?.pairing ? "Waiting for extension" : browser.agentBrowser?.setupComplete ? "Closed" : "Setup needed" });
    setText("browser-status", browserViewReady ? browserView.badge : "Checking…");
    setText("browser-version", defaultBrowser.extensionVersion ? `Extension ${defaultBrowser.extensionVersion}` : "Agent Browser · isolated default");
    setDot("browser-status-dot", browserViewReady ? (defaultBrowser.ready ? browserView.tone : browser.agentBrowser?.setupComplete ? "neutral" : "warn") : "neutral");
    const peekabooReady = peekaboo.ready === true || (peekaboo.ready === undefined && peekaboo.active === true);
    const peekabooLabel = peekaboo.needsAttention
        ? "Needs attention"
        : peekabooReady
            ? "Ready"
            : peekaboo.available === false
                ? "Not available"
                : "Not checked";
    setText("peekaboo-status", peekabooLabel);
    setText("peekaboo-detail", peekaboo.version
        ? `${peekaboo.engine === "winapp" ? "Microsoft winapp" : "Peekaboo"} ${peekaboo.version}`
        : "Optional desktop capability");
    setDot("peekaboo-status-dot", peekaboo.needsAttention ? "warn" : peekabooReady ? "good" : "neutral");
    const apiReady = Boolean(liveStatusAvailable && window.equinoxShell?.requestJson && status.server?.pid && state.health);
    setText("api-status", apiReady ? "Connected" : "Unavailable");
    setText("api-detail", legacyDevelopmentRuntime ? "Older runtime · compatibility mode" : "Private desktop IPC");
    setDot("api-status-dot", apiReady ? "good" : "bad");
    setText("project-count", String(configStatus.projectCount ?? Object.keys(state.config?.projects || {}).length));
    setText("folder-count", String(Object.keys(state.config?.fileRoots || {}).length));
    setText("default-project", state.config?.defaultProject || configStatus.defaultProject || "—");
    setText("health-event-count", `${healthSummary.recentEventCount ?? 0} recent events`);
    setText("health-evaluated-at", healthSummary.evaluatedAt ? `Evaluated ${formatDate(healthSummary.evaluatedAt)}` : "Not evaluated yet");
}
function moveUninstallCard(setupMode) {
    const card = $("uninstall-card");
    const target = setupMode ? $("setup-uninstall-slot") : $("permissions-uninstall-slot");
    if (card && target && card.parentElement !== target)
        target.appendChild(card);
}
function applySetupMode(setupMode) {
    const previous = state.setupMode;
    state.setupMode = setupMode;
    document.body.classList.toggle("setup-mode", setupMode);
    $("workspace-nav").hidden = setupMode;
    $("setup-nav").hidden = !setupMode;
    moveUninstallCard(setupMode);
    if (setupMode && state.activeSection !== "setup")
        switchSection("setup");
    if (!setupMode && state.activeSection === "setup")
        switchSection("dashboard");
    if (previous && !setupMode)
        showToast("Setup complete. ChatGPT can now reach this computer.");
}
function renderOnboarding() {
    const onboarding = state.onboarding || {};
    const setupMode = onboarding.available === true && onboarding.setupComplete !== true;
    applySetupMode(setupMode);
    if (!setupMode)
        return;
    const runtimeReady = Boolean(liveStatusAvailable && state.health?.controlCenter?.active && state.status?.server?.version);
    setBadge("setup-runtime-status", runtimeReady ? "Ready" : "Checking", runtimeReady ? "good" : "neutral");
    if (onboarding.needsAttention) {
        setBadge("setup-tunnel-status", "Needs attention", "warn");
        setText("onboarding-copy", onboarding.issue || "The saved tunnel connection needs attention. Re-enter the Runtime API key to repair it.");
    }
    else if (onboarding.connectedThroughTunnel) {
        setBadge("setup-tunnel-status", "Connected", "good");
        setText("onboarding-copy", "Finish the remaining steps. Setup unlocks only after a real ChatGPT tool request reaches this computer.");
    }
    else if (onboarding.transportConfigured) {
        setBadge("setup-tunnel-status", "Connecting", "warn");
        setText("onboarding-copy", "Tunnel settings are saved. Equinox Local is reconnecting through your private tunnel.");
    }
    else {
        setBadge("setup-tunnel-status", "Not connected", "warn");
        setText("onboarding-copy", "Create the tunnel, add Equinox Local to ChatGPT, install Equinox Browser, then verify the first real tool call.");
    }
    const tunnelIdInput = $("onboarding-tunnel-id");
    if (tunnelIdInput && document.activeElement !== tunnelIdInput && onboarding.tunnelId && !tunnelIdInput.value) {
        tunnelIdInput.value = onboarding.tunnelId;
    }
    const runtimeKeyInput = $("onboarding-runtime-key");
    const connectButton = $("onboarding-connect-button");
    const tunnelForm = $("onboarding-tunnel-form");
    if (tunnelForm)
        tunnelForm.hidden = onboarding.connectedThroughTunnel === true && onboarding.needsAttention !== true;
    if (connectButton) {
        connectButton.disabled = state.onboardingBusy;
        connectButton.textContent = localizeUiText(state.onboardingBusy ? "Connecting…" : "Save & connect");
    }
    if (tunnelIdInput)
        tunnelIdInput.disabled = state.onboardingBusy;
    if (runtimeKeyInput)
        runtimeKeyInput.disabled = state.onboardingBusy;
    $("onboarding-reconnect").hidden = !state.onboardingBusy;
    if (onboarding.agentCommandReceived) {
        setBadge("setup-chatgpt-status", "Verified", "good");
    }
    else if (onboarding.connectedThroughTunnel) {
        setBadge("setup-chatgpt-status", "Configure in ChatGPT", "warn");
    }
    else {
        setBadge("setup-chatgpt-status", "Waiting for tunnel", "neutral");
    }
    if (!liveStatusAvailable) {
        setBadge("setup-browser-status", "Checking…", "neutral");
        setText("setup-browser-detail", "Checking connection");
    }
    else if (!onboarding.browserConnected) {
        setBadge("setup-browser-status", "Not connected", "warn");
        setText("setup-browser-detail", "Install Equinox Browser in Your Browser and open the extension.");
    }
    else if (!onboarding.browserConsentAccepted) {
        setBadge("setup-browser-status", "Accept disclosure", "warn");
        setText("setup-browser-detail", "Equinox Browser is connected. Review and accept the browser-data disclosure in the extension.");
    }
    else if (!onboarding.browserControlEnabled) {
        setBadge("setup-browser-status", "Enable Browser Control", "warn");
        setText("setup-browser-detail", "Disclosure accepted. Turn Browser Control on to finish the required browser connection.");
    }
    else {
        setBadge("setup-browser-status", "Ready", "good");
        setText("setup-browser-detail", "Equinox Browser is connected, consented and Browser Control is on.");
    }
    const telegram = state.telegram || {};
    const telegramPairing = telegram.pairing || {};
    const telegramReady = telegram.configured === true && telegram.ready === true;
    const telegramForm = $("setup-telegram-form");
    const telegramPairingBox = $("setup-telegram-pairing");
    const telegramToken = $("setup-telegram-token");
    const telegramBotLink = $("setup-telegram-bot-link");
    const telegramConfirm = $("setup-telegram-confirm");
    if (telegramToken && document.activeElement !== telegramToken && !telegramToken.value)
        telegramToken.value = state.telegramBotToken;
    if (telegramReady) {
        setBadge("setup-telegram-status", "Ready", "good");
        if (telegramForm)
            telegramForm.hidden = true;
        if (telegramPairingBox)
            telegramPairingBox.hidden = false;
        setText("setup-telegram-detail", `Telegram is paired${telegram.userIdHint ? ` to private user ${telegram.userIdHint}` : ""}. You can manage it later in Services.`);
        if (telegramConfirm)
            telegramConfirm.hidden = true;
        $("setup-telegram-cancel").hidden = true;
    }
    else if (state.telegramSetupSkipped && !telegramPairing.active) {
        setBadge("setup-telegram-status", "Skipped", "neutral");
        if (telegramForm)
            telegramForm.hidden = true;
        if (telegramPairingBox)
            telegramPairingBox.hidden = false;
        setText("setup-telegram-detail", "Skipped for now. Telegram remains available later in Control Center → Services.");
        if (telegramConfirm)
            telegramConfirm.hidden = true;
        $("setup-telegram-cancel").hidden = true;
    }
    else if (telegramPairing.active) {
        setBadge("setup-telegram-status", telegramPairing.candidateFound ? "Confirm account" : "Pairing", "warn");
        if (telegramForm)
            telegramForm.hidden = true;
        if (telegramPairingBox)
            telegramPairingBox.hidden = false;
        setText("setup-telegram-detail", telegramPairing.candidateFound
            ? `Detected ${telegramPairing.candidateLabel || telegramPairing.userIdHint || "a private Telegram account"}. Confirm that this is you.`
            : `Pairing is active${telegramPairing.botUsername ? ` for @${telegramPairing.botUsername}` : ""}. Open the bot and send /start.`);
        if (telegramConfirm)
            telegramConfirm.hidden = !telegramPairing.candidateFound;
        $("setup-telegram-cancel").hidden = false;
    }
    else {
        setBadge("setup-telegram-status", "Recommended", "neutral");
        if (telegramForm)
            telegramForm.hidden = false;
        if (telegramPairingBox)
            telegramPairingBox.hidden = true;
    }
    if (telegramBotLink) {
        telegramBotLink.hidden = !telegramPairing.botUsername;
        if (telegramPairing.botUsername)
            telegramBotLink.href = `https://t.me/${telegramPairing.botUsername}`;
    }
    $("setup-telegram-start").disabled = state.integrationBusy || !state.telegramBotToken.trim();
    if (onboarding.agentCommandReceived) {
        setBadge("setup-verify-status", "Command received", "good");
        setText("setup-verify-detail", state.language === "tr"
            ? `İlk Equinox Local araç çağrısı ${formatDate(onboarding.firstAgentCommandAt)} tarihinde alındı.`
            : `First Equinox Local tool call received ${formatDate(onboarding.firstAgentCommandAt)}.`);
    }
    else {
        setBadge("setup-verify-status", "Waiting", "warn");
        setText("setup-verify-detail", "Waiting for the first Equinox Local tool call from ChatGPT. This is the final setup check.");
    }
    const browserReady = onboarding.browserConnected && onboarding.browserConsentAccepted && onboarding.browserControlEnabled;
    const almostReady = onboarding.connectedThroughTunnel && browserReady;
    setBadge("onboarding-badge", almostReady ? "Ready to verify" : "Setup in progress", almostReady ? "good" : "warn");
}
async function copyControlText(text) {
    if (!window.equinoxShell?.copyText || !await window.equinoxShell.copyText(text)) {
        throw new Error("Native clipboard is unavailable.");
    }
}
async function copySetupText(text, successMessage) {
    if (!text)
        return;
    try {
        await copyControlText(String(text));
        showToast(successMessage);
    }
    catch (error) {
        showError(new Error(`Could not copy to clipboard: ${error instanceof Error ? error.message : String(error)}`));
    }
}
async function runDoctorRepair(incident, fix) {
    if (state.doctorRepairBusy || !incident?.incidentId || !fix?.id)
        return;
    const question = state.language === "tr"
        ? `“${localizeUiText(fix.label)}” düzeltmesi uygulansın mı?\n\n${fix.description}\n\nEquinox işlemden hemen önce teşhisi yeniden doğrulayacak ve sonrasında sonucu tekrar kontrol edecek.`
        : `Apply “${fix.label}”?\n\n${fix.description}\n\nEquinox will re-check the diagnosis immediately before the fixed recipe runs and verify the result afterwards.`;
    if (!window.confirm(question))
        return;
    state.doctorRepairBusy = true;
    state.doctorRepairResult = null;
    renderDoctor();
    clearError();
    try {
        const response = await mutationJson("/api/v1/doctor/repair", "POST", {
            incidentId: incident.incidentId,
            recipeId: fix.id,
        });
        state.doctorRepairResult = response.result || null;
        const [doctor, repairs] = await Promise.all([
            requestJson("/api/v1/doctor").catch(() => ({ doctor: state.doctor })),
            requestJson("/api/v1/doctor/repairs").catch(() => ({ repairs: state.doctorRepairs })),
        ]);
        state.doctor = doctor.doctor || state.doctor;
        state.doctorRepairs = repairs.repairs || state.doctorRepairs;
        showToast(response.result?.verification?.resolved ? "Doctor fix verified." : "Doctor fix completed but the incident still needs attention.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.doctorRepairBusy = false;
        renderDoctor();
    }
}
function renderDoctor() {
    const action = $("run-doctor-button");
    if (action) {
        action.disabled = state.doctorBusy || state.refreshAllBusy;
        action.textContent = localizeUiText(state.doctorBusy ? "Checking…" : "Run full checks");
    }
    if (!state.doctor) {
        setBadge("doctor-badge", "Not checked", "neutral");
        setText("doctor-title", "Full system check is available");
        setText("doctor-copy", "Runtime health is displayed above. Full release integrity checks read the entire native package and may briefly use CPU; run them when needed.");
        setText("doctor-summary", "Select Run full checks to verify setup and release integrity.");
        setText("doctor-checked-at", "Not checked yet");
        $("doctor-list")?.replaceChildren();
        setBadge("doctor-fix-summary", "Not checked", "neutral");
        setText("doctor-fix-copy", "Run full checks to review any needed fixes.");
        $("doctor-repair-list")?.replaceChildren();
        return;
    }
    const doctor = state.doctor;
    const checks = Array.isArray(doctor.checks) ? doctor.checks : [];
    const attention = doctor.summary?.attention ?? 0;
    const optional = doctor.summary?.optional ?? 0;
    const healthy = doctor.state === "HEALTHY" && attention === 0;
    setBadge("doctor-badge", healthy ? "Healthy" : "Needs attention", healthy ? "good" : "warn");
    setText("doctor-title", healthy ? "Your setup checks out" : "A few setup checks need attention");
    setText("doctor-copy", healthy
        ? "Equinox Local checked the runtime, private configuration, update path, Equinox Browser and optional integrations without exposing local paths or secrets."
        : "Review the checks below. Optional items do not block core Equinox Local, but attention items should be fixed before public-style use.");
    setText("doctor-summary", `${doctor.summary?.pass ?? 0} passed · ${attention} attention · ${optional} optional`);
    setText("doctor-checked-at", doctor.checkedAt ? `Checked ${formatDate(doctor.checkedAt)}` : "Not checked yet");
    const list = $("doctor-list");
    if (!list)
        return;
    list.replaceChildren();
    for (const item of checks) {
        const row = document.createElement("div");
        row.className = `doctor-check is-${item.status || "optional"}`;
        const indicator = document.createElement("span");
        indicator.className = "doctor-check-indicator";
        indicator.setAttribute("aria-hidden", "true");
        const copy = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = localizeUiText(item.label || "Check");
        const detail = document.createElement("small");
        detail.textContent = localizeDoctorDetail(item);
        copy.append(title, detail);
        const badge = document.createElement("span");
        setBadge(badge, item.status === "pass" ? "Ready" : item.status === "attention" ? "Attention" : "Optional", item.status === "pass" ? "good" : item.status === "attention" ? "warn" : "neutral");
        row.append(indicator, copy, badge);
        list.append(row);
    }
    const plan = state.doctorRepairs || {};
    const incidents = Array.isArray(plan.incidents) ? plan.incidents : [];
    const actionable = incidents.filter((incident) => Array.isArray(incident.fixes) && incident.fixes.length > 0 && ["ACTIVE", "ATTENTION REQUIRED"].includes(incident.state));
    setBadge("doctor-fix-summary", actionable.length > 0 ? "Safe fixes available" : "No fixes needed", actionable.length > 0 ? "warn" : "good");
    setText("doctor-fix-copy", actionable.length > 0
        ? `${actionable.length} diagnosed incident${actionable.length === 1 ? " has" : "s have"} a predefined bounded fix. Review exactly what will change before applying it.`
        : "No active repairable incidents were diagnosed.");
    const repairList = $("doctor-repair-list");
    if (repairList) {
        repairList.replaceChildren();
        for (const incident of actionable) {
            const card = document.createElement("article");
            card.className = "doctor-repair-card";
            const head = document.createElement("div");
            head.className = "doctor-repair-head";
            const headCopy = document.createElement("div");
            const title = document.createElement("strong");
            title.textContent = incident.title || incident.code || "Diagnosed issue";
            const meta = document.createElement("small");
            meta.textContent = `${incident.state || "ACTIVE"} · ${incident.component || "runtime"}${incident.projectId ? ` · ${incident.projectId}` : ""}`;
            headCopy.append(title, meta);
            const severity = document.createElement("span");
            setBadge(severity, incident.severity || "warn", ["error", "critical"].includes(incident.severity) ? "warn" : "neutral");
            head.append(headCopy, severity);
            const summary = document.createElement("p");
            summary.textContent = incident.summary || incident.recommendation || "Equinox diagnosed a repairable runtime issue.";
            card.append(head, summary);
            for (const fix of incident.fixes) {
                const action = document.createElement("div");
                action.className = "doctor-repair-action";
                const actionCopy = document.createElement("div");
                const label = document.createElement("strong");
                label.textContent = localizeUiText(fix.label || "Fix safely");
                const description = document.createElement("small");
                description.textContent = fix.description || "Predefined bounded repair recipe.";
                actionCopy.append(label, description);
                const button = document.createElement("button");
                button.type = "button";
                button.className = "button secondary compact";
                button.textContent = localizeUiText(state.doctorRepairBusy ? "Repair running…" : "Fix safely");
                button.disabled = state.doctorRepairBusy;
                button.addEventListener("click", () => { void runDoctorRepair(incident, fix); });
                action.append(actionCopy, button);
                card.append(action);
            }
            repairList.append(card);
        }
    }
    const resultBox = $("doctor-repair-result");
    if (resultBox) {
        const result = state.doctorRepairResult;
        resultBox.hidden = !result;
        resultBox.className = "doctor-repair-result";
        if (result) {
            const resolved = result.verification?.resolved === true;
            resultBox.classList.add(resolved ? "is-good" : "is-warn");
            const outcome = result.repair?.outcome || "UNKNOWN";
            const summary = result.repair?.summary || "Repair finished.";
            const verification = resolved ? "Verified: the diagnosed incident is resolved." : `Verification: ${result.verification?.incident?.state || "incident still requires attention"}.`;
            resultBox.textContent = `${outcome} · ${summary} ${verification}`;
        }
    }
}
function shortUpdateSha(value) {
    return typeof value === "string" && /^[a-f0-9]{40}$/u.test(value) ? value.slice(0, 7) : null;
}
function renderSidebarUpdateNotice(update, main, mainChannel) {
    const badge = $("sidebar-update-indicator");
    badge.hidden = true;
    $("settings-update-dot").hidden = true;
    badge.classList.remove("is-main", "is-warning");
    let label = null;
    if (update.factory?.mode === "factory-source" && update.factory.state === "behind")
        label = "Factory update available";
    else if (mainChannel && main.state === "behind")
        label = "Update available";
    else if (mainChannel && main.state === "unavailable") {
        label = "Check unavailable";
        badge.classList.add("is-warning");
    }
    if (label) {
        badge.hidden = false;
        $("settings-update-dot").hidden = false;
        setText("sidebar-update-indicator", label);
    }
}
// Only the optional details panel waits for the initial update/service reads.
let startupDetailsPending = true;
let startupUpdatePending = true;
let startupUpdateRequested = false;
function renderTargetUpdateVersion(version, sha, visible) {
    const target = $("update-target-version");
    const shortSha = shortUpdateSha(sha);
    const verifiedVersion = typeof version === "string" && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u.test(version) ? version : null;
    target.hidden = !visible || (!verifiedVersion && !shortSha);
    if (!target.hidden)
        setText(target.id, verifiedVersion
            ? `Target version ${verifiedVersion}${shortSha ? ` - ${shortSha}` : ""}`
            : `Target SHA ${shortSha}`);
}
function renderUpdate() {
    const update = state.update || {};
    const main = update.main || {};
    const signedNativeMain = update.installationKind === "managed-main" && main.mode === "signed-native";
    const mainChannel = (update.installationKind === "source" || signedNativeMain) && main.checkSupported === true;
    const checkButton = $("check-update-button");
    const installButton = $("install-update-button");
    const mainMeta = $("update-main-meta");
    const current = update.currentVersion || state.status?.server?.version || null;
    renderSidebarUpdateNotice(update, main, mainChannel);
    renderTargetUpdateVersion(null, null, false);
    if (!state.update) {
        mainMeta.hidden = true;
        setText("update-version", current ? `Current version ${current}` : "Current version —");
        setText("update-checked-at", "Not checked yet");
        setText("update-title", startupUpdatePending ? "Loading update status…" : "Unable to check for updates");
        setText("update-copy", startupUpdatePending ? "Looking for updates." : "Please try again later.");
        setBadge("update-badge", startupUpdatePending ? "Checking" : "Check unavailable", "neutral");
        checkButton.disabled = startupUpdatePending || state.updateBusy;
        checkButton.textContent = localizeUiText(startupUpdatePending || state.updateBusy ? "Checking…" : "Check for updates");
        installButton.hidden = true;
        installButton.disabled = true;
        return;
    }
    const factory = update.factory?.mode === "factory-source" ? update.factory : null;
    if (factory) {
        const busy = state.updateBusy || state.updateApplyBusy || factory.applying;
        const pending = Boolean(factory.restartScheduledFor);
        const available = factory.state === "behind" && factory.updateAvailable === true;
        const currentSha = shortUpdateSha(factory.currentSha);
        const targetSha = shortUpdateSha(factory.targetSha);
        mainMeta.hidden = true;
        setText("update-version", `Factory · ${current || "unknown"}${currentSha ? ` - ${currentSha}` : ""}`);
        renderTargetUpdateVersion(factory.targetVersion, factory.targetSha, available || pending || Boolean(factory.applying));
        setText("update-checked-at", "Local Source checkout · no public update channel");
        if (pending || state.updateApplyBusy) {
            setText("update-title", "Updating Factory");
            setText("update-copy", `Preparing the local Source package${targetSha ? ` (${targetSha})` : ""}. The application will close and reopen; private settings will be preserved.`);
            setBadge("update-badge", "Updating", "warn");
        }
        else if (factory.lastError) {
            setText("update-title", "Update failed");
            setText("update-copy", factory.lastError);
            setBadge("update-badge", "Update failed", "bad");
        }
        else if (factory.state === "behind") {
            setText("update-title", `Factory update available${targetSha ? ` · ${targetSha}` : ""}`);
            setText("update-copy", "Rebuild the Mac Factory application from the current clean main checkout. No public downloads or Git pull.");
            setBadge("update-badge", "Local update", "good");
        }
        else if (factory.state === "up_to_date") {
            setText("update-title", "Factory is up to date");
            setText("update-copy", "The installed Source application matches the local main commit.");
            setBadge("update-badge", "Up to date", "good");
        }
        else {
            setText("update-title", "Factory source update unavailable");
            setText("update-copy", factory.reason || "Verify the installed Source application and the clean main checkout.");
            setBadge("update-badge", "Unavailable", "warn");
        }
        checkButton.disabled = Boolean(busy || pending);
        checkButton.textContent = localizeUiText(state.updateBusy ? "Checking…" : "Check local Factory");
        installButton.hidden = !available && !busy && !pending;
        installButton.disabled = Boolean(busy || pending || !available);
        installButton.textContent = localizeUiText(busy || pending ? "Updating…" : "Update Factory");
        return;
    }
    const runningVersion = state.status?.server?.version;
    const runningSha = shortUpdateSha(main.currentSha || state.status?.installation?.sourceSha);
    // Native Main uses the existing verified external installer; the UI only
    // shows ordinary update status, not internal replacement mechanics.
    if (signedNativeMain) {
        const pending = Boolean(main.restartScheduledFor);
        const busy = state.updateBusy || state.updateApplyBusy || Boolean(main.applying);
        const updateAvailable = main.state === "behind" && main.applyAvailable === true && !main.applyError;
        if (runningVersion)
            setText("sidebar-version", `${runningVersion}${runningSha ? ` - ${runningSha}` : ""}`);
        mainMeta.hidden = true;
        renderTargetUpdateVersion(main.version, main.targetSha, main.state === "behind" || pending);
        setText("update-version", current ? `Equinox Local ${current}${runningSha ? ` - ${runningSha}` : ""}` : "Version unavailable");
        setText("update-checked-at", main.checkedAt ? `Checked ${formatDate(main.checkedAt)}` : "Not checked yet");
        if (pending) {
            setText("update-title", "Updating Equinox Local");
            setText("update-copy", "The update has started. The app may close and reopen.");
            setBadge("update-badge", "Updating", "warn");
        }
        else if (main.applyError) {
            setText("update-title", "Update failed");
            setText("update-copy", "The update could not start. Please try again.");
            setBadge("update-badge", "Update failed", "bad");
        }
        else if (busy) {
            setText("update-title", state.updateBusy ? "Checking for updates" : "Starting update");
            setText("update-copy", "");
            setBadge("update-badge", state.updateBusy ? "Checking" : "Updating", "warn");
        }
        else if (main.state === "behind") {
            setText("update-title", "Update available");
            setText("update-copy", "A new version of Equinox Local is available.");
            setBadge("update-badge", "Update available", "good");
        }
        else if (main.state === "up_to_date") {
            setText("update-title", "Equinox Local is up to date");
            setText("update-copy", "You're using the latest version.");
            setBadge("update-badge", "Up to date", "good");
        }
        else if (main.state === "unavailable") {
            setText("update-title", "Unable to check for updates");
            setText("update-copy", "Please try again later.");
            setBadge("update-badge", "Check unavailable", "bad");
        }
        else {
            setText("update-title", "Check for updates");
            setText("update-copy", "");
            setBadge("update-badge", "Ready", "neutral");
        }
        checkButton.disabled = busy || pending;
        checkButton.textContent = localizeUiText(state.updateBusy ? "Checking…" : "Check for updates");
        installButton.hidden = !updateAvailable && !busy && !pending;
        installButton.disabled = busy || pending || !updateAvailable;
        installButton.textContent = localizeUiText(busy || pending ? "Updating…" : "Update");
        return;
    }
    if (runningVersion)
        setText("sidebar-version", `${runningVersion}${mainChannel && runningSha ? ` - ${runningSha}` : ""}`);
    mainMeta.hidden = !mainChannel;
    if (mainChannel) {
        const currentSha = shortUpdateSha(main.currentSha);
        const targetSha = shortUpdateSha(main.targetSha);
        setText("update-version", current ? `Equinox Local ${current}${runningSha ? ` - ${runningSha}` : ""}` : "Current version unavailable");
        setText("update-checked-at", main.checkedAt ? `Checked ${formatDate(main.checkedAt)}` : "Not checked yet");
        setText("update-main-current", currentSha ? `Current SHA ${currentSha}` : "Current SHA —");
        setText("update-main-target", targetSha ? `Target SHA ${targetSha}` : "Target SHA —");
        renderTargetUpdateVersion(main.version || main.targetVersion, main.targetSha, main.state === "behind" || Boolean(main.restartScheduledFor));
        // GitHub compares enumerate *every* ancestor commit, including docs-only
        // commits that never produced an admitted snapshot. They are not separate
        // available updates. Present only the exact tested/published snapshot SHA.
        const snapshotAvailable = main.state === "behind" && Boolean(targetSha);
        setText("update-main-distance", snapshotAvailable
            ? "One admitted Main update"
            : Number.isInteger(main.behindBy) && Number.isInteger(main.aheadBy)
                ? `Git history distance ↓${main.behindBy} ↑${main.aheadBy}`
                : "Git history distance —");
        const summaryNode = $("update-main-summaries");
        summaryNode.hidden = !snapshotAvailable;
        $("update-main-caption").hidden = !snapshotAvailable;
        const snapshotEntry = document.createElement("li");
        snapshotEntry.textContent = `Verified Main snapshot ${targetSha}`;
        summaryNode.replaceChildren(...(snapshotAvailable ? [snapshotEntry] : []));
        if (main.restartScheduledFor) {
            setText("update-title", `Restarting into Main ${shortUpdateSha(main.restartScheduledFor) || "snapshot"}`);
            setText("update-copy", "The admitted Main update is prepared. Control Center may disconnect briefly while the runtime switches, verifies health and rolls back automatically on failure.");
            setBadge("update-badge", "Restart scheduled", "warn");
        }
        else if (main.applyError) {
            const rollbackUnverified = main.applyError.startsWith("Main update rollback_failed:");
            setText("update-title", rollbackUnverified ? "Main rollback needs attention" : "Main update failed");
            setText("update-copy", main.applyError);
            setBadge("update-badge", rollbackUnverified ? "Rollback unverified" : "Update failed", "bad");
        }
        else if (state.updateApplyBusy || main.applying) {
            setText("update-title", `Preparing Main ${targetSha || "snapshot"}`);
            setText("update-copy", "Preparing the exact admitted source/native transition before scheduling the managed runtime restart.");
            setBadge("update-badge", "Preparing", "warn");
        }
        else if (state.updateBusy) {
            setText("update-title", "Checking Main snapshot");
            setText("update-copy", "Reading local Git identity and checking the admitted Main snapshot without changing the checkout.");
            setBadge("update-badge", "Checking", "neutral");
        }
        else if (main.state === "behind") {
            setText("update-title", `Verified Main ${targetSha || "snapshot"} available`);
            setText("update-copy", "A newer admitted Main snapshot is available. This developer source checkout remains check-only.");
            setBadge("update-badge", "Main update available", "good");
        }
        else if (main.state === "up_to_date") {
            setText("update-title", "Main snapshot is up to date");
            setText("update-copy", "The current source SHA exactly matches the admitted Main snapshot.");
            setBadge("update-badge", "Up to date", "good");
        }
        else if (main.state === "ahead") {
            setText("update-title", "Local source is ahead of the admitted Main snapshot");
            setText("update-copy", "This checkout is ahead of the currently admitted Main snapshot. Automatic Main apply remains unavailable until an admitted snapshot catches up.");
            setBadge("update-badge", "Local ahead", "warn");
        }
        else if (main.state === "diverged") {
            setText("update-title", "Local source and admitted Main snapshot have diverged");
            setText("update-copy", "The histories have commits on both sides. Equinox Local will not treat this as an ordinary update path.");
            setBadge("update-badge", "Diverged", "bad");
        }
        else if (["dirty", "detached", "unsupported"].includes(main.state)) {
            setText("update-title", "Main update check is blocked");
            setText("update-copy", main.reason || "This source checkout is not eligible for canonical main tracking.");
            setBadge("update-badge", "Unsupported", "warn");
        }
        else if (main.state === "unavailable") {
            setText("update-title", "Main update check needs attention");
            setText("update-copy", main.lastError || main.reason || "The admitted Main Snapshot could not be checked. This is not an up-to-date result.");
            setBadge("update-badge", "Check unavailable", "bad");
        }
        else {
            setText("update-title", "Main snapshot channel ready");
            setText("update-copy", "Check the admitted Main snapshot without modifying this source checkout.");
            setBadge("update-badge", "Ready", "neutral");
        }
        const mainLocked = state.updateBusy || state.updateApplyBusy || Boolean(main.applying) || Boolean(main.restartScheduledFor);
        checkButton.disabled = mainLocked;
        checkButton.textContent = localizeUiText(state.updateBusy ? "Checking…" : signedNativeMain ? "Check signed SHA" : "Check main");
        // This branch is read-only developer source discovery. Managed updates
        // are handled exclusively in the signed-native branch above.
        installButton.hidden = true;
        installButton.disabled = true;
        return;
    }
    setText("update-version", current ? `Current version ${current}` : "Current version unavailable");
    setText("update-checked-at", "Not checked yet");
    setText("update-title", "Managed updates unavailable");
    setText("update-copy", update.reason || "Use the current signed Main installer.");
    setBadge("update-badge", "Unavailable", "warn");
    checkButton.disabled = true;
    installButton.hidden = true;
    installButton.disabled = true;
}
function makeMiniBadge(text) {
    const badge = document.createElement("span");
    badge.className = "mini-badge";
    badge.textContent = localizeUiText(text);
    return badge;
}
function createRootRow(kind, id, definition) {
    const row = document.createElement("article");
    row.className = "project-row";
    const main = document.createElement("div");
    main.className = "project-main";
    const titleLine = document.createElement("div");
    titleLine.className = "project-title-line";
    const title = document.createElement("strong");
    title.textContent = definition.name;
    const idChip = document.createElement("span");
    idChip.className = "code-chip";
    idChip.textContent = id;
    titleLine.append(title, idChip);
    const root = document.createElement("p");
    root.className = "project-path";
    root.title = definition.root;
    root.textContent = definition.root;
    const badges = document.createElement("div");
    badges.className = "project-badges";
    if (kind === "project") {
        badges.append(makeMiniBadge(definition.worktrees === false ? "Managed worktrees off" : "Managed worktrees on"));
        if (state.config.defaultProject === id)
            badges.append(makeMiniBadge("Default"));
        if (state.config.runtime?.workspaceProject === id)
            badges.append(makeMiniBadge("Workspace"));
        if (definition.relatedFolders?.length) {
            const related = makeMiniBadge(String(definition.relatedFolders.length) + " " + localizeUiText("linked folders"));
            related.title = definition.relatedFolders.map((id) => state.config.fileRoots?.[id]?.name ?? state.config.projects?.[id]?.name ?? id).join(", ");
            badges.append(related);
        }
    }
    else {
        if (state.config.runtime?.downloadsRoot === id)
            badges.append(makeMiniBadge("Downloads root"));
    }
    main.append(titleLine, root);
    if (badges.childElementCount)
        main.append(badges);
    const actions = document.createElement("div");
    actions.className = "project-actions";
    const edit = document.createElement("button");
    edit.className = "row-button";
    edit.type = "button";
    edit.textContent = localizeUiText("Edit");
    edit.addEventListener("click", () => openRootDialog({ mode: "edit", kind, id }));
    const remove = document.createElement("button");
    remove.className = "row-button danger";
    remove.type = "button";
    remove.textContent = localizeUiText("Remove");
    const locked = kind === "project"
        ? state.config.defaultProject === id || state.config.runtime?.workspaceProject === id
        : state.config.runtime?.downloadsRoot === id;
    remove.dataset.locked = locked ? "true" : "false";
    remove.disabled = locked || state.restartRequired;
    remove.title = localizeUiText(locked ? "Change the runtime routing first before removing this root." : "Remove from the draft configuration");
    remove.addEventListener("click", () => removeRoot(kind, id));
    edit.disabled = state.restartRequired;
    actions.append(edit, remove);
    row.append(main, actions);
    return row;
}
function populateSelect(select, entries, selectedId) {
    select.replaceChildren();
    for (const [id, definition] of entries) {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = `${definition.name} (${id})`;
        option.selected = id === selectedId;
        select.append(option);
    }
}
function renderProjects() {
    if (!state.config)
        return;
    const projects = Object.entries((state.config.projects || {}));
    const fileRoots = Object.entries((state.config.fileRoots || {}));
    const list = $("project-list");
    list.replaceChildren();
    for (const [kind, label, roots] of [
        ["project", "Projects", projects],
        ["fileRoot", "Read-only folders", fileRoots],
    ]) {
        if (!roots.length)
            continue;
        const group = document.createElement("section");
        group.className = "directory-group";
        const heading = document.createElement("h4");
        heading.className = "directory-group-title";
        heading.textContent = localizeUiText(label);
        group.append(heading);
        for (const [id, definition] of roots)
            group.append(createRootRow(kind, id, definition));
        list.append(group);
    }
    if (!list.childElementCount) {
        const empty = document.createElement("p");
        empty.className = "directory-empty";
        empty.textContent = localizeUiText("No folders configured");
        list.append(empty);
    }
    const folderLabel = fileRoots.length === 1 ? "read-only folder" : "read-only folders";
    setText("root-count-label", `${projects.length} projects · ${fileRoots.length} ${folderLabel}`);
    populateSelect($("default-project-select"), projects, state.config.defaultProject);
    populateSelect($("workspace-project-select"), projects, state.config.runtime?.workspaceProject);
    populateSelect($("downloads-root-select"), fileRoots, state.config.runtime?.downloadsRoot);
    setConfigEditingEnabled(!state.restartRequired);
}
function renderPermissions() {
    const list = $("permissions-list");
    list.replaceChildren();
    if (!state.config)
        return;
    const access = state.config.agentAccess || {
        files: "selected",
        terminal: true,
        desktop: true,
        browser: true,
    };
    $("agent-files-access").value = access.files;
    $("agent-terminal-access").checked = access.terminal !== false;
    $("agent-desktop-access").checked = access.desktop !== false;
    $("agent-web-access").checked = access.browser !== false;
    const localExecution = access.terminal !== false;
    setBadge("agent-access-badge", localExecution ? "Terminal-first" : "Restricted mode", localExecution ? "good" : "warn");
    setBadge("local-execution-badge", localExecution ? "Core · enabled" : "Disabled", localExecution ? "good" : "warn");
    $("save-agent-access-button").disabled = !state.dirty || state.restartRequired;
    for (const [id, definition] of Object.entries((state.config.projects || {}))) {
        const card = document.createElement("article");
        card.className = "permission-card";
        const meta = document.createElement("div");
        meta.className = "permission-meta";
        const title = document.createElement("h4");
        title.textContent = definition.name;
        const badge = makeMiniBadge(access.files === "full" ? "Structured shortcut" : "Structured scope");
        meta.append(title, badge);
        const copy = document.createElement("p");
        copy.textContent = localizeUiText(access.files === "full"
            ? "This project is a named shortcut for structured capabilities; those capabilities can also use other accessible paths."
            : "Root-aware structured capabilities stay contained to this configured root. Terminal is not constrained by this scope.");
        const path = document.createElement("span");
        path.className = "permission-path";
        path.title = definition.root;
        path.textContent = `${id} · ${definition.root}`;
        card.append(meta, copy, path);
        list.append(card);
    }
    for (const [id, definition] of Object.entries((state.config.fileRoots || {}))) {
        const card = document.createElement("article");
        card.className = "permission-card";
        const meta = document.createElement("div");
        meta.className = "permission-meta";
        const title = document.createElement("h4");
        title.textContent = definition.name;
        const badge = makeMiniBadge("Read only");
        meta.append(title, badge);
        const copy = document.createElement("p");
        copy.textContent = localizeUiText("This extra file root is intentionally read-only in V1 and cannot be promoted to writable from the Control Center.");
        const path = document.createElement("span");
        path.className = "permission-path";
        path.title = definition.root;
        path.textContent = `${id} · ${definition.root}`;
        card.append(meta, copy, path);
        list.append(card);
    }
}
function hasManagedUninstall() {
    // Status arrives before Doctor on first launch. Signed Main is a managed
    // installation too; never depend on an optional background health check.
    const kind = state.status?.installation?.kind ?? state.doctor?.installationKind;
    return kind == null ? state.doctor?.managed === true
        : ["managed-main", "managed-source", "managed"].includes(kind);
}
function renderUninstall() {
    const card = $("uninstall-card");
    if (!card)
        return;
    const managed = hasManagedUninstall();
    card.hidden = !managed;
    $("permissions-uninstall-slot").hidden = !managed;
    $("setup-uninstall-details").hidden = !managed;
    $("setup-uninstall-nav").hidden = !managed;
    if (!managed)
        return;
    const removeData = $("uninstall-remove-data");
    const confirmation = $("uninstall-confirmation");
    const button = $("uninstall-button");
    const status = $("uninstall-status");
    const destructive = Boolean(removeData?.checked);
    const confirmed = confirmation?.value === "UNINSTALL";
    setBadge("uninstall-badge", state.uninstallScheduled ? "Stopping" : destructive ? "Deletes user data" : "Preserves user data", state.uninstallScheduled || destructive ? "warn" : "neutral");
    setText("uninstall-confirmation-help", destructive
        ? "The managed runtime, credentials, Equinox Workspace and saved Control Center configuration will all be permanently removed."
        : "The managed runtime and credentials will be removed; Equinox Workspace and saved Control Center configuration will remain for a future reinstall.");
    if (removeData)
        removeData.disabled = state.uninstallBusy;
    if (confirmation)
        confirmation.disabled = state.uninstallBusy;
    if (button) {
        button.disabled = state.uninstallBusy || !confirmed;
        button.textContent = localizeUiText(state.uninstallScheduled
            ? "Uninstall scheduled"
            : state.uninstallBusy
                ? "Scheduling uninstall…"
                : destructive
                    ? "Uninstall & delete local data"
                    : "Uninstall Equinox Local");
    }
    if (status)
        status.hidden = !state.uninstallScheduled;
}
function createIntegrationCard(titleText, description, statusText, tone, actions = []) {
    const card = document.createElement("article");
    card.className = "integration-card";
    const meta = document.createElement("div");
    meta.className = "integration-meta";
    const title = document.createElement("h4");
    title.textContent = localizeUiText(titleText);
    const badge = document.createElement("span");
    setBadge(badge, statusText, tone);
    meta.append(title, badge);
    const copy = document.createElement("p");
    copy.textContent = localizeUiText(description);
    card.append(meta, copy);
    if (actions.length > 0) {
        const actionRow = document.createElement("div");
        actionRow.className = "integration-actions";
        for (const action of actions) {
            const control = document.createElement(action.href ? "a" : "button");
            control.className = `button ${action.primary ? "primary" : "secondary"}`;
            control.textContent = localizeUiText(action.label);
            if (action.href) {
                control.href = action.href;
                control.target = "_blank";
                control.rel = "noopener noreferrer";
            }
            else {
                control.type = "button";
                control.disabled = Boolean(action.disabled) || state.integrationBusy;
                control.addEventListener("click", action.onClick);
            }
            actionRow.append(control);
        }
        card.append(actionRow);
    }
    return card;
}
function createTelegramIntegrationCard() {
    const telegram = state.telegram || {};
    const configured = Boolean(telegram.configured && telegram.ready);
    const needsAttention = Boolean(telegram.needsAttention);
    const pairing = telegram.pairing || {};
    const card = createIntegrationCard("Telegram", configured
        ? `Bot is paired${telegram.userIdHint ? ` to private user ${telegram.userIdHint}` : ""}. Telegram remote control is ${telegram.remoteControl?.enabled === false ? "off" : "on"}; task replies, files/photos and inline controls are ${telegram.taskInbox?.running ? "active" : "starting"}. Agents can still send only to this account.`
        : needsAttention
            ? "Saved Telegram state needs attention. Disconnect and pair the bot again safely."
            : pairing.active
                ? pairing.candidateFound
                    ? `Private account ${pairing.candidateLabel || pairing.userIdHint || "detected"} is waiting for your confirmation.`
                    : `Pairing is active${pairing.botUsername ? ` for @${pairing.botUsername}` : ""}. Open the bot and send /start.`
                : "Pair a Telegram bot to one private account. No Telegram user ID is required.", configured ? "Ready" : needsAttention ? "Needs attention" : pairing.active ? "Pairing" : "Not connected", configured ? "good" : needsAttention ? "warn" : pairing.active ? "warn" : "neutral", configured
        ? [
            { label: "Send test", onClick: testTelegramConnection },
            { label: "Disconnect", onClick: disconnectTelegramConnection },
        ]
        : pairing.active
            ? pairing.candidateFound
                ? [
                    { label: "Pair this account", primary: true, onClick: confirmTelegramPairingUi },
                    { label: "Cancel pairing", onClick: cancelTelegramPairingUi },
                ]
                : [
                    ...(pairing.botUsername ? [{ label: "Open your bot ↗", href: `https://t.me/${pairing.botUsername}` }] : []),
                    { label: "Cancel pairing", onClick: cancelTelegramPairingUi },
                ]
            : []);
    if (configured) {
        const remoteControl = telegram.remoteControl || { enabled: true };
        const toggle = document.createElement("label");
        toggle.className = "toggle-field";
        const copy = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = localizeUiText("Telegram remote control");
        const help = document.createElement("small");
        help.textContent = localizeUiText("Allow the paired Telegram account to control Tasks, Chat Bridge and Local controls. Turning this off ignores and discards inbound Telegram commands/messages while outbound notifications remain available.");
        copy.append(title, help);
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = remoteControl.enabled !== false;
        checkbox.disabled = state.integrationBusy;
        checkbox.addEventListener("change", () => void updateTelegramRemoteControlUi(checkbox.checked));
        toggle.append(copy, checkbox);
        card.append(toggle);
    }
    const downloads = telegram.downloads || null;
    if (downloads?.path) {
        const downloadBox = document.createElement("div");
        downloadBox.className = "integration-form";
        const title = document.createElement("strong");
        title.textContent = localizeUiText("Download folder");
        const location = document.createElement("code");
        location.textContent = downloads.path;
        location.style.overflowWrap = "anywhere";
        const help = document.createElement("small");
        help.textContent = localizeUiText("Incoming Telegram photos and documents are saved here. Changing this affects only new files; existing task attachments stay where they are. Files in this user-visible folder are not auto-deleted.");
        const actions = document.createElement("div");
        actions.className = "integration-actions";
        const changeButton = document.createElement("button");
        changeButton.type = "button";
        changeButton.className = "button secondary";
        changeButton.textContent = localizeUiText("Change folder…");
        changeButton.disabled = state.integrationBusy || state.pickerBusy;
        changeButton.addEventListener("click", () => void changeTelegramDownloadFolder());
        const resetButton = document.createElement("button");
        resetButton.type = "button";
        resetButton.className = "button secondary";
        resetButton.textContent = localizeUiText("Reset to default");
        resetButton.disabled = state.integrationBusy || state.pickerBusy || downloads.isDefault === true;
        resetButton.addEventListener("click", () => void resetTelegramDownloadFolder());
        actions.append(changeButton, resetButton);
        downloadBox.append(title, location, help, actions);
        card.append(downloadBox);
    }
    if (!configured && !pairing.active) {
        const instructions = document.createElement("p");
        instructions.className = "integration-helper";
        instructions.textContent = localizeUiText("Create a bot with BotFather using /newbot, copy its HTTP API token, then start pairing here. You will confirm the detected private account before Equinox Local saves it.");
        card.append(instructions);
        const botFather = document.createElement("a");
        botFather.className = "button secondary";
        botFather.href = "https://t.me/BotFather";
        botFather.target = "_blank";
        botFather.rel = "noopener noreferrer";
        botFather.textContent = localizeUiText("Open BotFather ↗");
        card.append(botFather);
        const form = document.createElement("form");
        form.className = "integration-form";
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            void startTelegramPairingUi();
        });
        const tokenLabel = document.createElement("label");
        tokenLabel.className = "field";
        const tokenTitle = document.createElement("span");
        tokenTitle.textContent = localizeUiText("Bot token");
        const tokenInput = document.createElement("input");
        tokenInput.type = "password";
        tokenInput.autocomplete = "off";
        tokenInput.spellcheck = false;
        tokenInput.placeholder = "123456789:AA…";
        tokenInput.value = state.telegramBotToken;
        tokenInput.disabled = state.integrationBusy;
        tokenInput.addEventListener("input", () => {
            state.telegramBotToken = tokenInput.value;
            button.disabled = state.integrationBusy || !state.telegramBotToken.trim();
        });
        const tokenHelp = document.createElement("small");
        tokenHelp.textContent = localizeUiText("The token stays only on this computer. Telegram user ID is discovered during pairing.");
        tokenLabel.append(tokenTitle, tokenInput, tokenHelp);
        const button = document.createElement("button");
        button.type = "submit";
        button.className = "button primary";
        button.textContent = localizeUiText(state.integrationBusy ? "Starting pairing…" : "Pair Telegram");
        button.disabled = state.integrationBusy || !state.telegramBotToken.trim();
        form.append(tokenLabel, button);
        card.append(form);
    }
    return card;
}
function httpProfileDraftFrom(profile = null) {
    if (!profile) {
        return {
            existing: false,
            id: "",
            label: "",
            origin: "https://",
            basePath: "/api",
            authType: "bearer",
            authHeader: "x-api-key",
            allowedMethods: ["GET"],
            allowedPathPrefixes: ["/"],
            allowedAgentHeaders: [],
            timeoutMs: 10_000,
        };
    }
    return {
        existing: true,
        id: profile.id,
        label: profile.label,
        origin: profile.origin,
        basePath: profile.basePath,
        authType: profile.authType,
        authHeader: profile.authType === "secret_header" ? profile.authHeader : "x-api-key",
        allowedMethods: [...(profile.allowedMethods || ["GET"])],
        allowedPathPrefixes: [...(profile.allowedPathPrefixes || ["/"])],
        allowedAgentHeaders: [...(profile.allowedAgentHeaders || [])],
        timeoutMs: profile.timeoutMs || 10_000,
    };
}
function setHttpProfileDraft(profile = null) {
    state.httpProfileDraft = profile === false ? null : httpProfileDraftFrom(profile);
    renderIntegrations();
}
function createHttpProfileField(labelText, control, helpText = "") {
    const label = document.createElement("label");
    label.className = "field";
    const title = document.createElement("span");
    title.textContent = localizeUiText(labelText);
    label.append(title, control);
    if (helpText) {
        const help = document.createElement("small");
        help.textContent = localizeUiText(helpText);
        label.append(help);
    }
    return label;
}
function createAuthenticatedHttpProfileForm() {
    const draft = state.httpProfileDraft;
    if (!draft)
        return null;
    const form = document.createElement("form");
    form.className = "integration-form http-profile-form";
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        void saveHttpProfile(form);
    });
    const grid = document.createElement("div");
    grid.className = "http-profile-form-grid";
    const idInput = document.createElement("input");
    idInput.name = "id";
    idInput.type = "text";
    idInput.autocomplete = "off";
    idInput.spellcheck = false;
    idInput.value = draft.id;
    idInput.placeholder = "moltbook";
    idInput.readOnly = draft.existing;
    idInput.disabled = state.httpProfileBusy;
    grid.append(createHttpProfileField("Profile ID", idInput));
    const labelInput = document.createElement("input");
    labelInput.name = "label";
    labelInput.type = "text";
    labelInput.autocomplete = "off";
    labelInput.value = draft.label;
    labelInput.placeholder = "Moltbook";
    labelInput.disabled = state.httpProfileBusy;
    grid.append(createHttpProfileField("Display name", labelInput));
    const originInput = document.createElement("input");
    originInput.name = "origin";
    originInput.type = "url";
    originInput.autocomplete = "off";
    originInput.spellcheck = false;
    originInput.value = draft.origin;
    originInput.placeholder = "https://api.example.com";
    originInput.disabled = state.httpProfileBusy;
    grid.append(createHttpProfileField("HTTPS origin", originInput));
    const basePathInput = document.createElement("input");
    basePathInput.name = "basePath";
    basePathInput.type = "text";
    basePathInput.autocomplete = "off";
    basePathInput.spellcheck = false;
    basePathInput.value = draft.basePath;
    basePathInput.placeholder = "/api/v1";
    basePathInput.disabled = state.httpProfileBusy;
    grid.append(createHttpProfileField("Base path", basePathInput));
    const authSelect = document.createElement("select");
    authSelect.name = "authType";
    for (const [value, label] of [["bearer", "Bearer token"], ["secret_header", "Secret header"]]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = localizeUiText(label);
        option.selected = draft.authType === value;
        authSelect.append(option);
    }
    authSelect.disabled = state.httpProfileBusy;
    const headerInput = document.createElement("input");
    headerInput.name = "authHeader";
    headerInput.type = "text";
    headerInput.autocomplete = "off";
    headerInput.spellcheck = false;
    headerInput.value = draft.authHeader || "x-api-key";
    headerInput.placeholder = "x-api-key";
    headerInput.disabled = state.httpProfileBusy || draft.authType !== "secret_header";
    authSelect.addEventListener("change", () => {
        headerInput.disabled = state.httpProfileBusy || authSelect.value !== "secret_header";
    });
    grid.append(createHttpProfileField("Authentication", authSelect));
    grid.append(createHttpProfileField("Secret header name", headerInput));
    const paths = document.createElement("textarea");
    paths.name = "allowedPathPrefixes";
    paths.rows = 3;
    paths.spellcheck = false;
    paths.value = draft.allowedPathPrefixes.join("\n");
    paths.placeholder = "/posts\n/profile";
    paths.disabled = state.httpProfileBusy;
    grid.append(createHttpProfileField("Allowed path prefixes", paths));
    const headers = document.createElement("textarea");
    headers.name = "allowedAgentHeaders";
    headers.rows = 3;
    headers.spellcheck = false;
    headers.value = draft.allowedAgentHeaders.join("\n");
    headers.placeholder = "x-client-version";
    headers.disabled = state.httpProfileBusy;
    grid.append(createHttpProfileField("Allowed agent headers", headers));
    const timeoutInput = document.createElement("input");
    timeoutInput.name = "timeoutMs";
    timeoutInput.type = "number";
    timeoutInput.min = "1000";
    timeoutInput.max = "30000";
    timeoutInput.step = "1000";
    timeoutInput.value = String(draft.timeoutMs);
    timeoutInput.disabled = state.httpProfileBusy;
    grid.append(createHttpProfileField("Request timeout (ms)", timeoutInput));
    const credential = document.createElement("input");
    credential.name = "credential";
    credential.type = "password";
    credential.autocomplete = "new-password";
    credential.spellcheck = false;
    credential.placeholder = draft.existing ? "••••••••" : "";
    credential.value = draft.enteredCredential || "";
    credential.disabled = state.httpProfileBusy;
    grid.append(createHttpProfileField("Credential", credential, "Leave blank to keep the saved credential. Saved credentials are write-only and are never loaded back into this page."));
    const methods = document.createElement("fieldset");
    methods.className = "http-methods";
    methods.disabled = state.httpProfileBusy;
    const legend = document.createElement("legend");
    legend.textContent = localizeUiText("Allowed methods");
    methods.append(legend);
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.name = "allowedMethod";
        checkbox.value = method;
        checkbox.checked = draft.allowedMethods.includes(method);
        const text = document.createElement("span");
        text.textContent = method;
        label.append(checkbox, text);
        methods.append(label);
    }
    const actions = document.createElement("div");
    actions.className = "integration-actions";
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "button primary";
    save.textContent = localizeUiText("Save profile");
    save.disabled = state.httpProfileBusy;
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "button secondary";
    cancel.textContent = localizeUiText("Cancel");
    cancel.disabled = state.httpProfileBusy;
    cancel.addEventListener("click", () => setHttpProfileDraft(false));
    actions.append(save, cancel);
    form.append(grid, methods, actions);
    return form;
}
function createAuthenticatedHttpProfilesCard() {
    const data = state.httpProfiles || { agentProfileManagementEnabled: true, profiles: [] };
    const profiles = Array.isArray(data.profiles) ? data.profiles : [];
    const managementEnabled = data.agentProfileManagementEnabled !== false;
    const card = createIntegrationCard("Authenticated HTTP profiles", "Keep API credentials on this computer while allowing agents to make bounded requests only to the HTTPS origins, methods and paths you approve.", managementEnabled ? "Agent management on" : "Agent management off", managementEnabled ? "good" : "neutral", [{ label: "Add profile", onClick: () => setHttpProfileDraft(null), primary: profiles.length === 0, disabled: state.httpProfileBusy }]);
    card.classList.add("http-profile-card");
    const toggle = document.createElement("label");
    toggle.className = "toggle-field http-profile-management";
    const toggleCopy = document.createElement("div");
    const toggleTitle = document.createElement("strong");
    toggleTitle.textContent = localizeUiText("Allow agents to manage HTTP profiles");
    const toggleHelp = document.createElement("small");
    toggleHelp.textContent = localizeUiText("Agents may create, edit and delete profile structure. Credentials remain human-only and are never exposed to the agent.");
    toggleCopy.append(toggleTitle, toggleHelp);
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = managementEnabled;
    checkbox.disabled = state.httpProfileBusy;
    checkbox.addEventListener("change", () => {
        void updateHttpProfileManagement(checkbox.checked);
    });
    toggle.append(toggleCopy, checkbox);
    card.append(toggle);
    const profileList = document.createElement("div");
    profileList.className = "http-profile-list";
    if (profiles.length === 0) {
        const empty = document.createElement("p");
        empty.className = "http-profile-empty";
        empty.textContent = localizeUiText("No authenticated HTTP profiles are configured yet.");
        profileList.append(empty);
    }
    else {
        for (const profile of profiles) {
            const row = document.createElement("article");
            row.className = "http-profile-row";
            const heading = document.createElement("div");
            heading.className = "http-profile-heading";
            const title = document.createElement("div");
            const name = document.createElement("strong");
            name.textContent = profile.label;
            const id = document.createElement("code");
            id.textContent = profile.id;
            title.append(name, id);
            const badge = document.createElement("span");
            setBadge(badge, profile.ready ? "Ready" : "Needs credential", profile.ready ? "good" : "warn");
            heading.append(title, badge);
            const endpoint = document.createElement("code");
            endpoint.className = "http-profile-endpoint";
            endpoint.textContent = `${profile.origin}${profile.basePath === "/" ? "" : profile.basePath}`;
            const scope = document.createElement("p");
            const paths = (profile.allowedPathPrefixes || []).join(", ");
            scope.textContent = `${(profile.allowedMethods || []).join(" · ")} · ${paths || "/"}`;
            const actions = document.createElement("div");
            actions.className = "integration-actions";
            const edit = document.createElement("button");
            edit.type = "button";
            edit.className = "button secondary";
            edit.textContent = localizeUiText("Edit");
            edit.disabled = state.httpProfileBusy;
            edit.addEventListener("click", () => setHttpProfileDraft(profile));
            const test = document.createElement("button");
            test.type = "button";
            test.className = "button secondary";
            test.textContent = localizeUiText("Test");
            test.disabled = state.httpProfileBusy || !profile.ready;
            test.addEventListener("click", () => void testHttpProfileConnection(profile));
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "button danger";
            remove.textContent = localizeUiText("Delete");
            remove.disabled = state.httpProfileBusy;
            remove.addEventListener("click", () => void deleteHttpProfileFromControlCenter(profile));
            actions.append(edit, test, remove);
            row.append(heading, endpoint, scope, actions);
            const lastTest = state.httpProfileTestResults[profile.id];
            if (lastTest) {
                const testResult = document.createElement("small");
                testResult.className = "http-profile-test-result";
                testResult.textContent = lastTest;
                row.append(testResult);
            }
            profileList.append(row);
        }
    }
    card.append(profileList);
    const form = createAuthenticatedHttpProfileForm();
    if (form)
        card.append(form);
    return card;
}
function createWebFileTransferCard() {
    const settings = state.webFileTransfer || {};
    const card = createIntegrationCard("Web file transfer", "Files sent from ChatGPT to this computer are saved here by default. Explicit destinations still override this folder.", settings.path ? "Ready" : "Not available", settings.path ? "good" : "neutral");
    if (!settings.path)
        return card;
    const box = document.createElement("div");
    box.className = "integration-form";
    const title = document.createElement("strong");
    title.textContent = localizeUiText("Download folder");
    const location = document.createElement("code");
    location.textContent = settings.path;
    location.style.overflowWrap = "anywhere";
    const actions = document.createElement("div");
    actions.className = "integration-actions";
    const change = document.createElement("button");
    change.type = "button";
    change.className = "button secondary";
    change.textContent = localizeUiText("Change folder…");
    change.disabled = state.integrationBusy || state.pickerBusy;
    change.addEventListener("click", () => void changeWebImportFolder());
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "button secondary";
    reset.textContent = localizeUiText("Reset to default");
    reset.disabled = state.integrationBusy || state.pickerBusy || settings.isDefault === true;
    reset.addEventListener("click", () => void resetWebImportFolder());
    actions.append(change, reset);
    box.append(title, location, actions);
    card.append(box);
    return card;
}
function renderIntegrationServices() {
    const serviceList = $("local-service-list");
    if (startupDetailsPending) {
        serviceList.textContent = localizeUiText("Loading service details…");
        return;
    }
    const browser = state.status?.browser || {};
    const peekaboo = state.status?.peekaboo || {};
    const agentBrowser = browser.contexts?.agent || {};
    const userBrowser = browser.contexts?.user || {};
    const browserView = browserContextLabel(agentBrowser, { unavailableLabel: browser.agentBrowser?.pairing ? "Waiting for extension" : browser.agentBrowser?.setupComplete ? "Closed" : "Setup needed" });
    const browserStatus = browserViewReady ? browserView.badge : "Checking…";
    const browserTone = browserViewReady ? browserView.tone : "neutral";
    const peekabooReady = peekaboo.ready === true || (peekaboo.ready === undefined && peekaboo.active === true);
    const peekabooStatus = peekaboo.needsAttention
        ? "Needs attention"
        : peekabooReady
            ? "Ready"
            : peekaboo.available === false
                ? "Not available"
                : "Not checked";
    const peekabooTone = peekaboo.needsAttention ? "warn" : peekabooReady ? "good" : "neutral";
    serviceList.replaceChildren(createIntegrationCard("Equinox Browser", browserViewReady ? `Agent Browser ${agentBrowser.ready ? "ready" : browser.agentBrowser?.setupComplete ? "closed" : "not ready"} · Your Browser ${userBrowser.ready ? "connected" : "closed or not connected"}. Personal Chrome need not stay open for Agent Browser.` : "Checking connection", browserStatus, browserTone, [
        { label: "Browser settings", onClick: () => switchSection("browser"), primary: !agentBrowser.ready },
        { label: "Chrome Web Store", href: EQUINOX_BROWSER_STORE_URL },
    ]), createIntegrationCard(peekaboo.engine === "winapp" ? "Microsoft winapp desktop bridge" : "Peekaboo desktop bridge", peekaboo.engine === "winapp"
        ? (peekaboo.version ? `Required Windows UI automation · Microsoft winapp ${peekaboo.version}.` : "Required Windows desktop bridge is unavailable. Repair or update Equinox Local.")
        : peekaboo.version
            ? `Optional macOS desktop capability · Peekaboo ${peekaboo.version}.`
            : "Optional macOS desktop capability. It is not required for Terminal, GitHub or Browser operations.", peekabooStatus, peekabooTone));
}
function renderIntegrations() {
    renderIntegrationServices();
    const connectionList = $("integration-list");
    if (startupDetailsPending) {
        connectionList.replaceChildren();
        return;
    }
    connectionList.replaceChildren(createTelegramIntegrationCard(), createWebFileTransferCard(), createAuthenticatedHttpProfilesCard());
}
function browserContextStatus(target) {
    const browser = state.status?.browser || {};
    const contextual = browser.contexts?.[target];
    if (contextual && typeof contextual === "object")
        return contextual;
    if (target !== "user")
        return {};
    return {
        ready: Boolean(browser.ready),
        connectedAt: browser.connectedAt ?? null,
        extensionVersion: browser.extensionVersion ?? null,
        consentAccepted: browser.consentAccepted ?? null,
        controlEnabled: browser.controlEnabled ?? null,
        agentCursorEnabled: browser.agentCursorEnabled ?? null,
        agentCursorName: browser.agentCursorName ?? null,
    };
}
function browserSettingsFromStatus(target = state.browserSettingsTarget) {
    const browser = browserContextStatus(target);
    if (!browserViewReady ||
        typeof browser.settingsConnectionId !== "string" ||
        typeof browser.controlEnabled !== "boolean" ||
        typeof browser.agentCursorEnabled !== "boolean" ||
        typeof browser.agentCursorName !== "string") {
        return null;
    }
    return {
        context: target,
        expectedConnectionId: browser.settingsConnectionId,
        enabled: browser.controlEnabled,
        agentCursorEnabled: browser.agentCursorEnabled,
        agentCursorName: browser.agentCursorName,
    };
}
function browserContextLabel(browser, { unavailableLabel = "Extension not connected" } = {}) {
    const consentRequired = browser.ready && browser.consentAccepted === false;
    const controlOff = browser.ready && !consentRequired && browser.controlEnabled === false;
    const unverified = browser.ready && (typeof browser.consentAccepted !== "boolean" || typeof browser.controlEnabled !== "boolean");
    const badge = browser.ready
        ? (consentRequired ? "Consent required" : controlOff ? "Automation off" : unverified ? "Settings unavailable" : "Ready")
        : unavailableLabel;
    const tone = browser.ready ? (consentRequired || controlOff || unverified ? "warn" : "good") : "neutral";
    return { consentRequired, badge, tone };
}
function renderBrowserPage() {
    const browser = state.status?.browser || {};
    const agent = browserContextStatus("agent");
    const user = browserContextStatus("user");
    const manager = browser.agentBrowser || {};
    const agentView = browserContextLabel(agent, {
        unavailableLabel: manager.pairing ? "Waiting for extension" : manager.setupComplete ? "Closed" : "Setup needed",
    });
    const userView = browserContextLabel(user, {
        unavailableLabel: "Chrome closed or not connected",
    });
    setBadge("agent-browser-page-badge", browserViewReady ? agentView.badge : "Checking…", browserViewReady ? agentView.tone : "neutral");
    setText("agent-browser-page-version", agent.extensionVersion || "—");
    setText("agent-browser-connected-at", formatDate(agent.connectedAt));
    setText("agent-browser-control-state", !browserViewReady ? "Checking…" : agentView.consentRequired
        ? "Consent required"
        : typeof agent.controlEnabled === "boolean"
            ? (agent.controlEnabled ? "Allowed" : "Off")
            : "Unavailable");
    const agentButton = $("open-agent-browser-button");
    agentButton.disabled = !browserViewReady || state.agentBrowserBusy || Boolean(agent.ready) || manager.supported === false;
    agentButton.textContent = localizeUiText(state.agentBrowserBusy ? "Opening…" : agent.ready ? "Agent Browser is open" : "Open Agent Browser");
    setText("agent-browser-note", !browserViewReady ? "Checking connection" : agentView.consentRequired
        ? "Open the Equinox Browser popup in Agent Browser, review the data-use disclosure, and enable browser control there."
        : agent.ready && agent.controlEnabled === false
            ? "Equinox Browser is connected in Agent Browser, but browser automation is turned off in that profile."
            : agent.ready && (agent.consentAccepted !== true || agent.controlEnabled !== true)
                ? "The connected browser settings could not be verified."
                : agent.ready
                    ? "Agent Browser is ready and is the default target for browser automation."
                    : manager.pairing
                        ? "Waiting for Equinox Browser to connect from the isolated Agent Browser profile."
                        : manager.setupComplete
                            ? "Agent Browser setup is complete and the isolated browser is currently closed. It will open automatically when an agent needs it."
                            : "On first use, Agent Browser opens Chrome Web Store inside the isolated profile so Equinox Browser can be installed there.");
    setBadge("browser-page-badge", browserViewReady ? userView.badge : "Checking…", browserViewReady ? userView.tone : "neutral");
    setText("browser-page-version", user.extensionVersion || "—");
    setText("browser-connected-at", formatDate(user.connectedAt));
    setText("browser-control-state", !browserViewReady ? "Checking…" : userView.consentRequired
        ? "Consent required"
        : typeof user.controlEnabled === "boolean"
            ? (user.controlEnabled ? "Allowed" : "Off")
            : "Unavailable");
    const selected = browserContextStatus(state.browserSettingsTarget);
    const selectedView = browserContextLabel(selected, { unavailableLabel: "Extension not connected" });
    const baseline = browserSettingsFromStatus(state.browserSettingsTarget);
    if (!state.browserSettingsDirty)
        state.browserDraft = baseline ? { ...baseline } : null;
    const sameConnection = baseline && state.browserDraft?.expectedConnectionId === baseline.expectedConnectionId;
    const available = Boolean(selected.ready && sameConnection);
    const disabled = !available || state.browserSettingsBusy;
    const targetSelect = $("browser-settings-target");
    const controlToggle = $("browser-control-toggle");
    const cursorToggle = $("browser-cursor-toggle");
    const nameInput = $("browser-agent-name");
    const applyButton = $("apply-browser-settings");
    targetSelect.value = state.browserSettingsTarget;
    targetSelect.disabled = state.browserSettingsBusy;
    controlToggle.disabled = disabled || selectedView.consentRequired;
    cursorToggle.disabled = disabled;
    nameInput.readOnly = disabled;
    if (state.browserDraft) {
        controlToggle.checked = state.browserDraft.enabled;
        cursorToggle.checked = state.browserDraft.agentCursorEnabled;
        if (nameInput.value !== state.browserDraft.agentCursorName)
            nameInput.value = state.browserDraft.agentCursorName;
    }
    else {
        controlToggle.checked = false;
        cursorToggle.checked = false;
        nameInput.value = "";
    }
    applyButton.disabled = disabled || !state.browserSettingsDirty;
    applyButton.textContent = localizeUiText(state.browserSettingsBusy ? "Applying…"
        : state.browserSettingsTarget === "agent" ? "Apply to Agent Browser" : "Apply to Your Browser");
    $("discard-browser-draft").hidden = !state.browserSettingsDirty;
    $("discard-browser-draft").disabled = state.browserSettingsBusy;
    setText("browser-settings-note", !browserViewReady ? "Checking connection" : state.browserSettingsDirty && !available
        ? (baseline ? "The browser connection changed. Your draft is held here and cannot be applied to the new connection."
            : "The browser disconnected. Your draft is still here.")
        : selectedView.consentRequired
            ? "Open the Equinox Browser popup in the selected profile, review the data-use disclosure, and enable browser control there."
            : available
                ? "Settings apply immediately through Native Messaging and do not require an Equinox Local restart."
                : state.browserSettingsTarget === "agent"
                    ? (manager.setupComplete
                        ? "Open Agent Browser to manage settings for the already configured isolated profile."
                        : "Open Agent Browser and install Equinox Browser in that isolated profile to manage its settings.")
                    : "Connect Equinox Browser in Your Browser to manage its settings from Control Center.");
}
function activityTone(event) {
    if (event?.live)
        return "live";
    if (event?.severity === "critical" || event?.severity === "error" || ["failed", "reported_failure"].includes(event?.status))
        return "bad";
    if (event?.severity === "warn" || ["uncertain", "partial"].includes(event?.status))
        return "warn";
    if (["healthy", "recovered", "completed", "returned"].includes(event?.status))
        return "good";
    return "neutral";
}
const activityStatusLabels = { running: "Running", returned: "Returned", reported_failure: "Failed", failed: "Failed", in_progress: "Continued after return", partial: "Partial result", uncertain: "Uncertain result", completed: "Completed" };
function renderActivityRows(timeline, events, emptyText) {
    timeline.replaceChildren();
    if (events.length === 0) {
        const empty = document.createElement("div");
        empty.className = "activity-empty";
        empty.textContent = localizeUiText(emptyText);
        timeline.append(empty);
        return;
    }
    for (const event of events) {
        const item = document.createElement("article");
        item.className = "activity-item";
        const marker = document.createElement("span");
        marker.className = `activity-marker is-${activityTone(event)}`;
        marker.setAttribute("aria-hidden", "true");
        const body = document.createElement("div");
        body.className = "activity-body";
        const heading = document.createElement("div");
        heading.className = "activity-heading";
        const title = document.createElement("strong");
        const invocation = event.type === "harness.invocation" || event.type === "mcp.active";
        title.textContent = invocation ? String(event.message || "MCP call") : localizeRuntimeEventMessage(event.message || event.type || "Runtime event");
        const time = document.createElement("time");
        time.dateTime = event.timestamp || "";
        time.textContent = formatDate(event.timestamp);
        heading.append(title, time);
        const meta = document.createElement("div");
        meta.className = "activity-meta";
        meta.append(makeMiniBadge(invocation ? "MCP" : event.component || "runtime"), makeMiniBadge(activityStatusLabels[event.status] || event.status || event.severity || "info"));
        if (!invocation && !event.live)
            meta.append(makeMiniBadge(event.type || "event"));
        if (Number.isFinite(event.durationMs)) {
            const seconds = event.durationMs / 1000;
            meta.append(makeMiniBadge(seconds < 1 ? `${Math.round(event.durationMs)} ms` : `${seconds.toFixed(1)} s`));
        }
        body.append(heading, meta);
        item.append(marker, body);
        timeline.append(item);
    }
}
function renderActivity() {
    const controlCenter = state.health?.controlCenter || {};
    const active = state.activity.filter((event) => event.live === true);
    const recent = state.activity.filter((event) => event.live !== true);
    setText("request-count", String(controlCenter.requestCount ?? 0));
    setText("mutation-count", String(controlCenter.mutationCount ?? 0));
    setText("activity-event-count", String(recent.length));
    setText("live-activity-count", String(active.length) + (active.length === 30 ? "+" : ""));
    renderActivityRows($("live-activity-timeline"), active, "No active local calls or sessions. The assistant may still be thinking.");
    renderActivityRows($("activity-timeline"), recent, "No sanitized runtime events were recorded in the last six hours.");
}
function formatTurnBudgetDuration(ms) {
    if (!Number.isFinite(ms))
        return "—";
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
function turnBudgetStageFor(elapsedMs, budget) {
    const cutoffMs = budget.cutoffMinutes * 60_000;
    if (elapsedMs >= cutoffMs)
        return "overdue";
    if (elapsedMs >= (budget.checkpointMinutes ?? budget.cutoffMinutes - 2) * 60_000)
        return "finalize";
    if (elapsedMs >= (budget.warningMinutes ?? budget.cutoffMinutes - 4) * 60_000)
        return "checkpoint";
    return "running";
}
function renderTurnBudgetLive() {
    const budget = state.turnBudget || state.status?.turnBudget || null;
    if (!budget?.enabled) {
        setBadge("turn-budget-badge", "Off", "neutral");
        setText("turn-budget-elapsed", "—");
        setText("turn-budget-remaining", "—");
        setText("turn-budget-stage", "Disabled");
        setText("turn-budget-copy", "Turn Budget is disabled. Equinox Local will not add per-turn finalization guidance.");
        return;
    }
    const active = budget.active;
    if (!active) {
        setBadge("turn-budget-badge", `${budget.cutoffMinutes} ${state.language === "tr" ? "dk" : "min"}`, "good");
        setText("turn-budget-elapsed", "—");
        setText("turn-budget-remaining", "—");
        setText("turn-budget-stage", "Idle");
        setText("turn-budget-copy", "Waiting for a ChatGPT browser turn, or the first Equinox Local call when Browser is unavailable.");
        return;
    }
    const startedAtMs = Date.parse(active.startedAt);
    const elapsedMs = Number.isFinite(startedAtMs) ? Math.max(0, Date.now() - startedAtMs) : Number(active.elapsedMs) || 0;
    const remainingMs = Math.max(0, budget.cutoffMinutes * 60_000 - elapsedMs);
    const stage = turnBudgetStageFor(elapsedMs, budget);
    const presentation = {
        running: ["Running", "good"],
        checkpoint: ["Long-work warning", "warn"],
        finalize: ["Checkpoint preparation", "warn"],
        overdue: ["Cutoff reached", "bad"],
    }[stage];
    setBadge("turn-budget-badge", presentation[0], presentation[1]);
    setText("turn-budget-elapsed", formatTurnBudgetDuration(elapsedMs));
    setText("turn-budget-remaining", formatTurnBudgetDuration(remainingMs));
    setText("turn-budget-stage", presentation[0]);
    setText("turn-budget-copy", active.source === "browser"
        ? "Bound to the current ChatGPT assistant turn through Equinox Browser."
        : "Using first-Local-call fallback because browser turn identity is unavailable.");
}
function renderTurnBudget() {
    const draft = state.turnBudgetDraft || { enabled: true, warningMinutes: 18, checkpointMinutes: 20, cutoffMinutes: 22, fallbackResetMinutes: 2, autoContinueMaxHops: 20 };
    const enabled = $("turn-budget-enabled");
    const cutoff = $("turn-budget-cutoff");
    const warning = $("turn-budget-warning");
    const checkpoint = $("turn-budget-checkpoint");
    const fallbackReset = $("turn-budget-fallback-reset");
    const autoContinueMaxHops = $("auto-continue-max-hops");
    const save = $("save-turn-budget-button");
    if (enabled)
        enabled.checked = draft.enabled !== false;
    for (const [control, value] of [[warning, draft.warningMinutes ?? 18], [checkpoint, draft.checkpointMinutes ?? 20]]) {
        if (control) {
            if (document.activeElement !== control)
                control.value = String(value);
            control.disabled = draft.enabled === false || state.turnBudgetBusy;
        }
    }
    if (cutoff) {
        if (document.activeElement !== cutoff)
            cutoff.value = String(draft.cutoffMinutes ?? 22);
        cutoff.disabled = draft.enabled === false || state.turnBudgetBusy;
    }
    if (fallbackReset) {
        if (document.activeElement !== fallbackReset)
            fallbackReset.value = String(draft.fallbackResetMinutes || 2);
        fallbackReset.max = String(draft.cutoffMinutes || 22);
        fallbackReset.disabled = draft.enabled === false || state.turnBudgetBusy;
    }
    if (autoContinueMaxHops) {
        if (document.activeElement !== autoContinueMaxHops)
            autoContinueMaxHops.value = String(draft.autoContinueMaxHops || 20);
        autoContinueMaxHops.disabled = state.turnBudgetBusy;
    }
    const managedLimit = $("managed-chat-limit");
    if (managedLimit) {
        if (document.activeElement !== managedLimit)
            managedLimit.value = String(draft.managedChatLimit ?? 0);
        managedLimit.disabled = state.turnBudgetBusy;
    }
    const admission = state.status?.taskAdmission;
    const occupancy = $("managed-chat-occupancy");
    occupancy.textContent = admission ? [
        admission.occupied + (admission.limit ? " / " + admission.limit : "") + " " + localizeUiText("occupied"),
        admission.queued + " " + localizeUiText("waiting"),
        ...(admission.partial ? [localizeUiText("Browser coverage incomplete")] : []),
    ].join(" · ") : localizeUiText("Chat occupancy unavailable");
    const workerLimit = $("worker-limit");
    if (workerLimit) {
        if (document.activeElement !== workerLimit)
            workerLimit.value = String(draft.workerLimit ?? 2);
        workerLimit.disabled = state.turnBudgetBusy;
    }
    if (enabled)
        enabled.disabled = state.turnBudgetBusy;
    if (save) {
        save.disabled = state.turnBudgetBusy || !state.turnBudgetDirty;
        save.textContent = localizeUiText(state.turnBudgetBusy ? "Saving…" : "Save Turn Budget");
    }
    renderTurnBudgetLive();
}
function renderAgentControl() {
    const control = state.status?.agentControl || {};
    const paused = control.paused === true || control.state === "PAUSED";
    const known = liveStatusAvailable && agentStatusKnown && !agentSafetyPending;
    const activeWork = control.activeWork || {};
    $("agent-pause-banner").hidden = !paused;
    setBadge("agent-control-badge", !known ? "Unavailable" : paused ? "Paused" : "Active", !known ? "warn" : paused ? "warn" : "good");
    setText("agent-control-copy", !known ? "Agent status unavailable." : paused
        ? "Agent mutations are paused. Read-only status remains available until you resume."
        : "Agent mutations are active. Emergency Stop is available in Settings.");
    setText("active-terminal-count", String(activeWork.terminals ?? 0));
    setText("active-process-count", String(activeWork.processes ?? 0));
    setText("active-work-count", String(activeWork.total ?? 0));
    if (state.activeSection === "permissions")
        renderTurnBudget();
    setText("settings-agent-state", !known ? "Agent status unavailable." : paused ? "Agent mutations are paused." : "Agent mutations are active.");
    const button = $("agent-control-button");
    if (!button)
        return;
    const canResume = known && paused;
    button.disabled = !agentOwnerReceipt || state.agentControlBusy || !!agentSafetyPending;
    button.className = canResume ? "button primary compact" : "button danger compact";
    button.textContent = localizeUiText(agentSafetyPending ? (agentSafetyPending === "resume" ? "Resuming agent…" : "Stopping agent…")
        : state.agentControlBusy ? (canResume ? "Resuming agent…" : "Stopping agent…")
            : (canResume ? "Resume agent" : "Emergency stop"));
    button.title = button.textContent || "";
    button.setAttribute("aria-label", button.title);
}
function renderRuntimeRestartControl() {
    const button = $("restart-runtime-button");
    if (!button)
        return;
    button.disabled = !liveStatusAvailable || state.restartBusy || state.turnBudgetBusy || !state.status?.server?.pid;
    button.textContent = localizeUiText(state.restartBusy ? "Restarting…"
        : state.turnBudgetDirty ? "Save Turn Budget and restart" : "Restart runtime");
}
function taskStatusPresentation(status) {
    if (status === "active")
        return { label: "Active", tone: "good" };
    if (status === "completed")
        return { label: "Completed", tone: "neutral" };
    if (status === "cancelled")
        return { label: "Cancelled", tone: "bad" };
    return { label: String(status || "Unknown"), tone: "neutral" };
}
function continuationPresentation(continuation) {
    if (!continuation)
        return { label: "Not armed", tone: "neutral" };
    const map = {
        armed: ["Waiting", "warn"], delivering: ["Delivering", "warn"], delivered: ["Delivered", "good"],
        cancelled: ["Cancelled", "neutral"], expired: ["Expired", "neutral"], failed: ["Failed", "bad"],
    };
    const item = map[continuation.status] || [String(continuation.status || "Not armed"), "neutral"];
    return { label: item[0], tone: item[1] };
}
function taskTargetLabel(continuation) {
    const target = continuation?.target;
    if (!target)
        return localizeUiText("No browser target");
    const context = target.browserContext === "native" ? "Native Chat" : target.browserContext === "agent" ? "Agent Browser" : "Your Browser";
    if (target.browserContext === "native" && continuation.status === "armed" && state.status?.nativeChat?.connected && state.status.nativeChat.viewVisible === false) {
        return localizeUiText("Native Chat · Waiting for Chat view");
    }
    return `${localizeUiText(context)} · ${String(target.title || "ChatGPT").slice(0, 72)}`;
}
function freshResumeReasonMessage(freshResume) {
    const reason = String(freshResume?.reason || "");
    if (freshResume?.status === "ambiguous") {
        if (reason.includes("runtime_restart"))
            return "Equinox restarted after browser mutation started, so the handoff could not be proven. It will not retry automatically.";
        if (reason.includes("emergency_stop"))
            return "Emergency Stop interrupted the handoff after browser mutation started. Equinox will not retry it automatically.";
        if (reason === "resume_guard_failed")
            return "A safety guard stopped the handoff after browser mutation started. Equinox will not retry it automatically.";
        if (reason.startsWith("browser_"))
            return "The browser handoff could not be confirmed. Equinox will not retry it automatically.";
        return "The fresh-chat handoff became uncertain after browser mutation started. Equinox will not retry it automatically.";
    }
    if (freshResume?.status === "cancelled") {
        if (reason === "emergency_stop")
            return "Emergency Stop cancelled the handoff before browser mutation. The saved checkpoint is still available.";
        if (reason === "checkpoint_changed")
            return "The task checkpoint changed, so the pending fresh-chat handoff was cancelled. The latest checkpoint is ready to continue.";
        if (reason === "browser_source_unavailable")
            return "The source browser for the handoff was unavailable.";
        return "The fresh-chat handoff was cancelled before browser mutation. The saved checkpoint is still available.";
    }
    return "";
}
function freshResumeRecoveryPresentation(freshResume) {
    if (!freshResume || freshResume.status === "confirmed")
        return null;
    if (freshResume.status === "prepared")
        return {
            label: "Waiting", tone: "warn", title: "Fresh-chat handoff is waiting",
            message: freshResume.source?.browserContext === "native" && state.status?.nativeChat?.connected && state.status.nativeChat.viewVisible === false
                ? "Return to Chat to complete the pending handoff. The saved checkpoint is safe."
                : "Equinox will move this task after the current assistant turn finishes. You can cancel the handoff before browser mutation starts.",
            blocking: false, cancel: true, abandon: false,
        };
    if (freshResume.status === "creating")
        return {
            label: "In progress", tone: "warn", title: "Fresh-chat handoff is in progress",
            message: "Browser mutation has started. Equinox will not start another handoff while this transition is unresolved. Use Emergency Stop if you need to interrupt it.",
            blocking: true, cancel: false, abandon: false,
        };
    if (freshResume.status === "ambiguous")
        return {
            label: "Needs attention", tone: "bad", title: "Fresh-chat handoff needs attention",
            message: freshResumeReasonMessage(freshResume), blocking: true, cancel: false, abandon: true,
        };
    if (freshResume.status === "cancelled")
        return {
            label: "Recoverable", tone: "warn", title: "Fresh-chat handoff stopped",
            message: freshResumeReasonMessage(freshResume), blocking: false, cancel: false, abandon: false,
        };
    return null;
}
function taskReturnReason(task) {
    if (task.humanInput)
        return "A human reply is saved for the next continuation.";
    const c = task.continuation;
    if (c?.status === "armed") {
        if (c.target?.browserContext === "native" && state.status?.nativeChat?.viewVisible === false)
            return "Auto Continue is waiting for the Assistant view.";
        return "Auto Continue is armed for the saved conversation.";
    }
    if (c?.status === "delivering")
        return "A continuation is being delivered.";
    const reason = String(c?.reason || "");
    const messages = {
        composer_not_empty: "A draft or attachment prevented Auto Continue.",
        human_interruption: "The observed user turn identity changed; Auto Continue stopped.",
        turn_identity_unavailable: "The original turn identity could not be verified.",
        conversation_changed: "The bound conversation changed.",
        assistant_turn_changed: "The assistant turn changed.",
        browser_target_unavailable: "The bound browser was unavailable.",
        missing_browser_target: "No verified browser target was available.",
        agent_paused: "Agent execution was paused.",
        checkpoint_changed: "The checkpoint changed.",
        browser_delivery_ambiguous_error: "Continuation delivery could not be confirmed.",
        browser_delivery_unconfirmed: "Continuation delivery could not be confirmed.",
        duplicate_delivery_prevented: "A duplicate continuation was prevented.",
        delivery_guard_failed: "Continuation safety checks failed.",
    };
    if (reason)
        return messages[reason] ?? (localizeUiText("Continuation stopped") + " · " + reason.slice(0, 120));
    if (c?.status === "expired")
        return "The continuation window expired.";
    if (c?.status === "delivered")
        return "The last continuation was delivered.";
    return "Continue manually from the saved checkpoint.";
}
function admissionPresentation(task) {
    if (task?.admission?.bridge?.status === "reserved")
        return ["Delivering", "warn"];
    if (task?.admission?.status === "queued")
        return ["Capacity queued", "warn"];
    if (state.status?.taskAdmission?.workingTaskIds?.includes(task?.taskId))
        return ["Working", "warn"];
    if (task?.admission?.status === "sleeping")
        return ["Sleeping", "neutral"];
    return task?.chatBinding ? ["Conversation saved", "neutral"] : ["Ready to start", "neutral"];
}
function renderAdmission(task, editable) {
    const reserved = task?.admission?.bridge?.status === "reserved";
    const sleeping = task?.admission?.status === "sleeping";
    const uncertain = task?.admission?.lastUncertainBridge;
    const workerBound = Boolean(task?.worker && task.chatBinding);
    const showStart = Boolean(task?.worker && !workerBound && !reserved);
    const showSleep = workerBound && !sleeping;
    $("task-admission-section").hidden = task?.status !== "active" ||
        (!showStart && !showSleep && !reserved && !uncertain);
    $("task-admission-start").hidden = !showStart;
    $("task-admission-start").disabled = !editable || reserved;
    $("task-admission-sleep").hidden = !showSleep;
    $("task-admission-sleep").disabled = !editable || reserved;
    setText("task-admission-note", reserved ? "A chat operation is in progress." : uncertain ?
        "An earlier send could not be confirmed. Inspect the conversation before retrying." : "");
}
async function changeAdmission(action) {
    const task = currentTaskRecord();
    if (!task?.worker || task.status !== "active" || state.taskBusy || state.taskDraftDirty)
        return;
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        const result = await mutationJson("/api/v1/tasks/" + encodeURIComponent(task.taskId) + "/admission", "POST", { action, expectedRevision: task.checkpointRevision, expectedAdmissionRevision: task.admission?.revision ?? 0 });
        if (result.task?.taskId !== task.taskId)
            throw new Error("The managed admission could not be confirmed.");
        replaceTaskInState(result.task);
        showToast(action === "start" ? (result.started ? "Worker started." : "Worker start could not be confirmed.") : "Worker sleeping.");
        clearError();
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.taskBusy = false;
        state.taskReadGeneration += 1;
        renderTasks();
    }
}
const GOAL_STATUS = { running: ["Running", "good"], paused: ["Paused", "neutral"], reached: ["Goal reached", "good"], stopped: ["Stopped", "neutral"], exhausted: ["Budget exhausted", "warn"] };
const goalDrafts = new Map();
let goalDraftTask = "";
function switchGoalDraft(task) {
    const id = task?.taskId ?? "";
    if (goalDraftTask === id)
        return;
    if (goalDraftTask) {
        goalDrafts.set(goalDraftTask, { objective: String($("task-goal-input").value), reviewer: $("task-goal-reviewer").checked, reviewerModel: String($("task-goal-reviewer-model").value), open: $("task-goal-config").open });
        for (const key of goalDrafts.keys())
            if (!state.tasks.some((item) => item.taskId === key))
                goalDrafts.delete(key);
    }
    goalDraftTask = id;
    const draft = goalDrafts.get(id);
    $("task-goal-input").value = draft?.objective ?? task?.goal?.objective ?? task?.objective ?? "";
    $("task-goal-reviewer").checked = draft?.reviewer ?? task?.goal?.reviewer === true;
    $("task-goal-reviewer-model").value = draft?.reviewerModel ?? task?.goal?.reviewerModel ?? "";
    $("task-goal-reviewer-model-field").hidden = !$("task-goal-reviewer").checked;
    $("task-goal-config").open = draft?.open ?? false;
}
function goalBudgetExhausted(goal) {
    return Boolean(goal.deadline && Date.now() >= Date.parse(goal.deadline)) || (goal.turns >= Math.min(goal.maxTurns ?? Infinity, state.turnBudget?.autoContinueMaxHops ?? 20));
}
function renderGoal(prefix, task, editable = false) {
    const detail = prefix === "task-goal", goal = task?.goal, active = task?.status === "active";
    if (detail)
        switchGoalDraft(task?.worker ? null : task);
    const section = $(prefix + "-section");
    section.hidden = !task?.taskId || Boolean(task.worker) || (!goal && (!detail || !active || !task.chatBinding));
    if (section.hidden)
        return;
    const pausedGlobally = state.status?.agentControl?.paused === true || state.status?.agentControl?.state === "PAUSED";
    const exhausted = goal && goalBudgetExhausted(goal);
    const report = goal?.report;
    const pending = Boolean(goal?.pendingDelivery);
    const presentation = goal ? (GOAL_STATUS[exhausted && goal.status === "running" && !pending ? "exhausted" : goal.status] ?? ["Needs review", "warn"]) : ["Manual mode", "neutral"];
    setBadge(prefix + "-status", presentation[0], presentation[1]);
    setText(prefix + "-note", !goal ? "Set an objective for this conversation." : pending ? "A continuation delivery is reserved. Wait for its receipt." : goal.status === "reached" ? "The objective was reported met." : goal.status === "stopped" ? "Goal automation has stopped." : exhausted ? "The goal limit is exhausted." : goal.status === "paused" ? "Goal automation is paused." : pausedGlobally ? "Agent mutations are paused." : task.continuation?.goalDirected && task.continuation.status === "armed" ? "A goal follow-up is queued." : "Goal follow-ups use the saved conversation and Auto Continue limits.");
    if (detail) {
        $("task-goal-details").hidden = !goal;
        $("task-goal-config").hidden = !active || Boolean(goal && !["reached", "stopped", "exhausted"].includes(goal.status) && !exhausted) || pending;
        for (const id of ["input", "configure", "reviewer", "reviewer-model"])
            $("task-goal-" + id).disabled = !editable || pausedGlobally || task.admission?.bridge?.status === "reserved" || task.continuation?.status === "delivering" || ["creating", "ambiguous"].includes(task.freshResume?.status);
    }
    if (!goal)
        return;
    $(prefix + "-objective").textContent = goal.objective;
    if (detail) {
        const node = $("task-goal-review-status"), review = goal.review;
        node.hidden = !goal.reviewer;
        node.textContent = goal.reviewer ? localizeUiText("Goal Reviewer") + " · " + localizeUiText({ queued: "Waiting for a free chat slot", reserved: "Starting review", waiting: "Review in progress", ready: "Review findings", unavailable: "Review unavailable", skipped: "Review skipped" }[review?.status] ?? "Enabled") + (review?.findings ? "\n" + review.findings : "") : "";
    }
    const budget = $(prefix + "-budget");
    const metrics = [[String(goal.turns) + (goal.maxTurns ? " / " + goal.maxTurns : ""), "Additional turns"]];
    if (goal.deadline) {
        const remaining = Math.max(0, Math.ceil((Date.parse(goal.deadline) - Date.now()) / 60000));
        metrics.push([remaining + " " + localizeUiText("min"), "Time remaining"]);
    }
    const metricKey = JSON.stringify([state.language, metrics]);
    if (budget.dataset.key !== metricKey) {
        budget.dataset.key = metricKey;
        budget.replaceChildren();
        for (const [value, label] of metrics) {
            const box = document.createElement("div");
            box.className = "goal-metric";
            const strong = document.createElement("strong");
            strong.textContent = value ?? "";
            const caption = document.createElement("span");
            caption.textContent = localizeUiText(label);
            box.append(strong, caption);
            budget.append(box);
        }
    }
    if (!detail)
        return;
    $("task-goal-next").hidden = !report?.next;
    $("task-goal-next").textContent = report?.next ? localizeUiText("Reported next step") + ": " + report.next : "";
    const blocked = task.admission?.bridge?.status === "reserved" || task.continuation?.status === "delivering" || pending || ["creating", "ambiguous"].includes(task.freshResume?.status);
    for (const action of ["pause", "resume", "stop"]) {
        const control = $("task-goal-" + action);
        control.hidden = !active || !(action === "pause" ? goal.status === "running" && !exhausted : action === "resume" ? goal.status === "paused" && !exhausted : !["reached", "stopped"].includes(goal.status));
        control.disabled = !editable || blocked || Boolean(action === "resume" && (pausedGlobally || task.admission?.status === "sleeping"));
    }
}
let scheduleDraftKey = "";
function renderTaskSchedule(task, editable) {
    const section = $("task-schedule-section"), schedule = task?.schedule;
    section.hidden = !task?.taskId || Boolean(task.worker) || (!schedule && (task.status !== "active" || !task.chatBinding));
    if (section.hidden) {
        scheduleDraftKey = "";
        return;
    }
    const pending = Boolean(schedule?.last && ["queued", "reserved"].includes(schedule.last.status));
    const status = schedule?.last?.status === "ambiguous" ? ["Unconfirmed", "warn"] : schedule?.enabled ? [pending ? "Waiting for delivery" : "Scheduled", "good"] : schedule?.last?.status === "sent" ? ["Sent", "neutral"] : ["Disabled", "neutral"];
    setBadge("task-schedule-status", status[0], status[1]);
    setText("task-schedule-note", !schedule ? "Schedule an instruction in this saved conversation." : schedule.last?.status === "ambiguous" ? "Scheduled delivery could not be confirmed. This occurrence will not be replayed." : schedule.last?.status === "queued" && schedule.last.armId ? "Waiting for the current turn or available capacity." : schedule.last?.status === "queued" ? "Waiting for the exact bound conversation." : schedule.last?.status === "reserved" ? "Delivery is reserved; cancellation cannot recall an already started request." : schedule.enabled ? "Scheduled instructions use the existing Auto Continue controls." : "No further scheduled occurrence will be started.");
    $("task-schedule-details").hidden = !schedule;
    const config = $("task-schedule-config");
    config.hidden = task.status !== "active" || !task.chatBinding || pending;
    const key = task.taskId + ":" + (schedule?.id ?? "new");
    if (scheduleDraftKey !== key) {
        scheduleDraftKey = key;
        config.open = false;
        const start = new Date(Date.now() + 600000);
        const local = new Date(start.getTime() - start.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        $("task-schedule-start").value = schedule?.localStart ?? local;
        $("task-schedule-zone").value = schedule?.timeZone ?? localZone;
        $("task-schedule-interval").value = String(schedule?.intervalHours ?? 1);
        $("task-schedule-repeat").value = schedule?.repeat ?? "once";
        $("task-schedule-missed").value = schedule?.missed ?? "skip";
        $("task-schedule-instruction").value = schedule?.text ?? "";
    }
    const paused = state.status?.agentControl?.paused === true || state.status?.agentControl?.state === "PAUSED";
    const reserved = task.admission?.bridge?.status === "reserved" || task.continuation?.status === "delivering";
    $("task-schedule-interval-field").hidden = $("task-schedule-repeat").value !== "hours";
    for (const id of ["start", "repeat", "interval", "zone", "missed", "instruction", "save"])
        $("task-schedule-" + id).disabled = !editable || paused || pending || reserved;
    if (schedule) {
        const scheduleDate = (value) => new Intl.DateTimeFormat(state.language === "tr" ? "tr-TR" : "en-US", { timeZone: schedule.timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
        setText("task-schedule-next", schedule.nextDueAt ? scheduleDate(schedule.nextDueAt) : "None");
        setText("task-schedule-recurrence", schedule.repeat === "hours" ? localizeUiText("Hourly") + " (" + schedule.intervalHours + "h)" : schedule.repeat === "weekdays" ? "Weekdays" : schedule.repeat === "daily" ? "Daily" : schedule.repeat === "weekly" ? "Weekly" : "Once");
        $("task-schedule-zone-value").textContent = schedule.timeZone;
        const labels = { queued: "Waiting for delivery", reserved: "Reserved", sent: "Sent", skipped: "Skipped", cancelled: "Cancelled", ambiguous: "Unconfirmed" };
        setText("task-schedule-last", schedule.last ? localizeUiText(labels[schedule.last.status] ?? "Unknown") + " · " + scheduleDate(schedule.last.dueAt) : "None");
        $("task-schedule-text").textContent = schedule.text;
        $("task-schedule-run").hidden = !schedule.enabled;
        $("task-schedule-run").disabled = !editable || paused || pending || reserved || task.admission?.status === "sleeping";
        $("task-schedule-toggle").hidden = !schedule.enabled;
        setText("task-schedule-toggle", schedule.paused ? "Resume schedule" : "Pause schedule");
        $("task-schedule-toggle").disabled = !editable || Boolean(schedule.paused && paused);
        if (schedule.paused)
            setBadge("task-schedule-status", "Paused", "neutral");
        $("task-schedule-cancel").hidden = !schedule.enabled && !pending;
        $("task-schedule-cancel").disabled = !editable;
    }
}
async function changeTaskSchedule(action) {
    const task = currentTaskRecord();
    if (!task || task.status !== "active" || task.worker || state.taskBusy || state.taskDraftDirty)
        return;
    let configuration;
    if (action === "configure") {
        configuration = { localStart: String($("task-schedule-start").value), repeat: String($("task-schedule-repeat").value), missed: String($("task-schedule-missed").value), text: String($("task-schedule-instruction").value).trim() };
        configuration.timeZone = String($("task-schedule-zone").value).trim();
        if (configuration.repeat === "hours")
            configuration.intervalHours = Number($("task-schedule-interval").value);
        if (!configuration.localStart || !configuration.text || !configuration.timeZone) {
            showError(new Error("Enter a start time and instruction."));
            return;
        }
    }
    state.taskBusy = true;
    state.taskReadGeneration++;
    renderTasks();
    try {
        const result = await mutationJson("/api/v1/tasks/" + encodeURIComponent(task.taskId) + "/schedule", "POST", { action, expectedRevision: task.checkpointRevision, expectedScheduleRevision: task.schedule?.revision ?? 0, ...(configuration ? { configuration } : {}) });
        if (result.task?.taskId !== task.taskId)
            throw new Error("Schedule update could not be confirmed.");
        replaceTaskInState(result.task);
        showToast(result.outcome === "blocked" ? "Schedule is blocked by current task state." : result.outcome === "waiting" ? "No new occurrence was queued." : "Schedule updated.");
        clearError();
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.taskBusy = false;
        state.taskReadGeneration++;
        renderTasks();
    }
}
async function changeGoal(action) {
    const task = currentTaskRecord();
    if (!task || task.status !== "active" || task.worker || state.taskBusy || state.taskDraftDirty)
        return;
    let configuration;
    if (action === "configure") {
        configuration = { objective: String($("task-goal-input").value).trim(), reviewer: $("task-goal-reviewer").checked };
        const reviewerModel = String($("task-goal-reviewer-model").value).trim();
        if (configuration.reviewer && reviewerModel)
            configuration.reviewerModel = reviewerModel;
        if (!configuration.objective || configuration.objective.length > 1600) {
            showError(new Error("Enter a goal objective."));
            return;
        }
    }
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        const result = await mutationJson("/api/v1/tasks/" + encodeURIComponent(task.taskId) + "/goal", "POST", { action, expectedRevision: task.checkpointRevision, expectedGoalRevision: task.goal?.revision ?? 0, ...(configuration ? { configuration } : {}) });
        if (result.task?.taskId !== task.taskId)
            throw new Error("The goal update could not be confirmed.");
        replaceTaskInState(result.task);
        if (action === "configure") {
            goalDrafts.delete(task.taskId);
            $("task-goal-config").open = false;
        }
        showToast(result.followUp === "not_armed" ? "Goal saved. Follow-up could not be armed in the saved conversation." : "Goal updated.");
        clearError();
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.taskBusy = false;
        state.taskReadGeneration += 1;
        renderTasks();
    }
}
function workerPresentation(task) {
    if (task?.status === "completed")
        return ["Completed", "good"];
    if (task?.status === "cancelled")
        return ["Cancelled", "neutral"];
    if (task?.worker && !task.chatBinding && task.admission?.bridge?.status !== "reserved" && (!task.admission || task.admission.status === "idle"))
        return ["Ready to start", "neutral"];
    return admissionPresentation(task);
}
let workerDraftKey = "";
const workerDrafts = new Map();
function switchWorkerDraft(taskId) {
    if (workerDraftKey === taskId)
        return;
    if (workerDraftKey) {
        workerDrafts.set(workerDraftKey, { message: String($("task-worker-message").value ?? "") });
        for (const key of workerDrafts.keys())
            if (!state.tasks.some((task) => task.taskId === key))
                workerDrafts.delete(key);
    }
    workerDraftKey = taskId;
    const draft = workerDrafts.get(taskId);
    $("task-worker-message").value = draft?.message ?? "";
}
function renderWorkers(prefix, task, editable = false) {
    const section = $(prefix + "-section"), isDetail = prefix === "task-worker";
    section.hidden = !task?.taskId;
    if (!task?.taskId) {
        if (isDetail)
            switchWorkerDraft("");
        return;
    }
    const worker = task.worker;
    const children = state.tasks.filter((child) => child.worker?.parentTaskId === task.taskId);
    const [label, tone] = worker ? workerPresentation(task) : [String(children.length), "neutral"];
    setBadge(prefix + "-status", label, tone);
    setText(prefix + "-summary", worker ? "Independent worker in the native Assistant." : children.length ? "Open a worker to see its brief and conversation." : "No worker proposals for this task.");
    const list = $(prefix + "-list");
    list.hidden = Boolean(worker) || !children.length;
    // Rebuild only on changes to avoid taking keyboard focus from worker rows.
    const key = JSON.stringify([state.language, state.taskBusy, children.map((child) => [child.taskId, child.worker?.title, workerPresentation(child)])]);
    if (list.dataset.key !== key) {
        list.dataset.key = key;
        list.replaceChildren();
        for (const child of children) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "worker-list-row";
            button.disabled = state.taskBusy;
            const name = document.createElement("span");
            name.textContent = child.worker?.title ?? child.title;
            const badge = document.createElement("span");
            const [label, tone] = workerPresentation(child);
            badge.className = "badge " + tone;
            badge.textContent = localizeUiText(label);
            button.append(name, badge);
            button.addEventListener("click", () => { if (!isDetail) {
                void selectTask(child.taskId).then(() => { if (state.selectedTaskId === child.taskId)
                    switchSection("tasks", { remember: true }); }).catch(showError);
                return;
            } void selectTask(child.taskId); });
            list.append(button);
        }
    }
    if (!isDetail)
        return;
    $("task-worker-detail").hidden = !worker;
    if (!worker) {
        switchWorkerDraft("");
        return;
    }
    switchWorkerDraft(task.taskId);
    $("task-worker-brief").textContent = worker.brief;
    $("task-worker-model").textContent = (worker.modelChoice || localizeUiText("Provider default")) + (worker.effortLevel !== undefined ? " · " + localizeUiText("Effort") + " " + worker.effortLevel : "") + " · " + localizeUiText(task.chatBinding?.browserContext === "user" ? "Your Browser" : "Native Chat");
    const active = task.status === "active", sleeping = task.admission?.status === "sleeping", bound = Boolean(task.chatBinding);
    const reserved = task.admission?.bridge?.status === "reserved";
    setText("task-worker-note", !bound ? "Start this worker to open its conversation." : sleeping ? "Sending a message wakes this worker." : "Messages go to this worker’s saved conversation.");
    $("task-worker-parent").disabled = state.taskBusy;
    $("task-worker-message-section").hidden = !active || !bound;
    $("task-worker-send").disabled = !editable || reserved;
    $("task-worker-message").disabled = !editable || reserved;
}
async function sendWorkerMessage() {
    const task = currentTaskRecord(), worker = task?.worker;
    if (!task || !worker || task.status !== "active" || state.taskBusy || state.taskDraftDirty)
        return;
    const text = String($("task-worker-message").value).trim();
    if (!text)
        return;
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        const result = await mutationJson("/api/v1/tasks/" + encodeURIComponent(task.taskId) + "/worker", "POST", {
            action: "message", expectedRevision: task.checkpointRevision, expectedWorkerRevision: worker.revision,
            text, expectedAdmissionRevision: task.admission?.revision ?? 0,
        });
        if (result.task?.taskId !== task.taskId)
            throw new Error("The worker update could not be confirmed.");
        replaceTaskInState(result.task);
        if (result.confirmed !== true)
            throw new Error("Worker message was not confirmed. Inspect the saved conversation before any retry.");
        $("task-worker-message").value = "";
        showToast("Worker instruction sent.");
        clearError();
    }
    catch (error) {
        showError(error);
        try {
            const refreshed = await requestJson("/api/v1/tasks/" + encodeURIComponent(task.taskId));
            if (refreshed.task?.taskId === task.taskId)
                replaceTaskInState(refreshed.task);
        }
        catch { /* Keep the original error visible. */ }
    }
    finally {
        state.taskBusy = false;
        state.taskReadGeneration += 1;
        renderTasks();
    }
}
const HUMAN_STEP_STATUS = { open: ["Waiting for you", "warn"], done: ["Done", "good"], skipped: ["Skipped", "neutral"], cancelled: ["Cancelled", "neutral"] };
let humanStepDraftKey = "";
function renderHumanStep(prefix, task, editable = false) {
    const step = task?.humanStep;
    const presentation = step ? HUMAN_STEP_STATUS[step.status] : null;
    const section = $(prefix + "-section");
    section.hidden = !presentation;
    if (!presentation) {
        $(prefix + "-purpose").textContent = "";
        $(prefix + "-instructions").textContent = "";
        $(prefix + "-result").textContent = "";
    }
    else {
        section.dataset.status = step.status;
        setBadge(prefix + "-status", presentation[0], presentation[1]);
        $(prefix + "-purpose").textContent = step.purpose;
        $(prefix + "-instructions").textContent = step.instructions;
        const result = $(prefix + "-result");
        result.hidden = step.status === "open";
        result.textContent = step.status === "open" ? "" : [localizeUiText(presentation[0]), formatDate(step.resolvedAt), step.note ?? ""].filter(Boolean).join(" · ");
    }
    if (prefix === "task-human-step") {
        const key = presentation ? task.taskId + ":" + step.stepId : "";
        if (humanStepDraftKey !== key) {
            humanStepDraftKey = key;
            $("task-human-step-note").value = "";
            $("task-human-step-resume").checked = true;
        }
        const command = typeof step?.command === "string" ? step.command : "";
        $("task-human-step-command-wrap").hidden = !command;
        $("task-human-step-command").textContent = command;
        $("task-human-step-directory").textContent = command ? [step.projectId, step.workingDirectory].filter(Boolean).join(" / ") : "";
        $("task-human-step-copy").disabled = !command || !window.equinoxShell?.copyText;
        $("task-human-step-actions").hidden = step?.status !== "open";
        for (const id of ["task-human-step-done", "task-human-step-skip", "task-human-step-note"])
            $(id).disabled = !editable || step?.status !== "open";
        $("task-human-step-resume-option").hidden = !task?.chatBinding;
        $("task-human-step-resume").disabled = !editable || step?.status !== "open" || !task?.chatBinding;
    }
    else
        $("assistant-human-step-review").hidden = !presentation || step.status !== "open";
}
async function resolveSelectedHumanStep(outcome) {
    const task = currentTaskRecord(), step = task?.humanStep;
    if (!task || task.status !== "active" || step?.status !== "open" || state.taskBusy || state.taskDraftDirty)
        return;
    const note = $("task-human-step-note").value;
    const resume = Boolean(task.chatBinding) && $("task-human-step-resume").checked;
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        const result = await mutationJson("/api/v1/tasks/" + encodeURIComponent(task.taskId) + "/human-step/resolve", "POST", { stepId: step.stepId, expectedRevision: task.checkpointRevision, outcome, note, resume });
        if (result.task?.taskId !== task.taskId)
            throw new Error("The saved decision could not be confirmed.");
        replaceTaskInState(result.task);
        showToast(result.resume === "armed" ? "Decision saved. Continuation armed." : result.resume === "manual" ? "Decision saved. Continue manually." : "Decision saved. Continuation was not confirmed.");
        clearError();
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.taskBusy = false;
        state.taskReadGeneration += 1;
        renderTasks();
    }
}
const STEERING_STATUS = { queued: ["Queued", "neutral"], reserved: ["Delivering", "warn"], sent: ["Sent", "good"], cancelled: ["Cancelled", "neutral"], ambiguous: ["Unconfirmed", "bad"] };
const steeringViews = new Map();
const steeringBusy = new Set();
const steeringKeys = new Map();
function renderSteering(prefix, task, editable = false) {
    const section = $(prefix + "-section"), list = $(prefix + "-items"), input = $(prefix + "-input");
    const prior = steeringViews.get(prefix)?.task;
    if (prior?.taskId !== task?.taskId) {
        input.value = "";
        section.open = false;
        steeringKeys.delete(prefix);
    }
    steeringViews.set(prefix, { task, editable });
    const items = Array.isArray(task?.steering?.items) ? task.steering.items : [];
    const active = task?.status === "active";
    section.hidden = !task || (!active && !items.length);
    const queued = items.filter((i) => i.status === "queued");
    const uncertain = items.filter((i) => i.status === "ambiguous");
    const reserved = task?.admission?.bridge?.status === "reserved" || task?.continuation?.status === "delivering" || items.some((i) => i.status === "reserved");
    const writable = Boolean(active && editable && !reserved && !steeringBusy.has(prefix));
    const canQueue = writable && !task.worker && Boolean(task.chatBinding);
    setText(prefix + "-count", queued.length ? String(queued.length) + " " + localizeUiText("Queued") : uncertain.length ? localizeUiText("Unconfirmed") : "");
    const key = JSON.stringify([task?.taskId, task?.steering?.revision, state.language, writable]);
    if (steeringKeys.get(prefix) !== key) {
        steeringKeys.set(prefix, key);
        const scrollTop = list.scrollTop;
        list.replaceChildren();
        for (const item of items) {
            const status = STEERING_STATUS[item.status];
            if (!status)
                continue;
            const row = document.createElement("li"), head = document.createElement("div");
            head.className = "steering-item-head";
            const badge = document.createElement("span");
            badge.className = "badge " + status[1];
            badge.textContent = localizeUiText(status[0]);
            head.append(badge);
            if (item.status === "queued") {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "button secondary compact";
                button.textContent = localizeUiText("Cancel");
                button.disabled = !writable;
                button.addEventListener("click", () => void changeSteering(prefix, "cancel", item.id));
                head.append(button);
            }
            const copy = document.createElement("div");
            copy.className = "steering-item-text";
            copy.textContent = item.text;
            row.append(head, copy);
            list.append(row);
        }
        list.scrollTop = scrollTop;
    }
    input.disabled = !canQueue;
    $(prefix + "-enqueue").disabled = !canQueue || !input.value.trim();
    setText(prefix + "-note", reserved ? "Delivery reserved. Wait for confirmation." : queued.length ? "Instructions will send when the saved conversation is ready." : uncertain.length ? "An earlier steering send could not be confirmed. It will not be replayed." : !canQueue && active ? "Open a verified saved conversation to queue instructions." : "Up to 1,200 characters per instruction; 1,400 pending in total.");
}
async function changeSteering(prefix, action, itemId) {
    const view = steeringViews.get(prefix), task = view?.task;
    if (!task || !view?.editable || task.status !== "active" || steeringBusy.has(prefix))
        return;
    if (prefix === "task-steering" && (state.selectedTaskId !== task.taskId || state.taskBusy || state.taskDraftDirty))
        return;
    if (prefix === "assistant-steering" && (assistantTaskRecordId !== task.taskId || state.activeSection !== "chat" || $("assistant-task-panel").hidden))
        return;
    const text = $(prefix + "-input").value;
    if (action === "enqueue" && !text.trim())
        return;
    steeringBusy.add(prefix);
    if (prefix === "task-steering") {
        state.taskBusy = true;
        state.taskReadGeneration += 1;
    }
    renderSteering(prefix, task, view.editable);
    try {
        const result = await mutationJson("/api/v1/tasks/" + encodeURIComponent(task.taskId) + "/steering", "POST", { action, expectedRevision: task.checkpointRevision, expectedSteeringRevision: task.steering?.revision ?? 0, ...(action === "enqueue" ? { text } : itemId ? { itemId } : {}) });
        if (result.task?.taskId !== task.taskId)
            throw new Error("The steering action could not be confirmed. Refresh before retrying.");
        if (steeringViews.get(prefix)?.task?.taskId === task.taskId) {
            if (action === "enqueue")
                $(prefix + "-input").value = "";
            if (prefix === "task-steering" && state.selectedTaskId === task.taskId)
                replaceTaskInState(result.task);
            else
                renderSteering(prefix, result.task, true);
        }
        showToast(action === "enqueue" ? "Instructions queued for the next safe turn." : "Steering updated.");
        clearError();
    }
    catch (error) {
        showError(error);
    }
    finally {
        steeringBusy.delete(prefix);
        if (prefix === "task-steering") {
            state.taskBusy = false;
            state.taskReadGeneration += 1;
            renderTasks();
        }
        else {
            const current = steeringViews.get(prefix);
            if (current)
                renderSteering(prefix, current.task, current.editable);
            void refreshAssistantTaskPanel();
        }
    }
}
const LIVE_PLAN_STATUS = {
    pending: ["Pending", "·"], in_progress: ["In progress", "→"], done: ["Done", "✓"], blocked: ["Blocked", "!"],
};
const livePlanKeys = new Map();
function renderLiveTaskPlan(prefix, task) {
    const plan = task?.plan;
    const steps = Array.isArray(plan?.steps) ? plan.steps : [];
    const key = JSON.stringify([task?.taskId ?? null, plan?.revision ?? null, state.language, steps]);
    if (livePlanKeys.get(prefix) === key)
        return;
    livePlanKeys.set(prefix, key);
    const section = $(prefix + "-section"), list = $(prefix + "-steps");
    const scrollTop = list.scrollTop;
    section.hidden = steps.length === 0;
    list.replaceChildren();
    if (!steps.length) {
        setText(prefix + "-count", "");
        setText(prefix + "-updated", "");
        return;
    }
    const done = steps.filter((step) => step.status === "done").length;
    setText(prefix + "-count", String(done) + "/" + String(steps.length) + " " + localizeUiText("Done"));
    setText(prefix + "-updated", localizeUiText("Last updated") + " " + formatDate(plan.updatedAt));
    for (const step of steps) {
        const entry = LIVE_PLAN_STATUS[step.status];
        if (!entry)
            continue;
        const row = document.createElement("li");
        row.dataset.status = step.status;
        const marker = document.createElement("span");
        marker.className = "live-plan-icon";
        marker.setAttribute("aria-hidden", "true");
        marker.textContent = entry[1];
        const copy = document.createElement("div");
        copy.className = "live-plan-copy";
        const title = document.createElement("strong");
        title.className = "live-plan-title";
        title.textContent = step.title;
        const status = document.createElement("span");
        status.className = "live-plan-status";
        status.textContent = localizeUiText(entry[0]);
        copy.append(title, status);
        if (step.detail) {
            const detail = document.createElement("span");
            detail.className = "live-plan-detail";
            detail.textContent = step.detail;
            copy.append(detail);
        }
        row.append(marker, copy);
        list.append(row);
    }
    list.scrollTop = scrollTop;
}
const TASK_HISTORY_LABELS = {
    "continuation.armed": ["Continuation armed", "neutral"],
    "continuation.cancelled": ["Continuation cancelled", "neutral"],
    "continuation.expired": ["Continuation expired", "warn"],
    "continuation.delivery_reserved": ["Continuation delivery reserved", "warn"],
    "continuation.delivered": ["Continuation delivered", "good"],
    "continuation.delivery_failed": ["Continuation delivery unconfirmed", "bad"],
    "continuation.identity_missing": ["Waiting for original turn identity", "warn"],
    "continuation.identity_restored": ["Original turn identity restored", "good"],
    "continuation.identity_changed": ["Observed turn identity changed", "neutral"],
    "continuation.inspect_retry": ["Retrying a timed-out read", "warn"],
    "continuation.inspect_recovered": ["Bound conversation read recovered", "good"],
    "continuation.browser_reconnecting": ["Waiting for browser reconnection", "warn"],
    "continuation.browser_reconnected": ["Bound browser reconnected", "good"],
    "continuation.guard_failed": ["Continuation safety check stopped delivery", "warn"],
    "fresh_resume.prepared": ["Fresh-chat handoff prepared", "neutral"],
    "fresh_resume.mutation_reserved": ["Fresh-chat handoff reserved", "warn"],
    "fresh_resume.confirmed": ["Fresh-chat handoff confirmed", "good"],
    "fresh_resume.cancelled": ["Fresh-chat handoff cancelled", "neutral"],
    "fresh_resume.ambiguous": ["Fresh-chat handoff unconfirmed", "bad"],
    "fresh_resume.browser_started": ["Browser handoff started", "neutral"],
    "fresh_resume.browser_failed": ["Browser handoff failed", "bad"],
    "fresh_resume.guard_failed": ["Handoff safety check stopped the transition", "warn"],
};
const TASK_HISTORY_REASONS = {
    composer_not_empty: "A draft or attachment prevented Auto Continue.",
    human_interruption: "The observed user turn identity changed; Auto Continue stopped.",
    turn_identity_unavailable: "The original turn identity could not be verified.",
    conversation_changed: "The bound conversation changed.",
    assistant_turn_changed: "The assistant turn changed.",
    browser_target_unavailable: "The bound browser was unavailable.",
    browser_source_unavailable: "The source browser for the handoff was unavailable.",
    browser_transition_ambiguous_error: "The browser reported an error during the handoff.",
    chat_capacity_waiting: "Waiting for chat capacity.",
    assistant_turn_active: "The assistant was still responding.",
    missing_browser_target: "No verified browser target was available.",
    agent_paused: "Agent execution was paused.",
    checkpoint_changed: "The checkpoint changed.",
    browser_delivery_ambiguous_error: "Continuation delivery could not be confirmed.",
    browser_delivery_unconfirmed: "Continuation delivery could not be confirmed.",
    duplicate_delivery_prevented: "A duplicate continuation was prevented.",
    delivery_guard_failed: "Continuation safety checks failed.",
    ttl_expired: "The continuation window expired.",
    runtime_restart_ambiguous_delivery: "Runtime restarted after continuation delivery was reserved.",
    runtime_restart_ambiguous_resume: "Runtime restarted after the handoff was reserved.",
    emergency_stop: "Emergency Stop",
    emergency_stop_during_creating: "Emergency Stop interrupted the handoff.",
    agent_cancelled: "Cancelled by the agent.",
    human_cancelled: "Cancelled by the user.",
    agent_abandoned: "Recovery state cleared.",
    task_completed: "Task completed.",
    task_cancelled: "Task cancelled.",
    chat_rebound: "Task conversation was rebound.",
    human_input_received: "Human input received.",
    human_step_requested: "Waiting for a human step.",
    steering_cancelled: "The human cancelled queued steering.",
    steering_binding_changed: "Steering could not verify the saved conversation.",
    task_sleeping: "The human paused managed work for this task.",
    resume_guard_failed: "Fresh-chat handoff safety checks failed.",
    browser_transition_unconfirmed: "The browser handoff could not be confirmed.",
    duplicate_transition_prevented: "A duplicate handoff was prevented.",
    other_reason: "Another recorded reason.",
};
function renderTaskHistory(prefix, history, emptyMessage = "Recovery history unavailable.") {
    const list = $(prefix + "-events");
    const scrollTop = list.scrollTop;
    list.replaceChildren();
    setText(prefix + "-note", "");
    if (!history || !Array.isArray(history.events)) {
        setText(prefix + "-summary", emptyMessage);
        return;
    }
    const count = history.reservationCount ?? 0;
    const readRetries = history.observedReadRetries ?? 0;
    const stateLines = [];
    for (const [label, current] of [["Auto Continue", history.continuation], ["Fresh Chat Resume", history.freshResume]]) {
        if (!current)
            continue;
        const status = current.status === "prepared" ? "Prepared" : current.status === "creating" ? "Delivering" : current.status === "confirmed" ? "Confirmed" : current.status === "ambiguous" ? "Unconfirmed" : continuationPresentation(current).label;
        const reason = TASK_HISTORY_REASONS[current.reason];
        const elapsed = typeof current.elapsedMs === "number" ? " · " + formatTurnBudgetDuration(current.elapsedMs) : "";
        stateLines.push(localizeUiText(label) + ": " + localizeUiText(status) + elapsed + (reason ? " · " + localizeUiText(reason) : ""));
    }
    setText(prefix + "-summary", [...stateLines, history.events.length
            ? localizeUiText("Recorded delivery reservations") + ": " + String(count) + " · " + localizeUiText("Observed read retries") + ": " + String(readRetries) + " · " + localizeUiText("Last observed event") + " " + formatDate(history.lastEventAt)
            : localizeUiText("No recovery events retained.")].join("\n"));
    for (const event of history.events) {
        const presentation = TASK_HISTORY_LABELS[event.type];
        if (!presentation)
            continue;
        const row = document.createElement("li");
        row.dataset.tone = presentation[1];
        const title = document.createElement("strong");
        title.textContent = localizeUiText(presentation[0]);
        const time = document.createElement("time");
        time.textContent = formatDate(event.at);
        if (typeof event.at === "string")
            time.dateTime = event.at;
        row.append(title, time);
        if (event.reason && TASK_HISTORY_REASONS[event.reason]) {
            const reason = document.createElement("small");
            reason.textContent = localizeUiText(TASK_HISTORY_REASONS[event.reason]);
            row.append(reason);
        }
        if (typeof event.checkpointRevision === "number") {
            const revision = document.createElement("small");
            revision.textContent = localizeUiText("Checkpoint") + " " + String(event.checkpointRevision);
            row.append(revision);
        }
        list.append(row);
    }
    list.scrollTop = scrollTop;
    setText(prefix + "-note", history.more
        ? "Showing the latest retained events; older events are omitted. Reservations are not retries."
        : "Retained events from the last seven days, where available. Reservations are not retries.");
}
let taskHistoryId = null;
let taskHistoryEpoch = 0;
let taskHistoryBusy = false;
let taskHistoryData = null;
let taskHistoryLanguage = "";
function syncTaskHistory(taskId) {
    if (taskHistoryId !== taskId) {
        taskHistoryId = taskId;
        taskHistoryData = null;
        ++taskHistoryEpoch;
        $("task-history-details").open = false;
        renderTaskHistory("task-history", null, "Open to load recovery history.");
        $("task-history-refresh").disabled = false;
    }
    else if (taskHistoryData && taskHistoryLanguage !== state.language) {
        taskHistoryLanguage = state.language;
        renderTaskHistory("task-history", taskHistoryData);
    }
}
async function refreshTaskHistory() {
    const taskId = taskHistoryId;
    if (!taskId || state.selectedTaskId !== taskId || state.activeSection !== "tasks" || taskHistoryBusy || !$("task-history-details").open)
        return;
    taskHistoryBusy = true;
    const epoch = taskHistoryEpoch;
    $("task-history-refresh").disabled = true;
    if (!taskHistoryData)
        renderTaskHistory("task-history", null, "Loading recovery history…");
    try {
        const result = await requestJson("/api/v1/tasks/" + encodeURIComponent(taskId), { backgroundRefresh: true });
        if (epoch !== taskHistoryEpoch || state.selectedTaskId !== taskId || state.activeSection !== "tasks")
            return;
        taskHistoryData = result.task?.taskId === taskId && result.task?.recoveryHistory?.taskId === taskId ? result.task.recoveryHistory : null;
        taskHistoryLanguage = state.language;
        renderTaskHistory("task-history", taskHistoryData);
    }
    catch {
        if (epoch === taskHistoryEpoch) {
            taskHistoryData = null;
            renderTaskHistory("task-history", null);
        }
    }
    finally {
        taskHistoryBusy = false;
        $("task-history-refresh").disabled = false;
        if (epoch !== taskHistoryEpoch && state.activeSection === "tasks" && $("task-history-details").open)
            void refreshTaskHistory();
    }
}
function taskLines(value) {
    return String(value || "").split(/\r?\n/u).map((item) => item.trim()).filter(Boolean);
}
function formatTaskReferences(references) {
    return (Array.isArray(references) ? references : []).map((item) => `${item.type} | ${item.label} | ${item.value}`).join("\n");
}
function parseTaskReferences(value) {
    const allowed = new Set(["project", "branch", "commit", "file", "url", "note"]);
    return taskLines(value).map((line, index) => {
        const parts = line.split("|");
        if (parts.length < 3)
            throw new Error(`Reference line ${index + 1} must use: type | label | value.`);
        const type = parts.shift().trim().toLowerCase();
        const label = parts.shift().trim();
        const referenceValue = parts.join("|").trim();
        if (!allowed.has(type) || !label || !referenceValue)
            throw new Error(`Reference line ${index + 1} is invalid.`);
        return { type, label, value: referenceValue };
    });
}
function replaceTaskInState(task) {
    const index = state.tasks.findIndex((item) => item.taskId === task.taskId);
    if (index >= 0)
        state.tasks[index] = clone(task);
    else
        state.tasks.unshift(clone(task));
    state.selectedTaskId = task.taskId;
    state.taskDraft = clone(task);
    state.taskDraftDirty = false;
}
function currentTaskRecord() {
    return state.tasks.find((task) => task.taskId === state.selectedTaskId && Array.isArray(task.completed));
}
function showTaskDetail(open) {
    $("tasks-workspace").classList.toggle("shows-task-detail", open);
    if (!compactTaskMedia.matches || state.activeSection !== "tasks")
        return;
    if (open)
        $("task-detail-title").focus();
    else {
        const list = $("task-list");
        (list.querySelector('[aria-pressed="true"]') ?? list.querySelector("button"))?.focus();
    }
}
let taskListKey = "";
function renderTasks() {
    const list = $("task-list");
    if (!list)
        return;
    const hasTasks = state.tasks.length > 0 || state.taskDraftDirty;
    $("tasks-workspace").classList.toggle("is-empty", !hasTasks);
    setText("task-count-label", `${state.tasks.length} tasks`);
    const nextListKey = JSON.stringify([state.language, state.selectedTaskId, state.taskBusy,
        state.tasks.map((task) => [
            task.taskId, task.title, task.status, task.checkpointRevision, task.updatedAt,
            continuationPresentation(task.continuation).label, taskTargetLabel(task.continuation),
            freshResumeRecoveryPresentation(task.freshResume)?.title,
            task.admission?.revision,
        ]),
    ]);
    if (nextListKey !== taskListKey) {
        taskListKey = nextListKey;
        const focused = document.activeElement;
        const focusedTaskId = focused instanceof HTMLButtonElement && list.contains(focused) ? focused.dataset.taskId : undefined;
        const scrollTop = list.scrollTop;
        list.replaceChildren();
        for (const task of state.tasks) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = `task-list-item${task.taskId === state.selectedTaskId ? " is-selected" : ""}`;
            button.dataset.taskId = task.taskId;
            button.setAttribute("aria-disabled", String(state.taskBusy));
            button.setAttribute("aria-pressed", task.taskId === state.selectedTaskId ? "true" : "false");
            const title = document.createElement("span");
            title.className = "task-list-title";
            title.textContent = task.title;
            button.append(title);
            const taskId = document.createElement("code");
            taskId.className = "task-list-id";
            taskId.textContent = task.taskId;
            button.append(taskId);
            const meta = document.createElement("span");
            meta.className = "task-list-meta";
            const status = taskStatusPresentation(task.status);
            const statusBadge = document.createElement("span");
            statusBadge.className = `badge ${status.tone}`;
            statusBadge.textContent = localizeUiText(status.label);
            meta.append(statusBadge, document.createTextNode(`R${task.checkpointRevision} · ${formatDate(task.updatedAt)}`));
            if (task.status === "active" && task.admission && task.admission.status !== "idle") {
                const [label, tone] = admissionPresentation(task);
                const capacityBadge = document.createElement("span");
                capacityBadge.className = "badge " + tone;
                capacityBadge.textContent = localizeUiText(label);
                meta.append(capacityBadge);
            }
            button.append(meta);
            const continuation = continuationPresentation(task.continuation);
            const continuationLine = document.createElement("span");
            continuationLine.className = "task-list-continuation";
            const continuationBadge = document.createElement("span");
            continuationBadge.className = `badge ${continuation.tone}`;
            continuationBadge.textContent = localizeUiText(continuation.label);
            continuationLine.append(continuationBadge);
            if (task.continuation?.target)
                continuationLine.append(document.createTextNode(taskTargetLabel(task.continuation)));
            button.append(continuationLine);
            const recovery = freshResumeRecoveryPresentation(task.freshResume);
            if (recovery) {
                const recoveryLine = document.createElement("span");
                recoveryLine.className = "task-list-recovery";
                const recoveryBadge = document.createElement("span");
                recoveryBadge.className = `badge ${recovery.tone}`;
                recoveryBadge.textContent = localizeUiText(recovery.label);
                recoveryLine.append(recoveryBadge, document.createTextNode(localizeUiText(recovery.title)));
                button.append(recoveryLine);
            }
            list.append(button);
            if (task.taskId === focusedTaskId)
                button.focus({ preventScroll: true });
        }
        list.scrollTop = scrollTop;
    }
    const task = state.taskDraft?.taskId === state.selectedTaskId ? state.taskDraft : null;
    $("task-detail-empty").hidden = Boolean(task);
    $("task-form").hidden = !task;
    syncTaskHistory(task?.taskId ?? null);
    const latestTask = task ? currentTaskRecord() : null;
    renderLiveTaskPlan("task-plan", latestTask ?? task);
    renderHumanStep("task-human-step", latestTask ?? task, Boolean(latestTask?.status === "active" && !state.taskBusy && !state.taskDraftDirty));
    renderSteering("task-steering", (latestTask ?? task)?.worker ? null : latestTask ?? task, Boolean(latestTask?.status === "active" && !state.taskBusy && !state.taskDraftDirty));
    renderAdmission(latestTask ?? task, Boolean(latestTask?.status === "active" && !state.taskBusy && !state.taskDraftDirty));
    renderTaskSchedule(latestTask ?? task, Boolean(latestTask?.status === "active" && !state.taskBusy && !state.taskDraftDirty));
    renderGoal("task-goal", latestTask ?? task, Boolean(latestTask?.status === "active" && !state.taskBusy && !state.taskDraftDirty));
    renderWorkers("task-worker", latestTask ?? task, Boolean(latestTask?.status === "active" && !state.taskBusy && !state.taskDraftDirty));
    if (!task)
        return;
    const current = currentTaskRecord();
    const status = taskStatusPresentation(current?.status ?? task.status);
    const continuation = continuationPresentation(current?.continuation ?? task.continuation);
    const recovery = freshResumeRecoveryPresentation(current ? current.freshResume : task.freshResume);
    setText("task-detail-title", task.title);
    setBadge("task-status-badge", status.label, status.tone);
    setText("task-detail-id", task.taskId);
    setText("task-detail-meta", `Checkpoint ${task.checkpointRevision} · Updated ${formatDate(task.updatedAt)}`);
    setText("task-continuation-state", continuation.label);
    setText("task-continuation-target", taskTargetLabel(current?.continuation ?? task.continuation));
    const revisionChanged = Boolean(current && current.checkpointRevision !== task.checkpointRevision);
    const saved = current ?? task;
    const context = saved.chatBinding?.browserContext;
    const contextLabel = context === "native" ? "Native Chat" : context === "agent" ? "Agent Browser" : context === "user" ? "Your Browser" : "No verified conversation";
    const returnPanel = $("task-return-panel");
    returnPanel.hidden = saved.status !== "active";
    if (!returnPanel.hidden) {
        setText("task-return-context", contextLabel);
        setText("task-return-checkpoint", "Checkpoint " + saved.checkpointRevision);
        setText("task-return-next", saved.next?.[0] ?? "No next step recorded.");
        setText("task-return-reason", revisionChanged ? "A newer checkpoint is available. Load it before returning." : taskReturnReason(saved));
        $("task-return-button").disabled = !current || !context || state.taskBusy || revisionChanged ||
            saved.continuation?.status === "delivering" || saved.freshResume?.status === "creating" || !window.equinoxShell?.returnToTask;
        $("task-copy-resume").disabled = !current || state.taskBusy || revisionChanged || !window.equinoxShell?.copyText;
    }
    $("task-draft-panel").hidden = !state.taskDraftDirty;
    $("task-discard-draft").disabled = state.taskBusy;
    setText("task-draft-note", !current
        ? state.tasks.some((entry) => entry.taskId === task.taskId)
            ? "The selected task could not be loaded."
            : "This task is no longer in the list. You can copy your draft or switch to another task."
        : revisionChanged
            ? "A newer checkpoint is available. Copy any edits you want to keep, then discard the draft to load the latest checkpoint."
            : current.status !== "active"
                ? "This task has ended. Your unsaved draft is still here."
                : "Unsaved changes are kept here until you save or discard them.");
    const recoveryPanel = $("task-recovery-panel");
    recoveryPanel.hidden = !recovery;
    if (recovery) {
        setBadge("task-recovery-badge", recovery.label, recovery.tone);
        setText("task-recovery-title", recovery.title);
        setText("task-recovery-message", recovery.message);
        const reasonCode = String((current ? current.freshResume : task.freshResume)?.reason || "");
        const code = $("task-recovery-code");
        code.hidden = !reasonCode;
        code.textContent = reasonCode ? `Reason: ${reasonCode}` : "";
        $("task-cancel-fresh-resume-button").hidden = !recovery.cancel;
        $("task-abandon-fresh-resume-button").hidden = !recovery.abandon;
    }
    else {
        $("task-cancel-fresh-resume-button").hidden = true;
        $("task-abandon-fresh-resume-button").hidden = true;
    }
    if (!state.taskDraftDirty && !state.taskBusy) {
        $("task-title-input").value = task.title || "";
        $("task-objective-input").value = task.objective || "";
        $("task-completed-input").value = (task.completed || []).join("\n");
        $("task-next-input").value = (task.next || []).join("\n");
        $("task-references-input").value = formatTaskReferences(task.references);
    }
    const editable = current?.status === "active" && Array.isArray(current.completed) && !state.taskBusy && !recovery?.blocking && saved.admission?.bridge?.status !== "reserved" && saved.continuation?.status !== "delivering";
    for (const id of ["task-title-input", "task-objective-input", "task-completed-input", "task-next-input", "task-references-input"])
        $(id).readOnly = !editable;
    $("task-save-button").disabled = !editable || revisionChanged;
    $("task-complete-button").disabled = !editable || state.taskDraftDirty;
    $("task-cancel-button").disabled = !editable || state.taskDraftDirty;
    if (current?.worker) {
        $("task-title-input").readOnly = true;
        $("task-objective-input").readOnly = true;
    }
    const deletable = saved.status === "completed" || saved.status === "cancelled";
    $("task-delete-button").hidden = !deletable;
    $("task-delete-button").disabled = !current || state.taskBusy || state.taskDraftDirty || !deletable;
    $("task-cancel-continuation-button").disabled = !editable || saved.continuation?.status !== "armed";
    $("task-cancel-fresh-resume-button").disabled = !current || state.taskBusy || saved.status !== "active" || saved.freshResume?.status !== "prepared";
    $("task-abandon-fresh-resume-button").disabled = !current || state.taskBusy || saved.status !== "active" || saved.freshResume?.status !== "ambiguous";
    $("task-readonly-note").hidden = task.status === "active";
}
async function selectTask(taskId) {
    if (state.taskBusy || !/^task-[a-z0-9-]{6,80}$/u.test(String(taskId || "")))
        return;
    if (state.selectedTaskId === taskId && currentTaskRecord()) {
        showTaskDetail(true);
        return;
    }
    if (state.taskDraftDirty) {
        const choice = await chooseDraftAction("Save edits to this task before opening another task?", "Save and switch", !$("task-save-button").disabled);
        if (state.taskBusy || choice === "stay")
            return;
        if (choice === "save" && !await saveSelectedTask())
            return;
    }
    await loadSelectedTask(taskId);
}
async function discardSelectedTaskDraft() {
    if (!state.taskDraftDirty || state.taskBusy || !state.selectedTaskId)
        return;
    const taskId = state.selectedTaskId;
    const choice = await chooseDraftAction("Discard this draft and load the latest saved checkpoint?", "Save and switch", false);
    if (choice !== "discard" || state.taskBusy || state.selectedTaskId !== taskId)
        return;
    await loadSelectedTask(taskId);
}
async function loadSelectedTask(taskId) {
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    let loaded = false;
    renderTasks();
    try {
        const result = await requestJson(`/api/v1/tasks/${encodeURIComponent(taskId)}`);
        if (result.task?.taskId !== taskId)
            throw new Error("The selected task could not be loaded.");
        replaceTaskInState(result.task);
        loaded = true;
        clearError();
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.taskBusy = false;
        state.taskReadGeneration += 1;
        renderTasks();
        if (loaded)
            showTaskDetail(true);
    }
}
async function saveSelectedTask(event) {
    event?.preventDefault();
    const task = state.taskDraft;
    const current = currentTaskRecord();
    if (!task || current?.status !== "active" || state.taskBusy || freshResumeRecoveryPresentation(current.freshResume)?.blocking)
        return false;
    if (current.checkpointRevision !== task.checkpointRevision) {
        renderTasks();
        return false;
    }
    let references;
    try {
        references = parseTaskReferences($("task-references-input").value);
    }
    catch (error) {
        showError(error);
        return false;
    }
    const payload = {
        expectedRevision: task.checkpointRevision,
        title: $("task-title-input").value,
        objective: $("task-objective-input").value,
        completed: taskLines($("task-completed-input").value),
        next: taskLines($("task-next-input").value),
        references,
    };
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        const result = await mutationJson(`/api/v1/tasks/${encodeURIComponent(task.taskId)}`, "PUT", payload);
        replaceTaskInState(result.task);
        showToast("Task changes saved.");
        clearError();
        return true;
    }
    catch (error) {
        showError(error);
        return false;
    }
    finally {
        state.taskBusy = false;
        state.taskReadGeneration += 1;
        renderTasks();
    }
}
async function deleteSelectedTask() {
    const task = state.taskDraft;
    if (!task || task.status === "active" || state.taskBusy || state.taskDraftDirty)
        return;
    if (!window.confirm(localizeUiText("Delete this task permanently? This cannot be undone.")))
        return;
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        await mutationJson(`/api/v1/tasks/${encodeURIComponent(task.taskId)}/delete`, "POST", {});
        state.tasks = state.tasks.filter((item) => item.taskId !== task.taskId);
        state.selectedTaskId = null;
        state.taskDraft = null;
        state.taskDraftDirty = false;
        const refreshed = await requestJson("/api/v1/tasks").catch(() => null);
        if (refreshed?.tasks)
            state.tasks = clone(refreshed.tasks);
        showToast("Task deleted.");
        clearError();
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.taskBusy = false;
        state.taskReadGeneration += 1;
        renderTasks();
    }
}
async function returnToSelectedTask() {
    const task = currentTaskRecord();
    if (!task || task.status !== "active" || $("task-return-button").disabled || state.taskBusy)
        return;
    state.taskBusy = true;
    renderTasks();
    try {
        if (!await window.equinoxShell?.returnToTask(task.taskId, task.checkpointRevision))
            throw new Error("The saved conversation could not be opened.");
        showToast("Returned to the saved conversation.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.taskBusy = false;
        renderTasks();
    }
}
async function copySelectedContinuation() {
    const task = currentTaskRecord();
    if (!task || task.status !== "active" || $("task-copy-resume").disabled)
        return;
    const prompt = "Continue task " + task.taskId + " from checkpoint " + task.checkpointRevision + ". Read the latest Task Capsule from Equinox Local, follow its current objective and next steps, and continue from the safe checkpoint.";
    try {
        if (!await window.equinoxShell?.copyText(prompt))
            throw new Error("Could not copy the continuation prompt.");
        showToast("Continuation prompt copied.");
    }
    catch (error) {
        showError(error);
    }
}
async function runTaskAction(action) {
    const task = state.taskDraft;
    if (!task || task.status !== "active" || state.taskBusy)
        return;
    if (state.taskDraftDirty && (action === "complete" || action === "cancel"))
        return;
    if (action === "complete" && !window.confirm(localizeUiText("Mark this task complete?")))
        return;
    if (action === "cancel" && !window.confirm(localizeUiText("Cancel this task?")))
        return;
    if (action === "fresh-abandon" && !window.confirm(localizeUiText("Clear this blocked fresh-chat transition? This does not retry the browser action.")))
        return;
    const paths = {
        complete: "complete", cancel: "cancel", continuation: "continuation/cancel",
        "fresh-cancel": "fresh-resume/cancel", "fresh-abandon": "fresh-resume/abandon",
    };
    const messages = {
        complete: "Task marked complete.", cancel: "Task cancelled.", continuation: "Continuation cancelled.",
        "fresh-cancel": "Fresh-chat handoff cancelled.",
        "fresh-abandon": "Blocked transition cleared. Continue from the saved checkpoint in ChatGPT.",
    };
    if (!paths[action])
        return;
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        const result = await mutationJson(`/api/v1/tasks/${encodeURIComponent(task.taskId)}/${paths[action]}`, "POST", {});
        if (state.taskDraftDirty) {
            state.tasks = state.tasks.map((item) => item.taskId === task.taskId ? result.task : item);
        }
        else {
            replaceTaskInState(result.task);
        }
        showToast(messages[action]);
        clearError();
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.taskBusy = false;
        state.taskReadGeneration += 1;
        renderTasks();
    }
}
const BRAIN_INSTRUCTIONS = Object.freeze({
    en: "Use Equinox Brain as shared memory. Before relevant tasks, recall context with brain_context or brain_search. Save or update durable decisions, preferences and verified facts. Never store secrets, duplicates or temporary details.",
    tr: "Equinox Brain'i ortak hafıza olarak kullan. İlgili görevlerde önce brain_context veya brain_search ile geçmişi kontrol et. Kalıcı kararları, tercihleri ve doğrulanmış bilgileri kaydet veya güncelle. Sırları, tekrarları ve geçici ayrıntıları kaydetme.",
});
let brainInstructionLanguage = null;
function selectedBrainInstructionLanguage() { return brainInstructionLanguage ?? normalizeLanguage(state.language); }
function renderBrainInstruction() {
    const language = selectedBrainInstructionLanguage(), instruction = BRAIN_INSTRUCTIONS[language];
    $("brain-instruction-text").textContent = instruction;
    $("brain-instruction-text").lang = language;
    $("brain-instruction-count").textContent = `${instruction.length} ${localizeUiText("characters")}`;
    for (const choice of ["en", "tr"])
        $("brain-instruction-" + choice).setAttribute("aria-pressed", String(choice === language));
    $("brain-instruction-copy").disabled = !window.equinoxShell?.copyText;
}
let connectorRefreshState = null;
let connectorRefreshBusy = false, connectorRefreshError = "", connectorRefreshDraftKey = "";
function renderConnectorRefresh() {
    const r = connectorRefreshState, blocked = connectorRefreshBusy || r?.busy === true;
    const status = r?.status ?? "unavailable", labels = { current: r?.verified ? "Provider catalog verified" : "Configured tools baseline", pending: "Refresh pending", review: "Refresh attempted", disabled: "Disabled", unconfigured: "Not configured", unavailable: "Unavailable" };
    setBadge("connector-refresh-state", labels[status] ?? "Unknown", status === "pending" || status === "review" ? "warn" : "neutral");
    setText("connector-refresh-note", connectorRefreshBusy ? "Reading connector status…" : connectorRefreshError || r?.reason || { current: r?.verified ? "The provider tool catalog matches the local publication." : "Local metadata baseline saved. The provider tool catalog has not been verified.", pending: "Waiting for a safe idle browser boundary.", review: "Check the provider if its tools did not update.", disabled: "No automatic refresh will be attempted.", unconfigured: "Optional. Enroll one development plugin in its exact browser profile.", unavailable: "Local publication metadata is unavailable." }[status] || "Unavailable");
    $("connector-refresh-meta").hidden = !r?.publicationHash;
    $("connector-refresh-binding").hidden = !r?.binding;
    setText("connector-refresh-name", r?.binding?.name ?? "Not configured");
    setText("connector-refresh-context-value", r?.binding?.context === "agent" ? "Agent browser" : r?.binding?.context === "user" ? "Your browser" : "None");
    $("connector-refresh-publication").textContent = r?.publicationHash ?? "";
    $("connector-refresh-confirmed").textContent = r?.confirmedHash ?? localizeUiText("Not configured");
    const key = String(r?.revision ?? 0) + ":" + String(r?.publicationHash ?? "");
    if (key !== connectorRefreshDraftKey) {
        connectorRefreshDraftKey = key;
        $("connector-refresh-context").value = r?.binding?.context ?? "user";
        $("connector-refresh-url").value = r?.binding?.url ?? "";
        $("connector-refresh-enabled").checked = r?.enabled === true;
    }
    $("connector-refresh-reload").disabled = connectorRefreshBusy;
    for (const id of ["context", "url", "enabled"])
        $("connector-refresh-" + id).disabled = blocked || !r?.publicationHash;
    $("connector-refresh-save").disabled = blocked || !r?.publicationHash || !String($("connector-refresh-url").value ?? "").trim();
    $("connector-refresh-disable").hidden = !r?.enabled;
    $("connector-refresh-disable").disabled = blocked;
}
// A passive status refresh must not discard a draft or a human confirmation.
function connectorRefreshEditing() {
    const r = connectorRefreshState;
    return $("connector-refresh-config").open ||
        String($("connector-refresh-url").value ?? "") !== (r?.binding?.url ?? "") ||
        $("connector-refresh-context").value !== (r?.binding?.context ?? "user") ||
        $("connector-refresh-enabled").checked !== (r?.enabled === true);
}
function connectorRefreshPollAllowed() {
    return autoRefreshAllowed() && state.activeSection === "plugins" && !connectorRefreshEditing();
}
async function refreshConnectorStatus(background = false) {
    if (connectorRefreshBusy || state.setupMode || background && !connectorRefreshPollAllowed())
        return;
    connectorRefreshBusy = true;
    if (!background) {
        connectorRefreshError = "";
        renderConnectorRefresh();
    }
    try {
        const refresh = (await requestJson("/api/v1/workspace/connector-refresh", { backgroundRefresh: background })).refresh;
        if (!background || connectorRefreshPollAllowed()) {
            connectorRefreshState = refresh;
            connectorRefreshError = "";
        }
    }
    catch {
        if (!background) {
            connectorRefreshState = null;
            connectorRefreshError = "Connector refresh is unavailable.";
        }
    }
    finally {
        connectorRefreshBusy = false;
        renderConnectorRefresh();
    }
}
async function saveConnectorRefresh(disable = false) {
    if (connectorRefreshBusy || !connectorRefreshState)
        return;
    const r = connectorRefreshState;
    if (!disable && $("connector-refresh-save").disabled)
        return;
    const body = disable ? { action: "disable", expectedRevision: r.revision } : { action: "configure", expectedRevision: r.revision, expectedHash: r.publicationHash, context: $("connector-refresh-context").value, url: String($("connector-refresh-url").value ?? "").trim(), enabled: $("connector-refresh-enabled").checked };
    connectorRefreshBusy = true;
    connectorRefreshError = "";
    renderConnectorRefresh();
    try {
        connectorRefreshState = (await mutationJson("/api/v1/workspace/connector-refresh", "POST", body)).refresh;
        connectorRefreshState.busy = false;
        connectorRefreshDraftKey = "";
        $("connector-refresh-config").open = false;
    }
    catch (error) {
        connectorRefreshError = error instanceof Error ? error.message : "Connector refresh is unavailable.";
    }
    finally {
        connectorRefreshBusy = false;
        renderConnectorRefresh();
    }
}
let skillsLibrary = null;
let skillsBusy = false;
let skillsPreview = null;
let skillsPreviewMode = "read";
let skillsPreviewRevision = 0;
let skillsStatus = "";
function renderSkillsLibrary() {
    $("skills-refresh").disabled = skillsBusy;
    $("skills-import").disabled = skillsBusy || !skillsLibrary;
    setText("skills-status", skillsBusy || !skillsLibrary && !skillsStatus ? "Loading skill library…" : skillsStatus);
    const list = $("skills-list");
    list.replaceChildren();
    for (const skill of skillsLibrary?.skills ?? []) {
        const row = document.createElement("div");
        row.className = "skills-row";
        const info = document.createElement("div");
        info.className = "skills-row-info";
        const title = document.createElement("strong"), scope = document.createElement("small"), source = document.createElement("small");
        title.textContent = skill.name;
        scope.textContent = [localizeUiText(skill.enabled ? "Enabled" : "Disabled"), skill.projectId ? skill.projectId : localizeUiText("All projects"), skill.sha256.slice(0, 12)].join(" · ");
        source.textContent = skill.source;
        info.append(title, scope, source);
        const actions = document.createElement("div");
        actions.className = "skills-row-actions";
        for (const [label, action] of [["View entry", () => void openInstalledSkill(skill, false)], [skill.enabled ? "Disable" : "Enable", () => void mutateSkill("enable", { id: skill.id, enabled: !skill.enabled })], ["Review update", () => void openInstalledSkill(skill, true)], ["Remove", () => { if (window.confirm(localizeUiText("Remove the pinned copy? The original folder will not be changed.")))
                    void mutateSkill("remove", { id: skill.id }); }]]) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "button secondary compact";
            button.textContent = localizeUiText(label);
            button.disabled = skillsBusy;
            button.addEventListener("click", action);
            actions.append(button);
        }
        row.append(info, actions);
        list.append(row);
    }
    if (skillsLibrary && !skillsLibrary.skills?.length) {
        const empty = document.createElement("p");
        empty.className = "panel-note";
        empty.textContent = localizeUiText("No skills imported.");
        list.append(empty);
    }
    $("skills-preview").hidden = !skillsPreview;
    $("skills-close").disabled = skillsBusy;
    const editing = Boolean(skillsPreview && skillsPreviewMode !== "read");
    $("skills-approve").hidden = !editing;
    $("skills-copy").hidden = !skillsPreview || editing;
    $("skills-file").disabled = skillsBusy || !skillsPreview;
    $("skills-name").disabled = !editing || skillsBusy;
    $("skills-project").disabled = !editing || skillsBusy;
    $("skills-approve").disabled = !editing || skillsBusy || !String($("skills-name").value ?? "").trim();
}
function showSkillPreview(data, mode, revision) {
    skillsPreview = data;
    skillsPreviewMode = mode;
    skillsPreviewRevision = revision;
    $("skills-name").value = data.name;
    const select = $("skills-project");
    select.replaceChildren();
    const all = document.createElement("option");
    all.value = "";
    all.textContent = localizeUiText("All projects");
    select.append(all);
    for (const [id, p] of Object.entries((state.config?.projects ?? {}))) {
        const item = document.createElement("option");
        item.value = id;
        item.textContent = p.name + " (" + id + ")";
        select.append(item);
    }
    if (data.projectId && !Array.from(select.options).some(o => o.value === data.projectId)) {
        const item = document.createElement("option");
        item.value = data.projectId;
        item.textContent = data.projectId + " (" + localizeUiText("Unavailable") + ")";
        select.append(item);
    }
    select.value = data.projectId ?? "";
    $("skills-source").textContent = data.source;
    $("skills-hash").textContent = data.sha256;
    $("skills-content").textContent = data.content;
    const files = $("skills-file");
    files.replaceChildren();
    for (const file of data.files ?? [{ path: "SKILL.md" }]) {
        const option = document.createElement("option");
        option.value = file.path;
        option.textContent = file.path;
        files.append(option);
    }
    files.value = data.path ?? "SKILL.md";
    setText("skills-preview-heading", mode === "read" ? "Installed skill package" : mode === "update" ? "Review skill update" : "Review skill");
    setText("skills-preview-note", mode === "read" ? "This is the installed package, not a live read of the source folder." : mode === "update" ? "Saving updates the package without changing its enabled state." : "Importing saves the package and enables it.");
    renderSkillsLibrary();
}
async function refreshSkillsLibrary() {
    if (skillsBusy || state.setupMode)
        return;
    skillsBusy = true;
    skillsStatus = "";
    renderSkillsLibrary();
    try {
        const response = await requestJson("/api/v1/workspace/skills");
        skillsLibrary = response.library;
    }
    catch {
        skillsLibrary = null;
        skillsPreview = null;
        skillsStatus = "Skill library is unavailable.";
    }
    finally {
        skillsBusy = false;
        renderSkillsLibrary();
    }
}
async function openInstalledSkill(skill, update) {
    if (skillsBusy || !skillsLibrary)
        return;
    const revision = skillsLibrary.revision;
    skillsBusy = true;
    skillsStatus = "";
    renderSkillsLibrary();
    try {
        const folder = update ? await pickLocalFolder() : null;
        if (update && (!folder || folder.cancelled || !folder.path))
            return;
        const result = await mutationJson("/api/v1/workspace/skills/" + (update ? "preview" : "read"), "POST", update ? { source: folder.path } : { id: skill.id });
        if (update && result.skill.sha256 === skill.sha256 && result.skill.source === skill.source) {
            skillsStatus = "The package has not changed.";
            skillsPreview = null;
        }
        else
            showSkillPreview(update ? { ...result.skill, id: skill.id, name: skill.name, projectId: skill.projectId } : result.skill, update ? "update" : "read", revision);
    }
    catch (error) {
        skillsStatus = error instanceof Error ? error.message : "Skill library is unavailable.";
        skillsPreview = null;
    }
    finally {
        skillsBusy = false;
        renderSkillsLibrary();
    }
}
async function readSkillFile() {
    if (skillsBusy || !skillsPreview)
        return;
    const prior = skillsPreview, path = String($("skills-file").value);
    skillsBusy = true;
    skillsStatus = "";
    renderSkillsLibrary();
    try {
        const installed = skillsPreviewMode === "read";
        const result = await mutationJson("/api/v1/workspace/skills/" + (installed ? "read" : "preview"), "POST", installed ? { id: prior.id, path } : { source: prior.source, path });
        if (result.skill.sha256 !== prior.sha256)
            throw new Error("Skill package changed. Reopen it.");
        skillsPreview = { ...prior, path: result.skill.path ?? path, content: result.skill.content, encoding: result.skill.encoding };
        $("skills-content").textContent = skillsPreview.content;
    }
    catch (error) {
        skillsStatus = error instanceof Error ? error.message : "Skill library is unavailable.";
        $("skills-file").value = prior.path ?? "SKILL.md";
    }
    finally {
        skillsBusy = false;
        renderSkillsLibrary();
    }
}
async function importSkillFolder() {
    if (skillsBusy || !skillsLibrary)
        return;
    const revision = skillsLibrary.revision;
    skillsBusy = true;
    skillsStatus = "";
    renderSkillsLibrary();
    try {
        const selected = await pickLocalFolder();
        if (selected.cancelled || !selected.path)
            return;
        const result = await mutationJson("/api/v1/workspace/skills/preview", "POST", { source: selected.path });
        showSkillPreview(result.skill, "import", revision);
    }
    catch (error) {
        skillsStatus = error instanceof Error ? error.message : "Skill library is unavailable.";
        skillsPreview = null;
    }
    finally {
        skillsBusy = false;
        renderSkillsLibrary();
    }
}
async function mutateSkill(action, body, expectedRevision = skillsLibrary?.revision) {
    if (skillsBusy || !skillsLibrary)
        return;
    skillsBusy = true;
    skillsStatus = "";
    renderSkillsLibrary();
    try {
        const result = await mutationJson("/api/v1/workspace/skills/" + action, "POST", { ...body, expectedRevision });
        skillsLibrary = result.library;
        skillsPreview = null;
        $("skills-content").textContent = "";
        skillsStatus = localizeUiText(action === "import" ? "Skill imported and enabled." : "Skill library updated.");
    }
    catch (error) {
        skillsStatus = error instanceof Error ? error.message : "Skill library is unavailable.";
        skillsPreview = null;
        try {
            skillsLibrary = (await requestJson("/api/v1/workspace/skills")).library;
        }
        catch {
            skillsLibrary = null;
        }
    }
    finally {
        skillsBusy = false;
        renderSkillsLibrary();
    }
}
function renderPlugins() {
    renderConnectorRefresh();
    renderSkillsLibrary();
    renderBrainInstruction();
    const brain = state.plugins?.brain;
    const loaded = state.pluginsLoaded;
    const busy = state.pluginsBusy;
    renderBrainReviewAvailability();
    $("plugin-navigation").hidden = !brain;
    $("brain-connect").hidden = !!brain;
    $("brain-connect").disabled = !loaded || busy || !!state.pluginsError;
    $("brain-install").hidden = !!brain;
    $("brain-install").disabled = !loaded || busy || !!state.pluginsError;
    setText("brain-install", state.brainInstalling ? "Installing…" : "Install");
    $("brain-offered-version").textContent = state.plugins?.offeredVersion ? `v${state.plugins.offeredVersion}` : "—";
    $("brain-catalog-installed-row").hidden = !brain;
    $("brain-catalog-installed-version").textContent = brain?.available && brain.version ? `v${brain.version}` : "—";
    $("brain-catalog-update-note").hidden = !(brain?.available && state.plugins?.updateAvailable);
    $("brain-settings").hidden = !brain;
    $("brain-disconnect").disabled = !brain || busy;
    $("brain-open-vault").disabled = !brain?.available || busy;
    $("brain-web-open").disabled = !brain?.searchCompatible || busy || !window.equinoxShell?.openBrainWeb;
    $("brain-web-stop").disabled = !brain?.webRunning || busy || !window.equinoxShell?.stopBrainWeb;
    setText("brain-web-status", brain?.webRunning ? "Running (read-only)" : "Not running");
    $("brain-run-diagnostics").disabled = !brain || busy;
    setText("brain-run-diagnostics", state.brainDiagnosticsBusy ? "Checking…" : "Run diagnostics");
    if (!brain)
        state.brainDiagnostics = null;
    const diag = state.brainDiagnostics;
    $("brain-diagnostic-results").hidden = !brain || !diag;
    if (diag) {
        setText("brain-diag-version", `${diag.reviewedVersion} · ${localizeUiText(diag.versionStatus === "supported" ? "Compatible" : diag.versionStatus === "unsupported" ? "Version mismatch" : "Unavailable")}`);
        setText("brain-diag-python", diag.python || "Not found");
        setText("brain-diag-package", diag.archive === "verified" ? "Verified" : diag.archive === "not-prepared" ? "Not prepared" : "Integrity check failed");
        setText("brain-diag-binding", diag.binding ? "Valid" : "Unavailable");
        setText("brain-diag-index", diag.index === "healthy" ? "Healthy" : diag.index === "attention" ? "Attention" : "Not checked");
        setText("brain-diag-preferences", diag.preferences === "valid" ? "Valid" : diag.preferences === "attention" ? "Attention" : "Not checked");
        for (const [id, lifecycle] of [["brain-diag-lifecycle", diag.lastLifecycle], ["brain-diag-browser-lifecycle", diag.lastBrowserLifecycle]]) {
            const label = lifecycle?.status === "succeeded" ? "Healthy" : lifecycle?.status === "skipped" ? "Skipped" : "Attention";
            setText(id, lifecycle ? `${localizeUiText(label)} · ${new Date(lifecycle.at).toLocaleString()}` : "Not checked");
        }
    }
    $("brain-diagnose").disabled = !brain?.searchCompatible || busy;
    $("brain-preferences").hidden = !brain || !state.brainPreferences;
    $("brain-profile-apply").disabled = busy || !brain?.searchCompatible || !state.brainPreferences || $("brain-profile").value === "custom" || $("brain-profile").value === state.brainPreferences?.profile;
    if (!brain)
        state.brainPreferences = null;
    $("brain-access").disabled = !brain || busy || (!brain.searchEnabled && !brain.searchCompatible);
    $("brain-sync").disabled = !brain?.searchEnabled || busy || !brain.searchCompatible;
    $("brain-lifecycle").disabled = busy || !brain?.searchEnabled || (!brain.lifecycleEnabled && !brain.searchCompatible);
    setText("brain-lifecycle", state.brainLifecycleBusy ? "Working…" : brain?.lifecycleEnabled ? "Disable automatic refresh" : "Enable automatic refresh");
    $("brain-browser-lifecycle").disabled = busy || !brain?.searchEnabled || (!brain.browserLifecycleEnabled && !brain.searchCompatible);
    setText("brain-browser-lifecycle", state.brainBrowserLifecycleBusy ? "Working…" : brain?.browserLifecycleEnabled ? "Disable automatic refresh" : "Enable automatic refresh");
    $("brain-write").disabled = busy || !brain?.searchEnabled || (!brain.writeEnabled && !brain.searchCompatible);
    setText("brain-write", state.brainWriteBusy ? "Working…" : brain?.writeEnabled ? "Disable writing" : "Enable writing");
    $("brain-compatibility").hidden = !brain || brain.searchCompatible;
    setText("brain-access", state.brainAccessBusy ? "Working…" : brain?.searchEnabled ? "Disable search" : "Enable search");
    setText("brain-sync", state.brainSyncBusy ? "Refreshing…" : "Refresh index");
    $("brain-install-note").hidden = !!brain;
    $("plugin-catalog-error").hidden = !state.pluginsError;
    $("plugin-catalog-error").textContent = state.pluginsError;
    $("plugins-retry").hidden = !state.pluginsError;
    $("plugins-retry").disabled = busy;
    const label = state.pluginsError ? "Unavailable" : !loaded ? "Checking" : !brain ? "Not connected" : brain.available ? "Vault linked" : "Vault unavailable";
    const tone = state.pluginsError || (brain && !brain.available) ? "warn" : "neutral";
    setBadge("brain-catalog-status", label, tone);
    setBadge("brain-settings-status", label, tone);
    $("brain-vault-path").textContent = brain?.vault || "—";
    $("brain-engine-version").textContent = brain?.version || "—";
    $("brain-reviewed-version").textContent = state.plugins?.offeredVersion || "—";
    const reviewed = state.plugins?.offeredVersion;
    const canUpdate = Boolean(brain?.available && state.plugins?.updateAvailable);
    setText("brain-update-status", !brain?.available ? "Vault unavailable" : canUpdate ? "Reviewed update available" : brain.version === reviewed ? "Up to date" : "Compatibility review required");
    const upstream = $("brain-upstream-version");
    upstream.hidden = !brain || !state.brainUpstreamChecked;
    if (!brain)
        state.brainUpstreamChecked = false;
    upstream.textContent = state.brainUpstreamVersion ? `${localizeUiText("Upstream stable release")}: v${state.brainUpstreamVersion}${state.brainUpstreamVersion !== reviewed ? ` · ${localizeUiText("Only the reviewed package can be installed")}` : ""}` : localizeUiText("Upstream version could not be checked");
    $("brain-update-review").disabled = busy || !brain?.available;
    setText("brain-update-review", state.brainUpdateBusy ? (state.brainUpdateApplying ? "Updating Brain…" : "Checking…") : "Check for updates");
    $("brain-update-status").dataset.available = String(canUpdate);
    if (loaded && !brain) {
        if (state.activeSection === "brain")
            switchSection("plugins", { remember: true });
    }
}
function refreshPluginWorkspace() {
    void refreshPlugins();
    void refreshSkillsLibrary();
    void refreshConnectorStatus();
}
async function refreshPlugins() {
    if (state.pluginsBusy || state.setupMode)
        return;
    state.pluginsBusy = true;
    renderPlugins();
    try {
        const result = await requestJson("/api/v1/plugins");
        state.plugins = result.plugins;
        state.pluginsLoaded = true;
        state.pluginsError = "";
    }
    catch {
        state.pluginsError = localizeUiText("Plugin settings could not be loaded.");
    }
    finally {
        state.pluginsBusy = false;
        renderPlugins();
    }
}
function connectBrain(install = false) {
    if (state.pluginsBusy || !state.pluginsLoaded || state.plugins?.brain)
        return;
    state.brainInstallMode = install;
    setText("brain-vault-dialog-title", install ? "Install Equinox Brain" : "Connect existing");
    setText("brain-vault-dialog-copy", install ? "Choose a new empty folder. The verified upstream release will be installed there." : "Choose the root folder of your existing Avenox Beyin V3 vault.");
    setText("brain-vault-submit", install ? "Install" : "Connect existing");
    $("brain-folder-path").value = "";
    $("brain-vault-error").hidden = true;
    $("brain-setup-enable-memory").checked = true;
    $("brain-vault-dialog").showModal();
}
async function submitBrainVault(event) {
    event.preventDefault();
    if (state.pluginsBusy || state.plugins?.brain)
        return;
    const vault = $("brain-folder-path").value.trim();
    if (!isAbsoluteLocalFolderPath(vault)) {
        setText("brain-vault-error", "Choose an absolute vault folder.");
        $("brain-vault-error").hidden = false;
        return;
    }
    const install = state.brainInstallMode === true;
    $("brain-vault-dialog").close();
    state.pluginsBusy = true;
    state.brainInstalling = install;
    renderPlugins();
    try {
        const result = await mutationJson(install ? "/api/v1/plugins/brain/install" : "/api/v1/plugins/brain/connect", "POST", { vault, enableMemory: $("brain-setup-enable-memory").checked === true });
        state.plugins = result.plugins;
        state.pluginsError = "";
        renderPlugins();
        switchSection("brain", { remember: true });
        if (result.plugins.setupWarning)
            showError("Vault linked, but memory features could not be enabled. Check engine compatibility and diagnostics, then enable access in Brain settings.");
        else
            showToast("Vault linked");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pluginsBusy = false;
        state.brainInstalling = false;
        renderPlugins();
    }
}
async function changeBrainSearch() {
    if (state.pluginsBusy || !state.plugins?.brain)
        return;
    state.pluginsBusy = true;
    state.brainAccessBusy = true;
    renderPlugins();
    try {
        const result = await mutationJson("/api/v1/plugins/brain/search-access", "POST", { enabled: !state.plugins.brain.searchEnabled });
        state.plugins = result.plugins;
        state.pluginsError = "";
        showToast(state.plugins.brain.searchEnabled ? "Memory search enabled" : "Memory search disabled");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pluginsBusy = false;
        state.brainAccessBusy = false;
        renderPlugins();
    }
}
async function changeBrainWrite() {
    if (state.pluginsBusy || !state.plugins?.brain?.searchEnabled)
        return;
    state.pluginsBusy = true;
    state.brainWriteBusy = true;
    renderPlugins();
    try {
        const result = await mutationJson("/api/v1/plugins/brain/write-access", "POST", { enabled: !state.plugins.brain.writeEnabled });
        state.plugins = result.plugins;
        showToast(state.plugins.brain.writeEnabled ? "Memory writing enabled" : "Memory writing disabled");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pluginsBusy = false;
        state.brainWriteBusy = false;
        renderPlugins();
    }
}
async function refreshBrainIndex() {
    if (state.pluginsBusy || !state.plugins?.brain?.searchEnabled)
        return;
    state.pluginsBusy = true;
    state.brainSyncBusy = true;
    renderPlugins();
    try {
        const result = await mutationJson("/api/v1/plugins/brain/sync", "POST", {});
        state.plugins = result.plugins;
        showToast(result.indexStatus === "degraded" ? "Index refreshed with warnings" : "Index refreshed");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pluginsBusy = false;
        state.brainSyncBusy = false;
        renderPlugins();
    }
}
let assistantTaskEpoch = 0;
let assistantTaskBusy = false;
let assistantTaskRecordId = null;
let assistantTaskViewKey = "";
function assistantTaskList(id, items) {
    const list = $(id);
    list.replaceChildren(...(Array.isArray(items) ? items : []).map(item => {
        const li = document.createElement("li");
        li.textContent = String(item);
        return li;
    }));
}
function clearAssistantTaskRecord(message) {
    assistantTaskRecordId = null;
    assistantTaskViewKey = "";
    $("assistant-task-bound").hidden = true;
    $("assistant-task-empty").hidden = false;
    setText("assistant-task-empty", message);
    $("assistant-task-context").textContent = "";
    $("assistant-task-objective").textContent = "";
    $("assistant-task-title").textContent = "";
    $("assistant-task-next").replaceChildren();
    $("assistant-task-completed").replaceChildren();
    $("assistant-task-context-section").open = false;
    $("assistant-history-details").open = false;
    renderTaskHistory("assistant-history", null);
    renderLiveTaskPlan("assistant-plan", null);
    renderHumanStep("assistant-human-step", null);
    renderSteering("assistant-steering", null);
    renderWorkers("assistant-worker", null);
    renderGoal("assistant-goal", null);
}
let terminalDockEpoch = 0;
let terminalDockBusy = false;
let terminalDockStopping = false;
let terminalDockRows = [];
let terminalDockSelected = null;
let terminalDockCursor;
let terminalDockText = "";
let terminalDockSkipped = 0;
let terminalDockUiTrimmed = 0;
let terminalDockInitialFromStart = false;
let terminalDockListKey = "";
let terminalDockNotice = "";
const terminalIdentity = (row) => row ? { kind: row.kind, id: row.id, createdAt: row.createdAt } : null;
const sameTerminal = (a, b) => Boolean(a && b && a.kind === b.kind && a.id === b.id && a.createdAt === b.createdAt);
function terminalDockDuration(row) {
    const start = Date.parse(row?.startedAt ?? row?.createdAt), end = row?.running ? Date.now() : Date.parse(row?.exitedAt);
    return Number.isFinite(start) && Number.isFinite(end) ? formatTurnBudgetDuration(Math.max(0, end - start)) : "—";
}
function renderTerminalDock() {
    const active = terminalDockRows.filter(row => row.running).length;
    setText("terminal-dock-active", String(active) + " " + localizeUiText("running sessions"));
    const key = JSON.stringify([state.language, terminalDockRows.map(row => [row.kind, row.id, row.createdAt, row.label, row.projectName, row.running, row.exitCode]), terminalIdentity(terminalDockSelected)]);
    if (key !== terminalDockListKey) {
        terminalDockListKey = key;
        const list = $("terminal-dock-list");
        list.replaceChildren();
        for (const row of terminalDockRows) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "terminal-dock-row";
            button.setAttribute("aria-pressed", String(sameTerminal(row, terminalDockSelected)));
            button.title = row.label + " · " + row.projectName;
            const dot = document.createElement("span");
            dot.className = "terminal-dock-dot" + (row.running ? " running" : row.exitCode !== null && row.exitCode !== 0 ? " failed" : "");
            const text = document.createElement("span"), strong = document.createElement("strong"), sub = document.createElement("small");
            strong.textContent = row.label || row.id;
            sub.textContent = (row.kind === "terminal" ? localizeUiText("PTY terminal") : localizeUiText("Managed process")) + " · " + (row.projectName || row.projectId);
            text.append(strong, sub);
            button.append(dot, text);
            button.addEventListener("click", () => selectTerminalDock(row));
            list.append(button);
        }
        if (!terminalDockRows.length) {
            const empty = document.createElement("p");
            empty.className = "panel-note";
            empty.textContent = localizeUiText("No retained sessions.");
            list.append(empty);
        }
    }
    const row = terminalDockSelected;
    $("terminal-dock-name").textContent = row?.label || row?.id || "";
    setText("terminal-dock-detail", row ? [row.projectName || row.projectId, row.running ? localizeUiText("Running") : row.exitCode === null ? localizeUiText("Ended") : localizeUiText("Exit code") + " " + row.exitCode, terminalDockDuration(row)].join(" · ") : "");
    $("terminal-dock-stop").hidden = !row?.running;
    $("terminal-dock-stop").disabled = terminalDockBusy || terminalDockStopping;
    $("terminal-dock-start-output").hidden = !row;
    $("terminal-dock-start-output").disabled = terminalDockBusy || terminalDockStopping;
    $("terminal-dock-refresh").disabled = terminalDockBusy || terminalDockStopping;
    $("terminal-dock-output").hidden = !row;
    const notices = [];
    if (row) {
        if (terminalDockNotice)
            notices.push(terminalDockNotice);
        if (row.droppedChars)
            notices.push(String(row.droppedChars) + " " + localizeUiText("characters dropped by session buffer"));
        if (terminalDockSkipped)
            notices.push(String(terminalDockSkipped) + " " + localizeUiText("earlier retained characters skipped"));
        if (terminalDockUiTrimmed)
            notices.push(localizeUiText("Older displayed output was trimmed."));
        if (row.kind === "terminal" && !row.running && row.cleanupVerified === false)
            notices.push(localizeUiText("Terminal cleanup was not confirmed."));
    }
    setText("terminal-dock-status", row ? notices.join(" · ") || localizeUiText("Output follows the selected session.") : terminalDockNotice || "Choose a managed session to inspect its output.");
    setText("terminal-dock-cursor", row && terminalDockCursor !== undefined ? localizeUiText("Cursor") + " " + terminalDockCursor + " / " + row.cursor : "");
}
function updateTerminalDockText(value, replace = false) {
    const pre = $("terminal-dock-output");
    const follow = replace || pre.scrollHeight - pre.scrollTop - pre.clientHeight < 45;
    if (replace) {
        terminalDockText = "";
        terminalDockUiTrimmed = 0;
    }
    terminalDockText += value;
    if (terminalDockText.length > 64000) {
        terminalDockUiTrimmed += terminalDockText.length - 64000;
        terminalDockText = terminalDockText.slice(-64000);
    }
    pre.textContent = terminalDockText;
    if (follow)
        pre.scrollTop = pre.scrollHeight;
}
function selectTerminalDock(row, fromStart = false) {
    if (terminalDockStopping)
        return;
    terminalDockEpoch++;
    terminalDockBusy = false;
    terminalDockSelected = row;
    terminalDockCursor = undefined;
    terminalDockSkipped = 0;
    terminalDockInitialFromStart = fromStart;
    terminalDockNotice = "";
    updateTerminalDockText("", true);
    renderTerminalDock();
    void refreshTerminalDock();
}
function closeTerminalDock() {
    if ($("terminal-dock").hidden)
        return;
    terminalDockEpoch++;
    terminalDockBusy = false;
    terminalDockRows = [];
    terminalDockSelected = null;
    terminalDockCursor = undefined;
    terminalDockNotice = "";
    terminalDockListKey = "";
    updateTerminalDockText("", true);
    $("terminal-dock-list").replaceChildren();
    $("terminal-dock").hidden = true;
    $("terminal-dock-toggle").setAttribute("aria-expanded", "false");
    syncEmbeddedChatLayout();
}
function toggleTerminalDock() {
    if (window.matchMedia("(max-width:680px)").matches && (!$("assistant-task-panel").hidden || !$("workspace-review-panel").hidden || !$("assistant-draft-panel").hidden || !$("brain-review-panel").hidden)) {
        closeAssistantTaskPanel();
        closeWorkspaceReview();
        closeAssistantDraftPanel();
        closeBrainReview();
        if (!$("terminal-dock").hidden)
            return;
    }
    if (!$("terminal-dock").hidden) {
        closeTerminalDock();
        return;
    }
    if ($("terminal-dock-toggle").hidden)
        return;
    $("terminal-dock").hidden = false;
    $("terminal-dock-toggle").setAttribute("aria-expanded", "true");
    renderTerminalDock();
    syncEmbeddedChatLayout();
    void refreshTerminalDock();
}
async function refreshTerminalDock() {
    if ($("terminal-dock").hidden || document.hidden || state.activeSection !== "chat" || terminalDockBusy || terminalDockStopping)
        return;
    terminalDockBusy = true;
    const epoch = terminalDockEpoch;
    try {
        const response = await requestJson("/api/v1/workspace/terminals", { backgroundRefresh: true });
        if (epoch !== terminalDockEpoch || $("terminal-dock").hidden)
            return;
        terminalDockRows = response.dock?.sessions ?? [];
        if (terminalDockSelected) {
            const row = terminalDockRows.find(row => sameTerminal(row, terminalDockSelected));
            if (!row) {
                terminalDockNotice = localizeUiText("Session is no longer retained.");
                terminalDockSelected = null;
                terminalDockCursor = undefined;
                updateTerminalDockText("", true);
            }
            else {
                terminalDockSelected = row;
                if (terminalDockCursor === undefined || terminalDockCursor < row.cursor) {
                    const data = await mutationJson("/api/v1/workspace/terminal-output", "POST", { ...terminalIdentity(row), ...(terminalDockCursor !== undefined ? { cursor: terminalDockCursor } : terminalDockInitialFromStart ? { fromStart: true } : {}) });
                    if (epoch !== terminalDockEpoch || $("terminal-dock").hidden)
                        return;
                    const result = data.dock;
                    if (!sameTerminal(result.session, row))
                        throw new Error("Managed output identity changed.");
                    terminalDockSelected = result.session;
                    terminalDockSkipped += result.initialSkipped ?? 0;
                    if (result.cursorWasDropped) {
                        updateTerminalDockText("\n[" + localizeUiText("Output gap: older characters were dropped.") + "]\n");
                    }
                    updateTerminalDockText(String(result.output ?? ""));
                    terminalDockCursor = result.nextCursor;
                    terminalDockInitialFromStart = false;
                    terminalDockNotice = result.hasMore ? localizeUiText("More retained output is available.") : "";
                }
            }
        }
        else if (response.dock?.omitted)
            terminalDockNotice = String(response.dock.omitted) + " " + localizeUiText("additional sessions omitted");
    }
    catch (error) {
        if (epoch === terminalDockEpoch)
            terminalDockNotice = error instanceof Error ? error.message : localizeUiText("Terminal Dock is unavailable.");
    }
    finally {
        if (epoch === terminalDockEpoch) {
            terminalDockBusy = false;
            renderTerminalDock();
        }
    }
}
async function stopTerminalDock() {
    const row = terminalDockSelected;
    if (!row?.running || terminalDockBusy || terminalDockStopping)
        return;
    if (!window.confirm(localizeUiText("Stop this owned session? Running work may be interrupted.") + "\n\n" + (row.label || row.id)))
        return;
    terminalDockStopping = true;
    const epoch = terminalDockEpoch;
    renderTerminalDock();
    try {
        const result = await mutationJson("/api/v1/workspace/terminal-stop", "POST", terminalIdentity(row));
        if (epoch === terminalDockEpoch && sameTerminal(result.dock?.session, row)) {
            terminalDockSelected = result.dock.session;
            terminalDockNotice = localizeUiText(result.dock.confirmed ? "Session stopped." : "Stop was not confirmed. Check the session before retrying.");
        }
    }
    catch {
        if (epoch === terminalDockEpoch)
            terminalDockNotice = localizeUiText("Stop was not confirmed. Check the session before retrying.");
    }
    finally {
        terminalDockStopping = false;
        if (epoch === terminalDockEpoch) {
            renderTerminalDock();
            void refreshTerminalDock();
        }
    }
}
let workspaceReviewEpoch = 0;
let workspaceReviewBusy = false;
let workspaceReviewData = null;
let workspaceReviewSelected = "";
function resetWorkspaceReview() {
    workspaceReviewEpoch++;
    workspaceReviewBusy = false;
    workspaceReviewData = null;
    workspaceReviewSelected = "";
    $("workspace-review-project").disabled = false;
    $("workspace-review-base").disabled = false;
    $("workspace-review-result").hidden = true;
    $("workspace-review-preview").hidden = true;
    $("workspace-review-files").replaceChildren();
    $("workspace-review-diff").replaceChildren();
    setText("workspace-review-status", "");
    $("workspace-review-refresh").disabled = !$("workspace-review-project").value;
}
function closeWorkspaceReview() {
    if ($("workspace-review-panel").hidden)
        return;
    resetWorkspaceReview();
    $("workspace-review-panel").hidden = true;
    $("workspace-review-toggle").setAttribute("aria-expanded", "false");
    syncEmbeddedChatLayout();
}
function populateWorkspaceReviewProjects() {
    const select = $("workspace-review-project"), previous = String(select.value ?? "");
    select.replaceChildren();
    const option = document.createElement("option");
    option.value = "";
    option.textContent = localizeUiText("Choose Git project");
    select.append(option);
    const projects = Object.entries((state.config?.projects ?? {}));
    for (const [id, p] of projects) {
        const item = document.createElement("option");
        item.value = id;
        item.textContent = p.name + " (" + id + ")";
        select.append(item);
    }
    select.value = projects.some(([id]) => id === previous) ? previous : "";
    $("workspace-review-refresh").disabled = !select.value;
}
function toggleWorkspaceReview() {
    if (!$("workspace-review-panel").hidden) {
        closeWorkspaceReview();
        return;
    }
    if ($("workspace-review-toggle").hidden)
        return;
    closeAssistantTaskPanel();
    closeBrainReview();
    closeAssistantDraftPanel();
    populateWorkspaceReviewProjects();
    resetWorkspaceReview();
    $("workspace-review-panel").hidden = false;
    $("workspace-review-toggle").setAttribute("aria-expanded", "true");
    setText("workspace-review-status", "Choose a project and refresh to inspect its changes.");
    syncEmbeddedChatLayout();
}
function workspaceReviewStatusLabel(status) {
    if (status === "commit")
        return "C";
    return status === "??" ? "?" : status;
}
function renderWorkspaceReview(result) {
    workspaceReviewData = result;
    $("workspace-review-result").hidden = !result;
    if (!result)
        return;
    const rows = result.files ?? [];
    for (const [id, value] of [["base-value", result.base], ["head", result.head]]) {
        const element = $("workspace-review-" + id);
        element.textContent = value ? String(value).slice(0, 12) : localizeUiText("No commits yet");
        element.title = String(value ?? "");
    }
    setText("workspace-review-time", formatDate(result.observedAt));
    const additions = rows.reduce((sum, row) => sum + (row.additions ?? 0), 0), deletions = rows.reduce((sum, row) => sum + (row.deletions ?? 0), 0);
    setText("workspace-review-count", String(rows.length) + " " + localizeUiText("shown files"));
    setText("workspace-review-additions", "+" + additions);
    setText("workspace-review-deletions", "−" + deletions);
    const omissions = [result.hidden ? String(result.hidden) + " " + localizeUiText("protected files hidden") : null, result.omitted ? String(result.omitted) + " " + localizeUiText("additional files omitted") : null, rows.some((row) => row.additions === null || row.deletions === null) ? localizeUiText("Counts exclude unavailable and untracked changes.") : null].filter(Boolean);
    $("workspace-review-omitted").hidden = !omissions.length;
    setText("workspace-review-omitted", omissions.join(" · "));
    const list = $("workspace-review-files");
    list.replaceChildren();
    for (const row of rows) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "workspace-review-file";
        button.disabled = !row.preview || workspaceReviewBusy;
        button.setAttribute("aria-pressed", String(workspaceReviewSelected === row.path));
        button.title = row.path;
        const status = document.createElement("span");
        status.className = "workspace-review-file-status";
        status.textContent = workspaceReviewStatusLabel(row.status);
        const file = document.createElement("span");
        file.className = "workspace-review-path";
        file.textContent = row.path;
        const counts = document.createElement("span");
        counts.className = "workspace-review-file-counts";
        for (const [value, kind] of [[row.additions, "added"], [row.deletions, "removed"]]) {
            if (value === null)
                continue;
            const part = document.createElement("span");
            part.className = "review-" + kind;
            part.textContent = (kind === "added" ? "+" : "−") + String(value);
            counts.append(part);
        }
        if (!row.preview) {
            const note = document.createElement("span");
            note.textContent = localizeUiText("No preview");
            counts.append(note);
        }
        button.append(status, file, counts);
        button.addEventListener("click", () => void loadWorkspaceReview(row.path));
        list.append(button);
    }
    list.hidden = rows.length === 0;
}
async function loadWorkspaceReview(file) {
    if (workspaceReviewBusy || $("workspace-review-panel").hidden)
        return;
    const projectId = String($("workspace-review-project").value ?? "");
    const base = String($("workspace-review-base").value ?? "").trim();
    if (!projectId)
        return;
    if (file && (!workspaceReviewData || workspaceReviewData.projectId !== projectId))
        return;
    const epoch = ++workspaceReviewEpoch;
    workspaceReviewBusy = true;
    $("workspace-review-refresh").disabled = true;
    $("workspace-review-project").disabled = true;
    $("workspace-review-base").disabled = true;
    workspaceReviewSelected = file ?? "";
    $("workspace-review-preview").hidden = !file;
    $("workspace-review-diff").replaceChildren();
    setText("workspace-review-preview-note", "");
    if (file)
        $("workspace-review-file-name").textContent = file;
    if (workspaceReviewData)
        renderWorkspaceReview(workspaceReviewData);
    setText("workspace-review-status", "Reading Git changes…");
    try {
        const data = await mutationJson("/api/v1/workspace/review", "POST", { projectId, ...(file ? { ...(workspaceReviewData.base ? { base: workspaceReviewData.base } : {}), file, snapshot: workspaceReviewData.snapshot } : base ? { base } : {}) });
        if (epoch !== workspaceReviewEpoch || $("workspace-review-panel").hidden)
            return;
        const result = data.review;
        if (result?.projectId !== projectId)
            throw new Error("The review could not be confirmed.");
        workspaceReviewData = result;
        if (result.stale) {
            workspaceReviewSelected = "";
            $("workspace-review-preview").hidden = true;
            setText("workspace-review-status", "The project changed. Review the refreshed list before opening a diff.");
        }
        else {
            setText("workspace-review-status", result.files.length || result.hidden || result.omitted ? "Snapshot of project changes. Refresh after editing." : "No visible changes in this comparison.");
            if (file) {
                if (result.protected || !result.patch)
                    setText("workspace-review-preview-note", "Preview unavailable: protected, binary or unsupported content.");
                else {
                    const fragment = document.createDocumentFragment();
                    for (const line of String(result.patch.text).split("\n")) {
                        const span = document.createElement("span");
                        span.textContent = line || " ";
                        span.className = line.startsWith("@@") ? "diff-hunk" : line.startsWith("+") && !line.startsWith("+++") ? "diff-add" : line.startsWith("-") && !line.startsWith("---") ? "diff-remove" : "";
                        fragment.append(span);
                    }
                    $("workspace-review-diff").append(fragment);
                    if (result.patch.untracked)
                        setText("workspace-review-preview-note", "Untracked file. This preview is not a tracked Git patch.");
                }
            }
        }
    }
    catch (error) {
        if (epoch === workspaceReviewEpoch) {
            workspaceReviewData = null;
            workspaceReviewSelected = "";
            $("workspace-review-result").hidden = true;
            $("workspace-review-preview").hidden = true;
            setText("workspace-review-status", error instanceof Error ? error.message : "Review unavailable.");
        }
    }
    finally {
        if (epoch === workspaceReviewEpoch) {
            workspaceReviewBusy = false;
            $("workspace-review-project").disabled = false;
            $("workspace-review-base").disabled = false;
            $("workspace-review-refresh").disabled = !projectId;
            renderWorkspaceReview(workspaceReviewData);
        }
    }
}
function closeAssistantTaskPanel() {
    if ($("assistant-task-panel").hidden)
        return;
    ++assistantTaskEpoch;
    $("assistant-task-panel").hidden = true;
    $("assistant-task-toggle").setAttribute("aria-expanded", "false");
    $("assistant-task-local-summary").open = false;
    clearAssistantTaskRecord("Checking task binding…");
    syncEmbeddedChatLayout();
}
function toggleAssistantTaskPanel() {
    if (!$("assistant-task-panel").hidden) {
        closeAssistantTaskPanel();
        return;
    }
    if ($("assistant-task-toggle").hidden)
        return;
    closeWorkspaceReview();
    closeAssistantDraftPanel();
    closeBrainReview();
    $("assistant-task-panel").hidden = false;
    $("assistant-task-toggle").setAttribute("aria-expanded", "true");
    syncEmbeddedChatLayout();
    void refreshAssistantTaskPanel();
}
function renderAssistantTaskPanel(panel) {
    const task = panel?.match === "bound" ? panel.task : null;
    if (!task) {
        clearAssistantTaskRecord(panel?.match === "ambiguous" ? "Multiple tasks share this conversation. Open Tasks to inspect them." : panel?.match === "none" ? "No saved task is bound to this conversation." : "Open a verified Assistant conversation to see its task.");
    }
    else {
        const key = JSON.stringify([task, state.language, panel.generationActive]);
        if (key !== assistantTaskViewKey) {
            if (assistantTaskRecordId !== task.taskId) {
                $("assistant-task-context-section").open = false;
                $("assistant-history-details").open = false;
            }
            assistantTaskViewKey = key;
            assistantTaskRecordId = task.taskId;
            $("assistant-task-empty").hidden = true;
            $("assistant-task-bound").hidden = false;
            $("assistant-task-title").textContent = task.title;
            const status = taskStatusPresentation(task.status);
            setBadge("assistant-task-status", status.label, status.tone);
            setText("assistant-task-checkpoint", localizeUiText("Checkpoint") + " " + task.checkpointRevision);
            setText("assistant-task-generation", panel.generationActive ? "Generating" : "Idle");
            $("assistant-task-objective").textContent = task.objective;
            $("assistant-task-context").textContent = task.context ?? "";
            $("assistant-task-context-section").hidden = !task.context;
            const continuation = continuationPresentation(task.continuation);
            setBadge("assistant-task-continuation", continuation.label, continuation.tone);
            const note = task.humanInputPending ? "A human reply is saved for the next continuation." : task.freshResume?.status === "prepared" ? "Fresh Chat Resume is prepared." : task.continuation?.reason ? taskReturnReason(task) : "";
            $("assistant-task-continuation-note").hidden = !note;
            setText("assistant-task-continuation-note", note);
            renderTaskHistory("assistant-history", task.recoveryHistory?.taskId === task.taskId ? task.recoveryHistory : null);
            renderLiveTaskPlan("assistant-plan", task);
            renderHumanStep("assistant-human-step", task);
            renderSteering("assistant-steering", task.worker ? null : task, task.status === "active");
            renderWorkers("assistant-worker", task);
            renderGoal("assistant-goal", task);
            assistantTaskList("assistant-task-next", task.next);
            $("assistant-task-no-next").hidden = Boolean(task.next?.length);
            assistantTaskList("assistant-task-completed", task.completed);
            setText("assistant-task-completed-count", String(task.completed?.length ?? 0) + "/" + String(task.completedCount ?? 0));
            const metrics = task.analytics;
            const count = (value) => typeof value === "number" && Number.isFinite(value) ? new Intl.NumberFormat(state.language === "tr" ? "tr-TR" : "en-US").format(value) : "—";
            setText("assistant-task-bound-calls", count(metrics?.calls));
            setText("assistant-task-bound-duration", typeof metrics?.durationMs === "number" ? formatTurnBudgetDuration(metrics.durationMs) : "—");
            setText("assistant-task-bound-failures", count(metrics?.reportedFailures));
            setText("assistant-task-bound-delivered", metrics ? count(metrics.continuationCounts?.["continuation.delivered"] ?? 0) : "—");
        }
    }
    const local = panel?.local;
    const analytics = local?.analytics;
    const number = (value) => typeof value === "number" && Number.isFinite(value) ? new Intl.NumberFormat(state.language === "tr" ? "tr-TR" : "en-US").format(value) : "—";
    setText("assistant-task-processes", number(local?.activeProcesses));
    setText("assistant-task-terminals", number(local?.activeTerminals));
    setText("assistant-task-calls", number(analytics?.calls));
    setText("assistant-task-bytes", typeof analytics?.payloadBytes === "number" ? number(Math.round(analytics.payloadBytes / 1024)) + " KB" : "—");
    setText("assistant-task-failures", number(analytics?.reportedFailures));
    setText("assistant-task-replays", number(analytics?.replaySuppressed));
    setText("assistant-task-duration", typeof analytics?.durationMs === "number" ? formatTurnBudgetDuration(analytics.durationMs) : "—");
    setText("assistant-task-uncertain", number(analytics?.uncertain));
    setText("assistant-task-delivered", analytics ? number(analytics.continuationCounts?.["continuation.delivered"] ?? 0) : "—");
    setText("assistant-task-delivery-failed", analytics ? number(analytics.continuationCounts?.["continuation.delivery_failed"] ?? 0) : "—");
}
async function refreshAssistantTaskPanel() {
    if ($("assistant-task-panel").hidden || state.activeSection !== "chat" || document.hidden || assistantTaskBusy)
        return;
    assistantTaskBusy = true;
    const epoch = assistantTaskEpoch;
    try {
        const result = await requestJson("/api/v1/assistant-task", { backgroundRefresh: true });
        if (epoch === assistantTaskEpoch && !$("assistant-task-panel").hidden && !document.hidden)
            renderAssistantTaskPanel(result.panel);
    }
    catch {
        if (epoch === assistantTaskEpoch && !$("assistant-task-panel").hidden) {
            renderAssistantTaskPanel(null);
            setText("assistant-task-empty", "Task panel is temporarily unavailable.");
        }
    }
    finally {
        assistantTaskBusy = false;
        if (epoch !== assistantTaskEpoch && !$("assistant-task-panel").hidden)
            void refreshAssistantTaskPanel();
    }
}
function invalidateAssistantTaskPanel() {
    ++assistantTaskEpoch;
    if (!$("assistant-task-panel").hidden) {
        clearAssistantTaskRecord("Checking task binding…");
        void refreshAssistantTaskPanel();
    }
}
let assistantDraftSelection = null;
let assistantDraftRevision = 0;
let assistantDraftPending = false;
const assistantDraftUnconfirmed = "Draft insertion was not confirmed. Check the conversation and draft before trying again.";
const assistantDraftErrors = [
    "Assistant draft context is unavailable.", "Assistant skills are unavailable.",
    "Open an idle signed-in Assistant conversation without attachments first.",
    "Draft context expired. Reopen the panel.", "Skill changed or is no longer enabled. Reopen the panel.",
    "Project context changed or is unavailable. Reopen the panel.", "Selected content exceeds the Assistant draft insertion limit.",
    assistantDraftUnconfirmed, "The selected context would exceed the 12,000-character draft limit.", "The selected conversation is not ready for context.",
];
function assistantDraftError(error) {
    const message = error instanceof Error ? error.message : "";
    return assistantDraftErrors.find(known => message.endsWith(known)) ?? "Assistant draft context is unavailable.";
}
function renderAssistantDraftSelection() {
    const skill = assistantDraftSelection?.skills.find(item => item.id === $("assistant-draft-skill").value);
    const project = assistantDraftSelection?.project;
    $("assistant-draft-project-select").disabled = assistantDraftPending;
    $("assistant-draft-skill").disabled = assistantDraftPending || !assistantDraftSelection?.skills.length;
    $("assistant-draft-project").disabled = assistantDraftPending || !project?.folders.length;
    $("assistant-draft-add").disabled = assistantDraftPending || !assistantDraftSelection || (!skill && !$("assistant-draft-project").checked);
    if (skill) {
        const scope = skill.projectId ? project?.name ?? skill.projectId : localizeUiText("All conversations");
        $("assistant-draft-skill-detail").textContent = `${scope} · SKILL.md · SHA-256 ${skill.sha256.slice(0, 12)}`;
        $("assistant-draft-skill-detail").title = skill.sha256;
    }
    else {
        setText("assistant-draft-skill-detail", assistantDraftSelection?.skills.length ? "" : "No enabled skills for this conversation.");
        $("assistant-draft-skill-detail").title = "";
    }
}
function closeAssistantDraftPanel() {
    if ($("assistant-draft-panel").hidden)
        return;
    ++assistantDraftRevision;
    assistantDraftSelection = null;
    assistantDraftPending = false;
    $("assistant-draft-panel").hidden = true;
    $("assistant-draft-toggle").setAttribute("aria-expanded", "false");
    $("assistant-draft-fields").hidden = true;
    $("assistant-draft-skill").replaceChildren();
    $("assistant-draft-project").checked = false;
    $("assistant-draft-folders").replaceChildren();
    setText("assistant-draft-status", "");
    renderAssistantDraftSelection();
    void window.equinoxShell?.cancelAssistantDraft().catch(() => { });
    syncEmbeddedChatLayout();
}
async function toggleAssistantDraftPanel() {
    if (!$("assistant-draft-panel").hidden) {
        closeAssistantDraftPanel();
        return;
    }
    const bridge = window.equinoxShell;
    if ($("assistant-draft-toggle").hidden || !bridge?.prepareAssistantDraft)
        return;
    closeBrainReview();
    closeWorkspaceReview();
    closeAssistantTaskPanel();
    $("assistant-draft-panel").hidden = false;
    $("assistant-draft-toggle").setAttribute("aria-expanded", "true");
    const select = $("assistant-draft-project-select");
    select.replaceChildren(new Option(localizeUiText("No project"), ""));
    for (const [id, project] of Object.entries((state.config?.projects ?? {})))
        select.append(new Option(project.name + " (" + id + ")", id));
    $("assistant-draft-close").focus();
    syncEmbeddedChatLayout();
    await loadAssistantDraftContext();
}
async function loadAssistantDraftContext() {
    const bridge = window.equinoxShell;
    if (!bridge?.prepareAssistantDraft || $("assistant-draft-panel").hidden)
        return;
    const revision = ++assistantDraftRevision;
    assistantDraftSelection = null;
    assistantDraftPending = true;
    $("assistant-draft-fields").hidden = true;
    $("assistant-draft-skill").replaceChildren();
    $("assistant-draft-folders").replaceChildren();
    $("assistant-draft-project").checked = false;
    renderAssistantDraftSelection();
    setText("assistant-draft-status", "Checking available skills and project context…");
    syncEmbeddedChatLayout();
    try {
        const selection = await bridge.prepareAssistantDraft(String($("assistant-draft-project-select").value) || null);
        if (revision !== assistantDraftRevision)
            return;
        assistantDraftSelection = selection;
        const project = selection.project;
        $("assistant-draft-skill").append(new Option(localizeUiText("Choose a skill"), ""), ...selection.skills.map(skill => new Option(selection.skills.some(other => other !== skill && other.name === skill.name)
            ? `${skill.name} · ${skill.projectId ?? localizeUiText("All conversations")} · ${skill.id.slice(-8)}` : skill.name, skill.id)));
        if (project?.folders.length) {
            $("assistant-draft-project-detail").textContent = `${project.name} [${project.projectId}]`;
            for (const folder of project.folders) {
                const item = document.createElement("li");
                item.textContent = `${folder.name} [${folder.rootId}] · ${localizeUiText(folder.access === "project" ? "Project" : "Read only")}`;
                $("assistant-draft-folders").append(item);
            }
        }
        else {
            setText("assistant-draft-project-detail", project ? "No related folders for this project." : "Project context is unavailable for this conversation.");
        }
        $("assistant-draft-fields").hidden = false;
        setText("assistant-draft-status", selection.skills.length || project?.folders.length ? "Review the resulting draft before sending." : "");
    }
    catch (error) {
        if (revision === assistantDraftRevision)
            setText("assistant-draft-status", assistantDraftError(error));
    }
    finally {
        if (revision === assistantDraftRevision) {
            assistantDraftPending = false;
            renderAssistantDraftSelection();
            syncEmbeddedChatLayout();
        }
    }
}
async function appendAssistantDraft() {
    const bridge = window.equinoxShell;
    if (!bridge || !assistantDraftSelection || $("assistant-draft-add").disabled)
        return;
    const target = assistantContextTarget("assistant-draft-status");
    if (!target)
        return;
    const revision = assistantDraftRevision;
    const request = { id: assistantDraftSelection.id, skillId: $("assistant-draft-skill").value || null, includeProject: $("assistant-draft-project").checked };
    assistantDraftPending = true;
    renderAssistantDraftSelection();
    setText("assistant-draft-status", "Checking selected context…");
    try {
        const addition = await bridge.appendAssistantDraft(request);
        if (revision === assistantDraftRevision) {
            if (!appendNativeAssistantContext(addition, target))
                throw new Error(assistantDraftUnconfirmed);
            closeAssistantDraftPanel();
            showToast("Context added to draft. Review before sending.");
            $("assistant-native-input").focus();
        }
    }
    catch (error) {
        if (revision === assistantDraftRevision) {
            assistantDraftSelection = null;
            assistantDraftPending = false;
            $("assistant-draft-fields").hidden = true;
            renderAssistantDraftSelection();
            setText("assistant-draft-status", assistantDraftError(error));
            syncEmbeddedChatLayout();
        }
    }
}
let brainReviewId = null;
let brainReviewRevision = 0;
let brainReviewBusy = false;
function renderBrainReviewAvailability() {
    const brain = state.plugins?.brain;
    const available = state.activeSection === "chat" && !state.setupMode && brain?.searchEnabled === true && brain?.searchCompatible === true && !!window.equinoxShell?.prepareBrainReview;
    $("brain-review-toggle").hidden = !available;
    if (!available)
        closeBrainReview();
}
function renderBrainReviewSelection() {
    $("brain-review-append").disabled = brainReviewBusy || !brainReviewId || !$("brain-review-records").querySelector('input:checked');
}
function closeBrainReview() {
    if ($("brain-review-panel").hidden && !brainReviewId && !brainReviewBusy)
        return;
    ++brainReviewRevision;
    brainReviewId = null;
    brainReviewBusy = false;
    $("brain-review-panel").hidden = true;
    $("brain-review-toggle").setAttribute("aria-expanded", "false");
    $("brain-review-query").value = "";
    $("brain-review-project").value = "";
    $("brain-review-records").replaceChildren();
    setText("brain-review-status", "");
    $("brain-review-search").disabled = false;
    $("brain-review-query").disabled = false;
    $("brain-review-project").disabled = false;
    renderBrainReviewSelection();
    void window.equinoxShell?.cancelBrainReview().catch(() => { });
    syncEmbeddedChatLayout();
}
function invalidateBrainReview() {
    if (!brainReviewId && !brainReviewBusy)
        return;
    ++brainReviewRevision;
    brainReviewId = null;
    brainReviewBusy = false;
    $("brain-review-records").replaceChildren();
    setText("brain-review-status", "Search again after changing the topic.");
    $("brain-review-search").disabled = false;
    $("brain-review-query").disabled = false;
    $("brain-review-project").disabled = false;
    renderBrainReviewSelection();
    void window.equinoxShell?.cancelBrainReview().catch(() => { });
    syncEmbeddedChatLayout();
}
function toggleBrainReview() {
    if (!$("brain-review-panel").hidden) {
        closeBrainReview();
        return;
    }
    if ($("brain-review-toggle").hidden)
        return;
    closeAssistantDraftPanel();
    closeWorkspaceReview();
    closeAssistantTaskPanel();
    $("brain-review-panel").hidden = false;
    $("brain-review-toggle").setAttribute("aria-expanded", "true");
    $("brain-review-query").focus();
    syncEmbeddedChatLayout();
}
function brainReviewError(error) {
    const message = error instanceof Error ? error.message : String(error);
    const known = ["The selected context would exceed the 12,000-character draft limit.", "The selected conversation is not ready for context.", "Assistant memory review is unavailable.", "Invalid memory topic.", "Open an idle signed-in Assistant conversation without attachments first.", "The memory review expired.", "Memory context is unavailable. Check Brain permissions and the index.", "Memory review is unavailable. Search again.", "Memory review expired or selection invalid. Search again.", "Memory changed or permission was revoked. Search again.", "Draft insertion was not confirmed. Check the conversation and draft before trying again."];
    return known.find(value => message === value || message.endsWith(": Error: " + value)) ?? "Memory review could not be confirmed. Check the draft and search again.";
}
async function findBrainReview(event) {
    event.preventDefault();
    if (brainReviewBusy || $("brain-review-panel").hidden)
        return;
    const query = $("brain-review-query").value.trim(), project = $("brain-review-project").value.trim();
    if (!query) {
        setText("brain-review-status", "Enter a memory topic.");
        return;
    }
    const revision = ++brainReviewRevision;
    brainReviewId = null;
    brainReviewBusy = true;
    $("brain-review-records").replaceChildren();
    $("brain-review-search").disabled = true;
    $("brain-review-query").disabled = true;
    $("brain-review-project").disabled = true;
    renderBrainReviewSelection();
    setText("brain-review-status", "Searching local memory…");
    try {
        const result = await window.equinoxShell.prepareBrainReview({ query, ...(project ? { project } : {}) });
        if (revision !== brainReviewRevision || $("brain-review-panel").hidden)
            return;
        brainReviewId = result.id;
        for (const record of result.records) {
            const row = document.createElement("label");
            row.className = "brain-review-record";
            const input = document.createElement("input");
            input.type = "checkbox";
            input.value = record.id;
            input.addEventListener("change", renderBrainReviewSelection);
            const copy = document.createElement("div"), title = document.createElement("strong"), source = document.createElement("small"), excerpt = document.createElement("p");
            title.textContent = record.title;
            source.textContent = record.source;
            excerpt.textContent = record.text;
            copy.append(title, source, excerpt);
            row.append(input, copy);
            $("brain-review-records").append(row);
        }
        setText("brain-review-status", result.contextMode === "off" ? "Manual profile disables contextual assistance." : result.records.length ? "Select the memory sources you want to add." : "No matching memory sources.");
    }
    catch (error) {
        if (revision === brainReviewRevision)
            setText("brain-review-status", brainReviewError(error));
    }
    finally {
        if (revision === brainReviewRevision) {
            brainReviewBusy = false;
            $("brain-review-search").disabled = false;
            $("brain-review-query").disabled = false;
            $("brain-review-project").disabled = false;
            renderBrainReviewSelection();
            syncEmbeddedChatLayout();
        }
    }
}
async function appendBrainReview() {
    if (brainReviewBusy || !brainReviewId)
        return;
    const target = assistantContextTarget("brain-review-status");
    if (!target)
        return;
    const records = [...$("brain-review-records").querySelectorAll('input:checked')].map(input => input.value);
    if (!records.length)
        return;
    const id = brainReviewId, revision = ++brainReviewRevision;
    brainReviewId = null;
    brainReviewBusy = true;
    $("brain-review-search").disabled = true;
    $("brain-review-query").disabled = true;
    $("brain-review-project").disabled = true;
    renderBrainReviewSelection();
    setText("brain-review-status", "Checking selected sources…");
    try {
        const addition = await window.equinoxShell.appendBrainReview({ id, records });
        if (revision === brainReviewRevision) {
            if (!appendNativeAssistantContext(addition, target))
                throw new Error("The selected conversation is not ready for context.");
            closeBrainReview();
            showToast("Memory added to draft. Review before sending.");
            $("assistant-native-input").focus();
        }
    }
    catch (error) {
        if (revision === brainReviewRevision)
            setText("brain-review-status", brainReviewError(error));
    }
    finally {
        if (revision === brainReviewRevision) {
            brainReviewBusy = false;
            $("brain-review-search").disabled = false;
            $("brain-review-query").disabled = false;
            $("brain-review-project").disabled = false;
            renderBrainReviewSelection();
        }
    }
}
async function changeBrainLifecycle(browser = false) {
    if (state.pluginsBusy || !state.plugins?.brain?.searchEnabled)
        return;
    const key = browser ? "browserLifecycleEnabled" : "lifecycleEnabled", busyKey = browser ? "brainBrowserLifecycleBusy" : "brainLifecycleBusy";
    state.pluginsBusy = true;
    state[busyKey] = true;
    renderPlugins();
    try {
        const result = await mutationJson(browser ? "/api/v1/plugins/brain/browser-lifecycle-access" : "/api/v1/plugins/brain/lifecycle-access", "POST", { enabled: !state.plugins.brain[key] });
        state.plugins = result.plugins;
        state.brainDiagnostics = null;
        showToast(state.plugins.brain[key] ? "Automatic refresh enabled" : "Automatic refresh disabled");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pluginsBusy = false;
        state[busyKey] = false;
        renderPlugins();
    }
}
async function changeBrainWeb(open) {
    if (state.pluginsBusy || !window.equinoxShell)
        return;
    state.pluginsBusy = true;
    renderPlugins();
    try {
        if (open)
            await window.equinoxShell.openBrainWeb();
        else
            await window.equinoxShell.stopBrainWeb();
        showToast(open ? "Brain web view opened" : "Brain web view stopped");
    }
    catch {
        showToast("Brain web view could not be confirmed.");
    }
    finally {
        state.pluginsBusy = false;
        await refreshPlugins();
        renderPlugins();
    }
}
async function runBrainDiagnostics() {
    if (state.pluginsBusy || !state.plugins?.brain)
        return;
    state.pluginsBusy = true;
    state.brainDiagnosticsBusy = true;
    renderPlugins();
    try {
        const result = await mutationJson("/api/v1/plugins/brain/diagnostics", "POST", {});
        state.plugins = result.plugins;
        state.brainDiagnostics = result.diagnostics;
    }
    catch (error) {
        state.brainDiagnostics = null;
        showError(error);
    }
    finally {
        state.pluginsBusy = false;
        state.brainDiagnosticsBusy = false;
        renderPlugins();
    }
}
async function brainPreferences(apply = false) {
    if (state.pluginsBusy || !state.plugins?.brain?.searchCompatible)
        return;
    state.pluginsBusy = true;
    renderPlugins();
    try {
        const result = await mutationJson("/api/v1/plugins/brain/preferences", "POST", apply ? { profile: $("brain-profile").value } : {});
        state.plugins = result.plugins;
        state.brainPreferences = result.preferences;
        $("brain-profile").value = result.preferences.profile;
        $("brain-preference-summary").textContent = `${localizeUiText("Automatic sync")}: ${localizeUiText(result.preferences.autoSync ? "Enabled" : "Disabled")} · ${localizeUiText("Context mode")}: ${localizeUiText(result.preferences.contextMode)} · ${result.preferences.contextChars} ${localizeUiText("characters")} · ${localizeUiText("Secret filter")}: ${localizeUiText(result.preferences.secretFilter ? "Enabled" : "Disabled")}`;
        if (apply)
            showToast("Memory profile updated");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pluginsBusy = false;
        renderPlugins();
    }
}
async function reviewBrainUpdate() {
    if (state.pluginsBusy || !state.plugins?.brain?.available)
        return;
    state.pluginsBusy = true;
    state.brainUpdateBusy = true;
    renderPlugins();
    const dialog = $("brain-update-dialog");
    try {
        const result = await mutationJson("/api/v1/plugins/brain/update/plan", "POST", {});
        state.plugins = result.plugins;
        state.brainUpstreamChecked = true;
        state.brainUpstreamVersion = result.upstreamVersion;
        if (!result.planId) {
            showToast(!result.upstreamVersion ? "Upstream version could not be checked" : result.upstreamVersion === state.plugins?.offeredVersion && state.plugins.brain?.version === state.plugins.offeredVersion ? "Brain is up to date" : "Only the reviewed package can be installed");
            return;
        }
        const report = result.report;
        $("brain-update-version").textContent = `${report.currentVersion} → ${report.version}`;
        const actions = Object.values(report.files);
        $("brain-update-changes").textContent = ["added", "updated", "removed"].map(action => `${actions.filter(value => value === action).length} ${localizeUiText(action)}`).join(" · ");
        $("brain-update-trust").hidden = !report.trustReviewRequired;
        const hooks = $("brain-update-hooks");
        hooks.replaceChildren();
        for (const file of report.trustReviewFiles) {
            const li = document.createElement("li");
            li.textContent = file;
            hooks.append(li);
        }
        dialog.returnValue = "cancel";
        dialog.showModal();
        const decision = await new Promise(resolve => dialog.addEventListener("close", () => resolve(dialog.returnValue), { once: true }));
        if (decision !== "apply")
            return;
        state.brainUpdateApplying = true;
        setText("brain-update-status", "Updating Brain…");
        setText("brain-update-review", "Updating Brain…");
        const applied = await mutationJson("/api/v1/plugins/brain/update/apply", "POST", { planId: result.planId });
        state.plugins = applied.plugins;
        state.brainDiagnostics = null;
        state.brainPreferences = null;
        showToast(applied.report.trustReviewRequired ? "Brain updated. Review changed hooks in your other clients." : "Brain updated");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pluginsBusy = false;
        state.brainUpdateBusy = false;
        state.brainUpdateApplying = false;
        await refreshPlugins();
        renderPlugins();
    }
}
async function disconnectBrain() {
    if (state.pluginsBusy || !state.plugins?.brain)
        return;
    state.pluginsBusy = true;
    renderPlugins();
    try {
        const result = await mutationJson("/api/v1/plugins/brain/disconnect", "POST", {});
        state.plugins = result.plugins;
        state.pluginsError = "";
        showToast("Vault disconnected");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pluginsBusy = false;
        renderPlugins();
    }
}
function renderAll() {
    renderDashboard();
    renderOnboarding();
    renderDoctor();
    renderUpdate();
    renderProjects();
    renderTasks();
    renderPermissions();
    renderUninstall();
    renderIntegrations();
    renderBrowserPage();
    renderActivity();
    renderAgentControl();
    renderRuntimeRestartControl();
    renderPlugins();
}
function updateRestartState() {
    $("restart-banner").hidden = !state.restartRequired;
    $("refresh-button").disabled = state.restartRequired || state.restartBusy;
    setConfigEditingEnabled(!state.restartRequired);
    renderRuntimeRestartControl();
}
async function runFullDoctorChecks() {
    if (state.doctorBusy || state.refreshAllBusy)
        return;
    state.doctorBusy = true;
    renderDoctor();
    clearError();
    try {
        const [doctor, repairs] = await Promise.all([
            requestJson("/api/v1/doctor"),
            requestJson("/api/v1/doctor/repairs").catch(() => ({ repairs: null })),
        ]);
        state.doctor = doctor.doctor || null;
        state.doctorRepairs = repairs.repairs || null;
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.doctorBusy = false;
        renderDoctor();
        renderUninstall();
    }
}
// The packaged Electron window can be ready before its owned runtime has
// published the private CLI socket. Retry only the initial read-only hydration,
// never a mutation, and leave manual Refresh available after the bounded wait.
const INITIAL_IPC_RETRY_DELAY_MS = 500;
const INITIAL_IPC_MAX_RETRIES = 120;
function isTransientStartupIpcError(error) {
    return /\b(?:ENOENT|ECONNREFUSED|ECONNRESET|EQUINOX_IPC_STARTING)\b/u.test(error instanceof Error ? error.message : String(error));
}
async function refreshAll({ initial = false, startupRetry = 0 } = {}) {
    const configReadRevision = state.revision;
    if (state.restartRequired || state.refreshAllBusy)
        return;
    state.refreshAllBusy = true;
    ++liveViewEpoch;
    const taskReadGeneration = state.taskReadGeneration;
    clearError();
    $("refresh-button").disabled = true;
    if (initial) {
        $("startup-progress").hidden = false;
        $("startup-failed").hidden = true;
    }
    try {
        // Probe the authenticated runtime once before initial hydration. Do not
        // fan out thirteen failed socket connections on every startup retry.
        const initialHealth = initial ? await requestJson("/api/v1/health") : null;
        const readTelegram = () => requestJson("/api/v1/integrations/telegram").catch(() => null);
        const readUpdate = () => requestJson("/api/v1/update").catch(error => {
            if (!initial)
                throw error;
            return null;
        });
        const readDetails = (telegramRead = readTelegram()) => Promise.all([
            initial ? Promise.resolve({ doctor: null }) : requestJson("/api/v1/doctor").catch(() => ({ doctor: null })),
            initial ? Promise.resolve({ repairs: null }) : requestJson("/api/v1/doctor/repairs").catch(() => ({ repairs: null })),
            requestJson("/api/v1/integrations/peekaboo").catch(() => ({ peekaboo: null })),
            telegramRead,
            requestJson("/api/v1/files/import-settings").catch(() => ({ webFileTransfer: null })),
            requestJson("/api/v1/integrations/http-profiles").catch(() => ({ httpProfiles: null })),
        ]);
        // Manual Refresh retains its parallel, full-snapshot behavior. At startup
        // the optional service/update reads begin only after the workspace paints.
        const [[health, status, config, activity, tasks], manualDetails] = await Promise.all([
            Promise.all([
                initialHealth ?? requestJson("/api/v1/health"),
                requestJson("/api/v1/status"),
                requestJson("/api/v1/config"),
                requestJson("/api/v1/activity").catch(() => ({ events: [] })),
                requestJson("/api/v1/tasks").catch(() => null),
            ]),
            initial ? Promise.resolve(null) : Promise.all([readUpdate(), readDetails()]),
        ]);
        // The status endpoint already reconciles onboarding against the exact
        // browser connection. Only older attached backends need the fallback read.
        const onboarding = status.status?.onboarding ?? (await requestJson("/api/v1/onboarding")).onboarding;
        const setupNeedsTelegram = initial && onboarding?.available === true && onboarding.setupComplete !== true;
        const initialTelegramRead = setupNeedsTelegram ? readTelegram() : undefined;
        state.health = health;
        state.status = status.status;
        observeAgentSafety(status);
        liveStatusAvailable = true;
        browserViewReady = true;
        state.turnBudget = status.status?.turnBudget || null;
        if (!state.turnBudgetDirty && state.turnBudget) {
            state.turnBudgetDraft = {
                enabled: state.turnBudget.enabled !== false,
                cutoffMinutes: Number(state.turnBudget.cutoffMinutes) || 22,
                warningMinutes: Number(state.turnBudget.warningMinutes ?? state.turnBudget.cutoffMinutes - 4),
                checkpointMinutes: Number(state.turnBudget.checkpointMinutes ?? state.turnBudget.cutoffMinutes - 2),
                fallbackResetMinutes: Number(state.turnBudget.fallbackResetMinutes) || 2,
                autoContinueMaxHops: Number(state.turnBudget.autoContinueMaxHops) || 20,
                managedChatLimit: Number(state.turnBudget.managedChatLimit ?? 0),
                workerLimit: Number(state.turnBudget.workerLimit) || 2,
            };
        }
        if (state.revision === configReadRevision || state.revision === config.revision) {
            state.config = clone(config.config);
            state.revision = config.revision;
        }
        state.activity = Array.isArray(activity.events) ? activity.events : [];
        await reconcileLiveTasks(tasks?.tasks, taskReadGeneration);
        state.onboarding = onboarding || null;
        if (initialTelegramRead)
            state.telegram = (await initialTelegramRead)?.telegram || null;
        if (!state.browserSettingsDirty)
            state.browserDraft = null;
        state.restartRequired = false;
        markClean();
        if (initial) {
            // The authenticated runtime and onboarding gate are ready. Reveal the
            // actual workspace before update, desktop and optional service checks.
            renderAll();
            document.body.classList.remove("control-loading");
            if (state.activeSection === "plugins")
                refreshPluginWorkspace();
            else
                void refreshPlugins();
            state.lastRefreshedAt = new Date();
            renderLastRefreshed();
            // Let the browser paint the usable workspace before background work.
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        const initialUpdateRead = initial ? readUpdate().then(update => {
            if (update?.update && !state.updateBusy && !state.updateApplyBusy)
                state.update = update.update;
            startupUpdatePending = false;
            renderUpdate();
            renderDashboard();
            if (startupUpdateRequested) {
                startupUpdateRequested = false;
                if ($("update-dialog").open)
                    void checkForUpdates();
            }
        }) : null;
        const [doctor, doctorRepairs, peekaboo, telegram, webFileTransfer, httpProfiles] = manualDetails
            ? manualDetails[1] : await readDetails(initialTelegramRead);
        if (manualDetails && !state.updateBusy && !state.updateApplyBusy)
            state.update = manualDetails[0]?.update || null;
        // Do not overwrite live first-time pairing state with its earlier read.
        if (!initialTelegramRead && !state.integrationBusy && !state.telegramPairingPollBusy)
            state.telegram = telegram?.telegram || null;
        state.doctor = doctor.doctor || null;
        state.doctorRepairs = doctorRepairs.repairs || null;
        if (peekaboo.peekaboo) {
            state.status = {
                ...(state.status || {}),
                peekaboo: peekaboo.peekaboo,
            };
        }
        state.webFileTransfer = webFileTransfer.webFileTransfer || null;
        state.httpProfiles = httpProfiles.httpProfiles || null;
        startupDetailsPending = false;
        if (initial) {
            // Do not rebuild unrelated editable forms after the user can interact.
            renderDashboard();
            renderUpdate();
            renderIntegrations();
            renderDoctor();
            renderUninstall();
            await initialUpdateRead;
        }
        else
            renderAll();
        document.body.classList.remove("control-loading");
        if (!initial)
            void refreshPlugins();
        state.lastRefreshedAt = new Date();
        renderLastRefreshed();
    }
    catch (error) {
        if (initial && window.equinoxShell?.requestJson
            && startupRetry < INITIAL_IPC_MAX_RETRIES && isTransientStartupIpcError(error)) {
            // A scheduled read-only refresh, not a backend start/restart decision.
            setTimeout(() => { void refreshAll({ initial: true, startupRetry: startupRetry + 1 }); }, INITIAL_IPC_RETRY_DELAY_MS);
        }
        else {
            showError(error);
            if (initial) {
                $("startup-progress").hidden = true;
                $("startup-failed").hidden = false;
            }
        }
    }
    finally {
        state.refreshAllBusy = false;
        $("refresh-button").disabled = state.restartRequired || state.restartBusy;
        renderDoctor(); // Re-enable the explicit check after startup/manual Refresh.
    }
}
function autoRefreshAllowed(live = false) {
    return !document.hidden && !document.body.classList.contains("control-loading")
        && !state.restartRequired && !state.restartBusy
        && (!state.refreshAllBusy || (live && (startupDetailsPending || startupUpdatePending)));
}
async function reconcileLiveTasks(nextTasks, readGeneration) {
    if (state.taskBusy || readGeneration !== state.taskReadGeneration || !Array.isArray(nextTasks))
        return;
    const previous = currentTaskRecord();
    const selected = nextTasks.find((task) => task.taskId === state.selectedTaskId)
        ?? (state.taskDraftDirty ? null : nextTasks.find((task) => task.status === "active") ?? nextTasks[0] ?? null);
    let detail = null;
    if (selected) {
        // Only the selected capsule carries editable text. Never treat a summary
        // as an editable checkpoint or overwrite a dirty human draft.
        if (previous?.taskId === selected.taskId && Array.isArray(previous.completed) && previous.updatedAt === selected.updatedAt && previous.checkpointRevision === selected.checkpointRevision)
            detail = previous;
        else {
            const result = await requestJson(`/api/v1/tasks/${encodeURIComponent(selected.taskId)}`, { backgroundRefresh: true }).catch(() => null);
            if (result?.task?.taskId === selected.taskId)
                detail = result.task;
        }
    }
    if (state.taskBusy || readGeneration !== state.taskReadGeneration)
        return;
    state.tasks = clone(nextTasks);
    if (detail) {
        const index = state.tasks.findIndex((task) => task.taskId === detail.taskId);
        if (index >= 0)
            state.tasks[index] = clone(detail);
    }
    if (state.taskDraftDirty)
        return;
    state.selectedTaskId = selected?.taskId ?? null;
    // A failed detail refresh is not a deletion. Keep the displayed draft
    // read-only until its full current record can be fetched again.
    state.taskDraft = detail ? clone(detail) : state.taskDraft?.taskId === selected?.taskId ? state.taskDraft : null;
}
function livePresentationPath(section) {
    const view = section === "dashboard" || section === "integrations" ? "overview"
        : ["browser", "setup", "tasks", "activity", "permissions"].includes(section) ? section : null;
    return view ? `/api/v1/presentation/${view}` : "/api/v1/presentation";
}
async function refreshLiveState() {
    if (!autoRefreshAllowed(true) || state.onboardingBusy || state.agentControlBusy)
        return;
    if (state.autoRefreshLiveBusy)
        return;
    state.autoRefreshLiveBusy = true;
    const section = state.activeSection;
    const epoch = liveViewEpoch;
    const taskReadGeneration = state.taskReadGeneration;
    try {
        const response = await requestJson(livePresentationPath(section), { backgroundRefresh: true });
        if (epoch !== liveViewEpoch || section !== state.activeSection)
            return;
        if (!response.status || !response.controlCenter)
            throw new Error("Presentation projection unavailable.");
        liveStatusAvailable = true;
        observeAgentSafety(response);
        legacyDevelopmentRuntime = response.compatibility === "legacy-development-runtime";
        state.health = { ok: true, controlCenter: response.controlCenter };
        const previousStatus = state.status || {};
        state.status = {
            ...previousStatus,
            ...response.status,
            // Browser permission fields are fresh only in the projected view. Never
            // merge old connection IDs/consent after a context was not inspected.
            browser: response.status.browser,
            peekaboo: previousStatus.peekaboo?.engine === "winapp" ? previousStatus.peekaboo
                : { ...(previousStatus.peekaboo || {}), ...(response.status.peekaboo || {}) },
        };
        browserViewReady = ["dashboard", "integrations", "browser", "setup"].includes(section);
        if (response.status.turnBudget) {
            state.turnBudget = response.status?.turnBudget || state.turnBudget;
            if (!state.turnBudgetDirty && state.turnBudget) {
                state.turnBudgetDraft = {
                    enabled: state.turnBudget.enabled !== false,
                    cutoffMinutes: Number(state.turnBudget.cutoffMinutes) || 22,
                    warningMinutes: Number(state.turnBudget.warningMinutes ?? state.turnBudget.cutoffMinutes - 4),
                    checkpointMinutes: Number(state.turnBudget.checkpointMinutes ?? state.turnBudget.cutoffMinutes - 2),
                    fallbackResetMinutes: Number(state.turnBudget.fallbackResetMinutes) || 2,
                    autoContinueMaxHops: Number(state.turnBudget.autoContinueMaxHops) || 20,
                    managedChatLimit: Number(state.turnBudget.managedChatLimit ?? 0),
                    workerLimit: Number(state.turnBudget.workerLimit) || 2,
                };
            }
        }
        if (response.activity)
            state.activity = response.activity;
        if (response.tasks)
            await reconcileLiveTasks(response.tasks, taskReadGeneration);
        if (epoch !== liveViewEpoch || section !== state.activeSection)
            return;
        if (response.status.onboarding)
            state.onboarding = response.status.onboarding;
        if (section === "dashboard")
            renderDashboard();
        else
            renderSidebarStatus();
        // An actually incomplete setup is always reconciled with the precise
        // Browser consent observation by the server, regardless of the old view.
        if (section === "setup" || section === "dashboard" || response.status.onboarding?.setupComplete === false)
            renderOnboarding();
        if (section === "tasks")
            renderTasks();
        if (section === "activity")
            renderActivity();
        if (section === "browser")
            renderBrowserPage();
        // Refresh verified service readouts, never the independent editable forms.
        if (section === "integrations")
            renderIntegrationServices();
        renderAgentControl(); // Global emergency stop must never become stale.
        renderRuntimeRestartControl();
        state.lastRefreshedAt = new Date();
        renderLastRefreshed();
    }
    catch {
        if (epoch === liveViewEpoch && section === state.activeSection) {
            // Keep a last confirmed pause banner, but do not advertise stale active
            // permissions or an enabled control while the owner cannot be observed.
            liveStatusAvailable = false;
            agentStatusKnown = false;
            agentSafetyPending = null; // Main still gates any in-flight transition; never infer Resume.
            browserViewReady = false;
            renderAgentControl();
            renderRuntimeRestartControl();
            renderSidebarStatus();
            if (section === "setup")
                renderOnboarding();
            if (section === "browser")
                renderBrowserPage();
            if (section === "dashboard")
                renderDashboard();
            if (section === "integrations")
                renderIntegrationServices();
        }
    }
    finally {
        state.autoRefreshLiveBusy = false;
        if (epoch !== liveViewEpoch && autoRefreshAllowed(true))
            queueMicrotask(() => void refreshLiveState());
    }
}
async function refreshMediumState() {
    if (!autoRefreshAllowed() || state.autoRefreshMediumBusy)
        return;
    const section = state.activeSection;
    if (section === "plugins") {
        void refreshConnectorStatus(true);
        return;
    }
    if (section !== "dashboard" && section !== "integrations" && section !== "setup")
        return;
    state.autoRefreshMediumBusy = true;
    const integrations = section === "integrations";
    try {
        // Full native fingerprinting costs >10 CPU-seconds on Windows. Only
        // passive projected health is inspected, plus visible integration data.
        const [peekaboo, telegram, webFileTransfer, httpProfiles] = await Promise.all([
            section === "dashboard" || integrations ? requestJson("/api/v1/integrations/peekaboo", { backgroundRefresh: true }).catch(() => null) : null,
            integrations || section === "setup" ? requestJson("/api/v1/integrations/telegram", { backgroundRefresh: true }).catch(() => null) : null,
            integrations ? requestJson("/api/v1/files/import-settings", { backgroundRefresh: true }).catch(() => null) : null,
            integrations && !state.httpProfileDraft ? requestJson("/api/v1/integrations/http-profiles", { backgroundRefresh: true }).catch(() => null) : null,
        ]);
        if (peekaboo?.peekaboo)
            state.status = { ...(state.status || {}), peekaboo: peekaboo.peekaboo };
        if (telegram?.telegram && !state.integrationBusy && !state.telegramPairingPollBusy)
            state.telegram = telegram.telegram;
        if (webFileTransfer?.webFileTransfer)
            state.webFileTransfer = webFileTransfer.webFileTransfer;
        if (httpProfiles?.httpProfiles && !state.httpProfileDraft)
            state.httpProfiles = httpProfiles.httpProfiles;
        if (state.activeSection === "integrations") {
            if (!state.httpProfileDraft && !state.telegramBotToken && !state.integrationBusy && !state.httpProfileBusy)
                renderIntegrations();
            else
                renderIntegrationServices();
        }
        if (state.activeSection === "dashboard")
            renderDashboard();
        if (state.activeSection === "setup")
            renderOnboarding();
    }
    catch {
        // Best-effort background refresh; do not interrupt the user for transient failures.
    }
    finally {
        state.autoRefreshMediumBusy = false;
        if (section !== state.activeSection)
            void refreshMediumState();
    }
}
async function refreshSlowState() {
    if (!autoRefreshAllowed() || state.autoRefreshSlowBusy)
        return;
    state.autoRefreshSlowBusy = true;
    const revision = state.revision;
    try {
        const [config, update] = await Promise.all([
            state.dirty || state.dialogMode ? Promise.resolve(null) : requestJson("/api/v1/config", { backgroundRefresh: true }).catch(() => null),
            state.updateBusy || state.updateApplyBusy ? Promise.resolve(null) : requestJson("/api/v1/update", { backgroundRefresh: true }).catch(() => null),
        ]);
        if (config?.config && !state.dirty && !state.dialogMode && state.revision === revision) {
            state.config = clone(config.config);
            state.revision = config.revision;
            renderProjects();
            renderPermissions();
        }
        if (update?.update && !state.updateBusy && !state.updateApplyBusy) {
            state.update = update.update;
            renderUpdate();
        }
    }
    catch {
        // Best-effort background refresh; manual Refresh can surface persistent errors.
    }
    finally {
        state.autoRefreshSlowBusy = false;
    }
}
function refreshVisibleControlCenter() {
    if (document.hidden)
        return;
    const now = Date.now();
    if (now - state.lastAutoRefreshAt < AUTO_REFRESH_FOCUS_DEBOUNCE_MS)
        return;
    state.lastAutoRefreshAt = now;
    void refreshLiveState();
    void refreshMediumState();
}
function validateRootForm({ id, name, root }) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/u.test(id)) {
        return "Identifier must use lowercase letters, numbers, dots, underscores or hyphens.";
    }
    if (!name.trim() || name.trim().length > 100)
        return "Display name must be 1-100 characters.";
    if (!isAbsoluteLocalFolderPath(root))
        return "Folder path must be an absolute non-root local path.";
    if (root.length > 1024)
        return "Folder path is too long.";
    return null;
}
function renderRelatedFolderOptions(selected) {
    const list = $("related-folders-options");
    list.replaceChildren();
    const roots = { ...state.config?.fileRoots, ...state.config?.projects };
    if (state.editingId)
        delete roots[state.editingId];
    for (const [id, folder] of Object.entries(roots)) {
        const label = document.createElement("label");
        label.className = "related-folder-option";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = id;
        input.checked = selected.includes(id);
        const text = document.createElement("span"), name = document.createElement("strong"), root = document.createElement("small");
        name.textContent = folder.name + " (" + id + ")";
        root.textContent = folder.root;
        text.append(name, root);
        label.append(input, text);
        list.append(label);
        input.addEventListener("change", updateRelatedFolderLimit);
    }
    for (const id of selected.filter(id => id !== state.editingId && !Object.hasOwn(roots, id))) {
        const label = document.createElement("label");
        label.className = "related-folder-option";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = id;
        input.checked = true;
        const name = document.createElement("span");
        name.textContent = id + " (" + localizeUiText("Unavailable") + ")";
        label.append(input, name);
        list.append(label);
        input.addEventListener("change", updateRelatedFolderLimit);
    }
    if (!list.childElementCount) {
        const empty = document.createElement("p");
        empty.className = "panel-note";
        empty.textContent = localizeUiText("Add an authorized project or folder first.");
        list.append(empty);
    }
    updateRelatedFolderLimit();
}
function updateRelatedFolderLimit() {
    const choices = Array.from($("related-folders-options").querySelectorAll('input[type="checkbox"]'));
    const count = choices.filter(choice => choice.checked).length;
    for (const choice of choices)
        choice.disabled = !choice.checked && count >= 12;
    setText("related-folders-limit", count + "/12 " + localizeUiText("linked folders"));
}
function openRootDialog({ mode, kind, id = null }) {
    if (!state.config || state.restartRequired)
        return;
    state.dialogMode = mode;
    state.dialogKind = kind;
    state.editingId = id;
    const isProject = kind === "project";
    const isEdit = mode === "edit";
    const definition = isEdit
        ? (isProject ? state.config.projects[id] : state.config.fileRoots[id])
        : null;
    $("root-kind").value = kind;
    $("root-id").value = id || "";
    $("root-id").disabled = isEdit;
    $("root-name").value = definition?.name || "";
    $("root-path").value = definition?.root || "";
    $("root-worktrees").checked = definition?.worktrees !== false;
    $("worktrees-field").hidden = !isProject;
    $("related-folders-field").hidden = !isProject;
    $("related-folders-field").open = false;
    if (isProject)
        renderRelatedFolderOptions(definition?.relatedFolders ?? []);
    $("readonly-note").hidden = isProject;
    $("dialog-error").hidden = true;
    setText("dialog-title", `${isEdit ? "Edit" : "Add"} ${isProject ? "project" : "read-only folder"}`);
    $("root-dialog").showModal();
    setTimeout(() => (isEdit ? $("root-name") : $("root-id")).focus(), 0);
}
function closeRootDialog() {
    $("root-dialog").close();
    state.dialogMode = null;
    state.editingId = null;
}
function removeRoot(kind, id) {
    if (!state.config || state.restartRequired)
        return;
    const definition = kind === "project" ? state.config.projects[id] : state.config.fileRoots[id];
    if (!definition)
        return;
    const confirmed = window.confirm(state.language === "tr"
        ? `“${definition.name}” taslak yapılandırmadan kaldırılsın mı? Diskten hiçbir şey silinmez.`
        : `Remove “${definition.name}” from the draft configuration? Nothing is deleted from disk.`);
    if (!confirmed)
        return;
    if (kind === "project")
        delete state.config.projects[id];
    else
        delete state.config.fileRoots[id];
    markDirty();
    renderAll();
}
function applyRootForm(event) {
    event.preventDefault();
    if (!state.config || state.restartRequired)
        return;
    const kind = state.dialogKind;
    const id = (state.editingId || $("root-id").value).trim();
    const name = $("root-name").value.trim();
    const root = $("root-path").value.trim();
    const error = validateRootForm({ id, name, root });
    if (error) {
        setText("dialog-error", error);
        $("dialog-error").hidden = false;
        return;
    }
    if (state.dialogMode === "add") {
        if (Object.hasOwn(state.config.projects, id) || Object.hasOwn(state.config.fileRoots, id)) {
            setText("dialog-error", "That identifier is already in use by another configured root.");
            $("dialog-error").hidden = false;
            return;
        }
    }
    const duplicate = [
        ...Object.entries((state.config.projects || {})),
        ...Object.entries((state.config.fileRoots || {})),
    ].some(([otherId, definition]) => otherId !== id && definition.root === root);
    if (duplicate) {
        setText("dialog-error", "That folder path is already configured under another root.");
        $("dialog-error").hidden = false;
        return;
    }
    if (kind === "project") {
        const related = Array.from($("related-folders-options").querySelectorAll('input[type="checkbox"]:checked')).map(input => input.value);
        if (related.length > 12) {
            setText("dialog-error", "Choose up to 12 existing authorized projects or folders.");
            $("dialog-error").hidden = false;
            return;
        }
        state.config.projects[id] = { name, root, worktrees: $("root-worktrees").checked, ...(related.length ? { relatedFolders: related } : {}) };
    }
    else {
        state.config.fileRoots[id] = {
            name,
            root,
            access: "read-only",
        };
    }
    markDirty();
    renderAll();
    closeRootDialog();
    showToast("Draft updated. Save when you are ready.");
}
async function chooseFolderForDialog() {
    if (state.pickerBusy || state.restartRequired)
        return;
    const button = $("choose-folder-button");
    state.pickerBusy = true;
    button.disabled = true;
    button.textContent = localizeUiText("Choosing…");
    $("dialog-error").hidden = true;
    try {
        const result = await pickLocalFolder();
        if (result.cancelled) {
            showToast("Folder selection cancelled.");
            return;
        }
        if (isAbsoluteLocalFolderPath(result.path)) {
            $("root-path").value = result.path;
            $("root-path").focus();
        }
    }
    catch (error) {
        setText("dialog-error", error instanceof Error ? error.message : String(error));
        $("dialog-error").hidden = false;
    }
    finally {
        state.pickerBusy = false;
        button.disabled = false;
        button.textContent = localizeUiText("Choose folder…");
    }
}
function clearBrowserDraft() {
    state.browserDraft = null;
    state.browserDraftBaseline = null;
    state.browserSettingsDirty = false;
}
async function selectBrowserSettingsTarget(value) {
    $("browser-settings-target").value = state.browserSettingsTarget;
    if (state.browserSettingsBusy || value === state.browserSettingsTarget || !["agent", "user"].includes(value))
        return;
    if (state.browserSettingsDirty) {
        const choice = await chooseDraftAction(state.browserSettingsTarget === "agent"
            ? "Apply changes to Agent Browser before switching? Browser automation changes take effect in that profile immediately."
            : "Apply changes to Your Browser before switching? Browser automation changes take effect in that profile immediately.", "Apply and switch", !$("apply-browser-settings").disabled);
        if (state.browserSettingsBusy || choice === "stay")
            return;
        if (choice === "save" && !await saveBrowserSettings())
            return;
    }
    state.browserSettingsTarget = value;
    clearBrowserDraft();
    renderBrowserPage();
}
function updateBrowserDraftFromInputs() {
    const baseline = browserSettingsFromStatus(state.browserSettingsTarget);
    if (!baseline || state.browserSettingsBusy || state.browserDraft?.expectedConnectionId !== baseline.expectedConnectionId)
        return;
    state.browserDraftBaseline ??= baseline;
    const original = state.browserDraftBaseline;
    state.browserDraft = {
        ...original,
        enabled: $("browser-control-toggle").checked,
        agentCursorEnabled: $("browser-cursor-toggle").checked,
        agentCursorName: $("browser-agent-name").value.slice(0, 32),
    };
    state.browserSettingsDirty =
        state.browserDraft.enabled !== original.enabled ||
            state.browserDraft.agentCursorEnabled !== original.agentCursorEnabled ||
            state.browserDraft.agentCursorName !== original.agentCursorName;
    if (!state.browserSettingsDirty)
        state.browserDraftBaseline = null;
    renderBrowserPage();
}
async function openAgentBrowserFromControlCenter() {
    if (state.agentBrowserBusy)
        return;
    clearError();
    state.agentBrowserBusy = true;
    renderBrowserPage();
    try {
        const result = await mutationJson("/api/v1/browser/agent/open", "POST", {});
        state.status = state.status || {};
        state.status.browser = {
            ...(state.status.browser || {}),
            agentBrowser: result.agentBrowser || state.status.browser?.agentBrowser || null,
        };
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Agent Browser opened.");
        setTimeout(() => void refreshAll(), 900);
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.agentBrowserBusy = false;
        renderBrowserPage();
        renderIntegrations();
    }
}
async function saveBrowserSettings() {
    const draft = state.browserDraft;
    const original = state.browserDraftBaseline;
    const baseline = browserSettingsFromStatus(state.browserSettingsTarget);
    if (!draft || !original || !state.browserSettingsDirty || state.browserSettingsBusy ||
        !baseline || draft.context !== baseline.context || draft.expectedConnectionId !== baseline.expectedConnectionId)
        return false;
    const { context: target, expectedConnectionId } = draft;
    const changes = {
        context: target, expectedConnectionId,
        ...(draft.enabled !== original.enabled ? { enabled: draft.enabled } : {}),
        ...(draft.agentCursorEnabled !== original.agentCursorEnabled ? { agentCursorEnabled: draft.agentCursorEnabled } : {}),
        ...(draft.agentCursorName !== original.agentCursorName ? { agentCursorName: draft.agentCursorName } : {}),
    };
    clearError();
    state.browserSettingsBusy = true;
    renderBrowserPage();
    try {
        const result = await mutationJson("/api/v1/browser/settings", "PUT", changes);
        const settings = result.settings || {};
        const browser = state.status?.browser || {};
        const previousContext = browser.contexts?.[target] || {};
        if (previousContext.settingsConnectionId === expectedConnectionId) {
            const updatedContext = {
                ...previousContext,
                controlEnabled: typeof settings.enabled === "boolean" ? settings.enabled : changes.enabled ?? previousContext.controlEnabled,
                agentCursorEnabled: typeof settings.agentCursorEnabled === "boolean" ? settings.agentCursorEnabled : changes.agentCursorEnabled ?? previousContext.agentCursorEnabled,
                agentCursorName: typeof settings.agentCursorName === "string" ? settings.agentCursorName : changes.agentCursorName ?? previousContext.agentCursorName,
            };
            state.status.browser = {
                ...browser,
                contexts: { ...browser.contexts, [target]: updatedContext },
                ...(target === "user" ? {
                    controlEnabled: updatedContext.controlEnabled,
                    agentCursorEnabled: updatedContext.agentCursorEnabled,
                    agentCursorName: updatedContext.agentCursorName,
                    nativeHostConnected: Boolean(settings.nativeHostConnected ?? browser.nativeHostConnected),
                    localConnected: Boolean(settings.localConnected ?? browser.localConnected),
                } : {}),
            };
        }
        clearBrowserDraft();
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        renderDashboard();
        renderBrowserPage();
        renderIntegrations();
        renderActivity();
        showToast("Browser settings updated.");
        return true;
    }
    catch (error) {
        showError(error);
        return false;
    }
    finally {
        state.browserSettingsBusy = false;
        renderBrowserPage();
    }
}
async function startTelegramPairingUi() {
    if (state.integrationBusy || !state.telegramBotToken.trim())
        return;
    clearError();
    state.integrationBusy = true;
    renderIntegrations();
    renderOnboarding();
    try {
        const result = await mutationJson("/api/v1/integrations/telegram/pair/start", "POST", {
            botToken: state.telegramBotToken.trim(),
        });
        state.telegram = { ...(state.telegram || {}), configured: false, ready: false, needsAttention: false, pairing: result.pairing };
        state.telegramBotToken = "";
        if ($("setup-telegram-token"))
            $("setup-telegram-token").value = "";
        state.telegramSetupSkipped = false;
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Telegram pairing started. Send /start to your bot.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.integrationBusy = false;
        renderIntegrations();
        renderOnboarding();
    }
}
async function refreshTelegramPairing() {
    const pairing = state.telegram?.pairing;
    if (document.hidden || state.telegramPairingPollBusy || !pairing?.active || pairing.candidateFound)
        return;
    state.telegramPairingPollBusy = true;
    try {
        const result = await requestJson("/api/v1/integrations/telegram/pair", { backgroundRefresh: true });
        state.telegram = { ...(state.telegram || {}), pairing: result.pairing };
        renderIntegrations();
        renderOnboarding();
    }
    catch {
        // Pairing polling is best-effort; explicit actions remain the error surface.
    }
    finally {
        state.telegramPairingPollBusy = false;
    }
}
async function confirmTelegramPairingUi() {
    if (state.integrationBusy || !state.telegram?.pairing?.candidateFound)
        return;
    clearError();
    state.integrationBusy = true;
    renderIntegrations();
    renderOnboarding();
    try {
        const result = await mutationJson("/api/v1/integrations/telegram/pair/confirm", "POST", {});
        state.telegram = { ...(result.telegram || {}), pairing: { active: false, candidateFound: false }, pendingInboundCount: 0 };
        state.telegramSetupSkipped = false;
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Telegram paired successfully.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.integrationBusy = false;
        renderIntegrations();
        renderOnboarding();
    }
}
async function cancelTelegramPairingUi() {
    if (state.integrationBusy)
        return;
    clearError();
    state.integrationBusy = true;
    try {
        await mutationJson("/api/v1/integrations/telegram/pair/cancel", "POST", {});
        state.telegram = { ...(state.telegram || {}), configured: false, ready: false, needsAttention: false, pairing: { active: false, candidateFound: false } };
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Telegram pairing cancelled.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.integrationBusy = false;
        renderIntegrations();
        renderOnboarding();
    }
}
async function changeWebImportFolder() {
    if (state.integrationBusy || state.pickerBusy)
        return;
    clearError();
    state.integrationBusy = true;
    state.pickerBusy = true;
    renderIntegrations();
    try {
        const picked = await pickLocalFolder();
        if (picked.cancelled)
            return showToast("Folder selection cancelled.");
        const result = await mutationJson("/api/v1/files/import-settings", "PUT", { path: picked.path });
        state.webFileTransfer = result.webFileTransfer;
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Web file transfer folder updated.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pickerBusy = false;
        state.integrationBusy = false;
        renderIntegrations();
    }
}
async function resetWebImportFolder() {
    if (state.integrationBusy || state.pickerBusy || state.webFileTransfer?.isDefault)
        return;
    clearError();
    state.integrationBusy = true;
    renderIntegrations();
    try {
        const result = await mutationJson("/api/v1/files/import-settings", "PUT", { path: null });
        state.webFileTransfer = result.webFileTransfer;
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Web file transfer folder reset to default.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.integrationBusy = false;
        renderIntegrations();
    }
}
async function changeTelegramDownloadFolder() {
    if (state.integrationBusy || state.pickerBusy)
        return;
    clearError();
    state.pickerBusy = true;
    state.integrationBusy = true;
    renderIntegrations();
    try {
        const picked = await pickLocalFolder();
        if (picked.cancelled)
            return showToast("Folder selection cancelled.");
        if (!isAbsoluteLocalFolderPath(picked.path))
            throw new Error("Folder picker returned an invalid path.");
        const result = await mutationJson("/api/v1/integrations/telegram/downloads", "PUT", { path: picked.path });
        state.telegram = { ...(state.telegram || {}), downloads: result.downloads };
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Telegram download folder updated.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.pickerBusy = false;
        state.integrationBusy = false;
        renderIntegrations();
    }
}
async function resetTelegramDownloadFolder() {
    if (state.integrationBusy || state.pickerBusy || state.telegram?.downloads?.isDefault)
        return;
    clearError();
    state.integrationBusy = true;
    renderIntegrations();
    try {
        const result = await mutationJson("/api/v1/integrations/telegram/downloads", "PUT", { path: null });
        state.telegram = { ...(state.telegram || {}), downloads: result.downloads };
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Telegram download folder reset to default.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.integrationBusy = false;
        renderIntegrations();
    }
}
async function updateTelegramRemoteControlUi(enabled) {
    if (state.integrationBusy)
        return;
    clearError();
    state.integrationBusy = true;
    renderIntegrations();
    try {
        const result = await mutationJson("/api/v1/integrations/telegram/remote-control", "PUT", { enabled: Boolean(enabled) });
        state.telegram = { ...(state.telegram || {}), remoteControl: result.remoteControl };
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast(enabled ? "Telegram remote control enabled." : "Telegram remote control disabled.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.integrationBusy = false;
        renderIntegrations();
    }
}
async function testTelegramConnection() {
    if (state.integrationBusy)
        return;
    clearError();
    state.integrationBusy = true;
    renderIntegrations();
    try {
        await mutationJson("/api/v1/integrations/telegram/test", "POST", {});
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Telegram test message sent.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.integrationBusy = false;
        renderIntegrations();
    }
}
async function disconnectTelegramConnection() {
    if (state.integrationBusy)
        return;
    clearError();
    state.integrationBusy = true;
    renderIntegrations();
    try {
        await mutationJson("/api/v1/integrations/telegram/disconnect", "POST", {});
        state.telegram = { configured: false, ready: false, needsAttention: false, userIdHint: null, pairing: { active: false, candidateFound: false }, pendingInboundCount: 0 };
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Telegram disconnected.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.integrationBusy = false;
        renderIntegrations();
    }
}
async function refreshHttpProfiles() {
    const result = await requestJson("/api/v1/integrations/http-profiles");
    state.httpProfiles = result.httpProfiles || { agentProfileManagementEnabled: true, profiles: [] };
    return state.httpProfiles;
}
async function updateHttpProfileManagement(enabled) {
    if (state.httpProfileBusy)
        return;
    clearError();
    state.httpProfileBusy = true;
    renderIntegrations();
    try {
        const result = await mutationJson("/api/v1/integrations/http-profiles/management", "PUT", { enabled });
        state.httpProfiles = result.httpProfiles || state.httpProfiles;
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("HTTP profile management updated.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.httpProfileBusy = false;
        renderIntegrations();
    }
}
function linesFromField(value) {
    return String(value || "")
        .split(/\r?\n/u)
        .map((item) => item.trim())
        .filter(Boolean);
}
async function saveHttpProfile(form) {
    if (state.httpProfileBusy)
        return;
    clearError();
    const data = new FormData(form);
    const id = String(data.get("id") || "").trim();
    const label = String(data.get("label") || "").trim();
    const origin = String(data.get("origin") || "").trim();
    const basePath = String(data.get("basePath") || "").trim();
    const authType = String(data.get("authType") || "");
    const authHeader = String(data.get("authHeader") || "").trim();
    const allowedMethods = data.getAll("allowedMethod").map(String);
    const allowedPathPrefixes = linesFromField(data.get("allowedPathPrefixes"));
    const allowedAgentHeaders = linesFromField(data.get("allowedAgentHeaders"));
    const timeoutMs = Number.parseInt(String(data.get("timeoutMs") || ""), 10);
    const credential = String(data.get("credential") || "");
    if (!/^[a-z][a-z0-9._-]{0,63}$/u.test(id))
        return showError(new Error("Profile ID must start with a lowercase letter and use only lowercase letters, numbers, dots, underscores or hyphens."));
    if (!label || label.length > 100)
        return showError(new Error("Display name must be 1-100 characters."));
    if (!origin.startsWith("https://"))
        return showError(new Error("HTTPS origin must start with https://."));
    if (!basePath.startsWith("/") || basePath.startsWith("//"))
        return showError(new Error("Base path must begin with exactly one /."));
    if (allowedMethods.length < 1)
        return showError(new Error("Choose at least one allowed method."));
    if (allowedPathPrefixes.length < 1)
        return showError(new Error("Add at least one allowed path prefix."));
    if (authType === "secret_header" && !authHeader)
        return showError(new Error("Secret header name is required."));
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000)
        return showError(new Error("Request timeout must be between 1000 and 30000 ms."));
    const profile = {
        id,
        label,
        origin,
        basePath,
        auth: authType === "secret_header" ? { type: "secret_header", headerName: authHeader } : { type: "bearer" },
        allowedMethods,
        allowedPathPrefixes,
        allowedAgentHeaders,
        timeoutMs,
    };
    // Preserve the user's draft across the request and a failed save.
    // Only a credential entered in this form is held in transient renderer
    // memory; stored credentials are never read or repopulated.
    state.httpProfileDraft = { ...state.httpProfileDraft, id, label, origin, basePath, authType, authHeader, allowedMethods, allowedPathPrefixes, allowedAgentHeaders, timeoutMs, enteredCredential: credential };
    state.httpProfileBusy = true;
    renderIntegrations();
    try {
        await mutationJson("/api/v1/integrations/http-profiles/profile", "PUT", {
            profile,
            ...(credential ? { credential } : {}),
        });
        await refreshHttpProfiles();
        state.httpProfileDraft = null;
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Profile saved.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.httpProfileBusy = false;
        renderIntegrations();
    }
}
async function testHttpProfileConnection(profile) {
    if (state.httpProfileBusy || !profile?.ready)
        return;
    clearError();
    state.httpProfileBusy = true;
    renderIntegrations();
    try {
        const method = profile.allowedMethods?.includes("GET") ? "GET" : profile.allowedMethods?.[0];
        const path = profile.allowedPathPrefixes?.[0] || "/";
        const response = await mutationJson("/api/v1/integrations/http-profiles/test", "POST", {
            profileId: profile.id,
            method,
            path,
            query: {},
            headers: {},
        });
        const result = response.result || {};
        state.httpProfileTestResults[profile.id] = `HTTP ${result.status ?? 0} · ${result.durationMs ?? 0} ms`;
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast(`HTTP test returned status ${result.status ?? 0}.`);
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.httpProfileBusy = false;
        renderIntegrations();
    }
}
async function deleteHttpProfileFromControlCenter(profile) {
    if (state.httpProfileBusy || !profile?.id)
        return;
    if (!window.confirm(localizeUiText("Delete this HTTP profile and its saved credential?")))
        return;
    clearError();
    state.httpProfileBusy = true;
    renderIntegrations();
    try {
        await mutationJson("/api/v1/integrations/http-profiles/delete", "POST", { profileId: profile.id });
        await refreshHttpProfiles();
        if (state.httpProfileDraft?.id === profile.id)
            state.httpProfileDraft = null;
        delete state.httpProfileTestResults[profile.id];
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        showToast("Profile deleted.");
    }
    catch (error) {
        showError(error);
    }
    finally {
        state.httpProfileBusy = false;
        renderIntegrations();
    }
}
async function checkForUpdates() {
    if (startupUpdatePending) {
        startupUpdateRequested = true;
        return;
    }
    if (state.updateBusy)
        return;
    if (!state.update) {
        state.updateBusy = true;
        renderUpdate();
        try {
            state.update = (await requestJson("/api/v1/update")).update || null;
        }
        catch (error) {
            showError(error);
        }
        finally {
            state.updateBusy = false;
            renderUpdate();
        }
        if (!state.update)
            return;
    }
    const factoryMode = state.update?.factory?.mode === "factory-source";
    const mainChannel = (["source", "managed-source"].includes(state.update?.installationKind) ||
        (state.update?.installationKind === "managed-main" && state.update?.main?.mode === "signed-native")) &&
        state.update?.main?.checkSupported === true;
    if (state.updateBusy || (!factoryMode && !state.update?.selfUpdateSupported && !mainChannel && !state.update?.managedInstallation))
        return;
    clearError();
    state.updateBusy = true;
    renderUpdate();
    try {
        const result = await mutationJson("/api/v1/update/check", "POST", {});
        state.update = result.update || state.update;
        renderUpdate();
        if (factoryMode) {
            showToast(state.update?.factory?.state === "behind" ? "Local Factory update available."
                : state.update?.factory?.state === "up_to_date" ? "Factory is up to date." : "Factory update check unavailable.");
        }
        else if (mainChannel) {
            const main = state.update?.main || {};
            if (main.mode === "signed-native") {
                if (main.state === "behind")
                    showToast("Update available.");
                else if (main.state === "up_to_date")
                    showToast("Equinox Local is up to date.");
                else if (main.state === "unavailable")
                    showToast("Unable to check for updates.");
            }
            else if (main.state === "behind")
                showToast("A verified Main snapshot update is available.");
            else if (main.state === "up_to_date")
                showToast("Main snapshot is up to date.");
            else if (main.state === "unavailable")
                showToast("Main update check is unavailable; no up-to-date result was assumed.");
            else
                showToast("Main source identity check finished.");
        }
        else {
            showToast("Use the current signed Main installer.");
        }
    }
    catch (error) {
        showError(error);
        try {
            const latest = await requestJson("/api/v1/update");
            state.update = latest.update || state.update;
        }
        catch {
            // Keep the last safe update snapshot if the status read also fails.
        }
    }
    finally {
        state.updateBusy = false;
        renderUpdate();
    }
}
async function applyAvailableUpdate() {
    const factoryMode = state.update?.factory?.mode === "factory-source";
    const factoryReady = Boolean(factoryMode && state.update?.factory?.state === "behind" &&
        state.update?.factory?.updateAvailable && !state.update?.factory?.applying);
    const signedNativeMain = state.update?.installationKind === "managed-main" &&
        state.update?.main?.mode === "signed-native";
    const canApplyMain = Boolean(signedNativeMain && state.update?.main?.applyAvailable && !state.update?.main?.applyError);
    if (state.updateApplyBusy || state.updateBusy || (!factoryReady && !canApplyMain))
        return;
    clearError();
    state.updateApplyBusy = true;
    renderUpdate();
    try {
        const result = await mutationJson("/api/v1/update/apply", "POST", {});
        const scheduled = result.result || {};
        if (factoryMode) {
            state.update = { ...(state.update || {}), factory: { ...(state.update?.factory || {}),
                    applying: true, restartScheduledFor: scheduled.targetSha || state.update?.factory?.targetSha || null } };
        }
        else {
            state.update = { ...(state.update || {}), main: { ...(state.update?.main || {}), applying: false, restartScheduledFor: scheduled.targetSha || state.update?.main?.targetSha || null } };
        }
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        renderUpdate();
        renderActivity();
        showToast(factoryMode ? "Factory update started. The application will close and reopen." : "Update started. Equinox Local may restart.");
    }
    catch (error) {
        showError(error);
        try {
            const latest = await requestJson("/api/v1/update");
            state.update = latest.update || state.update;
        }
        catch {
            // Keep the last safe update snapshot if the status read also fails.
        }
    }
    finally {
        state.updateApplyBusy = false;
        renderUpdate();
    }
}
function stopOnboardingReconnect() {
    if (state.onboardingReconnectTimer) {
        clearTimeout(state.onboardingReconnectTimer);
        state.onboardingReconnectTimer = null;
    }
}
async function pollOnboardingReconnect(attempt = 0, previousServerPid = null) {
    const maxAttempts = 30;
    let controlCenterResponded = false;
    try {
        const [onboarding, status, health, doctor] = await Promise.all([
            requestJson("/api/v1/onboarding"),
            requestJson("/api/v1/status"),
            requestJson("/api/v1/health"),
            requestJson("/api/v1/doctor").catch(() => ({ doctor: null })),
        ]);
        controlCenterResponded = true;
        state.onboarding = onboarding.onboarding || state.onboarding;
        state.status = status.status || state.status;
        if (status.status) {
            browserViewReady = true;
            liveStatusAvailable = true;
            observeAgentSafety(status);
        }
        state.health = health;
        state.doctor = doctor.doctor || state.doctor;
        if (state.onboarding?.connectedThroughTunnel) {
            stopOnboardingReconnect();
            state.onboardingBusy = false;
            renderAll();
            showToast("Equinox Local is connected to ChatGPT.");
            return;
        }
        // The old local-only runtime can answer briefly before the shell restart.
        // Only report a failed tunnel handoff after observing a DIFFERENT server.
        const nextPid = state.status?.server?.pid;
        if (state.onboarding?.needsAttention &&
            Number.isInteger(previousServerPid) && Number.isInteger(nextPid) &&
            previousServerPid !== nextPid) {
            stopOnboardingReconnect();
            state.onboardingBusy = false;
            renderAll();
            showError(new Error("Equinox Local restarted in local-only mode, not through the tunnel. Your saved credentials remain on this computer. Check Windows Shell runtime diagnostics before reconnecting."));
            return;
        }
    }
    catch {
        // A short connection failure is expected while the runtime restarts.
    }
    if (attempt + 1 >= maxAttempts) {
        stopOnboardingReconnect();
        state.onboardingBusy = false;
        renderOnboarding();
        showError(new Error(controlCenterResponded
            ? "Equinox Local restarted but is not in tunnel mode. Your saved credentials were kept locally; inspect the Windows Shell runtime diagnostics instead of re-entering the same values."
            : "Equinox Local's local Control Center did not respond after restart. This does not prove your Tunnel ID or API key is wrong. Inspect the Windows Shell runtime diagnostics before trying again."));
        return;
    }
    state.onboardingReconnectTimer = setTimeout(() => {
        void pollOnboardingReconnect(attempt + 1, previousServerPid);
    }, 1_200);
}
async function submitTunnelOnboarding(event) {
    event.preventDefault();
    if (state.onboardingBusy || state.onboarding?.available !== true)
        return;
    const tunnelIdInput = $("onboarding-tunnel-id");
    const runtimeKeyInput = $("onboarding-runtime-key");
    const tunnelId = tunnelIdInput.value.trim();
    const runtimeKey = runtimeKeyInput.value;
    clearError();
    stopOnboardingReconnect();
    state.onboardingBusy = true;
    renderOnboarding();
    try {
        const result = await mutationJson("/api/v1/onboarding/tunnel", "POST", {
            tunnelId,
            runtimeKey,
        });
        runtimeKeyInput.value = "";
        state.onboarding = {
            ...(state.onboarding || {}),
            available: true,
            managed: true,
            transportConfigured: true,
            connectedThroughTunnel: false,
            needsAttention: false,
            tunnelId: result.result?.tunnelId || tunnelId,
        };
        renderOnboarding();
        showToast("Tunnel settings saved. Equinox Local is restarting safely…");
        void pollOnboardingReconnect(0, state.status?.server?.pid ?? null);
    }
    catch (error) {
        state.onboardingBusy = false;
        renderOnboarding();
        showError(error);
    }
}
async function submitUninstall(event) {
    event.preventDefault();
    if (state.uninstallBusy || state.uninstallScheduled ||
        !hasManagedUninstall())
        return;
    const confirmation = $("uninstall-confirmation");
    const removeData = $("uninstall-remove-data");
    if (confirmation?.value !== "UNINSTALL") {
        renderUninstall();
        return;
    }
    clearError();
    state.uninstallBusy = true;
    renderUninstall();
    try {
        const response = await mutationJson("/api/v1/uninstall", "POST", {
            confirm: "UNINSTALL",
            removeUserData: Boolean(removeData?.checked),
        });
        state.uninstallScheduled = response.result?.scheduled === true;
        if (!state.uninstallScheduled)
            throw new Error("Equinox Local did not confirm the uninstall schedule.");
        renderUninstall();
        showToast(removeData?.checked
            ? "Uninstall scheduled. Local user data will also be removed."
            : "Uninstall scheduled. Workspace and configuration will be preserved.");
    }
    catch (error) {
        state.uninstallBusy = false;
        state.uninstallScheduled = false;
        renderUninstall();
        showError(error);
    }
}
function stopRuntimeRestartPolling() {
    if (state.runtimeRestartTimer) {
        clearTimeout(state.runtimeRestartTimer);
        state.runtimeRestartTimer = null;
    }
}
async function pollRuntimeRestart(previousPid, attempt = 0) {
    const maxAttempts = 45;
    try {
        const status = await requestJson("/api/v1/status");
        const currentPid = status.status?.server?.pid ?? null;
        if (currentPid && currentPid !== previousPid) {
            stopRuntimeRestartPolling();
            window.location.reload();
            return;
        }
    }
    catch {
        // A short connection failure is expected while the runtime restarts.
    }
    if (attempt + 1 >= maxAttempts) {
        stopRuntimeRestartPolling();
        state.restartBusy = false;
        renderRuntimeRestartControl();
        $("refresh-button").disabled = state.restartRequired;
        showError(new Error("Equinox Local did not reconnect after the restart. Refresh to inspect the current runtime state."));
        return;
    }
    state.runtimeRestartTimer = setTimeout(() => {
        void pollRuntimeRestart(previousPid, attempt + 1);
    }, 1_000);
}
async function toggleAgentControl() {
    if (!agentOwnerReceipt || state.agentControlBusy || agentSafetyPending)
        return;
    const ownerReceipt = agentOwnerReceipt;
    clearError();
    const paused = liveStatusAvailable && agentStatusKnown && (state.status?.agentControl?.paused === true || state.status?.agentControl?.state === "PAUSED");
    state.agentControlBusy = true;
    ++liveViewEpoch;
    renderAgentControl();
    try {
        const endpoint = paused ? "/api/v1/agent/resume" : "/api/v1/agent/pause";
        const response = await requestJson(endpoint, { method: "POST", body: "{}", ownerReceipt });
        state.status = {
            ...(state.status || {}),
            agentControl: response.agentControl || {},
        };
        liveStatusAvailable = false;
        agentStatusKnown = false; // A fresh status, not the mutation receipt alone, permits Resume.
        showToast(paused ? "Agent resumed." : "Emergency Stop activated. Agent mutations are paused.");
        const refreshedStatus = await requestJson("/api/v1/status").catch(() => null);
        if (refreshedStatus?.status) {
            state.status = refreshedStatus.status;
            browserViewReady = true;
            liveStatusAvailable = true;
            observeAgentSafety(refreshedStatus);
        }
        const activity = await requestJson("/api/v1/activity").catch(() => null);
        if (activity?.events)
            state.activity = activity.events;
        const taskReadGeneration = state.taskReadGeneration;
        const tasks = await requestJson("/api/v1/tasks").catch(() => null);
        await reconcileLiveTasks(tasks?.tasks, taskReadGeneration);
    }
    catch (error) {
        liveStatusAvailable = false;
        agentStatusKnown = false;
        agentSafetyPending = null;
        showError(error);
    }
    finally {
        state.agentControlBusy = false;
        renderAll();
    }
}
async function saveTurnBudgetSettings() {
    if (state.turnBudgetBusy)
        return false;
    if (!state.turnBudgetDraft)
        return true;
    const cutoffMinutes = Number(state.turnBudgetDraft.cutoffMinutes);
    const warningMinutes = Number(state.turnBudgetDraft.warningMinutes);
    const checkpointMinutes = Number(state.turnBudgetDraft.checkpointMinutes);
    const fallbackResetMinutes = Number(state.turnBudgetDraft.fallbackResetMinutes);
    const autoContinueMaxHops = Number(state.turnBudgetDraft.autoContinueMaxHops);
    const managedChatLimit = Number(state.turnBudgetDraft.managedChatLimit ?? 0);
    const workerLimit = Number(state.turnBudgetDraft.workerLimit ?? 2);
    if (!Number.isInteger(workerLimit) || workerLimit < 1 || workerLimit > 8) {
        showError(new Error("Worker limit must be an integer between 1 and 8."));
        return false;
    }
    if (!Number.isInteger(managedChatLimit) || managedChatLimit < 0 || managedChatLimit > 10) {
        showError(new Error("Managed chat limit must be an integer between 0 and 10."));
        return false;
    }
    if (!Number.isInteger(cutoffMinutes) || cutoffMinutes < 5 || cutoffMinutes > 60) {
        showError(new Error("Turn Budget cutoff must be an integer between 5 and 60 minutes."));
        return false;
    }
    if (!Number.isInteger(warningMinutes) || !Number.isInteger(checkpointMinutes) || warningMinutes < 1 || warningMinutes >= checkpointMinutes || checkpointMinutes >= cutoffMinutes) {
        showError(new Error("Turn Budget thresholds must increase: warning, checkpoint, cutoff."));
        return false;
    }
    if (!Number.isInteger(fallbackResetMinutes) || fallbackResetMinutes < 1 || fallbackResetMinutes > cutoffMinutes) {
        showError(new Error("Fallback idle timeout must be an integer between 1 minute and the safety cutoff."));
        return false;
    }
    if (!Number.isInteger(autoContinueMaxHops) || autoContinueMaxHops < 1 || autoContinueMaxHops > 100) {
        showError(new Error("Auto Continue maximum hops must be an integer between 1 and 100."));
        return false;
    }
    clearError();
    state.turnBudgetBusy = true;
    renderTurnBudget();
    renderRuntimeRestartControl();
    try {
        const response = await mutationJson("/api/v1/turn-budget", "PUT", {
            enabled: state.turnBudgetDraft.enabled !== false,
            warningMinutes, checkpointMinutes, cutoffMinutes,
            fallbackResetMinutes,
            autoContinueMaxHops, managedChatLimit, workerLimit,
        });
        state.turnBudget = response.turnBudget;
        state.status = { ...(state.status || {}), turnBudget: response.turnBudget };
        state.turnBudgetDraft = { enabled: response.turnBudget.enabled !== false, cutoffMinutes: response.turnBudget.cutoffMinutes, warningMinutes: response.turnBudget.warningMinutes, checkpointMinutes: response.turnBudget.checkpointMinutes, fallbackResetMinutes: response.turnBudget.fallbackResetMinutes, autoContinueMaxHops: response.turnBudget.autoContinueMaxHops, managedChatLimit: response.turnBudget.managedChatLimit ?? 0, workerLimit: response.turnBudget.workerLimit ?? 2 };
        state.turnBudgetDirty = false;
        showToast("Turn Budget updated immediately.");
        return true;
    }
    catch (error) {
        showError(error);
        return false;
    }
    finally {
        state.turnBudgetBusy = false;
        renderTurnBudget();
        renderRuntimeRestartControl();
    }
}
async function restartRuntimeFromControlCenter() {
    if (state.restartBusy || state.turnBudgetBusy)
        return;
    clearError();
    const saveBudget = state.turnBudgetDirty;
    if (saveBudget && !await saveTurnBudgetSettings()) {
        showToast("Turn Budget could not be saved. The runtime was not restarted.");
        return;
    }
    stopRuntimeRestartPolling();
    state.restartBusy = true;
    renderRuntimeRestartControl();
    $("refresh-button").disabled = true;
    const previousPid = state.status?.server?.pid ?? null;
    try {
        const response = await mutationJson("/api/v1/runtime/restart", "POST", {});
        if (response.result?.scheduled !== true) {
            throw new Error("Equinox Local did not confirm the restart schedule.");
        }
        showToast("Equinox Local is restarting safely…");
        state.runtimeRestartTimer = setTimeout(() => {
            void pollRuntimeRestart(previousPid);
        }, 1_200);
    }
    catch (error) {
        state.restartBusy = false;
        renderRuntimeRestartControl();
        $("refresh-button").disabled = state.restartRequired;
        if (saveBudget)
            showToast("Turn Budget was saved. Equinox Local could not restart.");
        showError(error);
    }
}
async function saveConfiguration() {
    if (!state.config || !state.dirty || state.restartRequired)
        return;
    clearError();
    const button = $("save-config-button");
    const accessButton = $("save-agent-access-button");
    button.disabled = true;
    button.textContent = localizeUiText("Saving…");
    if (accessButton) {
        accessButton.disabled = true;
        accessButton.textContent = localizeUiText("Saving…");
    }
    try {
        const result = await mutationJson("/api/v1/config", "PUT", {
            expectedRevision: state.revision,
            config: state.config,
        });
        state.revision = result.persistedRevision;
        state.restartRequired = Boolean(result.restartRequired);
        state.dirty = false;
        setBadge("dirty-state", "Saved · restart required", "warn");
        updateRestartState();
        renderActivity();
        showToast("Configuration saved safely.");
    }
    catch (error) {
        showError(error);
        button.disabled = false;
        if (accessButton)
            accessButton.disabled = false;
    }
    finally {
        button.textContent = localizeUiText("Save configuration");
        if (accessButton) {
            accessButton.textContent = localizeUiText("Save access settings");
        }
    }
}
function onNavigationShortcut(event) {
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.repeat || event.isComposing)
        return;
    if (state.setupMode || document.body.classList.contains("control-loading") || document.querySelector("dialog[open]"))
        return;
    // Never steal keystrokes from editable content, including nested task editors.
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="textbox"]'))
        return;
    const section = NAVIGATION_SHORTCUTS[event.code];
    if (!section)
        return;
    event.preventDefault();
    switchSection(section, { remember: true });
}
function bindEvents() {
    document.addEventListener("keydown", onNavigationShortcut);
    const unsubscribeCompanionWorkspace = window.equinoxShell?.onCompanionWorkspaceRequest(destination => {
        if (state.setupMode)
            return;
        // Only the native companion menu can request these fixed destinations.
        // Reuse the exact same route as the two workspace tabs.
        switchSection(destination === "chat" ? "chat" : lastLocalSection, { remember: true });
    });
    window.addEventListener("pagehide", () => unsubscribeCompanionWorkspace?.(), { once: true });
    const closeWorkspaceNavigationOnEscape = (event) => {
        if (event.key !== "Escape" || !document.body.classList.contains("secondary-sidebar-open") || document.querySelector("dialog[open]"))
            return;
        event.preventDefault();
        closeCompactWorkspaceNavigation();
        $("local-sidebar-toggle").focus();
    };
    const closeAssistantAccessoryOnEscape = (event) => {
        if (event.key !== "Escape" || state.activeSection !== "chat" || document.querySelector("dialog[open]"))
            return;
        const target = event.target;
        if (!(target instanceof Element))
            return;
        const accessories = [
            ["assistant-draft-panel", "assistant-draft-toggle", closeAssistantDraftPanel],
            ["brain-review-panel", "brain-review-toggle", closeBrainReview],
            ["assistant-task-panel", "assistant-task-toggle", closeAssistantTaskPanel],
            ["workspace-review-panel", "workspace-review-toggle", closeWorkspaceReview],
            ["terminal-dock", "terminal-dock-toggle", closeTerminalDock],
        ];
        for (const [pane, toggle, close] of accessories) {
            if ($(pane).hidden || !($(pane).contains(target) || $(toggle).contains(target)))
                continue;
            event.preventDefault();
            close();
            $(toggle).focus();
            break;
        }
    };
    document.addEventListener("keydown", closeAssistantAccessoryOnEscape);
    window.addEventListener("pagehide", () => document.removeEventListener("keydown", closeAssistantAccessoryOnEscape), { once: true });
    document.addEventListener("keydown", closeWorkspaceNavigationOnEscape);
    window.addEventListener("pagehide", () => document.removeEventListener("keydown", closeWorkspaceNavigationOnEscape), { once: true });
    $("local-sidebar-toggle").addEventListener("click", () => {
        if (compactWorkspaceNavMedia.matches) {
            const open = document.body.classList.toggle("secondary-sidebar-open");
            if (open)
                (document.querySelector(".local-navigation:not([hidden]) .nav-item.is-active") ?? document.querySelector(".local-navigation:not([hidden]) .nav-item"))?.focus();
        }
        else
            document.body.classList.toggle("secondary-sidebar-collapsed");
        updateWorkspaceNavigationToggle();
    });
    const updateWorkspaceNavigation = () => {
        closeCompactWorkspaceNavigation();
        updateWorkspaceNavigationToggle();
    };
    compactWorkspaceNavMedia.addEventListener("change", updateWorkspaceNavigation);
    window.addEventListener("pagehide", () => compactWorkspaceNavMedia.removeEventListener("change", updateWorkspaceNavigation), { once: true });
    for (const button of document.querySelectorAll(".nav-item")) {
        button.addEventListener("click", () => {
            const wasCompactOpen = document.body.classList.contains("secondary-sidebar-open") && !!button.closest(".local-navigation");
            closeCompactWorkspaceNavigation();
            switchSection(button.id === "workspace-local" ? lastLocalSection : button.dataset.section, { remember: true });
            if (wasCompactOpen)
                $("local-sidebar-toggle").focus();
        });
    }
    for (const button of document.querySelectorAll("[data-jump-section]")) {
        button.addEventListener("click", () => switchSection(button.dataset.jumpSection, { remember: true }));
    }
    for (const button of document.querySelectorAll("[data-theme-value]")) {
        button.addEventListener("click", () => setTheme(button.dataset.themeValue));
    }
    for (const button of document.querySelectorAll("[data-chat-accent]")) {
        button.addEventListener("click", () => setChatAccent(button.dataset.chatAccent || DEFAULT_CHAT_ACCENT));
    }
    $("chat-accent-custom").addEventListener("input", (event) => {
        setChatAccent(event.target.value);
    });
    systemThemeMedia.addEventListener?.("change", () => {
        if (state.theme === "system")
            applyTheme();
    });
    $("language-select").addEventListener("change", (event) => setLanguage(event.target.value));
    bindEmbeddedChatLayout();
    for (const id of ["overview-runtime-diagnostics", "overview-connection-diagnostics"]) {
        $(id).addEventListener("click", (event) => {
            event.preventDefault();
            $("doctor-title").focus();
        });
    }
    const settingsDialog = $("settings-dialog");
    const settingsTabs = [...document.querySelectorAll("[data-settings-section]")];
    const selectSettingsPane = (id, focus = false) => {
        const target = settingsTabs.find(tab => tab.dataset.settingsSection === id);
        if (!target)
            return;
        for (const tab of settingsTabs) {
            const selected = tab === target;
            tab.classList.toggle("is-active", selected);
            tab.setAttribute("aria-selected", String(selected));
            tab.tabIndex = selected ? 0 : -1;
            const panel = document.getElementById(tab.getAttribute("aria-controls") ?? "");
            if (panel)
                panel.hidden = !selected;
        }
        const content = settingsDialog.querySelector(".settings-content");
        if (content)
            content.scrollTop = 0;
        if (focus)
            target.focus();
    };
    for (const tab of settingsTabs)
        tab.addEventListener("click", () => selectSettingsPane(tab.dataset.settingsSection ?? ""));
    $("settings-nav").addEventListener("keydown", event => {
        const index = settingsTabs.findIndex(tab => tab === document.activeElement);
        if (index < 0)
            return;
        const key = event.key;
        const next = key === "Home" ? 0 : key === "End" ? settingsTabs.length - 1 : key === "ArrowDown" || key === "ArrowRight" ? (index + 1) % settingsTabs.length : key === "ArrowUp" || key === "ArrowLeft" ? (index + settingsTabs.length - 1) % settingsTabs.length : -1;
        if (next < 0)
            return;
        event.preventDefault();
        selectSettingsPane(settingsTabs[next].dataset.settingsSection ?? "", true);
    });
    const compactSettings = window.matchMedia("(max-width:700px)");
    const updateSettingsOrientation = () => $("settings-nav").setAttribute("aria-orientation", compactSettings.matches ? "horizontal" : "vertical");
    compactSettings.addEventListener("change", updateSettingsOrientation);
    updateSettingsOrientation();
    window.addEventListener("pagehide", () => compactSettings.removeEventListener("change", updateSettingsOrientation), { once: true });
    function renderChatIdentity(identity) {
        assistantAgentIdentity = identity;
        renderAssistantPresentation();
        $("chat-agent-name").value = identity.name;
        const preview = $("chat-agent-preview");
        preview.textContent = identity.avatar ? "" : (identity.name.trim()[0] || "A").toUpperCase();
        preview.style.backgroundImage = identity.avatar ? "url(" + JSON.stringify(identity.avatar) + ")" : "";
        $("chat-agent-remove").disabled = !identity.avatar;
    }
    async function changeChatIdentity(action) {
        try {
            const identity = await action();
            renderChatIdentity(identity);
            assistantAgentIdentity = identity;
            renderAssistantPresentation();
            setText("chat-identity-feedback", "");
        }
        catch (error) {
            setText("chat-identity-feedback", error instanceof Error ? error.message : String(error));
        }
    }
    async function renderCommandHistory(action) {
        const shell = window.equinoxShell;
        if (!shell)
            return;
        const checkbox = $("command-history-enabled");
        const clear = $("command-history-clear");
        checkbox.disabled = true;
        clear.disabled = true;
        const apply = (status) => {
            checkbox.checked = status.enabled;
            checkbox.disabled = !status.available && !status.enabled;
            clear.disabled = status.available && !status.count && !status.enabled;
            setText("command-history-status", status.available ? (status.enabled ? localizeUiText("Local history enabled") + " · " + status.count : "Not saved") : "Local storage unavailable");
            // Factory-only numeric diagnostics from trusted main; no command,
            // output, URL or invocation identity is included.
            const diagnostic = status.diagnostics;
            if (diagnostic) {
                const parts = ["polls", "observed", "owned", "retained", "queued", "received", "valid", "errors", "progressHook", "progressPublic", "progressSaved", "progressRestored"].map(key => key + " " + String(diagnostic[key] ?? 0));
                $("command-history-status").title = parts.join(" · ") + " · recording " + String(diagnostic.recording === true);
            }
        };
        try {
            apply(await (action ?? shell.getCommandHistory)());
        }
        catch (error) {
            showError(error);
            try {
                apply(await shell.getCommandHistory());
            }
            catch { /* unavailable */ }
        }
    }
    $("command-history-enabled").addEventListener("change", () => {
        const shell = window.equinoxShell;
        if (shell)
            void renderCommandHistory(() => shell.setCommandHistory($("command-history-enabled").checked));
    });
    $("command-history-clear").addEventListener("click", () => {
        const shell = window.equinoxShell;
        if (shell && window.confirm(localizeUiText("Clear locally saved commands and outputs?")))
            void renderCommandHistory(() => shell.clearCommandHistory());
    });
    $("settings-open-button").addEventListener("click", () => {
        void renderCommandHistory();
        if (window.equinoxShell)
            renderAssistantHome(window.equinoxShell.getAssistantHome());
        settingsDialog.showModal();
        if (window.equinoxShell)
            void changeChatIdentity(() => window.equinoxShell.getChatIdentity());
    });
    const homeButtons = [...document.querySelectorAll("[data-assistant-home]")];
    function renderAssistantHome(value) {
        assistantHomeComposition = value;
        for (const button of homeButtons) {
            const active = button.dataset.assistantHome === value;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-pressed", String(active));
        }
    }
    for (const button of homeButtons)
        button.addEventListener("click", async () => {
            const shell = window.equinoxShell, value = button.dataset.assistantHome;
            if (!shell || (value !== "portrait" && value !== "type"))
                return;
            for (const control of homeButtons)
                control.disabled = true;
            try {
                renderAssistantHome(await shell.setAssistantHome(value));
                renderAssistantPresentation();
            }
            catch (error) {
                renderAssistantHome(shell.getAssistantHome());
                showError(error);
            }
            finally {
                for (const control of homeButtons)
                    control.disabled = false;
            }
        });
    $("chat-agent-name").addEventListener("change", () => {
        if (window.equinoxShell)
            void changeChatIdentity(() => window.equinoxShell.setChatAgentName($("chat-agent-name").value));
    });
    $("chat-agent-upload").addEventListener("click", () => {
        if (window.equinoxShell)
            void changeChatIdentity(() => window.equinoxShell.chooseChatAvatar());
    });
    $("chat-agent-remove").addEventListener("click", () => {
        if (window.equinoxShell)
            void changeChatIdentity(() => window.equinoxShell.removeChatAvatar());
    });
    $("settings-close-button").addEventListener("click", () => settingsDialog.close());
    settingsDialog.addEventListener("click", event => {
        if (event.target === settingsDialog)
            settingsDialog.close();
    });
    $("chat-microphone-button").addEventListener("click", async () => {
        try {
            if (!await window.equinoxShell?.requestEmbeddedChatMicrophone())
                showToast("ChatGPT microphone access is unavailable.");
        }
        catch {
            showToast("ChatGPT microphone access is unavailable.");
        }
    });
    const companionPicker = $("companion-select");
    companionPicker.value = window.equinoxShell?.getCompanionId() ?? "selene";
    companionPicker.disabled = !window.equinoxShell?.setCompanionId;
    const unsubscribeCompanion = window.equinoxShell?.onCompanionChanged(id => { companionPicker.value = id; });
    window.addEventListener("pagehide", () => unsubscribeCompanion?.(), { once: true });
    companionPicker.addEventListener("change", async () => {
        const id = companionPicker.value;
        if (id !== "nyx" && id !== "hemera" && id !== "asteria" && id !== "selene")
            return;
        companionPicker.disabled = true;
        try {
            if (!await window.equinoxShell?.setCompanionId(id))
                throw new Error("Companion preference could not be saved.");
            showToast(`Companion: ${id[0].toUpperCase()}${id.slice(1)}`);
        }
        catch (error) {
            companionPicker.value = window.equinoxShell?.getCompanionId() ?? "selene";
            showError(error);
        }
        finally {
            companionPicker.disabled = false;
        }
    });
    window.addEventListener("focus", refreshVisibleControlCenter);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
            refreshVisibleControlCenter();
            void refreshAssistantTaskPanel();
        }
        else
            invalidateAssistantTaskPanel();
    });
    $("agent-control-button").addEventListener("click", toggleAgentControl);
    $("turn-budget-enabled").addEventListener("change", (event) => {
        state.turnBudgetDraft = { ...(state.turnBudgetDraft || { cutoffMinutes: 22, fallbackResetMinutes: 2 }), enabled: event.target.checked };
        state.turnBudgetDirty = true;
        renderTurnBudget();
        renderRuntimeRestartControl();
    });
    for (const [id, key] of [["turn-budget-warning", "warningMinutes"], ["turn-budget-checkpoint", "checkpointMinutes"]]) {
        $(id).addEventListener("input", event => {
            state.turnBudgetDraft = { ...(state.turnBudgetDraft || { enabled: true, warningMinutes: 18, checkpointMinutes: 20, cutoffMinutes: 22, fallbackResetMinutes: 2, autoContinueMaxHops: 20 }), [key]: Number(event.target.value) };
            state.turnBudgetDirty = true;
            renderTurnBudget();
            renderRuntimeRestartControl();
        });
    }
    $("turn-budget-cutoff").addEventListener("input", (event) => {
        state.turnBudgetDraft = { ...(state.turnBudgetDraft || { enabled: true, fallbackResetMinutes: 2 }), cutoffMinutes: Number(event.target.value) };
        state.turnBudgetDirty = true;
        renderTurnBudget();
        renderRuntimeRestartControl();
    });
    $("turn-budget-fallback-reset").addEventListener("input", (event) => {
        state.turnBudgetDraft = { ...(state.turnBudgetDraft || { enabled: true, cutoffMinutes: 22 }), fallbackResetMinutes: Number(event.target.value) };
        state.turnBudgetDirty = true;
        $("save-turn-budget-button").disabled = state.turnBudgetBusy;
        renderRuntimeRestartControl();
    });
    $("auto-continue-max-hops").addEventListener("input", (event) => {
        state.turnBudgetDraft = { ...(state.turnBudgetDraft || { enabled: true, cutoffMinutes: 22, fallbackResetMinutes: 2 }), autoContinueMaxHops: Number(event.target.value) };
        state.turnBudgetDirty = true;
        $("save-turn-budget-button").disabled = state.turnBudgetBusy;
        renderRuntimeRestartControl();
    });
    $("managed-chat-limit").addEventListener("input", event => {
        state.turnBudgetDraft = { ...(state.turnBudgetDraft || { enabled: true, warningMinutes: 18, checkpointMinutes: 20, cutoffMinutes: 22, fallbackResetMinutes: 2, autoContinueMaxHops: 20 }), managedChatLimit: Number(event.target.value) };
        state.turnBudgetDirty = true;
        $("save-turn-budget-button").disabled = state.turnBudgetBusy;
        renderRuntimeRestartControl();
    });
    $("worker-limit").addEventListener("input", event => {
        state.turnBudgetDraft = { ...(state.turnBudgetDraft || { enabled: true, warningMinutes: 18, checkpointMinutes: 20, cutoffMinutes: 22, fallbackResetMinutes: 2, autoContinueMaxHops: 20 }), workerLimit: Number(event.target.value) };
        state.turnBudgetDirty = true;
        $("save-turn-budget-button").disabled = state.turnBudgetBusy;
        renderRuntimeRestartControl();
    });
    $("save-turn-budget-button").addEventListener("click", saveTurnBudgetSettings);
    $("restart-runtime-button").addEventListener("click", restartRuntimeFromControlCenter);
    $("refresh-button").addEventListener("click", () => { void refreshAll(); });
    $("connector-refresh-reload").addEventListener("click", () => void refreshConnectorStatus());
    $("connector-refresh-save").addEventListener("click", () => void saveConnectorRefresh());
    $("connector-refresh-disable").addEventListener("click", () => void saveConnectorRefresh(true));
    for (const id of ["context", "url", "enabled"])
        $("connector-refresh-" + id).addEventListener("input", renderConnectorRefresh);
    $("skills-refresh").addEventListener("click", () => { skillsPreview = null; $("skills-content").textContent = ""; void refreshSkillsLibrary(); });
    $("skills-import").addEventListener("click", () => void importSkillFolder());
    $("skills-close").addEventListener("click", () => { skillsPreview = null; $("skills-content").textContent = ""; renderSkillsLibrary(); });
    $("skills-name").addEventListener("input", renderSkillsLibrary);
    $("skills-file").addEventListener("change", () => void readSkillFile());
    $("skills-copy").addEventListener("click", () => { if (skillsPreview && skillsPreviewMode === "read")
        void window.equinoxShell?.copyText(skillsPreview.content).then(() => showToast("Skill entry copied.")).catch(showError); });
    $("skills-approve").addEventListener("click", () => {
        if (!skillsPreview || skillsPreviewMode === "read")
            return;
        void mutateSkill("import", { ...(skillsPreview.id ? { id: skillsPreview.id } : {}), source: skillsPreview.source, sha256: skillsPreview.sha256, name: String($("skills-name").value ?? "").trim(), projectId: String($("skills-project").value ?? "") || null }, skillsPreviewRevision);
    });
    $("brain-connect").addEventListener("click", () => { void connectBrain(); });
    $("brain-install").addEventListener("click", () => { void connectBrain(true); });
    $("brain-disconnect").addEventListener("click", () => { void disconnectBrain(); });
    $("brain-access").addEventListener("click", () => { void changeBrainSearch(); });
    $("brain-sync").addEventListener("click", () => { void refreshBrainIndex(); });
    $("brain-write").addEventListener("click", () => { void changeBrainWrite(); });
    $("brain-vault-form").addEventListener("submit", submitBrainVault);
    $("brain-review-toggle").addEventListener("click", toggleBrainReview);
    $("assistant-draft-toggle").addEventListener("click", () => void toggleAssistantDraftPanel());
    $("assistant-draft-close").addEventListener("click", () => { closeAssistantDraftPanel(); $("assistant-draft-toggle").focus(); });
    $("assistant-draft-project-select").addEventListener("change", () => void loadAssistantDraftContext());
    $("assistant-draft-skill").addEventListener("change", renderAssistantDraftSelection);
    $("assistant-draft-project").addEventListener("change", renderAssistantDraftSelection);
    $("assistant-draft-add").addEventListener("click", () => void appendAssistantDraft());
    $("task-history-details").addEventListener("toggle", () => { void refreshTaskHistory(); });
    $("task-history-refresh").addEventListener("click", () => { void refreshTaskHistory(); });
    $("terminal-dock-toggle").addEventListener("click", toggleTerminalDock);
    $("terminal-dock-close").addEventListener("click", () => { closeTerminalDock(); $("terminal-dock-toggle").focus(); });
    $("terminal-dock-refresh").addEventListener("click", () => void refreshTerminalDock());
    $("terminal-dock-stop").addEventListener("click", () => void stopTerminalDock());
    $("terminal-dock-start-output").addEventListener("click", () => { if (terminalDockSelected)
        selectTerminalDock(terminalDockSelected, true); });
    $("workspace-review-toggle").addEventListener("click", toggleWorkspaceReview);
    $("workspace-review-close").addEventListener("click", () => { closeWorkspaceReview(); $("workspace-review-toggle").focus(); });
    $("workspace-review-refresh").addEventListener("click", () => void loadWorkspaceReview());
    $("workspace-review-project").addEventListener("change", () => { resetWorkspaceReview(); setText("workspace-review-status", "Choose a project and refresh to inspect its changes."); });
    $("workspace-review-base").addEventListener("input", () => { resetWorkspaceReview(); setText("workspace-review-status", "Refresh to compare with the selected baseline."); });
    $("workspace-review-preview-close").addEventListener("click", () => { $("workspace-review-preview").hidden = true; $("workspace-review-diff").replaceChildren(); workspaceReviewSelected = ""; if (workspaceReviewData)
        renderWorkspaceReview(workspaceReviewData); });
    $("assistant-task-toggle").addEventListener("click", toggleAssistantTaskPanel);
    $("assistant-task-close").addEventListener("click", () => { closeAssistantTaskPanel(); $("assistant-task-toggle").focus(); });
    $("assistant-task-open-record").addEventListener("click", () => {
        if (!assistantTaskRecordId)
            return;
        const taskId = assistantTaskRecordId;
        // Keep existing task selection/draft safeguards and do not mutate a task.
        void selectTask(taskId).then(() => { if (state.selectedTaskId === taskId)
            switchSection("tasks", { remember: true }); }).catch(showError);
    });
    $("brain-review-close").addEventListener("click", () => { closeBrainReview(); $("brain-review-toggle").focus(); });
    $("brain-review-form").addEventListener("submit", findBrainReview);
    $("brain-review-query").addEventListener("input", invalidateBrainReview);
    $("brain-review-project").addEventListener("input", invalidateBrainReview);
    $("brain-review-append").addEventListener("click", () => void appendBrainReview());
    $("brain-vault-cancel").addEventListener("click", () => $("brain-vault-dialog").close());
    $("brain-browse").addEventListener("click", async () => { try {
        const result = await pickLocalFolder();
        if (!result.cancelled && result.path)
            $("brain-folder-path").value = result.path;
    }
    catch (error) {
        showError(error);
    } });
    $("brain-web-open").addEventListener("click", () => void changeBrainWeb(true));
    $("brain-web-stop").addEventListener("click", () => void changeBrainWeb(false));
    $("brain-open-vault").addEventListener("click", async () => { try {
        if (!window.equinoxShell?.openBrainVault)
            throw new Error("Native vault opening is unavailable.");
        await window.equinoxShell.openBrainVault();
    }
    catch (error) {
        showError(error);
    } });
    $("brain-diagnose").addEventListener("click", () => void brainPreferences());
    $("brain-run-diagnostics").addEventListener("click", () => void runBrainDiagnostics());
    $("brain-update-review").addEventListener("click", () => void reviewBrainUpdate());
    $("brain-lifecycle").addEventListener("click", () => void changeBrainLifecycle());
    $("brain-browser-lifecycle").addEventListener("click", () => void changeBrainLifecycle(true));
    for (const language of ["en", "tr"])
        $("brain-instruction-" + language).addEventListener("click", () => { brainInstructionLanguage = language; renderBrainInstruction(); });
    $("brain-instruction-copy").addEventListener("click", () => void copySetupText(BRAIN_INSTRUCTIONS[selectedBrainInstructionLanguage()], "Instruction copied."));
    $("brain-profile").addEventListener("change", renderPlugins);
    $("brain-profile-apply").addEventListener("click", () => void brainPreferences(true));
    $("plugins-retry").addEventListener("click", () => { void refreshPlugins(); });
    $("startup-retry").addEventListener("click", () => { void refreshAll({ initial: true }); });
    $("run-doctor-button").addEventListener("click", () => { void runFullDoctorChecks(); });
    $("onboarding-tunnel-form").addEventListener("submit", submitTunnelOnboarding);
    $("copy-setup-test-prompt").addEventListener("click", () => void copySetupText($("setup-test-prompt").textContent.trim(), "Test prompt copied."));
    $("setup-telegram-token").addEventListener("input", (event) => { state.telegramBotToken = event.target.value; renderOnboarding(); });
    $("setup-telegram-start").addEventListener("click", () => void startTelegramPairingUi());
    $("setup-telegram-confirm").addEventListener("click", () => void confirmTelegramPairingUi());
    $("setup-telegram-cancel").addEventListener("click", () => void cancelTelegramPairingUi());
    $("setup-telegram-skip").addEventListener("click", () => { state.telegramSetupSkipped = true; renderOnboarding(); });
    $("setup-uninstall-nav").addEventListener("click", () => {
        const details = $("setup-uninstall-details");
        details.open = true;
        details.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    $("uninstall-form").addEventListener("submit", submitUninstall);
    $("uninstall-confirmation").addEventListener("input", renderUninstall);
    $("uninstall-remove-data").addEventListener("change", renderUninstall);
    $("sidebar-update-button").addEventListener("click", () => {
        $("settings-dialog").close();
        $("update-dialog").showModal();
        void checkForUpdates();
    });
    $("close-update-dialog").addEventListener("click", () => $("update-dialog").close());
    $("update-dialog").addEventListener("click", (event) => {
        if (event.target === $("update-dialog"))
            $("update-dialog").close();
    });
    $("check-update-button").addEventListener("click", checkForUpdates);
    $("install-update-button").addEventListener("click", applyAvailableUpdate);
    $("dismiss-error").addEventListener("click", clearError);
    $("reload-after-restart").addEventListener("click", () => window.location.reload());
    $("add-project-button").addEventListener("click", () => openRootDialog({ mode: "add", kind: "project" }));
    $("add-folder-button").addEventListener("click", () => openRootDialog({ mode: "add", kind: "fileRoot" }));
    $("close-dialog").addEventListener("click", closeRootDialog);
    $("cancel-dialog").addEventListener("click", closeRootDialog);
    $("root-form").addEventListener("submit", applyRootForm);
    $("choose-folder-button").addEventListener("click", chooseFolderForDialog);
    $("save-config-button").addEventListener("click", saveConfiguration);
    $("save-agent-access-button").addEventListener("click", saveConfiguration);
    $("task-list").addEventListener("click", (event) => {
        const button = event.target.closest("[data-task-id]");
        if (button)
            void selectTask(button.dataset.taskId);
    });
    $("task-list-back").addEventListener("click", () => showTaskDetail(false));
    compactTaskMedia.addEventListener("change", () => {
        if (!compactTaskMedia.matches || state.activeSection !== "tasks")
            return;
        const workspace = $("tasks-workspace");
        if (workspace.querySelector(".task-detail-pane")?.contains(document.activeElement) || state.taskDraftDirty) {
            workspace.classList.add("shows-task-detail");
        }
    });
    $("task-form").addEventListener("submit", saveSelectedTask);
    $("task-discard-draft").addEventListener("click", () => void discardSelectedTaskDraft());
    for (const id of ["task-title-input", "task-objective-input", "task-completed-input", "task-next-input", "task-references-input"]) {
        $(id).addEventListener("input", () => {
            if (state.taskDraftDirty)
                return;
            state.taskDraftDirty = true;
            renderTasks();
        });
    }
    for (const prefix of ["task-steering", "assistant-steering"]) {
        $(prefix + "-input").addEventListener("input", () => { const view = steeringViews.get(prefix); if (view)
            renderSteering(prefix, view.task, view.editable); });
        $(prefix + "-enqueue").addEventListener("click", () => void changeSteering(prefix, "enqueue"));
    }
    for (const action of ["sleep", "start"])
        $("task-admission-" + action).addEventListener("click", () => void changeAdmission(action));
    $("task-schedule-save").addEventListener("click", () => void changeTaskSchedule("configure"));
    $("task-schedule-repeat").addEventListener("change", () => { $("task-schedule-interval-field").hidden = $("task-schedule-repeat").value !== "hours"; });
    $("task-schedule-toggle").addEventListener("click", () => void changeTaskSchedule(currentTaskRecord()?.schedule?.paused ? "resume" : "pause"));
    $("task-schedule-cancel").addEventListener("click", () => void changeTaskSchedule("cancel"));
    $("task-schedule-run").addEventListener("click", () => void changeTaskSchedule("run_now"));
    for (const action of ["configure", "pause", "resume", "stop"])
        $("task-goal-" + action).addEventListener("click", () => void changeGoal(action));
    $("task-goal-reviewer").addEventListener("change", () => { $("task-goal-reviewer-model-field").hidden = !$("task-goal-reviewer").checked; });
    $("assistant-goal-review").addEventListener("click", () => $("assistant-task-open-record").click());
    $("assistant-worker-review").addEventListener("click", () => $("assistant-task-open-record").click());
    $("task-worker-parent").addEventListener("click", () => void selectTask(currentTaskRecord()?.worker?.parentTaskId));
    $("task-worker-send").addEventListener("click", () => void sendWorkerMessage());
    $("task-human-step-done").addEventListener("click", () => void resolveSelectedHumanStep("done"));
    $("task-human-step-skip").addEventListener("click", () => void resolveSelectedHumanStep("skipped"));
    $("task-human-step-copy").addEventListener("click", () => {
        const command = currentTaskRecord()?.humanStep?.command;
        if (typeof command === "string" && command && window.equinoxShell?.copyText)
            void window.equinoxShell.copyText(command).then(() => showToast("Command copied.")).catch(showError);
    });
    $("assistant-human-step-review").addEventListener("click", () => $("assistant-task-open-record").click());
    $("task-return-button").addEventListener("click", () => void returnToSelectedTask());
    $("task-copy-resume").addEventListener("click", () => void copySelectedContinuation());
    $("task-cancel-continuation-button").addEventListener("click", () => void runTaskAction("continuation"));
    $("task-cancel-fresh-resume-button").addEventListener("click", () => void runTaskAction("fresh-cancel"));
    $("task-abandon-fresh-resume-button").addEventListener("click", () => void runTaskAction("fresh-abandon"));
    $("task-complete-button").addEventListener("click", () => void runTaskAction("complete"));
    $("task-cancel-button").addEventListener("click", () => void runTaskAction("cancel"));
    $("task-delete-button").addEventListener("click", () => void deleteSelectedTask());
    $("open-agent-browser-button").addEventListener("click", openAgentBrowserFromControlCenter);
    $("browser-settings-target").addEventListener("change", (event) => selectBrowserSettingsTarget(event.target.value));
    $("browser-control-toggle").addEventListener("change", updateBrowserDraftFromInputs);
    $("browser-cursor-toggle").addEventListener("change", updateBrowserDraftFromInputs);
    $("browser-agent-name").addEventListener("input", updateBrowserDraftFromInputs);
    $("apply-browser-settings").addEventListener("click", saveBrowserSettings);
    $("discard-browser-draft").addEventListener("click", () => {
        if (state.browserSettingsBusy)
            return;
        clearBrowserDraft();
        renderBrowserPage();
        $("browser-settings-target").focus();
    });
    $("default-project-select").addEventListener("change", (event) => {
        state.config.defaultProject = event.target.value;
        markDirty();
        renderAll();
    });
    $("workspace-project-select").addEventListener("change", (event) => {
        state.config.runtime.workspaceProject = event.target.value;
        markDirty();
        renderAll();
    });
    $("downloads-root-select").addEventListener("change", (event) => {
        state.config.runtime.downloadsRoot = event.target.value;
        markDirty();
        renderAll();
    });
    const updateAgentAccess = () => {
        if (!state.config || state.restartRequired)
            return;
        state.config.agentAccess = {
            files: $("agent-files-access").value,
            terminal: $("agent-terminal-access").checked,
            desktop: $("agent-desktop-access").checked,
            browser: $("agent-web-access").checked,
        };
        markDirty();
        renderPermissions();
    };
    $("agent-files-access").addEventListener("change", updateAgentAccess);
    $("agent-terminal-access").addEventListener("change", updateAgentAccess);
    $("agent-desktop-access").addEventListener("change", updateAgentAccess);
    $("agent-web-access").addEventListener("change", updateAgentAccess);
    $("root-dialog").addEventListener("cancel", event => { event.preventDefault(); closeRootDialog(); });
    $("root-dialog").addEventListener("click", (event) => {
        if (event.target === $("root-dialog"))
            closeRootDialog();
    });
}
function applyInitialNavigationIntent() {
    const params = new URLSearchParams(window.location.search);
    const section = params.get("section");
    const taskId = params.get("task");
    // Explicit links always take priority over the last section opened by hand.
    if (section && sections[section])
        state.activeSection = section;
    else if (taskId && /^task-[a-z0-9-]{6,80}$/u.test(taskId))
        state.activeSection = "tasks";
    else {
        try {
            const remembered = localStorage.getItem(SECTION_STORAGE_KEY);
            if (remembered && remembered !== "setup" && sections[remembered])
                state.activeSection = remembered;
        }
        catch {
            // Read-only/blocked storage should fall back to Overview.
        }
    }
    if (taskId && /^task-[a-z0-9-]{6,80}$/u.test(taskId))
        state.selectedTaskId = taskId;
}
applyInitialNavigationIntent();
captureStaticTranslatables();
applyTheme();
applyChatAccent();
applyStaticLanguage();
notifyNativeLanguage();
bindEvents();
switchSection(state.activeSection);
renderLastRefreshed();
setInterval(() => { if (state.activeSection === "permissions" && !document.hidden)
    renderTurnBudgetLive(); }, 1_000);
setInterval(() => { void refreshLiveState(); void refreshAssistantTaskPanel(); void refreshTerminalDock(); }, AUTO_REFRESH_LIVE_MS);
setInterval(() => { void refreshMediumState(); }, AUTO_REFRESH_MEDIUM_MS);
setInterval(() => { void refreshTelegramPairing(); }, 2_500);
setInterval(() => { void refreshSlowState(); }, AUTO_REFRESH_SLOW_MS);
void refreshAll({ initial: true });
