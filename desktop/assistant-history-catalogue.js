import { BrowserWindow } from "electron";
import { createAssistantProviderAdapter } from "./assistant-provider-adapter.js";
const HOME = "https://chatgpt.com/";
const IDLE_MS = 20000;
const STARTUP_MS = 10000;
let active = null;
let busy = false;
function retire() {
    const old = active;
    active = null;
    if (!old)
        return;
    if (old.idle)
        clearTimeout(old.idle);
    old.adapter.dispose();
    if (!old.window.isDestroyed())
        old.window.destroy();
}
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
/**
 * Internal-only compositor-backed recent history catalogue. This does not replace
 * the primary human provider, publish a view, or grant any navigation/action
 * authority to the returned canonical row IDs. The caller must independently
 * revalidate primary ownership and invalidate any retained result when the
 * primary selection/document/account/history changes.
 */
export async function readOffscreenAssistantHistory(session, baseline, stillSelected, diagnose = () => { }) {
    const fail = (stage) => { diagnose(stage); return null; };
    if (busy || !stillSelected() || !baseline.length || baseline.length > 120 ||
        new Set(baseline.map(row => row.id)).size !== baseline.length ||
        baseline.some(row => !/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}$/u.test(row.id) || !row.title || row.title.length > 300 || /[\u0000-\u001f\u007f]/u.test(row.title)))
        return fail("admission");
    const ownedBaseline = baseline.map(row => ({ id: row.id, title: row.title }));
    busy = true;
    try {
        if (active && active.session !== session)
            retire();
        if (!active) {
            const win = new BrowserWindow({ show: false, width: 1280, height: 800, skipTaskbar: true, focusable: false, webPreferences: {
                    session, offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true
                } });
            const contents = win.webContents;
            const adapter = createAssistantProviderAdapter(contents);
            active = { session, window: win, adapter, paintCount: 0 };
            contents.on("paint", () => { if (active?.window === win)
                active.paintCount = Math.min(999, active.paintCount + 1); });
            contents.setWindowOpenHandler(() => ({ action: "deny" }));
            const restrict = (event, url) => { if (url !== HOME)
                event.preventDefault(); };
            contents.on("will-navigate", restrict);
            contents.on("will-redirect", restrict);
            contents.on("render-process-gone", () => { if (active?.window === win)
                retire(); });
            contents.on("did-navigate-in-page", (_event, url, isMainFrame) => { if (isMainFrame && url !== HOME && active?.window === win)
                retire(); });
            win.on("closed", () => { if (active?.window === win)
                retire(); });
            contents.setFrameRate(10);
            contents.startPainting();
            // No callback may provide a URL, JavaScript, input action or credentials.
            void contents.loadURL(HOME).catch(() => { if (active?.window === win)
                retire(); });
        }
        const own = active;
        if (!own)
            return fail("window");
        if (own.idle) {
            clearTimeout(own.idle);
            delete own.idle;
        }
        const same = () => active === own && !own.window.isDestroyed() && stillSelected();
        const deadline = Date.now() + STARTUP_MS;
        while (same() && Date.now() < deadline) {
            const contents = own.window.webContents;
            if (!contents.isLoadingMainFrame() && contents.getURL() === HOME)
                break;
            await wait(80);
        }
        if (!same() || own.window.webContents.getURL() !== HOME || own.window.webContents.isLoadingMainFrame()) {
            retire();
            return fail("load");
        }
        // Single read/scroll attempt. A negative receipt is not replayed.
        own.window.webContents.startPainting();
        let stage = "unreported";
        const result = await own.adapter.readHistoryCatalogue(ownedBaseline, same, code => { stage = code; });
        diagnose(stage + " paints=" + own.paintCount);
        if (!same()) {
            retire();
            return fail("selection");
        }
        if (!result) {
            retire();
            return null;
        }
        own.window.webContents.stopPainting();
        own.idle = setTimeout(() => { if (active === own && !busy)
            retire(); }, IDLE_MS);
        own.idle.unref?.();
        return result;
    }
    catch {
        retire();
        return fail("exception");
    }
    finally {
        busy = false;
    }
}
export function retireOffscreenAssistantHistory() { retire(); }
