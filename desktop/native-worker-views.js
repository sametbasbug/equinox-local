import { BrowserWindow, WebContentsView, nativeTheme, session } from "electron";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { exchangeNativeWorker } from "./control-client.js";
import { createNativeChatContinuity } from "./native-chat-continuity.js";
import { selectNativeWorkerModel } from "./native-worker-model.js";
const TASK = /^task-[a-z0-9-]{6,80}$/u;
const INSTANCE = /^native-[a-f0-9-]{36}$/u;
const ORIGIN = "https://chatgpt.com";
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const validBinding = (value) => {
    if (!value || value.browserContext !== "native" || !INSTANCE.test(value.browserInstanceId) || !Number.isSafeInteger(value.tabId) || value.tabId < 1 ||
        !/^[A-Za-z0-9-]{8,160}$/u.test(value.conversationId))
        return false;
    return value.canonicalUrl === ORIGIN + "/c/" + value.conversationId;
};
const equal = (a, b) => Boolean(a && b && a.browserContext === b.browserContext && a.browserInstanceId === b.browserInstanceId && a.tabId === b.tabId && a.conversationId === b.conversationId && a.canonicalUrl === b.canonicalUrl);
/** Worker views are owned by this Electron application, never Chrome.
 * The primary Assistant and worker views share the existing sign-in session.
 * Remote pages receive no privileged preload or local IPC. */
