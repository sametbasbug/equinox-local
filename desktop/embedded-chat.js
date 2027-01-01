import { createNativeChatContinuity } from "./native-chat-continuity.js";
import { createAssistantProviderAdapter } from "./assistant-provider-adapter.js";
import { hasTemporaryMarker } from "./assistant-temporary.js";
import { restorableAssistantUrl } from "./assistant-session.js";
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
// Explicit retry may reload only a safe, committed provider route. Never
// reconstruct a temporary chat, an OAuth callback, a query or a fragment.
function recoverableProviderRoute(value) {
    try {
        const url = new URL(value);
        if (url.search || url.hash || !admitted(value) || !isChatGPTOrigin(value))
            return null;
        return restorableAssistantUrl(value);
    }
    catch {
        return null;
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
// The feature pane keeps the provider's genuine UI. These rules style only
// Local-owned sign-in and verified activity/model controls; none changes the
// provider's palette, sidebar, message layout, or composer presentation.
const PROVIDER_FEATURE_STYLE = String.raw `
html:root[data-equinox-sign-in-required] {
  --eq-canvas: #f8faff;
  --eq-text: #181a29;
  --eq-secondary: #4d536a;
  --eq-muted: #61677b;
  --eq-border: #e2e6ef;
  --eq-accent: oklch(from var(--eq-sign-in-accent, #8b6cf0) clamp(.32, l, .48) calc(c * .85) h);
  --eq-send: oklch(from var(--eq-sign-in-accent, #8b6cf0) clamp(.32, l, .49) calc(c * .85) h);
  --eq-active: color-mix(in srgb, var(--eq-accent) 10%, var(--eq-canvas));
  --eq-editor-shadow: 0 2px 5px #19264a09, 0 12px 30px #19264a08;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  html:root[data-equinox-sign-in-required] {
    --eq-canvas: #161822;
    --eq-text: #eeeff8;
    --eq-secondary: #bdc3d8;
    --eq-muted: #a1a9c1;
    --eq-border: #2c3041;
    --eq-accent: oklch(from var(--eq-sign-in-accent, #8b6cf0) clamp(.73, l, .84) calc(c * .8) h);
    --eq-active: color-mix(in srgb, var(--eq-accent) 12%, var(--eq-canvas));
    --eq-editor-shadow: 0 2px 7px #0b0c1455;
    color-scheme: dark;
  }
}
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

/* Local-only palette follows the provider's genuine theme. */
:is(.eq-run-host,[data-equinox-picker-pair]) {
  --eq-text: var(--color-text, light-dark(#181a29,#eeeff8));
  --eq-secondary: var(--color-text-secondary, light-dark(#4d536a,#bdc3d8));
  --eq-muted: var(--color-text-tertiary, light-dark(#61677b,#a1a9c1));
  --eq-border: var(--color-border, light-dark(#e2e6ef,#2c3041));
  --eq-sidebar: var(--color-surface-tertiary, light-dark(#f1f4fa,#1b1d29));
  --eq-paper: var(--color-surface-card, light-dark(#fff,#1e2130));
  --eq-active: color-mix(in srgb,var(--eq-text) 8%, transparent);
  --eq-accent: var(--color-text, light-dark(#4e46a8,#a99cef));
}
/* Native activity timeline: replace a verified original invocation's
   presentation, never the provider's real tool result or surrounding prose.
   Unknown or legacy frames retain their original interactive fallback. */
[data-equinox-native-run] {position:relative;}
[data-equinox-native-run] > [class~="group/activity-header"] {display:none !important;}
/* Keep the exact provider frame alive for updates, but not in the reader's
   visual layout or tab order. The original remains the unconfirmed fallback. */
.eq-run-host { font: 13px/1.5 system-ui,sans-serif; color:var(--eq-secondary); min-width:0; }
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
`;
// User-origin geometry is restricted to verified activity portals and the
// additional model control beside the original effort picker.
const PROVIDER_FEATURE_GEOMETRY = String.raw `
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
[data-equinox-picker-pair] {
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
[data-equinox-picker-pair] > :is(button[data-equinox-model-picker],button[data-equinox-effort-picker]) {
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
button[data-equinox-model-picker] > span {
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
[data-equinox-picker-pair] > :is(button[data-equinox-model-picker],button[data-equinox-effort-picker]):hover { background: var(--eq-sidebar) !important; }
[data-equinox-picker-pair] > :is(button[data-equinox-model-picker],button[data-equinox-effort-picker]):focus-visible { outline: 2px solid var(--eq-accent); outline-offset: 1px; }
[data-equinox-picker-pair] > :is(button[data-equinox-model-picker],button[data-equinox-effort-picker]):disabled { opacity: .5; cursor: default; }
button[data-equinox-model-picker]::after {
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
`;
// The isolated world owns only the gate's presentation. No credentials,
// account data, provider requests or app IPC are read or intercepted.
function renderAssistantSignInGate(language, accent, pathname, generation) {
    const world = window;
    if (location.origin !== "https://chatgpt.com" || location.pathname !== pathname || (world.__equinoxSignInGate?.generation ?? -1) > generation)
        return false;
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
    world.__equinoxSignInGate = { generation, dispose: () => { disposed = true; observer.disconnect(); clear(); } };
    sync();
    const guest = !/^\/auth(?:\/|$)/u.test(location.pathname) && Boolean(document.querySelector(selector));
    return !guest || Boolean(gate?.isConnected && root.hasAttribute("data-equinox-sign-in-required"));
}
const providerPermissions = new Map();
const providerDownloads = new Map();
const providerDownloadSessions = new WeakSet();
export function createEmbeddedChat(win, initialLanguage = "en", initialAccent = "#8B6CF0", onLoadState = () => { }, onBudget = () => { }, diagnoseActivity = false, history, onConversationChanged = () => { }, options = {}) {
    let language = initialLanguage;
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
    let ephemeral = false;
    const privateView = () => options.isModeRestricted?.() === true || ephemeral || !providerContents.isDestroyed() && hasTemporaryMarker(providerContents.getURL());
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
    const continuity = createNativeChatContinuity(win, providerContents, () => chatVisible || projectedPresentation, onBudget, options.worker === true, options.savedIdentity, options.onTabState, options.reviewer === true, () => chatVisible, options.hasNativeDraft, privateView, options.isModeRestricted);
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
                openProvider("auth");
        });
    };
    let workerPinnedUrl = options.worker ? options.initialUrl ?? null : null;
    function workerRouteAllowed(value) {
        try {
            const url = new URL(value);
            return url.origin === CHATGPT && !url.username && !url.password && !url.search && !url.hash &&
                (workerPinnedUrl ? Boolean(recoverableProviderRoute(value) && recoverableProviderRoute(value) === recoverableProviderRoute(workerPinnedUrl)) : url.pathname === "/" || /^\/c\/[A-Za-z0-9-]{8,160}\/?$/u.test(url.pathname));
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
    let accent = initialAccent;
    let bounds = null;
    let loadState = "loading";
    let loadTimeout;
    let presentationGeneration = 0;
    let activityGeneration = 0;
    let presentedPath = null;
    let documentGeneration = 0;
    let documentReady = false;
    let rendererGone = false;
    let committedProviderRoute = false;
    let lastCommittedRoute = null;
    let activityKey = null;
    let activityPromise = null;
    let activityInstalledKey = null;
    let projectedActivityTimer;
    let providerStyleReady = null;
    let styleInstalled = false;
    let loadFailure = null;
    let openAttempt = 0;
    let revealGeneration = 0;
    let preparingReveal = false;
    let revealTimeout;
    const syncSignInGate = async (url, generation) => {
        if (disposed || providerContents.isDestroyed() || providerContents.getURL() !== url)
            return false;
        if (!isChatGPTOrigin(url))
            return admitted(url);
        const code = "(" + renderAssistantSignInGate.toString() + ")(" + JSON.stringify(language) + "," + JSON.stringify(accent) + "," + JSON.stringify(new URL(url).pathname) + "," + generation + ")";
        return providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code }]).then(value => value === true, () => false);
    };
    const applyActivity = (pathname, force = false) => {
        if (privateView() || disposed || rendererGone || providerContents.isDestroyed() || !documentReady ||
            !isChatGPTOrigin(providerContents.getURL()) || new URL(providerContents.getURL()).pathname !== pathname)
            return Promise.resolve(false);
        const recording = history?.status().enabled === true && history.status().available;
        const key = JSON.stringify([documentGeneration, pathname, language, recording]);
        if (!force && activityKey === key && activityPromise)
            return activityPromise;
        const revision = ++activityGeneration;
        const activityCode = "(" + decorateNativeToolActivity.toString() + ")(" + JSON.stringify({ pathname, language, recording }) + "," + revision + ");"
            + (recording ? "if(location.pathname.replace(/\\/+$/u,'')===" + JSON.stringify(pathname.replace(/\/+$/u, "")) +
                "){window.__equinoxRunTimeline?.restore(" + JSON.stringify(history.read(pathname)) + ");}" : "");
        activityKey = key;
        const pending = providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code: activityCode }]).then(() => true, () => false);
        activityPromise = pending;
        void pending.then(ok => {
            if (activityPromise !== pending)
                return;
            if (ok)
                activityInstalledKey = key;
            else {
                activityPromise = null;
                activityKey = null;
                activityInstalledKey = null;
            }
        });
        return pending;
    };
    function refreshProjectedActivity(force = false) {
        clearTimeout(projectedActivityTimer);
        if (privateView() || !projectedPresentation || disposed || rendererGone || providerContents.isDestroyed() || !documentReady ||
            providerContents.isLoadingMainFrame() || !isChatGPTOrigin(providerContents.getURL()))
            return;
        const url = providerContents.getURL(), pathname = new URL(url).pathname, revision = documentGeneration;
        // The detached start page and project menu have no exact conversation
        // scope to project. Wait for an admitted conversation, and coalesce
        // DOM-ready/did-finish-load/same-document navigation notifications.
        if (!/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(pathname) || !recoverableProviderRoute(url))
            return;
        projectedActivityTimer = setTimeout(() => {
            if (privateView() || !projectedPresentation || disposed || rendererGone || providerContents.isDestroyed() || !documentReady ||
                providerContents.isLoadingMainFrame() || revision !== documentGeneration || providerContents.getURL() !== url)
                return;
            void applyActivity(pathname, force);
        }, 120);
        projectedActivityTimer.unref();
    }
    function suspendProviderPresentation() {
        const wasPresented = presentedPath !== null;
        presentedPath = null;
        const revision = ++presentationGeneration;
        if (!wasPresented || !attached || rendererGone || !documentReady || providerContents.isDestroyed() || !isChatGPTOrigin(providerContents.getURL()))
            return;
        // The existing, optional model enhancer is being hidden. Do not
        // serialize or reinstall it on an inactive, detached renderer.
        void providerContents.mainFrame.executeJavaScript("window.__equinoxComposerEnhancements?.configure(null," + revision + ")").catch(() => { });
    }
    const applyProviderPresentation = async (visible = chatVisible, navigationURL) => {
        if (disposed || rendererGone || providerContents.isDestroyed())
            return false;
        const url = navigationURL ?? providerContents.getURL();
        if (!isChatGPTOrigin(url))
            return admitted(url);
        const pathname = new URL(url).pathname;
        const revision = ++presentationGeneration;
        const documentRevision = documentGeneration;
        presentedPath = visible ? pathname : null;
        // Only fixed renderer-local DOM enhancements run in the provider main
        // world. No model contents or React objects are returned to Local.
        const composerUpdate = visible ? { pathname, language } : null;
        const composerCode = "(" + decorateNativeComposerEnhancements.toString() + ")(" +
            JSON.stringify(composerUpdate) + "," + revision + ",(" + readNativeModelSelection.toString() + "));";
        // Establish the verified gate before a guest view can be revealed.
        const gateReady = !visible || await syncSignInGate(url, revision);
        if (disposed || providerContents.isDestroyed() || providerContents.getURL() !== url || presentationGeneration !== revision || documentGeneration !== documentRevision)
            return false;
        if (!gateReady)
            return false;
        const composerReady = providerContents.mainFrame.executeJavaScript(composerCode).catch(() => false);
        // The verified activity timeline is independent of the feature pane; its
        // exact route evidence survives temporary detachment.
        const activityReady = visible ? applyActivity(pathname) : Promise.resolve(true);
        if (diagnoseActivity && visible) {
            scheduleDiagnostic(() => {
                if (presentationGeneration !== revision || !chatVisible)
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
        // An optional enhancement must not make the provider's original controls
        // inaccessible. Gate and route identity alone decide whether to reveal.
        void Promise.allSettled([composerReady, activityReady]);
        return !disposed && !providerContents.isDestroyed() && providerContents.getURL() === url && presentationGeneration === revision && documentGeneration === documentRevision;
    };
    function recordCommittedRoute(url) {
        if (rendererGone || !isChatGPTOrigin(url))
            return;
        if (hasTemporaryMarker(url))
            ephemeral = true;
        committedProviderRoute = true;
        lastCommittedRoute = recoverableProviderRoute(url);
        options.onTabLocation?.(url);
    }
    providerContents.on("did-navigate", (_event, url) => recordCommittedRoute(url));
    providerContents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
        if (!isMainFrame || rendererGone)
            return;
        onBudget(null);
        onConversationChanged(url);
        recordCommittedRoute(url);
        if (projectedPresentation && !chatVisible)
            refreshProjectedActivity();
        if (chatVisible && isChatGPTOrigin(url) && new URL(url).pathname !== presentedPath)
            void applyProviderPresentation(true, url);
    });
    // Physical feature styling is needed only when its pane is actually
    // requested. A ready provider document can power the detached native chat
    // immediately; no styling timeout or synthetic failure while detached.
    function prepareDocument() {
        if (disposed || rendererGone || providerContents.isDestroyed() || !documentReady || !canPresent() ||
            !isChatGPTOrigin(providerContents.getURL()) || providerStyleReady || styleInstalled)
            return;
        const revision = documentGeneration;
        if (!loadTimeout)
            armLoadTimeout();
        const style = Promise.all([
            providerContents.insertCSS(PROVIDER_FEATURE_STYLE),
            providerContents.insertCSS(PROVIDER_FEATURE_GEOMETRY, { cssOrigin: "user" }),
        ]).then(() => true, () => false);
        providerStyleReady = style;
        void style.then(ready => {
            if (disposed || rendererGone || providerContents.isDestroyed() || revision !== documentGeneration ||
                providerStyleReady !== style || !isChatGPTOrigin(providerContents.getURL()))
                return;
            providerStyleReady = null;
            styleInstalled = ready;
            clearLoadTimeout();
            if (ready) {
                loadFailure = null;
                if (loadState !== "ready")
                    setLoadState("ready");
                else
                    syncVisibility();
            }
            else if (canPresent()) {
                failLoad("style");
            }
        });
    }
    function documentLoaded() {
        if (disposed || rendererGone || providerContents.isDestroyed())
            return;
        if (documentReady) {
            if (projectedPresentation && !chatVisible)
                refreshProjectedActivity();
            return;
        }
        if (loadState !== "loading")
            return;
        const url = providerContents.getURL();
        if (!admitted(url))
            return;
        documentReady = true;
        clearLoadTimeout();
        loadFailure = null;
        setLoadState("ready");
        if (projectedPresentation && !chatVisible)
            refreshProjectedActivity();
    }
    providerContents.on("dom-ready", documentLoaded);
    providerContents.on("did-finish-load", documentLoaded);
    providerContents.on("did-start-navigation", ({ isMainFrame, isSameDocument, url }) => {
        if (!isMainFrame || rendererGone)
            return;
        onBudget(null);
        onConversationChanged(url);
        if (!isSameDocument)
            beginLoading();
    });
    providerContents.on("did-fail-load", (_event, errorCode, _description, _url, isMainFrame) => {
        if (!rendererGone && isMainFrame && errorCode !== -3 && loadState === "loading")
            failLoad("navigation", errorCode === -106 ? "offline" : "failed", errorCode);
    });
    providerContents.on("render-process-gone", (_event, details) => {
        if (disposed)
            return;
        rendererGone = true;
        onBudget(null);
        onConversationChanged();
        failLoad("renderer", "failed", undefined, { reason: details.reason, exitCode: details.exitCode });
    });
    const canPresent = () => !privateView() && !disposed && !rendererGone && !win.isDestroyed() && !providerContents.isDestroyed() &&
        Boolean(bounds && win.isVisible() && !win.isMinimized());
    const canReveal = () => canPresent() && loadState === "ready" && documentReady &&
        (!isChatGPTOrigin(providerContents.getURL()) || styleInstalled);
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
            // Stop optional provider-specific model observers before detaching.
            // No re-execution of the full presentation helper on inactive views.
            if (hadPresentation)
                suspendProviderPresentation();
            view.setVisible(false);
            if (canPresent() && (loadState === "loading" || loadState === "ready")) {
                if (bounds)
                    view.setBounds(bounds);
                if (!attached) {
                    win.contentView.addChildView(view);
                    attached = true;
                }
                if (documentReady && !styleInstalled)
                    prepareDocument();
            }
            else {
                // A detached, already loaded tab is not a stalled network request.
                // Defer stylesheet work until it is selected again.
                if (documentReady)
                    clearLoadTimeout();
                if (detachHiddenViews && attached) {
                    win.contentView.removeChildView(view);
                    attached = false;
                }
            }
            if (wasFocused)
                win.webContents.focus();
            return;
        }
        if (bounds)
            view.setBounds(bounds);
        if (chatVisible || preparingReveal)
            return;
        // Attach at the real viewport size but keep the native child invisible.
        // Verify the sign-in gate and re-enable the narrow provider feature
        // controls before showing the genuine interactive pane.
        view.setVisible(false);
        if (!attached) {
            win.contentView.addChildView(view);
            attached = true;
        }
        preparingReveal = true;
        const revision = ++revealGeneration;
        onLoadState("loading");
        // Keep the same bounded reveal across transient route changes. Retry
        // presentation, never navigation, if the provider document is already live.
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
                const presentation = { accent, language };
                const ready = await applyProviderPresentation(true, url);
                if (revision !== revealGeneration || !canReveal())
                    return;
                if (ready && url === providerContents.getURL() && presentation.accent === accent && presentation.language === language) {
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
    function failLoad(stage, value = "failed", code, renderer) {
        if (disposed || providerContents.isDestroyed())
            return;
        loadFailure = stage;
        // Source-only bounded diagnostics: no URLs, titles, cookies or chat data.
        if (diagnoseActivity) {
            const receipt = JSON.stringify({ at: new Date().toISOString(), stage, state: value,
                documentReady, styleInstalled, attached, code: Number.isSafeInteger(code) ? code : undefined,
                reason: renderer && /^[a-z-]{1,32}$/u.test(renderer.reason) ? renderer.reason : undefined,
                exitCode: renderer && Number.isSafeInteger(renderer.exitCode) && Math.abs(renderer.exitCode) <= 0xffffffff ? renderer.exitCode : undefined });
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
        if (stage === "renderer") {
            // Invalidate late DOM, stylesheet and enhancement completions from
            // the crashed document. Only an explicit retry creates a new load.
            ++documentGeneration;
            ++presentationGeneration;
            ++activityGeneration;
            clearTimeout(projectedActivityTimer);
            documentReady = false;
            styleInstalled = false;
            providerStyleReady = null;
            presentedPath = null;
            activityKey = null;
            activityPromise = null;
            activityInstalledKey = null;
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
            if (disposed || rendererGone || providerContents.isDestroyed())
                return;
            if (!documentReady && loadState === "loading")
                failLoad("navigation-timeout");
            else if (documentReady && canPresent() && isChatGPTOrigin(providerContents.getURL()) && !styleInstalled && loadState === "ready")
                failLoad("style");
        }, 30_000);
        loadTimeout.unref();
    }
    function beginLoading() {
        ++documentGeneration;
        clearTimeout(projectedActivityTimer);
        documentReady = false;
        presentedPath = null;
        activityKey = null;
        activityPromise = null;
        activityInstalledKey = null;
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
        if (privateView() || historyBusy || disposed || rendererGone || !documentReady || !activityInstalledKey || activityInstalledKey !== activityKey || !history?.status().enabled || !history.status().available ||
            providerContents.isDestroyed() || !isChatGPTOrigin(providerContents.getURL()))
            return;
        historyBusy = true;
        const pathname = new URL(providerContents.getURL()).pathname.replace(/\/+$/u, "") || "/";
        const epoch = history.epoch(), revision = documentGeneration;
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
            if (privateView() || disposed || rendererGone || !documentReady || revision !== documentGeneration || typeof reply !== "string" || reply.length > 10_000_000)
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
        clearTimeout(projectedActivityTimer);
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
    const initialUrl = recoverableProviderRoute(options.initialUrl ?? CHATGPT + "/") ?? CHATGPT + "/";
    const openProvider = (mode = "initial") => {
        if (disposed || providerContents.isDestroyed())
            return;
        const target = options.worker && workerPinnedUrl ? recoverableProviderRoute(workerPinnedUrl) :
            mode === "initial" ? initialUrl : lastCommittedRoute ?? (committedProviderRoute ? CHATGPT + "/" : initialUrl);
        if (!target || (options.worker && !workerRouteAllowed(target))) {
            failLoad("navigation");
            return;
        }
        const attempt = ++openAttempt;
        rendererGone = false;
        beginLoading();
        // Explicit recovery is a normal GET navigation only. Never replay a
        // submit, click, uncertain assistant action or authentication callback.
        void providerContents.loadURL(target).catch((error) => {
            if (attempt === openAttempt && error.code !== "ERR_ABORTED" && loadState === "loading" && !documentReady)
                failLoad("navigation");
        });
    };
    openProvider();
    return {
        assistantProvider,
        async readProjectedActivity(route, turnIds) {
            if (privateView() || disposed || rendererGone || !documentReady || !activityInstalledKey || activityInstalledKey !== activityKey || providerContents.isDestroyed() || !isChatGPTOrigin(route) || providerContents.getURL().replace(/\/$/u, "") !== route.replace(/\/$/u, "") || !turnIds.length)
                return [];
            const pathname = new URL(route).pathname, revision = documentGeneration;
            // Read only the already-verified Local timeline for the current provider
            // document. No global logs, generic DOM scraping or extra provider calls.
            let timer;
            let raw;
            try {
                raw = await Promise.race([
                    providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code: "window.__equinoxRunTimeline?.project?.(" + JSON.stringify(pathname) + ") ?? []" }]),
                    new Promise(resolve => { timer = setTimeout(() => resolve(null), 500); })
                ]);
            }
            catch {
                return [];
            }
            finally {
                if (timer)
                    clearTimeout(timer);
            }
            if (disposed || providerContents.isDestroyed() || revision !== documentGeneration || providerContents.getURL().replace(/\/$/u, "") !== route.replace(/\/$/u, "") || !Array.isArray(raw) || raw.length > 24)
                return [];
            const allowed = new Set(turnIds), seen = new Set();
            let total = 0;
            const rows = [];
            for (const value of raw) {
                if (!value || typeof value !== "object" || Array.isArray(value))
                    continue;
                const r = value;
                const identity = (v) => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\x00-\x1f\x7f]/u.test(v);
                if (!identity(r.id) || !identity(r.turnId) || !allowed.has(r.turnId) || !identity(r.scopeId) ||
                    typeof r.operation !== "string" || !/^[a-z][a-z0-9_]{0,79}$/u.test(r.operation) ||
                    typeof r.state !== "string" || !["running", "success", "complete", "failed", "cancelled", "background"].includes(r.state) ||
                    typeof r.command !== "string" || typeof r.stdout !== "string" || typeof r.stderr !== "string" || typeof r.result !== "string" || typeof r.error !== "string" ||
                    !(r.exit === null || Number.isSafeInteger(r.exit)) || !(r.duration === null || typeof r.duration === "number" && Number.isFinite(r.duration) && r.duration >= 0) ||
                    typeof r.truncated !== "boolean" || !Number.isSafeInteger(r.order) || Number(r.order) <= 0 || (r.placement !== "before" && r.placement !== "after"))
                    continue;
                const key = JSON.stringify([r.turnId, r.scopeId, r.id]);
                if (seen.has(key))
                    continue;
                total += r.command.length + r.stdout.length + r.stderr.length + r.result.length + r.error.length;
                if (total > 24_000)
                    break;
                seen.add(key);
                rows.push({ id: r.id, turnId: r.turnId, scopeId: r.scopeId, state: r.state, operation: r.operation, command: r.command,
                    stdout: r.stdout, stderr: r.stderr, result: r.result, error: r.error, exit: r.exit, duration: r.duration,
                    truncated: r.truncated, order: Number(r.order), placement: r.placement });
            }
            return rows;
        },
        isProviderPresented: () => chatVisible && Boolean(bounds) && !disposed && win.isVisible() && !win.isMinimized(),
        setProjectedPresentation(value) {
            const next = value && !options.worker;
            if (projectedPresentation === next)
                return;
            projectedPresentation = next;
            if (next && !chatVisible)
                refreshProjectedActivity();
            if (!next && !chatVisible) {
                clearTimeout(projectedActivityTimer);
                onBudget(null);
            }
        },
        setBounds(value) {
            bounds = value;
            syncVisibility();
            return reportedLoadState();
        },
        retry() {
            if (privateView() || disposed || providerContents.isDestroyed() || (!bounds && !projectedPresentation) || (loadState !== "failed" && loadState !== "offline"))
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
                setLoadState("ready");
            }
            else {
                openProvider("retry");
            }
        },
        latchTemporary() { ephemeral = true; bounds = null; clearTimeout(projectedActivityTimer); syncVisibility(); },
        workerContinuity: continuity,
        pinWorkerConversation(url) { if (options.worker && workerRouteAllowed(url))
            workerPinnedUrl = url; },
        contents: providerContents,
        returnToConversation: continuity.returnToConversation,
        currentTaskIdentity: continuity.currentTaskIdentity,
        captureNativeDraftReview: continuity.captureNativeDraftReview,
        verifyNativeDraftReview: continuity.verifyNativeDraftReview,
        historyDiagnostics() { return { ...historyDiagnostic }; },
        refreshHistory() { if (chatVisible && isChatGPTOrigin(providerContents.getURL()))
            void applyActivity(new URL(providerContents.getURL()).pathname, true);
        else
            refreshProjectedActivity(true); },
        async discardHistoryPending(clearRestored = false) {
            if (!providerContents.isDestroyed() && isChatGPTOrigin(providerContents.getURL()))
                await providerContents.executeJavaScriptInIsolatedWorld(1002, [{ code: "window.__equinoxRunTimeline?.discardPending(" + JSON.stringify(clearRestored) + ")" }]).catch(() => { });
        },
        setLanguage(value) { language = value; if (chatVisible)
            void applyProviderPresentation();
        else
            refreshProjectedActivity(); },
        setAccent(value) { accent = value; if (chatVisible)
            void applyProviderPresentation(); },
        requestAuthentication() {
            if (privateView() || disposed || options.worker || providerContents.isDestroyed() || !projectedPresentation || !win.isVisible() || win.isMinimized())
                return false;
            openAuthentication();
            return true;
        },
        async requestMicrophone() {
            if (privateView())
                return false;
            const granted = await askMicrophonePermission();
            if (granted && !disposed && !providerContents.isDestroyed())
                providerContents.reload();
            return granted;
        },
        dispose,
    };
}
