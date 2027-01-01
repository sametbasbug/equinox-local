import { BrowserWindow } from "electron";
import { createWorkComposer } from "./assistant-work-composer.js";
import { probeConversationMode } from "./assistant-conversation-mode.js";
import { randomUUID } from "node:crypto";
// Factory-only acceptance harness. The actual provider task is dispatched
// at most once by an explicit gesture, never as part of a mode-switch/read.
const HOME = "https://chatgpt.com/";
export const WORK_TEST_PROMPT = "Araç kullanmadan sadece 2+2 kaçtır sorusuna yanıt ver.";
function routeKind(value) {
    try {
        const u = new URL(value);
        if (u.origin !== "https://chatgpt.com" || u.username || u.password || u.search || u.hash)
            return "other";
        if (u.pathname === "/")
            return "home";
        if (/^\/c\/[a-f0-9-]{36}\/?$/iu.test(u.pathname))
            return "conversation";
        if (/^\/(?:work|tasks)\/[a-zA-Z0-9_-]{8,160}\/?$/u.test(u.pathname))
            return "work-task";
    }
    catch { }
    return "other";
}
function workTestObservation(prompt, route, expires) {
    const response = (phase, diagnostic) => ({ phase, route, diagnostic });
    if (Date.now() >= expires || location.origin !== "https://chatgpt.com" || document.readyState === "loading" || route === "other")
        return response("unverified", "route");
    const visible = (e) => {
        if (!e.isConnected || e.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        const r = e.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0)
            return false;
        for (let n = e, d = 0; n && d++ < 32; n = n.parentElement) {
            const s = getComputedStyle(n);
            if (s.display === "none" || s.visibility !== "visible" || Number(s.opacity) === 0)
                return false;
        }
        return true;
    };
    const mains = document.querySelectorAll('main[data-app-shell-main-surface]');
    if (mains.length !== 1 || !visible(mains[0]))
        return response("unverified", "main-" + Math.min(99, mains.length));
    const main = mains[0], norm = (v) => (v ?? "").replace(/\s+/gu, " ").trim();
    const approval = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],[data-testid*="approval"],iframe')].filter(visible);
    if (approval.length || document.querySelector('form[data-logged-out]'))
        return response("approval", "approval-" + Math.min(99, approval.length));
    const prompts = [...main.querySelectorAll('[data-user-message-bubble="true"][data-user-message-has-prompt="true"],[data-message-author-role="user"]')].filter(n => n instanceof HTMLElement && visible(n) && norm(n.innerText) === prompt);
    const exact = prompts.filter(n => !prompts.some(m => m !== n && n.contains(m)));
    const answers = [...main.querySelectorAll('[data-chatgpt-assistant-response],[data-message-author-role="assistant"]')].filter(n => visible(n));
    const statuses = [...main.querySelectorAll('[role="status"],[aria-live="polite"],[aria-live="assertive"]')].filter(visible);
    if (prompts.length > 32 || answers.length > 64 || statuses.length > 64)
        return response("unverified", "bounds");
    const source = exact[0];
    // Do not read any unrelated task or transcript. Only the exact unique
    // issued prompt in this owned surface can authorize its following
    // response, and the result only emits the expected answer literal.
    if (exact.length !== 1 || !source)
        return response("waiting", "work-result-" + [Math.min(99, exact.length), Math.min(99, answers.length), Math.min(99, statuses.length)].join("-"));
    const following = answers.filter(n => source.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
    const final = following.filter(n => !following.some(m => m !== n && n.contains(m)));
    const expected = final.filter(n => n instanceof HTMLElement && /^(?:2\s*\+\s*2\s*=\s*)?4[.!]?$/u.test(norm(n.innerText)));
    const busy = [...main.querySelectorAll('button[data-testid="stop-button"],button[data-testid="stop-generating-button"],[aria-busy="true"]')].some(visible);
    if (final.length === 1 && expected.length === 1 && !busy)
        return { phase: "answered", route, diagnostic: "exact-prompt-and-answer", answer: "4" };
    return response("waiting", "work-result-" + [1, Math.min(99, final.length), Math.min(99, statuses.length), busy ? 1 : 0].join("-"));
}
export async function openWorkTestHost(session, owned) {
    if (!owned())
        return null;
    const window = new BrowserWindow({ show: false, width: 1280, height: 800, skipTaskbar: true, focusable: false, webPreferences: { session, offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } }), contents = window.webContents;
    const live = () => owned() && !window.isDestroyed() && !window.isVisible() && !contents.isDestroyed() && contents.isOffscreen();
    let submitted = false, retained = false, loadTimer;
    const composer = createWorkComposer(contents, () => live() && contents.getURL() === HOME);
    const paint = () => { };
    contents.on("paint", paint);
    contents.setFrameRate(10);
    contents.startPainting();
    const close = () => { composer.dispose(); if (loadTimer)
        clearTimeout(loadTimer); if (!contents.isDestroyed()) {
        contents.removeListener("paint", paint);
        contents.stopPainting();
    } if (!window.isDestroyed())
        window.destroy(); };
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    const guard = (event) => { if (!live() || event.url !== HOME && (!submitted || routeKind(event.url) === "other"))
        event.preventDefault(); };
    contents.on("will-navigate", guard);
    contents.on("will-redirect", guard);
    contents.on("render-process-gone", close);
    const observe = async () => {
        const kind = routeKind(contents.isDestroyed() ? "" : contents.getURL());
        if (!submitted || !live() || kind === "other" || contents.isLoadingMainFrame())
            return { phase: "unverified", route: kind, diagnostic: "observation-owner" };
        const expires = Date.now() + 1800;
        let timer;
        try {
            const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1025, [{ code: `(${workTestObservation.toString()})(${JSON.stringify(WORK_TEST_PROMPT)},${JSON.stringify(kind)},${expires})` }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), 1800); })]);
            return live() && routeKind(contents.getURL()) === kind && result && ["waiting", "answered", "approval", "unverified"].includes(result.phase) && /^[a-z0-9-]{1,80}$/u.test(result.diagnostic) && (result.answer === undefined || result.phase === "answered" && result.answer === "4") ? result : { phase: "unverified", route: kind, diagnostic: "observation-receipt" };
        }
        catch {
            return { phase: "unverified", route: kind, diagnostic: "observation-context" };
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    };
    try {
        const loaded = await Promise.race([contents.loadURL(HOME).then(() => true).catch(() => false), new Promise(resolve => { loadTimer = setTimeout(() => resolve(false), 12000); })]);
        if (loadTimer) {
            clearTimeout(loadTimer);
            loadTimer = undefined;
        }
        if (!loaded || !live() || contents.getURL() !== HOME)
            return null;
        // Route commitment is not blank Work readiness. Let the independently
        // proved, compositor-owned provider form hydrate before staging anything.
        const deadline = Date.now() + 5000;
        let ready = false;
        while (live() && contents.getURL() === HOME && Date.now() < deadline) {
            const observed = await probeConversationMode(contents, randomUUID(), live);
            if (observed?.mode === "work" && observed.idle) {
                ready = true;
                break;
            }
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        if (!ready || !live() || contents.getURL() !== HOME)
            return null;
        retained = true;
        return { window, prepare: () => composer.prepare(), inspect: token => composer.inspect(token), submit: async (token) => {
                if (submitted || !live())
                    return { outcome: "refused", reason: "test-already-attempted" };
                // A lost submit receipt is potentially a real task. Consume before
                // calling the module; no repeated submission even after uncertainty.
                submitted = true;
                return composer.submit(token);
            }, decline: token => composer.decline(token), observe, close };
    }
    catch {
        return null;
    }
    finally {
        if (!retained)
            close();
    }
}