export function createNativeWorkerViews() {
    const controllerId = "native-" + randomUUID();
    const views = new Map();
    const busy = new Set(), receipts = [];
    const closeAfterReceipt = new Map();
    const ownedContents = new Set();
    let stopped = false, timer;
    const ownedSession = session.fromPartition("persist:equinox-chatgpt-web-pilot");
    ownedSession.setUserAgent(ownedSession.getUserAgent().replace(/\sElectron\/[^\s]+(?=\s|$)/, ""));
    const denyDownload = (event, _item, source) => {
        if (ownedContents.has(source.id))
            event.preventDefault();
    };
    ownedSession.on("will-download", denyDownload);
    function create(taskId, binding) {
        if (stopped || views.size >= 24 || views.has(taskId))
            return null;
        const win = new BrowserWindow({ title: "Equinox Local · Worker", show: false, width: 980, height: 760, minWidth: 500, minHeight: 440,
            backgroundColor: nativeTheme.shouldUseDarkColors ? "#161822" : "#f8faff", autoHideMenuBar: true,
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, devTools: false } });
        win.setMenuBarVisibility(false);
        const view = new WebContentsView({ webPreferences: {
                preload: fileURLToPath(new URL("./chatgpt-commentary-preload.cjs", import.meta.url)),
                session: ownedSession, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInWorker: false,
                nodeIntegrationInSubFrames: false, webviewTag: false, webSecurity: true, allowRunningInsecureContent: false,
                spellcheck: true, devTools: false, backgroundThrottling: false,
            } });
        const resize = () => { if (!win.isDestroyed()) {
            const [width, height] = win.getContentSize();
            view.setBounds({ x: 0, y: 0, width: Math.max(1, width ?? 1), height: Math.max(1, height ?? 1) });
        } };
        win.contentView.addChildView(view);
        resize();
        win.on("resize", resize);
        view.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#161822" : "#f8faff");
        const contents = view.webContents;
        const contentsId = contents.id;
        ownedContents.add(contentsId);
        let pinned = binding?.canonicalUrl ?? null;
        // Worker is a dedicated conversation, not an unrestricted browser.
        // Cross-origin navigation, popups and downloads never open externally.
        const allowed = (url) => {
            try {
                const u = new URL(url);
                return u.origin === ORIGIN && !u.username && !u.password && !u.search && !u.hash &&
                    (pinned ? u.origin + u.pathname.replace(/\/$/u, "") === pinned : (u.pathname === "/" || /^\/c\/[A-Za-z0-9-]{8,160}\/?$/u.test(u.pathname)));
            }
            catch {
                return false;
            }
        };
        contents.setWindowOpenHandler(() => ({ action: "deny" }));
        contents.on("will-navigate", (event, url) => { if (!allowed(url))
            event.preventDefault(); });
        contents.on("will-redirect", (event, url) => { if (!allowed(url))
            event.preventDefault(); });
        contents.on("will-attach-webview", event => event.preventDefault());
        const continuity = createNativeChatContinuity(win, contents, () => win.isVisible(), () => { }, true, binding ? { instanceId: binding.browserInstanceId, tabId: binding.tabId } : undefined);
        let disposed = false;
        const dispose = () => {
            if (disposed)
                return;
            disposed = true;
            views.delete(taskId);
            continuity.dispose();
            ownedContents.delete(contentsId);
            if (!contents.isDestroyed())
                contents.close();
            if (!win.isDestroyed())
                win.destroy();
        };
        win.on("close", event => { if (!disposed) {
            event.preventDefault();
            win.hide();
        } });
        win.on("closed", dispose);
        contents.on("render-process-gone", dispose);
        const loaded = contents.loadURL(binding?.canonicalUrl ?? ORIGIN + "/").then(() => true, () => false);
        const entry = { window: win, view, continuity, dispose, loaded, pin: (url) => { pinned = url; } };
        views.set(taskId, entry);
        return entry;
    }
    async function get(taskId, binding, expiresAt) {
        const existing = views.get(taskId);
        const entry = existing ?? create(taskId, binding);
        if (!entry)
            return null;
        while (Date.now() < expiresAt && !stopped && !entry.window.isDestroyed()) {
            if (equal(entry.continuity.currentTaskIdentity(), binding))
                return entry;
            await wait(200);
        }
        if (!existing)
            entry.dispose();
        return null;
    }
    async function run(command) {
        const refused = { id: command.id, outcome: "not_started" }, ambiguous = { id: command.id, outcome: "ambiguous" };
        if (stopped || !TASK.test(command.taskId) || !Number.isSafeInteger(command.expiresAt) || Date.now() >= command.expiresAt ||
            command.expiresAt > Date.now() + 60_000 || busy.has(command.taskId))
            return refused;
        busy.add(command.taskId);
        let entry, attempted = false;
        const hadView = views.has(command.taskId);
        try {
            if (command.method === "start") {
                if (views.has(command.taskId) || typeof command.text !== "string" || !command.text.trim() || command.text.length > 4000)
                    return refused;
                if (command.modelChoice !== undefined && (typeof command.modelChoice !== "string" || !command.modelChoice.trim() || command.modelChoice.length > 80) ||
                    command.effortLevel !== undefined && (!command.modelChoice || !Number.isInteger(command.effortLevel) || command.effortLevel < 0 || command.effortLevel > 12))
                    return refused;
                entry = create(command.taskId);
                if (!entry || !await Promise.race([entry.loaded, wait(Math.max(0, Math.min(15_000, command.expiresAt - Date.now() - 5000))).then(() => false)]))
                    return refused;
                if (command.modelChoice) {
                    const ok = await entry.view.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: "(" + selectNativeWorkerModel.toString() + ")(" + JSON.stringify(command.modelChoice) + "," + JSON.stringify(command.effortLevel ?? null) + "," + Math.min(Date.now() + 12_000, command.expiresAt - 25_000) + ")" }]).catch(() => false);
                    if (ok !== true)
                        return refused;
                }
                attempted = true;
                const result = await entry.continuity.sendWorkerText(command.text, command.expiresAt, true);
                if (result.outcome === "not_started")
                    attempted = false;
                if (result.outcome === "confirmed" && result.binding)
                    entry.pin(result.binding.canonicalUrl);
                // An ambiguous send is never repeated or silently discarded. The
                // owned view remains available to the human for inspection.
                if (result.outcome === "ambiguous" && !entry.window.isDestroyed())
                    entry.window.showInactive();
                return { id: command.id, ...result };
            }
            if (!validBinding(command.binding) || !["send", "sleep", "read"].includes(command.method))
                return refused;
            entry = await get(command.taskId, command.binding, Math.min(Date.now() + 15_000, command.expiresAt - 5_000));
            if (!entry)
                return refused;
            if (command.method === "read") {
                const result = await entry.continuity.readWorkerResult(command.binding.canonicalUrl, command.expiresAt);
                if (!result)
                    return refused;
                return { id: command.id, outcome: "confirmed", binding: command.binding, result };
            }
            if (command.method === "sleep") {
                if (!await entry.continuity.workerIdle())
                    return refused;
                entry.dispose();
                return { id: command.id, outcome: "confirmed" };
            }
            if (typeof command.text !== "string" || !command.text.trim() || command.text.length > 4000)
                return refused;
            attempted = true;
            return { id: command.id, ...await entry.continuity.sendWorkerText(command.text, command.expiresAt, false, command.binding.canonicalUrl) };
        }
        catch {
            return attempted ? ambiguous : refused;
        }
        finally {
            busy.delete(command.taskId);
            if (command.method === "start" && !attempted)
                entry?.dispose();
            if (command.method === "read" && !hadView && entry)
                closeAfterReceipt.set(command.id, command.taskId);
        }
    }
    async function tick() {
        if (stopped)
            return;
        try {
            const receipt = receipts[0];
            const result = await exchangeNativeWorker({ controllerId, ownedTasks: [...views.keys()], ...(receipt ? { reply: receipt } : {}) });
            if (receipt) {
                receipts.shift();
                const taskId = closeAfterReceipt.get(receipt.id);
                closeAfterReceipt.delete(receipt.id);
                if (taskId && !busy.has(taskId))
                    views.get(taskId)?.dispose();
            }
            if (Array.isArray(result.retired))
                for (const id of result.retired)
                    if (typeof id === "string" && !busy.has(id))
                        views.get(id)?.dispose();
            if (!stopped && result.request) {
                const command = result.request;
                if (typeof command.id === "string" && /^[a-f0-9-]{36}$/u.test(command.id)) {
                    void run(command).then(reply => { if (!stopped)
                        receipts.push(reply); });
                }
            }
        }
        catch { /* Runtime restart: unconfirmed commands are never replayed. */ }
        finally {
            if (!stopped)
                timer = setTimeout(() => void tick(), 650);
        }
    }
    void tick();
    return {
        async show(taskId, binding) {
            if (stopped || busy.has(taskId) || !TASK.test(taskId) || !validBinding(binding))
                return false;
            const entry = await get(taskId, binding, Date.now() + 15_000);
            if (!entry)
                return false;
            entry.window.show();
            entry.window.focus();
            return true;
        },
        dispose() { stopped = true; clearTimeout(timer); for (const entry of views.values())
            entry.dispose(); receipts.length = 0; closeAfterReceipt.clear(); ownedSession.removeListener("will-download", denyDownload); },
    };
}
