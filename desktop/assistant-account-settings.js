import { randomUUID } from "node:crypto";
// The renderer can choose only an opaque item from a previously observed
// settings menu. There is no CSS/URL/text input or generalized DOM action IPC.
// Account, consent, billing, auth, security and privacy controls are not
// activated by this adapter. It is a bounded settings presentation, not an API.
function pageSettings(input) {
    const refuse = (reason = "page-unrecognized") => ({ status: "refused", reason });
    const waiting = (reason = "page-hydrating") => ({ status: "waiting", reason });
    const route = (() => { try {
        const u = new URL(location.href);
        return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash && /^\/settings(?:\/[a-z0-9-]+)?\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
    }
    catch {
        return null;
    } })();
    if (!route)
        return refuse("route-unrecognized");
    if (Date.now() >= input.expiresAt)
        return refuse("operation-expired");
    if (input.route && input.route !== route)
        return refuse("route-changed");
    if (document.readyState === "loading")
        return waiting("document-loading");
    const categories = [
        ["Security and login", "Güvenlik ve oturum açma"], ["Account", "Hesap"], ["Parental controls", "Ebeveyn denetimleri"], ["Safety & wellbeing", "Güvenlik ve esenlik"], ["Usage", "Kullanım"],
        ["General", "Genel"], ["Appearance", "Görünüm"], ["Notifications", "Bildirimler"], ["Voice", "Ses"], ["Personalization", "Kişiselleştirme"], ["Pets", "Evcil hayvanlar"], ["Keyboard", "Klavye"],
        ["Archived chats", "Arşivlenmiş sohbetler"], ["ChatGPT storage", "ChatGPT depolama alanı"], ["Data controls", "Veri denetimleri"], ["Plugins", "Eklentiler"], ["Passwords", "Parolalar"], ["Browser", "Tarayıcı"], ["Cloud computer", "Bulut bilgisayar"], ["Connections", "Bağlantılar"], ["Codex Cloud"], ["Code Review", "Kod inceleme"],
    ];
    const normalize = (s) => s.replace(/\s+/gu, " ").trim();
    const bounded = (s, limit = 100) => { const raw = normalize(s); return raw && raw.length <= limit && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069@]/u.test(raw) && !/(?:https?:\/\/|\b\d{7,}\b)/iu.test(raw) ? raw : ""; };
    const visible = (n) => { if (!n.isConnected || n.closest('[hidden],[inert],[aria-hidden="true"],[data-state="closed"]'))
        return false; const b = n.getBoundingClientRect(), s = getComputedStyle(n); return b.width > 0 && b.height > 0 && s.visibility === "visible" && s.display !== "none"; };
    const shown = (root, selector) => Array.from(root.querySelectorAll(selector)).filter(visible);
    const display = (n) => bounded(n.innerText || "");
    const label = (n) => bounded(n.getAttribute("aria-label") || ((n.getAttribute("aria-labelledby") || "").split(/\s+/u).filter(Boolean).map(id => { const label = document.getElementById(id); return label && visible(label) ? display(label) : ""; }).join(" ")) || n.getAttribute("title") || display(n));
    const equal = (a, b) => a.toLowerCase() === b.toLowerCase();
    const categoryIndex = (value) => categories.findIndex(labels => labels.some(x => equal(x, value)));
    const world = window;
    if (!world.__equinoxNativeAccountSettings || world.__equinoxNativeAccountSettings.owner !== input.owner)
        world.__equinoxNativeAccountSettings = { owner: input.owner, document: input.nonce };
    const state = world.__equinoxNativeAccountSettings;
    if (input.document && state.document !== input.document)
        return refuse("document-changed");
    const activePopups = shown(document, '[role="menu"],[role="listbox"],[role="dialog"],[role="alertdialog"]');
    const popupFor = (node) => {
        const controls = node.getAttribute("aria-controls");
        const popup = controls ? document.getElementById(controls) : null;
        return node.getAttribute("aria-expanded") === "true" && popup instanceof HTMLElement && visible(popup) && popup.matches('[role="listbox"],[role="menu"]') && activePopups.every(x => x === popup || popup.contains(x)) ? popup : null;
    };
    const drop = state.drop && state.drop.route === route && state.drop.heading.isConnected && state.drop.node.isConnected ? state.drop : null;
    const popup = drop ? popupFor(drop.node) : null;
    if (activePopups.length && !popup)
        return refuse("unowned-popup");
    if (drop && !popup && drop.node.getAttribute("aria-expanded") !== "true")
        delete state.drop;
    const navCandidates = shown(document, 'button,[role="button"],a[href]').filter(n => categoryIndex(label(n)) >= 0);
    // Exact catalog entries only: a duplicated or unproven visible button is
    // not a navigation target. Require a real multi-section settings sidebar,
    // unless our previously proven popup has just obscured its owner.
    const uniqueCategories = categories.map((_, i) => navCandidates.filter(n => categoryIndex(label(n)) === i)).filter(nodes => nodes.length === 1).map(nodes => nodes[0]);
    const headings = shown(document, 'h1,[role="heading"][aria-level="1"]').filter(n => categoryIndex(display(n)) >= 0);
    if (!popup && uniqueCategories.length < 5)
        return waiting("category-catalog-unverified");
    if (!popup && headings.length !== 1)
        return waiting("section-heading-unverified");
    const heading = popup && drop ? drop.heading : headings[0];
    const sectionIndex = categoryIndex(display(heading));
    const category = categories[sectionIndex]?.[0] ?? null;
    if (!category || popup && drop?.category !== category)
        return waiting("section-identity-unverified");
    // A section-control projection includes only the actual region containing
    // the exact page heading, never other sidebars nor hidden account data.
    let region = null;
    if (!popup)
        for (let n = heading.parentElement; n && n !== document.body; n = n.parentElement) {
            if (uniqueCategories.some(button => n.contains(button)))
                break;
            region = n;
        }
    const disabled = (node) => node.getAttribute("aria-disabled") === "true" || node.hasAttribute("disabled") || node.hasAttribute("data-disabled");
    const safeLabel = (section, value) => {
        // Known benign setting families only. New controls remain unavailable
        // until added deliberately; permissions, training, auth and purchases
        // have no generic switch path.
        const map = {
            General: /^(?:Language|App language|Display language|Spoken language|Show additional models|Show legacy models|Open Space files in desktop app|Show predictions|Send message|Automatic Higher Intelligence|Available reasoning levels|Dil|Uygulama dili|Görüntüleme dili|Konuşma dili|Ek modelleri göster|Eski modelleri göster)$/iu,
            Appearance: /^(?:Theme|Color theme|Color scheme|Accent color|Text size|Font size|Display density|Color mode|High contrast mode|(?:Light|Dark) (?:code theme|accent color|background color|foreground color)|Tema|Renk teması|Renk düzeni|Vurgu rengi|Metin boyutu|Yazı tipi boyutu|Görüntü yoğunluğu)$/iu,
            Notifications: /^(?:Responses|Task notifications|Tasks|Recommendations|Email notifications|Push notifications|Desktop notifications|Codex|dots|Group chats|Health|Library|Marketing|Personalized tips|Projects|Usage|Yanıtlar|Görev bildirimleri|Görevler|Öneriler|E-posta bildirimleri|Anlık bildirimler|Masaüstü bildirimleri)$/iu,
            Keyboard: /^(?:Enter to send|Send with Enter|Keyboard shortcuts|Enter ile gönder|Klavye kısayolları)$/iu,
            Personalization: /^(?:Base style and tone|Style and tone|Characteristics|Warm|Enthusiastic|Headers & Lists|Emoji|Temel stil ve ton|Stil ve ton|Özellikler|Samimi|Coşkulu|Başlıklar ve listeler|Emoji)$/iu,
            Voice: /^(?:Voice|Voice selection|Ses|Ses seçimi)$/iu,
            "Data controls": /^(?:Improve the model for everyone|Allow Work network access|Global Privacy Control \(GPC\))$/iu,
        };
        return Boolean(map[section]?.test(value));
    };
    const mutableLabel = (section, value) => section !== "Data controls" && safeLabel(section, value);
    const fieldLabel = (node) => {
        const explicit = label(node);
        if (safeLabel(category, explicit))
            return explicit;
        if (node instanceof HTMLInputElement || node instanceof HTMLSelectElement) {
            const labels = Array.from(node.labels ?? []).filter(visible);
            if (labels.length === 1) {
                const value = display(labels[0]);
                if (safeLabel(category, value))
                    return value;
            }
        }
        // Recognize a single exact visible field label in the control's nearby
        // row, without projecting the whole row or its explanatory/user data.
        for (let ancestor = node.parentElement, depth = 0; ancestor && ancestor !== region && depth < 4; ancestor = ancestor.parentElement, depth++) {
            const candidates = shown(ancestor, 'label,[data-setting-label],h2,h3,p,span,div').filter(n => !n.contains(node) && !node.contains(n) && n.children.length === 0).map(display).filter(x => safeLabel(category, x));
            const controls = shown(ancestor, 'select,input[type="checkbox"],[role="switch"],[role="combobox"],button[aria-haspopup="listbox"],button[aria-haspopup="menu"]').filter(n => n === node || !node.contains(n));
            if (controls.length === 1 && new Set(candidates).size === 1)
                return candidates[0];
        }
        return "";
    };
    const controlValue = (node) => {
        if (node instanceof HTMLSelectElement)
            return bounded(node.selectedOptions.length === 1 ? node.selectedOptions[0].label : "");
        if (node instanceof HTMLInputElement && node.type === "checkbox")
            return node.checked ? "true" : "false";
        const checked = node.getAttribute("aria-checked");
        if (checked === "true" || checked === "false")
            return checked;
        return bounded(node.getAttribute("aria-valuetext") || display(node));
    };
    const safeOption = (text) => Boolean(text && text.length <= 100 && !/(?:delete|remove account|sign.?out|permission|allow access|purchase|subscribe|upgrade|billing|payment|password|security key|authorize|disable security|sil|hesabı kaldır|oturumu kapat|izin ver|satın al|abone ol|yükselt|ödeme|parola|yetkilendir)/iu.test(text));
    const rows = [];
    let title = "Settings";
    if (popup && drop) {
        title = drop.label;
        rows.push({ item: { id: "back", label: "Back to settings", kind: "submenu" }, node: drop.node, action: "back" });
        const opts = shown(popup, '[role="option"],[role="menuitemradio"],[role="menuitemcheckbox"]').filter(n => n instanceof HTMLElement);
        if (!opts.length || opts.length > 70)
            return waiting("popup-options-unverified");
        for (const node of opts) {
            const name = label(node);
            if (!safeOption(name))
                continue;
            const check = node.getAttribute("role") === "menuitemcheckbox" || popup.getAttribute("aria-multiselectable") === "true" && node.getAttribute("role") === "option";
            const status = node.getAttribute(node.getAttribute("role") === "option" ? "aria-selected" : "aria-checked");
            if (check && status !== "true" && status !== "false")
                continue;
            rows.push({ node, action: check ? "check-option" : "option", value: check ? String(status !== "true") : name, item: { id: `option:${rows.length}`, label: name, selected: status === "true", disabled: disabled(node), kind: "choice" } });
        }
    }
    else if (input.mode === "categories") {
        for (const node of uniqueCategories) {
            const name = label(node);
            const idx = categoryIndex(name);
            if (idx < 0)
                continue;
            rows.push({ node, action: "navigate", value: categories[idx][0], item: { id: `category:${idx}`, label: name, selected: idx === sectionIndex, disabled: disabled(node), kind: "submenu" } });
        }
    }
    else {
        title = display(heading);
        rows.push({ item: { id: "back", label: "Back to settings", kind: "submenu" }, node: null, action: "back" });
        if (region) {
            const controls = shown(region, 'select,input[type="checkbox"],[role="switch"],[role="combobox"],button[aria-haspopup="listbox"],button[aria-haspopup="menu"]').filter(n => n instanceof HTMLElement);
            const used = new Set();
            if (controls.length <= 96)
                for (const node of controls) {
                    if (controls.some(other => other !== node && other.contains(node)))
                        continue;
                    const name = fieldLabel(node);
                    if (!name || used.has(name))
                        continue;
                    used.add(name);
                    const value = controlValue(node);
                    const toggle = (node instanceof HTMLInputElement && node.type === "checkbox") || node.getAttribute("role") === "switch";
                    if (toggle) {
                        if (value !== "true" && value !== "false")
                            continue;
                        rows.push({ node, action: "toggle", value: value === "true" ? "false" : "true", item: { id: `control:${rows.length}`, label: name, selected: value === "true", disabled: disabled(node) || !mutableLabel(category, name), kind: "choice" } });
                    }
                    else if (!mutableLabel(category, name))
                        continue;
                    else if (node instanceof HTMLSelectElement) {
                        if (node.multiple || node.options.length < 1 || node.options.length > 70)
                            continue;
                        // Each genuine select-option is represented directly, with the
                        // current label in group context; no arbitrary string is accepted.
                        const selectable = Array.from(node.options).filter(o => !o.hidden && !o.closest('[hidden]')).map(option => ({ option, name: bounded(option.label) }));
                        for (const entry of selectable) {
                            if (!safeOption(entry.name))
                                continue;
                            rows.push({ node, action: "option", value: String(entry.option.index), item: { id: `control:${rows.length}`, label: `${name}: ${entry.name}`, selected: entry.option.selected, disabled: disabled(node) || entry.option.disabled || Boolean(entry.option.parentElement?.hasAttribute("disabled")), kind: "choice" } });
                        }
                    }
                    else if (node.matches('[role="combobox"],button[aria-haspopup="listbox"],button[aria-haspopup="menu"]')) {
                        rows.push({ node, action: "dropdown", value: name, item: { id: `control:${rows.length}`, label: name, ...(value && safeOption(value) ? { detail: value } : {}), disabled: disabled(node), kind: "submenu" } });
                    }
                }
        }
        if (rows.length === 1)
            rows.push({ node: null, action: "back", item: { id: "unavailable", label: "No supported controls in this section", kind: "dialog", disabled: true } });
    }
    if (rows.length === 0 || rows.length > 100 || new Set(rows.map(r => r.item.id)).size !== rows.length)
        return refuse("rows-unverified");
    const fingerprint = JSON.stringify([state.document, route, input.mode, category, Boolean(popup), rows.map(r => [r.item, r.action, r.value])]);
    const view = { route, document: state.document, category, title, fingerprint, items: rows.map(r => r.item), popup: Boolean(popup), navigation: rows.filter(r => r.action === "navigate" && r.value && !r.item.disabled).map(r => ({ id: r.item.id, label: r.item.label, category: r.value })) };
    if (input.operation === "read") {
        state.last = { fingerprint, rows, mode: input.mode, route, category };
        return { status: "ready", view };
    }
    if (input.operation === "dismiss") {
        if (!popup || !drop)
            return refuse("popup-unverified");
        const focus = document.activeElement;
        const target = focus instanceof HTMLElement && popup.contains(focus) ? focus : popup;
        target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        delete state.last;
        return { status: "dispatched", action: "back" };
    }
    const prior = state.last;
    if (!prior || prior.fingerprint !== input.fingerprint || prior.mode !== input.mode || prior.route !== route || prior.category !== category)
        return refuse("menu-evidence-changed");
    const row = rows.find(r => r.item.id === input.id);
    if (!row || row.item.disabled)
        return refuse("choice-unavailable");
    // Sidebar nodes can be replaced by React during hydration, even in the
    // same document. A category navigation is read-only: permit only the same
    // uniquely observed category ID, exact label and canonical category, in
    // the same source document/route/section and without a popup. Other
    // provider actions keep the original strict fingerprint and node checks.
    const previous = prior.rows.find(r => r.item.id === input.id);
    const readOnlyCategory = input.mode === "categories" && !popup && row.action === "navigate" && previous?.action === "navigate" &&
        previous.item.label === row.item.label && previous.value === row.value && !previous.item.disabled;
    if (!readOnlyCategory && (input.fingerprint !== fingerprint || rows.length !== prior.rows.length || rows.some((r, i) => r.node !== prior.rows[i].node)))
        return refuse("menu-node-changed");
    const node = row.node;
    delete state.last;
    if (row.action === "back") {
        if (popup && drop) {
            const focus = document.activeElement;
            const target = focus instanceof HTMLElement && popup.contains(focus) ? focus : popup;
            target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        }
        return { status: "dispatched", action: "back" };
    }
    if (!node || !visible(node) || disabled(node))
        return refuse("control-unavailable");
    if (row.action === "navigate") {
        if (row.value === category)
            return { status: "dispatched", action: "navigate", category };
        node.click();
        return { status: "dispatched", action: "navigate", category: row.value };
    }
    if (row.action === "toggle" && mutableLabel(category, row.item.label) && !popup) {
        const before = controlValue(node);
        node.click();
        return { status: "dispatched", action: "toggle", label: row.item.label, before, expected: row.value };
    }
    if (row.action === "dropdown" && !popup && mutableLabel(category, row.item.label) && node.getAttribute("aria-expanded") !== "true") {
        state.drop = { node, heading, label: row.item.label, route, category };
        node.focus({ preventScroll: true });
        node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
        return { status: "dispatched", action: "dropdown", label: row.item.label };
    }
    if (row.action === "option" && node instanceof HTMLSelectElement && !popup) {
        const index = Number(row.value), option = node.options[index];
        if (!option || option.disabled || option.hidden || !safeOption(bounded(option.label)))
            return refuse();
        const before = controlValue(node), expected = bounded(option.label);
        if (!option.selected) {
            node.selectedIndex = index;
            node.dispatchEvent(new Event("input", { bubbles: true }));
            node.dispatchEvent(new Event("change", { bubbles: true }));
        }
        return { status: "dispatched", action: "option", label: row.item.label, before, expected };
    }
    if (row.action === "check-option" && popup && drop && popup.contains(node) && mutableLabel(category, drop.label) && safeOption(row.item.label)) {
        const before = String(row.item.selected === true);
        node.focus({ preventScroll: true });
        node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
        return { status: "dispatched", action: "check-option", label: row.item.label, before, expected: row.value };
    }
    if (row.action === "option" && popup && drop && popup.contains(node) && mutableLabel(category, drop.label) && safeOption(row.item.label)) {
        const before = controlValue(drop.node);
        node.focus({ preventScroll: true });
        node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
        return { status: "dispatched", action: "option", label: drop.label, before, expected: row.value };
    }
    return refuse();
}
function canonicalSettingsRoute(value) { try {
    const u = new URL(value);
    return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash && /^\/settings(?:\/[a-z0-9-]+)?\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
}
catch {
    return null;
} }
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
export function createAssistantAccountSettings(contents) {
    const owner = randomUUID();
    let disposed = false, busy = false;
    let current = null;
    const refuse = (reason) => ({ outcome: "refused", reason });
    const uncertain = (reason) => ({ outcome: "uncertain", reason });
    const alive = () => !disposed && !contents.isDestroyed();
    async function act(operation, token, id, stillSelected) {
        if (!alive() || !stillSelected() || busy)
            return refuse("settings-unavailable");
        if (operation !== "open" && (!current || current.token !== token))
            return refuse("settings-stale");
        if (operation === "select" && (!id || !current?.view.items.some(item => item.id === id && !item.disabled)))
            return refuse("settings-choice");
        if (operation === "open" && (token !== undefined || id !== undefined) || operation === "close" && id !== undefined)
            return refuse("settings-request");
        const prior = current;
        current = null;
        busy = true;
        const deadline = Date.now() + 8500;
        let machineReason = "not-observed";
        const compatible = () => alive() && stillSelected() && Date.now() < deadline && Boolean(canonicalSettingsRoute(contents.getURL()));
        async function call(request) {
            if (!compatible()) {
                machineReason = "owner-or-route-changed";
                return null;
            }
            if (contents.isLoadingMainFrame()) {
                machineReason = "document-loading";
                return null;
            }
            const expiresAt = Math.min(deadline, Date.now() + 1200);
            let timer;
            try {
                const script = `(${pageSettings.toString()})(${JSON.stringify({ ...request, owner, nonce: randomUUID(), expiresAt })})`;
                const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1004, [{ code: script }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
                if (!compatible()) {
                    machineReason = "owner-or-route-changed";
                    return null;
                }
                if (!result) {
                    machineReason = "isolated-operation-timeout";
                    return null;
                }
                if (typeof result.status !== "string") {
                    machineReason = "invalid-isolated-receipt";
                    return null;
                }
                const receipt = result;
                machineReason = receipt.status === "refused" || receipt.status === "waiting" ? receipt.reason : receipt.status;
                return receipt;
            }
            catch {
                machineReason = "isolated-context-unavailable";
                return null;
            }
            finally {
                if (timer)
                    clearTimeout(timer);
            }
        }
        const readUntil = async (mode, predicate, ms = 2500) => {
            const until = Math.min(deadline, Date.now() + ms);
            while (alive() && stillSelected() && Date.now() < until) {
                const result = await call({ operation: "read", mode });
                if (result?.status === "ready") {
                    if (predicate(result.view))
                        return result.view;
                    machineReason = "observed-state-differs";
                }
                await sleep(80);
            }
            return null;
        };
        const present = (view, mode, outcome = "confirmed", reason) => {
            const next = randomUUID();
            current = { token: next, view, mode };
            return { outcome, ...(reason ? { reason } : {}), menu: { token: next, title: view.title, items: view.items } };
        };
        try {
            if (operation === "open") {
                const view = await readUntil("categories", v => !v.popup, 4800);
                return view ? present(view, "categories") : refuse(`settings-page-unavailable:${machineReason}`);
            }
            if (!prior)
                return refuse("settings-stale");
            const { view, mode } = prior;
            if (operation === "close") {
                if (!view.popup)
                    return { outcome: "confirmed" };
                const dismissed = await call({ operation: "dismiss", mode, route: view.route, document: view.document });
                if (dismissed?.status !== "dispatched")
                    return uncertain("settings-popup-close-unconfirmed");
                return await readUntil(mode, v => !v.popup && v.route === view.route, 1300) ? { outcome: "confirmed" } : uncertain("settings-popup-close-unconfirmed");
            }
            // A category is an explicit read-only navigation, not a settings
            // mutation. Re-observe the same route and source heading before its
            // single dispatch; this tolerates a provider hydration/remount without
            // reusing a prior-document node. The destination must still be the
            // exact category originally offered to the user.
            const requestedCategory = mode === "categories" && !view.popup ? view.navigation.find(row => row.id === id) : undefined;
            if (requestedCategory) {
                const fresh = await readUntil("categories", v => v.route === view.route && v.category === view.category && !v.popup &&
                    v.navigation.some(row => row.id === requestedCategory.id && row.label === requestedCategory.label && row.category === requestedCategory.category), 1800);
                if (!fresh)
                    return refuse(`settings-navigation-preflight:${machineReason}`);
                const dispatch = await call({ operation: "choose", mode, route: fresh.route, document: fresh.document, fingerprint: fresh.fingerprint, id: requestedCategory.id });
                const dispatchReason = machineReason;
                if (dispatch && dispatch.status !== "dispatched")
                    return refuse(`settings-navigation-dispatch:${dispatchReason}`);
                if (dispatch?.status === "dispatched" && (dispatch.action !== "navigate" || dispatch.category !== requestedCategory.category))
                    return uncertain("settings-navigation-receipt-mismatch");
                // A full navigation can destroy the click's isolated context before
                // its receipt returns. Never click again. A later exact destination
                // observation is sufficient only for this non-mutating navigation.
                const next = await readUntil("section", v => v.category === requestedCategory.category && !v.popup, 5000);
                return next ? present(next, "section") : uncertain(`settings-navigation-unconfirmed:${dispatchReason}:${machineReason}`);
            }
            const result = await call({ operation: "choose", mode, route: view.route, document: view.document, fingerprint: view.fingerprint, id: id });
            if (!result)
                return uncertain(`settings-selection-unconfirmed:${machineReason}`);
            if (result.status !== "dispatched") {
                const reason = machineReason;
                const fresh = await readUntil(mode, v => v.route === view.route, 800);
                return fresh ? present(fresh, mode, "refused", `settings-selection-stale:${reason}`) : refuse(`settings-selection-stale:${reason}`);
            }
            if (result.action === "navigate")
                return uncertain("settings-navigation-not-admitted");
            if (result.action === "back") {
                const nextMode = view.popup ? "section" : "categories";
                const next = await readUntil(nextMode, v => !v.popup && v.route === view.route, 1500);
                return next ? present(next, nextMode) : uncertain("settings-navigation-unconfirmed");
            }
            if (result.action === "dropdown") {
                const next = await readUntil("section", v => v.popup && v.title === result.label && v.route === view.route, 1700);
                return next ? present(next, "section") : uncertain("settings-options-unconfirmed");
            }
            if (result.action === "check-option") {
                // A multiselect remains open after a genuine choice. Verify the
                // exact option's new visible selected state; never re-open a popup
                // or implicitly close it when the provider behaves differently.
                const next = await readUntil("section", v => v.route === view.route && v.popup && v.title === view.title && v.items.filter(item => item.label === result.label && item.selected === (result.expected === "true")).length === 1, 1900);
                if (next)
                    return present(next, "section");
                const fresh = await readUntil("section", v => v.route === view.route, 500);
                return fresh ? present(fresh, "section", "uncertain", "settings-multiselect-unconfirmed") : uncertain("settings-multiselect-unconfirmed");
            }
            // A genuine option/switch is never clicked a second time. Read only
            // after dispatch, and require the expected selected value or state.
            const expected = (v) => v.route === view.route && !v.popup && v.items.some(item => result.action === "toggle" ? item.label === result.label && item.selected === (result.expected === "true") : item.selected && item.label === result.label || item.label === result.label && item.detail === result.expected);
            const next = await readUntil("section", expected, 2300);
            if (next)
                return present(next, "section");
            const fresh = await readUntil("section", v => v.route === view.route && !v.popup, 500);
            return fresh ? present(fresh, "section", "uncertain", "settings-value-unconfirmed") : uncertain("settings-value-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    return { act, dispose() { disposed = true; current = null; } };
}
