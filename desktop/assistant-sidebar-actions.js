import { randomUUID } from "node:crypto";
// Fixed isolated-world DOM adapter. No URLs, private provider data, generic
// controls, or arbitrary script are accepted from the native UI.
function sidebarOperation(input) {
    const no = (reason) => ({ status: "refused", reason });
    const routeOf = (value) => { try {
        const url = new URL(value);
        return url.origin === "https://chatgpt.com" && !url.username && !url.password && !url.search && !url.hash && (/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(url.pathname) || url.pathname === "/") ? url.origin + url.pathname.replace(/\/$/u, "").concat(url.pathname === "/" ? "/" : "") : null;
    }
    catch {
        return null;
    } };
    if (Date.now() >= input.expires || routeOf(location.href) !== input.route || !/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}$/u.test(input.id))
        return no("sidebar-route");
    const tidy = (v) => v.normalize("NFC").replace(/\s+/gu, " ").trim();
    const rendered = (el, allowOwnOpacity = false) => {
        if (!el.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        for (let n = el, depth = 0; n && depth < 24; n = n.parentElement, depth++) {
            const style = getComputedStyle(n);
            if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0 && !(allowOwnOpacity && n === el) ||
                style.clip !== "auto" || /^(?:inset\(50%|circle\(0)/u.test(style.clipPath))
                return false;
        }
        return true;
    };
    const visible = (el) => {
        if (!rendered(el))
            return false;
        const r = el.getBoundingClientRect();
        if (r.width >= 2 && r.height >= 2)
            return true;
        // Actual shell can use display:contents wrappers for the history nav.
        if (getComputedStyle(el).display !== "contents")
            return false;
        const children = Array.from(el.querySelectorAll('a[href],button,h2,h3'));
        return children.length <= 256 && children.some(child => { const box = child.getBoundingClientRect(); return rendered(child) && box.width >= 2 && box.height >= 2; });
    };
    const shown = (root, sel) => Array.from(root.querySelectorAll(sel)).filter(visible);
    const label = (el) => {
        const inner = el instanceof HTMLElement ? el.innerText : "";
        if (inner.trim())
            return tidy(inner);
        // Same detached-renderer fallback as the native sidebar projection:
        // only visible direct text nodes in this exact local semantic owner.
        let visited = 0, invalid = false;
        const fragments = [];
        const walk = (node, depth) => {
            if (invalid || ++visited > 96 || depth > 10) {
                invalid = true;
                return;
            }
            if (node.nodeType === Node.TEXT_NODE) {
                const raw = node.nodeValue ?? "";
                if (!raw.trim()) {
                    if (fragments.length)
                        fragments.push(raw);
                    return;
                }
                const parent = node.parentElement;
                if (!parent || !rendered(parent))
                    return;
                const css = getComputedStyle(parent);
                if (Number.parseFloat(css.fontSize) <= 0 || css.color === "transparent" || /^rgba\([^)]*,\s*0(?:\.0+)?\)$/u.test(css.color) || Math.abs(Number.parseFloat(css.textIndent) || 0) >= 1000)
                    return;
                if (!/^(?:A|BUTTON|DIV|SPAN|P|H2|H3|STRONG|B|EM|I|SMALL)$/u.test(parent.tagName)) {
                    invalid = true;
                    return;
                }
                const range = document.createRange();
                range.selectNodeContents(node);
                const painted = Array.from(range.getClientRects()).some(rect => rect.width > 0 && rect.height > 0);
                const leaf = parent.children.length === 0 && visible(parent) && Array.from(parent.childNodes).filter(child => child.nodeType === Node.TEXT_NODE && Boolean(child.nodeValue?.trim())).length === 1;
                if (!painted && !leaf) {
                    invalid = true;
                    return;
                }
                fragments.push(raw);
                return;
            }
            if (!(node instanceof Element) || node !== el && !rendered(node))
                return;
            if (node !== el && node.matches('a[href],button,input,select,textarea,[contenteditable="true"],iframe,[role="button"],[role="link"]')) {
                invalid = true;
                return;
            }
            if (node.tagName.toLowerCase() === "svg") {
                if (node.querySelector("text"))
                    invalid = true;
                return;
            }
            for (const child of node.childNodes)
                walk(child, depth + 1);
        };
        walk(el, 0);
        return invalid ? "" : tidy(fragments.join(""));
    };
    const popupSelector = '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"],[data-state="open"][data-side][data-align]';
    const popups = () => shown(document, popupSelector).filter(node => !node.closest('[data-state="closed"]'));
    const safeAction = (el) => el instanceof HTMLElement && !el.closest('a[href],form,[aria-disabled="true"],[disabled]') && !el.querySelector('a[href],form,input,textarea,select,button,[contenteditable="true"]') && !(el instanceof HTMLButtonElement && el.type !== "button") && !el.hasAttribute("href") && !el.hasAttribute("formaction") && !el.hasAttribute("formtarget");
    let rowFailure = "sidebar-row-identity";
    const exactHoverTrigger = (node, row, title) => {
        if (!(node instanceof HTMLButtonElement) || !safeAction(node) || !node.id || document.querySelectorAll('#' + CSS.escape(node.id)).length !== 1 ||
            node.closest('[role="group"][data-sidebar-archive-chatgpt-id][data-sidebar-cycle-item]') !== row ||
            !node.matches('button[aria-haspopup="menu"][aria-expanded][data-state][aria-label]'))
            return false;
        const expanded = node.getAttribute("aria-expanded"), state = node.getAttribute("data-state");
        if (!(expanded === "false" && state === "closed" || expanded === "true" && state === "open"))
            return false;
        const spoken = tidy(node.getAttribute("aria-label") ?? "");
        if (!spoken || !title || !spoken.includes(title) || spoken === title)
            return false;
        const box = node.getBoundingClientRect();
        return box.width >= 2 && box.height >= 2 && rendered(node, true) && visible(row);
    };
    const rows = () => {
        rowFailure = "sidebar-row-nav";
        const sidebar = document.querySelectorAll('#app-shell-sidebar');
        if (sidebar.length !== 1)
            return [];
        const nav = shown(sidebar[0], 'nav,[role="navigation"]').filter(n => /^(?:Chat history|Sohbet geçmişi)$/iu.test(n.getAttribute("aria-label") ?? ""));
        if (nav.length !== 1)
            return [];
        rowFailure = "sidebar-row-link";
        return shown(nav[0], 'a[data-interactive-row-link][href]').flatMap(node => {
            if (!(node instanceof HTMLAnchorElement) || routeOf(node.href) !== "https://chatgpt.com" + input.id || node.hasAttribute("download") || node.target && node.target !== "_self")
                return [];
            rowFailure = "sidebar-row-owner";
            const title = node.closest('[data-thread-title-trigger]'), row = node.closest('[role="group"][data-sidebar-archive-chatgpt-id][data-sidebar-cycle-item]');
            if (!title || !row || !row.contains(title) || !nav[0].contains(row) || row.getAttribute("data-sidebar-archive-chatgpt-id") !== input.id.split("/").at(-1))
                return [];
            rowFailure = "sidebar-row-title";
            const rowTitle = label(node);
            const titles = [node.getAttribute("aria-label"), node.getAttribute("data-sidebar-row-label"), row.getAttribute("aria-label")].filter(value => Boolean(value?.trim())).map(value => tidy(value));
            if (!rowTitle || rowTitle.length > 200 || /[\u0000-\u001f\u007f]/u.test(rowTitle) || !titles.every(value => value === rowTitle))
                return [];
            rowFailure = "sidebar-row-trigger";
            const buttons = Array.from(row.querySelectorAll('button[aria-haspopup="menu"]')).filter(b => exactHoverTrigger(b, row, rowTitle));
            if (buttons.length !== 1)
                return [];
            rowFailure = "sidebar-row-identity";
            return [{ row, title, anchor: node, button: buttons[0] }];
        });
    };
    const world = globalThis;
    const same = (row, state) => row.row === state.row.row && row.anchor === state.row.anchor && row.button === state.row.button && row.title === state.row.title;
    const current = (state) => { const candidates = rows(); return candidates.length === 1 && same(candidates[0], state) ? candidates[0] : null; };
    const popup = (state) => {
        const row = current(state);
        if (!row || row.button.getAttribute("aria-expanded") !== "true")
            return null;
        const linked = row.button.getAttribute("aria-controls");
        if (!linked)
            return null;
        const matches = Array.from(document.querySelectorAll('[id]')).filter(n => n.id === linked);
        if (matches.length !== 1 || !(matches[0] instanceof HTMLElement) || matches[0].getAttribute("role") !== "menu" || !visible(matches[0]))
            return null;
        const found = matches[0];
        if (state.popup && state.popup !== found || popups().some(n => n !== found && (!n.contains(found) && !found.contains(n) || n.matches('[role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"]'))))
            return null;
        return found;
    };
    const parse = (node) => {
        const choices = new Map(), items = [];
        const candidates = shown(node, '[role="menuitem"]');
        if (!candidates.length || candidates.length > 16)
            return null;
        for (const item of candidates) {
            if (!(item instanceof HTMLElement) || item.closest('[role="menu"]') !== node)
                return null;
            const raw = label(item);
            const names = [['pin', /^(?:Pin|Sabitle)(?: P)?$/iu], ['unpin', /^(?:Unpin|Sabitlemeyi kaldır)(?: P)?$/iu], ['rename', /^(?:Rename|Yeniden adlandır)(?: R)?$/iu], ['archive', /^(?:Archive|Arşivle)(?: A)?$/iu], ['share', /^(?:Share|Paylaş)$/iu], ['copy-link', /^(?:Copy link|Bağlantıyı kopyala)$/iu], ['lock', /^(?:Lock|Kilitle)$/iu], ['move-project', /^(?:Move to project|Projeye taşı)$/iu], ['delete', /^(?:Delete|Sil)$/iu]];
            const match = names.filter(([, pattern]) => pattern.test(raw));
            if (match.length !== 1)
                continue;
            const id = match[0][0];
            if (choices.has(id))
                return null;
            const aria = tidy(item.getAttribute("aria-label") ?? "");
            if (aria && !match[0][1].test(aria))
                return null;
            const allow = ["pin", "unpin", "rename"].includes(id) && safeAction(item) && !item.hasAttribute("aria-haspopup");
            if (allow)
                choices.set(id, item);
            items.push({ id, label: raw, disabled: !allow, ...(id === "archive" ? { confirmation: true } : {}), ...(id === "rename" ? { text: true } : {}) });
        }
        if (choices.has("pin") && choices.has("unpin"))
            return null;
        return { items, choices };
    };
    const groupOf = (row) => { const container = row.row.closest('[data-sidebar-nav-list]') ?? row.row.parentElement; if (!container)
        return ""; const heading = shown(container, '[role="heading"],h2,h3').filter(n => !n.closest('[data-sidebar-archive-chatgpt-id]')); const previous = container.previousElementSibling; const labels = heading.map(label); if (previous && visible(previous) && previous.matches('[role="heading"],h2,h3'))
        labels.push(label(previous)); const found = labels.filter(v => /^(?:Pinned|Pinned chats|Sabitlenenler|Sabitlenmiş sohbetler|Recent|Recent chats|Son sohbetler|Sohbetler)$/iu.test(v)); return found.length === 1 ? found[0] : ""; };
    if (input.op === "open") {
        if (world.__equinoxNativeSidebarAction || popups().length)
            return no("sidebar-popup-conflict");
        const candidates = rows();
        if (candidates.length !== 1)
            return no(candidates.length > 1 ? "sidebar-row-identity" : rowFailure);
        const row = candidates[0];
        if (row.button.getAttribute("aria-expanded") !== "false" || row.button.getAttribute("data-state") !== "closed")
            return no("sidebar-trigger-state");
        const state = { key: input.key, document: input.key, route: input.route, id: input.id, row, baseline: label(row.anchor), group: groupOf(row) };
        world.__equinoxNativeSidebarAction = state;
        // A single exact pointerdown mirrors the provider's Radix menu trigger.
        // No second attempt or arbitrary click when the UI does not open.
        row.button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true }));
        return { status: "dispatched", document: state.document };
    }
    const state = world.__equinoxNativeSidebarAction;
    if (!state || state.key !== input.key || state.document !== input.document || state.route !== input.route || state.id !== input.id)
        return no("sidebar-session");
    if (input.op === "verify" || input.op === "verify-read") {
        if (!state.dispatched)
            return no("sidebar-action-unadmitted");
        const candidates = rows();
        // Disappearance is not archive proof: the sidebar may virtualize or remount.
        if (state.dispatched === "archive")
            return { status: "waiting" };
        if (state.dispatched === "rename") {
            if (state.renameSaved && candidates.length === 1 && label(candidates[0].anchor) === state.text && popups().length === 0) {
                delete world.__equinoxNativeSidebarAction;
                return { status: "confirmed" };
            }
            if (state.renameSaved || input.op === "verify-read")
                return { status: "waiting" };
            // The genuine provider inline rename replaces the row anchor with one
            // focused input. Rebind only to the original physical row, not another
            // equal-title/ID row, and refuse every other editor or modal.
            const row = state.row.row, sidebar = document.querySelectorAll('#app-shell-sidebar');
            const nav = sidebar.length === 1 ? shown(sidebar[0], 'nav,[role="navigation"]').filter(n => /^(?:Chat history|Sohbet geçmişi)$/iu.test(n.getAttribute("aria-label") ?? "")) : [];
            if (nav.length !== 1 || !row.isConnected || !nav[0].contains(row) || popups().length || !row.matches('[role="group"][data-sidebar-archive-chatgpt-id][data-sidebar-cycle-item]') || row.getAttribute("data-sidebar-archive-chatgpt-id") !== input.id.split("/").at(-1) || shown(nav[0], '[role="group"][data-sidebar-archive-chatgpt-id][data-sidebar-cycle-item]').filter(n => n.getAttribute("data-sidebar-archive-chatgpt-id") === input.id.split("/").at(-1)).length !== 1)
                return { status: "waiting" };
            const fields = shown(row, 'input[data-inline-rename-input][data-codex-escape-boundary][aria-label]');
            if (fields.length !== 1 || !(fields[0] instanceof HTMLInputElement))
                return { status: "waiting" };
            const field = fields[0];
            const exactInput = (value) => field.isConnected && row.contains(field) && row.isConnected && nav[0].contains(row) && row.getAttribute("data-sidebar-archive-chatgpt-id") === input.id.split("/").at(-1) && document.activeElement === field && field.value === value && field.type === "text" && !field.disabled && !field.readOnly && !field.form && !field.closest('form,a[href],[role="dialog"],[role="alertdialog"]') && field.matches('[data-inline-rename-input][data-codex-escape-boundary][aria-label]') && /^(?:Rename|Rename chat|Rename conversation|Chat name|Chat title|Yeniden adlandır|Sohbeti yeniden adlandır|Sohbet adı|Sohbet başlığı)$/iu.test(tidy(field.getAttribute("aria-label") ?? "")) && row.querySelectorAll('input,textarea,[contenteditable="true"]').length === 1 && shown(row, 'a[data-interactive-row-link][href]').length === 0 && !popups().length && routeOf(location.href) === input.route && Date.now() < input.expires;
            if (!exactInput(state.baseline))
                return { status: "waiting" };
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
            if (!setter)
                return no("sidebar-rename-input");
            setter.call(field, state.text);
            field.dispatchEvent(new Event("input", { bubbles: true }));
            if (!exactInput(state.text))
                return no("sidebar-rename-changed");
            state.renameSaved = true;
            field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
            return { status: "dispatched" };
        }
        if ((state.dispatched === "pin" || state.dispatched === "unpin") && candidates.length === 1 && popups().length === 0) {
            const group = groupOf(candidates[0]);
            const pinned = /^(?:Pinned|Pinned chats|Sabitlenenler|Sabitlenmiş sohbetler)$/iu.test(group);
            const wasPinned = /^(?:Pinned|Pinned chats|Sabitlenenler|Sabitlenmiş sohbetler)$/iu.test(state.group ?? "");
            if (group && state.group && pinned !== wasPinned && pinned === (state.dispatched === "pin")) {
                delete world.__equinoxNativeSidebarAction;
                return { status: "confirmed" };
            }
        }
        return { status: "waiting" };
    }
    if (state.dispatched)
        return no("sidebar-action-pending");
    if (input.op === "close-proof") {
        if (popups().length === 0 && current(state) && current(state).button.getAttribute("aria-expanded") !== "true") {
            delete world.__equinoxNativeSidebarAction;
            return { status: "closed" };
        }
        return { status: "waiting" };
    }
    const found = popup(state);
    if (!found) {
        if (input.op === "close" && popups().length === 0 && current(state) && current(state).button.getAttribute("aria-expanded") !== "true") {
            delete world.__equinoxNativeSidebarAction;
            return { status: "closed" };
        }
        return { status: "waiting" };
    }
    state.popup = found;
    if (input.op === "close") {
        // Only dismiss the exact admitted menu, never global Escape.
        const row = current(state);
        if (!row)
            return no("sidebar-row-changed");
        found.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        return { status: "dispatched" };
    }
    const parsed = parse(found);
    if (!parsed)
        return no("sidebar-menu-shape");
    if (input.op === "read") {
        state.choices = parsed.choices;
        return { status: "open", items: parsed.items, document: state.document };
    }
    if (input.op !== "act" || !input.action || !state.choices)
        return no("sidebar-action-unadmitted");
    const action = input.action, node = parsed.choices.get(action);
    if (!node || state.choices.get(action) !== node || !safeAction(node) || action === "rename" && (!input.text || input.text.length > 200 || /[\u0000-\u001f\u007f]/u.test(input.text)))
        return no("sidebar-action-changed");
    if (Date.now() >= input.expires || routeOf(location.href) !== input.route || popup(state) !== found)
        return no("sidebar-action-changed");
    state.dispatched = action;
    if (input.text !== undefined)
        state.text = input.text;
    node.click();
    return { status: "dispatched" };
}
export function createAssistantSidebarActions(contents) {
    let session = null, terminal = null, busy = false, disposed = false, generation = 0;
    const invalidate = (details) => { if (details && !details.isMainFrame)
        return; generation++; session = null; terminal = null; };
    const gone = () => invalidate();
    contents.on("did-start-navigation", invalidate);
    contents.on("render-process-gone", gone);
    const refused = (reason) => ({ outcome: "refused", reason });
    const uncertain = (reason) => ({ outcome: "uncertain", reason, pending: true });
    const execute = async (input, selected) => {
        if (disposed || contents.isDestroyed() || contents.isLoadingMainFrame() || !selected() || Date.now() >= input.expires)
            return null;
        const started = generation;
        let timer;
        try {
            const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1003, [{ code: `(${sidebarOperation.toString()})(${JSON.stringify(input)})` }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, input.expires - Date.now())); })]);
            return started === generation && !disposed && selected() && result && typeof result.status === "string" ? result : null;
        }
        catch {
            return null;
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    };
    const poll = async (input, selected, terminal) => { while (Date.now() < input.expires) {
        const probe = await execute(input, selected);
        if (!probe || terminal(probe))
            return probe;
        await new Promise(resolve => setTimeout(resolve, 70));
    } return null; };
    async function menu(route, id, stillSelected) {
        if (busy || session || !stillSelected())
            return refused("sidebar-busy");
        busy = true;
        try {
            const key = randomUUID(), expires = Date.now() + 2500;
            // Install quarantine before dispatch to preserve lost receipt semantics.
            const admitted = { key, route, id, token: randomUUID(), document: key, items: [], pending: true, expires: Date.now() + 60000, phase: "open" };
            session = admitted;
            terminal = null;
            const opened = await execute({ op: "open", key, route, id, expires }, stillSelected);
            if (opened?.status === "refused") {
                if (session === admitted)
                    session = null;
                return refused(opened.reason ?? "sidebar-menu-unavailable");
            }
            if (!opened || session !== admitted)
                return uncertain("sidebar-open-unconfirmed");
            const result = await poll({ op: "read", key, route, id, document: key, expires }, stillSelected, p => p.status === "open" || p.status === "refused");
            if (result?.status !== "open" || !result.items || session !== admitted)
                return uncertain("sidebar-open-unconfirmed");
            admitted.pending = false;
            delete admitted.phase;
            admitted.items = result.items;
            return { outcome: "confirmed", menu: { token: admitted.token, items: admitted.items } };
        }
        finally {
            busy = false;
        }
    }
    async function act(route, token, id, action, stillSelected, text, confirmed = false) {
        const admitted = session;
        if (busy || !admitted || admitted.pending || admitted.route !== route || admitted.id !== id || admitted.token !== token || Date.now() >= admitted.expires || !stillSelected())
            return refused("sidebar-action-unadmitted");
        const item = admitted.items.find(i => i.id === action && !i.disabled);
        if (!item || item.confirmation && !confirmed || action === "rename" && (!text || text.trim() !== text || text.length > 200))
            return refused("sidebar-action-unadmitted");
        busy = true;
        admitted.pending = true;
        admitted.phase = "action";
        try {
            const expires = Date.now() + 5000;
            const result = await execute({ op: "act", key: admitted.key, route, id, document: admitted.document, action, ...(text !== undefined ? { text } : {}), expires }, stillSelected);
            if (result?.status === "refused") {
                admitted.pending = false;
                delete admitted.phase;
                return refused(result.reason ?? "sidebar-action-refused");
            }
            if (!result || session !== admitted)
                return uncertain("sidebar-action-unconfirmed");
            const verified = await poll({ op: "verify", key: admitted.key, route, id, document: admitted.document, expires }, stillSelected, p => p.status === "confirmed" || p.status === "refused");
            if (verified?.status === "confirmed" && session === admitted) {
                terminal = { route, id };
                session = null;
                return { outcome: "confirmed" };
            }
            return uncertain("sidebar-action-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    async function close(route, token, id, stillSelected) {
        const a = session;
        if (busy || !a || a.pending || a.route !== route || a.token !== token || a.id !== id || !stillSelected())
            return refused("sidebar-close-unadmitted");
        busy = true;
        a.pending = true;
        a.phase = "close";
        try {
            const expires = Date.now() + 2500;
            const input = { op: "close", key: a.key, route, id, document: a.document, expires };
            const out = await execute(input, stillSelected);
            const verified = out?.status === "closed" ? out : out?.status === "dispatched" ? await poll({ ...input, op: "close-proof" }, stillSelected, p => p.status === "closed" || p.status === "refused") : null;
            if (verified?.status === "closed" && session === a) {
                terminal = { route, id };
                session = null;
                return { outcome: "confirmed" };
            }
            return uncertain("sidebar-close-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    async function recover(route, id, stillSelected) {
        const a = session;
        if (busy || !stillSelected())
            return refused("sidebar-recovery-unadmitted");
        if (!a)
            return terminal?.route === route && terminal.id === id ? { outcome: "confirmed" } : refused("sidebar-recovery-unadmitted");
        if (a.route !== route || a.id !== id)
            return refused("sidebar-recovery-unadmitted");
        if (!a.pending)
            return { outcome: "confirmed", menu: { token: a.token, items: a.items } };
        busy = true;
        try {
            const expires = Date.now() + 2500;
            const probe = await execute({ op: a.phase === "open" ? "read" : a.phase === "close" ? "close-proof" : "verify-read", key: a.key, route, id, document: a.document, expires }, stillSelected);
            if (session !== a)
                return uncertain("sidebar-session-changed");
            if (a.phase === "open" && probe?.status === "open" && probe.items && Date.now() < a.expires) {
                a.pending = false;
                delete a.phase;
                a.items = probe.items;
                return { outcome: "confirmed", menu: { token: a.token, items: a.items } };
            }
            if (probe?.status === "closed" || probe?.status === "confirmed") {
                terminal = { route, id };
                session = null;
                return { outcome: "confirmed" };
            }
            return uncertain("sidebar-recovery-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    return { menu, act, close, recover, isOpen: () => Boolean(session), observe: () => session ? { route: session.route, id: session.id, pending: Boolean(session.pending) } : null, dispose() { disposed = true; invalidate(); contents.removeListener("did-start-navigation", invalidate); contents.removeListener("render-process-gone", gone); } };
}
