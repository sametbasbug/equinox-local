const HOME = "https://chatgpt.com/";
// The mode is synchronized across provider tabs. Only the exact blank
// root composer and the existing, independently owned toggle are admitted.
function modePage(input) {
    if (location.href !== "https://chatgpt.com/" || Date.now() >= input.expires || document.readyState === "loading")
        return null;
    const visible = (n) => { const r = n.getBoundingClientRect(); if (!n.isConnected || r.width <= 0 || r.height <= 0 || n.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
        return false; for (let p = n, d = 0; p && d < 32; p = p.parentElement, d++) {
        const s = getComputedStyle(p);
        if (s.visibility !== "visible" || s.display === "none" || Number(s.opacity) === 0)
            return false;
    } return true; };
    const mains = document.querySelectorAll('main[data-app-shell-main-surface="browser"]'), surfaces = document.querySelectorAll('[data-testid="app-shell-header-context-menu-surface"]');
    const groups = document.querySelectorAll('[role="group"][aria-label="Oluşturucu modu"],[role="group"][aria-label="Composer mode"]');
    const workHint = document.querySelector('[contenteditable][aria-label="ChatGPT ile çalış"],[contenteditable][aria-label="Work with ChatGPT"]');
    if (!groups.length && !workHint)
        return null;
    const unknown = { mode: "unknown", idle: false };
    const main = mains[0], group = groups[0], header = group?.closest('header');
    if (mains.length !== 1 || surfaces.length !== 1 || groups.length !== 1 || !group || !(group instanceof HTMLDivElement) || !header || header.parentElement !== main || surfaces[0]?.closest('header') !== header || !visible(group) || !visible(header))
        return unknown;
    const buttons = Array.from(group.querySelectorAll('button'));
    const names = [['Sohbet', 'Chat'], ['Çalışma', 'Work']];
    if (buttons.length !== 2 || buttons.some((b, i) => b.parentElement !== group || b.type !== "button" || b.hasAttribute('form') || b.form || b.disabled || b.id || b.getAttribute('data-state') !== "closed" || b.hasAttribute('aria-label') || b.hasAttribute('aria-labelledby') || b.hasAttribute('aria-haspopup') || b.hasAttribute('aria-controls') || b.hasAttribute('aria-owns') || b.hasAttribute('aria-disabled') || b.hasAttribute('data-disabled') || b.hasAttribute('role') || b.closest('a,area,form,[role="link"],[target],[href]') || b.querySelector('button,a,input,textarea,select,[role="button"],[contenteditable]') || !visible(b) || !names[i]?.includes(b.innerText.trim()) || b.hasAttribute('title') && !names[i]?.includes(b.getAttribute('title') ?? '') || !["true", "false"].includes(b.getAttribute('aria-pressed') ?? '')))
        return unknown;
    const pressed = buttons.map(b => b.getAttribute('aria-pressed') === 'true');
    if (pressed[0] === pressed[1])
        return unknown;
    const mode = pressed[0] ? "chat" : "work";
    const editorNodes = Array.from(document.querySelectorAll('[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"],textarea'));
    const editor = editorNodes[0], forms = Array.from(document.querySelectorAll('form[data-composer-placement="home"][data-thread-find-composer="true"]'));
    const form = forms[0];
    const label = editor?.getAttribute('aria-label');
    const idle = Boolean(editorNodes.length === 1 && editor instanceof HTMLElement && forms.length === 1 && form instanceof HTMLFormElement && main?.contains(form) && form.contains(editor) && editor.matches('[contenteditable="true"][data-composer-markdown][role="textbox"][aria-multiline="true"]') && visible(editor) &&
        (mode === 'chat' ? form.hasAttribute('data-chatgpt-composer') && ["ChatGPT'ye sor", "Ask ChatGPT"].includes(label ?? '') : !form.hasAttribute('data-chatgpt-composer') && ["ChatGPT ile çalış", "Work with ChatGPT"].includes(label ?? '')) &&
        !(editor.textContent ?? '').replace(/[\s\u200b]/gu, '') && !editor.innerText.replace(/[\s\u200b]/gu, '') && !editor.querySelector('a,img,svg,button,iframe,input,select,textarea,video,audio,canvas,[contenteditable],[data-inline-selection-pill],[app-mention-name]') &&
        !document.querySelector('[data-message-author-role],[data-accepted-prompt-id],form[data-logged-out],[data-testid*="approval"]') &&
        !Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],iframe')).some(n => visible(n) || n.getAttribute('data-state') === 'open') &&
        Array.from(form.querySelectorAll('input,select,textarea')).every(n => n instanceof HTMLInputElement && n.type === 'file' && n.files?.length === 0) && Array.from(document.querySelectorAll('input[type="file"]')).every(n => n instanceof HTMLInputElement && n.files?.length === 0) &&
        !form.querySelector('[aria-busy="true"],[data-testid*="attachment"],[data-testid*="file-chip"],[data-testid*="upload-progress"],[class*="composer-attachment"],[data-testid="stop-button"],[data-system-hint-type],[data-inline-selection-pill],[app-mention-name]') &&
        !Array.from(form.querySelectorAll('button,[role="button"],[role="switch"]')).some(n => ['aria-pressed', 'aria-selected', 'aria-checked'].some(a => n.getAttribute(a) === 'true')));
    const world = window;
    if (input.op === 'read') {
        if (idle)
            world.__equinoxModeAdmission = { token: input.token, group, buttons, mode, expires: input.expires + 2500 };
        else
            delete world.__equinoxModeAdmission;
        return { mode, idle };
    }
    const prior = world.__equinoxModeAdmission;
    delete world.__equinoxModeAdmission;
    if (!prior || prior.token !== input.token || Date.now() >= prior.expires || !idle || prior.group !== group || prior.mode !== mode || prior.buttons.some((b, i) => b !== buttons[i]) || !input.mode || input.mode === mode || Date.now() >= input.expires)
        return { mode, idle };
    buttons[input.mode === 'chat' ? 0 : 1].click();
    return { mode, idle, dispatched: true };
}
export async function probeConversationMode(contents, token, still, mode) {
    if (contents.isDestroyed() || contents.isLoadingMainFrame() || contents.getURL() !== HOME || !still())
        return null;
    const expires = Date.now() + 1000;
    let timer;
    try {
        const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1022, [{ code: `(${modePage.toString()})(${JSON.stringify({ op: mode ? 'switch' : 'read', token, mode, expires })})` }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), 1000); })]);
        return still() && !contents.isDestroyed() && contents.getURL() === HOME && result && ['chat', 'work', 'unknown'].includes(result.mode) && typeof result.idle === 'boolean' ? result : null;
    }
    catch {
        return null;
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
// Other tabs share the provider mode. Recheck only their current idle
// composer structure; never collect conversation or draft contents.
function otherIdlePage(expected, expires) {
    if (location.href !== expected || Date.now() >= expires || document.readyState === "loading")
        return false;
    const visible = (n) => { const r = n.getBoundingClientRect(); return n.isConnected && r.width > 0 && r.height > 0 && getComputedStyle(n).visibility === "visible" && !n.closest('[hidden],[inert],[aria-hidden="true"]'); };
    const editors = Array.from(document.querySelectorAll('[contenteditable="true"],[contenteditable="plaintext-only"],textarea,[role="textbox"]'));
    const editor = editors[0], form = editor?.closest('form');
    if (editors.length !== 1 || !(editor instanceof HTMLElement) || !(form instanceof HTMLFormElement) || !form.matches('form[data-chatgpt-composer],form[data-composer-placement="home"][data-thread-find-composer="true"]') || !visible(editor) || !editor.matches('[contenteditable="true"][data-composer-markdown][role="textbox"]') ||
        (editor.textContent ?? '').replace(/[\s\u200b]/gu, '') || editor.innerText.replace(/[\s\u200b]/gu, '') || editor.querySelector('img,a,button,input,textarea,select,[contenteditable],iframe,svg,canvas,video,audio,[data-inline-selection-pill],[app-mention-name]') ||
        document.querySelector('form[data-logged-out],[data-testid*="approval"],iframe') || Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')).some(n => visible(n) || n.getAttribute('data-state') === 'open') ||
        Array.from(form.querySelectorAll('input,select,textarea')).some(n => !(n instanceof HTMLInputElement) || n.type !== 'file' || n.files?.length !== 0) || Array.from(document.querySelectorAll('input[type="file"]')).some(n => !(n instanceof HTMLInputElement) || n.files?.length) || form.querySelector('[data-testid*="attachment"],[data-testid*="file-chip"],[data-testid*="upload-progress"],[aria-busy="true"],[class*="composer-attachment"],[data-system-hint-type],[data-inline-selection-pill],[app-mention-name]') ||
        Array.from(form.querySelectorAll('button,[role="button"],[role="switch"]')).some(n => ['aria-pressed', 'aria-selected', 'aria-checked'].some(a => n.getAttribute(a) === 'true') || /^(?:Stop|Durdur|Stop generating|Stop streaming|Yanıtı durdur|Oluşturmayı durdur)$/iu.test((n.getAttribute('aria-label') ?? n.textContent ?? '').trim())))
        return false;
    return Date.now() < expires && location.href === expected;
}
export async function otherConversationModeIdle(contents) {
    if (contents.isDestroyed() || contents.isLoadingMainFrame())
        return false;
    const expected = contents.getURL();
    if (!/^https:\/\/chatgpt\.com\/(?:$|(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160})$/u.test(expected))
        return false;
    const expires = Date.now() + 1000;
    let timer;
    try {
        const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1022, [{ code: `(${otherIdlePage.toString()})(${JSON.stringify(expected)},${expires})` }]), new Promise(resolve => { timer = setTimeout(() => resolve(false), 1000); })]);
        return result === true && !contents.isDestroyed() && contents.getURL() === expected;
    }
    catch {
        return false;
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
