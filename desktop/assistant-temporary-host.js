import { BrowserWindow } from "electron";
import { TEMPORARY_HOME, temporaryProbe } from "./assistant-temporary.js";
import { temporaryTransition } from "./assistant-temporary-conversation.js";
/** A new blank, private document after an explicit admitted temporary-chat
 * toggle. It cannot present a window, persist its route, navigate outside
 * the exact temporary route family, or restore an ordinary conversation. */
export async function openTemporaryOffscreenHost(session, selected, diagnose) {
    if (!selected()) {
        diagnose("selection");
        return null;
    }
    const window = new BrowserWindow({ show: false, width: 1280, height: 800, skipTaskbar: true, focusable: false, webPreferences: {
            session, offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true
        } });
    const contents = window.webContents;
    let retained = false, timer;
    const painted = () => { };
    contents.on("paint", painted);
    contents.setFrameRate(10);
    contents.startPainting();
    const close = () => {
        if (timer)
            clearTimeout(timer);
        if (!contents.isDestroyed()) {
            contents.removeListener("paint", painted);
            contents.stopPainting();
        }
        if (!window.isDestroyed())
            window.destroy();
    };
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    const guard = (event) => { if (!temporaryTransition(event.url))
        event.preventDefault(); };
    contents.on("will-navigate", guard);
    contents.on("will-redirect", guard);
    contents.on("did-navigate-in-page", (_event, url, isMainFrame) => { if (isMainFrame && !temporaryTransition(url))
        close(); });
    contents.on("render-process-gone", close);
    const current = () => selected() && !window.isDestroyed() && !contents.isDestroyed() && contents.getURL() === TEMPORARY_HOME;
    try {
        const loaded = await Promise.race([contents.loadURL(TEMPORARY_HOME).then(() => true).catch(() => false), new Promise(r => { timer = setTimeout(() => r(false), 10000); })]);
        if (timer) {
            clearTimeout(timer);
            timer = undefined;
        }
        if (!loaded || !current()) {
            diagnose("host-load");
            return null;
        }
        const deadline = Date.now() + 5500;
        while (current() && Date.now() < deadline) {
            if (await temporaryProbe(contents, "blank", current, diagnose) && current()) {
                retained = true;
                return { window, close };
            }
            await new Promise(r => setTimeout(r, 150));
        }
        if (!current())
            diagnose("selection");
        return null;
    }
    catch {
        diagnose("host-context");
        return null;
    }
    finally {
        if (!retained)
            close();
    }
}
