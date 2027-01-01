import { BrowserWindow } from "electron";
import { createAssistantProviderAdapter } from "./assistant-provider-adapter.js";
const HOME = "https://chatgpt.com/";
const refuse = (reason) => ({ receipt: { outcome: "refused", reason, pending: true } });
/** Read-only project settings use an owned, painted document, never the
 * detached primary menu's stalled presentation animation. The original
 * exact menu remains retained as the primary interaction lock. */
export async function openProjectSettingsHost(session, id, title, owner) {
    if (!owner() || !/^project:g-p-[a-f0-9]{32}$/u.test(id) || !title || title.length > 200)
        return refuse("project-settings-host-admission");
    const window = new BrowserWindow({ show: false, width: 1280, height: 800, skipTaskbar: true, focusable: false, webPreferences: {
            session, offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true
        } });
    const contents = window.webContents, adapter = createAssistantProviderAdapter(contents);
    let timer, retained = false;
    const painted = () => { };
    contents.on("paint", painted);
    contents.setFrameRate(10);
    contents.startPainting();
    const close = () => {
        if (timer)
            clearTimeout(timer);
        adapter.dispose();
        if (!contents.isDestroyed()) {
            contents.removeListener("paint", painted);
            contents.stopPainting();
        }
        if (!window.isDestroyed())
            window.destroy();
    };
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    const guard = (event) => { if (event.url !== HOME)
        event.preventDefault(); };
    contents.on("will-navigate", guard);
    contents.on("will-redirect", guard);
    contents.on("did-navigate-in-page", (_event, url, isMainFrame) => { if (isMainFrame && url !== HOME)
        close(); });
    contents.on("render-process-gone", close);
    const selected = () => owner() && !window.isDestroyed() && !contents.isDestroyed() && contents.getURL() === HOME;
    try {
        const loaded = await Promise.race([contents.loadURL(HOME).then(() => true).catch(() => false), new Promise(r => { timer = setTimeout(() => r(false), 10000); })]);
        if (timer) {
            clearTimeout(timer);
            timer = undefined;
        }
        if (!loaded || !selected())
            return refuse("project-settings-host-load");
        const deadline = Date.now() + 5000;
        let readyToken = null;
        while (selected() && Date.now() < deadline) {
            const snapshot = await adapter.snapshot();
            const matches = snapshot.sidebar?.groups.flatMap(group => group.items.filter(item => item.kind === "project" && item.id === id && item.title === title && item.projectMenuOwner === true && item.actionable !== false)) ?? [];
            if (snapshot.status === "ready" && snapshot.route === HOME && snapshot.token && !snapshot.working && matches.length === 1) {
                readyToken = snapshot.token;
                break;
            }
            await new Promise(r => setTimeout(r, 150));
        }
        if (!readyToken || !selected())
            return refuse("project-settings-host-owner");
        const menu = await adapter.sidebarProjectMenu(HOME, id, "open", readyToken, undefined, selected);
        if (menu.outcome !== "confirmed" || !menu.menu?.items.some(item => item.id === "settings" && !item.disabled) || !selected())
            return refuse("project-settings-host-menu");
        const settings = await adapter.sidebarProjectMenu(HOME, id, "act", menu.menu.token, "settings", selected);
        if (settings.outcome !== "confirmed" || !settings.settings || !selected())
            return refuse(settings.reason && /^project-settings-[a-z0-9-]{1,64}$/u.test(settings.reason) ? settings.reason : "project-settings-host-dialog");
        retained = true;
        return { host: { adapter, window, close }, receipt: settings };
    }
    catch {
        return refuse("project-settings-host-context");
    }
    finally {
        if (!retained)
            close();
    }
}
