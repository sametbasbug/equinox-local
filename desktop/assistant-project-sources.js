import { randomUUID } from "node:crypto";
// Fixed read-only source menu projection. Opening/dismissing the observed
// menu is the only interaction; no source item, file picker, clipboard,
// connector, arbitrary selector, URL, content or value is admitted.
function sourceOperation(input) {
    const refused = (reason) => ({ status: "refused", reason });
    const routeMatch = /^https:\/\/chatgpt\.com\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.exec(input.route);
    if (!routeMatch || "project:" + routeMatch[1] !== input.id || location.href.replace(/\/$/u, "") !== input.route || Date.now() >= input.expires)
        return refused("project-source-route");
    const tidy = (value) => value.replace(/\s+/gu, " ").trim();
    const rendered = (node) => {
        if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        for (let part = node, depth = 0; part && depth < 24; part = part.parentElement, depth++) {
            const css = getComputedStyle(part);
            if (css.display === "none" || css.visibility !== "visible" || Number(css.opacity) === 0 || css.clip !== "auto" || /^(?:inset\(50%|circle\(0)/u.test(css.clipPath))
                return false;
        }
        return true;
    };
    const visible = (node) => {
        if (!rendered(node))
            return false;
        const box = node.getBoundingClientRect();
        if (box.width > 0 && box.height > 0)
            return true;
        if (getComputedStyle(node).display !== "contents")
            return false;
        const children = Array.from(node.querySelectorAll('button,h1,h2,h3,a[href]'));
        return children.length <= 256 && children.some(child => { const rect = child.getBoundingClientRect(); return rendered(child) && rect.width > 0 && rect.height > 0; });
    };
    const shown = (root, selector, limit = 128) => { const nodes = Array.from(root.querySelectorAll(selector)); return nodes.length <= limit ? nodes.filter(visible) : null; };
    const name = (root) => {
        const inner = root instanceof HTMLElement ? root.innerText : "";
        const clean = (value) => { const text = tidy(value); return text.length <= 200 && !/[\u0000-\u001f\u007f]/u.test(text) ? text : ""; };
        if (inner.trim())
            return clean(inner);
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
                if (!(Number.parseFloat(css.fontSize) > 0) || css.color === "transparent" || /^rgba\([^)]*,\s*0(?:\.0+)?\)$/u.test(css.color) || Math.abs(Number.parseFloat(css.textIndent) || 0) >= 1000)
                    return;
                if (!/^(?:BUTTON|DIV|SPAN|P|H1|H2|H3|STRONG|B|EM|I|SMALL)$/u.test(parent.tagName)) {
                    invalid = true;
                    return;
                }
                const range = document.createRange();
                range.selectNodeContents(node);
                const positive = Array.from(range.getClientRects()).some(r => r.width > 0 && r.height > 0);
                const leaf = parent.children.length === 0 && visible(parent) && Array.from(parent.childNodes).filter(child => child.nodeType === Node.TEXT_NODE && Boolean(child.nodeValue?.trim())).length === 1;
                if (!positive && !leaf) {
                    invalid = true;
                    return;
                }
                fragments.push(raw);
                return;
            }
            if (!(node instanceof Element) || node !== root && !rendered(node))
                return;
            if (node !== root && node.matches('a[href],button,input,select,textarea,[contenteditable="true"],iframe,[role="button"],[role="link"]')) {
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
        walk(root, 0);
        return invalid ? "" : clean(fragments.join(""));
    };
    const exactName = (node, wanted) => {
        if (!wanted || name(node) !== wanted)
            return false;
        for (const attr of ["aria-label", "title"]) {
            const value = tidy(node.getAttribute(attr) ?? "");
            if (value && value !== wanted)
                return false;
        }
        if (node.hasAttribute("aria-labelledby")) {
            const ids = (node.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u).filter(Boolean);
            if (!ids.length || new Set(ids).size !== ids.length)
                return false;
            const values = ids.map(id => { const matches = document.querySelectorAll('#' + CSS.escape(id)); return matches.length === 1 && visible(matches[0]) ? name(matches[0]) : ""; });
            if (values.some(value => !value) || values.join(" ") !== wanted)
                return false;
        }
        return true;
    };
    const uniqueId = (id) => Boolean(id && document.querySelectorAll('#' + CSS.escape(id)).length === 1);
    const safeButton = (node) => node.getAttribute("type") === "button" && !node.disabled && node.getAttribute("aria-disabled") !== "true" && !node.form &&
        !node.closest('form,a[href],[role="link"]') && !["formaction", "formmethod", "formtarget", "formnovalidate", "formenctype", "form", "target"].some(a => node.hasAttribute(a));
    const owner = () => {
        const sidebars = shown(document, '#app-shell-sidebar', 4), mains = shown(document, 'main[data-app-shell-main-surface="browser"]', 4);
        if (sidebars?.length !== 1 || mains?.length !== 1 || document.querySelector('form[data-logged-out]'))
            return null;
        const sidebar = sidebars[0], main = mains[0];
        const rows = shown(sidebar, '[role="group"][data-app-action-sidebar-project-row][data-app-action-sidebar-project-id][data-app-action-sidebar-project-label][data-sidebar-project-expandable]', 96);
        const matched = rows?.filter(row => row.getAttribute("data-app-action-sidebar-project-id") === routeMatch[1]);
        if (matched?.length !== 1)
            return null;
        const project = matched[0], outer = project.closest('[data-sidebar-project-container-id][data-sidebar-project-kind="local"]');
        const projectButtons = shown(project, 'button[data-interactive-row-button][data-sidebar-row-label][aria-expanded][aria-label]', 4);
        if (!outer || outer.getAttribute("data-sidebar-project-container-id") !== input.id || project.getAttribute("data-app-action-sidebar-project-label") !== input.title ||
            projectButtons?.length !== 1 || projectButtons[0].getAttribute("aria-label") !== input.title || !exactName(projectButtons[0], input.title) ||
            [project.getAttribute("aria-label"), projectButtons[0].getAttribute("data-sidebar-row-label")].filter(value => Boolean(value?.trim())).some(value => tidy(value) !== input.title))
            return null;
        const headings = shown(main, 'h1', 4), tabs = shown(main, '[role="tab"]', 4), panels = shown(main, '[role="tabpanel"]', 4);
        if (headings?.length !== 1 || !exactName(headings[0], input.title) || tabs?.length !== 2 || panels?.length !== 1)
            return null;
        const sources = tabs.filter(tab => /^(?:Sources|Kaynaklar)$/iu.test(name(tab))), chats = tabs.filter(tab => /^(?:Chats|Sohbetler)$/iu.test(name(tab)));
        if (sources.length !== 1 || chats.length !== 1 || !(sources[0] instanceof HTMLButtonElement) || !(chats[0] instanceof HTMLButtonElement))
            return null;
        const sourceTab = sources[0], chatTab = chats[0], panel = panels[0];
        if (!safeButton(sourceTab) || !safeButton(chatTab) || !exactName(sourceTab, name(sourceTab)) || !exactName(chatTab, name(chatTab)) ||
            sourceTab.getAttribute("aria-selected") !== "true" || chatTab.getAttribute("aria-selected") !== "false" ||
            !uniqueId(sourceTab.id) || !uniqueId(chatTab.id) || !uniqueId(panel.id) || sourceTab.getAttribute("aria-controls") !== panel.id || panel.getAttribute("aria-labelledby") !== sourceTab.id)
            return null;
        const unselectedPanelId = chatTab.getAttribute("aria-controls");
        if (!unselectedPanelId || unselectedPanelId === panel.id || document.querySelectorAll('#' + CSS.escape(unselectedPanelId)).length)
            return null;
        const buttons = shown(panel, 'button[aria-haspopup="menu"]', 32), add = buttons?.filter(button => /^(?:Add source|Kaynak ekle)$/iu.test(name(button)));
        if (add?.length !== 1 || !(add[0] instanceof HTMLButtonElement))
            return null;
        const trigger = add[0], expanded = trigger.getAttribute("aria-expanded"), state = trigger.getAttribute("data-state");
        if (!safeButton(trigger) || !uniqueId(trigger.id) || !exactName(trigger, name(trigger)) || !(expanded === "false" && state === "closed" || expanded === "true" && state === "open"))
            return null;
        return { sidebar, project, outer, main, heading: headings[0], sourceTab, chatTab, panel, trigger };
    };
    // The project source upload may start immediately on file selection;
    // prove the complete marked composer is idle and empty, including hidden
    // marked forms. Never infer emptiness from a bounded title/name parser.
    const composerClean = (current) => {
        const forms = Array.from(document.querySelectorAll('form[data-chatgpt-composer]'));
        const editors = Array.from(document.querySelectorAll('[contenteditable="true"],textarea'));
        if (forms.length > 1 || editors.length > 8 || document.querySelector('form[data-logged-out]'))
            return false;
        const potential = (node) => {
            if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
                return false;
            for (let part = node, depth = 0; part && depth < 24; part = part.parentElement, depth++) {
                const css = getComputedStyle(part);
                if (css.display === "none" || css.visibility !== "visible")
                    return false;
            }
            return true;
        };
        // An active approval/pending provider island is not a harmless menu.
        // The exact owned source menu, if open, has no approval controls.
        const approvals = Array.from(document.querySelectorAll('[data-testid*="approval"],iframe,[role="dialog"],[role="alertdialog"],[data-homepage-takeover]:not([data-homepage-takeover="false"]),[data-composer-expanded]:not([data-composer-expanded="false"])'));
        const buttons = Array.from(document.querySelectorAll('button,[role="button"],[role="menuitem"]'));
        const approval = /^(?:Approve|Approve action|Allow|Allow once|Always allow|Deny|Reject|Confirm|Authorize|Onayla|Onayla ve devam et|İzin ver|Bir kez izin ver|Her zaman izin ver|Reddet|Yetkilendir)$/iu;
        const labels = (node) => [node.getAttribute("aria-label") ?? "", node.getAttribute("title") ?? "", node instanceof HTMLElement ? node.innerText : "", node.textContent ?? ""].map(tidy).filter(Boolean);
        if (approvals.length > 128 || approvals.some(potential) || buttons.length > 4096 || buttons.some(node => potential(node) && labels(node).some(text => approval.test(text))))
            return false;
        if (!forms.length)
            return !editors.length;
        const form = forms[0], self = (target) => !target || target.toLowerCase() === "_self";
        if (!(form instanceof HTMLFormElement) || !form.isConnected || !current.main.contains(form) || form.hasAttribute("data-logged-out") ||
            form.getAttribute("data-composer-placement") !== "home" || form.getAttribute("data-thread-find-composer") !== "true" ||
            form.action.replace(/\/$/u, "") !== input.route || !self(form.getAttribute("target")) || !self(document.querySelector("base[target]")?.getAttribute("target") ?? null) ||
            !["", "post"].includes((form.getAttribute("method") ?? "").toLowerCase()))
            return false;
        const marked = Array.from(form.querySelectorAll('[data-composer-markdown][contenteditable="true"][role="textbox"]'));
        if (marked.length !== 1 || editors.length !== 1 || editors[0] !== marked[0] || !(marked[0] instanceof HTMLElement))
            return false;
        const editor = marked[0], editorLabels = [input.title + " içinde Yeni sohbet", input.title + " içinde yeni sohbet", "New chat in " + input.title];
        const editorWrapper = editor.closest('[data-composer-input][data-composer-input-variant="home"]');
        if (!editorWrapper || !form.contains(editorWrapper) || editor.getAttribute("aria-multiline") !== "true" || !editorLabels.includes(editor.getAttribute("aria-label") ?? ""))
            return false;
        if ((editor.textContent ?? "").replace(/[\s\u200b]/gu, "") || editor.innerText.replace(/[\s\u200b]/gu, "") ||
            editor.querySelector('a,area,img,picture,video,audio,source,track,canvas,svg,math,iframe,object,embed,portal,details,summary,button,input,textarea,select,option,label,form,fieldset,dialog,[href],[src],[srcset],[contenteditable],[tabindex],[draggable="true"],[popover],[role]:not([role="none"]):not([role="presentation"]),[data-inline-selection-pill],[app-mention-name]'))
            return false;
        // Inspect ALL marked form controls, not just visible ones. Draft
        // placeholders do not count as content, but selected modes, a pending
        // attachment, real input values, or any ambiguous primary action do.
        const pending = '[aria-busy="true"],[class*="composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="attachment-chip"],[data-testid*="upload-progress"],[class*="resource-card"],[data-testid="stop-button"],[data-testid="stop-generating-button"],[data-system-hint-type],[data-prompt-link-href],[data-inline-selection-pill],[app-mention-name]';
        if (form.matches(pending) || form.querySelector(pending))
            return false;
        const fields = Array.from(form.querySelectorAll('input,textarea,select,[contenteditable="true"]'));
        if (fields.length > 64 || fields.some(node => {
            if (node === editor)
                return false;
            if (node instanceof HTMLInputElement && node.type === "file")
                return !node.files || node.files.length !== 0 || node.form !== form;
            // The exact observed composer has no additional text/select
            // editors. A hidden implementation input of unknown meaning is
            // not an admitted empty composer.
            return true;
        }))
            return false;
        const controls = Array.from(form.querySelectorAll('button,[role="button"],[role="switch"],[role="checkbox"]'));
        const stop = /^(?:Stop|Durdur|Stop generating|Stop streaming|Stop response|Yanıtı durdur|Oluşturmayı durdur)$/iu;
        const removeMode = /^(?:Remove|Turn off|Disable|Kaldır|Devre dışı bırak)\s+|(?:\s+kaldır|\s+devre dışı bırak)$/iu;
        const knownPrimary = /^(?:Send|Send prompt|Send message|Gönder|İlet|Mesajı gönder|Voice mode|Start voice mode|Start voice|Use voice mode|Sesli mod|Sesli modu başlat|Sesli sohbeti başlat)$/iu;
        if (controls.length > 128 || controls.some(node => {
            if (["aria-pressed", "aria-selected", "aria-checked"].some(attr => node.getAttribute(attr) === "true") || labels(node).some(text => stop.test(text) || removeMode.test(text) || approval.test(text)))
                return true;
            return node.matches('[data-composer-body] button.bg-composer-primary') && !node.matches('button[data-testid="send-button"][type="submit"],button#composer-submit-button[type="submit"]:not([data-testid="stop-button"])') && !labels(node).some(text => knownPrimary.test(text));
        }))
            return false;
        return true;
    };
    const uploadInput = (current) => {
        if (!composerClean(current))
            return null;
        const all = Array.from(document.querySelectorAll('input[type="file"]'));
        if (all.length < 2 || all.length > 16 || all.some(node => !(node instanceof HTMLInputElement) || !node.isConnected || !node.files || node.files.length !== 0))
            return null;
        const inputs = all, inside = inputs.filter(node => current.panel.contains(node));
        const named = inputs.filter(node => node.name === "project-source-files");
        if (inside.length !== 2 || named.length !== 1 || !inside.includes(named[0]))
            return null;
        const input = named[0], drop = inside.find(node => node !== input);
        const plain = (node) => node.multiple && node.hidden && node.tabIndex === -1 && !node.hasAttribute("accept") && !node.form && !node.disabled && !node.matches(":disabled");
        if (!plain(input) || !drop || !plain(drop) || drop.name || input.parentElement !== current.trigger.parentElement ||
            !(input.previousElementSibling === current.trigger || input.nextElementSibling === current.trigger) ||
            !drop.parentElement?.matches('section[role="presentation"][data-chatgpt-file-drop-target]'))
            return null;
        const outside = inputs.filter(node => !inside.includes(node));
        if (outside.length) {
            const form = outside[0].form;
            if (!form?.matches('form[data-chatgpt-composer]:not([data-logged-out])') || outside.some(node => node.form !== form || !form.contains(node)))
                return null;
        }
        return { input, inputs };
    };
    const world = window;
    const same = (a, b) => a.project === b.project && a.outer === b.outer && a.main === b.main && a.heading === b.heading && a.sourceTab === b.sourceTab && a.chatTab === b.chatTab && a.panel === b.panel && a.trigger === b.trigger && a.sidebar === b.sidebar;
    const popups = () => shown(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]', 64);
    const finish = (state) => { world.__equinoxAssistantProjectSourceTerminal = { key: state.key, route: state.route, id: state.id }; delete world.__equinoxAssistantProjectSourceMenu; return { status: "closed" }; };
    if (input.operation === "verify-upload" || input.operation === "cancel-upload") {
        const proof = world.__equinoxAssistantProjectSourceUpload, fresh = owner(), menus = popups();
        if (!proof || proof.key !== input.key || proof.route !== input.route || proof.id !== input.id)
            return refused("project-source-upload-owner");
        if (input.operation === "cancel-upload") {
            delete world.__equinoxAssistantProjectSourceUpload;
            return { status: "admitted" };
        }
        if (!fresh || !same(fresh, proof.owner) || !menus || menus.length ||
            fresh.trigger.getAttribute("aria-expanded") !== "false" || fresh.trigger.getAttribute("data-state") !== "closed")
            return refused("project-source-upload-owner");
        const actual = uploadInput(fresh);
        if (!actual || actual.input !== proof.input || actual.inputs.length !== proof.inputs.length || !actual.inputs.every((node, i) => node === proof.inputs[i]))
            return refused("project-source-upload-input");
        return { status: "admitted" };
    }
    if (input.operation === "open") {
        if (world.__equinoxAssistantProjectSourceMenu?.route !== input.route)
            delete world.__equinoxAssistantProjectSourceMenu;
        if (world.__equinoxAssistantProjectSourceUpload?.route !== input.route)
            delete world.__equinoxAssistantProjectSourceUpload;
        const fresh = owner(), menus = popups();
        if (world.__equinoxAssistantProjectSourceMenu || world.__equinoxAssistantProjectSourceUpload || !fresh || !menus || menus.length || fresh.trigger.getAttribute("aria-expanded") !== "false")
            return refused("project-source-owner");
        // On open the main trusted snapshot has also verified the absence of
        // a dirty composer. Check again for any visible provider draft/editor.
        if (!composerClean(fresh))
            return refused("project-source-draft");
        delete world.__equinoxAssistantProjectSourceTerminal;
        world.__equinoxAssistantProjectSourceMenu = { key: input.key, route: input.route, id: input.id, owner: fresh };
        fresh.trigger.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, bubbles: true, cancelable: true }));
        return { status: "dispatched" };
    }
    const state = world.__equinoxAssistantProjectSourceMenu;
    if (!state) {
        const terminal = world.__equinoxAssistantProjectSourceTerminal;
        return input.operation === "close-proof" && terminal?.key === input.key && terminal.route === input.route && terminal.id === input.id ? { status: "closed" } : refused("project-source-session");
    }
    if (state.key !== input.key || state.route !== input.route || state.id !== input.id)
        return refused("project-source-session");
    const fresh = owner(), menus = popups();
    if (!fresh || !same(fresh, state.owner) || !menus)
        return refused("project-source-owner");
    if (!menus.length && fresh.trigger.getAttribute("aria-expanded") === "false" && fresh.trigger.getAttribute("data-state") === "closed") {
        if (input.operation === "close" || input.operation === "close-proof" || state.closing)
            return finish(state);
        return { status: "waiting" };
    }
    if (menus.length !== 1 || !(menus[0] instanceof HTMLElement))
        return { status: "waiting" };
    const menu = menus[0];
    if (!menu.matches('[role="menu"][data-radix-menu-content][data-state="open"]') || !uniqueId(menu.id) ||
        fresh.trigger.getAttribute("aria-expanded") !== "true" || fresh.trigger.getAttribute("data-state") !== "open" ||
        fresh.trigger.getAttribute("aria-controls") !== menu.id || menu.getAttribute("aria-labelledby") !== fresh.trigger.id || state.menu && state.menu !== menu)
        return refused("project-source-menu-link");
    state.menu = menu;
    if (input.operation === "admit-upload") {
        if (!input.allowUpload || state.closing || world.__equinoxAssistantProjectSourceUpload)
            return refused("project-source-upload-stale");
        const all = shown(menu, '[role="menuitem"]', 16);
        const leaf = all?.filter(node => node.closest('[role="menu"]') === menu && node.hasAttribute("data-radix-collection-item") && /^(?:Upload files?|Dosya yükle)$/iu.test(name(node)) && exactName(node, name(node)));
        const actual = uploadInput(fresh);
        if (leaf?.length !== 1 || leaf[0].getAttribute("aria-disabled") === "true" || leaf[0].hasAttribute("disabled") || leaf[0].hasAttribute("data-disabled") || !actual)
            return refused("project-source-upload-input");
        world.__equinoxAssistantProjectSourceUpload = { key: state.key, route: state.route, id: state.id, owner: fresh, input: actual.input, inputs: actual.inputs };
        // The user chose our native file picker, NOT the provider leaf. Capture
        // its positive exact input proof and close the menu without selecting it.
        state.closing = true;
        const focus = document.activeElement, target = focus instanceof HTMLElement && menu.contains(focus) ? focus : menu;
        target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        return { status: "dispatched" };
    }
    if (input.operation === "close") {
        if (state.closing)
            return refused("project-source-close-pending");
        state.closing = true;
        const focus = document.activeElement, target = focus instanceof HTMLElement && menu.contains(focus) ? focus : menu;
        target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        return { status: "dispatched" };
    }
    if (input.operation === "close-proof")
        return { status: "waiting" };
    if (input.operation !== "read" || state.closing)
        return refused("project-source-session");
    const nodes = shown(menu, '[role="menuitem"]', 16);
    if (!nodes?.length)
        return refused("project-source-menu-items");
    const items = [], definitions = [
        ["upload-file", /^(?:Upload files?|Dosya yükle)$/iu], ["paste-text", /^(?:Paste text|Metin yapıştır)$/iu],
        ["space", /^Space$/iu], ["slack", /^Slack$/iu], ["google-drive", /^Google Drive$/iu]
    ];
    for (const node of nodes) {
        if (node.closest('[role="menu"]') !== menu || !node.hasAttribute("data-radix-collection-item") || node.hasAttribute("aria-haspopup"))
            return refused("project-source-menu-items");
        const text = name(node), matching = definitions.filter(([, pattern]) => pattern.test(text));
        if (matching.length !== 1 || !exactName(node, text) || items.some(item => item.id === matching[0][0]))
            return refused("project-source-menu-items");
        const id = matching[0][0], available = id === "upload-file" && input.allowUpload && Boolean(uploadInput(fresh)) &&
            node.getAttribute("aria-disabled") !== "true" && !node.hasAttribute("disabled") && !node.hasAttribute("data-disabled");
        items.push({ id, label: text, disabled: !available });
    }
    return { status: "open", items };
}
export function createAssistantProjectSources(contents, createUpload) {
    let upload = null;
    let session = null, terminal = null, busy = false, disposed = false, generation = 0;
    const invalidate = (details) => {
        if (details && !details.isMainFrame)
            return;
        generation++;
        session = null;
        terminal = null;
        if (upload) {
            if (upload.presentation.state === "staged" || upload.presentation.state === "choosing") {
                upload.transport.dispose();
                upload = null;
            }
            else
                upload.presentation.state = "uncertain";
        }
    };
    const gone = () => invalidate();
    contents.on("did-start-navigation", invalidate);
    contents.on("render-process-gone", gone);
    const refused = (reason) => ({ outcome: "refused", reason });
    const uncertain = (reason) => ({ outcome: "uncertain", reason, pending: true });
    const exec = async (a, operation, selected, expires) => {
        if (disposed || contents.isDestroyed() || contents.isLoadingMainFrame() || !selected() || Date.now() >= expires)
            return null;
        const started = generation;
        let timer;
        try {
            const input = { operation, key: a.key, route: a.route, id: a.id, title: a.title, expires, allowUpload: Boolean(createUpload) };
            const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1003, [{ code: `(${sourceOperation.toString()})(${JSON.stringify(input)})` }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expires - Date.now())); })]);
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
    const poll = async (a, op, selected, expires) => {
        while (Date.now() < expires) {
            const probe = await exec(a, op, selected, expires);
            if (!probe || probe.status !== "waiting")
                return probe;
            await new Promise(resolve => setTimeout(resolve, 90));
        }
        return null;
    };
    const menu = (a, items) => { a.pending = false; a.phase = "menu"; a.items = items; return { outcome: "confirmed", menu: { token: a.token, items } }; };
    const closed = (a) => { terminal = { route: a.route, id: a.id }; session = null; return { outcome: "confirmed" }; };
    async function open(route, id, title, selected) {
        if (busy || session || upload || !selected() || !title || title.length > 200)
            return refused("project-source-busy");
        busy = true;
        const a = { key: randomUUID(), route, id, title, token: randomUUID(), items: [], pending: true, phase: "open" };
        session = a;
        terminal = null;
        try {
            const expires = Date.now() + 3000, first = await exec(a, "open", selected, expires);
            if (first?.status === "refused") {
                if (session === a)
                    session = null;
                return refused(first.reason ?? "project-source-unavailable");
            }
            if (first?.status !== "dispatched" || session !== a)
                return uncertain("project-source-open-unconfirmed");
            const probe = await poll(a, "read", selected, expires);
            if (probe?.status === "open" && probe.items && session === a)
                return menu(a, probe.items);
            if (probe?.status === "refused" && session === a) {
                // Exact owned closure can recover from a future unrecognized menu
                // shape. No leaf is ever invoked and no second gesture is emitted.
                a.phase = "close";
                const close = await exec(a, "close", selected, Date.now() + 1500);
                const proof = close?.status === "closed" ? close : close?.status === "dispatched" ? await poll(a, "close-proof", selected, Date.now() + 1500) : null;
                if (proof?.status === "closed" && session === a) {
                    closed(a);
                    return refused(probe.reason ?? "project-source-menu-unavailable");
                }
            }
            if (session === a && a.phase === "open") {
                const proof = await exec(a, "close-proof", selected, Date.now() + 1000);
                if (proof?.status === "closed") {
                    closed(a);
                    return refused("project-source-menu-unavailable");
                }
            }
            return uncertain("project-source-open-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    const uploadPresentation = () => upload ? { ...upload.presentation, files: upload.presentation.files.map(file => ({ ...file })) } : undefined;
    const uploadReceipt = (outcome, reason) => {
        const presentation = uploadPresentation();
        return { outcome, ...(reason ? { reason } : {}), ...(presentation ? { upload: presentation } : {}), menuClosed: true };
    };
    async function chooseFiles(route, id, token, selected) {
        const a = session;
        if (busy || upload || !createUpload || !a || a.pending || a.phase !== "menu" || a.route !== route || a.id !== id || a.token !== token || !selected() || !a.items.some(item => item.id === "upload-file" && !item.disabled))
            return refused("project-source-upload-stale");
        busy = true;
        a.pending = true;
        a.phase = "upload-close";
        try {
            const expires = Date.now() + 3000, first = await exec(a, "admit-upload", selected, expires);
            if (first?.status === "refused") {
                a.pending = false;
                a.phase = "menu";
                return refused(first.reason ?? "project-source-upload-input");
            }
            const proof = first?.status === "dispatched" ? await poll(a, "close-proof", selected, expires) : null;
            if (proof?.status !== "closed" || session !== a)
                return uncertain("project-source-upload-close-unconfirmed");
            closed(a);
            // The exact private input proof survives this verified menu closure.
            let checkSelected = selected;
            const check = async () => checkSelected() && (await exec(a, "verify-upload", checkSelected, Date.now() + 2000))?.status === "admitted";
            if (!await check()) {
                await exec(a, "cancel-upload", selected, Date.now() + 1000);
                return { ...refused("project-source-upload-input"), menuClosed: true };
            }
            let transport;
            try {
                transport = createUpload(route, check);
            }
            catch {
                await exec(a, "cancel-upload", selected, Date.now() + 1000);
                return { ...refused("project-source-stage-unavailable"), menuClosed: true };
            }
            const current = { owner: a, transport, setSelected: value => { checkSelected = value; }, presentation: { token: randomUUID(), route, id, state: "choosing", files: [] } };
            upload = current;
            const picked = await transport.pick();
            if (upload !== current)
                return { ...refused("project-source-selection-stale"), menuClosed: true };
            if (picked.outcome !== "staged") {
                transport.dispose();
                upload = null;
                await exec(a, "cancel-upload", selected, Date.now() + 1000);
                return { outcome: picked.outcome, ...(picked.outcome === "refused" ? { reason: picked.reason } : {}), menuClosed: true };
            }
            current.presentation.files = picked.files.map(file => ({ ...file }));
            current.presentation.state = "staged";
            return uploadReceipt("confirmed");
        }
        catch {
            if (upload) {
                upload.transport.dispose();
                upload = null;
            }
            await exec(a, "cancel-upload", selected, Date.now() + 1000);
            return session === a ? uncertain("project-source-upload-close-unconfirmed") : { ...refused("project-source-stage-failed"), menuClosed: true };
        }
        finally {
            busy = false;
        }
    }
    async function uploadFiles(route, id, token, selected) {
        const current = upload;
        if (busy || !current || current.presentation.state !== "staged" || current.presentation.route !== route || current.presentation.id !== id || current.presentation.token !== token || !selected())
            return refused("project-source-stage-stale");
        busy = true;
        current.setSelected(selected);
        current.presentation.state = "uploading";
        try {
            const result = await current.transport.upload();
            if (result.outcome === "refused") {
                if (selected() && upload === current && current.presentation.state === "uploading") {
                    current.presentation.state = "staged";
                    return uploadReceipt("refused", result.reason);
                }
                current.presentation.state = "uncertain";
                return uploadReceipt("uncertain", "project-source-upload-owner");
            }
            current.presentation.state = "uncertain";
            return uploadReceipt("uncertain", result.reason);
        }
        catch {
            current.presentation.state = "uncertain";
            return uploadReceipt("uncertain", "project-source-upload-unverified");
        }
        finally {
            busy = false;
        }
    }
    async function cancelFiles(route, id, token, selected) {
        const current = upload;
        if (busy || !current || current.presentation.state !== "staged" || current.presentation.route !== route || current.presentation.id !== id || current.presentation.token !== token || !selected())
            return refused("project-source-stage-stale");
        busy = true;
        current.setSelected(selected);
        try {
            if (!current.transport.cancel()) {
                current.presentation.state = "uncertain";
                return uploadReceipt("uncertain", "project-source-cleanup-pending");
            }
            current.transport.dispose();
            upload = null;
            await exec(current.owner, "cancel-upload", selected, Date.now() + 1000);
            return { outcome: "cancelled", menuClosed: true };
        }
        finally {
            busy = false;
        }
    }
    async function close(route, id, token, selected) {
        const a = session;
        if (busy || upload || !a || a.pending || a.phase !== "menu" || a.route !== route || a.id !== id || a.token !== token || !selected())
            return refused("project-source-close-stale");
        busy = true;
        a.pending = true;
        a.phase = "close";
        try {
            const expires = Date.now() + 3000, first = await exec(a, "close", selected, expires);
            const proof = first?.status === "closed" ? first : first?.status === "dispatched" ? await poll(a, "close-proof", selected, expires) : null;
            return proof?.status === "closed" && session === a ? closed(a) : uncertain("project-source-close-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    async function recover(route, id, selected) {
        const a = session;
        if (busy || !selected())
            return refused("project-source-recovery-stale");
        if (upload)
            return upload.presentation.route === route && upload.presentation.id === id ? uploadReceipt(upload.presentation.state === "staged" ? "confirmed" : "uncertain") : refused("project-source-recovery-stale");
        if (!a)
            return terminal?.route === route && terminal.id === id ? { outcome: "confirmed" } : refused("project-source-recovery-stale");
        if (a.route !== route || a.id !== id)
            return refused("project-source-recovery-stale");
        if (!a.pending)
            return { outcome: "confirmed", menu: { token: a.token, items: a.items } };
        busy = true;
        try {
            const expires = Date.now() + 2500, probe = await exec(a, (a.phase === "close" || a.phase === "upload-close") ? "close-proof" : "read", selected, expires);
            if (session !== a)
                return uncertain("project-source-owner");
            if (probe?.status === "open" && probe.items && a.phase === "open")
                return menu(a, probe.items);
            if (probe?.status === "closed") {
                const notPicked = a.phase === "upload-close";
                closed(a);
                if (notPicked) {
                    await exec(a, "cancel-upload", selected, Date.now() + 1000);
                    return { outcome: "cancelled", reason: "project-source-selection-not-started", menuClosed: true };
                }
                return { outcome: "confirmed" };
            }
            return uncertain("project-source-recovery-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    return { open, close, recover, chooseFiles, uploadFiles, cancelFiles, isOpen: () => Boolean(session || upload), observe: () => upload ? { route: upload.presentation.route, id: upload.presentation.id, pending: upload.presentation.state !== "staged", upload: uploadPresentation() } : session ? { route: session.route, id: session.id, pending: session.pending } : null, dispose() { disposed = true; upload?.transport.dispose(); invalidate(); contents.removeListener("did-start-navigation", invalidate); contents.removeListener("render-process-gone", gone); } };
}
