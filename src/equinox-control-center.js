import { localeForLanguage, normalizeLanguage, SUPPORTED_LANGUAGES, translateDoctorDetail, translateRuntimeEventMessage, translateUiText, } from "./equinox-control-center-localization.js";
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
        themeMeta.content = resolved === "dark" ? "#19191d" : "#f6f5f2";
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
    plugins: { title: "Plugins" },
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
    if (remainingMs === null || state.activeSection !== "chat" || lastEmbeddedLayout === "null" || chatLoadState !== "ready") {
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
    if (value !== "ready")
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
    const visible = state.activeSection === "chat" && !state.setupMode && !document.body.classList.contains("control-loading") && !document.querySelector("dialog[open]");
    const r = host.getBoundingClientRect();
    const bounds = visible && r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    const key = JSON.stringify(bounds);
    if (!bounds)
        renderNativeTurnBudget(null);
    if (key === lastEmbeddedLayout)
        return;
    lastEmbeddedLayout = key;
    const revision = chatStatusRevision;
    void bridge(bounds).then(value => {
        if (value && lastEmbeddedLayout === key && revision === chatStatusRevision)
            renderChatLoadState(value);
    }).catch(() => {
        if (lastEmbeddedLayout !== key)
            return;
        lastEmbeddedLayout = "";
        if (bounds)
            renderChatLoadState("failed");
    });
}
function bindEmbeddedChatLayout() {
    const unsubscribeStatus = window.equinoxShell?.onEmbeddedChatStatus(value => {
        chatStatusRevision += 1;
        renderChatLoadState(value);
    });
    const unsubscribeBudget = window.equinoxShell?.onNativeTurnBudget(renderNativeTurnBudget);
    const unsubscribeTaskIdentity = window.equinoxShell?.onAssistantConversationChanged(invalidateAssistantTaskPanel);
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
    window.addEventListener("pagehide", () => {
        observer.disconnect();
        visibility.disconnect();
        unsubscribeStatus?.();
        unsubscribeBudget?.();
        unsubscribeTaskIdentity?.();
        renderNativeTurnBudget(null);
    }, { once: true });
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
    state.activeSection = section;
    if (section === "activity" && changed)
        void refreshUsageDashboard();
    if (section !== "chat") {
        closeBrainReview();
        closeAssistantTaskPanel();
        closeWorkspaceReview();
        closeTerminalDock();
    }
    const chatActive = section === "chat";
    const pluginsActive = section === "plugins";
    const localActive = !chatActive && !pluginsActive && section !== "setup";
    document.body.classList.toggle("plugins-workspace-active", pluginsActive);
    if (localActive)
        lastLocalSection = section;
    document.body.classList.toggle("chat-workspace-active", chatActive);
    $("control-center-nav").hidden = !localActive;
    $("chat-microphone-button").hidden = !chatActive;
    $("assistant-task-toggle").hidden = !chatActive || state.setupMode;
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
        const active = button.id === "workspace-local" ? localActive : button.dataset.section === section;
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
            else if (section === "activity")
                renderActivity();
            else if (section === "browser")
                renderBrowserPage();
            else if (section === "integrations")
                renderIntegrations();
            else if (section === "dashboard")
                renderDoctor();
            else if (section === "permissions")
                renderAgentControl();
            else if (section === "plugins" || section === "brain") {
                void refreshPlugins();
                if (section === "plugins") {
                    void refreshSkillsLibrary();
                    void refreshMcpManager();
                    void refreshConnectorStatus();
                }
            }
        }
    }
}
function statusLabel(active, ready = active) {
    if (ready)
        return "Ready";
    if (active)
        return "Connected, not ready";
    return "Disconnected";
}
function renderDashboard() {
    const status = state.status || {};
    const healthSummary = status.health || {};
    const runtimeHealth = healthSummary.state || "UNKNOWN";
    const runtimeTone = toneForHealth(runtimeHealth);
    const browser = status.browser || {};
    const peekaboo = status.peekaboo || {};
    const controlCenter = state.health?.controlCenter || {};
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
    setText("sidebar-version", status.server?.version
        ? `${status.server.version}${onMain && currentSha ? ` - ${currentSha}` : ""}`
        : "Local runtime");
    setText("sidebar-health-label", runtimeHealth === "HEALTHY" ? "Runtime healthy" : runtimeHealth.toLowerCase().replaceAll("_", " "));
    setDot("sidebar-health-dot", dotToneForHealth(runtimeHealth));
    const defaultBrowser = browser.contexts?.agent || {};
    const browserConsentRequired = defaultBrowser.ready && defaultBrowser.consentAccepted === false;
    const browserLabel = browserConsentRequired
        ? "Connected · consent required"
        : defaultBrowser.ready && defaultBrowser.controlEnabled === false
            ? "Connected · automation off"
            : defaultBrowser.ready
                ? "Ready"
                : browser.agentBrowser?.pairing
                    ? "Waiting for extension"
                    : browser.agentBrowser?.setupComplete
                        ? "Closed"
                        : "Setup needed";
    setText("browser-status", browserLabel);
    setText("browser-version", defaultBrowser.extensionVersion ? `Extension ${defaultBrowser.extensionVersion}` : "Agent Browser · isolated default");
    setDot("browser-status-dot", defaultBrowser.ready ? (browserConsentRequired || defaultBrowser.controlEnabled === false ? "warn" : "good") : browser.agentBrowser?.setupComplete ? "neutral" : "warn");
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
    const apiReady = Boolean(window.equinoxShell?.requestJson && status.server?.pid && state.health);
    setText("api-status", apiReady ? "Connected" : "Unavailable");
    setText("api-detail", "Private desktop IPC");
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
    const runtimeReady = Boolean(state.health?.controlCenter?.active && state.status?.server?.version);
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
    if (!onboarding.browserConnected) {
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
    else if (!mainChannel && update.updateAvailable === true)
        label = "Update available";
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
    const mainChannel = (["source", "managed-source"].includes(update.installationKind) || signedNativeMain) && main.checkSupported === true;
    const managedMain = update.installationKind === "managed-source";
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
            setText("update-copy", managedMain
                ? "A newer Main is available. Update reinstalls signed program files and preserves settings."
                : "A newer admitted Main snapshot is available. This developer source checkout remains check-only.");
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
        const nativeOrSourceMain = managedMain || signedNativeMain;
        const canApplyMain = Boolean(nativeOrSourceMain && main.applyAvailable && !main.applyError && !main.restartScheduledFor);
        installButton.hidden = !nativeOrSourceMain || (!canApplyMain && !state.updateApplyBusy && !main.applying && !main.restartScheduledFor);
        installButton.disabled = mainLocked || !canApplyMain;
        installButton.textContent = localizeUiText(state.updateApplyBusy || main.applying ? "Reinstalling Main…" : main.restartScheduledFor ? "Restarting…" : signedNativeMain ? "Reinstall Main" : "Update & restart");
        return;
    }
    setText("update-version", current ? `Current version ${current}` : "Current version unavailable");
    setText("update-checked-at", update.checkedAt ? `Checked ${formatDate(update.checkedAt)}` : "Not checked yet");
    if (update.restartScheduledFor) {
        setText("update-title", `Restarting into Equinox Local ${update.restartScheduledFor}`);
        setText("update-copy", "Control Center may disconnect while the installer replaces program files. Keep your settings; if installation fails, run the same signed installer again.");
        setBadge("update-badge", "Restart scheduled", "warn");
    }
    else if (update.restartError) {
        setText("update-title", "Update restart was not confirmed");
        setText("update-copy", update.restartError);
        setBadge("update-badge", "Update needs attention", "bad");
    }
    else if (state.updateApplyBusy || update.applying) {
        setText("update-title", `Preparing Equinox Local ${update.latestVersion || "update"}`);
        setText("update-copy", "Downloading the signed artifact, verifying its exact size and SHA-256 digest, then staging the release before any runtime switch occurs.");
        setBadge("update-badge", "Preparing", "warn");
    }
    else if (update.installationKind === "source") {
        setText("update-title", "Source checkout");
        setText("update-copy", "This source checkout is not eligible for canonical main discovery.");
        setBadge("update-badge", "Development", "neutral");
    }
    else if (!update.managedInstallation) {
        setText("update-title", "Managed updates unavailable");
        setText("update-copy", update.reason || "This installation is not eligible for managed self-update.");
        setBadge("update-badge", "Unavailable", "warn");
    }
    else if (!update.configured) {
        setText("update-title", "Update channel not provisioned");
        setText("update-copy", update.reason || "A trusted stable update signing key has not been provisioned in this build yet.");
        setBadge("update-badge", "Not configured", "warn");
    }
    else if (update.lastError) {
        setText("update-title", "Update check needs attention");
        setText("update-copy", update.lastError);
        setBadge("update-badge", "Check failed", "bad");
    }
    else if (update.updateAvailable === true) {
        setText("update-title", `Equinox Local ${update.latestVersion} is available`);
        setText("update-copy", "The signed stable release is verified. Update & restart prepares it in a separate release directory, switches atomically, verifies runtime health and rolls back automatically if activation fails.");
        setBadge("update-badge", "Update available", "good");
    }
    else if (update.updateAvailable === false) {
        setText("update-title", "Equinox Local is up to date");
        setText("update-copy", "The signed stable update channel reports no newer version.");
        setBadge("update-badge", "Up to date", "good");
    }
    else {
        setText("update-title", "Stable update channel ready");
        setText("update-copy", "Check the signed stable manifest when you want to look for a newer Equinox Local release.");
        setBadge("update-badge", "Ready", "neutral");
    }
    const updateLocked = state.updateBusy || state.updateApplyBusy || Boolean(update.applying) || Boolean(update.restartScheduledFor);
    checkButton.disabled = updateLocked || (!update.selfUpdateSupported && !update.managedInstallation);
    checkButton.textContent = localizeUiText(state.updateBusy ? "Checking…" : "Check for updates");
    const canApply = Boolean(update.selfUpdateSupported &&
        update.configured &&
        update.updateAvailable === true &&
        !update.lastError &&
        !update.restartScheduledFor);
    installButton.hidden = !canApply && !state.updateApplyBusy && !update.applying && !update.restartScheduledFor;
    installButton.disabled = updateLocked || !canApply;
    installButton.textContent = localizeUiText(state.updateApplyBusy || update.applying ? "Preparing update…" : update.restartScheduledFor ? "Restarting…" : "Update & restart");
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
            related.title = definition.relatedFolders.map((id) => state.config.fileRoots?.[id]?.name ?? id).join(", ");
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
        button.textContent = state.uninstallScheduled
            ? "Uninstall scheduled"
            : state.uninstallBusy
                ? "Scheduling uninstall…"
                : destructive
                    ? "Uninstall & delete local data"
                    : "Uninstall Equinox Local";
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
function renderIntegrations() {
    const serviceList = $("local-service-list");
    const connectionList = $("integration-list");
    if (startupDetailsPending) {
        serviceList.textContent = localizeUiText("Loading service details…");
        connectionList.replaceChildren();
        return;
    }
    const browser = state.status?.browser || {};
    const peekaboo = state.status?.peekaboo || {};
    const agentBrowser = browser.contexts?.agent || {};
    const userBrowser = browser.contexts?.user || {};
    const browserStatus = agentBrowser.ready
        ? agentBrowser.consentAccepted === false
            ? "Consent required"
            : (agentBrowser.controlEnabled === false ? "Automation off" : "Ready")
        : browser.agentBrowser?.pairing
            ? "Waiting for extension"
            : browser.agentBrowser?.setupComplete
                ? "Closed"
                : "Setup needed";
    const browserTone = agentBrowser.ready
        ? (agentBrowser.consentAccepted === false || agentBrowser.controlEnabled === false ? "warn" : "good")
        : browser.agentBrowser?.setupComplete ? "neutral" : "warn";
    const peekabooReady = peekaboo.ready === true || (peekaboo.ready === undefined && peekaboo.active === true);
    const peekabooStatus = peekaboo.needsAttention
        ? "Needs attention"
        : peekabooReady
            ? "Ready"
            : peekaboo.available === false
                ? "Not available"
                : "Not checked";
    const peekabooTone = peekaboo.needsAttention ? "warn" : peekabooReady ? "good" : "neutral";
    serviceList.replaceChildren(createIntegrationCard("Equinox Browser", `Agent Browser ${agentBrowser.ready ? "ready" : browser.agentBrowser?.setupComplete ? "closed" : "not ready"} · Your Browser ${userBrowser.ready ? "connected" : "closed or not connected"}. Personal Chrome need not stay open for Agent Browser.`, browserStatus, browserTone, [
        { label: "Browser settings", onClick: () => switchSection("browser"), primary: !agentBrowser.ready },
        { label: "Chrome Web Store", href: EQUINOX_BROWSER_STORE_URL },
    ]), createIntegrationCard(peekaboo.engine === "winapp" ? "Microsoft winapp desktop bridge" : "Peekaboo desktop bridge", peekaboo.engine === "winapp"
        ? (peekaboo.version ? `Required Windows UI automation · Microsoft winapp ${peekaboo.version}.` : "Required Windows desktop bridge is unavailable. Repair or update Equinox Local.")
        : peekaboo.version
            ? `Optional macOS desktop capability · Peekaboo ${peekaboo.version}.`
            : "Optional macOS desktop capability. It is not required for Terminal, GitHub or Browser operations.", peekabooStatus, peekabooTone));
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
    if (typeof browser.settingsConnectionId !== "string" ||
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
    const badge = browser.ready
        ? (consentRequired ? "Consent required" : controlOff ? "Automation off" : "Ready")
        : unavailableLabel;
    const tone = browser.ready ? (consentRequired || controlOff ? "warn" : "good") : "neutral";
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
    setBadge("agent-browser-page-badge", agentView.badge, agentView.tone);
    setText("agent-browser-page-version", agent.extensionVersion || "—");
    setText("agent-browser-connected-at", formatDate(agent.connectedAt));
    setText("agent-browser-control-state", agentView.consentRequired
        ? "Consent required"
        : typeof agent.controlEnabled === "boolean"
            ? (agent.controlEnabled ? "Allowed" : "Off")
            : "Unavailable");
    const agentButton = $("open-agent-browser-button");
    agentButton.disabled = state.agentBrowserBusy || Boolean(agent.ready) || manager.supported === false;
    agentButton.textContent = localizeUiText(state.agentBrowserBusy ? "Opening…" : agent.ready ? "Agent Browser is open" : "Open Agent Browser");
    setText("agent-browser-note", agentView.consentRequired
        ? "Open the Equinox Browser popup in Agent Browser, review the data-use disclosure, and enable browser control there."
        : agent.ready && agent.controlEnabled === false
            ? "Equinox Browser is connected in Agent Browser, but browser automation is turned off in that profile."
            : agent.ready
                ? "Agent Browser is ready and is the default target for browser automation."
                : manager.pairing
                    ? "Waiting for Equinox Browser to connect from the isolated Agent Browser profile."
                    : manager.setupComplete
                        ? "Agent Browser setup is complete and the isolated browser is currently closed. It will open automatically when an agent needs it."
                        : "On first use, Agent Browser opens Chrome Web Store inside the isolated profile so Equinox Browser can be installed there.");
    setBadge("browser-page-badge", userView.badge, userView.tone);
    setText("browser-page-version", user.extensionVersion || "—");
    setText("browser-connected-at", formatDate(user.connectedAt));
    setText("browser-control-state", userView.consentRequired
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
    setText("browser-settings-note", state.browserSettingsDirty && !available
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
let usageDashboardBusy = false;
let usageDashboardEpoch = 0;
let usageDashboardData = null;
let usageDashboardError = "";
function renderUsageDashboard() {
    const value = usageDashboardData, local = value?.local, reviewer = value?.reviewer;
    const number = (n) => typeof n === "number" && Number.isFinite(n) ? new Intl.NumberFormat(state.language === "tr" ? "tr-TR" : "en-US").format(n) : "—";
    $("usage-refresh").disabled = usageDashboardBusy;
    $("usage-window").disabled = usageDashboardBusy;
    for (const [id, n] of [["calls", local?.calls], ["failures", local?.reportedFailures], ["uncertain", local?.uncertain], ["replays", local?.replaySuppressed], ["input-tokens", reviewer?.total?.inputTokens], ["output-tokens", reviewer?.total?.outputTokens], ["total-tokens", reviewer?.total?.totalTokens]])
        setText("usage-" + id, number(n));
    setText("usage-duration", typeof local?.durationMs === "number" ? formatTurnBudgetDuration(local.durationMs) : "—");
    setText("usage-payload", typeof local?.payloadBytes === "number" ? number(Math.round(local.payloadBytes / 1024)) + " KB" : "—");
    setText("usage-status", usageDashboardBusy ? "Reading usage measurements…" : usageDashboardError || (!value ? "Refresh to load usage measurements." : localizeUiText("Observed") + ": " + formatDate(value.observedAt) + " · " + formatDate(local?.from) + " – " + formatDate(local?.to)));
    setText("usage-reviewer-coverage", reviewer ? number(reviewer.reported) + " / " + number(reviewer.completed) + " " + localizeUiText("retained review receipts with reported usage") + (reviewer.latestAt ? " · " + localizeUiText("Latest receipt") + ": " + formatDate(reviewer.latestAt) : "") + (reviewer.reported === 0 ? " · " + localizeUiText("Token counts unavailable") : "") : "No provider-reported token measurements loaded.");
    const operations = $("usage-operations"), models = $("usage-models");
    operations.replaceChildren();
    models.replaceChildren();
    function row(target, name, detail) {
        const item = document.createElement("div");
        item.className = "usage-operation";
        const title = document.createElement("strong"), count = document.createElement("small");
        title.textContent = name;
        count.textContent = detail;
        item.append(title, count);
        target.append(item);
    }
    for (const item of (local?.operations ?? []).slice(0, 5))
        row(operations, String(item.operation), number(item.calls) + " " + localizeUiText("calls") + " · " + formatTurnBudgetDuration(item.durationMs));
    for (const item of (reviewer?.models ?? []).slice(0, 10))
        row(models, String(item.model), number(item.totalTokens) + " " + localizeUiText("tokens") + " · " + number(item.responses) + " " + localizeUiText("responses"));
    operations.hidden = !operations.childElementCount;
    models.hidden = !models.childElementCount;
}
async function refreshUsageDashboard() {
    if (usageDashboardBusy || state.activeSection !== "activity")
        return;
    const epoch = ++usageDashboardEpoch, windowMinutes = Number($("usage-window").value);
    usageDashboardBusy = true;
    usageDashboardError = "";
    renderUsageDashboard();
    try {
        const result = await mutationJson("/api/v1/workspace/usage", "POST", { windowMinutes });
        if (epoch !== usageDashboardEpoch)
            return;
        if (result.usage?.local?.windowMinutes !== windowMinutes)
            throw new Error("Usage response did not match the selected window.");
        usageDashboardData = result.usage;
    }
    catch {
        if (epoch === usageDashboardEpoch) {
            usageDashboardData = null;
            usageDashboardError = localizeUiText("Usage dashboard is unavailable.");
        }
    }
    finally {
        if (epoch === usageDashboardEpoch) {
            usageDashboardBusy = false;
            renderUsageDashboard();
        }
    }
}
function renderActivity() {
    renderUsageDashboard();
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
        fallbackReset.value = String(draft.fallbackResetMinutes || 2);
        fallbackReset.max = String(draft.cutoffMinutes || 22);
        fallbackReset.disabled = draft.enabled === false || state.turnBudgetBusy;
    }
    if (autoContinueMaxHops) {
        autoContinueMaxHops.value = String(draft.autoContinueMaxHops || 20);
        autoContinueMaxHops.disabled = state.turnBudgetBusy;
    }
    const managedLimit = $("managed-chat-limit");
    if (managedLimit) {
        if (document.activeElement !== managedLimit)
            managedLimit.value = String(draft.managedChatLimit ?? 3);
        managedLimit.disabled = state.turnBudgetBusy;
    }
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
    const activeWork = control.activeWork || {};
    $("agent-pause-banner").hidden = !paused;
    setBadge("agent-control-badge", paused ? "Paused" : "Active", paused ? "warn" : "good");
    setText("agent-control-copy", paused
        ? "Agent mutations are paused. Read-only status remains available until you resume."
        : "Agent mutations are active. Emergency Stop is available in Settings.");
    setText("active-terminal-count", String(activeWork.terminals ?? 0));
    setText("active-process-count", String(activeWork.processes ?? 0));
    setText("active-work-count", String(activeWork.total ?? 0));
    renderTurnBudget();
    setText("settings-agent-state", paused ? "Agent mutations are paused." : "Agent mutations are active.");
    const button = $("agent-control-button");
    if (!button)
        return;
    button.disabled = state.agentControlBusy || !state.status?.server?.pid;
    button.className = paused ? "button primary compact" : "button danger compact";
    button.textContent = localizeUiText(state.agentControlBusy
        ? (paused ? "Resuming agent…" : "Stopping agent…")
        : (paused ? "Resume agent" : "Emergency stop"));
    button.title = button.textContent || "";
    button.setAttribute("aria-label", button.title);
}
function renderRuntimeRestartControl() {
    const button = $("restart-runtime-button");
    if (!button)
        return;
    button.disabled = state.restartBusy || state.turnBudgetBusy || !state.status?.server?.pid;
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
    if (task.humanStep?.status === "open")
        return "Waiting for a human step.";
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
    if (task?.continuation?.status === "failed" && !task.continuation.reviewedAt)
        return ["Review required", "bad"];
    if (task?.admission?.bridge?.status === "ambiguous")
        return ["Review required", "bad"];
    if (task?.admission?.bridge?.status === "reserved")
        return ["Delivering", "warn"];
    if (task?.admission?.status === "admitted")
        return ["Slot admitted", "good"];
    if (task?.admission?.status === "queued")
        return ["Capacity queued", "warn"];
    if (task?.admission?.status === "sleeping")
        return ["Sleeping", "neutral"];
    return ["No managed slot", "neutral"];
}
function renderAdmission(prefix, task, editable = false) {
    const section = $(prefix + "-section"), active = task?.status === "active";
    section.hidden = !active;
    if (!active)
        return;
    const admission = task.admission, bridge = admission?.bridge;
    const uncertain = bridge?.status === "ambiguous" || task.continuation?.status === "failed" && !task.continuation.reviewedAt;
    const presentation = admissionPresentation(task);
    setBadge(prefix + "-badge", presentation[0], presentation[1]);
    const held = admission?.status === "admitted";
    const sleeping = admission?.status === "sleeping";
    const waiting = admission?.status === "queued";
    const note = uncertain ? "A managed send or chat creation could not be confirmed. Inspect the conversation before acknowledging it; it will not be replayed." :
        bridge?.status === "reserved" ? "A managed chat operation is reserved. Wait for confirmation." :
            held ? "This task holds a slot until it finishes, is cancelled or you sleep it while idle." :
                sleeping ? "Automatic work is paused for this task. Request a slot to wake it." :
                    waiting ? "Waiting for shared managed capacity. Automatic work keeps its original safe target; manual work can be retried." :
                        "Personal ChatGPT use is unaffected. This task acquires capacity before managed work starts.";
    setText(prefix + "-note", note);
    if (prefix === "task-admission") {
        const capacity = state.status?.taskAdmission;
        const usage = capacity && Number.isInteger(capacity.occupied) && Number.isInteger(capacity.limit);
        $(prefix + "-usage").textContent = usage ? `${capacity.occupied} / ${capacity.limit} ${localizeUiText("slots occupied")}` : localizeUiText("Capacity unavailable");
        $(prefix + "-waiting").textContent = usage ? `${capacity.queued} ${localizeUiText("waiting")}` : "";
        const meter = $(prefix + "-meter");
        meter.hidden = !usage;
        if (usage) {
            meter.max = capacity.limit;
            meter.value = Math.min(capacity.limit, capacity.occupied);
        }
        if (capacity?.unreadable)
            setText(prefix + "-note", "Capacity is blocked by unreadable saved tasks. Review runtime diagnostics.");
        const request = $(prefix + "-request"), sleep = $(prefix + "-sleep"), start = $(prefix + "-start"), ack = $(prefix + "-acknowledge");
        request.hidden = held || Boolean(bridge) || uncertain || task.worker?.approval === "pending";
        request.disabled = !editable || Boolean(capacity?.unreadable);
        request.textContent = localizeUiText(sleeping ? "Wake task" : waiting ? "Retry admission" : "Request slot");
        sleep.hidden = !held && !waiting;
        sleep.disabled = !editable || task.reviewer?.status === "running" || Boolean(bridge) || uncertain || task.continuation?.status === "delivering" || ["creating", "ambiguous"].includes(task.freshResume?.status);
        sleep.textContent = localizeUiText(waiting ? "Leave queue" : "Sleep task");
        start.hidden = Boolean(task.chatBinding) || sleeping || Boolean(bridge) || uncertain || task.worker?.approval === "pending";
        start.disabled = !editable || Boolean(capacity?.unreadable) || waiting && capacity?.occupied >= capacity?.limit;
        ack.hidden = !uncertain;
        ack.disabled = !editable;
    }
}
async function changeAdmission(action) {
    const task = currentTaskRecord();
    if (!task || task.status !== "active" || state.taskBusy || state.taskDraftDirty)
        return;
    const confirmation = action === "sleep" ? "Sleep this task? Pending automatic continuation stops and the slot is released only if the saved conversation is idle." : action === "acknowledge" ? "Have you reviewed the uncertain operation? Acknowledging does not retry or confirm a message." : action === "start" ? "Start this saved task in a new conversation in Your Browser?" : null;
    if (confirmation && !window.confirm(localizeUiText(confirmation)))
        return;
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        const result = await mutationJson("/api/v1/tasks/" + encodeURIComponent(task.taskId) + "/admission", "POST", { action, expectedRevision: task.checkpointRevision, expectedAdmissionRevision: task.admission?.revision ?? 0 });
        if (result.task?.taskId !== task.taskId)
            throw new Error("The managed admission could not be confirmed.");
        replaceTaskInState(result.task);
        if (result.admission)
            state.status = { ...(state.status || {}), taskAdmission: result.admission };
        showToast(result.started ? "Saved task started." : result.task.admission?.status === "queued" ? "Task is waiting for managed capacity." : "Managed admission updated.");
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
const REVIEWER_STATUS = { pending: ["Awaiting approval", "warn"], running: ["Reviewing", "good"], completed: ["Findings ready", "neutral"], unavailable: ["Provider unavailable", "warn"], timeout: ["Timed out", "warn"], interrupted: ["Interrupted", "warn"], dismissed: ["Dismissed", "neutral"] };
let reviewerDraftKey = "";
let reviewerProfileKey = "";
let reviewerDecisionsKey = "";
const reviewerDrafts = new Map();
function availableReviewerProfiles() {
    return (state.httpProfiles?.profiles ?? []).filter((p) => {
        const path = p.basePath === "/" ? "/v1/responses" : "/responses";
        return p.ready && p.origin === "https://api.openai.com" && p.authType === "bearer" && ["/", "/v1"].includes(p.basePath) && p.allowedMethods?.includes("POST") && p.allowedPathPrefixes?.some((prefix) => prefix === "/" || path === prefix || path.startsWith(prefix + "/"));
    });
}
function readReviewerDecisions() {
    return Array.from($("task-reviewer-decisions").querySelectorAll(".reviewer-decision")).map(row => ({ decision: row.querySelector("select")?.value ?? "", note: row.querySelector("textarea")?.value ?? "" }));
}
function saveReviewerDraft() {
    if (!reviewerDraftKey)
        return;
    reviewerDrafts.set(reviewerDraftKey, { profile: String($("task-reviewer-profile").value ?? ""), model: String($("task-reviewer-model").value ?? ""), note: String($("task-reviewer-disposition-note").value ?? ""), decisions: readReviewerDecisions() });
    for (const key of reviewerDrafts.keys())
        if (!state.tasks.some((task) => key.startsWith(task.taskId + ":")))
            reviewerDrafts.delete(key);
}
function renderReviewer(prefix, task, editable = false) {
    const detail = prefix === "task-reviewer", review = task?.reviewer, active = task?.status === "active", section = $(prefix + "-section");
    section.hidden = !review || Boolean(task.worker);
    if (section.hidden) {
        if (detail && reviewerDraftKey) {
            saveReviewerDraft();
            reviewerDraftKey = "";
            reviewerProfileKey = "";
            reviewerDecisionsKey = "";
        }
        return;
    }
    const [label, tone] = REVIEWER_STATUS[review.status] ?? ["Needs review", "warn"];
    setBadge(prefix + "-status", label, tone);
    const stale = review.checkpointRevision !== task.checkpointRevision;
    setText(prefix + "-note", review.status === "pending" ? (stale ? "The evidence packet is from an older checkpoint. Dismiss it and request a current review." : "A proposed evidence packet needs your explicit approval. No request has been sent.") : review.status === "running" ? "Independent tool-free review is running; it occupies a managed worker slot." : review.status === "completed" ? (stale ? "Findings refer to an older checkpoint. Record actual remediation and remaining limitations." : "Review findings are advisory, not proof of correctness.") : review.status === "dismissed" ? "The proposed review was dismissed without sending." : review.status === "interrupted" ? "Local review was interrupted. The remote request may already have been accepted; do not replay automatically." : review.status === "timeout" ? "Review timed out. No valid findings were received." : "Provider unavailable or incomplete output. No valid findings were received.");
    $(prefix + "-purpose").textContent = review.purpose;
    if (!detail)
        return;
    $("task-reviewer-details").hidden = false;
    const key = task.taskId + ":" + review.requestId;
    const switched = reviewerDraftKey !== key;
    if (switched) {
        saveReviewerDraft();
        reviewerDraftKey = key;
        reviewerProfileKey = "";
        reviewerDecisionsKey = "";
        const draft = reviewerDrafts.get(key);
        $("task-reviewer-model").value = draft?.model ?? review.previousProvider?.model ?? review.model ?? "";
        $("task-reviewer-disposition-note").value = draft?.note ?? review.disposition?.note ?? "";
        $("task-reviewer-consent").checked = false;
        $("task-reviewer-evidence-details").open = review.status === "pending";
        $("task-reviewer-evidence").textContent = review.evidence ?? "";
    }
    const pending = review.status === "pending", running = review.status === "running";
    $("task-reviewer-provider-label").hidden = !review.profileId;
    $("task-reviewer-provider-label").textContent = review.profileId ? review.profileId + " · " + review.model + (review.result?.reportedModel && review.result.reportedModel !== review.model ? " → " + review.result.reportedModel : "") : "";
    $("task-reviewer-launch").hidden = !active || !pending;
    const profiles = availableReviewerProfiles();
    const profileSelect = $("task-reviewer-profile");
    const profileKey = JSON.stringify([state.language, profiles.map((p) => [p.id, p.label, p.basePath, p.allowedPathPrefixes, p.timeoutMs])]);
    if (reviewerProfileKey !== profileKey) {
        const selected = switched ? (reviewerDrafts.get(key)?.profile ?? review.previousProvider?.profileId ?? "") : String(profileSelect.value ?? "");
        reviewerProfileKey = profileKey;
        profileSelect.replaceChildren();
        const option = document.createElement("option");
        option.value = "";
        option.textContent = localizeUiText("Choose API profile");
        profileSelect.append(option);
        for (const profile of profiles) {
            const item = document.createElement("option");
            item.value = profile.id;
            item.textContent = profile.label + " (" + profile.id + ")";
            profileSelect.append(item);
        }
        profileSelect.value = profiles.some((p) => p.id === selected) ? selected : "";
        $("task-reviewer-consent").checked = false;
    }
    setText("task-reviewer-profile-note", profiles.length ? "Choose a configured profile and an exact supported API model. No automatic fallback." : "No compatible ready profile. In Integrations, configure an OpenAI HTTPS bearer profile allowing POST /v1/responses, then refresh.");
    const consent = $("task-reviewer-consent");
    const validModel = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/u.test(String($("task-reviewer-model").value ?? "").trim());
    const globalPause = state.status?.agentControl?.paused === true || state.status?.agentControl?.state === "PAUSED";
    const capacity = state.status?.taskAdmission;
    const full = capacity && (capacity.occupied >= capacity.limit || capacity.workersOccupied >= capacity.workerLimit);
    const disabled = !editable || globalPause || stale || task.admission?.status === "sleeping";
    $("task-reviewer-profile").disabled = disabled || !profiles.length;
    $("task-reviewer-model").disabled = disabled || !profiles.length;
    consent.disabled = disabled || !profiles.length;
    $("task-reviewer-start").disabled = disabled || Boolean(full) || !consent.checked || !validModel || !profiles.some((p) => p.id === profileSelect.value);
    $("task-reviewer-dismiss").disabled = !editable;
    $("task-reviewer-refresh-profiles").disabled = state.taskBusy;
    $("task-reviewer-stop").hidden = !running || !active;
    $("task-reviewer-stop").disabled = !editable;
    if (pending && full)
        setText("task-reviewer-note", "Managed worker capacity is full. The evidence packet has not been sent.");
    const result = review.result;
    $("task-reviewer-result").hidden = !result;
    if (result) {
        $("task-reviewer-summary").textContent = result.summary;
        $("task-reviewer-limitations").textContent = localizeUiText("Limitations") + ": " + result.limitations;
    }
    const findings = $("task-reviewer-findings"), findingKey = JSON.stringify([state.language, result]);
    if (findings.dataset.key !== findingKey) {
        findings.dataset.key = findingKey;
        findings.replaceChildren();
        for (const finding of result?.findings ?? []) {
            const item = document.createElement("li"), heading = document.createElement("div"), title = document.createElement("strong"), badge = document.createElement("span");
            title.textContent = finding.title;
            badge.className = "badge " + (finding.severity === "high" ? "bad" : finding.severity === "medium" ? "warn" : "neutral");
            badge.textContent = localizeUiText({ high: "High", medium: "Medium", low: "Low", info: "Info" }[finding.severity] ?? "Unknown");
            heading.append(title, badge);
            item.append(heading);
            const evidence = document.createElement("p"), recommendation = document.createElement("p");
            evidence.textContent = localizeUiText("Evidence") + ": " + finding.evidence;
            recommendation.textContent = localizeUiText("Recommendation") + ": " + finding.recommendation;
            item.append(evidence, recommendation);
            findings.append(item);
        }
        if (result && !result.findings.length) {
            const item = document.createElement("li");
            item.textContent = localizeUiText("No findings in this packet; this is not proof of correctness.");
            findings.append(item);
        }
    }
    const settled = ["completed", "unavailable", "timeout", "interrupted"].includes(review.status);
    $("task-reviewer-disposition-section").hidden = !settled || !active || Boolean(review.disposition);
    $("task-reviewer-saved-disposition").hidden = !review.disposition;
    $("task-reviewer-saved-disposition").textContent = review.disposition ? localizeUiText("Recorded outcome") + ": " + review.disposition.note + "\n" + (review.disposition.decisions ?? []).map((item, i) => String(i + 1) + ". " + localizeUiText({ addressed: "Addressed", deferred: "Deferred", not_applicable: "Not applicable" }[item.decision] ?? item.decision) + ": " + item.note).join("\n") : "";
    const decisionKey = JSON.stringify([key, state.language, result?.findings?.map((item) => item.title)]);
    if (reviewerDecisionsKey !== decisionKey) {
        const prior = reviewerDrafts.get(key)?.decisions ?? [];
        const current = reviewerDecisionsKey ? readReviewerDecisions() : prior;
        reviewerDecisionsKey = decisionKey;
        const box = $("task-reviewer-decisions");
        box.replaceChildren();
        for (const [i, finding] of (result?.findings ?? []).entries()) {
            const row = document.createElement("div");
            row.className = "reviewer-decision";
            const heading = document.createElement("strong");
            heading.textContent = String(i + 1) + ". " + finding.title;
            const label = document.createElement("label");
            label.className = "field";
            const text = document.createElement("span");
            text.textContent = localizeUiText("Finding decision");
            const select = document.createElement("select");
            for (const [value, title] of [["", "Choose decision"], ["addressed", "Addressed"], ["deferred", "Deferred"], ["not_applicable", "Not applicable"]]) {
                const option = document.createElement("option");
                option.value = value ?? "";
                option.textContent = localizeUiText(title);
                select.append(option);
            }
            select.value = current[i]?.decision ?? "";
            label.append(text, select);
            const noteLabel = document.createElement("label");
            noteLabel.className = "field";
            const noteText = document.createElement("span");
            noteText.textContent = localizeUiText("Rationale");
            const note = document.createElement("textarea");
            note.maxLength = 400;
            note.rows = 2;
            note.value = current[i]?.note ?? "";
            noteLabel.append(noteText, note);
            row.append(heading, label, noteLabel);
            box.append(row);
        }
    }
    $("task-reviewer-disposition-note").disabled = !editable;
    $("task-reviewer-record").disabled = !editable;
    for (const el of $("task-reviewer-decisions").querySelectorAll("select,textarea"))
        el.disabled = !editable;
}
async function changeReviewer(action) {
    const task = currentTaskRecord(), review = task?.reviewer;
    if (!task || !review || task.status !== "active" || state.taskBusy || state.taskDraftDirty)
        return;
    let extra = {};
    if (action === "start") {
        const profileId = String($("task-reviewer-profile").value ?? ""), model = String($("task-reviewer-model").value ?? "").trim();
        if (!$("task-reviewer-consent").checked || review.checkpointRevision !== task.checkpointRevision || !availableReviewerProfiles().some((p) => p.id === profileId) || !model)
            return;
        extra = { profileId, model };
    }
    else if (action === "disposition") {
        const note = String($("task-reviewer-disposition-note").value ?? "").trim(), decisions = readReviewerDecisions().map(item => ({ ...item, note: item.note.trim() }));
        if (!note || decisions.some(item => !item.decision || !item.note)) {
            showError(new Error("Record the outcome and a rationale for every finding."));
            return;
        }
        extra = { note, decisions };
    }
    const message = action === "start" ? "Send the reviewed evidence packet to the selected API model? This can incur API charges." : action === "stop" ? "Stop the local review? The provider may already have accepted the request." : action === "dismiss" ? "Dismiss this review without sending it?" : null;
    if (message && !window.confirm(localizeUiText(message)))
        return;
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        const result = await mutationJson("/api/v1/tasks/" + encodeURIComponent(task.taskId) + "/reviewer", "POST", { action, expectedRevision: task.checkpointRevision, expectedReviewerRevision: review.revision, ...extra });
        if (result.task?.taskId !== task.taskId)
            throw new Error("The reviewer update could not be confirmed.");
        replaceTaskInState(result.task);
        $("task-reviewer-consent").checked = false;
        showToast("Review state updated.");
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
async function refreshReviewerProfiles() {
    if (state.taskBusy)
        return;
    try {
        const data = await requestJson("/api/v1/integrations/http-profiles");
        state.httpProfiles = data.httpProfiles ?? null;
        reviewerProfileKey = "";
        $("task-reviewer-consent").checked = false;
        renderTasks();
    }
    catch (error) {
        showError(error);
    }
}
const GOAL_STATUS = { running: ["Running", "good"], paused: ["Paused", "neutral"], review: ["Needs review", "warn"], accepted: ["Accepted", "good"], stopped: ["Stopped", "neutral"], exhausted: ["Budget exhausted", "warn"] };
const goalDrafts = new Map();
let goalDraftTask = "";
function switchGoalDraft(task) {
    const id = task?.taskId ?? "";
    if (goalDraftTask === id)
        return;
    if (goalDraftTask) {
        goalDrafts.set(goalDraftTask, { objective: String($("task-goal-input").value), criteria: String($("task-goal-criteria-input").value), turns: String($("task-goal-turn-limit").value), attempts: String($("task-goal-attempt-limit").value), minutes: String($("task-goal-time-limit").value), open: $("task-goal-config").open });
        for (const key of goalDrafts.keys())
            if (!state.tasks.some((item) => item.taskId === key))
                goalDrafts.delete(key);
    }
    goalDraftTask = id;
    const draft = goalDrafts.get(id);
    $("task-goal-input").value = draft?.objective ?? task?.goal?.objective ?? task?.objective ?? "";
    $("task-goal-criteria-input").value = draft?.criteria ?? task?.goal?.criteria?.join("\n") ?? "";
    $("task-goal-turn-limit").value = draft?.turns ?? String(task?.goal?.maxTurns ?? 5);
    $("task-goal-attempt-limit").value = draft?.attempts ?? String(task?.goal?.maxAttempts ?? 8);
    $("task-goal-time-limit").value = draft?.minutes ?? String(task?.goal?.minutes ?? 30);
    $("task-goal-config").open = draft?.open ?? false;
}
function goalBudgetExhausted(goal) {
    return Date.now() >= Date.parse(goal.deadline) || goal.turns >= goal.maxTurns || goal.attempts >= goal.maxAttempts;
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
    const report = goal?.report, stale = Boolean(report && report.checkpointRevision !== task.checkpointRevision);
    const pending = Boolean(goal?.pendingDelivery);
    const presentation = goal ? (GOAL_STATUS[exhausted && goal.status === "running" && !pending ? "exhausted" : goal.status] ?? ["Needs review", "warn"]) : ["Manual mode", "neutral"];
    setBadge(prefix + "-status", presentation[0], presentation[1]);
    setText(prefix + "-note", !goal ? "Define completion criteria and a bounded budget for this saved conversation." : pending ? "A continuation delivery is reserved. Wait for its receipt." : goal.status === "accepted" ? "The evidence was accepted by the human." : goal.status === "stopped" ? "Goal automation has stopped." : goal.status === "review" ? "Review the agent-reported evidence before continuing or accepting." : exhausted ? "The goal budget is exhausted. No further managed turn will be sent." : goal.status === "paused" ? "Goal automation is paused." : pausedGlobally ? "Agent mutations are paused." : task.admission?.status === "sleeping" ? "The task is sleeping. Wake it before continuing." : "Each managed turn requires a fresh checkpoint and evidence-based next step.");
    if (detail) {
        $("task-goal-details").hidden = !goal;
        $("task-goal-config").hidden = !active || Boolean(goal && !["accepted", "stopped", "exhausted"].includes(goal.status) && !exhausted) || pending;
        for (const id of ["input", "criteria-input", "turn-limit", "attempt-limit", "time-limit", "configure"])
            $("task-goal-" + id).disabled = !editable || pausedGlobally || Boolean(task.admission?.bridge) || task.continuation?.status === "delivering" || ["creating", "ambiguous"].includes(task.freshResume?.status);
    }
    if (!goal)
        return;
    $(prefix + "-objective").textContent = goal.objective;
    const budget = $(prefix + "-budget");
    const remaining = Math.max(0, Math.ceil((Date.parse(goal.deadline) - Date.now()) / 60000));
    const metrics = [[String(goal.turns) + " / " + String(goal.maxTurns), "Additional turns"], [String(goal.attempts) + " / " + String(goal.maxAttempts), "Delivery attempts"], [String(remaining) + " " + localizeUiText("min"), "Time remaining"]];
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
    setText("task-goal-report-note", !report ? "No evidence report yet." : stale ? "The previous report is from an older checkpoint." : report.consumed ? "Evidence was used for a delivery reservation." : "Agent-reported evidence; not independently verified.");
    const list = $("task-goal-criteria");
    const key = JSON.stringify([state.language, goal.criteria, report, stale]);
    if (list.dataset.key !== key) {
        list.dataset.key = key;
        list.replaceChildren();
        for (const [i, criterion] of goal.criteria.entries()) {
            const item = document.createElement("li"), heading = document.createElement("div"), label = document.createElement("strong");
            label.textContent = String(i + 1) + ". " + criterion;
            const finding = report?.findings?.[i], badge = document.createElement("span");
            const status = stale ? ["Stale", "neutral"] : finding?.status === "met" ? ["Met", "good"] : finding?.status === "unmet" ? ["Unmet", "warn"] : ["Unknown", "neutral"];
            badge.className = "badge " + status[1];
            badge.textContent = localizeUiText(status[0]);
            heading.append(label, badge);
            item.append(heading);
            if (finding) {
                const evidence = document.createElement("p");
                evidence.textContent = finding.evidence;
                item.append(evidence);
            }
            list.append(item);
        }
    }
    $("task-goal-next").hidden = !report?.next;
    $("task-goal-next").textContent = report?.next ? localizeUiText("Reported next step") + ": " + report.next : "";
    const blocked = Boolean(task.admission?.bridge) || task.continuation?.status === "delivering" || pending || ["creating", "ambiguous"].includes(task.freshResume?.status);
    const uncertain = task.continuation?.status === "failed" && !task.continuation.reviewedAt;
    for (const action of ["pause", "resume", "stop", "accept", "manual"]) {
        const control = $("task-goal-" + action);
        control.hidden = !active || !(action === "pause" ? goal.status === "running" && !exhausted : action === "resume" ? ["paused", "review"].includes(goal.status) && !exhausted : action === "stop" ? !["accepted", "stopped"].includes(goal.status) : action === "accept" ? goal.status === "review" && report?.decision === "met" && !stale : ["accepted", "stopped"].includes(goal.status));
        control.disabled = !editable || blocked || Boolean((action === "resume" || action === "accept") && uncertain) || Boolean(action === "resume" && (pausedGlobally || task.admission?.status === "sleeping"));
    }
    $("task-goal-copy").disabled = !active || !window.equinoxShell?.copyText;
}
let scheduleDraftKey = "";
function renderTaskSchedule(task, editable) {
    const section = $("task-schedule-section"), schedule = task?.schedule;
    section.hidden = !task?.taskId || Boolean(task.worker) || (!schedule && (task.status !== "active" || !task.chatBinding || task.goal));
    if (section.hidden) {
        scheduleDraftKey = "";
        return;
    }
    const pending = Boolean(schedule?.last && ["queued", "reserved"].includes(schedule.last.status));
    const status = schedule?.last?.status === "ambiguous" ? ["Needs review", "warn"] : schedule?.enabled ? [pending ? "Waiting for delivery" : "Scheduled", "good"] : schedule?.last?.status === "sent" ? ["Sent", "neutral"] : ["Disabled", "neutral"];
    setBadge("task-schedule-status", status[0], status[1]);
    setText("task-schedule-note", !schedule ? "Schedule an instruction in this saved conversation." : schedule.last?.status === "ambiguous" ? "Delivery is uncertain. Review steering before configuring another schedule." : schedule.last?.status === "queued" && schedule.last.armId ? "Waiting behind the current browser turn or admission." : schedule.last?.status === "queued" ? "Waiting for the exact bound conversation." : schedule.last?.status === "reserved" ? "Delivery is reserved; cancellation cannot recall an already started request." : schedule.enabled ? "Scheduled instructions use the existing Auto Continue controls." : "No further scheduled occurrence will be started.");
    $("task-schedule-details").hidden = !schedule;
    const config = $("task-schedule-config");
    config.hidden = task.status !== "active" || Boolean(task.goal) || !task.chatBinding || pending;
    const key = task.taskId + ":" + (schedule?.id ?? "new");
    if (scheduleDraftKey !== key) {
        scheduleDraftKey = key;
        config.open = false;
        const now = new Date(Date.now() + 600000), local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        $("task-schedule-start").value = schedule?.localStart ?? local;
        $("task-schedule-zone").value = schedule?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
        $("task-schedule-repeat").value = schedule?.repeat ?? "once";
        $("task-schedule-missed").value = schedule?.missed ?? "skip";
        $("task-schedule-instruction").value = schedule?.text ?? "";
        $("task-schedule-telegram").checked = schedule?.notifyTelegram === true;
    }
    const paused = state.status?.agentControl?.paused === true || state.status?.agentControl?.state === "PAUSED";
    for (const id of ["start", "zone", "repeat", "missed", "instruction", "telegram", "save"])
        $("task-schedule-" + id).disabled = !editable || paused || pending;
    if (schedule) {
        const scheduleDate = (value) => new Intl.DateTimeFormat(state.language === "tr" ? "tr-TR" : "en-US", { timeZone: schedule.timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
        setText("task-schedule-next", schedule.nextDueAt ? scheduleDate(schedule.nextDueAt) : "None");
        setText("task-schedule-recurrence", schedule.repeat === "daily" ? "Daily" : schedule.repeat === "weekly" ? "Weekly" : "Once");
        $("task-schedule-zone-value").textContent = schedule.timeZone;
        const labels = { queued: "Waiting for delivery", reserved: "Reserved", sent: "Sent", skipped: "Skipped", cancelled: "Cancelled", ambiguous: "Needs review" };
        setText("task-schedule-last", schedule.last ? localizeUiText(labels[schedule.last.status] ?? "Unknown") + " · " + scheduleDate(schedule.last.dueAt) : "None");
        $("task-schedule-text").textContent = schedule.text;
        $("task-schedule-run").hidden = !schedule.enabled;
        $("task-schedule-run").disabled = !editable || paused || pending || task.admission?.status === "sleeping";
        $("task-schedule-cancel").hidden = !schedule.enabled && !pending;
        $("task-schedule-cancel").disabled = !editable;
    }
}
async function changeTaskSchedule(action) {
    const task = currentTaskRecord();
    if (!task || task.status !== "active" || task.worker || task.goal || state.taskBusy || state.taskDraftDirty)
        return;
    let configuration;
    if (action === "configure") {
        configuration = { localStart: String($("task-schedule-start").value), timeZone: String($("task-schedule-zone").value).trim(), repeat: String($("task-schedule-repeat").value), missed: String($("task-schedule-missed").value), text: String($("task-schedule-instruction").value).trim(), notifyTelegram: $("task-schedule-telegram").checked };
        if (!configuration.localStart || !configuration.timeZone || !configuration.text) {
            showError(new Error("Enter a start time, time zone and instruction."));
            return;
        }
        try {
            new Intl.DateTimeFormat("en", { timeZone: configuration.timeZone });
        }
        catch {
            showError(new Error("Choose a valid IANA time zone."));
            return;
        }
    }
    const message = action === "configure" ? "Allow automatic delivery of this instruction to the saved conversation according to this schedule?" : action === "cancel" ? "Cancel future occurrences and any instruction not yet reserved?" : "Queue one occurrence in the saved conversation now?";
    if (!window.confirm(localizeUiText(message)))
        return;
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
        configuration = { objective: String($("task-goal-input").value).trim(), criteria: String($("task-goal-criteria-input").value).split(/\r?\n/u).map(line => line.trim()).filter(Boolean), maxTurns: Number($("task-goal-turn-limit").value), maxAttempts: Number($("task-goal-attempt-limit").value), minutes: Number($("task-goal-time-limit").value) };
        if (!configuration.objective || configuration.objective.length > 1600 || configuration.criteria.length < 1 || configuration.criteria.length > 8 || configuration.criteria.some((item) => item.length > 400) || new Set(configuration.criteria).size !== configuration.criteria.length || !Number.isInteger(configuration.maxTurns) || configuration.maxTurns < 1 || configuration.maxTurns > 20 || !Number.isInteger(configuration.maxAttempts) || configuration.maxAttempts < configuration.maxTurns || configuration.maxAttempts > 40 || !Number.isInteger(configuration.minutes) || configuration.minutes < 5 || configuration.minutes > 240) {
            showError(new Error("Enter a goal, distinct criteria and valid budget limits."));
            return;
        }
    }
    const confirmation = action === "configure" ? "Enable this goal and its bounded budget for the saved conversation?" : action === "accept" ? "Accept the current agent-reported evidence? This does not independently verify it." : action === "stop" ? "Stop goal automation?" : action === "manual" ? "Return this task to ordinary manual continuation?" : null;
    if (confirmation && !window.confirm(localizeUiText(confirmation)))
        return;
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
        showToast("Goal updated.");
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
function copyGoalInstructions() {
    const task = currentTaskRecord(), goal = task?.goal;
    if (!goal || !window.equinoxShell?.copyText)
        return;
    const message = "Read Task Capsule " + task.taskId + " and its human-defined Goal Mode. Work within the saved criteria and budget. Save a new checkpoint without auto_continue, then use task_goal_report with evidence for every criterion. Arm continuation only when allowed. If met, blocked, uncertain or exhausted, report for human review; do not claim completion or bypass restrictions.";
    void window.equinoxShell.copyText(message).then(() => showToast("Goal instructions copied.")).catch(showError);
}
function workerPresentation(task) {
    if (task?.status === "completed")
        return ["Completed", "good"];
    if (task?.status === "cancelled")
        return ["Cancelled", "neutral"];
    if (task?.worker?.approval === "pending")
        return ["Awaiting approval", "warn"];
    if (task?.worker?.approval === "approved" && !task.chatBinding && !task.admission?.bridge && (!task.admission || task.admission.status === "idle"))
        return ["Ready to start", "neutral"];
    return admissionPresentation(task);
}
let workerDraftKey = "";
const workerDrafts = new Map();
function switchWorkerDraft(taskId) {
    if (workerDraftKey === taskId)
        return;
    if (workerDraftKey) {
        workerDrafts.set(workerDraftKey, { message: String($("task-worker-message").value ?? ""), handoff: String($("task-worker-handoff").value ?? ""), outcome: String($("task-worker-outcome").value ?? "done") });
        for (const key of workerDrafts.keys())
            if (!state.tasks.some((task) => task.taskId === key))
                workerDrafts.delete(key);
    }
    workerDraftKey = taskId;
    const draft = workerDrafts.get(taskId);
    $("task-worker-message").value = draft?.message ?? "";
    $("task-worker-handoff").value = draft?.handoff ?? "";
    $("task-worker-outcome").value = draft?.outcome ?? "done";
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
    const capacity = state.status?.taskAdmission;
    const count = capacity && Number.isInteger(capacity.workersOccupied) && Number.isInteger(capacity.workerLimit) ?
        String(capacity.workersOccupied) + " / " + String(capacity.workerLimit) + " " + localizeUiText("slots") : "";
    setBadge(prefix + "-status", worker ? workerPresentation(task)[0] : (count || String(children.length)), worker ? workerPresentation(task)[1] : "neutral");
    setText(prefix + "-summary", worker ? "Independent advisory worker in Your Browser." : children.length ? "Open a worker to review its brief, capacity and handoff." : "No worker proposals for this task.");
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
    $("task-worker-model").textContent = (worker.modelChoice || localizeUiText("Provider default")) + (worker.effortLevel !== undefined ? " · " + localizeUiText("Effort") + " " + worker.effortLevel : "") + " · " + localizeUiText("Your Browser");
    const pending = worker.approval === "pending", active = task.status === "active", sleeping = task.admission?.status === "sleeping", bound = Boolean(task.chatBinding);
    const uncertain = Boolean(task.admission?.bridge) || task.continuation?.status === "failed" && !task.continuation.reviewedAt;
    setText("task-worker-note", pending ? "Review the brief and model. Approval does not start the chat." : !bound ? "Start the approved worker using managed capacity." : sleeping ? "This worker retains its conversation. Save a handoff or wake it to send another instruction." : "Worker messages stay in the saved conversation. Sleep it while idle before saving a reviewed handoff.");
    $("task-worker-parent").disabled = state.taskBusy;
    $("task-worker-approve").hidden = !pending || !active;
    $("task-worker-approve").disabled = !editable;
    $("task-worker-message-section").hidden = pending || !active || !bound || sleeping || task.admission?.status !== "admitted";
    const suggestion = worker.suggestion?.status === "pending" ? worker.suggestion : null;
    $("task-worker-suggestion-section").hidden = !active || !suggestion;
    $("task-worker-suggestion").textContent = suggestion?.text ?? "";
    $("task-worker-use-suggestion").disabled = !editable || uncertain || Boolean($("task-worker-message-section").hidden);
    $("task-worker-dismiss-suggestion").disabled = !editable || uncertain;
    $("task-worker-handoff-section").hidden = pending || !active || !bound || !sleeping;
    $("task-worker-send").disabled = !editable || uncertain;
    $("task-worker-save-handoff").disabled = !editable || uncertain;
    $("task-worker-message").disabled = !editable || uncertain;
    $("task-worker-handoff").disabled = !editable || uncertain;
    $("task-worker-outcome").disabled = !editable || uncertain;
    $("task-worker-saved-handoff").hidden = !worker.handoff;
    $("task-worker-saved-handoff").textContent = worker.handoff ? localizeUiText(worker.handoff.outcome === "done" ? "Done" : "Blocked") + ": " + worker.handoff.text : "";
}
async function changeWorker(action) {
    const task = currentTaskRecord(), worker = task?.worker;
    if (!task || !worker || task.status !== "active" || state.taskBusy || state.taskDraftDirty)
        return;
    const text = action === "message" ? String($("task-worker-message").value).trim() : action === "handoff" ? String($("task-worker-handoff").value).trim() : undefined;
    if ((action === "message" || action === "handoff") && !text) {
        showError(new Error("Enter the worker instruction or handoff first."));
        return;
    }
    if (!window.confirm(localizeUiText(action === "approve" ? "Approve this brief and model for an advisory worker in Your Browser?" : action === "message" ? "Send this instruction to the worker's saved conversation?" : action === "dismiss_suggestion" ? "Dismiss this proposed instruction without sending it?" : "Save this reviewed handoff for the parent task?")))
        return;
    state.taskBusy = true;
    state.taskReadGeneration += 1;
    renderTasks();
    try {
        const result = await mutationJson("/api/v1/tasks/" + encodeURIComponent(task.taskId) + "/worker", "POST", {
            action, expectedRevision: task.checkpointRevision, expectedWorkerRevision: worker.revision,
            ...(text ? { text } : {}), ...(action === "message" ? { expectedAdmissionRevision: task.admission?.revision } : {}), ...(action === "handoff" ? { outcome: $("task-worker-outcome").value } : {})
        });
        if (result.task?.taskId !== task.taskId)
            throw new Error("The worker update could not be confirmed.");
        replaceTaskInState(result.task);
        if (action === "message" && result.confirmed !== true)
            throw new Error("Worker message was not confirmed. Inspect the saved conversation before any retry.");
        if (action === "message")
            $("task-worker-message").value = "";
        if (action === "handoff")
            $("task-worker-handoff").value = "";
        showToast(action === "approve" ? "Worker approved." : action === "message" ? "Worker instruction sent." : action === "dismiss_suggestion" ? "Worker proposal dismissed." : "Worker handoff saved.");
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
        for (const id of ["task-human-step-done", "task-human-step-skip", "task-human-step-note", "task-human-step-resume"])
            $(id).disabled = !editable || step?.status !== "open";
    }
    else
        $("assistant-human-step-review").hidden = !presentation || step.status !== "open";
}
async function resolveSelectedHumanStep(outcome) {
    const task = currentTaskRecord(), step = task?.humanStep;
    if (!task || task.status !== "active" || step?.status !== "open" || state.taskBusy || state.taskDraftDirty)
        return;
    if (!window.confirm(localizeUiText(outcome === "done" ? "Confirm that you completed this step?" : "Skip this requested step?")))
        return;
    const note = $("task-human-step-note").value;
    const resume = $("task-human-step-resume").checked;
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
    const uncertain = items.filter((i) => i.status === "ambiguous" && !i.acknowledgedAt);
    const reserved = items.some((i) => i.status === "reserved");
    const writable = Boolean(active && editable && !reserved && !steeringBusy.has(prefix));
    const canQueue = writable && !uncertain.length && Boolean(task.chatBinding || prefix === "assistant-steering");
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
            badge.textContent = localizeUiText(status[0]) + (item.acknowledgedAt ? " · " + localizeUiText("Acknowledged") : "");
            head.append(badge);
            const action = item.status === "queued" ? "cancel" : item.status === "ambiguous" && !item.acknowledgedAt ? "acknowledge" : null;
            if (action) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "button secondary compact";
                button.textContent = localizeUiText(action === "cancel" ? "Cancel" : "Acknowledge");
                button.disabled = !writable;
                button.addEventListener("click", () => void changeSteering(prefix, action, item.id));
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
    $(prefix + "-arm").disabled = !writable || !queued.length || Boolean(uncertain.length) || task.continuation?.status === "armed" || task.humanStep?.status === "open";
    setText(prefix + "-note", reserved ? "Delivery reserved. Wait for confirmation." : uncertain.length ? "An uncertain send will not be retried. Review the conversation before acknowledging it." : queued.length && task.continuation?.status === "armed" ? "Waiting for the saved turn to finish." : queued.length ? "Instructions saved. Send pending when the conversation is ready." : !canQueue && active ? "Open a verified saved conversation to queue instructions." : "Up to 1,200 characters per instruction; 1,400 pending in total.");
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
    if (action === "acknowledge" && !window.confirm(localizeUiText("Acknowledge the uncertain send? It will not be retried.")))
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
        showToast(result.delivery === "armed" ? "Instructions queued for the next safe turn." : result.delivery === "queued" ? "Instructions saved; continuation was not confirmed." : "Steering updated.");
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
    "fresh_resume.prepared": ["Fresh-chat handoff prepared", "neutral"],
    "fresh_resume.mutation_reserved": ["Fresh-chat handoff reserved", "warn"],
    "fresh_resume.confirmed": ["Fresh-chat handoff confirmed", "good"],
    "fresh_resume.cancelled": ["Fresh-chat handoff cancelled", "neutral"],
    "fresh_resume.ambiguous": ["Fresh-chat handoff unconfirmed", "bad"],
};
const TASK_HISTORY_REASONS = {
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
    ttl_expired: "The continuation window expired.",
    runtime_restart_ambiguous_delivery: "Runtime restarted after continuation delivery was reserved.",
    runtime_restart_ambiguous_resume: "Runtime restarted after the handoff was reserved.",
    emergency_stop: "Emergency Stop",
    emergency_stop_during_creating: "Emergency Stop interrupted the handoff.",
    agent_cancelled: "Cancelled by the agent.",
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
    return state.tasks.find((task) => task.taskId === state.selectedTaskId);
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
    renderAdmission("task-admission", latestTask ?? task, Boolean(latestTask?.status === "active" && !state.taskBusy && !state.taskDraftDirty));
    renderReviewer("task-reviewer", latestTask ?? task, Boolean(latestTask?.status === "active" && !state.taskBusy && !state.taskDraftDirty));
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
        $("task-copy-resume").disabled = !current || state.taskBusy || revisionChanged || saved.humanStep?.status === "open" || !window.equinoxShell?.copyText;
    }
    $("task-draft-panel").hidden = !state.taskDraftDirty;
    $("task-discard-draft").disabled = state.taskBusy;
    setText("task-draft-note", !current
        ? "This task is no longer in the list. You can copy your draft or switch to another task."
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
    const editable = current?.status === "active" && !state.taskBusy && !recovery?.blocking && !saved.admission?.bridge;
    const uncertainContinuation = saved.continuation?.status === "failed" && !saved.continuation.reviewedAt;
    for (const id of ["task-title-input", "task-objective-input", "task-completed-input", "task-next-input", "task-references-input"])
        $(id).readOnly = !editable;
    $("task-save-button").disabled = !editable || revisionChanged;
    $("task-complete-button").disabled = !editable || state.taskDraftDirty || uncertainContinuation || saved.humanStep?.status === "open" ||
        Boolean(saved.steering?.items?.some((item) => item.status === "queued" || item.status === "reserved" || item.status === "ambiguous" && !item.acknowledgedAt));
    $("task-cancel-button").disabled = !editable || state.taskDraftDirty || uncertainContinuation || Boolean(current?.worker && current.chatBinding && current.admission?.status !== "sleeping") || state.tasks.some((child) => child.status === "active" && child.worker?.parentTaskId === task.taskId);
    if (current?.worker) {
        $("task-title-input").readOnly = true;
        $("task-objective-input").readOnly = true;
        $("task-complete-button").disabled ||= !current.worker.handoff || current.admission?.status !== "sleeping" || current.worker.suggestion?.status === "pending";
    }
    else if (state.tasks.some((child) => child.status === "active" && child.worker?.parentTaskId === task.taskId))
        $("task-complete-button").disabled = true;
    if (current?.reviewer && current.reviewer.status !== "dismissed" && !current.reviewer.disposition)
        $("task-complete-button").disabled = true;
    if (current?.reviewer?.status === "running")
        $("task-cancel-button").disabled = true;
    if (current?.goal)
        $("task-complete-button").disabled ||= current.goal.status !== "accepted" || current.goal.report?.checkpointRevision !== current.checkpointRevision;
    const deletable = task.status === "completed" || task.status === "cancelled";
    $("task-delete-button").hidden = !deletable;
    $("task-delete-button").disabled = state.taskBusy || state.taskDraftDirty || !deletable;
    $("task-cancel-continuation-button").disabled = !editable || task.continuation?.status !== "armed";
    $("task-cancel-fresh-resume-button").disabled = state.taskBusy || task.status !== "active" || task.freshResume?.status !== "prepared";
    $("task-abandon-fresh-resume-button").disabled = state.taskBusy || task.status !== "active" || task.freshResume?.status !== "ambiguous";
    $("task-readonly-note").hidden = task.status === "active";
}
async function selectTask(taskId) {
    if (state.taskBusy || !/^task-[a-z0-9-]{6,80}$/u.test(String(taskId || "")))
        return;
    if (state.selectedTaskId === taskId) {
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
    const status = r?.status ?? "unavailable", labels = { current: "Current tools confirmed", pending: "Refresh pending", review: "Manual review required", disabled: "Disabled", unconfigured: "Not configured", unavailable: "Unavailable" };
    setBadge("connector-refresh-state", labels[status] ?? "Unknown", status === "current" ? "good" : status === "pending" || status === "review" ? "warn" : "neutral");
    setText("connector-refresh-note", connectorRefreshBusy ? "Reading connector status…" : connectorRefreshError || r?.reason || { current: "The current Local metadata was confirmed by you.", pending: "Waiting for a safe idle browser boundary.", review: "Verify the provider's tools before confirming again.", disabled: "No automatic refresh will be attempted.", unconfigured: "Optional. Enroll one development plugin in its exact browser profile.", unavailable: "Local publication metadata is unavailable." }[status] || "Unavailable");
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
        $("connector-refresh-consent").checked = false;
    }
    $("connector-refresh-reload").disabled = connectorRefreshBusy;
    for (const id of ["context", "url", "enabled", "consent"])
        $("connector-refresh-" + id).disabled = blocked || !r?.publicationHash;
    $("connector-refresh-save").disabled = blocked || !r?.publicationHash || !String($("connector-refresh-url").value ?? "").trim() || !$("connector-refresh-consent").checked;
    $("connector-refresh-disable").hidden = !r?.enabled;
    $("connector-refresh-disable").disabled = blocked;
}
// A passive status refresh must not discard a draft or a human confirmation.
function connectorRefreshEditing() {
    const r = connectorRefreshState;
    return $("connector-refresh-config").open ||
        String($("connector-refresh-url").value ?? "") !== (r?.binding?.url ?? "") ||
        $("connector-refresh-context").value !== (r?.binding?.context ?? "user") ||
        $("connector-refresh-enabled").checked !== (r?.enabled === true) ||
        $("connector-refresh-consent").checked;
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
    const body = disable ? { action: "disable", expectedRevision: r.revision } : { action: "configure", expectedRevision: r.revision, expectedHash: r.publicationHash, context: $("connector-refresh-context").value, url: String($("connector-refresh-url").value ?? "").trim(), enabled: $("connector-refresh-enabled").checked, confirmed: true };
    if (!disable && !window.confirm(localizeUiText("Save this exact plugin binding and your confirmation of the current published metadata?")))
        return;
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
let mcpManager = null;
let mcpManagerBusy = false;
let mcpManagerStatus = "";
let mcpReview = null;
let mcpReviewRevision = 0;
function updateMcpReviewApproval() {
    const count = $("mcp-review-tools").querySelectorAll("input:checked").length;
    $("mcp-review-approve").disabled = mcpManagerBusy || mcpManager?.busy === true || !mcpReview || !count || !String($("mcp-review-label").value ?? "").trim() || !$("mcp-review-consent").checked;
}
function renderMcpManager() {
    const blocked = mcpManagerBusy || mcpManager?.busy === true;
    const pending = Boolean(mcpManager?.pendingReview || mcpReview);
    $("mcp-pending-review").hidden = !pending || Boolean(mcpReview);
    $("mcp-dismiss-pending").disabled = blocked;
    $("mcp-manager-refresh").disabled = mcpManagerBusy;
    $("mcp-manager-preview").disabled = blocked || pending || !mcpManager;
    $("mcp-manager-endpoint").disabled = blocked || pending;
    $("mcp-manager-profile").disabled = blocked || pending;
    setText("mcp-manager-status", mcpManagerBusy ? "Reading MCP connection…" : mcpManagerStatus || (mcpManager?.busy ? "MCP manager is busy. Refresh after the current call." : ""));
    const list = $("mcp-manager-list");
    list.replaceChildren();
    for (const p of mcpManager?.plugins ?? []) {
        const row = document.createElement("div");
        row.className = "skills-row";
        const info = document.createElement("div");
        info.className = "skills-row-info";
        const name = document.createElement("strong");
        name.textContent = p.label;
        const status = document.createElement("small"), labels = { ready: p.enabled ? "Enabled" : "Disabled", review: "Needs review", unavailable: "Unavailable", uncertain: "Uncertain call" };
        status.textContent = [localizeUiText(labels[p.status] ?? "Unknown"), p.projectId ?? localizeUiText("All projects"), p.catalog.approvedCount + "/" + p.catalog.toolCount + " " + localizeUiText("approved tools"), localizeUiText(p.autoRefresh ? "Auto refresh on" : "Auto refresh off")].join(" · ");
        const server = document.createElement("small");
        server.textContent = p.catalog.server.name + " " + p.catalog.server.version + " · " + p.endpoint + " · " + (p.profileId ?? localizeUiText("No authentication"));
        info.append(name, status, server);
        const observed = document.createElement("small");
        observed.textContent = localizeUiText("Observed") + ": " + formatDate(p.observedAt);
        info.append(observed);
        if (p.last) {
            const last = document.createElement("small");
            last.textContent = localizeUiText("Last call") + ": " + p.last.tool + " #" + p.last.sequence + " · " + localizeUiText({ reserved: "Reserved", returned: "Returned", returned_error: "Returned error", ambiguous: "Needs review" }[p.last.status] ?? "Unknown");
            info.append(last);
        }
        const actions = document.createElement("div");
        actions.className = "skills-row-actions";
        const add = (label, fn, disabled = false) => { const button = document.createElement("button"); button.type = "button"; button.className = "button secondary compact"; button.textContent = localizeUiText(label); button.disabled = blocked || pending || disabled; button.addEventListener("click", fn); actions.append(button); };
        if (p.status === "uncertain")
            add("Acknowledge uncertain call", () => void changeMcpPlugin(p, "acknowledge"));
        else {
            add("Review catalog", () => void previewMcpPlugin(p));
            if (p.profileId && p.status !== "uncertain")
                add("Review credential binding", () => void previewMcpPlugin(p, true));
            if (p.status === "ready")
                add(p.enabled ? "Disable" : "Enable", () => void changeMcpPlugin(p, p.enabled ? "disable" : "enable"));
            add(p.autoRefresh ? "Turn auto refresh off" : "Turn auto refresh on", () => void changeMcpPlugin(p, p.autoRefresh ? "auto_refresh_off" : "auto_refresh_on"));
            add("Remove", () => void changeMcpPlugin(p, "remove"));
        }
        row.append(info, actions);
        list.append(row);
    }
    if (mcpManager && !mcpManager.plugins?.length) {
        const empty = document.createElement("p");
        empty.className = "panel-note";
        empty.textContent = localizeUiText("No MCP servers connected. Inspect an exact endpoint to get started.");
        list.append(empty);
    }
    $("mcp-manager-review").hidden = !mcpReview;
    for (const id of ["mcp-review-label", "mcp-review-project", "mcp-review-auto", "mcp-review-consent", "mcp-review-close"])
        $(id).disabled = blocked;
    for (const input of $("mcp-review-tools").querySelectorAll("input"))
        input.disabled = blocked || input.dataset.supported !== "true";
    updateMcpReviewApproval();
}
function populateMcpProfiles() {
    const select = $("mcp-manager-profile"), prior = String(select.value ?? "");
    select.replaceChildren();
    const none = document.createElement("option");
    none.value = "";
    none.textContent = localizeUiText("No authentication");
    select.append(none);
    const profiles = (state.httpProfiles?.profiles ?? []).filter((p) => p.ready && p.allowedMethods?.includes("POST"));
    for (const p of profiles) {
        const option = document.createElement("option");
        option.value = p.id;
        option.textContent = p.label + " (" + p.id + ") · " + p.origin;
        select.append(option);
    }
    select.value = profiles.some((p) => p.id === prior) ? prior : "";
}
async function refreshMcpManager() {
    if (mcpManagerBusy || state.setupMode)
        return;
    mcpManagerBusy = true;
    mcpManagerStatus = "";
    renderMcpManager();
    try {
        const [data, profiles] = await Promise.all([requestJson("/api/v1/workspace/mcp-plugins"), requestJson("/api/v1/integrations/http-profiles").catch(() => null)]);
        mcpManager = data.manager;
        if (mcpReview && mcpManager?.pendingReview?.token !== mcpReview.token) {
            mcpReview = null;
            $("mcp-review-tools").replaceChildren();
        }
        if (profiles)
            state.httpProfiles = profiles.httpProfiles ?? null;
        populateMcpProfiles();
    }
    catch {
        mcpManager = null;
        mcpReview = null;
        mcpManagerStatus = "MCP Plugin Manager is unavailable.";
    }
    finally {
        mcpManagerBusy = false;
        renderMcpManager();
    }
}
function showMcpReview(data, prior, revision) {
    mcpReview = data;
    mcpReviewRevision = revision;
    $("mcp-credential-changed").hidden = !data.credentialChanged;
    $("mcp-review-server").textContent = data.catalog.server.name + " " + data.catalog.server.version;
    $("mcp-review-endpoint").textContent = data.endpoint;
    setText("mcp-review-profile", data.profileId ?? "No authentication");
    $("mcp-review-hash").textContent = data.catalog.hash;
    $("mcp-review-label").value = prior?.label ?? data.catalog.server.name.slice(0, 100);
    const project = $("mcp-review-project");
    project.replaceChildren();
    const all = document.createElement("option");
    all.value = "";
    all.textContent = localizeUiText("All projects");
    project.append(all);
    for (const [id, p] of Object.entries((state.config?.projects ?? {}))) {
        const item = document.createElement("option");
        item.value = id;
        item.textContent = p.name + " (" + id + ")";
        project.append(item);
    }
    if (prior?.projectId && !Array.from(project.options).some(o => o.value === prior.projectId)) {
        const option = document.createElement("option");
        option.value = prior.projectId;
        option.textContent = prior.projectId + " (" + localizeUiText("Unavailable") + ")";
        project.append(option);
    }
    project.value = prior ? prior.projectId ?? "" : state.config?.defaultProject ?? "";
    $("mcp-review-auto").checked = prior?.autoRefresh === true;
    $("mcp-review-consent").checked = false;
    const list = $("mcp-review-tools");
    list.replaceChildren();
    for (const tool of data.catalog.tools) {
        const row = document.createElement("div");
        row.className = "mcp-review-tool";
        const label = document.createElement("label"), input = document.createElement("input"), name = document.createElement("strong");
        input.type = "checkbox";
        input.value = tool.hash;
        input.dataset.supported = String(tool.supported);
        input.disabled = !tool.supported;
        input.checked = tool.supported && data.approved.includes(tool.hash);
        name.textContent = tool.name;
        label.append(input, name);
        row.append(label);
        const desc = document.createElement("p");
        desc.textContent = tool.description || localizeUiText("No description supplied.");
        row.append(desc);
        const hint = document.createElement("p");
        hint.textContent = localizeUiText(!tool.supported ? "Unsupported schema; cannot grant this tool." : tool.annotations?.readOnlyHint === true ? "Provider declares read-only; not independently verified." : "May modify remote state.");
        row.append(hint);
        const details = document.createElement("details"), summary = document.createElement("summary"), pre = document.createElement("pre");
        summary.textContent = localizeUiText("Tool schemas and annotations");
        pre.textContent = JSON.stringify({ inputSchema: tool.inputSchema, outputSchema: tool.outputSchema, annotations: tool.annotations }, null, 2);
        details.append(summary, pre);
        row.append(details);
        list.append(row);
        input.addEventListener("change", () => { $("mcp-review-consent").checked = false; updateMcpReviewApproval(); });
    }
    renderMcpManager();
}
async function previewMcpPlugin(prior = null, rebindCredential = false) {
    if (mcpManagerBusy || !mcpManager || mcpManager.pendingReview || mcpReview)
        return;
    const endpoint = String($("mcp-manager-endpoint").value ?? "").trim(), profileId = String($("mcp-manager-profile").value ?? "") || null;
    if (!prior && !endpoint) {
        setText("mcp-manager-status", "Enter an exact MCP endpoint.");
        return;
    }
    if (!window.confirm(localizeUiText(rebindCredential ? "Inspect the current credential profile for this same endpoint? The account may have changed. Review the new binding and permissions before enabling." : "Connect to this exact MCP endpoint to inspect its catalog? No tool will be invoked.") + "\n\n" + (prior?.endpoint ?? endpoint)))
        return;
    const revision = mcpManager.revision;
    mcpManagerBusy = true;
    mcpReview = null;
    mcpManagerStatus = "";
    renderMcpManager();
    try {
        const result = await mutationJson("/api/v1/workspace/mcp-plugins/preview", "POST", { expectedRevision: revision, ...(prior ? { id: prior.id, ...(rebindCredential ? { rebindCredential: true } : {}) } : { endpoint, profileId }) });
        mcpManager.pendingReview = { token: result.preview.token, pluginId: prior?.id ?? null };
        showMcpReview(result.preview, prior, revision);
    }
    catch (error) {
        mcpManagerStatus = error instanceof Error ? error.message : "MCP Plugin Manager is unavailable.";
    }
    finally {
        mcpManagerBusy = false;
        renderMcpManager();
    }
}
async function approveMcpPlugin() {
    if (mcpManagerBusy || !mcpReview || $("mcp-review-approve").disabled)
        return;
    const approved = Array.from($("mcp-review-tools").querySelectorAll("input:checked")).map(i => i.value);
    const payload = { token: mcpReview.token, expectedRevision: mcpReviewRevision, label: String($("mcp-review-label").value ?? "").trim(), projectId: String($("mcp-review-project").value ?? "") || null, approved, autoRefresh: $("mcp-review-auto").checked };
    mcpManagerBusy = true;
    renderMcpManager();
    try {
        mcpManager = (await mutationJson("/api/v1/workspace/mcp-plugins/approve", "POST", payload)).manager;
        mcpReview = null;
        $("mcp-review-tools").replaceChildren();
        mcpManagerStatus = "Reviewed MCP tools enabled.";
    }
    catch (error) {
        mcpManagerStatus = error instanceof Error ? error.message : "MCP Plugin Manager is unavailable.";
    }
    finally {
        mcpManagerBusy = false;
        renderMcpManager();
    }
}
async function dismissMcpReview() {
    const token = mcpReview?.token ?? mcpManager?.pendingReview?.token;
    if (!token || mcpManagerBusy)
        return;
    mcpManagerBusy = true;
    renderMcpManager();
    try {
        mcpManager = (await mutationJson("/api/v1/workspace/mcp-plugins/dismiss", "POST", { token })).manager;
        mcpReview = null;
        $("mcp-review-tools").replaceChildren();
        mcpManagerStatus = "MCP review dismissed.";
    }
    catch (error) {
        mcpManagerStatus = error instanceof Error ? error.message : "MCP Plugin Manager is unavailable.";
    }
    finally {
        mcpManagerBusy = false;
        renderMcpManager();
    }
}
async function changeMcpPlugin(plugin, action) {
    if (mcpManagerBusy || !mcpManager || mcpManager.pendingReview || mcpReview)
        return;
    const message = action === "acknowledge" ? "Acknowledge the uncertain call? Check the remote result first. No call will be replayed." : action === "remove" ? "Remove this MCP connection and its local tool grants? The server and credentials are unchanged." : action === "enable" ? "Enable the previously approved MCP tools?" : action === "auto_refresh_on" ? "Allow automatic refresh only when approved tools remain identical?" : null;
    if (message && !window.confirm(localizeUiText(message)))
        return;
    mcpManagerBusy = true;
    mcpReview = null;
    renderMcpManager();
    try {
        mcpManager = (await mutationJson("/api/v1/workspace/mcp-plugins/change", "POST", { id: plugin.id, expectedRevision: mcpManager.revision, action })).manager;
        mcpManagerStatus = "MCP plugin updated.";
    }
    catch (error) {
        mcpManagerStatus = error instanceof Error ? error.message : "MCP Plugin Manager is unavailable.";
    }
    finally {
        mcpManagerBusy = false;
        renderMcpManager();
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
    setText("skills-status", skillsBusy ? "Loading skill library…" : skillsStatus);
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
        empty.textContent = localizeUiText("No skills imported. Choose a local folder containing SKILL.md.");
        list.append(empty);
    }
    $("skills-preview").hidden = !skillsPreview;
    $("skills-close").disabled = skillsBusy;
    const editing = Boolean(skillsPreview && skillsPreviewMode !== "read");
    $("skills-consent-field").hidden = !editing;
    $("skills-approve").hidden = !editing;
    $("skills-copy").hidden = !skillsPreview || editing;
    $("skills-name").disabled = !editing || skillsBusy;
    $("skills-project").disabled = !editing || skillsBusy;
    $("skills-consent").disabled = skillsBusy;
    $("skills-approve").disabled = !editing || skillsBusy || !$("skills-consent").checked || !String($("skills-name").value ?? "").trim();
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
    $("skills-consent").checked = false;
    setText("skills-preview-heading", mode === "read" ? "Pinned skill entry" : mode === "update" ? "Review skill update" : "Review skill");
    setText("skills-preview-note", mode === "read" ? "This is the pinned copy, not a live read of the source folder." : mode === "update" ? "Saving replaces only the reviewed pinned entry and disables it until you enable it again. The source is unchanged." : "Saving pins this exact entry. Enable it separately after review.");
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
        const result = await mutationJson("/api/v1/workspace/skills/" + (update ? "preview" : "read"), "POST", update ? { source: skill.source } : { id: skill.id });
        if (update && result.skill.sha256 === skill.sha256) {
            skillsStatus = "The source entry has not changed.";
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
        skillsStatus = localizeUiText(action === "import" ? "Reviewed skill saved. Enable it when ready." : "Skill library updated.");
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
    renderMcpManager();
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
        if (lastLocalSection === "brain")
            lastLocalSection = "dashboard";
        if (state.activeSection === "brain")
            switchSection("plugins", { remember: true });
    }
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
    renderAdmission("assistant-admission", null);
    renderWorkers("assistant-worker", null);
    renderGoal("assistant-goal", null);
    renderReviewer("assistant-reviewer", null);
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
        element.textContent = String(value ?? "").slice(0, 12);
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
    const base = String($("workspace-review-base").value ?? "").trim().toLowerCase();
    if (!projectId)
        return;
    if (base && !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(base)) {
        setText("workspace-review-status", "Enter a full local commit SHA or leave the baseline blank.");
        return;
    }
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
        const data = await mutationJson("/api/v1/workspace/review", "POST", { projectId, ...(file ? { base: workspaceReviewData.base, file, snapshot: workspaceReviewData.snapshot } : base ? { base } : {}) });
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
            renderAdmission("assistant-admission", task);
            renderWorkers("assistant-worker", task);
            renderGoal("assistant-goal", task);
            renderReviewer("assistant-reviewer", task);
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
    }
}
function invalidateAssistantTaskPanel() {
    ++assistantTaskEpoch;
    if (!$("assistant-task-panel").hidden) {
        clearAssistantTaskRecord("Checking task binding…");
        void refreshAssistantTaskPanel();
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
    closeWorkspaceReview();
    if (!$("brain-review-panel").hidden) {
        closeBrainReview();
        return;
    }
    if ($("brain-review-toggle").hidden)
        return;
    $("brain-review-panel").hidden = false;
    $("brain-review-toggle").setAttribute("aria-expanded", "true");
    $("brain-review-query").focus();
    syncEmbeddedChatLayout();
}
function brainReviewError(error) {
    const message = error instanceof Error ? error.message : String(error);
    const known = ["Assistant memory review is unavailable.", "Invalid memory topic.", "Open an idle signed-in Assistant conversation without attachments first.", "The memory review expired.", "Memory context is unavailable. Check Brain permissions and the index.", "Memory review is unavailable. Search again.", "Memory review expired or selection invalid. Search again.", "Memory changed or permission was revoked. Search again.", "Draft insertion was not confirmed. Check the conversation and draft before trying again."];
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
        await window.equinoxShell.appendBrainReview({ id, records });
        if (revision === brainReviewRevision) {
            closeBrainReview();
            showToast("Memory added to draft. Review before sending.");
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
    return /\b(?:ENOENT|ECONNREFUSED|ECONNRESET)\b/u.test(error instanceof Error ? error.message : String(error));
}
async function refreshAll({ initial = false, startupRetry = 0 } = {}) {
    if (state.restartRequired || state.refreshAllBusy)
        return;
    state.refreshAllBusy = true;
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
        state.turnBudget = status.status?.turnBudget || null;
        if (!state.turnBudgetDirty && state.turnBudget) {
            state.turnBudgetDraft = {
                enabled: state.turnBudget.enabled !== false,
                cutoffMinutes: Number(state.turnBudget.cutoffMinutes) || 22,
                warningMinutes: Number(state.turnBudget.warningMinutes ?? state.turnBudget.cutoffMinutes - 4),
                checkpointMinutes: Number(state.turnBudget.checkpointMinutes ?? state.turnBudget.cutoffMinutes - 2),
                fallbackResetMinutes: Number(state.turnBudget.fallbackResetMinutes) || 2,
                autoContinueMaxHops: Number(state.turnBudget.autoContinueMaxHops) || 20,
                managedChatLimit: Number(state.turnBudget.managedChatLimit) || 3,
                workerLimit: Number(state.turnBudget.workerLimit) || 2,
            };
        }
        state.config = clone(config.config);
        state.revision = config.revision;
        state.activity = Array.isArray(activity.events) ? activity.events : [];
        reconcileLiveTasks(tasks?.tasks, taskReadGeneration);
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
function reconcileLiveTasks(nextTasks, readGeneration) {
    if (state.taskBusy || readGeneration !== state.taskReadGeneration || !Array.isArray(nextTasks))
        return;
    state.tasks = clone(nextTasks);
    if (state.taskDraftDirty)
        return;
    if (!currentTaskRecord()) {
        state.selectedTaskId = state.tasks.find((task) => task.status === "active")?.taskId || state.tasks[0]?.taskId || null;
    }
    state.taskDraft = state.selectedTaskId ? clone(currentTaskRecord()) : null;
}
async function refreshLiveState() {
    if (!autoRefreshAllowed(true) || state.autoRefreshLiveBusy || state.onboardingBusy)
        return;
    state.autoRefreshLiveBusy = true;
    const taskReadGeneration = state.taskReadGeneration;
    try {
        const [health, status, activity, tasks] = await Promise.all([
            requestJson("/api/v1/health", { backgroundRefresh: true }),
            requestJson("/api/v1/status", { backgroundRefresh: true }),
            requestJson("/api/v1/activity", { backgroundRefresh: true }).catch(() => null),
            requestJson("/api/v1/tasks", { backgroundRefresh: true }).catch(() => null),
        ]);
        const onboarding = status.status?.onboarding ?? (await requestJson("/api/v1/onboarding", { backgroundRefresh: true }).catch(() => null))?.onboarding;
        state.health = health;
        const previousStatus = state.status || {};
        state.status = {
            ...previousStatus,
            ...status.status,
            peekaboo: previousStatus.peekaboo?.engine === "winapp"
                ? previousStatus.peekaboo // /status has only the old macOS Peekaboo snapshot.
                : {
                    ...(previousStatus.peekaboo || {}),
                    ...(status.status?.peekaboo || {}),
                },
        };
        state.turnBudget = status.status?.turnBudget || state.turnBudget;
        if (!state.turnBudgetDirty && state.turnBudget) {
            state.turnBudgetDraft = {
                enabled: state.turnBudget.enabled !== false,
                cutoffMinutes: Number(state.turnBudget.cutoffMinutes) || 22,
                warningMinutes: Number(state.turnBudget.warningMinutes ?? state.turnBudget.cutoffMinutes - 4),
                checkpointMinutes: Number(state.turnBudget.checkpointMinutes ?? state.turnBudget.cutoffMinutes - 2),
                fallbackResetMinutes: Number(state.turnBudget.fallbackResetMinutes) || 2,
                autoContinueMaxHops: Number(state.turnBudget.autoContinueMaxHops) || 20,
                managedChatLimit: Number(state.turnBudget.managedChatLimit) || 3,
                workerLimit: Number(state.turnBudget.workerLimit) || 2,
            };
        }
        if (activity?.events)
            state.activity = activity.events;
        if (tasks?.tasks)
            reconcileLiveTasks(tasks.tasks, taskReadGeneration);
        if (onboarding)
            state.onboarding = onboarding;
        renderDashboard();
        if (state.activeSection === "setup" || state.activeSection === "dashboard")
            renderOnboarding();
        if (state.activeSection === "tasks")
            renderTasks();
        if (state.activeSection === "activity")
            renderActivity();
        if (state.activeSection === "browser")
            renderBrowserPage();
        renderAgentControl(); // Global emergency stop must never become stale.
        renderRuntimeRestartControl();
        state.lastRefreshedAt = new Date();
        renderLastRefreshed();
    }
    catch {
        // Automatic polling is best-effort. Manual Refresh remains the explicit error surface.
    }
    finally {
        state.autoRefreshLiveBusy = false;
    }
}
async function refreshMediumState() {
    if (!autoRefreshAllowed() || state.autoRefreshMediumBusy)
        return;
    state.autoRefreshMediumBusy = true;
    if (state.activeSection === "plugins")
        void refreshConnectorStatus(true);
    try {
        // Full native fingerprinting costs >10 CPU-seconds on Windows.
        // Passive dashboard refreshes must never launch that scan.
        const [peekaboo, telegram, webFileTransfer, httpProfiles] = await Promise.all([
            requestJson("/api/v1/integrations/peekaboo", { backgroundRefresh: true }).catch(() => null),
            requestJson("/api/v1/integrations/telegram", { backgroundRefresh: true }).catch(() => null),
            requestJson("/api/v1/files/import-settings", { backgroundRefresh: true }).catch(() => null),
            state.httpProfileDraft ? Promise.resolve(null) : requestJson("/api/v1/integrations/http-profiles", { backgroundRefresh: true }).catch(() => null),
        ]);
        if (peekaboo?.peekaboo) {
            state.status = { ...(state.status || {}), peekaboo: peekaboo.peekaboo };
        }
        if (telegram?.telegram)
            state.telegram = telegram.telegram;
        if (webFileTransfer?.webFileTransfer)
            state.webFileTransfer = webFileTransfer.webFileTransfer;
        if (httpProfiles?.httpProfiles && !state.httpProfileDraft)
            state.httpProfiles = httpProfiles.httpProfiles;
        if (state.activeSection === "integrations" && !state.httpProfileDraft)
            renderIntegrations();
        if (state.activeSection === "browser")
            renderBrowserPage();
        if (state.activeSection === "dashboard")
            renderDashboard();
    }
    catch {
        // Best-effort background refresh; do not interrupt the user for transient failures.
    }
    finally {
        state.autoRefreshMediumBusy = false;
    }
}
async function refreshSlowState() {
    if (!autoRefreshAllowed() || state.autoRefreshSlowBusy)
        return;
    state.autoRefreshSlowBusy = true;
    try {
        const [config, update] = await Promise.all([
            state.dirty || state.dialogMode ? Promise.resolve(null) : requestJson("/api/v1/config", { backgroundRefresh: true }).catch(() => null),
            state.updateBusy || state.updateApplyBusy ? Promise.resolve(null) : requestJson("/api/v1/update", { backgroundRefresh: true }).catch(() => null),
        ]);
        if (config?.config && !state.dirty && !state.dialogMode) {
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
    for (const [id, folder] of Object.entries((state.config?.fileRoots ?? {}))) {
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
    if (!list.childElementCount) {
        const empty = document.createElement("p");
        empty.className = "panel-note";
        empty.textContent = localizeUiText("Add a read-only folder first to link it here.");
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
function unlinkRelatedFolder(id) {
    for (const project of Object.values((state.config?.projects ?? {}))) {
        if (Array.isArray(project.relatedFolders) && project.relatedFolders.includes(id)) {
            project.relatedFolders = project.relatedFolders.filter((value) => value !== id);
            if (!project.relatedFolders.length)
                delete project.relatedFolders;
        }
    }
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
    if (kind === "fileRoot" && Object.values((state.config.projects ?? {})).some(p => p.relatedFolders?.includes(id)) && !window.confirm(localizeUiText("This also removes the related-folder links from your projects.")))
        return;
    if (kind === "project")
        delete state.config.projects[id];
    else {
        delete state.config.fileRoots[id];
        unlinkRelatedFolder(id);
    }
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
        if (related.length > 12 || related.some(id => !Object.hasOwn(state.config.fileRoots, id))) {
            setText("dialog-error", "Choose up to 12 existing read-only folders.");
            $("dialog-error").hidden = false;
            return;
        }
        state.config.projects[id] = { name, root, worktrees: $("root-worktrees").checked, ...(related.length ? { relatedFolders: related } : {}) };
    }
    else {
        if (state.config.fileRoots[id]?.root !== undefined && state.config.fileRoots[id].root !== root && Object.values((state.config.projects ?? {})).some(p => p.relatedFolders?.includes(id))) {
            if (!window.confirm(localizeUiText("Changing this folder path removes its existing project links. Relink it after saving the new folder.")))
                return;
            unlinkRelatedFolder(id);
        }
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
            if (state.update?.updateAvailable)
                showToast(`Equinox Local ${state.update.latestVersion} is available.`);
            else if (state.update?.lastError)
                showToast("Stable update check unavailable.");
            else
                showToast("Equinox Local is up to date.");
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
    const managedMain = state.update?.installationKind === "managed-source" || signedNativeMain;
    const canApplyMain = Boolean(managedMain && state.update?.main?.applyAvailable && !state.update?.main?.applyError);
    const canApplyStable = Boolean(!managedMain
        && state.update?.selfUpdateSupported
        && state.update?.updateAvailable === true
        && !state.update?.lastError);
    if (state.updateApplyBusy || state.updateBusy || (!factoryReady && !canApplyMain && !canApplyStable))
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
        else if (managedMain) {
            state.update = {
                ...(state.update || {}),
                main: {
                    ...(state.update?.main || {}),
                    applying: false,
                    restartScheduledFor: scheduled.targetSha || state.update?.main?.targetSha || null,
                },
            };
        }
        else {
            state.update = {
                ...(state.update || {}),
                applying: false,
                restartScheduledFor: scheduled.targetVersion || state.update?.latestVersion || null,
            };
        }
        if (state.health?.controlCenter)
            state.health.controlCenter.mutationCount += 1;
        renderUpdate();
        renderActivity();
        showToast(factoryMode ? "Factory update started. The application will close and reopen."
            : signedNativeMain
                ? "Update started. Equinox Local may restart."
                : managedMain
                    ? `Main ${shortUpdateSha(scheduled.targetSha) || "snapshot"} is prepared. Restarting safely…`
                    : `Equinox Local ${scheduled.targetVersion || "update"} is prepared. Restarting safely…`);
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
    if (state.agentControlBusy || !state.status?.server?.pid)
        return;
    clearError();
    const paused = state.status?.agentControl?.paused === true || state.status?.agentControl?.state === "PAUSED";
    state.agentControlBusy = true;
    renderAgentControl();
    try {
        const endpoint = paused ? "/api/v1/agent/resume" : "/api/v1/agent/pause";
        const response = await mutationJson(endpoint, "POST", {});
        state.status = {
            ...(state.status || {}),
            agentControl: response.agentControl || {},
        };
        showToast(paused ? "Agent resumed." : "Emergency Stop activated. Agent mutations are paused.");
        const refreshedStatus = await requestJson("/api/v1/status").catch(() => null);
        if (refreshedStatus?.status)
            state.status = refreshedStatus.status;
        const activity = await requestJson("/api/v1/activity").catch(() => null);
        if (activity?.events)
            state.activity = activity.events;
        const taskReadGeneration = state.taskReadGeneration;
        const tasks = await requestJson("/api/v1/tasks").catch(() => null);
        reconcileLiveTasks(tasks?.tasks, taskReadGeneration);
    }
    catch (error) {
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
    const managedChatLimit = Number(state.turnBudgetDraft.managedChatLimit ?? 3);
    const workerLimit = Number(state.turnBudgetDraft.workerLimit ?? 2);
    if (!Number.isInteger(workerLimit) || workerLimit < 1 || workerLimit > 8) {
        showError(new Error("Worker limit must be an integer between 1 and 8."));
        return false;
    }
    if (!Number.isInteger(managedChatLimit) || managedChatLimit < 1 || managedChatLimit > 12) {
        showError(new Error("Managed chat limit must be an integer between 1 and 12."));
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
        state.turnBudgetDraft = { enabled: response.turnBudget.enabled !== false, cutoffMinutes: response.turnBudget.cutoffMinutes, warningMinutes: response.turnBudget.warningMinutes, checkpointMinutes: response.turnBudget.checkpointMinutes, fallbackResetMinutes: response.turnBudget.fallbackResetMinutes, autoContinueMaxHops: response.turnBudget.autoContinueMaxHops, managedChatLimit: response.turnBudget.managedChatLimit ?? 3, workerLimit: response.turnBudget.workerLimit ?? 2 };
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
    for (const button of document.querySelectorAll(".nav-item")) {
        button.addEventListener("click", () => {
            if (button.closest("#settings-dialog"))
                $("settings-dialog").close();
            switchSection(button.id === "workspace-local" ? lastLocalSection : button.dataset.section, { remember: true });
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
    function renderChatIdentity(identity) {
        $("chat-agent-name").value = identity.name;
        const preview = $("chat-agent-preview");
        preview.textContent = identity.avatar ? "" : (identity.name.trim()[0] || "A").toUpperCase();
        preview.style.backgroundImage = identity.avatar ? "url(" + JSON.stringify(identity.avatar) + ")" : "";
        $("chat-agent-remove").disabled = !identity.avatar;
    }
    async function changeChatIdentity(action) {
        try {
            renderChatIdentity(await action());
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
            await window.equinoxShell?.requestEmbeddedChatMicrophone();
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
        $("connector-refresh-" + id).addEventListener("input", () => { $("connector-refresh-consent").checked = false; renderConnectorRefresh(); });
    $("connector-refresh-consent").addEventListener("change", renderConnectorRefresh);
    $("mcp-manager-refresh").addEventListener("click", () => void refreshMcpManager());
    $("mcp-manager-preview").addEventListener("click", () => void previewMcpPlugin());
    $("mcp-review-close").addEventListener("click", () => void dismissMcpReview());
    $("mcp-dismiss-pending").addEventListener("click", () => void dismissMcpReview());
    $("mcp-review-approve").addEventListener("click", () => void approveMcpPlugin());
    for (const id of ["mcp-review-label", "mcp-review-project", "mcp-review-auto"])
        $(id).addEventListener("input", () => { $("mcp-review-consent").checked = false; updateMcpReviewApproval(); });
    $("mcp-review-consent").addEventListener("change", updateMcpReviewApproval);
    $("skills-refresh").addEventListener("click", () => { skillsPreview = null; $("skills-content").textContent = ""; void refreshSkillsLibrary(); });
    $("skills-import").addEventListener("click", () => void importSkillFolder());
    $("skills-close").addEventListener("click", () => { skillsPreview = null; $("skills-content").textContent = ""; renderSkillsLibrary(); });
    $("skills-name").addEventListener("input", renderSkillsLibrary);
    $("skills-consent").addEventListener("change", renderSkillsLibrary);
    $("skills-copy").addEventListener("click", () => { if (skillsPreview && skillsPreviewMode === "read")
        void window.equinoxShell?.copyText(skillsPreview.content).then(() => showToast("Skill entry copied.")).catch(showError); });
    $("skills-approve").addEventListener("click", () => {
        if (!skillsPreview || skillsPreviewMode === "read" || !$("skills-consent").checked)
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
    $("task-history-details").addEventListener("toggle", () => { void refreshTaskHistory(); });
    $("task-history-refresh").addEventListener("click", () => { void refreshTaskHistory(); });
    $("usage-refresh").addEventListener("click", () => void refreshUsageDashboard());
    $("usage-window").addEventListener("change", () => { usageDashboardData = null; void refreshUsageDashboard(); });
    $("assistant-usage-open").addEventListener("click", () => switchSection("activity", { remember: true }));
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
        $(prefix + "-arm").addEventListener("click", () => void changeSteering(prefix, "arm"));
    }
    for (const action of ["request", "sleep", "acknowledge", "start"])
        $("task-admission-" + action).addEventListener("click", () => void changeAdmission(action));
    $("assistant-admission-review").addEventListener("click", () => $("assistant-task-open-record").click());
    $("task-schedule-save").addEventListener("click", () => void changeTaskSchedule("configure"));
    $("task-schedule-cancel").addEventListener("click", () => void changeTaskSchedule("cancel"));
    $("task-schedule-run").addEventListener("click", () => void changeTaskSchedule("run_now"));
    for (const action of ["configure", "pause", "resume", "stop", "accept", "manual"])
        $("task-goal-" + action).addEventListener("click", () => void changeGoal(action));
    $("task-goal-copy").addEventListener("click", copyGoalInstructions);
    $("assistant-reviewer-review").addEventListener("click", () => $("assistant-task-open-record").click());
    $("task-reviewer-refresh-profiles").addEventListener("click", () => void refreshReviewerProfiles());
    $("task-reviewer-start").addEventListener("click", () => void changeReviewer("start"));
    $("task-reviewer-stop").addEventListener("click", () => void changeReviewer("stop"));
    $("task-reviewer-dismiss").addEventListener("click", () => void changeReviewer("dismiss"));
    $("task-reviewer-record").addEventListener("click", () => void changeReviewer("disposition"));
    for (const id of ["task-reviewer-profile", "task-reviewer-model"])
        $(id).addEventListener("input", () => {
            $("task-reviewer-consent").checked = false;
            saveReviewerDraft();
            renderTasks();
        });
    $("task-reviewer-consent").addEventListener("change", () => renderTasks());
    $("assistant-goal-review").addEventListener("click", () => $("assistant-task-open-record").click());
    $("assistant-worker-review").addEventListener("click", () => $("assistant-task-open-record").click());
    $("task-worker-parent").addEventListener("click", () => void selectTask(currentTaskRecord()?.worker?.parentTaskId));
    $("task-worker-approve").addEventListener("click", () => void changeWorker("approve"));
    $("task-worker-send").addEventListener("click", () => void changeWorker("message"));
    $("task-worker-save-handoff").addEventListener("click", () => void changeWorker("handoff"));
    $("task-worker-dismiss-suggestion").addEventListener("click", () => void changeWorker("dismiss_suggestion"));
    $("task-worker-use-suggestion").addEventListener("click", () => {
        const task = currentTaskRecord(), suggestion = task?.worker?.suggestion;
        if (state.taskBusy || state.taskDraftDirty || suggestion?.status !== "pending" || task.admission?.status !== "admitted")
            return;
        const editor = $("task-worker-message");
        if (editor.value.trim() && editor.value !== suggestion.text && !window.confirm(localizeUiText("Replace the unsent worker message draft?")))
            return;
        editor.value = suggestion.text;
        editor.focus();
    });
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
setInterval(renderTurnBudgetLive, 1_000);
setInterval(() => { void refreshLiveState(); void refreshAssistantTaskPanel(); void refreshTerminalDock(); }, AUTO_REFRESH_LIVE_MS);
setInterval(() => { void refreshMediumState(); }, AUTO_REFRESH_MEDIUM_MS);
setInterval(() => { void refreshTelegramPairing(); }, 2_500);
setInterval(() => { void refreshSlowState(); }, AUTO_REFRESH_SLOW_MS);
void refreshAll({ initial: true });
