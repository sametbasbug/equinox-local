import { randomUUID } from "node:crypto";
import { TEMPORARY_HOME } from "./assistant-temporary.js";
const THREAD = /^https:\/\/chatgpt\.com\/c\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\?temporary-chat=true$/u;
const LOCAL = /^https:\/\/chatgpt\.com\/c\/local-chatgpt%3A[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\?temporary-chat=true$/u;
export const temporaryCanonical = (value) => value === TEMPORARY_HOME || THREAD.test(value);
export const temporaryTransition = (value) => temporaryCanonical(value) || LOCAL.test(value);
// Separate ephemeral DOM lane. No ordinary route normalization, history,
// task binding, file picker, tools, credential or provider API access.
function temporaryConversationPage(input) {
    const refuse = (diagnostic) => ({ status: "refused", ...(diagnostic ? { diagnostic } : {}) });
    const route = location.href, home = route === "https://chatgpt.com/?temporary-chat=true", thread = /^https:\/\/chatgpt\.com\/c\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\?temporary-chat=true$/u.test(route);
    const live = () => location.href === input.route && route === input.route && Date.now() < input.expires && document.readyState !== "loading";
    if (!live() || !home && !thread)
        return refuse("route");
    const visible = (n) => {
        if (!n.isConnected || n.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        const r = n.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0)
            return false;
        for (let p = n, depth = 0; p && depth++ < 32; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (s.display === "none" || s.visibility !== "visible" || Number(s.opacity) === 0)
                return false;
        }
        return true;
    };
    const all = (root, selector, limit = 128) => { const nodes = root.querySelectorAll(selector); return nodes.length <= limit ? Array.from(nodes) : null; };
    const normalize = (s) => s.replace(/\s+/gu, " ").trim();
    const textOK = (s) => typeof s === "string" && s.length > 0 && s.length <= 12000 && !!s.trim() && !/[\u0000\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(s);
    const ident = (s) => s && /^[a-zA-Z0-9_:-]{8,200}$/u.test(s) ? s : null;
    const exactText = (n) => n.innerText.replace(/\r\n?/gu, "\n").replace(/\n$/u, "");
    const noObjects = (n) => !n.querySelector('a,img,picture,svg,math,canvas,iframe,object,embed,audio,video,input,textarea,button,select,[contenteditable],[data-inline-selection-pill],[app-mention-name]');
    const popupClear = () => { const nodes = all(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"],[data-testid*="approval"],iframe,dialog[open],[data-homepage-takeover]:not([data-homepage-takeover="false"])', 128); return !!nodes && !nodes.some(n => visible(n) || n.getAttribute("data-state") === "open" || n.matches('dialog[open],iframe,[data-testid*="approval"]')); };
    const main = all(document, 'main[data-app-shell-main-surface="browser"]', 4);
    if (main?.length !== 1 || !(main[0] instanceof HTMLElement) || !visible(main[0]))
        return refuse("main");
    if (document.querySelector('form[data-logged-out]') || !popupClear())
        return refuse("gate");
    const scope = main[0];
    const marker = () => {
        if (home) {
            const titles = all(scope, 'h1', 8), buttons = all(scope, '[data-testid="app-shell-header-context-menu-surface"] button', 16);
            const notices = ["Bu sohbet belleğe, eklentilere ve özel talimatlara başvurabilir ancak geçmişinde görünmez.", "This chat can reference memory, plugins, and custom instructions, but won’t appear in your history."];
            const retention = ["Güvenlik nedeniyle bu sohbetin bir kopyasını 30 güne kadar saklayabiliriz.", "For safety purposes, we may keep a copy of this chat for up to 30 days."];
            const leaf = (texts) => Array.from(scope.querySelectorAll('p,div,span')).filter(n => !n.children.length && visible(n) && texts.includes(normalize(n.textContent ?? ""))).length === 1;
            return titles?.filter(n => visible(n) && ["Geçici sohbet", "Temporary chat"].includes(normalize(n.textContent ?? ""))).length === 1 && buttons?.filter(n => visible(n) && ["Geçici sohbeti kapat", "Turn off temporary chat"].includes(n.getAttribute("aria-label") ?? "")).length === 1 && leaf(notices) && leaf(retention);
        }
        const headers = all(scope, 'header[data-app-shell-titlebar="true"]', 4);
        if (headers?.length !== 1 || !visible(headers[0]))
            return false;
        const header = headers[0], names = ["Geçici sohbet", "Temporary chat"], walker = document.createTreeWalker(header, NodeFilter.SHOW_TEXT);
        let labels = 0, scanned = 0;
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (++scanned > 128)
                return false;
            const element = n.parentElement;
            if (!element || !names.includes(normalize(n.textContent ?? "")) || !visible(element))
                continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            if (Array.from(range.getClientRects()).some(r => r.width > 0 && r.height > 0))
                labels++;
        }
        const controls = all(headers[0], 'button', 32)?.filter(n => visible(n) && ["Sohbeti kaydet", "Save chat", "Save conversation"].includes(n.getAttribute("aria-label") ?? ""));
        return labels === 1 && controls?.length === 1;
    };
    if (!marker())
        return refuse(home ? "home-marker" : "thread-marker");
    const inspectMessages = () => {
        const accepted = all(scope, '[data-accepted-prompt-id][data-chatgpt-search-message-ids]', 100), answers = all(scope, '[data-chatgpt-assistant-response][data-chatgpt-search-message-ids]', 100);
        if (!accepted || !answers || home && (accepted.length || answers.length))
            return null;
        const rows = [], seen = new Set();
        for (const node of accepted) {
            const id = ident(node.getAttribute("data-accepted-prompt-id")), bubbles = all(node, '[data-user-message-bubble="true"][data-user-message-has-prompt="true"]', 4), turn = node.closest('[data-turn-transcript]');
            if (!id || node.getAttribute("data-chatgpt-search-message-ids") !== id || !turn || !scope.contains(turn) || bubbles?.length !== 1 || !(bubbles[0] instanceof HTMLElement) || !visible(bubbles[0]) || seen.has(id) || !noObjects(bubbles[0]))
                return null;
            const body = bubbles[0], text = exactText(body);
            if (!textOK(text))
                return null;
            seen.add(id);
            rows.push({ root: node, message: { id, role: "user", text, complex: false } });
        }
        for (const node of answers) {
            const id = ident(node.getAttribute("data-chatgpt-search-message-ids")), turn = node.closest('[data-turn-transcript]');
            if (!id || !turn || !scope.contains(turn) || seen.has(id))
                return null;
            const bodies = all(node, '[data-markdown-text-style="assistant-message"]', 4);
            if (bodies?.length !== 1 || !(bodies[0] instanceof HTMLElement) || !visible(bodies[0]) || !noObjects(bodies[0]))
                continue; // rich/tool content is never reconstructed
            const text = exactText(bodies[0]);
            if (!textOK(text))
                continue;
            seen.add(id);
            rows.push({ root: node, message: { id, role: "assistant", text, complex: false } });
        }
        rows.sort((a, b) => a.root.compareDocumentPosition(b.root) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
        if (thread && !rows.some(r => r.message.role === "user"))
            return null;
        return rows.map(row => row.message);
    };
    const messages = inspectMessages();
    if (!messages)
        return refuse("messages");
    const proof = (expected) => {
        if (!live() || !marker() || !popupClear())
            return null;
        const forms = all(document, 'form[data-chatgpt-composer]', 8), editors = all(document, '[contenteditable]:not([contenteditable="false"]),textarea,[role="textbox"]', 16);
        if (forms?.length !== 1 || editors?.length !== 1 || !(forms[0] instanceof HTMLFormElement) || !(editors[0] instanceof HTMLElement))
            return null;
        const form = forms[0], editor = editors[0], labels = home ? ["ChatGPT'ye sor Geçici sohbet", "Ask ChatGPT Temporary chat", "ChatGPT'ye sor", "Ask ChatGPT"] : ["Geçici sohbet", "Temporary chat"];
        const self = (s) => !s || s.toLowerCase() === "_self";
        if (!scope.contains(form) || !form.contains(editor) || !visible(form) || !visible(editor) || form.getAttribute("data-composer-placement") !== (home ? "home" : "thread") || form.getAttribute("data-thread-find-composer") !== "true" ||
            !editor.matches('[data-composer-markdown][contenteditable="true"][role="textbox"][aria-multiline="true"]') || (home ? ["ChatGPT ile çalış", "Work with ChatGPT"].includes(editor.getAttribute("aria-label") ?? "") : !labels.includes(editor.getAttribute("aria-label") ?? "") || editor.hasAttribute("aria-labelledby")) || !noObjects(editor) ||
            form.action !== route || !self(form.getAttribute("target")) || !self(document.querySelector('base[target]')?.getAttribute("target") ?? null) || !["", "post"].includes((form.getAttribute("method") ?? "").toLowerCase()) || form.querySelector('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') ||
            (expected === undefined ? Boolean((editor.textContent ?? "").replace(/[\s\u200b]/gu, "") || editor.innerText.replace(/[\s\u200b]/gu, "")) : exactText(editor) !== expected))
            return null;
        const pending = '[aria-busy="true"],[data-testid*="attachment"],[data-testid*="file-chip"],[data-testid*="upload-progress"],[class*="composer-attachment"],[class*="resource-card"],[data-system-hint-type],[data-inline-selection-pill],[app-mention-name],[data-testid="stop-button"],[data-testid="stop-generating-button"]';
        if (form.matches(pending) || form.querySelector(pending))
            return null;
        const files = all(document, 'input[type="file"]', 32), fields = all(form, 'input,textarea,select,[contenteditable]:not([contenteditable="false"])', 64);
        if (!files || files.some(n => !(n instanceof HTMLInputElement) || !n.files || n.files.length !== 0) || !fields || fields.some(n => n !== editor && (!(n instanceof HTMLInputElement) || n.type !== "file" || n.form !== form)))
            return null;
        const approvals = all(document, 'button,[role="button"],[role="menuitem"]', 4096);
        if (!approvals || approvals.some(n => visible(n) && [n.getAttribute("aria-label") ?? "", n.getAttribute("title") ?? "", n instanceof HTMLElement ? n.innerText : ""].some(v => /^(?:Approve|Approve action|Approve once|Allow|Allow once|Always allow|Confirm action|Deny|Reject|Onayla|Bir kez onayla|İzin ver|Her zaman izin ver|Reddet)$/iu.test(normalize(v)))))
            return null;
        const buttons = all(form, 'button,[role="button"],[role="switch"],[role="checkbox"]', 128);
        if (!buttons || buttons.some(n => ["aria-pressed", "aria-checked", "aria-selected"].some(a => n.getAttribute(a) === "true") || /^(?:Stop|Durdur|Stop generating|Yanıtı durdur|Remove|Kaldır|Approve|Allow|Onayla|İzin ver)(?:$|\s)/iu.test(n.getAttribute("aria-label") ?? "")))
            return null;
        const sends = all(form, 'button[type="submit"]', 8);
        if (sends?.length !== 1 || !(sends[0] instanceof HTMLButtonElement))
            return null;
        const button = sends[0], names = ["Gönder", "Send", "Send message"], aria = button.getAttribute("aria-label"), title = button.getAttribute("title"), shown = normalize(button.innerText);
        if (!visible(button) || button.form !== form || !aria || !names.includes(aria) || title !== null && title !== aria || shown && shown !== aria || button.hasAttribute("aria-labelledby") || button.hasAttribute("aria-haspopup") || button.closest('a,[role="link"]') || button.querySelector('a,button,input,select,textarea,[role="button"]'))
            return null;
        return { form, editor, button };
    };
    const world = window;
    const current = world.__equinoxTemporaryConversation;
    const same = (a, b) => Boolean(b && a.form === b.form && a.editor === b.editor && a.button === b.button);
    const ids = messages.map(m => m.id), sameIds = (old) => ids.length === old.length && old.every((v, i) => v === ids[i]);
    if (input.operation === "read") {
        const p = proof(), ready = !!p && p.button.disabled && messages.every((m, i) => m.role === (i % 2 ? "assistant" : "user")) && messages.length % 2 === 0;
        // Never allow a read to replace an outstanding inserted/attempted grant
        // in the same document until its exact result is separately observed.
        if (ready && !(current?.owner === input.owner && current.document === document && (current.inserted !== undefined || current.attempted)))
            world.__equinoxTemporaryConversation = { owner: input.owner, document, route, lease: input.lease, proof: p, ids };
        const grant = world.__equinoxTemporaryConversation, admitted = ready && grant?.owner === input.owner && grant.document === document && !grant.inserted && !grant.attempted && grant.lease === input.lease;
        return { status: "ready", messages, canSend: !!admitted, working: thread && messages.at(-1)?.role === "user", ...(!admitted ? { diagnostic: !p ? "composer" : !p.button.disabled ? "submit-state" : "grant" } : {}), ...(admitted ? { lease: input.lease } : {}) };
    }
    if (!current || current.owner !== input.owner || current.document !== document || current.route !== route || current.lease !== input.lease || current.attempted || !sameIds(current.ids) || !textOK(input.text))
        return refuse();
    const value = input.text;
    if (input.operation === "insert") {
        const p = proof();
        if (current.inserted !== undefined || !same(current.proof, p) || !p.button.disabled)
            return refuse();
        p.editor.focus();
        if (!live() || document.activeElement !== p.editor || !same(current.proof, proof()))
            return refuse();
        current.inserted = value;
        try {
            if (!document.execCommand("insertText", false, value) || !same(current.proof, proof(value)))
                return refuse();
        }
        catch {
            return refuse();
        }
        return { status: "inserted" };
    }
    const p = proof(value);
    if (current.inserted !== value || !same(current.proof, p))
        return refuse();
    if (p.button.disabled || p.button.getAttribute("aria-disabled") === "true")
        return { status: "waiting" };
    if (input.operation === "ready")
        return { status: "ready" };
    if (input.operation !== "send" || !live())
        return refuse();
    current.attempted = true;
    p.button.click();
    return { status: "dispatched" };
}
export function createAssistantTemporaryConversation(contents) {
    const owner = randomUUID();
    let admitted = null, busy = false, uncertain = false, disposed = false, revision = 0;
    // After one accepted send, a fresh isolated grant may be admitted only
    // when its actual user ID/text was independently observed. The old world
    // remains consumed; reset by a fresh owner nonce for the verified next turn.
    let leaseOwner = owner;
    async function probe(operation, route, selected, lease, text) {
        if (disposed || contents.isDestroyed() || contents.isLoadingMainFrame() || !selected() || contents.getURL() !== route || !temporaryCanonical(route))
            return null;
        const expires = Date.now() + 1400;
        let timer;
        try {
            const input = { operation, owner: leaseOwner, route, expires, ...(lease ? { lease } : {}), ...(text !== undefined ? { text } : {}) };
            const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1023, [{ code: `(${temporaryConversationPage.toString()})(${JSON.stringify(input)})` }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expires - Date.now())); })]);
            return !disposed && !contents.isDestroyed() && selected() && (operation === "send" || contents.getURL() === route) && result ? result : null;
        }
        catch {
            return null;
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    }
    async function snapshot(selected) {
        if (disposed || busy || !selected() || contents.isDestroyed())
            return { verified: false, messages: [], canSend: false, working: busy, ...(uncertain ? { uncertain: true } : {}) };
        const route = contents.getURL();
        if (!temporaryCanonical(route))
            return { verified: false, messages: [], canSend: false, working: temporaryTransition(route), diagnostic: temporaryTransition(route) ? "transition" : "noncanonical", ...(uncertain ? { uncertain: true } : {}) };
        const token = randomUUID(), observedRevision = ++revision, r = await probe("read", route, selected, token);
        if (busy || disposed || revision !== observedRevision)
            return { verified: false, messages: [], canSend: false, working: busy, ...(uncertain ? { uncertain: true } : {}) };
        admitted = null;
        const diagnostic = r?.diagnostic && ["route", "main", "gate", "home-marker", "thread-marker", "messages", "composer", "submit-state", "grant"].includes(r.diagnostic) ? r.diagnostic : undefined;
        if (r?.status !== "ready" || !r.messages)
            return { verified: false, messages: [], canSend: false, working: false, diagnostic: diagnostic ?? "receipt", ...(uncertain ? { uncertain: true } : {}) };
        if (!uncertain && r.canSend && r.lease === token)
            admitted = { token, route, messages: r.messages };
        return { verified: true, messages: r.messages, canSend: !!admitted, working: r.working === true, ...(!admitted && diagnostic ? { diagnostic } : {}), ...(admitted ? { token } : {}), ...(uncertain ? { uncertain: true } : {}) };
    }
    async function send(token, text, selected) {
        const previous = admitted;
        if (disposed || busy || uncertain || !selected() || !previous || previous.token !== token || contents.getURL() !== previous.route || typeof text !== "string" || !text.trim() || text.length > 12000 || /[\u0000\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text))
            return { outcome: "refused" };
        busy = true;
        ++revision;
        admitted = null;
        const route = previous.route, until = Date.now() + 8000;
        try {
            const inserted = await probe("insert", route, selected, token, text);
            if (inserted?.status !== "inserted") {
                uncertain = true;
                return { outcome: "uncertain" };
            }
            let ready = false;
            while (selected() && Date.now() < until - 4000) {
                const p = await probe("ready", route, selected, token, text);
                if (p?.status === "ready") {
                    ready = true;
                    break;
                }
                if (p?.status !== "waiting")
                    break;
                await new Promise(r => setTimeout(r, 80));
            }
            if (!ready) {
                uncertain = true;
                return { outcome: "uncertain" };
            }
            const result = await probe("send", route, selected, token, text);
            if (result?.status === "refused") {
                uncertain = true;
                return { outcome: "uncertain" };
            }
            while (selected() && Date.now() < until) {
                const next = contents.getURL();
                if (!temporaryTransition(next))
                    break;
                if (temporaryCanonical(next) && (route === TEMPORARY_HOME ? THREAD.test(next) : next === route)) {
                    const observed = await probe("read", next, selected, randomUUID());
                    const rows = observed?.messages ?? [];
                    if (observed?.status === "ready" && rows.length > previous.messages.length && previous.messages.every((m, i) => rows[i]?.id === m.id && rows[i]?.role === m.role && rows[i]?.text === m.text)) {
                        const added = rows.slice(previous.messages.length).filter(m => m.role === "user");
                        if (added.length === 1 && added[0].text === text && !previous.messages.some(m => m.id === added[0].id)) {
                            leaseOwner = randomUUID();
                            return { outcome: "confirmed" };
                        }
                    }
                }
                await new Promise(r => setTimeout(r, 120));
            }
            uncertain = true;
            return { outcome: "uncertain" };
        }
        catch {
            uncertain = true;
            return { outcome: "uncertain" };
        }
        finally {
            busy = false;
        }
    }
    return { snapshot, send, dispose() { disposed = true; ++revision; admitted = null; } };
}
