import { createNativeChatContinuity } from "./native-chat-continuity.js";
import { createAssistantProviderAdapter } from "./assistant-provider-adapter.js";
import { installContextMenu } from "./context-menu.js";
import { decorateNativeToolActivity } from "./native-tool-activity.js";
import { decorateNativeComposerEnhancements } from "./native-composer-enhancements.js";
import { readNativeModelSelection } from "./native-worker-model.js";
import { app, BrowserWindow, WebContentsView, dialog, nativeTheme, session, shell } from "electron";
import { open } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// Explicitly isolated remote browser. No privileged Equinox preload or IPC.
const CHATGPT = "https://chatgpt.com";
const HOSTS = new Set(["chatgpt.com", "auth.openai.com"]);
let googleNoticeOpen = false;
const SIGN_IN_URL = CHATGPT + "/auth/login";
/** Separate app-owned chrome, with a credential-free provider-only view.
 * The native header never displays OAuth parameters or trusts remote DOM text.
 * Both provider views use the same isolated partition; no browser cookies are
 * exported, imported or read by Equinox. */
function openProviderAuthentication(parent, isolated, language, onClose) {
    const tr = language === "tr";
    const popup = new BrowserWindow({
        parent, modal: false, show: false, width: 690, height: 760, minWidth: 420, minHeight: 480,
        fullscreenable: false, minimizable: false,
        title: tr ? "Equinox Local | ChatGPT girişi" : "Equinox Local | ChatGPT sign-in",
        backgroundColor: nativeTheme.shouldUseDarkColors ? "#161822" : "#f8faff",
        autoHideMenuBar: true,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, devTools: false, partition: "equinox-auth-chrome" },
    });
    // The app-owned auth header needs no privileged browser capabilities.
    const headerSession = popup.webContents.session;
    headerSession.setPermissionCheckHandler(() => false);
    headerSession.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
    headerSession.removeAllListeners("will-download");
    headerSession.on("will-download", event => event.preventDefault());
    popup.setMenuBarVisibility(false);
    const provider = new WebContentsView({ webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false,
            nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false, webviewTag: false, webSecurity: true, allowRunningInsecureContent: false, devTools: false } });
    const authContents = provider.webContents;
    installContextMenu(popup, authContents, () => language);
    const header = 90;
    let closed = false;
    let busy = false;
    let committedOrigin = "";
    let documentGeneration = 0;
    const loading = tr ? "OpenAI sayfası yükleniyor…" : "Loading OpenAI page…";
    const blocked = tr ? "Sayfa açılamadı. Pencereyi kapatıp yeniden dene." : "Page unavailable. Close this window and try again.";
    const updateHeader = (origin, message = "") => {
        if (closed || popup.isDestroyed())
            return;
        // Only the main-process committed HTTPS origin is shown, never query
        // strings, credentials or the page's own title. No misleading lock icon.
        const code = `document.getElementById('origin').textContent=${JSON.stringify(origin || message || loading)};document.getElementById('origin').dataset.verified=${JSON.stringify(origin ? "true" : "false")};`;
        void popup.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code }]).catch(() => { });
        popup.setTitle(origin ? `Equinox Local | ${origin}` : (tr ? "Equinox Local | ChatGPT girişi" : "Equinox Local | ChatGPT sign-in"));
    };
    const resize = () => {
        if (closed || popup.isDestroyed())
            return;
        const [width = 690, height = 760] = popup.getContentSize();
        provider.setBounds({ x: 0, y: header, width, height: Math.max(0, height - header) });
    };
    popup.on("resize", resize);
    popup.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    popup.webContents.on("will-navigate", event => event.preventDefault());
    const navigateAllowed = (url) => {
        if (admitted(url))
            return true;
        if (isEmbeddedGoogleAuth(url))
            warnGoogleRestriction(popup, language);
        return false;
    };
    authContents.setWindowOpenHandler(({ url }) => {
        if (navigateAllowed(url))
            void authContents.loadURL(url).catch(() => { });
        return { action: "deny" };
    });
    authContents.on("will-navigate", event => { if (!navigateAllowed(event.url))
        event.preventDefault(); });
    authContents.on("will-redirect", event => { if (!navigateAllowed(event.url))
        event.preventDefault(); });
    authContents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
        if (isMainFrame && !isSameDocument) {
            documentGeneration++;
            committedOrigin = "";
            updateHeader("");
        }
    });
    const commit = (url) => {
        committedOrigin = admitted(url) ? new URL(url).origin : "";
        updateHeader(committedOrigin);
    };
    authContents.on("did-navigate", (_event, url) => commit(url));
    authContents.on("did-navigate-in-page", (_event, url, isMainFrame) => { if (isMainFrame)
        commit(url); });
    authContents.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => {
        if (isMainFrame && code !== -3) {
            committedOrigin = "";
            updateHeader("", blocked);
        }
    });
    // A return to the genuine signed-in workspace is a positive success signal;
    // absence of a guest form alone does not prove authentication.
    const inspect = async () => {
        if (busy || closed || authContents.isDestroyed() || committedOrigin !== CHATGPT)
            return;
        const url = authContents.getURL();
        if (!isChatGPTOrigin(url) || /^\/auth(?:\/|$)/u.test(new URL(url).pathname))
            return;
        const generation = documentGeneration;
        busy = true;
        try {
            const ready = await authContents.executeJavaScriptInIsolatedWorld(1002, [{ code: `Boolean(document.querySelector('#app-shell-sidebar') && document.querySelector('form[data-chatgpt-composer]:not([data-logged-out])') && !document.querySelector('form[data-logged-out]'))` }]);
            if (ready === true && !closed && !authContents.isDestroyed() && generation === documentGeneration && authContents.getURL() === url)
                popup.close();
        }
        catch { /* document may be navigating */ }
        finally {
            busy = false;
        }
    };
    const timer = setInterval(() => { void inspect(); }, 350);
    timer.unref();
    authContents.on("did-finish-load", () => { void inspect(); });
    popup.once("closed", () => {
        closed = true;
        clearInterval(timer);
        if (!authContents.isDestroyed())
            authContents.close();
        onClose();
    });
    // Static trusted chrome. Provider web contents never share its renderer,
    // do not overlap its bounds, and cannot navigate or draw inside it.
    const html = `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
  :root{color-scheme:light dark;--bg:#f1f4fa;--surface:#fff;--text:#181a29;--muted:#61677b;--border:#e2e6ef;--accent:#6546b5}@media(prefers-color-scheme:dark){:root{--bg:#20222e;--surface:#161822;--text:#f0f1f7;--muted:#a7aabd;--border:#393c4a;--accent:#b6a6ff}}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:13px system-ui,sans-serif;padding:9px 16px;border-bottom:1px solid var(--border);height:90px;overflow:hidden}.label{font-size:11px;font-weight:650;letter-spacing:.06em;color:var(--accent);margin-bottom:5px}.address{background:var(--surface);border:1px solid var(--border);border-radius:7px;padding:7px 10px;font:600 13px ui-monospace,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.note{color:var(--muted);font-size:11px;margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}</style><body><div class="label">${tr ? "EQUINOX • GİRİŞ" : "EQUINOX • AUTHENTICATION"}</div><div class="address" id="origin">${loading}</div><div class="note">${tr ? "Adres uygulama tarafından gösterilir. Giriş formu OpenAI'ye aittir." : "Address shown by Equinox. The sign-in form belongs to OpenAI."}</div></body></html>`;
    void popup.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html)).then(() => {
        if (closed || popup.isDestroyed() || authContents.isDestroyed())
            return;
        popup.contentView.addChildView(provider);
        resize();
        popup.show();
        void authContents.loadURL(SIGN_IN_URL).catch(() => { if (!closed)
            updateHeader("", blocked); });
    }).catch(() => { if (!popup.isDestroyed())
        popup.close(); });
    return popup;
}
function isEmbeddedGoogleAuth(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" && url.hostname === "accounts.google.com";
    }
    catch {
        return false;
    }
}
function warnGoogleRestriction(win, language) {
    if (googleNoticeOpen || win.isDestroyed())
        return;
    googleNoticeOpen = true;
    void dialog.showMessageBox(win, {
        type: "info",
        title: language === "tr" ? "Google ile giriş burada desteklenmiyor" : "Google sign-in is unavailable here",
        message: language === "tr"
            ? "Google hesabıyla giriş bu gömülü pencerede desteklenmiyor."
            : "Google sign-in is not supported inside this embedded window.",
        detail: language === "tr"
            ? "Google, uygulama içindeki gömülü tarayıcılarda OAuth girişine izin vermiyor. Chat görünümü Chrome'dan ayrı bir oturum kullanır. ChatGPT hesabın doğrudan e-posta girişini destekliyorsa o yöntemi deneyebilirsin."
            : "Google disallows OAuth authorization in embedded browsers. This Chat view uses an isolated session, so signing in through Chrome will not sign in here automatically. If your ChatGPT account supports direct email sign-in, use that method instead.",
        buttons: ["OK"],
        defaultId: 0,
        noLink: true,
    }).catch(() => { }).finally(() => { googleNoticeOpen = false; });
}
function isChatGPTOrigin(value) {
    try {
        return new URL(value).origin === CHATGPT;
    }
    catch {
        return false;
    }
}
function admitted(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password &&
            !url.port && HOSTS.has(url.hostname);
    }
    catch {
        return false;
    }
}
// Only open real web URLs from provider links. The remote page cannot ask the
// host to open local files, custom URI schemes or loopback services.
function permittedExternalLink(value) {
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || url.username || url.password || url.port)
            return null;
        const host = url.hostname.toLowerCase().replace(/\.$/u, "");
        if (host === "localhost" || host.endsWith(".localhost") || host.startsWith("127.") || host === "0.0.0.0" || host === "[::1]")
            return null;
        if (!url.hostname.includes("."))
            return null;
        return url.href;
    }
    catch {
        return null;
    }
}
// Appearance only. These selectors use observed provider layout attributes and
// semantic class names; no provider action is replaced or programmatically invoked.
// The genuine Work landing can deliberately omit the Chat transcript/home
// markers. Its recognized app shell and Composer mode still share our chrome.
const WORKSPACE_ROOT = 'html:root:is([data-equinox-sign-in-required],[data-equinox-surface],[data-equinox-workspace]:where(:has([data-app-shell-frame] #app-shell-sidebar [data-sidebar-navigation-root])))';
const STYLE = String.raw `
${WORKSPACE_ROOT} {
  --eq-canvas: #f8faff;
  --eq-sidebar: #f1f4fa;
  --eq-chrome: var(--eq-canvas);
  --eq-paper: #ffffff;
  --eq-editor: #ffffff;
  --eq-border: #e2e6ef;
  --eq-text: #181a29;
  --eq-secondary: #4d536a;
  --eq-muted: #61677b;
  --eq-accent: oklch(from var(--eq-sign-in-accent, var(--eq-user-accent, #8b6cf0)) clamp(.32, l, .48) calc(c * .85) h);
  --eq-send: oklch(from var(--eq-sign-in-accent, var(--eq-user-accent, #8b6cf0)) clamp(.32, l, .49) calc(c * .85) h);
  --eq-active: color-mix(in srgb, var(--eq-accent) 10%, var(--eq-sidebar));
  --eq-bubble: color-mix(in srgb, var(--eq-accent) 7%, var(--eq-canvas));
  --eq-bubble-text: var(--eq-text);
  /* Match the native Control Center workspace sidebar. */
  --eq-sidebar-width: 256px;
  --eq-home-width: 42rem;
  --eq-editor-shadow: 0 2px 5px #19264a09, 0 12px 30px #19264a08;
  --color-surface: var(--eq-canvas) !important;
  --color-surface-secondary: var(--eq-canvas) !important;
  --color-surface-tertiary: var(--eq-sidebar) !important;
  --color-surface-canvas: var(--eq-sidebar) !important;
  --color-surface-elevated: var(--eq-paper) !important;
  --color-surface-elevated-secondary: var(--eq-paper) !important;
  --color-surface-card: var(--eq-paper) !important;
  --color-border: var(--eq-border) !important;
  --color-border-subtle: color-mix(in srgb, var(--eq-border) 65%, transparent) !important;
  --color-text: var(--eq-text) !important;
  --color-text-emphasis: var(--eq-text) !important;
  --color-text-secondary: var(--eq-secondary) !important;
  --color-text-tertiary: var(--eq-muted) !important;
  --color-background-user-message: var(--eq-bubble) !important;
  --color-text-user-message: var(--eq-bubble-text) !important;
  --color-background-composer-surface: var(--eq-editor) !important;
  --color-background-composer-primary: var(--eq-send) !important;
  --color-text-composer-primary: #fff !important;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  ${WORKSPACE_ROOT} {
    --eq-canvas: #161822;
    --eq-sidebar: #1b1d29;
    --eq-chrome: #161822;
    --eq-paper: #1e2130;
    --eq-editor: #212435;
    --eq-border: #2c3041;
    --eq-text: #eeeff8;
    --eq-secondary: #bdc3d8;
    --eq-muted: #a1a9c1;
    --eq-accent: oklch(from var(--eq-sign-in-accent, var(--eq-user-accent, #8b6cf0)) clamp(.73, l, .84) calc(c * .8) h);
    --eq-active: color-mix(in srgb, var(--eq-accent) 12%, var(--eq-sidebar));
    --eq-bubble: color-mix(in srgb, var(--eq-accent) 9%, var(--eq-paper));
    --eq-editor-shadow: 0 2px 7px #0b0c1455;
    color-scheme: dark;
  }
}
${WORKSPACE_ROOT} body { background: var(--eq-canvas) !important; color: var(--eq-text); }
${WORKSPACE_ROOT} ::selection { background: color-mix(in srgb, var(--eq-accent) 25%, transparent); }
${WORKSPACE_ROOT} :focus-visible { outline-color: var(--eq-accent); }
/* A positively identified guest composer is not an Equinox workspace.
   Keep the provider's authentication document untouched; the only exposed
   guest action is a real navigation to ChatGPT's sign-in flow. */
html:root[data-equinox-sign-in-required] body > :not([data-equinox-sign-in]) { display: none !important; }
html:root[data-equinox-sign-in-required] body {
  margin: 0 !important;
  padding: 0 !important;
  min-height: 100vh;
  overflow: auto !important;
  background: var(--eq-canvas) !important;
}
[data-equinox-sign-in] {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  display: grid;
  place-items: center;
  overflow: auto;
  padding: 28px;
  background: var(--eq-canvas);
  color: var(--eq-text);
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
  box-sizing: border-box;
  text-align: center;
  isolation: isolate;
}
[data-equinox-sign-in] .eq-sign-in-card {
  width: min(100%, 420px);
  display: grid;
  justify-items: center;
  gap: 20px;
  padding: 36px 30px;
  box-sizing: border-box;
}
[data-equinox-sign-in] .eq-sign-in-mark {
  width: 76px;
  height: 76px;
  display: grid;
  place-items: center;
  color: var(--eq-accent);
  background: var(--eq-active);
  border: 1px solid var(--eq-border);
  border-radius: 21px;
  box-shadow: var(--eq-editor-shadow);
}
[data-equinox-sign-in] .eq-sign-in-mark svg { width: 40px; height: 40px; }
[data-equinox-sign-in] .eq-sign-in-label {
  color: var(--eq-accent);
  font-size: 12px;
  font-weight: 650;
  letter-spacing: .085em;
  text-transform: uppercase;
}
[data-equinox-sign-in] .eq-sign-in-heading {
  font: 650 clamp(27px, 4vw, 38px)/1.1 ui-sans-serif, system-ui, sans-serif;
  letter-spacing: -.035em;
  margin: -7px 0 0;
  color: var(--eq-text);
}
[data-equinox-sign-in] .eq-sign-in-description {
  color: var(--eq-secondary);
  font-size: 15px;
  line-height: 1.65;
  margin: -8px 0 2px;
  max-width: 350px;
}
[data-equinox-sign-in] .eq-sign-in-action {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 48px;
  width: 100%;
  padding: 12px 18px;
  border-radius: 10px;
  background: var(--eq-send);
  color: #fff !important;
  font-size: 14px;
  font-weight: 650;
  text-decoration: none !important;
  box-sizing: border-box;
  box-shadow: var(--eq-editor-shadow);
}
[data-equinox-sign-in] .eq-sign-in-action:hover { filter: brightness(1.09); }
[data-equinox-sign-in] .eq-sign-in-action:focus-visible { outline: 2px solid var(--eq-accent); outline-offset: 4px; }
[data-equinox-sign-in] .eq-sign-in-note {
  font-size: 12px;
  line-height: 1.55;
  color: var(--eq-muted);
  margin: -5px 0 0;
}
@media (max-height: 430px) {
  [data-equinox-sign-in] .eq-sign-in-card { gap: 13px; padding-block: 10px; }
  [data-equinox-sign-in] .eq-sign-in-mark { width: 56px; height: 56px; }
}

/* Keep the real search, account, projects, history, and feature actions.
   The provider's own collapse and narrow-window layout still decide visibility. */
${WORKSPACE_ROOT} aside[data-app-shell-left-panel-appearance] {
  background: var(--eq-sidebar) !important;
  border-inline-end: 0 !important;
}
${WORKSPACE_ROOT} #app-shell-sidebar,
${WORKSPACE_ROOT} #app-shell-sidebar > .bg-surface { background: var(--eq-sidebar) !important; }
@media (min-width: 769px) {
  ${WORKSPACE_ROOT} [data-app-shell-frame][data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="false"] {
    --app-shell-left-panel-width: var(--eq-sidebar-width) !important;
  }
  ${WORKSPACE_ROOT} [data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="false"] aside[data-app-shell-left-panel-appearance] > div:first-child {
    width: var(--eq-sidebar-width) !important;
    min-width: var(--eq-sidebar-width) !important;
    max-width: 100% !important;
  }
}
${WORKSPACE_ROOT} #app-shell-sidebar :is(button,a)[aria-current="page"],
${WORKSPACE_ROOT} #app-shell-sidebar :is(button,a)[data-selected] {
  background-color: var(--eq-active) !important;
}
${WORKSPACE_ROOT} #app-shell-sidebar :is(button,a) { border-radius: 7px; }
/* Accounts with the provider's feature rail get the same single Equinox rail
   beside a conversation sidebar. Reflow the genuine feature buttons and the
   account controls inside the expanded sidebar. Collapsed and narrow-window layouts and
   any unrecognized provider structure keep the original provider layout. */
@media (min-width: 769px) {
  ${WORKSPACE_ROOT} [data-app-shell-frame][data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation) {
    --app-shell-left-panel-width: var(--eq-sidebar-width) !important;
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar > div:has(> nav[data-app-navigation-rail]):has(> .sidebar-navigation) {
    position: relative;
    flex-direction: column !important;
    padding-bottom: 42px;
    min-height: 0;
    background: var(--eq-sidebar);
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar > div > nav[data-app-navigation-rail] {
    flex: 0 0 auto !important;
    width: 100% !important;
    min-width: 0;
    position: static !important;
    padding: 5px 10px !important;
    border-bottom: 0;
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar nav[data-app-navigation-rail] > :is([data-appearance="plain"],div:has([data-sidebar-destination="builtin:home"])) {
    flex: 0 0 auto !important;
    flex-direction: row !important;
    flex-wrap: wrap;
    align-items: center !important;
    justify-content: flex-start !important;
    gap: 3px !important;
    margin: 0 !important;
    width: 100%;
    overflow: visible !important;
    mask-image: none !important;
    padding: 0 !important;
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar nav[data-app-navigation-rail] > :is([data-appearance="plain"],div:has([data-sidebar-destination="builtin:home"])) > div:not([data-appearance]) { width: auto !important; }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar nav[data-app-navigation-rail] > :is([data-appearance="plain"],div:has([data-sidebar-destination="builtin:home"])) > :is([data-appearance="plain"],div:has(> [data-sidebar-destination])) {
    flex-direction: row !important;
    flex-wrap: wrap;
    gap: 3px !important;
    width: auto !important;
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar nav[data-app-navigation-rail] button {
    width: 30px !important;
    height: 32px !important;
    flex: 0 0 30px !important;
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar nav[data-app-navigation-rail] > :is([data-appearance="plain"],div:has([data-sidebar-destination="builtin:home"])) > div.border-t {
    width: 1px !important;
    height: 18px;
    margin: 0 1px !important;
    border-top: 0;
    border-inline-start: 1px solid var(--eq-border);
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar nav[data-app-navigation-rail] > div:last-child {
    position: absolute !important;
    inset-inline: 0;
    bottom: 0;
    width: auto !important;
    padding: 4px 10px;
    height: 42px;
    border-top: 1px solid var(--eq-border);
    background: var(--eq-sidebar);
    z-index: 2;
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar nav[data-app-navigation-rail] > div:last-child > div {
    flex-direction: row !important;
    justify-content: space-between;
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar nav[data-app-navigation-rail] > div:last-child > div > div { width: auto !important; }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar > div > .sidebar-navigation {
    border-radius: 0 !important;
    background: var(--eq-sidebar) !important;
  }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) aside[data-app-shell-left-panel-appearance] > div:first-child { width: var(--eq-sidebar-width) !important; min-width: var(--eq-sidebar-width) !important; max-width: 100% !important; }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) #app-shell-sidebar { width: 100% !important; min-width: 0 !important; max-width: 100% !important; }
  ${WORKSPACE_ROOT} :where([data-app-shell-sidebar-open="true"][data-app-shell-feature-navigation="true"]:has(#app-shell-sidebar > div > nav[data-app-navigation-rail]):has(#app-shell-sidebar > div > .sidebar-navigation)) aside[data-app-shell-left-panel-appearance] > div:first-child > div:has(> #app-shell-sidebar) { width: 100% !important; min-width: 0 !important; max-width: 100% !important; }
}
/* Task-oriented workspace, not a second renderer of the provider conversation.
   The actual conversation tree, menus, streaming and message actions stay intact.
   The native application header above this view owns the Equinox branding. */
${WORKSPACE_ROOT} [data-app-shell-main-surface] {
  --thread-content-max-width: 48rem !important;
  --thread-content-compact-max-width: 48rem !important;
  --thread-content-expanded-max-width: 52rem !important;
  background: var(--eq-canvas) !important;
}
${WORKSPACE_ROOT} [data-app-shell-titlebar] {
  background: var(--eq-chrome);
  border-block-end: 0 !important;
}
/* The genuine home mode control belongs to the main reader, not its center
   or the conversation sidebar. Keep the provider's own checked states. */
${WORKSPACE_ROOT} [aria-label="Composer mode"] {
  position: fixed !important;
  inset-inline-start: max(58px, calc(var(--app-shell-left-panel-width, 0px) + 16px)) !important;
  inset-inline-end: auto !important;
  inset-block-start: 10px !important;
  inset-block-end: auto !important;
  width: max-content !important;
  min-width: 0 !important;
  height: 32px !important;
  transform: none !important;
  pointer-events: auto;
  z-index: 31;
}
${WORKSPACE_ROOT} [aria-label="Composer mode"] :is(button,[role="checkbox"],[role="radio"]) {
  width: auto !important;
  min-width: 0 !important;
  min-height: 28px !important;
  height: 30px !important;
  padding: 0 13px !important;
  font-size: 13px !important;
  flex: 0 0 auto !important;
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation {
  --height-token-row: 30px;
  --height-token-nav-row: 30px;
  background: var(--eq-sidebar) !important;
  font-size: 14px;
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation nav {
  padding-inline: 10px;
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation a[href="/"] > span {
  position: relative;
  font-size: 0 !important;
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation a[href="/"] > span > span:has(> svg):not(:has(button,a,input)) {
  position: absolute !important;
  width: 1px !important;
  height: 1px !important;
  overflow: hidden !important;
  clip-path: inset(50%) !important;
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation a[href="/"] > span::after {
  content: "Conversations";
  font-size: 14px;
  letter-spacing: -.02em;
  font-weight: 670;
}
${WORKSPACE_ROOT}:lang(tr) #app-shell-sidebar .sidebar-navigation a[href="/"] > span::after {
  content: "Sohbetler";
}
/* The provider uses outer interactive rows plus nested title links.
   Apply typography at the same level for conversations and projects;
   never add padding to a nested conversation link. */
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation :is(.sidebar-item,[data-thread-title-trigger],[data-thread-title],a[href*="/c/"],a[href*="/g/"]) {
  font-size: 14px !important;
  line-height: 20px !important;
  letter-spacing: normal;
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation :is(.sidebar-item,[data-thread-title-trigger],a[href*="/g/"]) :is([class~="text-base"],[class~="text-sm"],[data-marquee-content]) {
  font-size: inherit !important;
  line-height: inherit;
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation [data-thread-title-trigger] a[href*="/c/"] {
  padding-inline: 0 !important;
  min-height: 0;
  align-items: center;
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation [data-sidebar-archive-chatgpt-id] {
  min-height: 32px;
}
html:root[data-equinox-surface] :is([data-markdown-text-style="assistant-message"],[data-virtualized-turn-content] .markdown) {
  font-size: 15px;
  line-height: 1.7;
}
/* Keep the provider's genuine per-turn activity disclosure compact.
   The inline MCP App renders only data from its originating real tool call. */
html:root[data-equinox-surface] button[data-turn-disclosure-button] {
  min-height: 28px;
  padding: 3px 8px !important;
  border: 1px solid var(--eq-border) !important;
  border-radius: 6px !important;
  background: var(--eq-paper) !important;
  color: var(--eq-secondary) !important;
  font-size: 12px !important;
}
html:root[data-equinox-surface] button[data-turn-disclosure-button]:hover {
  background: var(--eq-active) !important;
}
html:root[data-equinox-surface] [class~="-ms-2"][class~="ps-2"] > [data-spacing="activity"] {
  border-inline-start: 2px solid var(--eq-border);
  padding-inline-start: 10px;
}
html:root[data-equinox-surface] [data-spacing="activity"] [class~="group/activity-header"] {
  gap: 6px;
}
html:root[data-equinox-surface] [data-spacing="activity"] [class~="group/activity-header"] [class~="text-size-chat"] {
  font-size: 13px;
}
html:root[data-equinox-surface] [data-markdown-text-style="assistant-message"] [data-code-block="true"] {
  background: var(--eq-paper) !important;
  border: 1px solid var(--eq-border) !important;
  border-radius: 9px !important;
}
html:root[data-equinox-surface] [data-markdown-text-style="assistant-message"] [data-code-block="true"] pre {
  font-size: 13px;
  line-height: 1.65;
}
html:root[data-equinox-surface] [data-markdown-text-style="assistant-message"] table {
  font-size: 13px;
  line-height: 1.5;
}
html:root[data-equinox-surface] [data-user-message-bubble="true"] {
  font-size: 15px;
  line-height: 1.65;
}
html:root[data-equinox-surface] [data-virtualized-turn-content] .markdown :is(pre,table) {
  border-radius: 7px;
  border-color: var(--eq-border);
}
html:root[data-equinox-surface] [data-virtualized-turn-content] .markdown pre {
  border: 1px solid var(--eq-border);
  background: var(--eq-paper);
}
/* Before identity decoration completes, a provider-owned user bubble
   still has the quiet V2 surface rather than the retired left accent stripe. */
html:root[data-equinox-surface] .bg-user-message.text-user-message {
  background: var(--eq-bubble) !important;
  color: var(--eq-bubble-text) !important;
  border: 1px solid var(--eq-border);
  border-radius: 12px !important;
  padding: 12px 16px !important;
  max-width: min(100%, 34rem) !important;
  box-shadow: none !important;
}
/* The provider may align the user turn to the opposite edge. Align its real
   message container to the task column, without moving any React-owned nodes. */
html:root[data-equinox-surface] :is([data-virtualized-turn-content], [class~="group/user-message"]) :is(div,section):has(> .bg-user-message.text-user-message),
html:root[data-equinox-surface] [class~="group/user-message"]:has(> [data-user-message-bubble="true"]) {
  justify-content: flex-end !important;
  align-items: flex-end !important;
}
html:root[data-equinox-surface] [data-message-author-role="user"] {
  align-self: stretch !important;
  max-width: 100% !important;
}
html:root[data-equinox-surface] [data-message-author-role="user"] :is(div,section):has(> .bg-user-message.text-user-message) {
  justify-content: flex-end !important;
  align-items: flex-end !important;
}
/* The same native input, attachment and action controls stay mounted. A
   two-row editor matches the Codex reference in both new and ongoing chats.
   Recent provider rollouts use hashed CSS modules; match the semantic body
   and the direct footer child containing its real editable input instead. */
html:root[data-equinox-surface] form[data-chatgpt-composer] [data-composer-body]:has([data-composer-footer-responsive][data-composer-rows="responsive"]) {
  height: auto !important;
}
html:root[data-equinox-surface] form[data-chatgpt-composer] [data-composer-footer-responsive][data-composer-rows="responsive"] {
  display: grid !important;
  grid-template-columns: minmax(0, 1fr) auto !important;
  grid-template-rows: minmax(47px, auto) auto !important;
  align-items: center;
  gap: 2px 8px !important;
  padding: 9px 10px !important;
  height: auto !important;
}
html:root[data-equinox-surface] [data-composer-footer-responsive][data-composer-rows="responsive"] > :is([class*="FooterInput-"], [data-composer-input], :has([data-composer-input])) {
  grid-column: 1 / -1 !important;
  grid-row: 1 !important;
  align-self: stretch;
  min-width: 0;
  padding: 5px 8px;
}
html:root[data-equinox-surface] [data-composer-footer-responsive][data-composer-rows="responsive"] > [data-composer-leading-controls] {
  grid-column: 1 !important;
  grid-row: 2 !important;
  justify-self: start;
}
html:root[data-equinox-surface] [data-composer-footer-responsive][data-composer-rows="responsive"] > [data-composer-trailing-controls] {
  grid-column: 2 !important;
  grid-row: 2 !important;
  justify-self: end;
  background: transparent !important;
}
html:root[data-equinox-surface] [data-composer-footer-responsive][data-composer-rows="responsive"] > [data-composer-expansion-control] {
  grid-column: 2 !important;
  grid-row: 1 !important;
  align-self: start;
  justify-self: end;
}
html:root[data-equinox-surface] [data-composer-footer-responsive][data-composer-rows="responsive"] .ProseMirror {
  min-height: 40px;
}
/* Keep the ongoing composer compact while preserving native attachment,
   expansion and textarea growth. Inline runs stay inside agent messages. */
html:root[data-equinox-surface] form[data-chatgpt-composer]:not([data-composer-placement="home"]) [data-composer-footer-responsive][data-composer-rows="responsive"] {
  grid-template-rows: minmax(36px, auto) auto !important;
  padding-block: 6px !important;
}
html:root[data-equinox-surface] form[data-chatgpt-composer]:not([data-composer-placement="home"]) [data-composer-footer-responsive][data-composer-rows="responsive"] .ProseMirror {
  min-height: 32px;
}
@media (max-height: 520px) {
  html:root[data-equinox-surface] form[data-chatgpt-composer] [data-composer-footer-responsive][data-composer-rows="responsive"] {
    grid-template-rows: minmax(36px, auto) auto !important;
  }
  html:root[data-equinox-surface] form[data-chatgpt-composer] [data-composer-footer-responsive][data-composer-rows="responsive"] .ProseMirror {
    min-height: 32px;
  }
}
html:root[data-equinox-surface] .thread-scroll-container {
  scroll-padding-top: max(12px, var(--app-shell-titlebar-height, 44px));
}
/* The native effort trigger remains intact. The separate model button opens
   the provider's own model catalog and reflects its committed selection. */
html:root[data-equinox-surface] form[data-chatgpt-composer] [data-composer-markdown] p[data-empty-paragraph="true"][data-placeholder]::before {
  content: "Describe a task or ask a question..." !important;
  color: var(--eq-muted) !important;
}
html:root[data-equinox-surface]:lang(tr) form[data-chatgpt-composer] [data-composer-markdown] p[data-empty-paragraph="true"][data-placeholder]::before {
  content: "Bir görev tarif et veya soru sor..." !important;
}
/* The form and heading stay in the provider's own layout. These treatments are
   applied only to a recognized, empty home region. */
html:root[data-equinox-surface="home"] [data-equinox-greeting] {
  position: relative;
  isolation: isolate;
  display: grid !important;
  width: min(100%, var(--eq-home-width));
  grid-template-columns: max-content minmax(0, 1fr);
  align-items: center;
  justify-items: start;
  gap: clamp(16px, 3vw, 30px);
  min-height: 136px;
  padding: 10px 0 !important;
  text-align: start;
}
html:root[data-equinox-surface="home"] [data-equinox-greeting] > div {
  position: absolute !important;
  width: 1px !important;
  height: 1px !important;
  overflow: hidden !important;
  clip-path: inset(50%) !important;
}
html:root[data-equinox-surface="home"] [data-equinox-greeting]::before {
  content: attr(data-equinox-initial);
  display: grid;
  place-items: center;
  z-index: 1;
  width: 112px;
  height: 112px;
  border: 1px solid var(--eq-border);
  border-radius: 50%;
  color: var(--eq-accent);
  background: var(--eq-active) var(--eq-agent-avatar, none) center / cover no-repeat;
  font-size: 38px;
  font-weight: 580;
}
html:root[data-equinox-surface="home"][data-equinox-agent-photo="true"] [data-equinox-greeting]::before { color: transparent; }
html:root[data-equinox-surface="home"] [data-equinox-greeting]::after {
  content: attr(data-equinox-greeting);
  z-index: 1;
  color: var(--eq-text);
  font-size: clamp(34px, 4.1vw, 62px);
  line-height: 1.04;
  letter-spacing: -.054em;
  font-weight: 630;
}
html:root[data-equinox-surface="home"] [data-equinox-greeting-heading] {
  row-gap: 0;
}
html:root[data-equinox-surface="home"] [data-equinox-greeting-heading],
html:root[data-equinox-surface="home"] [data-equinox-greeting-heading] > * {
  font-size: 0 !important;
  line-height: 0 !important;
}
html:root[data-equinox-surface="home"] [data-equinox-greeting-heading]::before {
  grid-column: 1;
  grid-row: 1;
  line-height: 1;
}
html:root[data-equinox-surface="home"] [data-equinox-greeting-heading]::after {
  grid-column: 2;
  grid-row: 1;
}
html:root[data-equinox-surface="home"][data-equinox-home-style="type"] [data-equinox-greeting] {
  grid-template-columns: minmax(0, 1fr) max-content;
  min-height: 112px;
}
html:root[data-equinox-surface="home"][data-equinox-home-style="type"] [data-equinox-greeting]::before {
  grid-column: 2;
  grid-row: 1;
  width: 54px;
  height: 54px;
  border-radius: 15px;
  font-size: 23px;
}
html:root[data-equinox-surface="home"][data-equinox-home-style="type"] [data-equinox-greeting]::after {
  grid-column: 1;
  grid-row: 1;
  padding-inline-start: 20px;
  font-family: ui-serif, Georgia, serif;
  font-weight: 500;
}
html:root[data-equinox-surface="home"][data-equinox-home-style="type"] [data-equinox-home] { position: relative; }
html:root[data-equinox-surface="home"][data-equinox-home-style="type"] [data-equinox-home]::before {
  content: "";
  position: absolute;
  inset-inline-start: 0;
  inset-block-start: 50%;
  width: 5px;
  height: 68px;
  transform: translateY(-50%);
  background: repeating-linear-gradient(to bottom, var(--eq-accent) 0 8px, transparent 8px 12px);
  pointer-events: none;
}
@media (max-width: 1020px), (max-height: 640px) {
  html:root[data-equinox-surface="home"] [data-equinox-greeting] { min-height: 82px; }
  html:root[data-equinox-surface="home"] [data-equinox-greeting]::before { width: 64px; height: 64px; font-size: 26px; }
  html:root[data-equinox-surface="home"] [data-equinox-greeting]::after { font-size: clamp(25px, 3.5vw, 42px); }
}
/* The existing turn wrappers carry the original provider messages and activity. */
html:root[data-equinox-surface="thread"] {
  --eq-avatar-size: 42px;
  --eq-author-offset: 56px;
}
html:root[data-equinox-surface="thread"] [data-equinox-role] {
  position: relative;
  box-sizing: border-box;
  min-width: 0;
  margin-block: 4px 8px;
  padding-block-start: 32px !important;
  width: 100%;
  max-width: 100%;
}
html:root[data-equinox-surface="thread"] [data-equinox-role]::before {
  content: attr(data-equinox-initial);
  position: absolute;
  inset-inline-start: 0;
  top: 0;
  display: grid;
  place-items: center;
  width: var(--eq-avatar-size);
  height: var(--eq-avatar-size);
  border: 1px solid var(--eq-border);
  color: var(--eq-secondary);
  font-size: 17px;
  font-weight: 650;
  border-radius: 50%;
  background: var(--eq-active) center / cover no-repeat;
}
html:root[data-equinox-surface="thread"] [data-equinox-role]::after {
  content: attr(data-equinox-author);
  position: absolute;
  inset-inline-start: var(--eq-author-offset);
  top: 3px;
  font-size: 15px;
  line-height: 22px;
  font-weight: 660;
  letter-spacing: -.01em;
  color: var(--eq-secondary);
}
html:root[data-equinox-surface="thread"] [data-equinox-role="user"] {
  padding-inline-start: 0 !important;
  padding-inline-end: var(--eq-author-offset) !important;
  display: flex;
  flex-direction: column;
  align-items: flex-end !important;
  text-align: start;
}
html:root[data-equinox-surface="thread"] [data-equinox-role="user"]::before {
  inset-inline-start: auto;
  inset-inline-end: 0;
  background-image: var(--eq-human-avatar, none);
}
html:root[data-equinox-surface="thread"] [data-equinox-role="user"]::after {
  inset-inline-start: auto;
  inset-inline-end: var(--eq-author-offset);
  text-align: right;
  color: var(--eq-accent);
}
html:root[data-equinox-surface="thread"] [data-equinox-role="user"] [class~="group/user-message"] {
  align-items: flex-end !important;
  justify-content: flex-end !important;
  width: 100%;
}
html:root[data-equinox-surface="thread"] [data-equinox-role="user"] :is([data-user-message-bubble="true"],.bg-user-message.text-user-message) {
  width: fit-content !important;
  max-width: min(34rem, 100%) !important;
  min-width: 0;
  margin-inline-start: auto !important;
  padding: 12px 15px !important;
  border: 1px solid color-mix(in srgb, var(--eq-accent) 12%, var(--eq-border)) !important;
  border-radius: 15px 6px 15px 15px !important;
  background: var(--eq-bubble) !important;
  color: var(--eq-bubble-text) !important;
  text-align: start !important;
  line-height: 1.58;
  box-shadow: none;
}
html:root[data-equinox-surface="thread"] [data-equinox-role="assistant"] {
  padding-inline-start: var(--eq-author-offset) !important;
  padding-inline-end: 0 !important;
}
html:root[data-equinox-surface="thread"] [data-equinox-role="assistant"]::before {
  inset-inline-start: 0;
  background-image: var(--eq-agent-avatar, none);
}
html:root[data-equinox-surface="thread"][data-equinox-agent-photo="true"] [data-equinox-role="assistant"]::before,
html:root[data-equinox-surface="thread"][data-equinox-human-photo="true"] [data-equinox-role="user"]::before { color: transparent; }

html:root[data-equinox-surface="thread"] [data-equinox-role="assistant"]::after {
  inset-inline-start: var(--eq-author-offset);
  color: var(--eq-text);
}
/* The decorator marks only genuine assistant prose blocks. A response
   slot can also contain native activity, so do not frame the whole turn. */
html:root[data-equinox-surface="thread"] [data-equinox-message-card] {
  line-height: 1.67;
  font-size: 15px;
  overflow-wrap: anywhere;
}
html:root[data-equinox-surface="thread"] [data-equinox-message-card] :is(h1,h2,h3) {
  letter-spacing: -.024em;
  color: var(--eq-text);
}
html:root[data-equinox-surface="thread"] [data-equinox-message-card] [data-code-block="true"] {
  max-width: 100% !important;
  overflow: hidden;
}

/* The provider puts assistant actions beside the response block, not inside
   it. Align that genuine row with the response card and preserve its controls. */
html:root[data-equinox-surface="thread"] [data-talvt-turn-state]:has([data-equinox-role="assistant"]) > .turn-action-controls {
  margin-inline-start: var(--eq-author-offset) !important;
  margin-block-start: 4px !important;
  transform: none !important;
  translate: none !important;
}
/* Native activity timeline: replace a verified original invocation's
   presentation, never the provider's real tool result or surrounding prose.
   Unknown or legacy frames retain their original interactive fallback. */
[data-equinox-native-run] {position:relative;}
[data-equinox-native-run] > [class~="group/activity-header"] {display:none !important;}
/* Keep the exact provider frame alive for updates, but not in the reader's
   visual layout or tab order. The original remains the unconfirmed fallback. */
[data-equinox-native-run] > [data-mcp-app-portal-target] {position:absolute !important; inset:0 auto auto 0 !important; width:1px !important; height:1px !important; overflow:hidden !important; visibility:hidden !important; pointer-events:none !important;}
.eq-run-host { font: 13px/1.5 system-ui,sans-serif; color:var(--eq-secondary); min-width:0; }
html:root[data-equinox-surface="thread"] .eq-run-host:not([data-equinox-role] *) { margin-inline-start:var(--eq-author-offset,56px); }
.eq-run-group { display:flex; align-items:center; gap:8px; border:0; background:transparent; color:var(--eq-secondary); font:inherit; text-align:start; padding:3px 0; cursor:pointer; }
.eq-run-group::before { content:"⌘"; font-size:14px; }
.eq-run-group::after { content:"›"; margin-inline-start:2px; }
.eq-run-group[aria-expanded="true"]::after { transform:rotate(90deg); }
.eq-run-row { border:0; background:transparent; min-width:0; }
.eq-run-row[hidden] {display:none !important;}
[data-equinox-native-run][data-equinox-run-collapsed], [data-equinox-run-collapsed]:has(> [data-equinox-native-run]:only-child) {display:none !important;}
.eq-run-nested > .eq-run-row:not([hidden]) {margin-inline-start:7px; border-inline-start:1px solid var(--eq-border); padding-inline-start:9px;}
.eq-run-row > summary { display:flex; align-items:center; gap:8px; min-width:0; min-height:28px; padding:3px 5px; border-radius:5px; cursor:pointer; list-style:none; }
.eq-run-row > summary::-webkit-details-marker {display:none;}
.eq-run-row > summary:hover {background:var(--eq-active);color:var(--eq-text);}
.eq-run-row > summary::after {content:"›"; margin-inline-start:2px; }
.eq-run-row[open] > summary::after {transform:rotate(90deg);}
.eq-run-row[open] > summary {color:var(--eq-text);}
.eq-run-icon { flex:0 0 16px; text-align:center; font:600 12px ui-monospace,monospace; }
.eq-run-label {flex:1; min-width:0; white-space:nowrap; text-overflow:ellipsis; overflow:hidden;}
.eq-run-status {font-size:11px;white-space:nowrap;}
.eq-run-status[data-kind="failed"],.eq-run-status[data-kind="cancelled"] {color:light-dark(#a83a46,#ef9da7);}
.eq-run-detail {margin:4px 0 8px 24px; padding:8px 10px; background:color-mix(in srgb,var(--eq-sidebar) 70%,var(--eq-paper)); border:1px solid var(--eq-border); border-radius:7px; min-width:0; max-width:100%;}
.eq-run-detail-label,.eq-run-footer {font-size:11px;color:var(--eq-secondary);}
.eq-run-detail pre {font:12px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;max-height:320px; margin:7px 0; color:var(--eq-text);}
.eq-run-footer {text-align:end; margin-top:6px;}
.eq-run-group:focus-visible,.eq-run-row > summary:focus-visible {outline:2px solid var(--eq-accent);outline-offset:1px;}
/* Clear, quiet reading line for the real per-tool MCP App fallback. */
html:root[data-equinox-surface="thread"] [data-equinox-role="assistant"] iframe {
  max-width: 100%;
  border-radius: 8px;
}
${WORKSPACE_ROOT} #app-shell-sidebar :is(a,button):hover {
  background-color: color-mix(in srgb, var(--eq-accent) 7%, var(--eq-sidebar));
}
${WORKSPACE_ROOT} #app-shell-sidebar :is(a,button)[aria-current="page"] {
  color: var(--eq-text) !important;
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation [role="heading"] {
  margin-block: 12px 4px;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: .02em;
  color: var(--eq-secondary);
}
${WORKSPACE_ROOT} #app-shell-sidebar .sidebar-navigation nav :is(a,button):focus-visible {
  outline: 2px solid var(--eq-accent);
  outline-offset: -1px;
}
@media (max-width: 700px) {
  html:root[data-equinox-surface="thread"] { --eq-avatar-size: 36px; --eq-author-offset: 47px; }
}

`;
// User-origin geometry overrides only. The provider can ship author-important
// CSS and rename CSS modules independently of our releases. Anchor to observed
// shell/composer semantics and bounded home groups rather than generated names.
const SHELL_SCOPE = `${WORKSPACE_ROOT} [data-app-shell-frame]:has(#app-shell-sidebar)`;
// The updated provider shell reserves its own sidebar track, even when the
// inner navigation already uses our width. Keep both dimensions consistent.
const OPEN_SHELL = `${SHELL_SCOPE}[data-app-shell-sidebar-open="true"]`;
// The provider's newer flat navigation puts the genuine mode menu, history
// and account footer inside a semantic navigation root instead of a home link.
const FLAT_SIDEBAR = `${OPEN_SHELL} #app-shell-sidebar [data-sidebar-navigation-root][data-sidebar-flat]`;
const FLAT_HEADER = `${FLAT_SIDEBAR} > .contents > div:has(> button[data-optically-align="start"][aria-haspopup="menu"]):has([data-initial-home-action="search"])`;
const FLAT_MODE = `${FLAT_HEADER} > button[data-optically-align="start"][aria-haspopup="menu"]`;
const FLAT_ROWS = ':is(.sidebar-item,[data-sidebar-archive-chatgpt-id],[data-app-action-sidebar-project-row])';
// The provider owns two separate native groups. Only compact them when both
// groups are identifiable; chat/project lists use the same list attribute.
const FLAT_SHORTCUT_NAV = `${FLAT_SIDEBAR} nav:has(> div > [data-sidebar-nav-list] > div > [data-initial-home-action="new-chat"]):has([data-sidebar-nav-list] [data-sidebar-destination="builtin:images"])`;
const FLAT_FIRST_LIST = '[data-sidebar-nav-list]:has([data-initial-home-action="new-chat"])';
const FLAT_SECOND_LIST = '[data-sidebar-nav-list]:has([data-sidebar-destination="builtin:images"])';
const FLAT_GROUP = `${FLAT_SHORTCUT_NAV} :is(${FLAT_FIRST_LIST},${FLAT_SECOND_LIST})`;
const SHELL_MAIN = ':is([data-app-shell-main-surface],main:has(form[data-chatgpt-composer],[data-equinox-role]),[role="main"]:has(form[data-chatgpt-composer],[data-equinox-role]))';
const SHELL_LAYER = ':is(div,section):has([data-app-shell-main-surface],main form[data-chatgpt-composer],[role="main"] form[data-chatgpt-composer]):not(:has(#app-shell-sidebar))';
const HOME_SCOPE = 'html:root[data-equinox-surface="home"] [class~="group/home-composer-layout"]:not(:has([data-homepage-takeover],[data-composer-expanded])):has(form[data-chatgpt-composer][data-composer-placement="home"])';
const HOME_BELOW = `${HOME_SCOPE} :is([data-home-below-composer],[class*="BelowComposer-"])`;
// ChatGPT mixes direct-action rows and composite rows in one suggestions
// container. A single composite row must not disable styling for its siblings.
// The dismiss action is the direct button with an accessible label; the main
// activation button is either a sibling or inside the row's first content div.
const HOME_DIRECT_ROW = 'div:has(> button[aria-label]):has(> button:not([aria-label])):not(:has(> div > button))';
const HOME_COMPOSITE_ROW = 'div:has(> button[aria-label]):has(> div > button:not([aria-label])):has(> div > div)';
const HOME_STYLED_ROW = `:is(${HOME_DIRECT_ROW},${HOME_COMPOSITE_ROW})`;
// Simple prompt chips and dismissible rows are different layouts. Do not
// apply chip rules to a row (or its inner activation/dismiss controls).
const HOME_ROW_GROUP = `:is(div,ul,[role="list"]):has(> div > button[aria-label]):not(${HOME_STYLED_ROW})`;
const HOME_SIMPLE_GROUP_GUARD = `:not(${HOME_STYLED_ROW},${HOME_STYLED_ROW} *,${HOME_ROW_GROUP})`;
const HOME_ACTION = ':is(button,a[href],[role="button"])';
const HOME_DIRECT_GROUP = `:is(div,ul,[role="list"]):has(> ${HOME_ACTION}):not(:has(> :not(${HOME_ACTION}))):not(:has(> :nth-child(5)))${HOME_SIMPLE_GROUP_GUARD}`;
const HOME_WRAPPED_GROUP = `:is(div,ul,[role="list"]):has(> :is(div,li,[role="listitem"]) > ${HOME_ACTION}):not(:has(> :not(:is(div,li,[role="listitem"])))):not(:has(> :nth-child(5))):not(:has(> :is(div,li,[role="listitem"]) > :not(${HOME_ACTION}))):not(:has(> :is(div,li,[role="listitem"]) > :nth-child(2)))${HOME_SIMPLE_GROUP_GUARD}`;
const LAYOUT_STYLE = String.raw `
@media (min-width: 769px) {
  ${OPEN_SHELL},
  ${OPEN_SHELL} :is([data-app-shell-workspace],[data-app-shell-workspace-row]) {
    --app-shell-left-panel-width: var(--eq-sidebar-width) !important;
  }
  ${OPEN_SHELL} aside[data-app-shell-left-panel-appearance]:has(#app-shell-sidebar),
  ${OPEN_SHELL} [data-app-shell-workspace-row] > :has(#app-shell-sidebar):not(:has([data-app-shell-main-surface])) {
    inline-size: var(--eq-sidebar-width) !important;
    min-inline-size: var(--eq-sidebar-width) !important;
    max-inline-size: var(--eq-sidebar-width) !important;
    flex-basis: var(--eq-sidebar-width) !important;
  }
  ${OPEN_SHELL} [aria-label="Composer mode"] {
    inset-inline-start: calc(var(--eq-sidebar-width) + 16px) !important;
  }
  /* The collapsed rail is 52px wide; the provider may retain its expanded
     panel width in the inherited custom property. */
  ${WORKSPACE_ROOT} [data-app-shell-frame][data-app-shell-sidebar-open="false"] [aria-label="Composer mode"] {
    inset-inline-start: 68px !important;
  }
}
/* Keep the expanded flat navigation in the same visual language as the
   native Control Center. Do not replace controls or move React-owned nodes. */
${FLAT_SIDEBAR} {
  background: var(--eq-sidebar) !important;
  --height-token-row: 30px !important;
  --height-token-nav-row: 30px !important;
  --radius-token-row: 7px !important;
  --sidebar-section-gap: 12px !important;
  --sidebar-navigation-header-gap: 4px !important;
}
${FLAT_HEADER} {
  padding-inline: 12px 8px !important;
  gap: 4px !important;
}
${FLAT_MODE} {
  min-width: 0 !important;
  margin: 0 !important;
  padding-inline: 6px !important;
  color: var(--eq-text) !important;
}
${FLAT_MODE} > span {
  gap: 5px !important;
}
${FLAT_MODE} > span > span:has(svg[role="img"]) {
  display: inline-flex !important;
  align-items: center !important;
  width: auto !important;
  min-width: 0 !important;
  font-size: 0 !important;
}
${FLAT_MODE} > span > span:has(svg[role="img"]) svg[role="img"] {
  position: absolute !important;
  width: 1px !important;
  height: 1px !important;
  overflow: hidden !important;
  clip-path: inset(50%) !important;
}
${FLAT_MODE} > span > span:has(svg[role="img"])::after {
  content: "Conversations";
  font-size: 14px;
  font-weight: 670;
  letter-spacing: -.02em;
}
${FLAT_MODE.replace("html:root", "html:root:lang(tr)")} > span > span:has(svg[role="img"])::after {
  content: "Sohbetler";
}
${FLAT_SIDEBAR} :is([data-sidebar-nav-list],[data-app-action-sidebar-scroll]) {
  --height-token-row: 30px !important;
  --height-token-nav-row: 30px !important;
  --radius-token-row: 7px !important;
  --sidebar-section-gap: 12px !important;
}
${FLAT_SIDEBAR} [data-sidebar-nav-list] {
  --nav-item-height: 30px !important;
  gap: 2px !important;
}
${FLAT_SIDEBAR} ${FLAT_ROWS} {
  border-radius: 7px !important;
  font-size: 14px !important;
  line-height: 20px !important;
  color: var(--eq-secondary) !important;
}
${FLAT_SIDEBAR} :is([data-sidebar-archive-chatgpt-id],[data-app-action-sidebar-project-row]) {
  min-height: 30px !important;
}
${FLAT_SIDEBAR} ${FLAT_ROWS}:is(:hover,:focus-visible) {
  background-color: color-mix(in srgb, var(--eq-text) 5%, var(--eq-sidebar)) !important;
  color: var(--eq-text) !important;
}
${FLAT_SIDEBAR} ${FLAT_ROWS}:is([aria-current="page"],[aria-current="true"],[data-selected="true"],[data-selected=""]):not([aria-disabled="true"]),
${FLAT_SIDEBAR} [data-sidebar-archive-chatgpt-id]:has([data-thread-title-trigger] a:is([aria-current="page"],[aria-current="true"],[data-selected="true"],[data-selected=""])) {
  background-color: var(--eq-active) !important;
  color: var(--eq-accent) !important;
  font-weight: 650 !important;
}
${FLAT_SIDEBAR} [data-app-action-sidebar-section-toggle] {
  height: 28px !important;
  min-height: 28px !important;
  font-size: 12px !important;
  font-weight: 600 !important;
  color: var(--eq-muted) !important;
}
${FLAT_SIDEBAR} :is([data-thread-title-trigger],[data-app-action-sidebar-project-row]) [class~="text-base"] {
  font-size: 14px !important;
}
${FLAT_SIDEBAR} :is([data-thread-title-trigger] a,[data-interactive-row-link]) {
  color: inherit !important;
}
${FLAT_SIDEBAR} button[aria-haspopup="menu"].absolute + div.pointer-events-none {
  color: var(--eq-secondary) !important;
}
@media (min-width: 769px) {
  /* Size the clipping wrapper too; leave the actual divider and resize handle intact. */
  ${OPEN_SHELL} aside[data-app-shell-left-panel-appearance] > div:has(> #app-shell-sidebar):has([data-sidebar-navigation-root][data-sidebar-flat]) {
    inline-size: 100% !important;
    max-inline-size: 100% !important;
    min-inline-size: 0 !important;
  }
  /* The second group reserves the row in the provider's scroll flow. Place
     the first group in its left gutter without moving provider-owned nodes. */
  ${FLAT_SHORTCUT_NAV} > div:has(> [data-sidebar-nav-list] > div > [data-initial-home-action="new-chat"]) {
    position: relative !important;
    z-index: 2 !important;
    block-size: 8px !important;
    min-block-size: 8px !important;
    flex-shrink: 0 !important;
    padding: 0 !important;
    overflow: visible !important;
  }
  ${FLAT_GROUP} {
    display: flex !important;
    flex-flow: row nowrap !important;
    align-items: center !important;
    justify-content: flex-start !important;
    gap: 4px !important;
    margin: 0 !important;
    padding: 0 !important;
    box-sizing: border-box !important;
  }
  ${FLAT_SHORTCUT_NAV} ${FLAT_FIRST_LIST} {
    position: absolute !important;
    inset-inline-start: 8px !important;
    inset-block-start: 8px !important;
    inline-size: max-content !important;
  }
  ${FLAT_SHORTCUT_NAV} ${FLAT_SECOND_LIST} {
    position: sticky !important;
    inset-block-start: 0 !important;
    z-index: 1 !important;
    flex-wrap: wrap !important;
    padding-block-end: 4px !important;
    padding-inline: 2px !important;
    background: var(--eq-sidebar) !important;
  }
  /* Reserve two slots for the native header controls on the first line
     only. Later lines start at the same edge as the header controls. */
  ${FLAT_SHORTCUT_NAV} ${FLAT_SECOND_LIST}::before {
    content: "" !important;
    flex: 0 0 60px !important;
    block-size: 30px !important;
  }
  ${FLAT_GROUP} :is([role="list"],[role="listitem"]) {
    display: flex !important;
    flex-flow: row nowrap !important;
    gap: 4px !important;
  }
  ${FLAT_GROUP} > *,
  ${FLAT_GROUP} .sidebar-item {
    flex: 0 0 auto !important;
    width: auto !important;
    min-width: 0 !important;
    margin: 0 !important;
  }
  ${FLAT_GROUP} :is(.sidebar-item,button,a[data-sidebar-destination]) {
    display: inline-flex !important;
    position: relative !important;
    align-items: center !important;
    justify-content: center !important;
    box-sizing: border-box !important;
    inline-size: 28px !important;
    block-size: 30px !important;
    padding: 0 !important;
    gap: 0 !important;
  }
  ${FLAT_GROUP} :is(button,a[data-sidebar-destination]) > div:first-child {
    display: inline-flex !important;
    justify-content: center !important;
    align-items: center !important;
    gap: 0 !important;
    min-width: 0 !important;
  }
  /* Keep native link/button names available to assistive technology. */
  ${FLAT_GROUP} :is(button,a[data-sidebar-destination]) > div:first-child > span:not([class*="icon-leading-slot"]):not(:has(svg,img)) {
    position: absolute !important;
    inline-size: 1px !important;
    block-size: 1px !important;
    overflow: hidden !important;
    clip-path: inset(50%) !important;
    white-space: nowrap !important;
  }
  ${FLAT_GROUP} button[data-sidebar-destination] > span:not(:empty) {
    position: absolute !important;
    inset-block-start: 0 !important;
    inset-inline-end: 0 !important;
    display: inline-grid !important;
    place-items: center !important;
    min-inline-size: 11px !important;
    min-block-size: 11px !important;
    pointer-events: none !important;
    font-size: 8px !important;
    line-height: 11px !important;
  }
  ${FLAT_GROUP} button[data-sidebar-destination] > span > span:not(.sr-only):not(:empty) {
    display: inline-grid !important;
    place-items: center !important;
    box-sizing: border-box !important;
    inline-size: auto !important;
    min-inline-size: 11px !important;
    block-size: 11px !important;
    min-block-size: 11px !important;
    padding: 0 2px !important;
    border-radius: 999px !important;
    font: 650 8px/11px system-ui !important;
  }
  /* Space exposes a second, genuine action. Expand its slot on hover or
     keyboard focus, rather than obscuring the link or dropping a tab stop. */
  ${FLAT_GROUP} .sidebar-item:has(> a[data-sidebar-destination="builtin:space"]) > div:has(button) {
    position: static !important;
    overflow: hidden !important;
    width: 0 !important;
  }
  ${FLAT_GROUP} .sidebar-item:has(> a[data-sidebar-destination="builtin:space"]):is(:hover,:focus-within) {
    inline-size: auto !important;
  }
  ${FLAT_GROUP} .sidebar-item:has(> a[data-sidebar-destination="builtin:space"]):is(:hover,:focus-within) > div:has(button) {
    width: 28px !important;
    opacity: 1 !important;
    pointer-events: auto !important;
  }
}
/* The provider titlebar now spans the sidebar as well as the reader.
   Let the underlying themed surfaces show instead of painting over them. */
${SHELL_SCOPE} [data-app-shell-titlebar] {
  background: transparent !important;
}
${WORKSPACE_ROOT} form[data-chatgpt-composer] button:is(
  .bg-composer-primary,[data-testid="send-button"],[data-testid="stop-button"],
  [data-testid="stop-generating-button"],#composer-submit-button,
  [aria-label="Stop" i],[aria-label="Stop generating" i],[aria-label="Stop streaming" i],
  [aria-label="Durdur" i],[aria-label="Yanıtı durdur" i]
) {
  background-color: var(--eq-send) !important;
  color: white !important;
}
/* Never let the provisional provider iframe height expand a recognized
   loading slot. The real frame remains mounted for the authenticated reply. */
[data-response-body]:has(> [data-equinox-run-loading]) {
  position: relative !important;
}
[data-response-body] > [data-equinox-run-loading],
[data-equinox-native-run] > [data-mcp-app-portal-target] {
  position: absolute !important;
  inset: 0 auto auto 0 !important;
  inline-size: 1px !important;
  block-size: 1px !important;
  min-inline-size: 0 !important;
  min-block-size: 0 !important;
  max-inline-size: 1px !important;
  max-block-size: 1px !important;
  overflow: hidden !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
[data-response-body]:has(> [data-equinox-run-loading]) > [class~="group/activity-header"] {
  display: none !important;
}
.eq-run-loading {
  display: flex !important;
  align-items: center !important;
  min-block-size: 28px !important;
  padding: 3px 5px !important;
  box-sizing: border-box !important;
}
.eq-run-loading::before { content: "◇"; margin-inline-end: 8px; }
/* User-origin geometry overrides provider-measured wide tables and their
   wrappers, including structured responses without the old Markdown class.
   Keep horizontal scrolling local to the table, not the entire transcript. */
html:root[data-equinox-surface="thread"] [data-equinox-message-card] {
  box-sizing: border-box !important;
  min-inline-size: 0 !important;
  max-inline-size: 100% !important;
  padding: 12px 15px !important;
  border: 1px solid var(--eq-border) !important;
  border-radius: 6px 15px 15px 15px !important;
  background: var(--eq-paper) !important;
  box-shadow: none !important;
}
html:root[data-equinox-surface="thread"] [data-equinox-message-card] :is(
  [data-markdown-text-style="assistant-message"], .markdown,
  [data-d-table-viewport], [data-d-component][data-d-column-sizing], [class*="TableFrame-"], [class*="TableViewport-"], :is(div,section,figure):has(:is(table,[role="table"]))
) {
  box-sizing: border-box !important;
  min-inline-size: 0 !important;
  max-inline-size: 100% !important;
}
html:root[data-equinox-surface="thread"] [data-equinox-message-card] :is(
  [data-d-table-viewport], [data-d-component][data-d-column-sizing], [class*="TableFrame-"], [class*="TableViewport-"], :is(div,section,figure):has(> :is(table,[role="table"]))
) {
  inline-size: 100% !important;
  margin-inline: 0 !important;
  translate: none !important;
  transform: none !important;
  inset-inline: auto !important;
}
html:root[data-equinox-surface="thread"] [data-equinox-message-card] :is(
  [data-d-table-viewport], [class*="TableViewport-"], :is(div,section,figure):has(> :is(table,[role="table"]))
) {
  overflow-x: auto !important;
}
/* The provider expands structured tables to the viewport using negative
   wrapper margins and compensating inline-start padding. Our card already
   removes those margins; retaining the compensation pushes the table right. */
html:root[data-equinox-surface="thread"] [data-equinox-message-card] :is([data-d-table-viewport],[class*="TableViewport-"]) {
  padding-inline: 0 !important;
  direction: ltr !important;
}
html:root[data-equinox-surface="thread"] [data-equinox-message-card] [data-d-component="table"][data-d-column-sizing] {
  justify-content: flex-start !important;
}
html:root[data-equinox-surface="thread"] [data-equinox-message-card] :is(table,[role="table"]) {
  box-sizing: border-box !important;
  inline-size: 100% !important;
  min-inline-size: 0 !important;
  max-inline-size: 100% !important;
  margin-inline: 0 !important;
  direction: ltr;
}
html:root[data-equinox-surface="thread"] [data-equinox-message-card] :is(th,td,[role="cell"],[role="columnheader"],[role="rowheader"]) {
  min-inline-size: 0 !important;
  overflow-wrap: anywhere !important;
  white-space: normal !important;
}
html:root[data-equinox-surface="thread"] [data-equinox-message-card]:has(> :is(table,[role="table"])) {
  overflow-x: auto !important;
}
html:root[data-equinox-surface="thread"] [data-equinox-role="assistant"][data-equinox-message-card] {
  padding-block-start: 44px !important;
  padding-inline-start: calc(var(--eq-author-offset) + 15px) !important;
}
html:root[data-equinox-surface] [data-equinox-picker-pair] {
  display: inline-flex !important;
  flex-direction: row !important;
  flex-wrap: nowrap !important;
  align-items: center !important;
  justify-content: flex-end !important;
  gap: 2px !important;
  width: auto !important;
  height: auto !important;
  min-width: 0 !important;
}
html:root[data-equinox-surface] [data-equinox-picker-pair] > :is(button[data-equinox-model-picker],button[data-equinox-effort-picker]) {
  appearance: none !important;
  -webkit-appearance: none !important;
  position: static !important;
  inset: auto !important;
  transform: none !important;
  translate: none !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 6px !important;
  min-width: 0 !important;
  width: auto !important;
  max-width: 145px;
  height: 32px !important;
  min-height: 32px !important;
  margin: 0 !important;
  padding: 0 8px !important;
  flex: 0 0 auto !important;
  border: 0 !important;
  border-radius: 7px !important;
  background: transparent !important;
  box-shadow: none !important;
  color: var(--eq-muted) !important;
  font: inherit;
  font-size: 14px !important;
  font-weight: 400 !important;
  white-space: nowrap;
  cursor: pointer;
}
html:root[data-equinox-surface] button[data-equinox-model-picker] > span {
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
html:root[data-equinox-surface] [data-equinox-picker-pair] > :is(button[data-equinox-model-picker],button[data-equinox-effort-picker]):hover { background: var(--eq-sidebar) !important; }
html:root[data-equinox-surface] [data-equinox-picker-pair] > :is(button[data-equinox-model-picker],button[data-equinox-effort-picker]):focus-visible { outline: 2px solid var(--eq-user-accent); outline-offset: 1px; }
html:root[data-equinox-surface] [data-equinox-picker-pair] > :is(button[data-equinox-model-picker],button[data-equinox-effort-picker]):disabled { opacity: .5; cursor: default; }
html:root[data-equinox-surface] button[data-equinox-model-picker]::after {
  content: "" !important;
  display: block !important;
  box-sizing: border-box !important;
  width: 6px !important;
  height: 6px !important;
  border: 0 !important;
  border-right: 1.5px solid currentColor !important;
  border-bottom: 1.5px solid currentColor !important;
  transform: translateY(-1px) rotate(45deg) !important;
  flex: 0 0 auto !important;
}
html:root[data-equinox-surface] form[data-chatgpt-composer] :is([class*="ComposerSurface-"], [data-composer-body]:not(:has([class*="ComposerSurface-"])):not([class*="ComposerSurface-"] *)) {
  background: var(--eq-editor) !important;
  border: 1px solid var(--eq-border) !important;
  border-radius: 17px !important;
  box-shadow: var(--eq-editor-shadow) !important;
  --composer-layout-surface-background: var(--eq-editor);
}
html:root[data-equinox-surface] form[data-chatgpt-composer] [data-composer-body] {
  position: relative !important;
  isolation: isolate !important;
  border-radius: 17px !important;
}
html:root[data-equinox-surface] form[data-chatgpt-composer]:focus-within :is([class*="ComposerSurface-"], [data-composer-body]) {
  outline: none !important;
}
/* The current provider surface owns the adaptive rounded geometry.
   Painting a second surface inside it clips the inner ring at multiline
   corners. Keep one outer surface and leave its body transparent. */
html:root[data-equinox-surface] form[data-chatgpt-composer] [data-composer-layout][data-composer-radius-variant]:has(> [data-composer-body]) {
  position: relative !important;
  isolation: isolate !important;
  background: var(--eq-editor) !important;
  border: 0 !important;
  border-radius: 17px !important;
  box-shadow: 0 0 0 1px var(--eq-border), var(--eq-editor-shadow) !important;
  --composer-layout-surface-background: var(--eq-editor) !important;
  --composer-layout-surface-fill: var(--eq-editor) !important;
}
html:root[data-equinox-surface] form[data-chatgpt-composer] [data-composer-layout][data-composer-radius-variant] > [data-composer-body] {
  background: transparent !important;
  border: 0 !important;
  border-radius: inherit !important;
  box-shadow: none !important;
  isolation: auto !important;
}
html:root[data-equinox-surface] form[data-chatgpt-composer] :is([data-composer-body],[data-composer-layout][data-composer-radius-variant]) > [data-equinox-composer-focus-ring] {
  position: absolute !important;
  inset: 0 !important;
  z-index: 20 !important;
  box-sizing: border-box !important;
  border: 2px solid transparent !important;
  border-radius: inherit !important;
  background: transparent !important;
  pointer-events: none !important;
  visibility: hidden !important;
}
html:root[data-equinox-surface] form[data-chatgpt-composer]:focus-within :is([data-composer-body],[data-composer-layout][data-composer-radius-variant]) > [data-equinox-composer-focus-ring] {
  visibility: visible !important;
  border-color: var(--eq-user-accent, #8b6cf0) !important;
}
${SHELL_SCOPE} {
  --app-shell-window-radius: 0px !important;
  --app-shell-rail-corner-radius: 0px !important;
}
${SHELL_SCOPE} :is(${SHELL_MAIN},${SHELL_LAYER}) {
  --app-shell-main-content-border-width: 0px !important;
  --app-shell-main-surface-clip-start-radius: 0px !important;
  --app-shell-main-surface-clip-end-radius: 0px !important;
  --app-shell-main-surface-clip-radius: 0px !important;
  --app-shell-main-surface-end-radius: 0px !important;
  --pane-radius: 0px !important;
  --pane-inner-radius: 0px !important;
  border-start-start-radius: 0 !important;
  border-end-start-radius: 0 !important;
  background-color: var(--eq-canvas) !important;
}
${SHELL_SCOPE} ${SHELL_MAIN} { border: 0 !important; }
${SHELL_SCOPE} :is(${SHELL_MAIN},${SHELL_LAYER})::before,
${SHELL_SCOPE} :is(${SHELL_MAIN},${SHELL_LAYER})::after {
  border-start-start-radius: 0 !important;
  border-end-start-radius: 0 !important;
}
${SHELL_SCOPE}:not([data-app-shell-trailing-sidebar-visible="true"]) :is(${SHELL_MAIN},${SHELL_LAYER}) {
  border-radius: 0 !important;
  clip-path: none !important;
}
${HOME_SCOPE} {
  --thread-content-responsive-max-width: var(--eq-home-width) !important;
  --thread-content-max-width: var(--eq-home-width) !important;
  --thread-content-compact-max-width: var(--eq-home-width) !important;
  --thread-content-expanded-max-width: var(--eq-home-width) !important;
}
${HOME_SCOPE} form[data-composer-placement="home"] {
  width: min(100%, var(--eq-home-width)) !important;
  margin-inline: auto !important;
}
${HOME_BELOW} {
  min-height: 0 !important;
}
${HOME_BELOW}:is(${HOME_DIRECT_GROUP},${HOME_WRAPPED_GROUP}),
${HOME_BELOW} :is(${HOME_DIRECT_GROUP},${HOME_WRAPPED_GROUP}):not(${HOME_ACTION} *) {
  display: flex !important;
  flex-direction: row !important;
  flex-wrap: wrap !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 6px !important;
  padding-block: 3px !important;
  max-width: var(--eq-home-width) !important;
  margin-inline: auto !important;
}
${HOME_BELOW} ${HOME_WRAPPED_GROUP} > :is(div,li,[role="listitem"]) {
  flex: 0 1 auto !important;
  width: fit-content !important;
  min-width: 0 !important;
  max-width: 100% !important;
}
${HOME_BELOW} ${HOME_DIRECT_GROUP} > ${HOME_ACTION},
${HOME_BELOW} ${HOME_WRAPPED_GROUP} > :is(div,li,[role="listitem"]) > ${HOME_ACTION} {
  appearance: none !important;
  display: inline-flex !important;
  align-items: center !important;
  gap: 7px !important;
  flex: 0 1 auto !important;
  width: fit-content !important;
  max-width: 100% !important;
  min-width: 0 !important;
  min-height: 32px !important;
  height: auto !important;
  padding: 6px 10px !important;
  border: 1px solid var(--eq-border) !important;
  border-radius: 7px !important;
  background: var(--eq-paper) !important;
  color: var(--eq-muted) !important;
  box-shadow: none !important;
  font-size: 12px !important;
  white-space: normal !important;
}
${HOME_BELOW} ${HOME_DIRECT_GROUP} > ${HOME_ACTION}:hover,
${HOME_BELOW} ${HOME_WRAPPED_GROUP} > :is(div,li,[role="listitem"]) > ${HOME_ACTION}:hover,
${HOME_BELOW} ${HOME_STYLED_ROW}:hover {
  background: var(--eq-sidebar) !important;
  color: var(--eq-text) !important;
}
${HOME_BELOW} ${HOME_ROW_GROUP} {
  display: flex !important;
  flex-direction: column !important;
  align-items: stretch !important;
  gap: 6px !important;
  width: min(100%, var(--eq-home-width)) !important;
  min-width: 0 !important;
  margin-inline: auto !important;
}
${HOME_BELOW} ${HOME_STYLED_ROW} {
  box-sizing: border-box !important;
  display: flex !important;
  flex-wrap: nowrap !important;
  align-items: center !important;
  align-self: stretch !important;
  justify-content: space-between !important;
  gap: 8px !important;
  width: 100% !important;
  max-width: 100% !important;
  min-width: 0 !important;
  min-height: 52px !important;
  height: auto !important;
  padding: 4px 8px !important;
  border-radius: 7px !important;
  background: var(--eq-paper) !important;
  box-shadow: inset 0 0 0 1px var(--eq-border) !important;
  margin: 0 !important;
  color: var(--eq-muted) !important;
  font-size: 12px !important;
}
${HOME_BELOW} ${HOME_COMPOSITE_ROW} > div:first-child {
  flex: 1 1 0 !important;
  width: auto !important;
  min-width: 0 !important;
}
${HOME_BELOW} ${HOME_COMPOSITE_ROW} > div:first-child > div {
  box-sizing: border-box !important;
  min-height: 44px !important;
  height: auto !important;
  padding: 8px 10px !important;
}
${HOME_BELOW} ${HOME_DIRECT_ROW} > button:not([aria-label]),
${HOME_BELOW} ${HOME_COMPOSITE_ROW} > div > button:not([aria-label]) {
  appearance: none !important;
  display: flex !important;
  align-items: center !important;
  flex: 1 1 auto !important;
  width: 100% !important;
  min-width: 0 !important;
  min-height: 44px !important;
  height: auto !important;
  padding: 8px 10px !important;
  border: 0 !important;
  border-radius: 7px !important;
  background: transparent !important;
  color: var(--eq-muted) !important;
  box-shadow: none !important;
  font-size: 12px !important;
  text-align: start !important;
  white-space: normal !important;
}
${HOME_BELOW} ${HOME_STYLED_ROW} > button[aria-label] {
  appearance: none !important;
  position: static !important;
  inset: auto !important;
  display: inline-flex !important;
  flex: 0 0 28px !important;
  align-items: center !important;
  justify-content: center !important;
  width: 28px !important;
  min-width: 28px !important;
  height: 28px !important;
  min-height: 28px !important;
  padding: 4px !important;
  border: 0 !important;
  border-radius: 7px !important;
  background: transparent !important;
  color: var(--eq-muted) !important;
  box-shadow: none !important;
}
${HOME_BELOW} ${HOME_STYLED_ROW} :is(a,span,[class~="text-base"],[class~="text-sm"]) {
  font-size: 12px !important;
}
@media (min-width: 769px) and (min-height: 460px) {
  ${HOME_SCOPE} > :is([class*="StreamedComposer-"],[class~="sm:home-composer-centered"]) {
    grid-template-rows: minmax(0, 1fr) auto minmax(96px, 1fr) !important;
    align-content: stretch !important;
    row-gap: 15px !important;
    padding-block: 18px 60px !important;
  }
  ${HOME_SCOPE} :is([class*="GreetingRegion-"],[class~="sm:justify-end"]:has([data-equinox-greeting])) {
    align-self: end !important;
    justify-content: center !important;
    justify-self: center !important;
    width: min(calc(100% - 32px), var(--eq-home-width)) !important;
    padding: 0 0 5px !important;
  }
}
`;
// Source-role diagnostics deliberately contain only geometry and known
// structural markers: no message text, links, IDs, form values or account data.
function inspectAssistantLayout(rowSelector) {
    const surface = document.documentElement.getAttribute("data-equinox-surface");
    if (surface !== "home" && surface !== "thread" && surface !== "project")
        return null;
    const visible = (e) => e.getClientRects().length > 0 && !e.closest('[hidden],[aria-hidden="true"]');
    const composer = [...document.querySelectorAll('form[data-chatgpt-composer]')].find(visible);
    const shell = composer?.closest('main,[role="main"],[data-app-shell-main-surface]') ??
        document.querySelector('[data-app-shell-main-surface]');
    const shape = (e, pseudo) => {
        const style = getComputedStyle(e, pseudo), rect = e.getBoundingClientRect();
        const clip = style.clipPath;
        return {
            tag: e.tagName,
            ariaLabelled: e.hasAttribute("aria-label"),
            childTags: [...e.children].slice(0, 4).map(child => child.tagName),
            markers: ["data-app-shell-frame", "data-app-shell-workspace-row", "data-app-shell-workspace", "data-app-shell-active-page", "data-app-shell-main-surface", "data-app-shell-page-surface", "data-home-below-composer", "data-composer-body"].filter(a => e.hasAttribute(a)),
            rect: [rect.x, rect.y, rect.width, rect.height].map(n => Math.round(n)),
            radius: [style.borderTopLeftRadius, style.borderBottomLeftRadius].map(n => parseFloat(n) || 0),
            clip: clip === "none" ? "none" : /^inset\([0-9.% px(),-]*(?:round[0-9.% px(),-]*)?\)(?: (?:padding|border)-box)?$/u.test(clip) ? clip : "other",
            background: /^rgba?\([0-9., ]+\)$/u.test(style.backgroundColor) ? style.backgroundColor : "other",
            display: ["flex", "grid", "block", "contents", "none", "inline-flex", "inline-block"].includes(style.display) ? style.display : "other",
            appearance: style.appearance === "none" ? "none" : "native",
            fontSize: Math.round(parseFloat(style.fontSize) || 0),
            borderWidth: Math.round(parseFloat(style.borderTopWidth) || 0),
            ...(pseudo ? { painted: style.content !== "none" && style.content !== "normal" } : {}),
        };
    };
    const layers = [];
    for (let e = shell; e && e !== document.body && layers.length < 10; e = e.parentElement) {
        layers.push({ self: shape(e), before: shape(e, "::before"), after: shape(e, "::after") });
    }
    const sidebarLayers = [];
    for (let e = document.querySelector("#app-shell-sidebar"); e && e !== document.body && sidebarLayers.length < 8; e = e.parentElement) {
        const r = e.getBoundingClientRect();
        const css = getComputedStyle(e);
        sidebarLayers.push({ tag: e.tagName, rect: [r.x, r.y, r.width, r.height].map(Math.round),
            sidebarOpen: e.getAttribute("data-app-shell-sidebar-open") === "true",
            leftPanel: e.hasAttribute("data-app-shell-left-panel-appearance"),
            workspaceRow: e.hasAttribute("data-app-shell-workspace-row"),
            sidebarWidth: parseFloat(css.getPropertyValue("--app-shell-left-panel-width")) || 0 });
    }
    const below = document.querySelector('[data-home-below-composer],[class*="BelowComposer-"]');
    const actions = below ? [...below.querySelectorAll('button,a[href],[role="button"]')].filter(visible).slice(0, 6).map(e => {
        const parents = [];
        for (let p = e.parentElement; p && p !== below && parents.length < 5; p = p.parentElement)
            parents.push({ tag: p.tagName, children: p.children.length, shape: shape(p) });
        return { self: shape(e), parents };
    }) : [];
    // Keep row diagnostics aligned with the same structural variants styled below.
    const rows = below ? [...below.querySelectorAll(rowSelector)].filter(visible).slice(0, 4).map(e => shape(e)) : [];
    const tables = surface === "thread" ? [...document.querySelectorAll('[data-equinox-message-card] :is(table,[role="table"])')]
        .filter(visible).slice(-6).map(table => {
        const card = table.closest("[data-equinox-message-card]");
        const rect = table.getBoundingClientRect(), frame = card.getBoundingClientRect();
        return { width: Math.round(rect.width), cardWidth: Math.round(frame.width),
            leftInset: Math.round(rect.left - frame.left), rightInset: Math.round(frame.right - rect.right) };
    }) : [];
    const pickers = composer ? [...composer.querySelectorAll('[data-equinox-model-picker],[data-equinox-effort-picker]')].filter(visible).map(shapePicker => shape(shapePicker)) : [];
    return { surface, sidebarLayers, layers, composer: composer?.querySelector('[data-composer-body]') ? shape(composer.querySelector('[data-composer-body]')) : null, pickers, below: below ? shape(below) : null, rows, actions, ...(surface === "thread" ? { tables } : {}) };
}
// The isolated world owns only the gate's presentation. No credentials,
// account data, provider requests or app IPC are read or intercepted.
function renderAssistantSignInGate(language, accent) {
    const world = window;
    world.__equinoxSignInGate?.dispose();
    const root = document.documentElement;
    const selector = 'form[data-mobile-composer][data-logged-out],form[data-chatgpt-composer][data-logged-out]';
    let gate = null;
    let queued = false;
    let disposed = false;
    const clear = () => {
        root.removeAttribute("data-equinox-sign-in-required");
        root.style.removeProperty("--eq-sign-in-accent");
        gate?.remove();
        gate = null;
    };
    const copy = language === "tr" ? {
        label: "Equinox Assistant", title: "ChatGPT hesabınla giriş yap", description: "Assistant'ı ve Equinox Local bağlantını kullanmak için ChatGPT hesabına giriş yap.",
        action: "ChatGPT ile giriş yap", note: "Giriş işlemi ChatGPT'nin kendi güvenli sayfasında gerçekleşir.",
    } : {
        label: "Equinox Assistant", title: "Sign in to ChatGPT", description: "Sign in to your ChatGPT account to use Assistant and your Equinox Local connection.",
        action: "Continue to ChatGPT", note: "Sign-in takes place on ChatGPT's own secure page.",
    };
    function sync() {
        queued = false;
        if (disposed || !root.isConnected || !document.body)
            return;
        // Never infer logged-out state merely from a missing sidebar or a slow
        // initial render. Auth routes and signed-in/Work surfaces stay genuine.
        const guest = !/^\/auth(?:\/|$)/u.test(location.pathname) && Boolean(document.querySelector(selector));
        if (!guest) {
            clear();
            return;
        }
        root.style.setProperty("--eq-sign-in-accent", accent);
        if (gate?.isConnected)
            return;
        gate = document.createElement("main");
        gate.setAttribute("data-equinox-sign-in", "");
        gate.setAttribute("aria-labelledby", "eq-assistant-sign-in-heading");
        const card = document.createElement("div");
        card.className = "eq-sign-in-card";
        const mark = document.createElement("div");
        mark.className = "eq-sign-in-mark";
        mark.setAttribute("aria-hidden", "true");
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 48 48");
        svg.setAttribute("fill", "none");
        const orbit = document.createElementNS(svg.namespaceURI, "ellipse");
        for (const [key, value] of Object.entries({ cx: "24", cy: "24", rx: "20", ry: "9", transform: "rotate(-35 24 24)", stroke: "currentColor", "stroke-width": "2.2" }))
            orbit.setAttribute(key, value);
        const ring = document.createElementNS(svg.namespaceURI, "circle");
        for (const [key, value] of Object.entries({ cx: "24", cy: "24", r: "10", stroke: "currentColor", "stroke-width": "2.2" }))
            ring.setAttribute(key, value);
        const satellite = document.createElementNS(svg.namespaceURI, "circle");
        for (const [key, value] of Object.entries({ cx: "39", cy: "13", r: "3.4", fill: "currentColor" }))
            satellite.setAttribute(key, value);
        svg.append(ring, orbit, satellite);
        mark.append(svg);
        const label = document.createElement("div");
        label.className = "eq-sign-in-label";
        label.textContent = copy.label;
        const heading = document.createElement("h1");
        heading.id = "eq-assistant-sign-in-heading";
        heading.className = "eq-sign-in-heading";
        heading.textContent = copy.title;
        const description = document.createElement("p");
        description.className = "eq-sign-in-description";
        description.textContent = copy.description;
        const action = document.createElement("a");
        action.className = "eq-sign-in-action";
        action.href = "https://chatgpt.com/auth/login";
        action.textContent = copy.action;
        const note = document.createElement("p");
        note.className = "eq-sign-in-note";
        note.textContent = copy.note;
        card.append(mark, label, heading, description, action, note);
        gate.append(card);
        document.body.append(gate);
        root.setAttribute("data-equinox-sign-in-required", "");
    }
    const containsGuest = (node) => node instanceof Element && (node.matches(selector) || !!node.querySelector(selector));
    const observer = new MutationObserver(records => {
        if (disposed || queued)
            return;
        // Ignore ordinary transcript text/streaming updates. Only changes to
        // the positively identified guest form or its host can change admission.
        if (!(gate && !gate.isConnected) && !records.some(record => record.type === "attributes" ||
            [...record.addedNodes, ...record.removedNodes].some(containsGuest)))
            return;
        queued = true;
        queueMicrotask(sync);
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-logged-out", "data-mobile-composer", "data-chatgpt-composer"] });
    world.__equinoxSignInGate = { dispose: () => { disposed = true; observer.disconnect(); clear(); } };
    sync();
}
function decorateProviderIdentity(update, generation) {
    const world = window;
    if (world.__equinoxDecoration && world.__equinoxDecoration.generation > generation)
        return;
    // A queued update for a previous route must not remove the active decoration.
    if (update && location.pathname !== update.pathname)
        return;
    const root = document.documentElement;
    const homeRoute = update?.pathname === "/";
    const threadRoute = !!update && /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9-]{8,160}\/?$/u.test(update.pathname);
    const projectRoute = !!update && /^\/g\/g-p-[a-f0-9]{32}(?:-[a-z0-9][a-z0-9-]{0,126})?(?:\/project)?\/?$/u.test(update.pathname);
    // Retain the shared palette across recognized Chat surfaces in the same
    // document. Conversation-specific decoration must still be re-admitted.
    const previousSurface = update && root.hasAttribute("data-equinox-workspace")
        ? root.getAttribute("data-equinox-surface") : null;
    const sameRoute = world.__equinoxDecoration?.pathname === update?.pathname;
    let threadRecognized = threadRoute || (homeRoute && sameRoute && previousSurface === "thread");
    world.__equinoxDecoration?.dispose();
    const decoration = { generation, pathname: update?.pathname, dispose: () => { } };
    world.__equinoxDecoration = decoration;
    if (!update)
        return;
    // Theme the verified provider shell independently of speaker/greeting
    // decoration, including Work's genuine alternate landing page.
    root.setAttribute("data-equinox-workspace", "");
    root.style.setProperty("--eq-user-accent", update.accent);
    const clearWorkspace = () => {
        root.removeAttribute("data-equinox-workspace");
        root.style.removeProperty("--eq-user-accent");
    };
    decoration.dispose = clearWorkspace;
    if (!homeRoute && !threadRoute && !projectRoute)
        return;
    if (threadRecognized)
        root.setAttribute("data-equinox-surface", "thread");
    else if (projectRoute)
        root.setAttribute("data-equinox-surface", "project");
    else if (homeRoute && (previousSurface || !document.querySelector('[aria-label="Composer mode"]'))) {
        // A pending home still needs the common composer and palette rules.
        // Do not apply home greeting geometry until the new DOM proves it.
        root.setAttribute("data-equinox-surface", sameRoute && previousSurface === "home" ? "home" : "pending");
    }
    const options = update;
    const { identity, language, composition, pathname } = options;
    const agent = identity.name.trim();
    const human = language === "tr" ? "Sen" : "You";
    const agentInitial = Array.from(agent || "E")[0]?.toLocaleUpperCase(language) ?? "E";
    const url = (value) => "url(" + JSON.stringify(value) + ")";
    const agentImage = identity.avatar && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/u.test(identity.avatar) ? url(identity.avatar) : "none";
    const userUnit = '[data-chatgpt-search-unit-key$=":user"]';
    const userTurn = '[data-message-author-role="user"],:is(article,section)[data-turn="user"][data-testid]';
    const userBubble = '[data-user-message-bubble="true"],.bg-user-message.text-user-message';
    const userMessage = userTurn + "," + userBubble;
    const userEvidence = userUnit + "," + userMessage;
    const assistantMessage = '[data-chatgpt-search-unit-key$=":assistant"],[data-message-author-role="assistant"],:is(article,section)[data-turn="assistant"][data-testid]';
    const responseBody = '[data-response-body],[data-markdown-text-style="assistant-message"],[data-response-body] [data-chatgpt-selection-message-id]';
    const legacyProse = '.markdown';
    const proseEvidence = '[data-markdown-text-style="assistant-message"],.markdown,[data-response-body] [data-chatgpt-selection-message-id]';
    // The provider also puts data-mcp-app-portal-target on the entire
    // transcript. Only a portal inside an individual response is tool content.
    const activityOnly = '[class~="group/activity-header"],[data-response-body] [data-mcp-app-portal-target],.eq-run-host';
    const explicitMessage = [userUnit, userMessage, assistantMessage, responseBody].join(",");
    const speakerHeading = 'h4,[role="heading"][aria-level="4"]';
    const messageSelector = explicitMessage + "," + speakerHeading + "," + legacyProse;
    const turnWrapper = 'article,section,[data-testid^="conversation-turn-"],[data-virtualized-turn-content],[data-content-search-unit-key]';
    const inactiveRegion = 'dialog,[role="dialog"],[role="menu"],[hidden],[aria-hidden="true"],nav,aside';
    const greetingSelector = '[class*="Greeting-"]';
    const headingSelector = 'h1,[role="heading"][aria-level="1"]';
    const formSelector = "form[data-chatgpt-composer]";
    const homeLayoutSelector = '[class~="group/home-composer-layout"]';
    const homeChangeSelector = [greetingSelector, headingSelector, "form", "[data-homepage-takeover]"].join(",");
    // Provider conversation routes sometimes replace the app-shell main with
    // an ordinary <main>. Keep route/identity guards in syncSurface instead of
    // losing all avatars and message styling when that attribute is absent.
    const mainSelector = "[data-app-shell-main-surface], main, [role=main]";
    const profileSelector = '#app-shell-sidebar';
    const marker = '[data-equinox-role],[data-equinox-greeting],[data-equinox-home]';
    const marks = new Set();
    const cards = new Set();
    const changed = new Set();
    const visited = new Set();
    let main = null;
    let profile = null;
    let frame = 0;
    let profileChanged = true;
    let shellChanged = true;
    let discoveringTranscript = false;
    let homeChanged = true;
    let greeting = null;
    let greetingRegion = null;
    const homeRetries = [];
    function clearMark(element) {
        for (const attribute of ["role", "author", "initial", "greeting", "greeting-heading", "home"])
            element.removeAttribute("data-equinox-" + attribute);
        marks.delete(element);
    }
    function genuineProse(element) {
        return !element.closest(activityOnly + "," + inactiveRegion + "," + userEvidence) &&
            (Boolean(element.textContent?.trim()) || Boolean(element.querySelector("img,video,canvas,table,pre,[role=img]")));
    }
    function hasAssistantProse(element) {
        const nodes = [...(element.matches(proseEvidence) ? [element] : []), ...element.querySelectorAll(proseEvidence)];
        return nodes.some(genuineProse);
    }
    function clearCard(element) {
        element.removeAttribute("data-equinox-message-card");
        cards.delete(element);
    }
    function syncMessageCard(evidence) {
        if (!main?.contains(evidence) || evidence.closest(activityOnly + "," + inactiveRegion + "," + userEvidence))
            return;
        const slot = evidence.closest("[data-response-body]");
        const owner = evidence.closest(assistantMessage + ',[data-equinox-role="assistant"]');
        // Some late commentary is mounted directly beside the activity group,
        // without the preceding assistant unit. The provider's assistant
        // Markdown marker is sufficient; generic Markdown needs a real turn
        // inside the conversation and must still pass the user/activity guard.
        const attributedProse = evidence.matches('[data-markdown-text-style="assistant-message"]') ||
            (evidence.matches(legacyProse) && Boolean(evidence.closest("[data-content-search-turn-key]") &&
                evidence.closest("[data-chatgpt-conversation-selection-target]")));
        if (!slot && !owner && !attributedProse)
            return;
        const scope = slot ?? evidence;
        const prose = [...(scope.matches(proseEvidence) ? [scope] : []), ...scope.querySelectorAll(proseEvidence)]
            .filter(node => genuineProse(node) && !node.querySelector(activityOnly));
        // In mixed activity slots frame only their real prose children. In a
        // plain response preserve the provider's whole answer (including tables,
        // attachments and structured blocks) in one card.
        const mixed = Boolean(slot?.querySelector(activityOnly));
        const candidates = slot && !mixed && prose.length && genuineProse(slot)
            ? [slot]
            : prose.filter(node => !prose.some(parent => parent !== node && parent.contains(node)));
        const previous = [
            ...(scope.hasAttribute("data-equinox-message-card") ? [scope] : []),
            ...scope.querySelectorAll("[data-equinox-message-card]"),
        ];
        for (const old of previous)
            if (!candidates.includes(old))
                clearCard(old);
        for (const candidate of candidates) {
            if (candidate.parentElement?.closest("[data-equinox-message-card]"))
                continue;
            for (const child of candidate.querySelectorAll("[data-equinox-message-card]"))
                clearCard(child);
            candidate.setAttribute("data-equinox-message-card", "");
            cards.add(candidate);
        }
    }
    // Provider streaming/partial-final wrappers may become display:contents.
    // Those wrappers cannot paint the avatar pseudo-elements. Prefer the
    // semantic assistant unit, but fall back to a real assistant prose box.
    function assistantBox(element) {
        const display = getComputedStyle(element).display;
        return display !== "contents" && display !== "none";
    }
    function mark(element, role) {
        if (!main?.contains(element) || element === main || element.closest(inactiveRegion))
            return false;
        if (role === "assistant" && (element.matches(userEvidence) || element.querySelector(userEvidence) || !hasAssistantProse(element) || !assistantBox(element)))
            return false;
        const current = element.closest("[data-equinox-role]");
        if (current && current !== element) {
            if (current.getAttribute("data-equinox-role") !== role)
                return false;
            if (role !== "assistant" || assistantBox(current))
                return true;
            clearMark(current);
        }
        const nested = [...element.querySelectorAll("[data-equinox-role]")];
        if (nested.some(turn => turn.getAttribute("data-equinox-role") !== role))
            return false;
        for (const turn of nested)
            clearMark(turn);
        element.setAttribute("data-equinox-role", role);
        element.setAttribute("data-equinox-author", role === "assistant" ? (agent || "Equinox") : human);
        element.setAttribute("data-equinox-initial", role === "assistant" ? agentInitial : human.charAt(0));
        marks.add(element);
        return true;
    }
    function speakerRole(heading) {
        // Some provider renderers supply a visually hidden heading in place of
        // the normal author attributes. Never interpret a visible message heading.
        const rect = heading.getBoundingClientRect();
        if (!heading.getClientRects().length ||
            (rect.width > 4 && rect.height > 4 && !heading.classList.contains("sr-only")))
            return null;
        const label = heading.textContent?.trim().replace(/:$/u, "");
        if (label === "You said")
            return "user";
        if (label === "ChatGPT said")
            return "assistant";
        return null;
    }
    function syncMessage(evidence) {
        if (!main?.contains(evidence))
            return;
        if (evidence.matches(responseBody + "," + legacyProse))
            syncMessageCard(evidence);
        if (evidence.matches(speakerHeading)) {
            const speaker = speakerRole(evidence);
            const wrapper = speaker ? evidence.closest(turnWrapper) : null;
            if (!speaker || !wrapper || wrapper.querySelector(explicitMessage))
                return;
            // A common wrapper sometimes owns both sides of the exchange.
            const headings = [...wrapper.querySelectorAll(speakerHeading)].filter(heading => speakerRole(heading));
            if (headings.length === 1)
                mark(wrapper, speaker);
            return;
        }
        const user = evidence.closest(userUnit);
        if (user && (user.matches(userMessage) || user.querySelector(userMessage))) {
            mark(user, "user");
            return;
        }
        if (evidence.matches(userMessage)) {
            const wrapper = evidence.closest('[data-message-author-role="user"]') ??
                evidence.closest(userTurn) ?? evidence.closest('[class~="group/user-message"]');
            if (wrapper)
                mark(wrapper, "user");
            else {
                const parent = evidence.parentElement;
                if (parent && !parent.querySelector(assistantMessage + "," + responseBody))
                    mark(parent, "user");
            }
            return;
        }
        const isResponseBody = evidence.matches(responseBody) ||
            (evidence.matches(legacyProse) && Boolean(evidence.closest(assistantMessage + ",[data-response-body]")));
        if (!isResponseBody && !evidence.matches(assistantMessage))
            return;
        if (isResponseBody && !evidence.textContent?.trim() &&
            !evidence.querySelector("iframe,button,img,video,canvas,[data-mcp-app-portal-target]"))
            return;
        // Tool summaries and invisible placeholder responses are not additional
        // speaker messages. Explicit assistant units remain the preferred owner.
        if (isResponseBody && evidence.closest('[class~="group/activity-header"]'))
            return;
        if (evidence.matches('[data-response-body]') && evidence.closest('[data-spacing="activity"]') &&
            !evidence.querySelector(':scope > [data-chatgpt-selection-message-id], [data-markdown-text-style="assistant-message"], .markdown, :scope > [data-mcp-app-portal-target]'))
            return;
        const attributed = evidence.closest(assistantMessage);
        // A partial final can replace the wrapper while retaining the genuine
        // Markdown body. Try each actual answer-only box; an unusable preferred
        // wrapper must not prevent the prose itself from receiving its avatar.
        const candidates = [attributed, evidence.closest('[data-content-search-unit-key]'),
            evidence.closest('[data-response-body]'), evidence.parentElement, evidence];
        for (const candidate of new Set(candidates)) {
            if (candidate && mark(candidate, "assistant"))
                break;
        }
    }
    function syncBranch(branch) {
        if (!main?.contains(branch) || visited.has(branch))
            return;
        visited.add(branch);
        if (branch.hasAttribute("data-equinox-message-card") &&
            (!genuineProse(branch) || !hasAssistantProse(branch) || branch.querySelector(activityOnly)))
            clearCard(branch);
        if (branch.matches(messageSelector))
            syncMessage(branch);
        for (const element of branch.querySelectorAll(messageSelector))
            syncMessage(element);
    }
    function syncProfile() {
        if (!profile)
            return; // The sidebar can unmount while the account is still signed in.
        const image = profile?.querySelector('nav[data-app-navigation-rail] button[aria-haspopup="menu"] img')
            ?? profile?.querySelector('[data-sidebar-flat] button[aria-haspopup="menu"].absolute + div.pointer-events-none img.rounded-full')
            ?? profile?.querySelector('button[aria-label="Open profile menu" i] img')
            ?? profile?.querySelector('button[aria-haspopup="menu"] img[class~="rounded-full"]');
        const src = image?.currentSrc || image?.getAttribute("src") || "";
        const valid = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/u.test(src) || /^(?:blob:)?https:\/\//u.test(src);
        root.style.setProperty("--eq-human-avatar", valid ? url(src) : "none");
        root.setAttribute("data-equinox-human-photo", String(valid));
    }
    function syncSurface() {
        if (projectRoute) {
            // Projects have their own heading and history list, but the same
            // signed-in composer. Never decorate their heading as a greeting.
            const guest = document.querySelector('form[data-logged-out]:is([data-chatgpt-composer],[data-mobile-composer])');
            if (guest)
                root.removeAttribute("data-equinox-surface");
            else
                root.setAttribute("data-equinox-surface", "project");
            return;
        }
        if (threadRoute) {
            // The admitted conversation route owns the base theme. Speaker styling
            // still requires message evidence, which may mount in a separate region.
            if (root.getAttribute("data-equinox-surface") !== "thread") {
                root.setAttribute("data-equinox-surface", "thread");
            }
            return;
        }
        // A first turn can mount before the navigation from home to /c/ completes,
        // and can stay on / for temporary chats. Trust the actual transcript.
        if (!homeChanged && (threadRecognized || changed.size === 0))
            return;
        const temporary = new URLSearchParams(location.search).get("temporary-chat") === "true";
        const visible = (element) => element.getClientRects().length > 0 &&
            getComputedStyle(element).visibility === "visible" &&
            !element.closest('[hidden],[aria-hidden="true"],dialog,[role="dialog"],nav,aside');
        // Home can keep the last transcript mounted and render the greeting
        // as a sibling of the composer. Resolve the active form and heading
        // from the visible signed-in surface instead of the transcript's root.
        const forms = [...document.querySelectorAll(formSelector)].filter(element => visible(element) && !element.closest("[data-homepage-takeover]") &&
            !element.hasAttribute("data-logged-out") &&
            (element.matches('[data-composer-placement="home"]') || element.closest(homeLayoutSelector)));
        const home = Boolean(profile && forms.length === 1);
        const interactive = 'button,a,input,textarea,select,[role="button"],[contenteditable="true"]';
        const isPlainGreeting = (element) => visible(element) && !element.querySelector(interactive);
        const greetingScope = home && !temporary ? document : null;
        const primaryHeadings = greetingScope ? [...greetingScope.querySelectorAll(greetingSelector)].filter(element => Boolean(element.closest('[class*="GreetingRegion-"]') && isPlainGreeting(element))) : [];
        const alternateHeadings = primaryHeadings.length !== 1 && greetingScope
            ? [...greetingScope.querySelectorAll(headingSelector)].filter(isPlainGreeting) : [];
        const candidate = primaryHeadings.length === 1 ? primaryHeadings[0]
            : alternateHeadings.length === 1 ? alternateHeadings[0] : null;
        const signedOut = Boolean(document.querySelector('form[data-logged-out]:is([data-chatgpt-composer],[data-mobile-composer])'));
        // A visible home form and heading are stronger evidence than old turns
        // that the provider leaves mounted during the transition back to home.
        if (!signedOut && !candidate && main?.querySelector(explicitMessage)) {
            if (!threadRecognized) {
                threadRecognized = true;
                changed.add(main);
            }
            root.setAttribute("data-equinox-surface", "thread");
            return;
        }
        if (signedOut) {
            threadRecognized = false;
            root.removeAttribute("data-equinox-surface");
        }
        else if (!home) {
            // Absence of the composer during a React transition is not evidence
            // that a previously recognized Assistant surface has gone away.
            // Removing this marker drops both the palette and composer geometry.
            if (!root.hasAttribute("data-equinox-surface") && profile &&
                document.querySelector('form[data-chatgpt-composer]:not([data-logged-out])')) {
                root.setAttribute("data-equinox-surface", "pending");
            }
            return;
        }
        else {
            threadRecognized = false;
            root.setAttribute("data-equinox-surface", "home");
        }
        if (greeting)
            clearMark(greeting);
        if (greetingRegion)
            clearMark(greetingRegion);
        greeting = greetingRegion = null;
        if (!candidate || signedOut)
            return;
        const region = candidate.closest('[class*="GreetingRegion-"]');
        greeting = candidate;
        greetingRegion = region;
        if (primaryHeadings.length !== 1)
            candidate.setAttribute("data-equinox-greeting-heading", "");
        candidate.setAttribute("data-equinox-initial", agentInitial);
        candidate.setAttribute("data-equinox-greeting", agent
            ? (language === "tr" ? agent + " ile çalış" : "Work with " + agent)
            : (language === "tr" ? "Nasıl yardımcı olabilirim?" : "How can I help?"));
        marks.add(candidate);
        if (region) {
            region.setAttribute("data-equinox-home", "");
            marks.add(region);
        }
    }
    function flush() {
        frame = 0;
        if (world.__equinoxDecoration?.generation !== generation)
            return;
        if (!root.isConnected)
            return;
        if (location.pathname !== pathname) {
            // A same-document navigation can reach the renderer before Electron
            // reports it. Reconcile from this document rather than dropping styling.
            decorateProviderIdentity({ ...options, pathname: location.pathname }, generation);
            return;
        }
        if (shellChanged || (discoveringTranscript && changed.size > 0))
            bindRoots();
        if (profileChanged)
            syncProfile();
        syncSurface();
        if (threadRecognized) {
            for (const card of cards)
                if (!card.isConnected)
                    clearCard(card);
            // The provider recycles whole turn wrappers on completion. A marked
            // assistant wrapper can subsequently contain a user unit or no longer
            // own any response; remove the stale speaker before re-evaluating.
            for (const element of marks) {
                if (element.getAttribute("data-equinox-role") !== "assistant")
                    continue;
                if (!element.isConnected || element.matches(userEvidence) || element.querySelector(userEvidence) ||
                    !hasAssistantProse(element) || !assistantBox(element)) {
                    clearMark(element);
                    if (element.isConnected)
                        changed.add(element);
                }
            }
            for (const branch of changed)
                syncBranch(branch);
        }
        changed.clear();
        visited.clear();
        shellChanged = profileChanged = homeChanged = false;
    }
    const observer = new MutationObserver(records => {
        let invalidatedVisibleMark = false;
        const invalidate = (element) => {
            if (element.isConnected) {
                invalidatedVisibleMark = true;
                changed.add(element);
            }
            clearMark(element);
        };
        for (const record of records) {
            const target = record.target instanceof Element ? record.target : record.target.parentElement;
            if (!target) {
                shellChanged = true;
                continue;
            }
            if (!main?.isConnected || (profile && !profile.isConnected) || (!main?.contains(target) && !profile?.contains(target))) {
                shellChanged = true;
                continue;
            }
            if (profile?.contains(target)) {
                profileChanged = true;
                continue;
            }
            if (!main?.contains(target) || target.closest('[data-equinox-activity-ui]'))
                continue;
            if (record.type === "characterData") {
                const response = target.closest(responseBody + "," + legacyProse);
                if (response && (!response.closest("[data-equinox-message-card]") || !genuineProse(response)))
                    changed.add(response);
                continue;
            }
            if (record.type === "attributes") {
                if (["data-talvt-turn-state", "data-content-search-turn-key", "data-turn-key", "data-content-search-unit-key"].includes(record.attributeName ?? "")) {
                    const scope = target.closest('[data-content-search-turn-key]') ?? target.closest('[data-turn-key]');
                    if (scope) {
                        changed.add(scope);
                        invalidatedVisibleMark = true;
                    }
                }
                const oldMark = target.closest(marker);
                if (oldMark && oldMark.hasAttribute("data-equinox-role")) {
                    invalidate(oldMark);
                    const parent = oldMark.parentElement;
                    // Re-evaluate the reused wrapper, without walking up to the whole thread.
                    changed.add(parent?.matches(messageSelector) ? parent : oldMark);
                }
                changed.add(target);
                const card = target.closest("[data-equinox-message-card]");
                if (card)
                    changed.add(card);
                const slot = target.closest("[data-response-body]");
                if (slot)
                    changed.add(slot);
                if (homeRoute && ["data-chatgpt-composer", "data-composer-placement", "data-homepage-takeover", "data-logged-out"].includes(record.attributeName ?? "")) {
                    homeChanged = true;
                }
                continue;
            }
            for (const node of record.addedNodes) {
                if (!(node instanceof Element))
                    continue;
                if (node.matches(messageSelector) || !node.closest("[data-equinox-role]"))
                    changed.add(node);
                if (homeRoute && (node.matches(homeChangeSelector) || node.querySelector(homeChangeSelector)))
                    homeChanged = true;
            }
            for (const node of record.removedNodes) {
                if (!(node instanceof Element))
                    continue;
                if (node.matches(marker))
                    invalidate(node);
                for (const element of node.querySelectorAll(marker))
                    invalidate(element);
                const wrapper = target.closest('[data-equinox-role]');
                if (node.matches(messageSelector) || node.querySelector(messageSelector)) {
                    const scope = target.closest('[data-content-search-turn-key]') ?? target.closest('[data-turn-key]');
                    if (scope) {
                        changed.add(scope);
                        invalidatedVisibleMark = true;
                    }
                }
                if (wrapper && (node.matches(messageSelector) || node.querySelector(messageSelector))) {
                    invalidate(wrapper);
                    changed.add(wrapper);
                }
                if (homeRoute && (node.matches(homeChangeSelector) || node.querySelector(homeChangeSelector)))
                    homeChanged = true;
            }
            const response = target.closest("[data-response-body]");
            if (response && (!response.closest("[data-equinox-message-card]") ||
                record.removedNodes.length || response.querySelector(activityOnly)))
                changed.add(response);
            const card = target.closest("[data-equinox-message-card]");
            if (card && record.removedNodes.length)
                changed.add(card);
            const wrapper = target.closest('[data-chatgpt-search-unit-key$=":user"],[data-content-search-unit-key],[data-message-author-role],[data-response-body]');
            if (wrapper && !wrapper.hasAttribute("data-equinox-role"))
                changed.add(wrapper);
        }
        // Reconcile destructive changes within this mutation batch, before
        // the browser can paint a frame without the existing decoration.
        // Ordinary streaming additions still use the coalesced frame path.
        if (shellChanged || homeChanged || invalidatedVisibleMark || location.pathname !== pathname) {
            if (frame)
                cancelAnimationFrame(frame);
            flush();
        }
        else if (!frame && (profileChanged || changed.size))
            frame = requestAnimationFrame(flush);
    });
    function bindRoots() {
        const shell = document.querySelector("[data-app-shell-main-surface]") ?? document.querySelector(mainSelector);
        const evidence = [...document.querySelectorAll(messageSelector)].find(element => !element.closest(inactiveRegion) &&
            (element.matches(speakerHeading) ? speakerRole(element) : element.getClientRects().length > 0));
        const thread = document.getElementById("thread");
        const nextMain = shell && (!evidence || shell.contains(evidence)) ? shell
            : thread && (!evidence || thread.contains(evidence)) ? thread
                : evidence ? document.body : shell;
        const nextProfile = document.querySelector(profileSelector);
        const nextDiscovery = threadRoute && !evidence;
        if (nextMain === main && nextProfile === profile && nextDiscovery === discoveringTranscript && (main || profile))
            return;
        if (main !== nextMain) {
            for (const element of marks)
                clearMark(element);
            for (const card of cards)
                clearCard(card);
            changed.clear();
            if (nextMain)
                changed.add(nextMain);
            homeChanged = true;
        }
        if (profile !== nextProfile)
            homeChanged = true;
        main = nextMain;
        profile = nextProfile;
        discoveringTranscript = nextDiscovery;
        profileChanged = true;
        observer.disconnect();
        if (!main || discoveringTranscript) {
            // The first turn can mount beside the shell's main, not inside it.
            // Once the actual transcript is found, narrow the observer
            // back to its subtree and the host's direct wrapper replacements.
            observer.observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [
                    "data-chatgpt-search-unit-key", "data-user-message-bubble", "data-response-body", "data-markdown-text-style", "data-chatgpt-selection-message-id", "data-mcp-app-portal-target",
                    "data-message-author-role", "data-turn", "data-testid", "data-chatgpt-composer", "data-talvt-turn-state", "data-content-search-turn-key", "data-turn-key", "data-content-search-unit-key",
                    "data-composer-placement", "data-homepage-takeover", "data-logged-out",
                ] });
            return;
        }
        if (profile)
            observer.observe(profile, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "srcset"] });
        observer.observe(main, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [
                "data-chatgpt-search-unit-key", "data-user-message-bubble", "data-response-body", "data-markdown-text-style", "data-chatgpt-selection-message-id", "data-mcp-app-portal-target",
                "data-message-author-role", "data-turn", "data-testid", "data-talvt-turn-state", "data-content-search-turn-key", "data-turn-key", "data-content-search-unit-key",
                "data-chatgpt-composer", "data-composer-placement", "data-homepage-takeover", "data-logged-out",
            ] });
        // Observe wrapper replacement along each ancestry path, not its descendants.
        for (const start of [main, profile])
            for (let parent = start?.parentNode; parent; parent = parent.parentNode) {
                if (parent !== main && parent !== profile)
                    observer.observe(parent, { childList: true });
            }
    }
    root.style.setProperty("--eq-agent-avatar", agentImage);
    root.setAttribute("data-equinox-agent-photo", String(agentImage !== "none"));
    root.setAttribute("data-equinox-home-style", composition);
    decoration.dispose = () => {
        observer.disconnect();
        if (frame)
            cancelAnimationFrame(frame);
        for (const timer of homeRetries)
            window.clearTimeout(timer);
        for (const element of marks)
            clearMark(element);
        for (const card of cards)
            clearCard(card);
        for (const name of ["surface", "home-style", "agent-photo", "human-photo"])
            root.removeAttribute("data-equinox-" + name);
        clearWorkspace();
        for (const name of ["agent-avatar", "human-avatar"])
            root.style.removeProperty("--eq-" + name);
    };
    flush();
    if (homeRoute && !greeting) {
        // The first DOM commit may still be showing the previous page. These
        // bounded retries cover provider hydration that changes visibility only.
        for (const delay of [150, 600, 1_500, 3_000]) {
            homeRetries.push(window.setTimeout(() => {
                if (greeting || world.__equinoxDecoration !== decoration)
                    return;
                homeChanged = shellChanged = true;
                if (!frame)
                    frame = requestAnimationFrame(flush);
            }, delay));
        }
    }
}
const providerPermissions = new Map();
const providerDownloads = new Map();
const providerDownloadSessions = new WeakSet();
export function createEmbeddedChat(win, initialLanguage = "en", initialIdentity = { name: "", avatar: null }, initialAccent = "#8B6CF0", composition = "portrait", onLoadState = () => { }, onBudget = () => { }, diagnoseActivity = false, history, onConversationChanged = () => { }, options = {}) {
    let language = initialLanguage;
    const layoutDiagnostics = new Set();
    const isolated = session.fromPartition("persist:equinox-chatgpt-web-pilot");
    // Electron's default UA adds a non-browser product token to the actual
    // Chromium build. Use that Chromium build's normal browser UA for this
    // single provider-only partition, including service-worker requests.
    // No OS, Chromium version, credentials or request header is invented.
    const providerUserAgent = isolated.getUserAgent().replace(/\sElectron\/[^\s]+(?=\s|$)/, "");
    isolated.setUserAgent(providerUserAgent);
    const view = new WebContentsView({
        webPreferences: {
            preload: fileURLToPath(new URL("./chatgpt-commentary-preload.cjs", import.meta.url)),
            session: isolated, sandbox: true, contextIsolation: true,
            nodeIntegration: false, nodeIntegrationInWorker: false,
            nodeIntegrationInSubFrames: false, webviewTag: false,
            webSecurity: true, allowRunningInsecureContent: false,
            spellcheck: true, devTools: false, backgroundThrottling: false,
        },
    });
    const providerContents = view.webContents;
    installContextMenu(win, providerContents, () => language);
    let disposed = false;
    const diagnosticTimers = new Set();
    function scheduleDiagnostic(callback, delay) {
        if (disposed || providerContents.isDestroyed())
            return;
        const timer = setTimeout(() => {
            diagnosticTimers.delete(timer);
            if (!disposed && !providerContents.isDestroyed())
                callback();
        }, delay);
        diagnosticTimers.add(timer);
        timer.unref();
    }
    view.setBorderRadius(0);
    // Only this exact provider view can request a basic clipboard write or an
    // audio-only microphone grant. No camera, screen capture, clipboard read,
    // notifications, or arbitrary-origin permission escalation is permitted.
    let microphoneGranted = false;
    let microphonePromptOpen = false;
    const approvedFileWrites = new Set();
    const askMicrophonePermission = async () => {
        if (microphoneGranted)
            return true;
        if (microphonePromptOpen || win.isDestroyed())
            return false;
        microphonePromptOpen = true;
        try {
            const { response } = await dialog.showMessageBox(win, {
                type: "question",
                title: language === "tr" ? "ChatGPT mikrofon izni" : "ChatGPT microphone access",
                message: language === "tr"
                    ? "ChatGPT'nin bu pencerede mikrofonu kullanmasına izin verilsin mi?"
                    : "Allow ChatGPT to use your microphone in this window?",
                detail: language === "tr"
                    ? "Yalnızca bu pencerede geçerlidir. İzin verirsen ChatGPT sayfası yenilenir ve sesli görüşme başlattığında mikrofon etkinleşebilir. Kamera ve ekran paylaşımı engelli kalır."
                    : "This applies only to this window. The ChatGPT page reloads after approval and may use your microphone when you start voice. Camera and screen capture remain blocked.",
                buttons: language === "tr" ? ["İzin ver", "Vazgeç"] : ["Allow", "Cancel"],
                defaultId: 1, cancelId: 1, noLink: true,
            });
            microphoneGranted = response === 0 && !win.isDestroyed() && !providerContents.isDestroyed();
            return microphoneGranted;
        }
        catch {
            return false;
        }
        finally {
            microphonePromptOpen = false;
        }
    };
    const isProviderView = (contents, origin) => !disposed && !providerContents.isDestroyed() && contents?.id === providerContents.id && isChatGPTOrigin(origin);
    const checkPermission = (contents, permission, requestingOrigin, details) => {
        if (options.worker || !isProviderView(contents, requestingOrigin))
            return false;
        if (permission === "clipboard-sanitized-write")
            return true;
        if (permission === "fileSystem") {
            return details.fileAccessType === "writable" && !details.isDirectory &&
                !!details.filePath && approvedFileWrites.has(details.filePath);
        }
        return permission === "media" && microphoneGranted && details.mediaType === "audio";
    };
    const requestPermission = (contents, permission, reply, details) => {
        if (options.worker || !isProviderView(contents, details.requestingUrl)) {
            reply(false);
            return;
        }
        if (permission === "clipboard-sanitized-write") {
            reply(true);
            return;
        }
        if (permission === "fileSystem") {
            const request = details;
            const file = request.filePath;
            if (win.isDestroyed() || providerContents.isDestroyed() || request.fileAccessType !== "writable" || request.isDirectory ||
                !file || !path.isAbsolute(file)) {
                reply(false);
                return;
            }
            if (approvedFileWrites.has(file)) {
                reply(true);
                return;
            }
            // Chromium's File System Access API has its own permission gate,
            // distinct from Electron's ordinary will-download Save dialog.
            void dialog.showMessageBox(win, {
                type: "question",
                title: language === "tr" ? "ChatGPT dosya kaydetme izni" : "ChatGPT save-file permission",
                message: language === "tr"
                    ? "ChatGPT'nin seçilen dosyaya yazmasına izin verilsin mi?"
                    : "Allow ChatGPT to write to the selected file?",
                detail: file,
                buttons: language === "tr" ? ["İzin ver", "Vazgeç"] : ["Allow", "Cancel"],
                defaultId: 1, cancelId: 1, noLink: true,
            }).then(({ response }) => {
                const accepted = response === 0 && !win.isDestroyed() && !providerContents.isDestroyed();
                if (accepted)
                    approvedFileWrites.add(file);
                reply(accepted);
            }).catch(() => reply(false));
            return;
        }
        if (permission !== "media") {
            reply(false);
            return;
        }
        const mediaTypes = "mediaTypes" in details ? details.mediaTypes : undefined;
        if (!mediaTypes || mediaTypes.length !== 1 || mediaTypes[0] !== "audio") {
            reply(false);
            return;
        }
        void askMicrophonePermission().then(reply).catch(() => reply(false));
    };
    const contentsId = providerContents.id;
    providerPermissions.set(contentsId, { check: checkPermission, request: requestPermission });
    isolated.setPermissionCheckHandler((contents, ...args) => providerPermissions.get(contents?.id ?? -1)?.check(contents, ...args) ?? false);
    isolated.setPermissionRequestHandler((contents, permission, reply, details) => {
        const policy = providerPermissions.get(contents.id);
        if (policy)
            policy.request(contents, permission, reply, details);
        else
            reply(false);
    });
    // A real file chooser can attach files; downloaded ChatGPT attachments must
    // additionally use Electron's native Save dialog rather than a silent path.
    const onDownload = (event, item, contents) => {
        // CDN/blob download URLs may differ from the provider's origin. Electron
        // explicitly documents getInitiatorOrigin() as the security identity.
        // Never trust top-level WebContents alone: untrusted subframes could
        // otherwise initiate their own file downloads under ChatGPT's page.
        if (contents.id !== contentsId)
            return;
        if (options.worker || !isChatGPTOrigin(contents.getURL()) ||
            item.getInitiatorOrigin() !== CHATGPT) {
            event.preventDefault();
            return;
        }
        item.setSaveDialogOptions({
            title: language === "tr" ? "ChatGPT dosyasını kaydet" : "Save ChatGPT download",
        });
    };
    providerDownloads.set(contentsId, onDownload);
    if (!providerDownloadSessions.has(isolated)) {
        providerDownloadSessions.add(isolated);
        isolated.on("will-download", (event, item, contents) => {
            const handler = providerDownloads.get(contents.id);
            if (handler)
                handler(event, item, contents);
            else
                event.preventDefault();
        });
    }
    view.setVisible(false);
    let chatVisible = false;
    let projectedPresentation = false;
    let attached = false;
    const [initialWidth = 980, initialHeight = 700] = win.getContentSize();
    view.setBounds({ x: 0, y: 0, width: Math.max(1, initialWidth), height: Math.max(1, initialHeight) });
    // On macOS, a hidden attached Chromium view can still leak stale AX
    // descendants into the host window. Keep inactive WebContents alive at
    // their existing viewport size, but attach only for presentation.
    const detachHiddenViews = process.platform === "darwin";
    if (!detachHiddenViews) {
        win.contentView.addChildView(view);
        attached = true;
    }
    const continuity = createNativeChatContinuity(win, providerContents, () => chatVisible || projectedPresentation, onBudget, options.worker === true, options.savedIdentity, options.onTabState, options.reviewer === true, () => chatVisible, options.hasNativeDraft);
    const assistantProvider = createAssistantProviderAdapter(providerContents);
    const syncViewBackground = () => {
        if (!providerContents.isDestroyed())
            view.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#161822" : "#f8faff");
    };
    syncViewBackground();
    nativeTheme.on("updated", syncViewBackground);
    // A provider link opens inside this webview if it is a supported provider
    // origin; otherwise open the person's normal browser only after an explicit
    // native confirmation. Never grant remote content shell/OS or Equinox IPC.
    let externalPromptOpen = false;
    const offerExternalLink = (value) => {
        if (externalPromptOpen || win.isDestroyed())
            return;
        const destination = permittedExternalLink(value);
        if (!destination)
            return;
        externalPromptOpen = true;
        void dialog.showMessageBox(win, {
            type: "question",
            title: language === "tr" ? "Bağlantıyı tarayıcıda aç" : "Open link in browser",
            message: language === "tr"
                ? "Bu bağlantı varsayılan tarayıcıda açılsın mı?"
                : "Open this link in your default browser?",
            detail: destination.slice(0, 512),
            buttons: language === "tr" ? ["Aç", "Vazgeç"] : ["Open", "Cancel"],
            defaultId: 1, cancelId: 1, noLink: true,
        }).then(({ response }) => {
            if (response !== 0 || win.isDestroyed())
                return;
            void shell.openExternal(destination).catch(() => { });
        }).catch(() => { }).finally(() => { externalPromptOpen = false; });
    };
    let authWindow = null;
    const openAuthentication = () => {
        if (authWindow && !authWindow.isDestroyed()) {
            authWindow.focus();
            return;
        }
        authWindow = openProviderAuthentication(win, isolated, language, () => {
            authWindow = null;
            if (!disposed && !win.isDestroyed() && !providerContents.isDestroyed())
                openProvider();
        });
    };
    let workerPinnedUrl = options.worker ? options.initialUrl ?? null : null;
    function workerRouteAllowed(value) {
        try {
            const url = new URL(value);
            return url.origin === CHATGPT && !url.username && !url.password && !url.search && !url.hash &&
                (workerPinnedUrl ? url.origin + url.pathname.replace(/\/$/u, "") === workerPinnedUrl : url.pathname === "/" || /^\/c\/[A-Za-z0-9-]{8,160}\/?$/u.test(url.pathname));
        }
        catch {
            return false;
        }
    }
    providerContents.setWindowOpenHandler(({ url }) => {
        if (options.worker)
            return { action: "deny" };
        if (url === SIGN_IN_URL) {
            openAuthentication();
            return { action: "deny" };
        }
        if (isEmbeddedGoogleAuth(url))
            warnGoogleRestriction(win, language);
        else if (admitted(url))
            void providerContents.loadURL(url).catch(() => { });
        else
            offerExternalLink(url);
        return { action: "deny" };
    });
    providerContents.on("will-navigate", (event) => {
        const { url } = event;
        if (options.worker && !workerRouteAllowed(url)) {
            event.preventDefault();
            return;
        }
        if (url === SIGN_IN_URL) {
            event.preventDefault();
            openAuthentication();
            return;
        }
        if (admitted(url))
            return;
        event.preventDefault();
        if (isEmbeddedGoogleAuth(url))
            warnGoogleRestriction(win, language);
        else
            offerExternalLink(url);
    });
    // A redirect is not an intentional external-link click. Block it without
    // showing an external-launch prompt.
    providerContents.on("will-redirect", (event) => {
        const { url } = event;
        if (options.worker ? !workerRouteAllowed(url) : !admitted(url)) {
            event.preventDefault();
            if (!options.worker && isEmbeddedGoogleAuth(url))
                warnGoogleRestriction(win, language);
        }
    });
    let identity = initialIdentity;
    let accent = initialAccent;
    let bounds = null;
    let loadState = "loading";
    let loadTimeout;
    let decorationGeneration = 0;
    let activityGeneration = 0;
    let decoratedPath = null;
    let documentGeneration = 0;
    let documentReady = false;
    let providerStyleReady = null;
    let styleInstalled = false;
    let loadFailure = null;
    let openAttempt = 0;
    let revealGeneration = 0;
    let preparingReveal = false;
    let revealTimeout;
    const syncSignInGate = async () => {
        if (disposed || providerContents.isDestroyed() || !isChatGPTOrigin(providerContents.getURL()))
            return;
        const code = "(" + renderAssistantSignInGate.toString() + ")(" + JSON.stringify(language) + "," + JSON.stringify(accent) + ")";
        await providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code }]).catch(() => { });
    };
    const applyActivity = (pathname) => {
        const revision = ++activityGeneration;
        const recording = history?.status().enabled === true && history.status().available;
        const activityCode = "(" + decorateNativeToolActivity.toString() + ")(" + JSON.stringify({ pathname, language, recording }) + "," + revision + ");"
            + (recording ? "if(location.pathname.replace(/\\/+$/u,'')===" + JSON.stringify(pathname.replace(/\/+$/u, "")) +
                "){window.__equinoxRunTimeline?.restore(" + JSON.stringify(history.read(pathname)) + ");}" : "");
        return providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code: activityCode }]).then(() => true, () => false);
    };
    function refreshProjectedActivity() {
        if (!projectedPresentation || disposed || providerContents.isDestroyed() || !documentReady || !isChatGPTOrigin(providerContents.getURL()))
            return;
        void applyActivity(new URL(providerContents.getURL()).pathname);
    }
    const applyIdentity = async (visible = chatVisible, navigationURL) => {
        if (disposed || providerContents.isDestroyed())
            return false;
        const url = navigationURL ?? providerContents.getURL();
        if (!isChatGPTOrigin(url))
            return admitted(url);
        decoratedPath = visible ? new URL(url).pathname : null;
        const update = decoratedPath === null ? null : { identity, language, accent, composition, pathname: decoratedPath };
        const revision = ++decorationGeneration;
        const code = "(" + decorateProviderIdentity.toString() + ")(" + JSON.stringify(update) + "," + revision + ");"
            + (update ? "window.__equinoxDecoration?.generation===" + revision + " && location.pathname===" + JSON.stringify(update.pathname) + " && document.documentElement.hasAttribute('data-equinox-workspace')" : "true");
        const decorated = providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code }]).then(value => value === true, () => false);
        // Only fixed renderer-local DOM enhancements run in the provider main
        // world. No model contents or React objects are returned to Local.
        const composerUpdate = update ? { pathname: update.pathname, language: update.language } : null;
        const composerCode = "(" + decorateNativeComposerEnhancements.toString() + ")(" +
            JSON.stringify(composerUpdate) + "," + revision + ",(" + readNativeModelSelection.toString() + "));";
        const composerReady = providerContents.mainFrame.executeJavaScript(composerCode).then(() => true, () => false);
        let activityReady = Promise.resolve(true);
        // Settings, Control Center and minimize temporarily detach the same
        // provider view. Its route-local activity must survive that transition.
        // The renderer disposes on route change; a full navigation destroys
        // its isolated world. No activity data crosses either boundary.
        if (update)
            activityReady = applyActivity(update.pathname);
        if (diagnoseActivity && update) {
            // Source-only bounded aggregate diagnostics, never tool or chat contents.
            scheduleDiagnostic(() => {
                if (decorationGeneration !== revision || !chatVisible)
                    return;
                void providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code: "window.__equinoxRunTimeline?.inspect() ?? null" }]).then((value) => {
                    if (disposed || providerContents.isDestroyed() || !value || typeof value !== "object")
                        return;
                    const sample = value;
                    const keys = ["frames", "candidates", "requests", "replies", "accepted"];
                    if (!keys.every(key => Number.isSafeInteger(sample[key]) && Number(sample[key]) >= 0 && Number(sample[key]) <= 10000))
                        return;
                    if (Number(sample.frames) > 0)
                        console.info("[Equinox Native Activity]", JSON.stringify(Object.fromEntries(keys.map(key => [key, sample[key]]))));
                }).catch(() => { });
            }, 20_000);
        }
        const [identityReady] = await Promise.all([decorated, activityReady, composerReady]);
        if (diagnoseActivity && update && identityReady) {
            scheduleDiagnostic(() => {
                if (decorationGeneration !== revision || !chatVisible)
                    return;
                void providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code: "(" + inspectAssistantLayout.toString() + ")(" + JSON.stringify(HOME_STYLED_ROW) + ")" }]).then(value => {
                    if (disposed || providerContents.isDestroyed() || !value || (value.surface !== "home" && value.surface !== "thread" && value.surface !== "project") || layoutDiagnostics.has(value.surface))
                        return;
                    const serialized = JSON.stringify(value);
                    if (serialized.length > 18000)
                        return;
                    layoutDiagnostics.add(value.surface);
                    console.info("[Equinox Assistant Layout]", serialized);
                    // GUI launches may discard stdout. Keep a single bounded private
                    // geometry snapshot per surface, never follow a diagnostic symlink.
                    void (async () => {
                        const file = path.join(app.getPath("logs"), "assistant-layout-" + value.surface + ".json");
                        const handle = await open(file, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | fsConstants.O_NOFOLLOW, 0o600);
                        try {
                            await handle.writeFile(serialized, "utf8");
                        }
                        finally {
                            await handle.close();
                        }
                    })().catch(() => { });
                }).catch(() => { });
            }, 3_000);
        }
        return identityReady && decorationGeneration === revision;
    };
    providerContents.on("did-navigate", (_event, url) => { if (isChatGPTOrigin(url))
        options.onTabLocation?.(url); });
    providerContents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
        if (isMainFrame) {
            onBudget(null);
            onConversationChanged();
            if (isChatGPTOrigin(url))
                options.onTabLocation?.(url);
        }
        if (isMainFrame && projectedPresentation && !chatVisible)
            refreshProjectedActivity();
        if (isMainFrame && chatVisible && isChatGPTOrigin(url)) {
            void syncSignInGate();
            if (new URL(url).pathname !== decoratedPath)
                applyIdentity(true, url);
        }
    });
    // A selected view must have its actual viewport before running isolated
    // scripts. Inactive tabs keep their WebContents but remain detached on Mac.
    // Do not require the renderer to finish decoration while detached before
    // allowing it to attach; that creates a readiness/presentation cycle.
    function prepareDocument() {
        if (disposed || providerContents.isDestroyed() || !documentReady ||
            !isChatGPTOrigin(providerContents.getURL()) || providerStyleReady || styleInstalled)
            return;
        const revision = documentGeneration;
        const style = Promise.all([
            providerContents.insertCSS(STYLE),
            providerContents.insertCSS(LAYOUT_STYLE, { cssOrigin: "user" }),
        ]).then(() => true, () => false);
        providerStyleReady = style;
        void style.then(ready => {
            if (disposed || providerContents.isDestroyed() || revision !== documentGeneration ||
                providerStyleReady !== style || !isChatGPTOrigin(providerContents.getURL()))
                return;
            providerStyleReady = null;
            styleInstalled = ready;
            if (ready && (loadState === "loading" || loadFailure === "style")) {
                loadFailure = null;
                setLoadState("ready");
            }
            else if (!ready && loadState === "loading") {
                failLoad("style");
            }
        });
    }
    function documentLoaded() {
        if (disposed || providerContents.isDestroyed())
            return;
        const url = providerContents.getURL();
        if (!admitted(url))
            return;
        if (loadState !== "loading" && loadFailure !== "style" && loadFailure !== "navigation-timeout")
            return;
        if (!documentReady)
            clearLoadTimeout();
        documentReady = true;
        if (projectedPresentation && !chatVisible)
            refreshProjectedActivity();
        if (isChatGPTOrigin(url)) {
            if (styleInstalled) {
                loadFailure = null;
                setLoadState("ready");
            }
            else {
                if (loadState !== "loading") {
                    loadFailure = null;
                    setLoadState("loading");
                }
                syncVisibility();
            }
        }
        else {
            loadFailure = null;
            setLoadState("ready");
        }
    }
    providerContents.on("dom-ready", documentLoaded);
    providerContents.on("did-finish-load", documentLoaded);
    providerContents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
        if (isMainFrame) {
            onBudget(null);
            onConversationChanged();
        }
        if (isMainFrame && !isSameDocument)
            beginLoading();
    });
    providerContents.on("did-fail-load", (_event, errorCode, _description, _url, isMainFrame) => {
        if (isMainFrame && errorCode !== -3 && loadState === "loading")
            failLoad("navigation", errorCode === -106 ? "offline" : "failed", errorCode);
    });
    providerContents.on("render-process-gone", () => failLoad("renderer"));
    const canPresent = () => !disposed && !win.isDestroyed() && !providerContents.isDestroyed() &&
        Boolean(bounds && win.isVisible() && !win.isMinimized());
    const canReveal = () => canPresent() && loadState === "ready";
    const reportedLoadState = () => bounds && loadState === "ready" && !chatVisible ? "loading" : loadState;
    function syncVisibility() {
        if (disposed || win.isDestroyed() || providerContents.isDestroyed())
            return;
        if (!canReveal()) {
            const hadPresentation = chatVisible || preparingReveal;
            ++revealGeneration;
            clearTimeout(revealTimeout);
            preparingReveal = false;
            chatVisible = false;
            if (!projectedPresentation)
                onBudget(null);
            const wasFocused = providerContents.isFocused();
            view.setVisible(false);
            if (canPresent() && loadState === "loading") {
                if (bounds)
                    view.setBounds(bounds);
                if (!attached) {
                    win.contentView.addChildView(view);
                    attached = true;
                }
                if (documentReady && !styleInstalled) {
                    if (!loadTimeout)
                        armLoadTimeout();
                    prepareDocument();
                }
            }
            else {
                // A detached, already loaded tab is not a stalled network request.
                // Defer stylesheet work until it is selected again.
                if (documentReady && loadState === "loading")
                    clearLoadTimeout();
                if (detachHiddenViews && attached) {
                    win.contentView.removeChildView(view);
                    attached = false;
                }
            }
            if (hadPresentation && documentReady && styleInstalled)
                void applyIdentity(false);
            if (wasFocused)
                win.webContents.focus();
            return;
        }
        if (bounds)
            view.setBounds(bounds);
        if (chatVisible || preparingReveal)
            return;
        // Attach at the real viewport size but keep the native child invisible.
        // The hidden route's decoration was disposed to stop its observers;
        // exposing it before the isolated-world flush causes a raw Web flash.
        view.setVisible(false);
        if (!attached) {
            win.contentView.addChildView(view);
            attached = true;
        }
        preparingReveal = true;
        const revision = ++revealGeneration;
        onLoadState("loading");
        // Keep the same bounded reveal across transient route changes. Retry
        // decoration, never navigation, if the provider document is already live.
        revealTimeout = setTimeout(() => {
            if (revision === revealGeneration && preparingReveal && canReveal())
                failLoad("presentation");
        }, 15_000);
        revealTimeout.unref();
        void (async () => {
            for (let attempt = 0; attempt < 3; attempt++) {
                if (revision !== revealGeneration || !canReveal())
                    return;
                const url = providerContents.getURL();
                const presentation = { identity, accent, language, composition };
                await syncSignInGate();
                if (revision !== revealGeneration || !canReveal())
                    return;
                const ready = await applyIdentity(true, url);
                if (revision !== revealGeneration || !canReveal())
                    return;
                if (ready && url === providerContents.getURL() && presentation.identity === identity &&
                    presentation.accent === accent && presentation.language === language && presentation.composition === composition) {
                    clearTimeout(revealTimeout);
                    preparingReveal = false;
                    chatVisible = true;
                    view.setVisible(true);
                    onLoadState("ready");
                    return;
                }
                if (attempt < 2)
                    await new Promise(resolve => setTimeout(resolve, 150));
            }
            if (revision === revealGeneration && canReveal())
                failLoad("presentation");
        })().catch(() => {
            if (revision === revealGeneration && canReveal())
                failLoad("presentation");
        });
    }
    function failLoad(stage, value = "failed", code) {
        if (disposed || providerContents.isDestroyed())
            return;
        loadFailure = stage;
        // Source-only bounded diagnostics: no URLs, titles, cookies or chat data.
        if (diagnoseActivity) {
            const receipt = JSON.stringify({ at: new Date().toISOString(), stage, state: value,
                documentReady, styleInstalled, attached, code: typeof code === "number" ? code : undefined });
            void (async () => {
                const file = path.join(app.getPath("logs"), "assistant-load-error.json");
                const handle = await open(file, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | fsConstants.O_NOFOLLOW, 0o600);
                try {
                    await handle.writeFile(receipt, "utf8");
                }
                finally {
                    await handle.close();
                }
            })().catch(() => { });
        }
        setLoadState(value);
    }
    function clearLoadTimeout() {
        clearTimeout(loadTimeout);
        loadTimeout = undefined;
    }
    function armLoadTimeout() {
        clearLoadTimeout();
        loadTimeout = setTimeout(() => {
            loadTimeout = undefined;
            if (!disposed && !providerContents.isDestroyed() && loadState === "loading")
                failLoad(documentReady ? "style" : "navigation-timeout");
        }, 30_000);
        loadTimeout.unref();
    }
    function beginLoading() {
        ++documentGeneration;
        documentReady = false;
        providerStyleReady = null;
        styleInstalled = false;
        loadFailure = null;
        clearLoadTimeout();
        setLoadState("loading");
        armLoadTimeout();
    }
    function setLoadState(value) {
        if (disposed || providerContents.isDestroyed())
            return;
        if (value !== "loading")
            clearLoadTimeout();
        if (loadState === value)
            return;
        loadState = value;
        syncVisibility();
        onLoadState(reportedLoadState());
    }
    // Only the isolated, verified invocation queue is read. The provider
    // page has no filesystem API. Disabled history never pulls or writes.
    let historyBusy = false;
    let historyDiagnostic = { polls: 0, observed: 0, owned: 0, retained: 0, queued: 0, recording: false, errors: 0, progressHook: 0, progressPublic: 0, progressSaved: 0, progressRestored: 0 };
    const historyTimer = setInterval(async () => {
        if (historyBusy || disposed || !history?.status().enabled || !history.status().available ||
            providerContents.isDestroyed() || !isChatGPTOrigin(providerContents.getURL()))
            return;
        historyBusy = true;
        const pathname = new URL(providerContents.getURL()).pathname.replace(/\/+$/u, "") || "/";
        const epoch = history.epoch();
        try {
            const reply = await providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code: "window.__equinoxRunTimeline?.take(" + JSON.stringify(pathname) + ") ?? null" }]);
            if (diagnoseActivity && !disposed && !providerContents.isDestroyed())
                try {
                    const raw = await providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code: 'document.documentElement?.getAttribute("data-equinox-progress-counts") ?? null' }]);
                    if (typeof raw === "string" && raw.length <= 40) {
                        const values = JSON.parse(raw);
                        if (Array.isArray(values) && values.length === 3 && values.every(n => Number.isSafeInteger(n) && n >= 0 && n <= 240)) {
                            historyDiagnostic = { ...historyDiagnostic, progressHook: 1, progressPublic: values[0], progressSaved: values[1], progressRestored: values[2] };
                        }
                    }
                    else
                        historyDiagnostic = { ...historyDiagnostic, progressHook: 0, progressPublic: 0, progressSaved: 0, progressRestored: 0 };
                }
                catch { /* optional counters only */ }
            if (typeof reply !== "string" || reply.length > 10_000_000)
                return;
            const value = JSON.parse(reply);
            if (value?.pathname === pathname) {
                if (diagnoseActivity) {
                    const count = (n) => Number.isSafeInteger(n) && Number(n) >= 0 && Number(n) <= 10000 ? Number(n) : 0;
                    historyDiagnostic = { ...historyDiagnostic, polls: Math.min(10000, historyDiagnostic.polls + 1), observed: count(value.observed),
                        owned: count(value.owned), retained: count(value.retained), queued: Math.min(10000, historyDiagnostic.queued + (Array.isArray(value.items) ? value.items.length : 0)), recording: value.recording === true };
                }
                await history.merge(pathname, value.items, epoch);
            }
        }
        catch {
            if (diagnoseActivity)
                historyDiagnostic.errors = Math.min(10000, historyDiagnostic.errors + 1);
        }
        finally {
            historyBusy = false;
        }
    }, 750);
    historyTimer.unref();
    win.on("show", syncVisibility).on("hide", syncVisibility).on("minimize", syncVisibility).on("restore", syncVisibility);
    const dispose = () => {
        if (disposed)
            return;
        disposed = true;
        ++revealGeneration;
        clearTimeout(revealTimeout);
        clearTimeout(loadTimeout);
        for (const timer of diagnosticTimers)
            clearTimeout(timer);
        diagnosticTimers.clear();
        if (authWindow && !authWindow.isDestroyed())
            authWindow.close();
        chatVisible = false;
        clearInterval(historyTimer);
        assistantProvider.dispose();
        continuity.dispose();
        win.removeListener("show", syncVisibility).removeListener("hide", syncVisibility)
            .removeListener("minimize", syncVisibility).removeListener("restore", syncVisibility);
        nativeTheme.removeListener("updated", syncViewBackground);
        microphoneGranted = false;
        microphonePromptOpen = false;
        approvedFileWrites.clear();
        providerPermissions.delete(contentsId);
        providerDownloads.delete(contentsId);
        win.removeListener("closed", dispose);
        if (attached && !win.isDestroyed())
            win.contentView.removeChildView(view);
        if (!providerContents.isDestroyed())
            providerContents.close();
    };
    win.once("closed", dispose);
    const initialUrl = options.initialUrl ?? CHATGPT + "/";
    const openProvider = () => {
        if (disposed || providerContents.isDestroyed())
            return;
        const attempt = ++openAttempt;
        beginLoading();
        void providerContents.loadURL(workerPinnedUrl ?? initialUrl).catch((error) => {
            // An older loadURL rejection must not poison a newer retry.
            if (attempt === openAttempt && error.code !== "ERR_ABORTED" && loadState === "loading" && !documentReady)
                failLoad("navigation");
        });
    };
    openProvider();
    return {
        assistantProvider,
        isProviderPresented: () => chatVisible && Boolean(bounds) && !disposed && win.isVisible() && !win.isMinimized(),
        setProjectedPresentation(value) {
            const next = value && !options.worker;
            if (projectedPresentation === next)
                return;
            projectedPresentation = next;
            if (next && !chatVisible)
                refreshProjectedActivity();
            if (!next && !chatVisible)
                onBudget(null);
        },
        setBounds(value) {
            bounds = value;
            syncVisibility();
            return reportedLoadState();
        },
        retry() {
            if (disposed || providerContents.isDestroyed() || !bounds || (loadState !== "failed" && loadState !== "offline"))
                return;
            if (documentReady && loadFailure === "presentation" && styleInstalled) {
                loadFailure = null;
                setLoadState("ready");
            }
            else if (documentReady && loadFailure === "style" && isChatGPTOrigin(providerContents.getURL())) {
                // Invalidate a timed-out stylesheet attempt without replacing the
                // document or its draft. Late results cannot change the new state.
                providerStyleReady = null;
                loadFailure = null;
                setLoadState("loading");
            }
            else {
                openProvider();
            }
        },
        workerContinuity: continuity,
        pinWorkerConversation(url) { if (options.worker && workerRouteAllowed(url))
            workerPinnedUrl = url; },
        contents: providerContents,
        returnToConversation: continuity.returnToConversation,
        currentTaskIdentity: continuity.currentTaskIdentity,
        captureBrainReview: continuity.captureBrainReview,
        appendBrainReview: continuity.appendBrainReview,
        historyDiagnostics() { return { ...historyDiagnostic }; },
        refreshHistory() { if (chatVisible)
            applyIdentity();
        else
            refreshProjectedActivity(); },
        async discardHistoryPending(clearRestored = false) {
            if (!providerContents.isDestroyed() && isChatGPTOrigin(providerContents.getURL()))
                await providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code: "window.__equinoxRunTimeline?.discardPending(" + JSON.stringify(clearRestored) + ")" }]).catch(() => { });
        },
        setComposition(value) { composition = value; if (chatVisible)
            applyIdentity(); },
        setLanguage(value) { language = value; if (chatVisible) {
            void syncSignInGate();
            applyIdentity();
        }
        else
            refreshProjectedActivity(); },
        setIdentity(value) { identity = value; if (chatVisible)
            applyIdentity(); },
        setAccent(value) { accent = value; if (chatVisible) {
            void syncSignInGate();
            applyIdentity();
        } },
        async requestMicrophone() {
            const granted = await askMicrophonePermission();
            if (granted && !disposed && !providerContents.isDestroyed())
                providerContents.reload();
            return granted;
        },
        dispose,
    };
}
