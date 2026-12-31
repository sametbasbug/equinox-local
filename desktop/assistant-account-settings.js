import { randomUUID } from "node:crypto";
import { createPetUploadHandoff } from "./assistant-pet-upload-handoff.js";
// The renderer can choose only an opaque item from a previously observed
// settings menu. There is no CSS/URL/text input or generalized DOM action IPC.
// Generic selections cannot change account, consent, billing, auth,
// security or privacy. One explicit human-confirmed model improvement
// preference has its own narrow operation below, not an agent API.
function pageSettings(input) {
    const refuse = (reason = "page-unrecognized") => ({ status: "refused", reason });
    const waiting = (reason = "page-hydrating") => ({ status: "waiting", reason });
    const route = (() => { try {
        const u = new URL(location.href);
        if (input.instructionQuery && input.operation.startsWith("instruction-") && u.href === "https://chatgpt.com/settings/personalization?instructions=chatgpt")
            return "https://chatgpt.com/settings/personalization";
        return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash && /^\/settings(?:\/[a-z0-9-]+|\/plugins-settings\/plugin_(?:asdk_app_|connector_(?:1p_)?)[a-f0-9]{24,64}(?:\/permissions)?)?\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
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
        ["General", "Genel"], ["Appearance", "Görünüm"], ["Notifications", "Bildirimler"], ["Voice", "Ses"], ["Personalization", "Kişiselleştirme"], ["Pets", "Evcil hayvanlar", "Maskotlar"], ["Keyboard", "Klavye"],
        ["Archived chats", "Arşivlenmiş sohbetler"], ["ChatGPT storage", "ChatGPT depolama alanı"], ["Data controls", "Veri denetimleri"], ["Plugins", "Eklentiler"], ["Passwords", "Parolalar"], ["Browser", "Tarayıcı"], ["Cloud computer", "Bulut bilgisayar"], ["Connections", "Bağlantılar"], ["Codex Cloud"], ["Code Review", "Kod inceleme"],
    ];
    const normalize = (s) => s.replace(/\s+/gu, " ").trim();
    const bounded = (s, limit = 100) => { const raw = normalize(s); return raw && raw.length <= limit && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069@]/u.test(raw) && !/(?:https?:\/\/|\b\d{7,}\b)/iu.test(raw) ? raw : ""; };
    // Radix-style menu/select triggers legitimately expose data-state=closed
    // while their own button remains available. A closed popup or arbitrary
    // collapsed content still must not enter the visible settings projection.
    // Only an exact collapsed trigger's own state is exempt, never a parent
    // closed panel, and CSS/hidden/inert/aria-hidden checks still apply.
    const closedPopupTrigger = (n) => n.matches('button,[role="button"],[role="combobox"]') && n.getAttribute("data-state") === "closed" &&
        n.getAttribute("aria-expanded") === "false" && (n.getAttribute("role") === "combobox" || ["menu", "listbox", "dialog", "true"].includes(n.getAttribute("aria-haspopup") || "") || Boolean(n.getAttribute("aria-controls")));
    const visible = (n) => {
        if (!n.isConnected || n.closest('[hidden],[inert],[aria-hidden="true"]'))
            return false;
        for (let closed = n.closest('[data-state="closed"]'); closed; closed = closed.parentElement?.closest('[data-state="closed"]') ?? null) {
            if (!closedPopupTrigger(closed))
                return false;
        }
        const b = n.getBoundingClientRect(), s = getComputedStyle(n);
        return b.width > 0 && b.height > 0 && s.visibility === "visible" && s.display !== "none";
    };
    // The actual provider buttons and radio rows use external SVG sprite
    // fragments for decorative geometry. A genuine SVG <use> is not an
    // HTML anchor. Admit only a childless use in an explicitly aria-hidden
    // SVG with a same-origin HTTPS .svg fragment; every real link, role,
    // focusable or scripted element remains fenced.
    const decorativeSvgUse = (node, owner) => {
        const shortcutOwner = owner instanceof HTMLButtonElement ? owner : undefined, voiceRow = owner?.tagName === "DIV" ? owner : undefined;
        if (node.namespaceURI !== "http://www.w3.org/2000/svg" || node.localName !== "use" || node.childNodes.length ||
            ["target", "role", "tabindex", "focusable", "aria-label", "aria-labelledby", "xlink:href"].some(attr => node.hasAttribute(attr)) ||
            Array.from(node.attributes).some(attr => attr.name.toLowerCase().startsWith("on")))
            return false;
        const svg = node.ownerSVGElement;
        // Actual keyboard Edit/Clear glyphs explicitly use aria-hidden=false,
        // but the exact button owns an independent accessible action name.
        // Scope this exception to that genuine shortcut row and lone USE;
        // ordinary controls still require aria-hidden=true.
        const shortcutGlyph = Boolean(shortcutOwner && shortcutOwner.type === "button" && shortcutOwner.hasAttribute("aria-label") && svg && shortcutOwner.contains(svg) && svg.getAttribute("aria-hidden") === "false" &&
            svg.children.length === 1 && svg.children[0] === node && svg.childNodes.length === 1 &&
            shortcutOwner.closest('[data-settings-search-entry][id^="keyboard-shortcut-"]') &&
            /^keyboard-shortcut-[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/u.test(shortcutOwner.closest('[data-settings-search-entry][id^="keyboard-shortcut-"]').id));
        // The actual voice radio row has exactly LABEL, INPUT, SVG, SPAN.
        // Its explicitly non-focusable SVG sprite is decorative too; confine
        // that exception to the direct SVG and childless USE in this exact
        // structural row, never an arbitrary focusable settings control.
        const voiceIcon = Boolean(voiceRow && voiceRow.tagName === "DIV" && voiceRow.children.length === 4 &&
            Array.from(voiceRow.children).map(child => child.tagName.toLowerCase()).join(",") === "label,input,svg,span" &&
            svg === voiceRow.children[2] && node.parentNode === svg && svg?.children.length === 1 && svg.getAttribute("focusable") === "false");
        const petCloseButton = svg?.parentElement, petCloseDialog = petCloseButton?.parentElement;
        const petCloseIcon = Boolean(route === "https://chatgpt.com/settings/pets" && svg?.getAttribute("focusable") === "false" && svg.children.length === 1 && svg.children[0] === node &&
            petCloseButton instanceof HTMLButtonElement && petCloseButton.type === "button" && petCloseButton.children.length === 2 && petCloseButton.children[0] === svg &&
            petCloseButton.children[1]?.matches("span.sr-only") && ["Close dialog", "İletişim kutusunu kapat", "Close", "Kapat"].includes(normalize(petCloseButton.children[1]?.textContent || "")) &&
            petCloseDialog?.getAttribute("role") === "dialog" && petCloseDialog.getAttribute("aria-modal") === "true");
        if (!svg || svg.namespaceURI !== "http://www.w3.org/2000/svg" || svg.localName !== "svg" || svg.getAttribute("aria-hidden") !== "true" && !shortcutGlyph ||
            ["role", "tabindex", "aria-label", "aria-labelledby", "target"].some(attr => svg.hasAttribute(attr)) || svg.hasAttribute("focusable") && !voiceIcon && !petCloseIcon ||
            Array.from(svg.attributes).some(attr => attr.name.toLowerCase().startsWith("on")))
            return false;
        for (let part = node; part; part = part.parentElement) {
            if (part.hasAttribute("tabindex") || part.hasAttribute("role") || part.hasAttribute("target") || part.hasAttribute("contenteditable") ||
                Array.from(part.attributes).some(a => /^on/iu.test(a.name)) || part !== node && part.hasAttribute("href"))
                return false;
            if (part === svg)
                break;
        }
        const raw = node.getAttribute("href");
        try {
            if (!raw)
                return false;
            const u = new URL(raw, location.href);
            return u.protocol === "https:" && u.origin === location.origin && !u.username && !u.password && !u.search && u.pathname.endsWith(".svg") && /^#[A-Za-z0-9_.:-]{1,120}$/u.test(u.hash);
        }
        catch {
            return false;
        }
    };
    const actionDescendant = (root, selector, owner) => Array.from(root.querySelectorAll(selector)).some(node => !decorativeSvgUse(node, owner));
    // A projected local preference cannot double as a navigation or form
    // action. Recheck this at dispatch, including after focus handlers run.
    // Decorative spans/icons are fine, nested actionable descendants are not.
    const localAction = (node, allowShortcutGlyph = false) => {
        if (node.closest('a,area,[href],[target],form,[role="link"],[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]'))
            return false;
        if ((node instanceof HTMLButtonElement || node instanceof HTMLInputElement || node instanceof HTMLSelectElement) && node.form)
            return false;
        if (node instanceof HTMLButtonElement && ["submit", "reset"].includes((node.getAttribute("type") || "").trim().toLowerCase()))
            return false;
        if (node instanceof HTMLInputElement && !node.matches('input[type="radio"],input[type="checkbox"]'))
            return false;
        const actionable = 'button,a,area,[href],[target],input,select,textarea,form,summary,[role="link"],[role="button"],[role="menuitem"],[role="option"],[role="radio"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="checkbox"],[role="switch"],[role="combobox"],[contenteditable="true"]';
        return !actionDescendant(node, actionable + ',[tabindex]:not([tabindex="-1"])', allowShortcutGlyph && node instanceof HTMLButtonElement ? node : undefined) && !node.parentElement?.closest(actionable);
    };
    // The provider's settings layout has one explicit app MAIN focus
    // surface with tabindex=-1. It is a route-owned passive focus target,
    // not an actionable row. Do not admit other outer tabindex ancestors.
    const passiveSettingsMain = (node, owned) => Boolean(node && node !== owned && node.tagName === "MAIN" && node.getAttribute("data-app-shell-main-surface") === "browser" && node.hasAttribute("data-codex-history-swipe-page") && Boolean(node.id) &&
        node.getAttribute("tabindex") === "-1" && node.contains(owned) && document.querySelectorAll('main[data-app-shell-main-surface="browser"]').length === 1 &&
        !node.hasAttribute("role") &&
        !node.matches('[href],[target],form,[contenteditable],[role="button"],[role="link"],[role="switch"],[role="radio"],[role="option"],[role="menuitem"]') &&
        !["aria-haspopup", "aria-expanded", "aria-controls", "aria-owns", "onclick", "onkeydown", "onkeyup", "onkeypress", "onpointerdown", "onmousedown"].some(attr => node.hasAttribute(attr)));
    const shown = (root, selector) => Array.from(root.querySelectorAll(selector)).filter(visible);
    const display = (n) => n.matches("textarea,[contenteditable]") || n.querySelector("textarea,[contenteditable]") ? "" : bounded(n.innerText || "");
    const label = (n) => bounded(n.getAttribute("aria-label") || ((n.getAttribute("aria-labelledby") || "").split(/\s+/u).filter(Boolean).map(id => { const label = document.getElementById(id); return label && visible(label) ? display(label) : ""; }).join(" ")) || n.getAttribute("title") || display(n));
    const equal = (a, b) => a.toLowerCase() === b.toLowerCase();
    const categoryIndex = (value) => categories.findIndex(labels => labels.some(x => equal(x, value)));
    const world = window;
    if (!world.__equinoxNativeAccountSettings || world.__equinoxNativeAccountSettings.owner !== input.owner)
        world.__equinoxNativeAccountSettings = { owner: input.owner, document: input.nonce };
    const state = world.__equinoxNativeAccountSettings;
    if (input.document && state.document !== input.document)
        return refuse("document-changed");
    const livePopups = () => shown(document, '[role="menu"],[role="listbox"],[role="dialog"],[role="alertdialog"]');
    if (/^https:\/\/chatgpt\.com\/settings\/plugins-settings\/plugin_(?:asdk_app_|connector_(?:1p_)?)[a-f0-9]{24,64}\/permissions$/u.test(route)) {
        // Explicitly opened from the exact active app detail. Merely landing on
        // another permission route must not authorize its content or actions.
        const target = input.pluginDetail;
        if (!target?.permissionOpen || route !== target.route + "/permissions" || target.catalogRoute !== "https://chatgpt.com/settings/plugins-settings" || !bounded(target.label) || livePopups().length)
            return refuse("plugin-permission-owner-unverified");
        const heads = shown(document, 'main h1,main [role="heading"][aria-level="1"]');
        const owned = heads.filter(n => ["İzinler", "Permissions"].includes(display(n)));
        if (owned.length !== 1)
            return waiting("plugin-permission-heading-unverified");
        const head = owned[0], main = head.closest("main,[role=main]");
        if (!(main instanceof HTMLElement) || !visible(main))
            return refuse("plugin-permission-main-unverified");
        const groups = shown(main, "fieldset");
        const radios = groups.length === 1 ? Array.from(groups[0].querySelectorAll('input[type="radio"]')) : [];
        const options = [
            { rank: 0, label: "Always ask", names: ["Her zaman sor", "Always ask"], primary: ["Her zaman sor", "Always ask"] },
            { rank: 1, label: "Allow read-only tools", names: ["Salt okunur araçlara izin ver", "Allow read-only tools"], primary: ["Yalnızca okuma yapan araçlara izin ver", "Allow read-only tools"] },
            { rank: 2, label: "Allow low-risk tools (Default)", names: ["Düşük riskli araçlara izin ver (Varsayılan)", "Allow low-risk tools (Default)"], primary: ["Düşük riskli araçlara izin ver Varsayılan", "Allow low-risk tools Default", "Allow low-risk tools (Default)"] },
            { rank: 3, label: "Allow all tools (High risk)", names: ["Tüm araçlara izin ver (Yüksek risk)", "Allow all tools (High risk)"], primary: ["Tüm araçlara izin ver Yüksek risk", "Allow all tools High risk", "Allow all tools (High risk)"] },
        ];
        const exact = radios.length === 4 && main.querySelectorAll('input[type="radio"]').length === 4 && radios.every(n => n.name && n.name === radios[0].name && !n.form && n.labels?.length === 1 && groups[0].contains(n.labels[0]) &&
            options.some(option => option.names.includes(n.getAttribute("aria-label") || ""))) && new Set(radios.map(n => n.getAttribute("aria-label"))).size === 4 && radios.filter(n => n.checked).length === 1 &&
            options.every(option => radios.filter(n => option.names.includes(n.getAttribute("aria-label") || "")).length === 1);
        if (!exact)
            return waiting("plugin-permission-options-unverified");
        const group = groups[0];
        const evidence = options.map(option => {
            const node = radios.find(n => option.names.includes(n.getAttribute("aria-label") || "")), row = node.parentElement, label = node.labels[0], aria = node.getAttribute("aria-label"), text = row?.children[2];
            // The real provider's row independently renders the exact policy
            // title, with an actual LABEL and native radio carrying the same
            // accessible name. Reject aliases, hidden or competing actions.
            const mutable = Boolean(group instanceof HTMLFieldSetElement && row instanceof HTMLDivElement && row.children.length === 3 && row.children[0] === label && row.children[1] === node &&
                label instanceof HTMLLabelElement && label.control === node && label.getAttribute("aria-label") === aria && label.children.length === 0 && visible(label) &&
                text instanceof HTMLSpanElement && text.children.length === 2 && visible(text.children[0]) && option.primary.includes(display(text.children[0])) &&
                !text.querySelector('button,a,input,select,textarea,[role="button"],[role="link"],[contenteditable]') && visible(node) && node.id && document.querySelectorAll('#' + CSS.escape(node.id)).length === 1 &&
                !node.disabled && !node.hasAttribute("data-disabled") && node.getAttribute("aria-disabled") !== "true" && !node.hasAttribute("aria-labelledby") && !node.hasAttribute("title") && !node.hasAttribute("role") && localAction(node) &&
                (!node.hasAttribute("aria-checked") || node.getAttribute("aria-checked") === String(node.checked)) &&
                !row.closest('[aria-busy="true"],[aria-disabled="true"],[disabled],[inert]'));
            return { ...option, node, mutable };
        });
        const from = evidence.find(option => option.node.checked);
        // Only provably narrower transitions: all→any narrower policy, or
        // any non-ask→always ask. Low-risk and read-only categories are not
        // presumed comparable, since one can include writes and the other
        // can include sensitive reads.
        const narrower = (a, b) => a > 0 && b === 0 || a === 3 && b < 3;
        const rows = [{ node: null, action: "plugin-permissions-back", item: { id: "plugin-permissions-back", label: "Back to connected app", kind: "submenu" } }, ...evidence.map((option) => {
                const allowed = from.mutable && option.mutable && narrower(from.rank, option.rank);
                return { node: allowed ? option.node : null, action: allowed ? "plugin-permission-prepare" : "unavailable", item: { id: `plugin-permission:${option.rank}`, label: option.label, selected: option.node.checked, disabled: !allowed, kind: "choice", ...(allowed ? { control: "plugin-permission-choice" } : {}) } };
            })];
        rows.push({ node: null, action: "unavailable", item: { id: "plugin-permission-note", label: "Only more restrictive permission changes are available here.", disabled: true, kind: "dialog" } });
        const fingerprint = JSON.stringify([state.document, route, target.label, rows.map(r => r.item)]);
        const view = { route, document: state.document, category: "Plugins", title: target.label + " · Permissions", fingerprint, items: rows.map(r => r.item), popup: false, partial: true, popupPage: null, popupDiagnostic: "plugin-permission", pluginPermissionsOpen: true, navigation: [] };
        if (input.operation.startsWith("plugin-tool-")) {
            if (!input.pluginTool)
                return refuse("plugin-permission-unverified");
            const grant = state.pluginPermission;
            if (input.operation === "plugin-tool-cancel") {
                if (grant?.token !== input.pluginTool)
                    return refuse("plugin-permission-stale");
                delete state.pluginPermission;
                return { status: "plugin-tool-confirmed" };
            }
            if (input.operation === "plugin-tool-prepare") {
                const prior = state.last, row = prior?.rows.find(r => r.item.id === input.id), choice = evidence.find(x => `plugin-permission:${x.rank}` === input.id);
                if (!prior || prior.fingerprint !== input.fingerprint || fingerprint !== input.fingerprint || prior.route !== route || prior.category !== "Plugins" || row?.action !== "plugin-permission-prepare" || !choice?.mutable || !from.mutable || row.node !== choice.node || !(group instanceof HTMLFieldSetElement) || !narrower(from.rank, choice.rank))
                    return refuse("plugin-permission-stale");
                delete state.last;
                state.pluginPermission = { token: input.pluginTool, route, document: state.document, heading: head, app: target.label, group, node: choice.node, fromNode: from.node, from: from.rank, to: choice.rank, expires: Date.now() + 60_000, dispatched: false };
                const lease = input.pluginTool;
                setTimeout(() => { if (state.pluginPermission?.token === lease)
                    delete state.pluginPermission; }, 60_000);
                return { status: "plugin-permission-prepared", app: target.label, from: from.rank, to: choice.rank };
            }
            if (!grant || grant.token !== input.pluginTool || grant.route !== route || grant.document !== state.document || grant.app !== target.label || Date.now() >= grant.expires)
                return refuse("plugin-permission-stale");
            const choice = evidence.find(x => x.rank === grant.to);
            if (input.operation === "plugin-tool-verify")
                return grant.dispatched && from.rank === grant.to && choice?.mutable ? { status: "plugin-tool-confirmed" } : waiting("plugin-permission-value-unconfirmed");
            if (input.operation !== "plugin-tool-confirm" || grant.dispatched || grant.heading !== head || grant.group !== group || grant.fromNode !== from.node || from.rank !== grant.from || !from.mutable || !choice?.mutable || choice.node !== grant.node || !narrower(from.rank, choice.rank))
                return refuse("plugin-permission-stale");
            grant.dispatched = true;
            // Exactly one human-confirmed native radio action. Never accept a
            // subsequent provider approval dialog or retry this operation.
            choice.node.click();
            return { status: "plugin-tool-dispatched" };
        }
        if (input.operation === "read") {
            state.last = { fingerprint, rows, mode: input.mode, route, category: "Plugins" };
            return { status: "ready", view };
        }
        if (input.operation !== "choose" || input.id !== "plugin-permissions-back" || !state.last || state.last.fingerprint !== input.fingerprint || state.last.route !== route || fingerprint !== input.fingerprint)
            return refuse("plugin-permission-selection-stale");
        delete state.last;
        location.assign(target.route);
        return { status: "dispatched", action: "plugin-permissions-back", destination: target.route };
    }
    if (/^https:\/\/chatgpt\.com\/settings\/plugins-settings\/plugin_(?:asdk_app_|connector_(?:1p_)?)[a-f0-9]{24,64}$/u.test(route)) {
        // A deep app settings page is never a generic settings route. It is
        // readable only following the exact previously offered native row.
        const target = input.pluginDetail;
        if (!target || target.route !== route || target.catalogRoute !== "https://chatgpt.com/settings/plugins-settings" || !bounded(target.label) || livePopups().length)
            return refuse("plugin-detail-owner-unverified");
        const heads = shown(document, 'h1,[role="heading"][aria-level="1"]');
        const appHeads = heads.filter(n => n.matches("h1") && display(n) === target.label && Boolean(n.closest("header")));
        const outerHeads = heads.filter(n => ["Plugins", "Eklentiler"].includes(display(n)));
        // The exact live route can render either a standalone app detail
        // H1 or that app header alongside the underlying Plugins heading.
        // Both retain the exact verified app name/header and route owner.
        const standalone = heads.length === 1 && appHeads.length === 1 && outerHeads.length === 0;
        const layered = heads.length === 2 && appHeads.length === 1 && outerHeads.length === 1 && appHeads[0] !== outerHeads[0];
        if (!standalone && !layered)
            return waiting(`plugin-detail-heading-unverified-${Math.min(heads.length, 99)}-${Math.min(appHeads.length, 99)}-${Math.min(outerHeads.length, 99)}`);
        const head = appHeads[0], header = head.closest("header"), detail = header?.parentElement, main = head.closest("main,[role=main]");
        if (!(main instanceof HTMLElement) || !(detail instanceof HTMLDivElement) || !header || header.parentElement !== detail || !main.contains(detail) || layered && !main.contains(outerHeads[0]) || !visible(main) || !visible(detail) || detail.closest('nav,[role="navigation"],aside'))
            return waiting(`plugin-detail-content-unverified-${Number(main instanceof HTMLElement)}-${Number(detail instanceof HTMLDivElement)}-${Number(Boolean(main && detail && main.contains(detail)))}-${Number(Boolean(main && outerHeads[0] && main.contains(outerHeads[0])))}-${Number(Boolean(detail && visible(detail)))}`);
        const rows = [{ node: null, action: "plugin-back", item: { id: "plugin-back", label: "Back to connected apps", kind: "submenu" } }];
        // The actual detail page has a dedicated Skills section: first DIV
        // section title, second DIV grid of rows. Each row has exactly a title
        // and description button plus one independently labelled switch.
        // Read only the title and exact boolean, never adjacent account/permission
        // metadata, descriptions, identifiers, or any action.
        const sections = Array.from(detail.children).filter(n => n.matches("section") && visible(n));
        const skills = sections.filter(section => section.children.length === 2 && section.children[0] instanceof HTMLDivElement &&
            section.children[1] instanceof HTMLDivElement && ["Beceriler", "Skills"].includes(display(section.children[0])));
        const counts = { sections: sections.length, skills: skills.length, rows: 0, verified: 0, ambiguous: 0, rowShape: 0, titleShape: 0, titleText: 0, titleProof: 0, switchShape: 0, switchLabel: 0, mutable: 0, permissionShape: 0, permissionLabel: 0, permissionValue: 0, permissionAction: 0 };
        const toolEvidence = [];
        if (skills.length === 1) {
            const grid = skills[0].children[1], candidates = Array.from(grid.children).filter(visible);
            counts.rows = Math.min(candidates.length, 99);
            if (candidates.length <= 80) {
                const proposed = [];
                const seen = new Set();
                for (const row of candidates) {
                    if (!(row instanceof HTMLDivElement) || row.children.length !== 2) {
                        counts.ambiguous++;
                        continue;
                    }
                    const action = row.children[0], control = row.children[1];
                    if (!(action instanceof HTMLButtonElement) || action.children.length !== 2 || !(action.children[0] instanceof HTMLDivElement) || !(action.children[1] instanceof HTMLDivElement) || !(control instanceof HTMLDivElement)) {
                        counts.ambiguous++;
                        continue;
                    }
                    counts.rowShape++;
                    // Real provider skill rows have a primary/description pair
                    // nested in the left copy wrapper, with a separate icon slot.
                    // Reading the entire wrapper would concatenate description and
                    // fail the independent switch label check for every skill.
                    const left = action.children[0], right = action.children[1];
                    const copy = left.children.length === 1 && left.children[0] instanceof HTMLDivElement && left.children[0].children.length === 2 ? left.children[0] : null;
                    const nestedTitle = copy?.children[0], nestedDescription = copy?.children[1];
                    const pair = Boolean(nestedTitle instanceof HTMLDivElement && nestedDescription instanceof HTMLDivElement &&
                        nestedTitle.classList.contains("text-default") && nestedTitle.classList.contains("font-medium") && nestedTitle.classList.contains("break-words") &&
                        nestedDescription.classList.contains("text-secondary") && nestedDescription.classList.contains("text-xs") && nestedDescription.classList.contains("leading-4") &&
                        right.children.length === 1 && right.children[0].matches("svg") && !nestedTitle.querySelector("button,a,input,textarea,select,[role=button],[role=link],[contenteditable]"));
                    // Retain the already proved simpler direct title/description
                    // layout only when its direct title matches the actual switch.
                    const titleNode = pair ? nestedTitle : left, name = display(titleNode);
                    if (pair)
                        counts.titleShape++;
                    if (!name || !visible(titleNode) || !bounded(name)) {
                        counts.ambiguous++;
                        continue;
                    }
                    counts.titleText++;
                    // Same detached-layout rule as verified catalog names: exact
                    // title DIV under the actual tool row, positive own innerText,
                    // bounded matching raw text, no hidden/foreign text.
                    const walker = document.createTreeWalker(titleNode, NodeFilter.SHOW_TEXT), parts = [];
                    let scanned = 0, clean = true;
                    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
                        if (++scanned > 40) {
                            clean = false;
                            break;
                        }
                        const parent = text.parentElement, raw = text.nodeValue || "";
                        if (!parent || !normalize(raw))
                            continue;
                        if (parent.closest('script,style,template,textarea,[contenteditable],[hidden],[inert],[aria-hidden="true"]')) {
                            clean = false;
                            break;
                        }
                        for (let ancestor = parent; ancestor && action.contains(ancestor); ancestor = ancestor.parentElement) {
                            const style = getComputedStyle(ancestor);
                            if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0 || style.contentVisibility === "hidden" || Boolean(style.clipPath && style.clipPath !== "none") || Boolean(style.clip && style.clip !== "auto")) {
                                clean = false;
                                break;
                            }
                        }
                        if (!clean || parseFloat(getComputedStyle(parent).fontSize) <= 0) {
                            clean = false;
                            break;
                        }
                        parts.push(raw);
                    }
                    if (!clean || !parts.length || normalize(parts.join("")) !== name) {
                        counts.ambiguous++;
                        continue;
                    }
                    counts.titleProof++;
                    const switches = shown(control, 'button[role="switch"]');
                    if (switches.length !== 1 || shown(control, 'button,input,select,textarea,[role="button"],[role="switch"],[role="checkbox"]').some(n => n !== switches[0])) {
                        counts.ambiguous++;
                        continue;
                    }
                    counts.switchShape++;
                    const node = switches[0], aria = node.getAttribute("aria-label"), checked = node.getAttribute("aria-checked");
                    if (seen.has(node) || ![`${name} kullan`, `Use ${name}`].includes(aria || "") || checked !== "true" && checked !== "false") {
                        counts.ambiguous++;
                        continue;
                    }
                    counts.switchLabel++;
                    const selected = checked === "true", visibleState = display(node);
                    const stateNames = selected ? ["On", "Açık"] : ["Off", "Kapalı"];
                    const allowedNames = [aria, name, ...stateNames];
                    const explicitTitle = node.getAttribute("title"), linked = node.getAttribute("aria-labelledby");
                    let linkedSafe = linked === null;
                    if (linked !== null) {
                        const ids = linked.split(/\s+/u).filter(Boolean);
                        const matches = ids.length === 1 ? document.querySelectorAll('#' + CSS.escape(ids[0])) : null;
                        linkedSafe = Boolean(matches?.length === 1 && row.contains(matches[0]) && visible(matches[0]) && allowedNames.includes(display(matches[0])));
                    }
                    // Availability is a sensitive provider setting. A positive
                    // independently visible skill title + exact switch still needs
                    // standard enabled button semantics and no competing action.
                    const mutable = node.type === "button" && !node.form && localAction(node) && !node.disabled && node.getAttribute("aria-disabled") !== "true" && !node.hasAttribute("data-disabled") &&
                        node.getAttribute("aria-busy") !== "true" && !node.hasAttribute("aria-expanded") && (!node.getAttribute("aria-haspopup") || node.getAttribute("aria-haspopup") === "false") &&
                        (!visibleState || stateNames.includes(visibleState)) && (explicitTitle === null || allowedNames.includes(explicitTitle)) && linkedSafe;
                    if (mutable)
                        counts.mutable++;
                    seen.add(node);
                    proposed.push({ name, selected, node, row, mutable });
                }
                for (const [index, item] of proposed.entries()) {
                    if (proposed.filter(other => equal(other.name, item.name)).length !== 1) {
                        counts.ambiguous++;
                        continue;
                    }
                    counts.verified++;
                    const id = `plugin-tool:${index}`;
                    toolEvidence.push({ id, ...item });
                    rows.push({ node: item.mutable ? item.node : null, action: item.mutable ? "plugin-tool-prepare" : "unavailable", item: { id, label: item.name, selected: item.selected, disabled: !item.mutable, kind: "choice", control: item.mutable ? "plugin-tool-switch" : "switch" } });
                }
            }
            else
                counts.ambiguous++;
        }
        const permissionNames = ["İzin", "Permission"], permissionDetails = ["ChatGPT'nin bu eklentiyi kullanırken ne zaman izin istemesi gerektiğini seç", "Choose when ChatGPT should ask for permission when using this plugin"];
        const permissionValues = ["Her zaman sor", "Salt okunurlara izin ver", "Salt okunur araçlara izin ver", "Düşük riskli araçlara izin ver", "Tümüne izin ver", "Tüm araçlara izin ver", "Always ask", "Allow read-only tools", "Allow low-risk tools", "Allow all", "Allow all tools"];
        const permissionRows = shown(detail, "button").filter(n => {
            if (!(n instanceof HTMLButtonElement) || n.type !== "button" || n.form || n.children.length !== 2)
                return false;
            const left = n.children[0], right = n.children[1], copy = left?.children[1], value = right?.children[0];
            const shape = left instanceof HTMLDivElement && right instanceof HTMLDivElement && left.children.length === 2 && right.children.length === 2 && copy instanceof HTMLDivElement && copy.children.length === 2 && value instanceof HTMLSpanElement;
            if (!shape)
                return false;
            if (!permissionNames.includes(display(copy.children[0])))
                return false;
            counts.permissionShape++;
            if (!permissionDetails.includes(display(copy.children[1])))
                return false;
            counts.permissionLabel++;
            if (!visible(value) || !permissionValues.includes(display(value)))
                return false;
            counts.permissionValue++;
            if (!localAction(n) || n.disabled || n.getAttribute("aria-disabled") === "true" || n.hasAttribute("data-disabled") || n.hasAttribute("aria-label") || n.hasAttribute("aria-labelledby") || n.hasAttribute("title"))
                return false;
            counts.permissionAction++;
            return true;
        });
        if (permissionRows.length === 1) {
            const permission = permissionRows[0];
            rows.push({ node: permission, action: "plugin-permissions", item: { id: "plugin-permissions", label: "Permissions", detail: display(permission.children[1].children[0]), kind: "submenu" } });
        }
        const disconnect = shown(header, 'button').filter(n => n instanceof HTMLButtonElement && n.type === "button" && ["Disconnect", "Bağlantıyı kes"].includes(display(n)) && (!n.hasAttribute("aria-label") || ["Disconnect", "Bağlantıyı kes"].includes(n.getAttribute("aria-label") || "")));
        if (disconnect.length === 1)
            rows.push({ node: null, action: "unavailable", item: { id: "plugin-disconnect", label: "Disconnect", disabled: true, kind: "dialog" } });
        const details = shown(header, 'button').filter(n => ["Ayrıntıları görüntüle", "View details"].includes(display(n)));
        if (details.length === 1)
            rows.push({ node: null, action: "unavailable", item: { id: "plugin-view-details", label: "View details", disabled: true, kind: "dialog" } });
        rows.push({ node: null, action: "unavailable", item: { id: "plugin-detail-diagnostic", label: "Other connected app settings are read-only", detail: `plugin-detail: sections=${counts.sections}; skills=${counts.skills}; rows=${counts.rows}; verified=${counts.verified}; ambiguous=${counts.ambiguous}; disconnect=${disconnect.length}; details=${details.length}; toolGates=${counts.rowShape}/${counts.titleShape}/${counts.titleText}/${counts.titleProof}/${counts.switchShape}/${counts.switchLabel}/${counts.mutable}; permissionGates=${counts.permissionShape}/${counts.permissionLabel}/${counts.permissionValue}/${counts.permissionAction}`, disabled: true, kind: "dialog" } });
        const fingerprint = JSON.stringify([state.document, route, target.label, rows.map(r => r.item)]);
        const view = { route, document: state.document, category: "Plugins", title: target.label, fingerprint, items: rows.map(r => r.item), popup: false, partial: true, popupPage: null, popupDiagnostic: "plugin-detail-readonly", pluginDetailOpen: true, navigation: [] };
        if (input.operation.startsWith("plugin-tool-")) {
            const grant = state.pluginTool;
            if (!input.pluginTool)
                return refuse("plugin-tool-unverified");
            if (input.operation === "plugin-tool-cancel") {
                if (grant?.token !== input.pluginTool)
                    return refuse("plugin-tool-stale");
                delete state.pluginTool;
                return { status: "plugin-tool-confirmed" };
            }
            if (input.operation === "plugin-tool-prepare") {
                const prior = state.last, row = prior?.rows.find(r => r.item.id === input.id), item = toolEvidence.find(x => x.id === input.id && x.mutable);
                if (!prior || prior.fingerprint !== input.fingerprint || fingerprint !== input.fingerprint || prior.route !== route || prior.category !== "Plugins" || row?.action !== "plugin-tool-prepare" || !item || row.node !== item.node || row.item.label !== item.name || row.item.selected !== item.selected)
                    return refuse("plugin-tool-stale");
                delete state.last;
                state.pluginTool = { token: input.pluginTool, route, document: state.document, heading: head, app: target.label, tool: item.name, row: item.row, node: item.node, from: item.selected, to: !item.selected, expires: Date.now() + 60_000, dispatched: false };
                const lease = input.pluginTool;
                setTimeout(() => { if (state.pluginTool?.token === lease)
                    delete state.pluginTool; }, 60_000);
                return { status: "plugin-tool-prepared", app: target.label, tool: item.name, from: item.selected, to: !item.selected };
            }
            if (!grant || grant.token !== input.pluginTool || grant.route !== route || grant.document !== state.document || grant.app !== target.label || Date.now() >= grant.expires)
                return refuse("plugin-tool-stale");
            const item = toolEvidence.find(x => x.name === grant.tool);
            if (!item)
                return waiting("plugin-tool-unverified");
            if (input.operation === "plugin-tool-verify")
                return grant.dispatched && item.selected === grant.to ? { status: "plugin-tool-confirmed" } : waiting("plugin-tool-value-unconfirmed");
            if (input.operation !== "plugin-tool-confirm" || grant.dispatched || grant.heading !== head || item.row !== grant.row || item.node !== grant.node || item.selected !== grant.from || !item.mutable)
                return refuse("plugin-tool-stale");
            grant.dispatched = true;
            // Exactly one confirmed human selection. Never accept or dismiss a
            // separate provider approval dialog, never replay this setting action.
            item.node.click();
            return { status: "plugin-tool-dispatched" };
        }
        if (input.operation === "read") {
            state.last = { fingerprint, rows, mode: input.mode, route, category: "Plugins" };
            return { status: "ready", view };
        }
        if (input.operation !== "choose" || !state.last || state.last.fingerprint !== input.fingerprint || state.last.route !== route || fingerprint !== input.fingerprint)
            return refuse("plugin-detail-menu-stale");
        if (input.id === "plugin-permissions") {
            const prior = state.last.rows.find(row => row.item.id === input.id), button = permissionRows[0];
            if (!target.permissionOpen || permissionRows.length !== 1 || prior?.action !== "plugin-permissions" || prior.node !== button)
                return refuse("plugin-permission-target-changed");
            delete state.last;
            button.click();
            return { status: "dispatched", action: "plugin-permissions", destination: target.route + "/permissions" };
        }
        if (input.id !== "plugin-back")
            return refuse("plugin-detail-menu-stale");
        delete state.last;
        location.assign(target.catalogRoute);
        return { status: "dispatched", action: "plugin-back", destination: target.catalogRoute };
    }
    // Both observed provider dialogs use one ordinary, action-less React
    // form on the exact settings route. Admit no explicit target, method,
    // encoding, validation override, cross-route form or submit override.
    const exactSettingsDialogForm = (form, expected) => {
        if (["action", "method", "target", "enctype", "name", "novalidate"].some(attr => form.hasAttribute(attr)) || form.noValidate ||
            form.method !== "get" || form.target || form.enctype !== "application/x-www-form-urlencoded" ||
            document.querySelector('base[target]:not([target="_self"])') || form.querySelector('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]'))
            return false;
        try {
            const u = new URL(form.action);
            return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash && u.origin + u.pathname.replace(/\/$/u, "") === expected;
        }
        catch {
            return false;
        }
    };
    // A distinct route-bound human draft. The trigger has no aria-controls,
    // so require prior zero popups plus the exact now-visible provider dialog,
    // title, unique native file control and associated form before admission.
    const petRoute = "https://chatgpt.com/settings/pets";
    const petUploadNames = ["Maskot yükle", "Upload a pet", "Upload pet"];
    let petTriggerDiagnostic = "pet-upload-trigger-unverified";
    const petTrigger = () => {
        const nodes = document.querySelectorAll("#chatgpt-pet-upload"), node = nodes[0];
        const button = node instanceof HTMLButtonElement ? node : null;
        const triggerActions = 'button,a,area,[href],[target],input,select,textarea,form,summary,[role="link"],[role="button"],[role="menuitem"],[role="option"],[role="radio"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="checkbox"],[role="switch"],[role="combobox"],[contenteditable="true"]';
        const flags = { picker: Number(Boolean(input.petPicker)), count: Math.min(nodes.length, 99), button: Number(Boolean(button)), type: Number(button?.type === "button"), form: Number(Boolean(button?.form)),
            visible: Number(Boolean(node && visible(node))), action: Number(Boolean(button && localAction(button))), text: Number(Boolean(node && petUploadNames.includes(display(node)))), label: Number(Boolean(node && label(node) === display(node))),
            controls: Number(Boolean(node?.hasAttribute("aria-controls") || node?.hasAttribute("aria-owns"))), disabled: Number(Boolean(button?.disabled)),
            link: Number(Boolean(node?.closest('a,area,[href],[target],form,[role="link"],[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]'))),
            child: Number(Boolean(node && actionDescendant(node, triggerActions))), childSvgUse: node ? Array.from(node.querySelectorAll("use[href]")).filter(node => decorativeSvgUse(node)).length : 0, childTab: Number(Boolean(node?.querySelector('[tabindex]:not([tabindex="-1"])'))),
            ancestor: Number(Boolean(node?.parentElement?.closest(triggerActions))), ancestorMain: Number(Boolean(node && passiveSettingsMain(node.closest('main[data-app-shell-main-surface]'), node))) };
        petTriggerDiagnostic = "pet-upload:" + Object.entries(flags).map(([key, value]) => key + "=" + value).join(";");
        return nodes.length === 1 && button && flags.type && !flags.form && flags.visible && flags.action && flags.text && flags.label && !flags.controls && !flags.disabled ? button : null;
    };
    const petDraftValid = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 2 && Object.hasOwn(value, "name") && Object.hasOwn(value, "description") &&
        typeof value.name === "string" && value.name === value.name.trim() && value.name.length > 0 && value.name.length <= 80 && !/[\u0000-\u001f\u007f]/u.test(value.name) &&
        typeof value.description === "string" && value.description.length <= 500 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value.description));
    const petDisabled = (n) => n.matches(":disabled") || n.hasAttribute("disabled") || n.getAttribute("aria-disabled") === "true" || n.hasAttribute("data-disabled");
    const petFileMatches = (file, sprite, stagedFile) => Boolean(sprite && file.files?.length === 1 && (!stagedFile || file.files[0] === stagedFile) && file.files[0].name === sprite.name && file.files[0].size === sprite.size && file.files[0].type === sprite.mime);
    let petDialogDiagnostic = "not-observed";
    const petDialogFail = (gate) => { petDialogDiagnostic = gate; return null; };
    const petUploadDialog = () => {
        const lease = state.petUpload;
        if (!lease || lease.document !== state.document || lease.route !== route || route !== petRoute || !lease.trigger.isConnected ||
            document.querySelectorAll("#chatgpt-pet-upload").length !== 1 || document.getElementById("chatgpt-pet-upload") !== lease.trigger ||
            !petUploadNames.includes(display(lease.trigger)))
            return petDialogFail("trigger-owner");
        const popups = livePopups(), dialog = popups[0];
        if (popups.length !== 1 || !(dialog instanceof HTMLElement) || dialog.getAttribute("role") !== "dialog" || dialog.getAttribute("aria-modal") !== "true" || lease.dialog && lease.dialog !== dialog)
            return petDialogFail(`popup-${Math.min(popups.length, 99)}-${Number(dialog instanceof HTMLElement)}`);
        const headId = dialog.getAttribute("aria-labelledby") || "", headings = headId && !/\s/u.test(headId) ? document.querySelectorAll('#' + CSS.escape(headId)) : [];
        const head = headings[0];
        if (headings.length !== 1 || !head || !dialog.contains(head) || !visible(head) || !head.matches("h1,h2") || !petUploadNames.includes(display(head)))
            return petDialogFail(`heading-${Math.min(headings.length, 99)}-${Number(Boolean(head && dialog.contains(head)))}-${Number(Boolean(head && visible(head)))}-${Number(Boolean(head && head.matches("h1,h2")))}`);
        const forms = dialog.querySelectorAll("form"), form = forms[0], files = document.querySelectorAll('input[type="file"]'), file = files[0];
        if (forms.length !== 1 || !(form instanceof HTMLFormElement) || files.length !== 1 || !(file instanceof HTMLInputElement) || file.form !== form || !form.contains(file) ||
            form.querySelectorAll("input").length !== 2 || form.querySelectorAll("textarea").length !== 1 || form.children.length !== 3 || !Array.from(form.children).every(n => n instanceof HTMLDivElement) || file.name !== "pet-spritesheet" || !file.required || !file.id || document.querySelectorAll('#' + CSS.escape(file.id)).length !== 1 || file.accept !== "image/png,image/webp" || file.multiple ||
            !visible(file) || petDisabled(file) || file.files === null || file.files.length > 1 || file.hasAttribute("webkitdirectory") || file.hasAttribute("capture") ||
            !exactSettingsDialogForm(form, petRoute))
            return petDialogFail(`form-${Math.min(forms.length, 99)}-${Math.min(files.length, 99)}-${Number(Boolean(file instanceof HTMLInputElement && file.form === form))}-${Number(Boolean(file instanceof HTMLInputElement && visible(file)))}-${Number(Boolean(file instanceof HTMLInputElement && file.accept === "image/png,image/webp"))}-${Number(Boolean(form instanceof HTMLFormElement && exactSettingsDialogForm(form, petRoute)))}`);
        const nameFields = form.querySelectorAll('input[name="pet-name"]'), descriptionFields = form.querySelectorAll('textarea[name="pet-description"]');
        const name = nameFields[0], description = descriptionFields[0];
        const exactFieldLabel = (field, names) => {
            const labels = Array.from(field.labels ?? []);
            return labels.length === 1 && field.id && document.querySelectorAll('#' + CSS.escape(field.id)).length === 1 && labels[0].htmlFor === field.id && labels[0].control === field && form.contains(labels[0]) && visible(labels[0]) && names.includes(display(labels[0])) &&
                (!labels[0].hasAttribute("aria-label") || names.includes(labels[0].getAttribute("aria-label") || "")) && !labels[0].hasAttribute("role") &&
                (!field.hasAttribute("aria-label") || names.includes(field.getAttribute("aria-label") || "")) && (!field.hasAttribute("title") || names.includes(field.getAttribute("title") || "")) &&
                !field.hasAttribute("aria-labelledby") && !labels[0].querySelector("button,a,input,textarea,select,[role=button]");
        };
        if (nameFields.length !== 1 || descriptionFields.length !== 1 || !(name instanceof HTMLInputElement) || name.type !== "text" || name.form !== form || !name.required || name.maxLength !== 80 || name.disabled || name.readOnly || !visible(name) ||
            !(description instanceof HTMLTextAreaElement) || description.form !== form || description.required || description.maxLength !== 500 || description.disabled || description.readOnly || !visible(description) ||
            !exactFieldLabel(name, ["Maskot adı", "Pet name"]) || !exactFieldLabel(description, ["Maskot açıklaması (isteğe bağlı)", "Pet description (optional)"]) ||
            lease.name && lease.name !== name || lease.description && lease.description !== description)
            return petDialogFail("text-fields");
        const described = (file.getAttribute("aria-describedby") || "").split(/\s+/u).filter(Boolean);
        if (described.length !== 1 || document.querySelectorAll('#' + CSS.escape(described[0])).length !== 1 || !form.contains(document.getElementById(described[0])))
            return petDialogFail("file-description");
        const labels = Array.from(file.labels ?? []), associated = labels[0], parent = file.parentElement;
        if (labels.length !== 1 || !associated || associated.control !== file || associated.htmlFor !== file.id || !visible(associated) || display(associated) !== "Sprite sheet" ||
            !parent || parent.tagName !== "DIV" || Array.from(parent.children).map(n => n.tagName.toLowerCase()).join(",") !== "label,input,p" || parent.children[0] !== associated || parent.children[1] !== file || parent.children[2] !== document.getElementById(described[0]) || !visible(parent.children[2]) ||
            associated.querySelector("button,a,input,select,textarea,[role=button]") || file.closest("a,button,[role=button],summary,[role=link]"))
            return petDialogFail(`file-label-${Math.min(labels.length, 99)}-${Number(Boolean(associated && visible(associated)))}-${Number(Boolean(associated && display(associated) === "Sprite sheet"))}-${Number(Boolean(parent && Array.from(parent.children).map(n => n.tagName.toLowerCase()).join(",") === "label,input,p"))}`);
        const buttons = shown(dialog, "button").filter(n => n instanceof HTMLButtonElement);
        const action = (names, kind) => buttons.filter(node => {
            // Radix's actual close control may contain only a decorative SVG
            // and a visually hidden explicit label. The visible dialog title and
            // unique exact close button remain required; never use a generic X.
            const closeSr = kind === "close" && node.children.length === 2 && node.children[0].matches('svg[aria-hidden="true"]') && node.children[1].matches("span.sr-only") &&
                names.includes(normalize(node.children[1].textContent || "")) && localAction(node) && !node.hasAttribute("aria-label") && !node.hasAttribute("title") && !node.hasAttribute("aria-labelledby");
            if (!closeSr && (!names.includes(label(node)) || (display(node) && !names.includes(display(node)) && !(kind === "close" && ["×", "✕"].includes(display(node))))))
                return false;
            if (node.getAttribute("aria-label") !== null && !names.includes(node.getAttribute("aria-label")) || node.getAttribute("title") !== null && !names.includes(node.getAttribute("title")) || node.hasAttribute("aria-labelledby") || node.hasAttribute("aria-haspopup") || node.hasAttribute("form") || node.hasAttribute("formaction") || node.hasAttribute("formtarget") || node.hasAttribute("formmethod") || node.hasAttribute("formenctype") ||
                node.closest("a,[role=link],summary,[role=button]") || node.querySelector("button,a,input,select,textarea,[role=button]"))
                return false;
            return kind === "submit" ? node.form === form && node.type === "submit" : node.type === "button" && (kind === "cancel" ? node.form === form : node.form === null && !form.contains(node));
        });
        const cancel = action(["Cancel", "İptal"], "cancel"), submit = action(["Upload", "Yükle"], "submit"), close = action(["Close dialog", "İletişim kutusunu kapat", "Close", "Kapat"], "close");
        if (buttons.length !== 3 || cancel.length !== 1 || submit.length !== 1 || close.length !== 1 ||
            lease.form && lease.form !== form || lease.file && lease.file !== file || lease.cancel && lease.cancel !== cancel[0] || lease.submit && lease.submit !== submit[0])
            return petDialogFail(`actions-${Math.min(buttons.length, 99)}-${cancel.length}-${submit.length}-${close.length}`);
        if (lease.phase === "opening") {
            if (file.files.length !== 0 || name.value !== "" || description.value !== "")
                return petDialogFail("draft-not-empty");
            lease.dialog = dialog;
            lease.form = form;
            lease.file = file;
            lease.name = name;
            lease.description = description;
            lease.cancel = cancel[0];
            lease.submit = submit[0];
            lease.phase = "editing";
        }
        petDialogDiagnostic = "confirmed";
        return { lease, dialog, form, file, name, description, cancel: cancel[0], submit: submit[0] };
    };
    if (state.petUpload) {
        const lease = state.petUpload;
        if (route !== petRoute || lease.route !== route || lease.document !== state.document)
            return refuse("pet-upload-route-changed");
        if (lease.phase === "submitted") {
            // A submit receipt proves a single dispatch, not upload success.
            // Keep the provider document and staged file alive while the user
            // reads the uncertain result; never expose another Upload action.
            if (input.operation !== "read")
                return refuse("pet-upload-already-submitted");
            const closed = Boolean(lease.dialog && !lease.dialog.isConnected && !livePopups().length);
            const rows = [{ node: null, action: "unavailable", item: { id: "pet-upload-pending", label: closed ? "Upload submitted; provider confirmation unavailable" : "Upload submitted; waiting for provider", disabled: true, kind: "dialog" } }];
            const fingerprint = JSON.stringify([state.document, route, lease.lease, "submitted", closed]);
            return { status: "ready", view: { route, document: state.document, category: "Pets", title: "Upload a pet", fingerprint, items: rows.map(r => r.item), popup: !closed, partial: true, popupPage: null, popupDiagnostic: "pet-upload-submitted-unverified", navigation: [] } };
        }
        if (lease.phase === "cancelled" && lease.dialog && !lease.dialog.isConnected && !livePopups().length) {
            delete state.petUpload;
            delete state.last;
        }
        else {
            const proof = petUploadDialog();
            if (!proof)
                return livePopups().length ? refuse(`pet-upload-dialog-unverified-${petDialogDiagnostic}`) : waiting(`pet-upload-dialog-waiting-${petDialogDiagnostic}`);
            const { file, name, description, cancel, submit } = proof;
            const blankDraft = name.value === "" && description.value === "";
            if (input.operation === "pet-file-check") {
                if (input.petLease === lease.lease && lease.phase === "picking" && blankDraft && file.files.length === 0 && input.petPicker === false) {
                    lease.phase = "editing";
                    return { status: "pet-file-verified" };
                }
                return input.petLease === lease.lease && lease.phase === "picking" && blankDraft && file.files.length === 0 ? { status: "pet-file-admitted", lease: lease.lease } : refuse("pet-file-owner");
            }
            if (input.operation === "pet-file-confirm") {
                const sprite = input.petFile;
                if (input.petLease !== lease.lease || lease.phase !== "picking" || !blankDraft || !sprite || !petFileMatches(file, sprite))
                    return refuse("pet-file-unconfirmed");
                lease.sprite = sprite;
                lease.stagedFile = file.files[0];
                lease.phase = "staged";
                return { status: "pet-file-verified" };
            }
            if (lease.phase === "cancelled")
                return waiting("pet-upload-closing");
            const staged = lease.phase === "staged" && Boolean(lease.stagedFile) && petFileMatches(file, lease.sprite, lease.stagedFile), empty = lease.phase === "editing" && blankDraft && file.files.length === 0;
            if (!empty && !staged)
                return waiting("pet-file-unconfirmed");
            const rows = [
                { node: cancel, action: "pet-upload-cancel", item: { id: "pet-upload-cancel", label: "Cancel", kind: "choice", disabled: !blankDraft || petDisabled(cancel) } },
                { node: file, action: "pet-file-pick", item: { id: "pet-file-pick", label: "Choose sprite sheet for ChatGPT", detail: staged ? "File selected" : "PNG or WebP, up to 20 MiB", kind: "choice", disabled: !empty || !input.petPicker } },
                { node: submit, action: "pet-upload-submit", item: { id: "pet-upload-submit", label: "Upload", kind: "choice", disabled: !staged || !blankDraft } },
            ];
            const fingerprint = JSON.stringify([state.document, route, lease.lease, lease.phase, rows.map(r => [r.item, r.action])]);
            const view = { route, document: state.document, category: "Pets", title: "Upload a pet", fingerprint, items: rows.map(r => r.item), popup: true, partial: false, popupPage: null, popupDiagnostic: "pet-upload-dialog-proven", navigation: [] };
            if (input.operation === "read") {
                state.last = { fingerprint, rows, mode: input.mode, route, category: "Pets" };
                return { status: "ready", view };
            }
            if (input.operation === "dismiss") {
                if (!blankDraft || petDisabled(cancel))
                    return refuse("pet-cancel-unverified");
                lease.phase = "cancelled";
                delete state.last;
                cancel.click();
                return { status: "dispatched", action: "pet-upload-cancel" };
            }
            if (input.operation !== "choose")
                return refuse("pet-upload-action-unavailable");
            const prior = state.last, row = rows.find(r => r.item.id === input.id);
            if (!prior || prior.fingerprint !== input.fingerprint || fingerprint !== input.fingerprint || prior.rows.length !== rows.length || rows.some((r, i) => r.node !== prior.rows[i].node) || !row || row.item.disabled)
                return refuse("pet-upload-stale");
            delete state.last;
            if (row.action === "pet-file-pick" && empty) {
                lease.phase = "picking";
                return { status: "pet-file-admitted", lease: lease.lease };
            }
            if (row.action === "pet-upload-cancel") {
                lease.phase = "cancelled";
                cancel.click();
                return { status: "dispatched", action: "pet-upload-cancel" };
            }
            if (row.action === "pet-upload-submit" && staged && name.value === "" && description.value === "" && petDraftValid(input.petDraft) && input.petFile && lease.stagedFile && petFileMatches(file, input.petFile, lease.stagedFile) && input.petFile.name === lease.sprite?.name && input.petFile.size === lease.sprite?.size && input.petFile.mime === lease.sprite?.mime) {
                // Text stays in the native UI until this explicit upload action.
                // Only the exact two owned fields receive user-entered text, and
                // no provider file or form action is replayed after uncertainty.
                const draft = input.petDraft, sprite = input.petFile;
                const nameSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
                const descSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
                const verify = (expectedName, expectedDescription) => {
                    if (Date.now() >= input.expiresAt || location.href !== petRoute || lease.phase !== "staged")
                        return null;
                    const fresh = petUploadDialog();
                    return fresh && fresh.dialog === proof.dialog && fresh.form === proof.form && fresh.file === file && fresh.name === name && fresh.description === description && fresh.cancel === cancel && fresh.submit === submit &&
                        Boolean(lease.stagedFile) && petFileMatches(file, sprite, lease.stagedFile) && name.value === expectedName && description.value === expectedDescription ? fresh : null;
                };
                if (!nameSetter || !descSetter || !verify("", ""))
                    return refuse("pet-upload-draft-unverified");
                nameSetter.call(name, draft.name);
                name.dispatchEvent(new Event("input", { bubbles: true }));
                if (!verify(draft.name, ""))
                    return refuse("pet-upload-draft-unconfirmed");
                name.dispatchEvent(new Event("change", { bubbles: true }));
                if (!verify(draft.name, ""))
                    return refuse("pet-upload-draft-unconfirmed");
                if (draft.description) {
                    descSetter.call(description, draft.description);
                    description.dispatchEvent(new Event("input", { bubbles: true }));
                    if (!verify(draft.name, draft.description))
                        return refuse("pet-upload-draft-unconfirmed");
                    description.dispatchEvent(new Event("change", { bubbles: true }));
                }
                const fresh = verify(draft.name, draft.description);
                if (!fresh || petDisabled(fresh.submit) || !exactSettingsDialogForm(fresh.form, petRoute))
                    return refuse("pet-upload-draft-unconfirmed");
                lease.phase = "submitted";
                fresh.submit.click();
                return { status: "dispatched", action: "pet-upload-submit" };
            }
            return refuse("pet-upload-action-unverified");
        }
    }
    // Concrete provider replacement view, observed on the exact
    // Personalization route. Never read a field value while discovering it.
    const instructionRoute = "https://chatgpt.com/settings/personalization";
    const instructionFields = [
        { id: "instructions", name: "traits_model_message", labels: ["ChatGPT talimatları", "ChatGPT instructions"], label: "ChatGPT instructions" },
        { id: "nickname", name: "name_user_message", labels: ["Takma ad", "Nickname"], label: "Nickname" },
        { id: "occupation", name: "role_user_message", labels: ["Meslek", "Occupation"], label: "Occupation" },
        { id: "about", name: "other_user_message", labels: ["Hakkında daha fazlası", "More about you"], label: "More about you" },
    ];
    const instructionCurrent = () => { try {
        return route === instructionRoute && (location.href.replace(/\/$/u, "") === instructionRoute || input.instructionQuery === true && location.href === instructionRoute + "?instructions=chatgpt") && Date.now() < input.expiresAt && livePopups().length === 0;
    }
    catch {
        return false;
    } };
    const instructionButton = (node) => node instanceof HTMLButtonElement && node.type === "button" && !node.form && visible(node) && localAction(node) && node.getAttribute("aria-busy") !== "true" && !node.hasAttribute("aria-expanded") && (!node.getAttribute("aria-haspopup") || node.getAttribute("aria-haspopup") === "false");
    const instructionAction = (node, kind, scope) => {
        const names = {
            edit: ["Düzenle", "Edit", "ChatGPT özel talimatlarını düzenle", "Edit ChatGPT custom instructions"],
            save: ["Kaydet", "Save"], cancel: ["İptal", "Cancel"], back: ["Geri", "Back"],
        };
        const visibleNames = kind === "edit" ? ["Düzenle", "Edit"] : names[kind];
        if (!scope.contains(node) || !visibleNames.includes(display(node)))
            return false;
        // An accessible label must never conceal a contradictory visible action.
        // The only distinct edit labels allowed are the known ChatGPT-specific
        // name and its exact generic visible Edit synonym. All explicit title
        // and linked names must independently agree with the same semantics.
        for (const attr of ["aria-label", "title"]) {
            const value = node.getAttribute(attr);
            if (value !== null && !names[kind].includes(bounded(value)))
                return false;
        }
        const linked = node.getAttribute("aria-labelledby");
        if (linked !== null) {
            const ids = linked.split(/\s+/u).filter(Boolean);
            if (ids.length !== 1)
                return false;
            const matches = document.querySelectorAll('#' + CSS.escape(ids[0]));
            if (matches.length !== 1 || !scope.contains(matches[0]) || !visible(matches[0]) || !names[kind].includes(display(matches[0])))
                return false;
        }
        return true;
    };
    const instructionDisabled = (node) => node.disabled || node.getAttribute("aria-disabled") === "true" || node.hasAttribute("data-disabled");
    let instructionGate = "not-observed";
    const instructionFail = (gate) => { instructionGate = gate; return null; };
    const instructionTrigger = () => {
        if (!instructionCurrent() || location.href.replace(/\/$/u, "") !== instructionRoute)
            return instructionFail("route-or-popup");
        const heads = shown(document, 'h1,[role="heading"][aria-level="1"]').filter(n => ["Personalization", "Kişiselleştirme"].includes(display(n)));
        if (heads.length !== 1)
            return instructionFail("parent-heading");
        const sub = shown(document, 'h2,[role="heading"][aria-level="2"]').filter(n => ["Özel talimatlar", "Custom instructions", "Custom Instructions"].includes(display(n)));
        if (sub.length !== 1)
            return instructionFail("section-heading");
        const section = sub[0].closest("section");
        if (!section || section.closest('nav,[role="navigation"],aside') || !visible(section))
            return instructionFail("section-owner");
        const buttons = shown(section, "button");
        if (buttons.length > 20)
            return instructionFail("section-button-budget");
        const chatgpt = buttons.filter(n => ["ChatGPT özel talimatlarını düzenle", "Edit ChatGPT custom instructions"].includes(n.getAttribute("aria-label") || ""));
        if (chatgpt.length !== 1)
            return instructionFail("edit-button-count");
        if (!instructionButton(chatgpt[0]) || instructionDisabled(chatgpt[0]))
            return instructionFail("edit-button-state");
        const button = chatgpt[0], entry = button.closest("[data-settings-search-entry]");
        if (!entry || !section.contains(entry) || !visible(entry) || shown(entry, "button").length !== 1)
            return instructionFail("edit-entry-owner");
        if (!instructionAction(button, "edit", entry))
            return instructionFail("edit-label");
        instructionGate = "trigger-verified";
        return button;
    };
    const instructionView = () => {
        if (!instructionCurrent())
            return instructionFail("route-or-popup");
        const heads = shown(document, 'h1,[role="heading"][aria-level="1"]');
        if (heads.length !== 1)
            return instructionFail("editor-heading-count");
        if (!["ChatGPT özel talimatları", "ChatGPT custom instructions", "ChatGPT Custom Instructions"].includes(display(heads[0])))
            return instructionFail("editor-heading-label");
        const main = heads[0].closest("main,[role=main]");
        if (!(main instanceof HTMLElement) || !visible(main) || main.getAttribute("aria-busy") === "true")
            return instructionFail("editor-main");
        const all = shown(main, 'textarea,input,select,[contenteditable],[role="textbox"],[role="combobox"]');
        if (all.length !== 4)
            return instructionFail(`field-count-${Math.min(all.length, 99)}`);
        if (all.some(n => !(n instanceof HTMLTextAreaElement)))
            return instructionFail("field-type");
        const fields = [];
        for (const spec of instructionFields) {
            const found = all.filter(n => n.name === spec.name);
            if (found.length !== 1)
                return instructionFail(`field-name-${spec.id}`);
            const field = found[0];
            if (field.form || field.disabled || field.readOnly || field.getAttribute("aria-busy") === "true")
                return instructionFail(`field-state-${spec.id}`);
            const aria = field.getAttribute("aria-label"), linked = field.getAttribute("aria-labelledby"), nativeLabels = Array.from(field.labels ?? []).filter(visible);
            let positive = false;
            if (aria !== null) {
                if (!spec.labels.includes(aria))
                    return instructionFail(`field-aria-${spec.id}`);
                positive = true;
            }
            if (linked !== null) {
                const ids = linked.split(/\s+/u).filter(Boolean);
                if (ids.length !== 1)
                    return instructionFail(`field-linked-${spec.id}`);
                const matches = document.querySelectorAll('#' + CSS.escape(ids[0]));
                if (matches.length !== 1 || !main.contains(matches[0]) || !visible(matches[0]) || !spec.labels.includes(display(matches[0])))
                    return instructionFail(`field-linked-${spec.id}`);
                positive = true;
            }
            if (nativeLabels.length) {
                if (nativeLabels.length !== 1 || !spec.labels.includes(display(nativeLabels[0])))
                    return instructionFail(`field-native-label-${spec.id}`);
                positive = true;
            }
            if (!positive)
                return instructionFail(`field-label-missing-${spec.id}`);
            fields.push(field);
        }
        if (new Set(fields).size !== 4)
            return instructionFail("field-duplicate");
        const buttons = shown(main, "button"), save = buttons.filter(n => instructionAction(n, "save", main)), cancel = buttons.filter(n => instructionAction(n, "cancel", main)), back = buttons.filter(n => instructionAction(n, "back", main));
        if (save.length !== 1 || cancel.length !== 1)
            return instructionFail(`action-count-${Math.min(buttons.length, 99)}-${save.length}-${cancel.length}-${back.length}`);
        if (!instructionButton(save[0]) || !instructionButton(cancel[0]) || instructionDisabled(cancel[0]))
            return instructionFail("action-state");
        // Exact replacement editor owns four editable fields, two actions
        // and at most one exact Back control (never dispatched here). A
        // different physical structure is not a safe Save.
        const extraButtons = buttons.filter(n => n !== save[0] && n !== cancel[0] && !back.includes(n));
        // The observed editor includes exactly one non-mutating Learn more
        // anchor for the public Custom Instructions FAQ. It is never exposed
        // as a native action, never clicked and never supplies an editor
        // label. Ignore only this precise link, not other navigation/actions.
        const knownHelp = (node) => {
            if (!(node instanceof HTMLAnchorElement) || node.href !== "https://help.openai.com/articles/8096356-chatgpt-custom-instructions-faq" || node.target !== "_blank" ||
                node.hasAttribute("download") || node.hasAttribute("role") || node.hasAttribute("aria-labelledby") || node.hasAttribute("aria-haspopup") || node.hasAttribute("aria-expanded") ||
                node.closest("form,button,[role=button]") || node.querySelector("button,a,input,select,textarea,[role=button],[role=link],[contenteditable]") ||
                Array.from(node.attributes).some(attr => /^on/iu.test(attr.name)))
                return false;
            const rel = node.rel.split(/\s+/u).filter(Boolean);
            if (rel.length !== 2 || !rel.includes("noopener") || !rel.includes("noreferrer"))
                return false;
            const names = ["Daha fazla bilgi", "Learn more"];
            if (!names.includes(display(node)))
                return false;
            return ["aria-label", "title"].every(attr => !node.hasAttribute(attr) || names.includes(node.getAttribute(attr) || ""));
        };
        const extraControls = shown(main, 'a[href],[role="button"],[role="switch"],[role="checkbox"]').filter(n => n !== save[0] && n !== cancel[0] && !back.includes(n));
        const help = extraControls.filter(knownHelp);
        if (help.length === 1)
            extraControls.splice(extraControls.indexOf(help[0]), 1);
        if (back.length > 1 || back.some(n => !instructionButton(n)) || extraButtons.length || extraControls.length)
            return instructionFail(`extra-action-${Math.min(back.length, 99)}-${Math.min(extraButtons.length, 99)}-${Math.min(extraControls.filter(n => n.matches('a[href]')).length, 99)}-${Math.min(extraControls.filter(n => !n.matches('a[href]')).length, 99)}`);
        const maxima = fields.map(field => field.maxLength > 0 ? Math.min(field.maxLength, 8192) : 8192);
        instructionGate = "editor-verified";
        return { main, fields, save: save[0], cancel: cancel[0], maxima };
    };
    const instructionValues = (fields) => Object.fromEntries(instructionFields.map((spec, i) => [spec.id, fields[i].value]));
    const sameInstructionValues = (a, b) => instructionFields.every(spec => a[spec.id] === b[spec.id]);
    if (input.operation.startsWith("instruction-")) {
        if (!instructionCurrent() || !input.editor)
            return refuse("instruction-gate-route-or-popup");
        if (input.operation === "instruction-open") {
            const trigger = instructionTrigger(), prior = state.last, row = prior?.rows.find(r => r.item.id === input.id);
            if (!trigger)
                return refuse(`instruction-gate-${instructionGate}`);
            if (input.id !== "custom-instructions" || !prior || prior.fingerprint !== input.fingerprint || prior.route !== route || prior.category !== "Personalization" || row?.node !== trigger || row.action !== "edit-instruction-view")
                return refuse("instruction-editor-stale");
            delete state.last;
            state.instructions = { token: input.editor, route, document: state.document, expires: Date.now() + 600_000, phase: "opening" };
            const lease = input.editor;
            setTimeout(() => { if (state.instructions?.token === lease)
                delete state.instructions; }, 600_000);
            trigger.click();
            return { status: "instruction-opened" };
        }
        const editor = state.instructions;
        if (!editor || editor.token !== input.editor || editor.route !== route || editor.document !== state.document || Date.now() >= editor.expires)
            return refuse("instruction-editor-stale");
        if (input.operation === "instruction-return") {
            if (!instructionTrigger())
                return waiting("instruction-return-unverified");
            if (editor.phase !== "cancelled" && editor.phase !== "saving")
                return refuse("instruction-editor-stale");
            delete state.instructions;
            return { status: "instruction-cancelled" };
        }
        const proof = instructionView();
        if (input.operation === "instruction-read") {
            if (!proof)
                return waiting(`instruction-gate-${instructionGate}`);
            if (editor.phase !== "opening" || !instructionDisabled(proof.save))
                return waiting("instruction-gate-clean-state");
            const values = instructionValues(proof.fields);
            if (instructionFields.some((spec, i) => values[spec.id].length > proof.maxima[i]))
                return refuse("instruction-editor-unverified");
            Object.assign(editor, { phase: "editing", baseline: values, main: proof.main, fields: proof.fields, save: proof.save, cancel: proof.cancel });
            return { status: "instruction-fields", fields: instructionFields.map((spec, i) => ({ id: spec.id, label: spec.label, value: values[spec.id], maxLength: proof.maxima[i] })) };
        }
        if (input.operation === "instruction-verify") {
            if ((editor.phase !== "saving" && editor.phase !== "verifying") || !editor.expected)
                return refuse("instruction-editor-stale");
            // Some providers close the replacement view after Save. Re-open
            // this exact editor once only for readback, never repeat Save.
            if (!proof && editor.phase === "saving") {
                const trigger = instructionTrigger();
                if (trigger) {
                    editor.phase = "verifying";
                    trigger.click();
                }
                return waiting("instruction-save-unconfirmed");
            }
            if (!proof || !instructionDisabled(proof.save) || !sameInstructionValues(instructionValues(proof.fields), editor.expected))
                return waiting("instruction-save-unconfirmed");
            return { status: "instruction-verified" };
        }
        if (input.operation === "instruction-finish") {
            if ((editor.phase !== "saving" && editor.phase !== "verifying") || !editor.expected || !proof || !instructionDisabled(proof.save) || !sameInstructionValues(instructionValues(proof.fields), editor.expected))
                return refuse("instruction-save-unconfirmed");
            // After exact readback, Cancel exits the clean editor only; it must
            // never be used to discard a dirty or unverified provider draft.
            editor.phase = "cancelled";
            delete editor.expected;
            proof.cancel.click();
            return { status: "instruction-cancelled" };
        }
        if (!proof || editor.phase !== "editing" || !editor.baseline || editor.main !== proof.main || editor.save !== proof.save || editor.cancel !== proof.cancel || !editor.fields?.every((n, i) => n === proof.fields[i]))
            return refuse("instruction-editor-stale");
        if (input.operation === "instruction-cancel") {
            if (!sameInstructionValues(instructionValues(proof.fields), editor.baseline) || !instructionDisabled(proof.save))
                return refuse("instruction-editor-dirty");
            editor.phase = "cancelled";
            delete editor.baseline;
            proof.cancel.click();
            return { status: "instruction-cancelled" };
        }
        if (input.operation !== "instruction-save" || !input.fields || typeof input.fields !== "object" || Object.keys(input.fields).length !== 4 ||
            instructionFields.some((spec, i) => typeof input.fields?.[spec.id] !== "string" || input.fields[spec.id].length > proof.maxima[i]) ||
            !sameInstructionValues(instructionValues(proof.fields), editor.baseline) || sameInstructionValues(input.fields, editor.baseline) || !instructionDisabled(proof.save))
            return refuse("instruction-save-unverified");
        const expected = { ...input.fields }, working = { ...editor.baseline };
        editor.phase = "saving";
        editor.expected = expected;
        delete editor.baseline;
        const lease = editor.token;
        setTimeout(() => { if (state.instructions?.token === lease)
            delete state.instructions; }, 10_000);
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
        if (!setter)
            return refuse("instruction-save-unverified");
        for (const [index, spec] of instructionFields.entries()) {
            if (working[spec.id] === expected[spec.id])
                continue;
            const fresh = instructionView();
            if (!fresh || fresh.main !== proof.main || fresh.save !== proof.save || fresh.cancel !== proof.cancel || !fresh.fields.every((n, i) => n === proof.fields[i]) || !sameInstructionValues(instructionValues(fresh.fields), working))
                return refuse("instruction-save-unconfirmed");
            const field = fresh.fields[index];
            setter.call(field, expected[spec.id]);
            working[spec.id] = expected[spec.id];
            field.dispatchEvent(new Event("input", { bubbles: true }));
            const afterInput = instructionView();
            if (!afterInput || afterInput.main !== proof.main || afterInput.save !== proof.save || afterInput.cancel !== proof.cancel || !afterInput.fields.every((n, i) => n === proof.fields[i]) || afterInput.fields[index] !== field || !sameInstructionValues(instructionValues(afterInput.fields), working))
                return refuse("instruction-save-unconfirmed");
            field.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const fresh = instructionView();
        if (!fresh || fresh.main !== proof.main || fresh.save !== proof.save || fresh.cancel !== proof.cancel || !fresh.fields.every((n, i) => n === proof.fields[i]) || !sameInstructionValues(instructionValues(fresh.fields), expected) || instructionDisabled(fresh.save))
            return refuse("instruction-save-unconfirmed");
        fresh.save.click();
        return { status: "instruction-saved" };
    }
    const dictionaryRoute = "https://chatgpt.com/settings/voice";
    const dictionaryTrigger = () => {
        if (route !== dictionaryRoute || livePopups().length)
            return null;
        const heads = shown(document, 'h1,[role="heading"][aria-level="1"]').filter(n => ["Voice", "Ses"].includes(display(n)));
        const entries = document.querySelectorAll('#voice-account-dictionary[data-settings-search-entry]');
        const entry = entries[0];
        if (heads.length !== 1 || entries.length !== 1 || !(entry instanceof HTMLElement) || !visible(entry) || !heads[0].closest("main,[role=main]")?.contains(entry) || entry.closest('nav,aside,[role="navigation"]'))
            return null;
        const labels = shown(entry, 'div,span,label').filter(n => !Array.from(n.children).some(visible) && ["Sesli iletişim sözlüğü", "Voice dictionary"].includes(display(n)));
        const buttons = shown(entry, "button");
        const button = buttons[0];
        if (labels.length !== 1 || buttons.length !== 1 || !(button instanceof HTMLButtonElement) || button.type !== "button" || button.form || button.disabled || !localAction(button) ||
            !["Yönet", "Manage"].includes(display(button)) || button.getAttribute("aria-disabled") === "true" || button.hasAttribute("data-disabled") ||
            !["dialog", "true"].includes(button.getAttribute("aria-haspopup") || "") || button.getAttribute("aria-expanded") !== "false" ||
            button.hasAttribute("aria-labelledby") || button.hasAttribute("title") || button.hasAttribute("aria-label") && !["Yönet", "Manage"].includes(button.getAttribute("aria-label") || ""))
            return null;
        return button;
    };
    const dictionaryProof = () => {
        if (route !== dictionaryRoute || location.href !== dictionaryRoute)
            return null;
        const dialogs = livePopups(), dialog = dialogs[0];
        if (dialogs.length !== 1 || !(dialog instanceof HTMLElement) || dialog.getAttribute("role") !== "dialog" || dialog.getAttribute("aria-modal") !== "true" || dialog.hasAttribute("aria-label"))
            return null;
        const ids = (dialog.getAttribute("aria-labelledby") || "").split(/\s+/u).filter(Boolean), label = ids.length === 1 ? document.getElementById(ids[0]) : null;
        if (!label || !dialog.contains(label) || document.querySelectorAll('#' + CSS.escape(ids[0])).length !== 1 || !["Sesli iletişim sözlüğü", "Voice dictionary"].includes(display(label)))
            return null;
        const forms = shown(dialog, "form"), form = forms[0];
        if (forms.length !== 1 || !(form instanceof HTMLFormElement) || !exactSettingsDialogForm(form, dictionaryRoute) || document.querySelector("base[target]") || form.getAttribute("aria-busy") === "true" || form.children.length !== 2)
            return null;
        const section = form.children[1];
        if (!(section instanceof HTMLDivElement) || section.children.length !== 5)
            return null;
        const addLabel = section.children[0], addRow = section.children[1], countRow = section.children[2], search = section.children[3], list = section.children[4];
        if (!(addLabel instanceof HTMLLabelElement) || !["Kelime ekle", "Add a word", "Add word"].includes(display(addLabel)) || !(addRow instanceof HTMLDivElement) || addRow.children.length !== 2 ||
            !(search instanceof HTMLInputElement) || search.type !== "text" || !["Kelime ara", "Search words"].includes(search.getAttribute("aria-label") || "") || search.value !== "" || search.form !== form ||
            !(list instanceof HTMLElement) || !visible(list) || !list.classList.contains("rounded-2xl") || !list.classList.contains("overflow-hidden") || !list.classList.contains("border-default"))
            return null;
        const field = addRow.children[0], submit = addRow.children[1];
        if (!(field instanceof HTMLInputElement) || field.type !== "text" || field.form !== form || field.disabled || field.readOnly || field.getAttribute("aria-busy") === "true" || field.getAttribute("aria-disabled") === "true" || !visible(field) ||
            !["Söylendiğinde ChatGPT'nin tanıması gereken kelime", "Word ChatGPT should recognize when spoken"].includes(field.getAttribute("placeholder") || "") ||
            field.hasAttribute("aria-label") || field.hasAttribute("aria-labelledby") || field.hasAttribute("title") || !(submit instanceof HTMLButtonElement) || submit.type !== "submit" || submit.form !== form ||
            !visible(submit) || submit.getAttribute("aria-busy") === "true" || !["Ekle", "Add"].includes(display(submit)) || submit.hasAttribute("aria-label") || submit.hasAttribute("aria-labelledby") || submit.hasAttribute("title") ||
            ["formaction", "formtarget", "formmethod", "formenctype", "formnovalidate"].some(attr => submit.hasAttribute(attr)) || form.querySelectorAll('button[type="submit"]').length !== 1 || form.querySelectorAll("input").length !== 2)
            return null;
        const count = /^(?:Kelimeler|Words) (\d{1,3})\/100$/u.exec(display(countRow));
        if (!count || Number(count[1]) > 100)
            return null;
        const closes = Array.from(dialog.children).filter((n) => n instanceof HTMLButtonElement && n.type === "button" && !n.form && !n.disabled && visible(n) && localAction(n) &&
            !n.hasAttribute("aria-label") && !n.hasAttribute("aria-labelledby") && !n.hasAttribute("title") && n.children.length === 2 && n.children[0].matches('svg[aria-hidden="true"]') && n.children[1].matches("span.sr-only") &&
            ["İletişim kutusunu kapat", "Close dialog"].includes(normalize(n.children[1].textContent || "")));
        if (closes.length !== 1)
            return null;
        return { dialog, form, field, submit, close: closes[0], list, count: Number(count[1]) };
    };
    const dictionaryWord = (value) => typeof value === "string" && value === value.trim() && value.length > 0 && value.length <= 100 && !/[\u0000-\u001f\u007f]/u.test(value);
    const dictionaryContains = (list, word) => {
        // Compare only the explicitly entered word, never project existing
        // dictionary entries or include them in receipts and fingerprints.
        const nodes = list.querySelectorAll("div,span,p,li");
        if (nodes.length > 1000)
            return false;
        return Array.from(nodes).filter(n => visible(n) && !Array.from(n.children).some(visible) && normalize(n.innerText || "") === word).length === 1;
    };
    if (input.operation.startsWith("dictionary-")) {
        if (route !== dictionaryRoute || !input.editor)
            return refuse("dictionary-owner-unverified");
        if (input.operation === "dictionary-open") {
            const trigger = dictionaryTrigger(), prior = state.last, row = prior?.rows.find(r => r.item.id === input.id);
            if (!trigger || input.id !== "voice-dictionary-add" || !prior || prior.fingerprint !== input.fingerprint || prior.route !== route || prior.category !== "Voice" || row?.action !== "dictionary-open" || row.node !== trigger)
                return refuse("dictionary-editor-stale");
            delete state.last;
            state.dictionary = { token: input.editor, route, document: state.document, expires: Date.now() + 120_000, phase: "opening", trigger };
            const token = input.editor;
            setTimeout(() => { if (state.dictionary?.token === token)
                delete state.dictionary; }, 120_000);
            trigger.click();
            return { status: "dictionary-opened" };
        }
        const grant = state.dictionary;
        if (!grant || grant.token !== input.editor || grant.route !== route || grant.document !== state.document || Date.now() >= grant.expires)
            return refuse("dictionary-editor-stale");
        if (input.operation === "dictionary-return") {
            if (grant.phase !== "closed" || livePopups().length || !dictionaryTrigger())
                return waiting("dictionary-close-unconfirmed");
            delete state.dictionary;
            return { status: "dictionary-closed" };
        }
        const proof = dictionaryProof();
        if (!proof)
            return waiting("dictionary-editor-unverified");
        if (input.operation === "dictionary-read") {
            if (grant.phase !== "opening" || proof.count >= 100 || proof.field.value !== "" || !proof.submit.disabled)
                return refuse("dictionary-editor-unverified");
            grant.phase = "editing";
            grant.dialog = proof.dialog;
            grant.form = proof.form;
            grant.field = proof.field;
            grant.submit = proof.submit;
            grant.close = proof.close;
            grant.list = proof.list;
            grant.before = proof.count;
            return { status: "dictionary-editor" };
        }
        const owned = () => proof.dialog === grant.dialog && proof.form === grant.form && proof.field === grant.field && proof.submit === grant.submit && proof.close === grant.close && proof.list === grant.list;
        if (input.operation === "dictionary-verify") {
            if (grant.phase !== "saved" || !grant.expected || grant.before === undefined || proof.count !== grant.before + 1 || proof.field.value !== "" || !dictionaryContains(proof.list, grant.expected))
                return waiting("dictionary-value-unconfirmed");
            return { status: "dictionary-verified" };
        }
        if (input.operation === "dictionary-close") {
            if (Date.now() >= input.expiresAt || Date.now() >= grant.expires || grant.phase !== "editing" && grant.phase !== "saved" || grant.phase === "editing" && (!owned() || proof.field.value !== "" || proof.count !== grant.before || !proof.submit.disabled) || grant.phase === "saved" && (!grant.expected || grant.before === undefined || proof.count !== grant.before + 1 || !dictionaryContains(proof.list, grant.expected)))
                return refuse("dictionary-editor-stale");
            grant.phase = "closed";
            proof.close.click();
            return { status: "dictionary-closed" };
        }
        if (input.operation !== "dictionary-save" || grant.phase !== "editing" || !owned() || proof.count !== grant.before || proof.field.value !== "" || !proof.submit.disabled || !dictionaryWord(input.text) || dictionaryContains(proof.list, input.text))
            return refuse("dictionary-editor-stale");
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        if (!setter)
            return refuse("dictionary-editor-unverified");
        setter.call(proof.field, input.text);
        proof.field.dispatchEvent(new Event("input", { bubbles: true }));
        const fresh = dictionaryProof();
        if (Date.now() >= input.expiresAt || Date.now() >= grant.expires || !fresh || location.href !== dictionaryRoute || !exactSettingsDialogForm(fresh.form, dictionaryRoute) || document.querySelector("base[target]") || fresh.dialog !== proof.dialog || fresh.form !== proof.form || fresh.field !== proof.field || fresh.submit !== proof.submit || fresh.list !== proof.list || fresh.count !== grant.before || fresh.field.value !== input.text || fresh.submit.disabled || fresh.submit.getAttribute("aria-disabled") === "true")
            return refuse("dictionary-save-unconfirmed");
        grant.phase = "saved";
        grant.expected = input.text;
        fresh.submit.click();
        return { status: "dictionary-saved" };
    }
    const activePopups = livePopups();
    const popupFor = (node) => {
        const activePopups = livePopups();
        const expanded = node.getAttribute("aria-expanded"), kind = node.getAttribute("aria-haspopup"), id = node.id;
        const ids = (value) => (value || "").split(/\s+/u).filter(Boolean);
        const exactId = (value) => Boolean(value && value.length <= 160 && document.querySelectorAll('#' + CSS.escape(value)).length === 1);
        const controlled = ids(node.getAttribute("aria-controls")).concat(ids(node.getAttribute("aria-owns"))).filter(exactId);
        // A provider popup can identify the trigger via aria-labelledby rather
        // than aria-controls. It must still uniquely point at this exact live
        // trigger; a sole unowned popup is not enough.
        const linked = activePopups.filter(p => controlled.includes(p.id) || exactId(id) && ids(p.getAttribute("aria-labelledby")).includes(id));
        const candidates = linked.filter(p => p instanceof HTMLElement && (p.matches('[role="listbox"],[role="menu"]') || kind === "dialog" && p.matches('[role="dialog"]')) && activePopups.every(x => x === p || p.contains(x) && !x.matches('[role="alertdialog"],[role="dialog"]')));
        if (candidates.length !== 1)
            return null;
        const popup = candidates[0];
        if (expanded !== "true" && !(expanded === null && ["dialog", "menu", "listbox", "true"].includes(kind || "")))
            return null;
        return popup;
    };
    const validChord = (value) => {
        if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 6)
            return false;
        const c = value;
        return typeof c.key === "string" && typeof c.code === "string" && c.key.length <= 20 && c.code.length <= 24 &&
            [c.altKey, c.ctrlKey, c.metaKey, c.shiftKey].every(v => typeof v === "boolean") &&
            (/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(c.key) || c.key === " " || /^(?:ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Backspace|Delete|Enter|Escape|Tab|Home|End|PageUp|PageDown|Insert|F(?:[1-9]|1[0-9]|2[0-4]))$/u.test(c.key)) &&
            /^(?:Key[A-Z]|Digit[0-9]|Numpad[0-9]|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Backspace|Delete|Enter|Escape|Tab|Home|End|PageUp|PageDown|Insert|Space|F(?:[1-9]|1[0-9]|2[0-4])|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Backquote|Comma|Period|Slash|IntlBackslash|IntlRo|IntlYen|NumpadAdd|NumpadSubtract|NumpadMultiply|NumpadDivide|NumpadDecimal|NumpadEnter)$/u.test(c.code);
    };
    const shortcutMatches = (keys, chord) => {
        // Only compare actual visible kbd labels with the captured user chord.
        // No shortcut defaults, guessed key combinations or inferred changes.
        const modAliases = { "⌘": "meta", "cmd": "meta", "command": "meta", "meta": "meta", "win": "meta", "windows": "meta", "super": "meta", "⌃": "ctrl", "ctrl": "ctrl", "control": "ctrl", "⌥": "alt", "alt": "alt", "option": "alt", "⇧": "shift", "shift": "shift" };
        const keyAliases = { "esc": "escape", "del": "delete", "return": "enter", "↵": "enter", "⏎": "enter", "space": " ", "spacebar": " ", "↑": "arrowup", "↓": "arrowdown", "←": "arrowleft", "→": "arrowright", "←delete": "backspace", "⌫": "backspace", "⌦": "delete" };
        const actualMods = [], actualKeys = [];
        for (const key of keys) {
            const raw = normalize(key).toLowerCase();
            const parts = raw === "+" ? ["+"] : raw.split(/\s*\+\s*/u);
            for (let part of parts) {
                part = part.trim();
                while (/^[⌘⌃⌥⇧]/u.test(part)) {
                    actualMods.push(modAliases[part[0]]);
                    part = part.slice(1);
                }
                if (!part)
                    continue;
                if (modAliases[part])
                    actualMods.push(modAliases[part]);
                else
                    actualKeys.push(keyAliases[part] ?? part);
            }
        }
        const expectedMods = [...(chord.metaKey ? ["meta"] : []), ...(chord.ctrlKey ? ["ctrl"] : []), ...(chord.altKey ? ["alt"] : []), ...(chord.shiftKey ? ["shift"] : [])];
        const expectedKey = keyAliases[chord.key.toLowerCase()] ?? chord.key.toLowerCase();
        return actualKeys.length === 1 && actualKeys[0] === expectedKey && actualMods.length === expectedMods.length && new Set(actualMods).size === actualMods.length && expectedMods.every(mod => actualMods.includes(mod));
    };
    const voiceShortcutEvidence = () => {
        if (route !== "https://chatgpt.com/settings/voice")
            return null;
        const headings = shown(document, 'h1,[role="heading"][aria-level="1"]').filter(n => ["Voice", "Ses"].includes(display(n)));
        const entries = document.querySelectorAll('#voice-composer-dictation-shortcut[data-settings-search-entry]');
        const entry = entries[0];
        if (headings.length !== 1 || entries.length !== 1 || !(entry instanceof HTMLElement) || !visible(entry) || entry.closest('nav,[role="navigation"],aside') || !headings[0].closest("main,[role=main]")?.contains(entry))
            return null;
        const names = ["ChatGPT'de dikte et", "Dictate in ChatGPT"];
        const leaves = Array.from(entry.querySelectorAll('div,span,label')).filter(n => visible(n) && !Array.from(n.children).some(visible) && names.includes(display(n)));
        if (leaves.length !== 1)
            return null;
        const name = display(leaves[0]);
        const buttons = shown(entry, 'button[aria-haspopup="menu"]');
        const trigger = buttons.length === 1 && buttons[0] instanceof HTMLButtonElement ? buttons[0] : null;
        let key = "";
        if (trigger) {
            key = bounded(display(trigger), 32);
            const valid = Boolean(key && /^[\p{L}\p{N}\p{P}\p{S} ]{1,32}$/u.test(key) && trigger.type === "button" && !trigger.form && !trigger.disabled && localAction(trigger) &&
                trigger.getAttribute("aria-disabled") !== "true" && !trigger.hasAttribute("data-disabled") &&
                [`Uygulama içi dikte kısayolunu değiştir; şu anda ${key}`, `Change in-app dictation shortcut; currently ${key}`, `Change the in-app dictation shortcut; currently ${key}`].includes(trigger.getAttribute("aria-label") || "") &&
                !trigger.hasAttribute("title") && !trigger.hasAttribute("aria-labelledby"));
            if (!valid)
                return null;
        }
        const captures = shown(entry, 'input[data-codex-shortcut-capture]').filter((n) => n instanceof HTMLInputElement && n.type === "text" && n.readOnly && !n.disabled && !n.form && n.getAttribute("aria-disabled") !== "true" &&
            [`${name} için kısayol kaydı`, `Record shortcut for ${name}`, `Shortcut recording for ${name}`].includes(n.getAttribute("aria-label") || "") && !n.closest('a,[role="link"],form'));
        const cancels = shown(entry, "button").filter((n) => n instanceof HTMLButtonElement && n.type === "button" && !n.form && !n.disabled && localAction(n) && ["Cancel", "İptal"].includes(display(n)) &&
            !n.hasAttribute("aria-label") && !n.hasAttribute("aria-labelledby") && !n.hasAttribute("title"));
        const editor = !trigger && captures.length === 1 && cancels.length === 1 && shown(entry, 'button,[role="button"]').length === 1 && shown(entry, 'input,textarea,select,[contenteditable],[role="textbox"]').length === 1 && document.querySelectorAll('input[data-codex-shortcut-capture]').length === 1;
        return { entry, trigger, key, capture: editor ? captures[0] : null, cancel: editor ? cancels[0] : null };
    };
    // Only the already authorized human shortcut editor may open the exact
    // dictation shortcut menu. The Record action opens a keyboard capture,
    // not audio recording; it is additionally bound to that exact menu.
    if (route === "https://chatgpt.com/settings/voice" && input.operation.startsWith("shortcut-")) {
        if (!input.shortcut)
            return refuse("shortcut-unverified");
        const proof = voiceShortcutEvidence(), grant = state.shortcut;
        if (!proof)
            return waiting("voice-shortcut-owner-unverified");
        if (input.operation === "shortcut-open") {
            const prior = state.last, row = prior?.rows.find(r => r.item.id === input.id);
            if (activePopups.length || !prior || prior.fingerprint !== input.fingerprint || prior.route !== route || prior.category !== "Voice" || input.id !== "voice-dictation-shortcut" || row?.action !== "shortcut-open" || row.node !== proof.trigger || row.item.detail !== proof.key || !proof.trigger || proof.trigger.getAttribute("aria-expanded") !== "false")
                return refuse("shortcut-stale");
            delete state.last;
            state.shortcut = { token: input.shortcut, route, document: state.document, expires: Date.now() + 120_000, rowId: proof.entry.id, label: "Dictation shortcut", oldKeys: [proof.key], phase: "opening", row: proof.entry, trigger: proof.trigger };
            const lease = input.shortcut;
            setTimeout(() => { if (state.shortcut?.token === lease)
                delete state.shortcut; }, 120_000);
            proof.trigger.click();
            return { status: "shortcut-opened" };
        }
        if (!grant || grant.token !== input.shortcut || grant.route !== route || grant.document !== state.document || grant.row !== proof.entry || Date.now() >= grant.expires)
            return refuse("shortcut-stale");
        if (input.operation === "shortcut-read" && grant.phase === "opening" && !grant.recordDispatched) {
            if (!grant.trigger || proof.trigger !== grant.trigger || proof.key !== grant.oldKeys[0])
                return refuse("voice-shortcut-trigger-changed");
            const menu = popupFor(grant.trigger);
            if (!menu || !menu.matches('[role="menu"]'))
                return waiting("voice-shortcut-menu-unverified");
            const options = shown(menu, '[role="menuitemradio"],[role="menuitem"],[role="option"],[role="menuitemcheckbox"],button');
            const current = options.filter(n => n.getAttribute("role") === "menuitemradio" && n.getAttribute("aria-checked") === "true" && display(n) === proof.key);
            const record = options.filter(n => n instanceof HTMLElement && n.getAttribute("role") === "menuitem" && ["Bir kısayol kaydet…", "Record a shortcut…", "Record a shortcut..."].includes(display(n)) &&
                !n.hasAttribute("aria-label") && !n.hasAttribute("aria-labelledby") && !n.hasAttribute("title") && n.getAttribute("aria-disabled") !== "true" && !n.hasAttribute("data-disabled") && localAction(n));
            if (options.length !== 2 || current.length !== 1 || record.length !== 1)
                return refuse("voice-shortcut-menu-unverified");
            grant.recordDispatched = true;
            record[0].click();
            return waiting("voice-shortcut-capture-opening");
        }
        if (activePopups.length)
            return waiting("voice-shortcut-popup-unclosed");
        if (input.operation === "shortcut-read") {
            if (grant.phase !== "opening" || !grant.recordDispatched || !proof.capture || !proof.cancel || document.activeElement !== proof.capture)
                return waiting("shortcut-editor-unverified");
            grant.phase = "editing";
            grant.input = proof.capture;
            grant.cancel = proof.cancel;
            return { status: "shortcut-editor", label: grant.label, current: grant.oldKeys[0] };
        }
        if (input.operation === "shortcut-verify") {
            if (grant.phase !== "applied" || !grant.expected || proof.capture || !proof.trigger || !shortcutMatches([proof.key], grant.expected))
                return waiting("shortcut-change-unconfirmed");
            delete state.shortcut;
            return { status: "shortcut-verified" };
        }
        if (input.operation === "shortcut-return") {
            if (grant.phase !== "cancelled" || proof.capture || !proof.trigger || proof.key !== grant.oldKeys[0])
                return waiting("shortcut-cancel-unconfirmed");
            delete state.shortcut;
            return { status: "shortcut-cancelled" };
        }
        if (grant.phase !== "editing" || !proof.capture || proof.capture !== grant.input || proof.cancel !== grant.cancel || document.activeElement !== proof.capture)
            return refuse("shortcut-editor-stale");
        if (input.operation === "shortcut-cancel") {
            grant.phase = "cancelled";
            proof.cancel.click();
            return { status: "shortcut-cancelled" };
        }
        if (input.operation !== "shortcut-apply" || !validChord(input.chord) || shortcutMatches(grant.oldKeys, input.chord))
            return refuse("shortcut-chord-unverified");
        grant.phase = "applied";
        grant.expected = input.chord;
        proof.capture.dispatchEvent(new KeyboardEvent("keydown", { ...input.chord, bubbles: true, cancelable: true }));
        return { status: "shortcut-applied" };
    }
    const recordedDrop = state.drop && state.drop.route === route && state.drop.heading.isConnected ? state.drop : null;
    const drop = recordedDrop?.node.isConnected ? recordedDrop : null;
    const popup = drop ? popupFor(drop.node) : null;
    const popupOwnerDiagnostic = recordedDrop ? `popup-owner:active=${Math.min(activePopups.length, 99)};trigger=${drop ? 1 : 0};controls=${recordedDrop.node.hasAttribute("aria-controls") ? 1 : 0};owns=${recordedDrop.node.hasAttribute("aria-owns") ? 1 : 0};expanded=${recordedDrop.node.getAttribute("aria-expanded") === "true" ? 1 : recordedDrop.node.getAttribute("aria-expanded") === "false" ? 0 : -1};dispatch=${recordedDrop.dispatch}` : "popup-owner:none";
    if (activePopups.length && !popup)
        return refuse(`unowned-popup:${popupOwnerDiagnostic}`);
    if (drop && popup)
        drop.opened = true;
    if (drop && !popup && drop.opened)
        delete state.drop;
    const navCandidates = shown(document, 'button,[role="button"],a[href]').filter(n => categoryIndex(label(n)) >= 0);
    const navIndices = new Map(navCandidates.map(node => [node, categoryIndex(label(node))]));
    // Genuine category anchors already identify their exact same-origin
    // settings route. Admit only self-navigation; reject downloads, external
    // destinations, fragments, query parameters and nested actionable nodes.
    // No route is inferred from a category label.
    const categoryDestination = (node) => {
        if (!(node instanceof HTMLAnchorElement))
            return null;
        if (!node.hasAttribute("href") || node.hasAttribute("download") || node.target && node.target !== "_self" ||
            node.closest('form,[role="link"] [href]') || node.querySelector('button,a,input,textarea,select,[role="button"],[role="link"],[contenteditable]'))
            return null;
        try {
            const u = new URL(node.href);
            return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash &&
                /^\/settings(?:\/[a-z0-9-]+)?\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
        }
        catch {
            return null;
        }
    };
    // Category navigation is already owned by the uniquely verified settings
    // cluster. Unlike a preference mutation, its control may have an
    // interactive wrapper or a SPA-only anchor. Keep the established single
    // semantic click unless a canonical direct destination is proven. Fence
    // external/download links and form submission at observation and dispatch.
    const safeCategoryClick = (node) => {
        if (!(node instanceof HTMLButtonElement || node instanceof HTMLAnchorElement && node.hasAttribute("href") ||
            node.matches('div[role="button"],span[role="button"],li[role="button"]')))
            return false;
        if (node.closest('input,select,textarea,label,summary,area,form,[form]') ||
            node.querySelector('input,select,textarea,label,summary,area,form,[form]'))
            return false;
        if (node.closest('[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') ||
            node.querySelector('[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]'))
            return false;
        if (node instanceof HTMLButtonElement && node.form && node.type !== "button" || node.closest("form") && !(node instanceof HTMLButtonElement && node.type === "button"))
            return false;
        const anchors = new Set(Array.from(node.querySelectorAll('a[href]')));
        const ancestor = node.closest('a[href]');
        if (ancestor instanceof HTMLAnchorElement)
            anchors.add(ancestor);
        if (node instanceof HTMLAnchorElement)
            anchors.add(node);
        if (anchors.size > 8)
            return false;
        for (const anchor of anchors) {
            if (!anchor.hasAttribute("href") || anchor.hasAttribute("download") || anchor.target && anchor.target !== "_self")
                return false;
            try {
                const u = new URL(anchor.href);
                if (u.origin !== "https://chatgpt.com" || u.username || u.password ||
                    !/^\/settings(?:\/[a-z0-9-]+)?\/?$/u.test(u.pathname))
                    return false;
            }
            catch {
                return false;
            }
        }
        return true;
    };
    const headingCategory = (node) => route === "https://chatgpt.com/settings/pets" && ["Choose your pet", "Maskotunu seç"].includes(display(node)) ? categoryIndex("Pets") : categoryIndex(display(node));
    const headings = shown(document, 'h1,[role="heading"][aria-level="1"]').filter(n => headingCategory(n) >= 0);
    if (!popup && headings.length === 0) {
        // Some routes do not expose a recognized section H1. Do not read their
        // page content or guess a heading. One exact canonical current-route
        // anchor in the uniquely verified semantic category cluster proves
        // read-only navigation even if the provider omits its selected marker.
        // An explicit contradictory selected marker still forbids admission.
        const roots = shown(document, 'nav,[role="navigation"],aside').filter((node) => node instanceof HTMLElement);
        if (roots.length > 40 || navCandidates.length > 160)
            return waiting("section-heading-unverified");
        const candidates = roots.map(root => {
            const inside = navCandidates.filter(node => root.contains(node));
            const unique = categories.map((_, idx) => inside.filter(node => navIndices.get(node) === idx)).filter(nodes => nodes.length === 1).map(nodes => nodes[0]);
            return { root, unique };
        }).filter(entry => entry.unique.length >= 5);
        const maximal = candidates.filter(entry => !candidates.some(other => other !== entry && other.unique.length > entry.unique.length && other.root.contains(entry.root)));
        const minimal = maximal.filter(entry => !maximal.some(other => other !== entry && entry.root.contains(other.root) && other.unique.length === entry.unique.length));
        if (minimal.length !== 1)
            return waiting("section-heading-unverified");
        const cluster = minimal[0];
        const anchors = cluster.root.querySelectorAll('a[href]'), markers = cluster.root.querySelectorAll('[aria-current],[aria-selected]');
        if (anchors.length > 160 || markers.length > 160)
            return waiting("section-heading-unverified");
        const matching = Array.from(anchors).filter(node => node instanceof HTMLAnchorElement && visible(node) && categoryDestination(node) === route);
        if (matching.length !== 1 || !(matching[0] instanceof HTMLAnchorElement) || !cluster.unique.includes(matching[0]) ||
            !safeCategoryClick(matching[0]))
            return waiting("section-heading-unverified");
        const currentAnchor = matching[0];
        // A selected marker is optional, not inferior evidence of ownership.
        // But any positive selection on another visible element, multiple
        // selected nodes, or an explicit negative state on this exact anchor
        // contradicts the current-route proof and remains unverified.
        const selected = Array.from(markers).filter(node => visible(node) && (Boolean(node.getAttribute("aria-current") && node.getAttribute("aria-current") !== "false") || node.getAttribute("aria-selected") === "true"));
        if (selected.length > 1 || selected.some(node => node !== currentAnchor) ||
            currentAnchor.getAttribute("aria-current") === "false" || currentAnchor.getAttribute("aria-selected") === "false")
            return waiting("section-heading-unverified");
        const currentIndex = categoryIndex(label(currentAnchor)), currentCategory = categories[currentIndex]?.[0];
        if (!currentCategory)
            return waiting("section-heading-unverified");
        const fallbackRows = cluster.unique.map(node => {
            const name = label(node), idx = categoryIndex(name), destination = categoryDestination(node), safe = safeCategoryClick(node);
            return { node, action: "navigate", value: categories[idx][0], ...(destination ? { destination } : {}), item: { id: `category:${idx}`, label: name, selected: idx === currentIndex,
                    disabled: node.hasAttribute("disabled") || node.getAttribute("aria-disabled") === "true" || node.hasAttribute("data-disabled") || !safe, kind: "submenu" } };
        });
        if (input.mode === "section")
            fallbackRows.push({ node: null, action: "back", item: { id: "back", label: "Back to settings", kind: "submenu" } }, { node: null, action: "unavailable", item: { id: "section-unavailable", label: "Section contents unavailable", disabled: true, kind: "dialog" } });
        const fingerprint = JSON.stringify([state.document, route, input.mode, currentCategory, "catalogue-only", fallbackRows.map(r => [r.item, r.value, r.destination])]);
        const view = { route, document: state.document, category: currentCategory, title: input.mode === "categories" ? "Settings" : label(currentAnchor), fingerprint,
            items: fallbackRows.map(row => row.item), popup: false, partial: input.mode === "section", popupPage: null, popupDiagnostic: "section-heading-unverified",
            navigation: fallbackRows.filter(row => row.action === "navigate" && !row.item.disabled).map(row => ({ id: row.item.id, label: row.item.label, category: row.value, ...(row.destination ? { destination: row.destination } : {}) })) };
        if (input.operation === "read") {
            state.last = { fingerprint, rows: fallbackRows, mode: input.mode, route, category: currentCategory };
            return { status: "ready", view };
        }
        if (input.operation !== "choose")
            return refuse("section-content-unavailable");
        const previousView = state.last, previous = previousView?.rows.find(row => row.item.id === input.id), row = fallbackRows.find(row => row.item.id === input.id);
        if (!previousView || previousView.fingerprint !== input.fingerprint || previousView.mode !== input.mode || previousView.route !== route || previousView.category !== currentCategory ||
            !previous || !row || previous.item.disabled || row.item.disabled || previous.action !== row.action || previous.item.label !== row.item.label || previous.value !== row.value || previous.destination !== row.destination)
            return refuse("menu-evidence-changed");
        delete state.last;
        if (row.action === "back" && input.mode === "section")
            return { status: "dispatched", action: "back" };
        const node = row.node;
        if (row.action !== "navigate" || !node || !visible(node))
            return refuse("category-target-unavailable");
        if (row.value === currentCategory)
            return { status: "dispatched", action: "navigate", category: currentCategory, ...(row.destination ? { destination: row.destination } : {}) };
        if (!safeCategoryClick(node))
            return refuse("category-target-unavailable");
        if (row.destination) {
            if (categoryDestination(node) !== row.destination)
                return refuse("category-destination-changed");
            location.assign(row.destination);
            return { status: "dispatched", action: "navigate", category: row.value, destination: row.destination };
        }
        node.click();
        return { status: "dispatched", action: "navigate", category: row.value };
    }
    if (!popup && headings.length !== 1)
        return waiting("section-heading-unverified");
    const heading = popup && drop ? drop.heading : headings[0];
    const sectionIndex = headingCategory(heading);
    const category = categories[sectionIndex]?.[0] ?? null;
    if (!category || popup && drop?.category !== category)
        return waiting("section-identity-unverified");
    // A single matching category label can be an ordinary setting button
    // (for example, Notifications > Usage). Prove one actual navigation
    // cluster, containing at least five distinct exact categories and not
    // the selected section heading, before deriving the content boundary.
    let navRoot = null;
    let uniqueCategories = [];
    if (!popup && navCandidates.length <= 160) {
        const groups = new Set();
        for (const node of navCandidates)
            for (let ancestor = node.parentElement, depth = 0; ancestor && ancestor !== document.body && depth < 16; ancestor = ancestor.parentElement, depth++) {
                if (ancestor.contains(heading))
                    break;
                groups.add(ancestor);
            }
        const candidates = [];
        for (const root of groups) {
            const inside = navCandidates.filter(node => root.contains(node));
            const distinct = categories.map((_, i) => inside.filter(node => navIndices.get(node) === i)).filter(nodes => nodes.length === 1).map(nodes => nodes[0]);
            if (distinct.length >= 5)
                candidates.push({ root, items: distinct, semantic: root.matches('nav,[role="navigation"],aside') });
        }
        const size = Math.max(0, ...candidates.map(x => x.items.length));
        const strongest = candidates.filter(x => x.items.length === size);
        // Among equally strong nested ancestors use the smallest exact group.
        // Two independent equally strong navigation groups remain ambiguous.
        const minimal = strongest.filter(x => !strongest.some(y => x !== y && x.root.contains(y.root)));
        const best = minimal.length === 1 ? minimal[0] : minimal.filter(x => x.semantic).length === 1 ? minimal.find(x => x.semantic) : undefined;
        if (best) {
            navRoot = best.root;
            uniqueCategories = best.items;
        }
    }
    if (!popup && !navRoot)
        return waiting("category-catalog-unverified");
    const outsideNav = (node) => {
        if (navRoot?.contains(node))
            return false;
        const otherNavigation = node.closest('nav,[role="navigation"],aside,[role="complementary"]');
        return !otherNavigation || otherNavigation.contains(heading);
    };
    let region = null;
    let scopeDepth = 0, scopeShared = false, scopeCount = 0, scopeLabels = 0, scopeRaw = 0;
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
            Personalization: /^(?:Base style and tone|Style and tone|Characteristics|Warm|Warmth|Enthusiastic|Enthusiasm|Headers & Lists|Headers and lists|Headings and lists|Emoji|Visual answers|Fast answers|Enable fast answers|Temel stil ve ton|Temel üslup ve ton|Stil ve ton|Özellikler|Samimi|Samimiyet|Coşkulu|Coşku|Başlıklar ve listeler|Görsel yanıtlar|Hızlı yanıtlar|Hızlı yanıtları etkinleştir|Emoji)$/iu,
            Voice: /^(?:Voice|Voice selection|Language|Intelligence|Background conversations|Start with Voice|Read aloud model|Always show live transcription|Ses|Ses seçimi)$/iu,
            "Data controls": /^(?:Improve the model for everyone|Allow Work network access|Global Privacy Control \(GPC\))$/iu,
        };
        return Boolean(map[section]?.test(value));
    };
    const mutableLabel = (section, value) => section !== "Data controls" && safeLabel(section, value) && !(section === "Voice" && /^(?:Background conversations|Start with Voice)$/iu.test(value));
    const safeOption = (text) => Boolean(text && text.length <= 100 && !/(?:delete|remove account|reset account|close account|manage account|log.?out|sign.?out|erase|clear history|permission|allow access|purchase|subscribe|upgrade|billing|payment|password|security key|authorize|disable security|\bsil\b|hesabı kaldır|oturumu kapat|izin ver|satın al|abone ol|yükselt|ödeme|parola|yetkilendir)/iu.test(text));
    // Voice settings are preference selectors, not a way to start playback,
    // a conversation, recording or microphone access. No inferred voice names.
    const safeVoiceOption = (text) => category !== "Voice" || !/(?:\b(?:start|preview|play|call|record|listen|speak|test|microphone|enable mic|voice chat|conversation)\b|başlat|önizle|oynat|ara(?:ma)?\b|kaydet|dinle|konuş|mikrofon)/iu.test(text);
    const safeChoice = (text) => safeOption(text) && safeVoiceOption(text);
    const popupSelector = '[role="combobox"],button[aria-haspopup="listbox"],button[aria-haspopup="menu"],button[aria-haspopup="dialog"],button[aria-haspopup="true"],[role="button"][aria-haspopup="listbox"],[role="button"][aria-haspopup="menu"],[role="button"][aria-haspopup="dialog"],[role="button"][aria-haspopup="true"],button[aria-controls][aria-expanded],[role="button"][aria-controls][aria-expanded],a[href][aria-haspopup="listbox"][aria-controls],a[href][aria-haspopup="menu"][aria-controls],a[href][aria-haspopup="dialog"][aria-controls]';
    const controlSelector = 'select,input[type="checkbox"],input[type="color"],[role="switch"],[role="checkbox"],' + popupSelector;
    const popupControl = (node) => node.matches(popupSelector) && (!(node instanceof HTMLAnchorElement) || node.getAttribute('role') === 'button' && (!node.getAttribute('href') || node.getAttribute('href') === '#' || node.href === location.href));
    // Match only a known complete field name, optionally followed by a single
    // bounded visible terminal state. This handles genuine accessible button
    // names such as "App language Auto detect" without forwarding whole rows.
    const splitField = (value) => {
        if (safeLabel(category, value))
            return { name: value, terminal: "" };
        const words = value.split(" ");
        for (let i = words.length - 1; i > 0; i--) {
            const name = words.slice(0, i).join(" "), terminal = words.slice(i).join(" ");
            if (safeLabel(category, name) && safeOption(terminal))
                return { name, terminal };
        }
        return null;
    };
    // The current Voice settings expose exact provider-owned search-entry
    // identities. Dialogs and microphone/shortcut/dictionary controls remain
    // read-only; only the observed language/model menus and live transcription
    // preference are admitted as ordinary local preferences.
    const voiceEntries = {
        "voice-account-voice": { name: "Voice", kind: "dialog", mutable: false },
        "voice-dot-voice": { name: "Dot voice", kind: "dialog", mutable: false },
        "voice-language": { name: "Language", kind: "menu", mutable: true },
        "voice-account-dictation": { name: "Enable dictation", kind: "switch", mutable: false },
        "voice-composer-dictation-shortcut": { name: "Dictation shortcut", kind: "menu", mutable: false },
        "voice-live-transcription": { name: "Always show live transcription", kind: "switch", mutable: true },
        "voice-account-dictionary": { name: "Dictionary", kind: "dialog", mutable: false },
        "voice-read-aloud-model": { name: "Read aloud model", kind: "menu", mutable: true },
    };
    const voiceMeaningDiagnostics = {};
    const voiceMeaning = (node, entry, id) => {
        const fail = (reason) => { voiceMeaningDiagnostics[id] = reason; return null; };
        voiceMeaningDiagnostics[id] = "starting";
        // An ID and role are not sufficient authority: the actual visible or
        // associated label must name the preference, and every direct label
        // channel must agree. Never interpret activation text as a value.
        const names = {
            "voice-language": ["Language", "Spoken language", "Dil", "Konuşma dili"],
            "voice-account-voice": ["Voice", "ChatGPT voice", "ChatGPT Voice Mode", "ChatGPT Sesli İletişim"],
            "voice-dot-voice": ["Dot voice", "Dot sesi"],
            "voice-live-transcription": ["Always show live transcription", "Canlı transkripsiyonu her zaman göster"],
            "voice-read-aloud-model": ["Read aloud model", "Sesli okuma modeli"],
        };
        const fields = names[id];
        if (!fields)
            return fail("field");
        const dotLabel = (text) => id === "voice-dot-voice" && Boolean(bounded(text)) &&
            /^(?:[^\s].{0,70} için ses|Voice for [^\s].{0,70}|[^\s].{0,70}[’']s voice)$/iu.test(text) && !/(?:start|preview|play|microphone|başlat|önizle|oynat|mikrofon)/iu.test(text);
        const isField = (text) => fields.some(name => equal(text, name)) || dotLabel(text);
        const raw = node.innerText || "", rendered = normalize(raw), lines = raw.split(/\n/u).map(normalize).filter(Boolean);
        const acceptable = (text) => Boolean(bounded(text) && safeOption(text) && safeVoiceOption(text));
        const isSwitch = id === "voice-live-transcription";
        let current = "", positive = false;
        if (isSwitch) {
            if (rendered) {
                if (!isField(rendered))
                    return fail("switch-render");
                positive = true;
            }
        }
        else if (lines.length === 2 && isField(lines[0])) {
            current = lines[1];
            positive = true;
        }
        else {
            // A menu may render its field label and current value inline or
            // render only the current value, in which case explicit row label
            // evidence is still mandatory.
            const prefix = fields.find(name => rendered.toLowerCase().startsWith(name.toLowerCase() + " "));
            if (prefix) {
                current = rendered.slice(prefix.length + 1);
                positive = true;
            }
            else if (!isField(rendered))
                current = rendered;
            else
                positive = true;
            if (!acceptable(current))
                return fail("current");
        }
        if (!isSwitch && !acceptable(current))
            return fail("current");
        const agree = (rawLabel) => {
            const value = normalize(rawLabel);
            if (isField(value)) {
                positive = true;
                return true;
            }
            if (!acceptable(value))
                return false;
            if (!isSwitch && equal(value, current))
                return true;
            if (!isSwitch && fields.some(name => equal(value, name + " " + current))) {
                positive = true;
                return true;
            }
            return false;
        };
        for (const attribute of ["aria-label", "title"]) {
            const actual = node.getAttribute(attribute);
            if (actual !== null && !agree(actual))
                return fail("label-" + attribute);
        }
        const referenced = node.getAttribute("aria-labelledby");
        if (referenced !== null) {
            const ids = referenced.split(/\s+/u).filter(Boolean);
            if (!ids.length || ids.length > 4 || new Set(ids).size !== ids.length)
                return fail("linked-count");
            const texts = [];
            for (const ref of ids) {
                const matches = document.querySelectorAll('#' + CSS.escape(ref));
                const label = matches[0];
                if (matches.length !== 1 || !label || !entry.contains(label) || !visible(label))
                    return fail("linked-owner");
                const value = display(label);
                if (!agree(value))
                    return fail("linked-value");
                texts.push(value);
            }
            if (!agree(texts.join(" ")))
                return fail("linked-combined");
        }
        if (node instanceof HTMLInputElement) {
            for (const label of Array.from(node.labels ?? [])) {
                if (!entry.contains(label) || !visible(label) || !agree(display(label)))
                    return null;
            }
        }
        // For the language menu, the current value may be the trigger's
        // entire visible text. Require one actual primary label in the
        // structurally adjacent row branch, never any descendant whose text
        // happens to match. Switches need direct or explicitly associated
        // evidence; an unrelated row description cannot authorize a switch.
        if (!positive && ["voice-language", "voice-account-voice", "voice-dot-voice"].includes(id)) {
            const controls = shown(entry, 'button,[role="button"],[role="switch"],input,select,[role="combobox"]').filter(n => n !== node && !node.contains(n) && !n.contains(node));
            if (controls.length)
                return fail("row-controls");
            let branch = node;
            for (let depth = 0; branch !== entry && depth < 7; depth++) {
                const parent = branch.parentElement;
                if (!parent || !entry.contains(parent))
                    return fail("row-owner");
                const siblings = Array.from(parent.children).filter(n => n !== branch && visible(n) && Boolean(display(n)));
                if (!siblings.length) {
                    branch = parent;
                    continue;
                }
                // A single sibling branch must own the label, with a direct
                // primary text slot first. Descendant matches after a competing
                // primary label or a description never establish ownership.
                if (siblings.length !== 1)
                    return fail("row-siblings");
                const labelBranch = siblings[0];
                let primary = labelBranch;
                for (let slot = 0; slot < 5; slot++) {
                    if (isField(display(primary)))
                        break;
                    if (Array.from(primary.childNodes).some(n => n.nodeType === Node.TEXT_NODE && normalize(n.textContent || "")))
                        break;
                    const children = Array.from(primary.children).filter(n => visible(n) && Boolean(display(n)));
                    if (!children.length)
                        break;
                    primary = children[0];
                }
                if (!isField(display(primary)))
                    return fail("row-primary");
                // Competing explicit labels or short activation labels in the
                // same structural branch contradict the primary slot. Descriptive
                // prose is not projected and never grants authority.
                const competing = shown(labelBranch, 'label,[data-setting-label],h2,h3,p,span,div').filter(n => n !== primary && !n.contains(primary) && !primary.contains(n) && !Array.from(n.children).some(visible));
                if (competing.length > 40 || competing.some(n => {
                    const text = display(n);
                    if (!text)
                        return false;
                    const known = Object.values(names).flat().some(field => equal(field, text)) ||
                        /^(?:[^\s].{0,70} için ses|Voice for [^\s].{0,70}|[^\s].{0,70}[’']s voice|Voice|Dot voice|Enable dictation|Dictation shortcut|Dictionary|Ses|Dikteyi etkinleştir|Dikte kısayolu|Sözlük)$/iu.test(text);
                    const activation = /^(?:Start|Preview|Play|Record|Enable microphone|Open microphone|Start voice|Başlat|Önizle|Oynat|Kaydet|Mikrofonu aç|Sesi başlat|Konuşmayı başlat)(?:\s|$)/iu.test(text);
                    return known || activation || n.matches('label,[data-setting-label],h2,h3') && !isField(text);
                }))
                    return fail("row-competition");
                positive = true;
                break;
            }
        }
        if (positive && (id === "voice-account-voice" || id === "voice-dot-voice")) {
            // The uniquely owned primary field label and actual current trigger
            // are affirmative evidence. Captions can vary with the provider's
            // locale or rollout; an unknown caption is not authority, nor a
            // reason to discard that positive evidence. A known contradictory
            // caption, competing primary label or activation still refuses.
            const opposite = id === "voice-account-voice" ? ["dot'un için bir ses seç", "Choose a voice for your dot"] :
                ["Sesli sohbet ve sesli okuma için kullanılacak sesi seç", "Choose the voice used for voice chats and read aloud"];
            const leaves = shown(entry, 'p,span,div').filter(n => !node.contains(n) && !n.contains(node) && !Array.from(n.children).some(visible));
            if (leaves.length > 40 || leaves.some(n => opposite.some(text => equal(display(n), text))))
                return fail("contradictory-caption");
        }
        voiceMeaningDiagnostics[id] = positive ? "proven" : "no-positive";
        return positive ? { current } : null;
    };
    const voiceOwner = (node, scope = region) => {
        if (category !== "Voice" || route !== "https://chatgpt.com/settings/voice" || !outsideNav(node) || !visible(node))
            return null;
        const entry = node.closest('[data-settings-search-entry]');
        if (!(entry instanceof HTMLElement) || !visible(entry) || scope && !scope.contains(entry))
            return null;
        const id = entry.getAttribute("data-settings-search-entry") || "", spec = voiceEntries[id];
        if (!Object.hasOwn(voiceEntries, id) || !spec || document.querySelectorAll('[data-settings-search-entry="' + CSS.escape(id) + '"]').length !== 1)
            return null;
        const selector = spec.kind === "switch" ? '[role="switch"],input[type="checkbox"]' : 'button[aria-haspopup="' + spec.kind + '"],[role="button"][aria-haspopup="' + spec.kind + '"]';
        const candidates = shown(entry, selector);
        if (candidates.length !== 1 || candidates[0] !== node ||
            !localAction(node) || node.closest('[data-settings-search-entry]') !== entry)
            return null;
        return { id, spec, entry, meaning: spec.mutable || id === "voice-account-voice" || id === "voice-dot-voice" ? voiceMeaning(node, entry, id) : null };
    };
    const fieldLabel = (node, scope = region) => {
        const owned = voiceOwner(node, scope);
        if (owned)
            return owned.spec.name;
        if (!outsideNav(node))
            return "";
        const name = label(node), explicit = splitField(name);
        if (explicit)
            return explicit.name;
        if (name && !safeOption(name))
            return "";
        if (node instanceof HTMLInputElement || node instanceof HTMLSelectElement) {
            const labels = Array.from(node.labels ?? []).filter(visible);
            if (labels.length === 1) {
                const value = display(labels[0]);
                if (safeLabel(category, value))
                    return value;
            }
        }
        // Recognize a single exact visible field label in the control's nearby
        // row, without projecting descriptions or other account data. A generic
        // button can contribute read-only evidence but never gain click rights
        // without explicit popup semantics.
        for (let ancestor = node.parentElement, depth = 0; ancestor && ancestor !== scope && depth < 7 && outsideNav(ancestor); ancestor = ancestor.parentElement, depth++) {
            const candidates = shown(ancestor, 'label,[data-setting-label],h2,h3,p,span,div').filter(n => outsideNav(n) && !n.contains(node) && !node.contains(n)).map(display).filter(x => safeLabel(category, x));
            const controls = shown(ancestor, controlSelector + ',button,[role="button"]').filter(outsideNav).filter(n => n === node || !node.contains(n)).filter(n => !n.contains(node) || n === node);
            if (controls.length === 1 && controls[0] === node && new Set(candidates).size === 1)
                return candidates[0];
        }
        return "";
    };
    const controlValue = (node, name = fieldLabel(node)) => {
        const voice = voiceOwner(node);
        if (voice?.spec.kind === "switch") {
            if (node instanceof HTMLInputElement)
                return node.indeterminate ? "" : String(node.checked);
            const state = node.getAttribute("aria-checked");
            return state === "true" || state === "false" ? state : "";
        }
        if ((voice?.spec.kind === "menu" || voice?.spec.kind === "dialog") && voice.meaning?.current)
            return voice.meaning.current;
        if (voice?.id === "voice-read-aloud-model") {
            const lines = (node.innerText || "").split(/\n/u).map(x => bounded(x)).filter(Boolean);
            if (lines.length === 2 && /^(?:Read aloud model|Sesli okuma modeli)$/iu.test(lines[0]) && safeOption(lines[1]))
                return lines[1];
        }
        if (node instanceof HTMLSelectElement)
            return bounded(node.selectedOptions.length === 1 ? node.selectedOptions[0].label : "");
        if (node instanceof HTMLInputElement && node.type === "checkbox")
            return node.checked ? "true" : "false";
        if (node instanceof HTMLInputElement && node.type === "color")
            return /^#[0-9a-f]{6}$/iu.test(node.value) ? node.value : "";
        const checked = node.getAttribute("aria-checked");
        if (checked === "true" || checked === "false")
            return checked;
        const aria = bounded(node.getAttribute("aria-valuetext") || "");
        if (aria && safeOption(aria))
            return aria;
        for (const text of [label(node), display(node)]) {
            const field = splitField(text);
            if (field && equal(field.name, name) && field.terminal)
                return field.terminal;
            if (text && !field && safeOption(text) && !equal(text, name))
                return text;
        }
        return "";
    };
    const voicePreferencePopup = (node, name) => {
        if (category !== "Voice")
            return true;
        const owner = voiceOwner(node);
        return Boolean(owner && owner.spec.mutable && owner.meaning && owner.spec.kind === "menu" && owner.spec.name === name && owner.meaning.current);
    };
    const voiceSelectorDiagnostics = {};
    const voiceSelectorTrigger = (node, scope = region) => {
        const owner = voiceOwner(node, scope);
        if (!owner || !["voice-account-voice", "voice-dot-voice"].includes(owner.id))
            return null;
        const flags = { meaning: Number(Boolean(owner.meaning?.current)), button: Number(node instanceof HTMLButtonElement), type: Number(node instanceof HTMLButtonElement && node.type === "button"),
            dialog: Number(node.getAttribute("aria-haspopup") === "dialog"), closed: Number(node.getAttribute("data-state") === "closed"), expanded: Number(node.getAttribute("aria-expanded") === "false"),
            controls: Number(node.hasAttribute("aria-controls")), owns: Number(node.hasAttribute("aria-owns")), id: Number(Boolean(node.id)), disabled: Number(disabled(node)) };
        voiceSelectorDiagnostics[owner.id] = Object.entries(flags).map(([key, value]) => key + "=" + value).join("/");
        if (!flags.meaning || !flags.button || !flags.type || !flags.dialog || !flags.closed || !flags.expanded || flags.controls || flags.owns || flags.id || flags.disabled)
            return null;
        return owner;
    };
    // A voice dialog is a draft, not a generic popup. Only exact provider
    // radio options may be selected by the human, and the separate Done or
    // Cancel button is the sole commit/cancel action. Selection may play
    // provider preview audio; never initiate playback or choose automatically.
    let voiceDialogDiagnostic = "voice-dialog-unverified";
    const voiceDialogShell = () => {
        const session = drop?.voice;
        if (category !== "Voice" || route !== "https://chatgpt.com/settings/voice" || !popup || !drop || !session ||
            !["voice-account-voice", "voice-dot-voice"].includes(session.id) || !session.entry.isConnected || !session.entry.contains(drop.node) ||
            document.querySelectorAll('[data-settings-search-entry="' + CSS.escape(session.id) + '"]').length !== 1 ||
            !(drop.node instanceof HTMLButtonElement) || drop.node.type !== "button" || drop.node.closest('[data-settings-search-entry]') !== session.entry ||
            display(drop.node) !== session.baseline || drop.node.getAttribute("aria-haspopup") !== "dialog" ||
            drop.node.getAttribute("data-state") !== "open" || drop.node.getAttribute("aria-expanded") !== "true" ||
            drop.node.getAttribute("aria-controls") !== popup.id || popupFor(drop.node) !== popup || session.dialog && session.dialog !== popup)
            return null;
        const headerId = popup.getAttribute("aria-labelledby") || "", headings = headerId && !/\s/u.test(headerId) ? document.querySelectorAll('#' + CSS.escape(headerId)) : [];
        const headingNode = headings[0];
        if (headings.length !== 1 || !headingNode || !popup.contains(headingNode) || !headingNode.matches('h2,[role="heading"][aria-level="2"]') ||
            !visible(headingNode) || !["Voice", "Ses"].includes(display(headingNode)))
            return null;
        voiceDialogDiagnostic = "voice-dialog-header-proven";
        const forms = popup.querySelectorAll("form"), form = forms[0];
        if (forms.length !== 1 || !(form instanceof HTMLFormElement) || !exactSettingsDialogForm(form, route) || session.form && session.form !== form)
            return null;
        voiceDialogDiagnostic = "voice-dialog-form-proven";
        const actionFence = 'button,a,area,[href],[target],summary,[role="link"],[role="button"],[role="menuitem"],[role="option"],[role="radio"],[role="switch"],[role="combobox"],[contenteditable]';
        const buttons = shown(popup, 'button').filter(n => n instanceof HTMLButtonElement);
        const exactButton = (names, kind) => buttons.filter(b => {
            if (kind === "done" ? b.type !== "submit" || b.form !== form : kind === "cancel" ? b.type !== "button" || b.form !== form : b.type !== "button" || b.form !== null || form.contains(b))
                return false;
            if (!names.includes(label(b)) || b.hasAttribute("aria-haspopup") ||
                display(b) && !names.includes(display(b)) && !(kind === "close" && ["×", "✕"].includes(display(b))) ||
                b.matches('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') ||
                b.parentElement?.closest(actionFence) || actionDescendant(b, actionFence + ",input,select,textarea"))
                return false;
            for (const attr of ["title", "aria-label"]) {
                const value = b.getAttribute(attr);
                if (value !== null && !names.includes(value))
                    return false;
            }
            const linked = b.getAttribute("aria-labelledby");
            if (linked !== null) {
                if (!linked || /\s/u.test(linked))
                    return false;
                const matches = popup.querySelectorAll('#' + CSS.escape(linked));
                if (matches.length !== 1 || !visible(matches[0]) || !names.includes(display(matches[0])))
                    return false;
            }
            return true;
        });
        const done = exactButton(["Done", "Bitti"], "done"), cancel = exactButton(["Cancel", "İptal"], "cancel"), close = exactButton(["Close", "Kapat"], "close");
        if (cancel.length !== 1 || session.cancel && session.cancel !== cancel[0])
            return null;
        session.dialog = popup;
        session.form = form;
        session.cancel = cancel[0];
        return { session, popup, form, cancel: cancel[0], done: done.length === 1 ? done[0] : null, close: close.length === 1 ? close[0] : null, buttonCount: buttons.length, actionFence };
    };
    const voiceDialog = () => {
        const shell = voiceDialogShell();
        if (!shell)
            return null;
        const { session, popup, form, actionFence } = shell;
        const inputs = Array.from(popup.querySelectorAll('input[type="radio"]'));
        const groups = Array.from(form.querySelectorAll("fieldset")).filter(g => visible(g) && !g.hasAttribute("role") && inputs.every(n => g.contains(n)));
        const group = groups.length === 1 ? groups[0] : null;
        const sameName = inputs[0]?.name;
        if (inputs.length !== 42 || popup.querySelectorAll('input').length !== 42 || !group || !sameName ||
            inputs.filter(n => n.checked).length !== 1 || inputs.some(n => n.name !== sameName || n.form !== form || !form.contains(n)) || Array.from(document.querySelectorAll('input[type="radio"]')).filter(n => n.name === sameName).length !== 42)
            return null;
        voiceDialogDiagnostic = "voice-dialog-group-proven";
        const options = [];
        const stats = { id: 0, form: 0, inert: 0, radioVisible: 0, parent: 0, parentRole: 0, parentTab: 0, children: 0, labelCount: 0, labelOwner: 0, labelVisible: 0, labelRole: 0, labelTab: 0, labelAria: 0, labelText: 0, labelAction: 0, ancestorAction: 0, childAction: 0, childTab: 0, span: 0, spanVisible: 0, nameBounded: 0, nameSafe: 0, voiceSafe: 0, spanAgreement: 0, radioAria: 0, radioTitle: 0, spanAction: 0, admitted: 0, unique: 0 };
        for (const radio of inputs) {
            const parent = radio.parentElement, labels = Array.from(radio.labels ?? []), associated = labels[0];
            const structure = Boolean(parent && parent.tagName === "DIV" && parent.children.length === 4 && Array.from(parent.children).map(n => n.tagName.toLowerCase()).join(",") === "label,input,svg,span");
            const span = parent?.children[3], raw = radio.getAttribute("aria-label") || "", name = bounded(raw);
            const failures = {
                id: !radio.id || document.querySelectorAll('#' + CSS.escape(radio.id)).length !== 1, form: radio.form !== form, inert: Boolean(radio.closest('[inert]')), radioVisible: !visible(radio),
                parent: !parent || parent.tagName !== "DIV", parentRole: Boolean(parent?.hasAttribute("role")), parentTab: Boolean(parent?.hasAttribute("tabindex")), children: !structure,
                labelCount: labels.length !== 1, labelOwner: !associated || associated !== parent?.children[0] || associated.control !== radio || associated.htmlFor !== radio.id,
                labelVisible: !associated || !visible(associated), labelRole: Boolean(associated?.hasAttribute("role")), labelTab: Boolean(associated?.hasAttribute("tabindex")),
                labelAria: Boolean(associated?.hasAttribute("aria-labelledby") || associated?.hasAttribute("aria-label") && associated.getAttribute("aria-label") !== raw), labelText: Boolean(associated && normalize(associated.innerText || "")),
                labelAction: Boolean(associated && actionDescendant(associated, actionFence + ",input,select,textarea")), ancestorAction: Boolean(parent?.closest(actionFence)), childAction: Boolean(parent && actionDescendant(parent, actionFence, structure && parent instanceof HTMLElement ? parent : undefined)),
                childTab: Boolean(parent && Array.from(parent.querySelectorAll("[tabindex]")).some(n => n !== radio)), span: !(span instanceof HTMLElement), spanVisible: !span || !visible(span),
                nameBounded: !name || name !== normalize(raw), nameSafe: !safeOption(name), voiceSafe: !safeVoiceOption(name), spanAgreement: !span || display(span) !== name,
                radioAria: radio.hasAttribute("aria-labelledby"), radioTitle: radio.hasAttribute("title"), spanAction: Boolean(span && actionDescendant(span, actionFence + ",input,select,textarea"))
            };
            for (const key of Object.keys(failures))
                if (failures[key])
                    stats[key]++;
            if (Object.values(failures).some(Boolean) || !associated || !(span instanceof HTMLElement))
                continue;
            options.push({ radio, label: associated, span, name, selected: radio.checked, disabled: disabled(radio) || radio.matches(":disabled") || disabled(associated) });
        }
        stats.admitted = options.length;
        stats.unique = new Set(options.map(n => n.name.toLowerCase())).size;
        voiceDialogDiagnostic = "voice-dialog-options:" + Object.entries(stats).map(([key, value]) => key + "=" + Math.min(value, 99)).join(";");
        if (options.length !== inputs.length)
            return null;
        if (new Set(options.map(n => n.name.toLowerCase())).size !== options.length)
            return null;
        const selected = options.find(n => n.selected);
        voiceDialogDiagnostic = "voice-dialog-options-proven";
        const audio = popup.querySelectorAll("audio");
        if (shell.buttonCount !== 3 || !shell.done || !shell.close || audio.length !== 1 || audio[0].autoplay)
            return null;
        if (!session.opened) {
            if (!audio[0].paused || selected.name !== session.baseline)
                return null;
            session.opened = true;
            session.dialog = popup;
            session.form = form;
        }
        // A selected value changed by unrelated provider state cannot become
        // an implicitly authorized Done action. Only our explicit option click
        // changes pending; positive current state must match it.
        if (selected.name !== session.pending)
            return null;
        voiceDialogDiagnostic = "voice-dialog-confirmed";
        return { session, group, options, selected, done: shell.done, cancel: shell.cancel };
    };
    const rawControlSelector = controlSelector + ',button,[role="button"],a[href][aria-haspopup]';
    const controlsIn = (scope) => {
        const all = scope.querySelectorAll(rawControlSelector);
        if (all.length > 350)
            return null;
        const controls = Array.from(all).filter((n) => n instanceof HTMLElement && visible(n) && outsideNav(n));
        const semantic = controls.filter(node => node.matches(controlSelector));
        const outer = controls.filter(node => node.matches(controlSelector) ? !semantic.some(other => other !== node && other.contains(node)) : !semantic.some(other => other.contains(node) || node.contains(other)) && !controls.some(other => other !== node && other.contains(node)));
        return { outer, raw: controls.length };
    };
    if (!popup && input.mode === "section" && category !== "Keyboard") {
        const candidateScopes = [];
        for (let node = heading.parentElement, depth = 1; node && node !== document.body && depth <= 16; node = node.parentElement, depth++) {
            if (!outsideNav(node))
                break;
            const shared = Boolean(navRoot && node.contains(navRoot));
            // A candidate owns this exact unique visible section H1. Allow at
            // most the first shared settings layout, excluding its proven nav
            // subtree entirely. Never ascend to the document body or into other
            // visible page regions. A shared layout is used only when it proves
            // more actual current-section fields than every separate candidate.
            const sectionHeads = shown(node, 'h1,[role="heading"][aria-level="1"]').filter(outsideNav);
            if (sectionHeads.length === 1 && sectionHeads[0] === heading) {
                const controls = controlsIn(node);
                const labelNodes = node.querySelectorAll('label,[data-setting-label],h2,h3,p,span,div');
                if (controls && controls.outer.length <= 160 && labelNodes.length <= 2400) {
                    const names = controls.outer.map(control => fieldLabel(control, node)).filter(Boolean);
                    const distinctNames = new Set(names.map(x => x.toLowerCase()));
                    const exactLabels = new Set(Array.from(labelNodes).filter(n => outsideNav(n) && visible(n)).map(display).filter(x => safeLabel(category, x)).map(x => x.toLowerCase()));
                    candidateScopes.push({ node, depth, shared, known: distinctNames.size, labels: exactLabels.size, raw: controls.raw });
                }
            }
            if (shared)
                break;
        }
        scopeCount = candidateScopes.length;
        const isolated = candidateScopes.filter(x => !x.shared);
        const ranked = [...isolated].sort((a, b) => b.known - a.known || b.labels - a.labels || b.depth - a.depth);
        const bestIsolated = ranked[0];
        const shared = candidateScopes.find(x => x.shared);
        const best = shared && shared.known > (bestIsolated?.known ?? 0) ? shared : bestIsolated ?? shared;
        if (best) {
            region = best.node;
            scopeDepth = best.depth;
            scopeShared = best.shared;
            scopeLabels = best.labels;
            scopeRaw = best.raw;
        }
    }
    // The actual Keyboard route contains dozens of exact shortcut rows.
    // Read that bounded catalogue directly rather than repeatedly scanning
    // every Edit/Create/Clear control as a generic settings candidate.
    const shortcutVisible = (row, node) => {
        if (visible(node))
            return true;
        // Actual shortcut Edit/Create buttons use a tooltip's own closed
        // state, while remaining real 36px visible controls. Do not exempt
        // any ancestor closed state, hidden/inert element, or other buttons.
        if (!(node instanceof HTMLButtonElement) || !row.contains(node) || node.getAttribute("data-state") !== "closed" ||
            node.hasAttribute("aria-haspopup") || node.hasAttribute("aria-expanded") || node.hasAttribute("aria-controls") ||
            !node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"]') || node.parentElement?.closest('[data-state="closed"]'))
            return false;
        if (!/^keyboard-shortcut-[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/u.test(row.id) || !visible(row) || !node.hasAttribute("aria-label"))
            return false;
        const box = node.getBoundingClientRect(), style = getComputedStyle(node);
        return box.width > 0 && box.height > 0 && style.visibility === "visible" && style.display !== "none" && Number(style.opacity) > 0;
    };
    const shortcutButtons = (row) => Array.from(row.querySelectorAll("button")).filter(n => shortcutVisible(row, n));
    const shortcutDisabled = (node) => {
        if (node.disabled || node.matches(":disabled") || node.getAttribute("aria-disabled") === "true" || getComputedStyle(node).pointerEvents === "none" || node.parentElement?.closest('[aria-disabled="true"],[disabled]'))
            return true;
        // Provider controls can carry an explicit false marker. Treat it as
        // enabled only when the native button and ARIA independently agree.
        const marker = node.getAttribute("data-disabled");
        return marker !== null && !(marker === "false" && node.getAttribute("aria-disabled") === "false");
    };
    const shortcutButton = (row, name, kind) => {
        const names = {
            edit: ["Edit", "Edit shortcut", "Düzenle", "Kısayolu düzenle", `Edit shortcut for ${name}`, `Change shortcut for ${name}`, `Change keyboard shortcut for ${name}`, `Edit keyboard shortcut for ${name}`, `Change ${name} shortcut`, `Edit ${name} shortcut`, `${name} için kısayolu düzenle`, `${name} için kısayolu değiştir`],
            create: ["Create", "Create shortcut", "Set shortcut", "Oluştur", "Kısayol oluştur", `Set shortcut for ${name}`, `Create shortcut for ${name}`, `Create a new shortcut for ${name}`, `Set keyboard shortcut for ${name}`, `Set ${name} shortcut`, `${name} için kısayol ayarla`, `${name} için yeni kısayol oluştur`],
            cancel: ["Cancel", "Cancel shortcut", "İptal", "Kısayolu iptal et", `Cancel shortcut for ${name}`, `${name} için kısayolu iptal et`],
        };
        const candidates = shortcutButtons(row).filter((node) => {
            if (!(node instanceof HTMLButtonElement) || node.type !== "button" || node.form || shortcutDisabled(node) || !localAction(node, true) || node.getAttribute("aria-busy") === "true")
                return false;
            const visibleName = display(node), aria = node.getAttribute("aria-label"), title = node.getAttribute("title"), linked = node.getAttribute("aria-labelledby");
            let positive = Boolean(visibleName && names[kind].includes(visibleName));
            if (visibleName && !names[kind].includes(visibleName))
                return false;
            for (const explicit of [aria, title])
                if (explicit !== null) {
                    if (!names[kind].includes(bounded(explicit)))
                        return false;
                    positive = true;
                }
            if (linked !== null) {
                const ids = linked.split(/\s+/u).filter(Boolean);
                if (ids.length !== 1)
                    return false;
                const found = document.querySelectorAll('#' + CSS.escape(ids[0]));
                if (found.length !== 1 || !row.contains(found[0]) || !visible(found[0]) || !names[kind].includes(display(found[0])))
                    return false;
                positive = true;
            }
            return positive;
        });
        return candidates.length === 1 ? candidates[0] : null;
    };
    const keyboardCatalogue = () => {
        const stats = { rows: 0, owned: 0, named: 0, keys: 0, unassigned: 0, ambiguous: 0, buttons: 0, buttonType: 0, local: 0, explicit: 0, editable: 0, sampleButtons: 0, sampleType: 0, sampleLocal: 0, sampleAria: 0, sampleTitle: 0, sampleKnown: 0, sampleLocalOnly: 0, sampleEnabled: 0, sampleLink: 0, sampleAncestor: 0, sampleChild: 0, sampleSvg: 0, sampleFalse: 0 };
        const items = [];
        const result = () => ({ items, detail: `keyboard-catalog: rows=${stats.rows}; owned=${stats.owned}; named=${stats.named}; keys=${stats.keys}; unassigned=${stats.unassigned}; ambiguous=${stats.ambiguous}; editGates=${stats.buttons}/${stats.buttonType}/${stats.local}/${stats.explicit}/${stats.editable}; firstRow=${stats.sampleButtons}/${stats.sampleType}/${stats.sampleLocal}/${stats.sampleAria}/${stats.sampleTitle}/${stats.sampleKnown}; firstFence=${stats.sampleLocalOnly}/${stats.sampleEnabled}/${stats.sampleLink}/${stats.sampleAncestor}/${stats.sampleChild}/${stats.sampleSvg}/${stats.sampleFalse}` });
        if (category !== "Keyboard" || popup || route !== "https://chatgpt.com/settings/keyboard-shortcuts" || !navRoot || !visible(heading) || !["Keyboard", "Klavye"].includes(display(heading)))
            return result();
        const candidates = shown(document, '[id^="keyboard-shortcut-"]').filter((n) => n instanceof HTMLElement && outsideNav(n) && /^keyboard-shortcut-[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/u.test(n.id));
        stats.rows = Math.min(candidates.length, 99);
        if (!candidates.length || candidates.length > 75 || new Set(candidates.map(n => n.id)).size !== candidates.length || candidates.some(node => candidates.some(other => node !== other && node.contains(other)))) {
            stats.ambiguous = 1;
            return result();
        }
        let owner = null;
        for (let node = heading.parentElement, depth = 0; node && node !== document.body && depth < 16 && outsideNav(node); node = node.parentElement, depth++) {
            const heads = shown(node, 'h1,[role="heading"][aria-level="1"]').filter(outsideNav);
            if (heads.length !== 1 || heads[0] !== heading)
                break;
            if (candidates.every(row => node.contains(row))) {
                owner = node;
                break;
            }
            if (node.contains(navRoot))
                break;
        }
        if (!owner)
            return result();
        stats.owned = candidates.length;
        const proposed = [];
        for (const row of candidates) {
            const heads = shown(row, 'h3,[role="heading"][aria-level="3"]').filter(outsideNav);
            if (heads.length !== 1) {
                stats.ambiguous++;
                continue;
            }
            const name = display(heads[0]);
            if (!name)
                continue; // read-only action name, never an executable command
            const keyNodes = shown(row, "kbd").filter(outsideNav);
            if (keyNodes.length > 12) {
                stats.ambiguous++;
                continue;
            }
            const keys = keyNodes.map(node => bounded(display(node), 32));
            if (keys.some(key => !key || !/[\p{L}\p{N}\p{S}\p{P}]/u.test(key))) {
                stats.ambiguous++;
                continue;
            }
            const buttons = shortcutButtons(row);
            stats.buttons += buttons.length;
            stats.buttonType += buttons.filter(n => n instanceof HTMLButtonElement && n.type === "button" && !n.form).length;
            stats.local += buttons.filter(n => n instanceof HTMLButtonElement && localAction(n, true) && !shortcutDisabled(n)).length;
            stats.explicit += buttons.filter(n => n.hasAttribute("aria-label") || n.hasAttribute("aria-labelledby") || n.hasAttribute("title")).length;
            const edit = shortcutButton(row, name, keys.length ? "edit" : "create");
            if (edit)
                stats.editable++;
            if (row.id === "keyboard-shortcut-newTask") {
                stats.sampleButtons = buttons.length;
                stats.sampleType = buttons.filter(n => n instanceof HTMLButtonElement && n.type === "button" && !n.form).length;
                stats.sampleLocal = buttons.filter(n => n instanceof HTMLButtonElement && localAction(n, true) && !shortcutDisabled(n)).length;
                stats.sampleAria = buttons.filter(n => n.hasAttribute("aria-label")).length;
                stats.sampleTitle = buttons.filter(n => n.hasAttribute("title")).length;
                stats.sampleKnown = Number(Boolean(edit));
                const action = 'button,a,area,[href],[target],input,select,textarea,form,summary,[role="link"],[role="button"],[role="menuitem"],[role="option"],[role="radio"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="checkbox"],[role="switch"],[role="combobox"],[contenteditable="true"]';
                stats.sampleLocalOnly = buttons.filter(n => localAction(n, true)).length;
                stats.sampleEnabled = buttons.filter(n => !shortcutDisabled(n)).length;
                stats.sampleLink = buttons.filter(n => Boolean(n.closest('a,area,[href],[target],form,[role="link"],[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]'))).length;
                stats.sampleAncestor = buttons.filter(n => Boolean(n.parentElement?.closest(action))).length;
                stats.sampleChild = buttons.filter(n => actionDescendant(n, action + ',[tabindex]:not([tabindex="-1"])', n)).length;
                stats.sampleSvg = buttons.filter(n => Array.from(n.querySelectorAll("use[href]")).some(node => decorativeSvgUse(node, n))).length;
                stats.sampleFalse = buttons.filter(n => n.getAttribute("data-disabled") === "false").length;
            }
            if (keys.length) {
                stats.keys++;
                proposed.push({ name, detail: keys.join(" + "), row, keys, ...(edit ? { button: edit } : {}) });
            }
            else if (edit) {
                stats.unassigned++;
                proposed.push({ name, detail: "Not assigned", row, keys, button: edit });
            }
            else
                proposed.push({ name, row, keys });
        }
        for (const item of proposed) {
            if (proposed.filter(other => equal(item.name, other.name)).length !== 1) {
                stats.ambiguous++;
                continue;
            }
            items.push(item);
        }
        stats.named = items.length;
        return result();
    };
    // Pets is a closed radio group, not an arbitrary click catalogue.
    // Read only unique visible names from the two actual associated labels;
    // never expose the provider's input value or invent a fallback pet.
    const petActionable = 'button,a,area,[href],[target],form,summary,[role="link"],[role="button"],[role="menuitem"],[role="option"],[role="radio"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="checkbox"],[role="switch"],[role="combobox"],[contenteditable],[tabindex]';
    let petDiagnostic = "section-unverified";
    const petsEvidence = () => {
        if (category !== "Pets" || route !== "https://chatgpt.com/settings/pets" || !region || popup ||
            !["Choose your pet", "Maskotunu seç"].includes(display(heading)))
            return null;
        const sets = document.querySelectorAll('#pets-options');
        const group = sets[0];
        const clamp = (n) => Math.min(n, 99);
        const info = { groups: clamp(sets.length), fieldset: Number(group instanceof HTMLFieldSetElement), region: Number(Boolean(group && region.contains(group))), visible: Number(Boolean(group && visible(group))), outsideNav: Number(Boolean(group && outsideNav(group))), inputs: 0, radios: 0, globalRadios: 0, checked: 0,
            radioId: 0, radioForm: 0, radioHidden: 0, radioOwnHidden: 0, radioAncestorAction: 0, radioAncestorTabOnly: 0, radioAncestorTabOutside: 0, radioVisible: 0,
            tabDiv: 0, tabFieldset: 0, tabOther: 0, tabGroup: 0, tabZero: 0, tabMinusOne: 0, tabOtherValue: 0, tabRole: 0, tabRoleGroup: 0, tabRoleRadio: 0, tabAria: 0, tabHandler: 0, nearestAllowed: 0, blockedTab: 0, blockedAction: 0, blockedGroup: 0, blockedOutside: 0,
            labelCount: 0, labelOwner: 0, labelAction: 0, labelRole: 0, labelAncestor: 0, labelAncestorTabOnly: 0, labelAncestorTabOutside: 0, labelVisible: 0, labelNamed: 0, labelUnsafe: 0, labelNames: 0, childAction: 0, admitted: 0, uniqueNames: 0, ariaNames: 0, uniqueAria: 0, radioAria: 0, uniqueRadioAria: 0, duplicateMax: 0, duplicateGroups: 0 };
        const diagnostic = (gate) => { petDiagnostic = "pets:" + gate + "; " + Object.entries(info).map(([key, value]) => key + "=" + clamp(value)).join(";"); };
        if (sets.length !== 1 || !(group instanceof HTMLFieldSetElement) || !region.contains(group) || !visible(group) || !outsideNav(group)) {
            diagnostic("group");
            return null;
        }
        const inputs = Array.from(group.querySelectorAll('input[type="radio"][name="chatgpt-pet"]'));
        info.inputs = group.querySelectorAll('input').length;
        info.radios = inputs.length;
        info.globalRadios = document.querySelectorAll('input[type="radio"][name="chatgpt-pet"]').length;
        info.checked = inputs.filter(n => n.checked).length;
        if (inputs.length > 40) {
            diagnostic("budget");
            return null;
        }
        const groupExact = info.radios === 15 && info.globalRadios === 15 && info.inputs === 15 && info.checked === 1;
        const rows = [];
        const labelAriaNames = [], radioAriaNames = [];
        const withoutTab = petActionable.replace(/,\[tabindex\]$/u, "");
        const tabOnly = (node) => Boolean(node?.matches('[tabindex]') && !node.matches(withoutTab));
        // The actual verified pet fieldset uses passive keyboard-focus wrappers.
        // Accept only the observed exact owned FIELDSET with tabindex=-1
        // (search-entry marker, no role/action), or a passive in-group DIV.
        // Never relax any other fieldset or unrelated focus wrapper. Never relax the label itself, any other
        // interactive ancestor, or a wrapper outside the positively owned group.
        const passivePetAncestor = (node) => Boolean(node && group.contains(node) &&
            (node === group ? node.tagName === "FIELDSET" && node.id === "pets-options" && node.hasAttribute("data-settings-search-entry") && node.getAttribute("tabindex") === "-1" :
                node.tagName === "DIV" && ["0", "-1"].includes(node.getAttribute("tabindex") || "")) &&
            tabOnly(node) && !node.hasAttribute("role") &&
            !node.hasAttribute("aria-haspopup") && !node.hasAttribute("aria-expanded") && !node.hasAttribute("aria-controls") && !node.hasAttribute("aria-owns") &&
            !node.hasAttribute("onclick") && !node.hasAttribute("onkeydown") && !node.hasAttribute("onkeyup") && !node.hasAttribute("onkeypress") && !node.hasAttribute("onpointerdown") && !node.hasAttribute("onmousedown"));
        const forbiddenAncestor = (node) => {
            for (let current = node; current; current = current.parentElement)
                if (current.matches(petActionable) && !passivePetAncestor(current) && !passiveSettingsMain(current, group))
                    return current;
            return null;
        };
        for (const radio of inputs) {
            const idOkay = Boolean(radio.id && document.querySelectorAll('#' + CSS.escape(radio.id)).length === 1), hidden = radio.closest('form,[inert],[hidden],[aria-hidden="true"]');
            const ancestor = radio.parentElement?.closest(petActionable) ?? null, blockedAncestor = forbiddenAncestor(radio.parentElement);
            if (!idOkay)
                info.radioId++;
            if (radio.form)
                info.radioForm++;
            if (hidden)
                info.radioHidden++;
            if (hidden === radio)
                info.radioOwnHidden++;
            if (ancestor)
                info.radioAncestorAction++;
            if (tabOnly(ancestor)) {
                info.radioAncestorTabOnly++;
                if (!group.contains(ancestor))
                    info.radioAncestorTabOutside++;
                if (ancestor.tagName === "DIV")
                    info.tabDiv++;
                else if (ancestor.tagName === "FIELDSET")
                    info.tabFieldset++;
                else
                    info.tabOther++;
                if (ancestor === group)
                    info.tabGroup++;
                const tabindex = ancestor.getAttribute("tabindex");
                if (tabindex === "0")
                    info.tabZero++;
                else if (tabindex === "-1")
                    info.tabMinusOne++;
                else
                    info.tabOtherValue++;
                const role = ancestor.getAttribute("role");
                if (role !== null)
                    info.tabRole++;
                if (role === "group")
                    info.tabRoleGroup++;
                if (role === "radiogroup")
                    info.tabRoleRadio++;
                if (["aria-haspopup", "aria-expanded", "aria-controls", "aria-owns"].some(attr => ancestor.hasAttribute(attr)))
                    info.tabAria++;
                if (["onclick", "onkeydown", "onkeyup", "onkeypress", "onpointerdown", "onmousedown"].some(attr => ancestor.hasAttribute(attr)))
                    info.tabHandler++;
                if (passivePetAncestor(ancestor))
                    info.nearestAllowed++;
            }
            if (blockedAncestor) {
                if (tabOnly(blockedAncestor))
                    info.blockedTab++;
                else
                    info.blockedAction++;
                if (blockedAncestor === group)
                    info.blockedGroup++;
                if (!group.contains(blockedAncestor))
                    info.blockedOutside++;
            }
            if (visible(radio))
                info.radioVisible++;
            const labels = Array.from(radio.labels ?? []);
            const explicit = labels.map(n => bounded(n.getAttribute("aria-label") || "")).filter(Boolean);
            labelAriaNames.push(...explicit);
            const radioName = bounded(radio.getAttribute("aria-label") || "");
            if (radioName)
                radioAriaNames.push(radioName);
            if (labels.length !== 2)
                info.labelCount++;
            if (labels.length > 8)
                continue;
            let labelsOkay = labels.length === 2;
            for (const label of labels) {
                const owner = group.contains(label) && label.control === radio;
                const action = label.matches(petActionable), role = label.hasAttribute("role"), ancestor = label.parentElement?.closest(petActionable) ?? null;
                if (!owner)
                    info.labelOwner++;
                if (action)
                    info.labelAction++;
                if (role)
                    info.labelRole++;
                if (ancestor)
                    info.labelAncestor++;
                if (tabOnly(ancestor)) {
                    info.labelAncestorTabOnly++;
                    if (!group.contains(ancestor))
                        info.labelAncestorTabOutside++;
                }
                if (!owner || action || role || forbiddenAncestor(label.parentElement))
                    labelsOkay = false;
            }
            const namedLabels = labels.filter(visible).map(n => ({ node: n, name: display(n), raw: normalize(n.innerText || "") }));
            info.labelVisible += namedLabels.length;
            info.labelNamed += namedLabels.filter(x => Boolean(x.raw)).length;
            const unsafe = namedLabels.some(x => x.raw && !safeOption(x.name));
            if (unsafe)
                info.labelUnsafe++;
            const names = namedLabels.filter(x => safeOption(x.name)), distinct = new Set(names.map(x => x.name));
            if (distinct.size !== 1)
                info.labelNames++;
            const named = names[0], target = named?.node;
            const childAction = Boolean(target && Array.from(target.querySelectorAll(petActionable + ',input,select,textarea')).some(n => n !== radio && !decorativeSvgUse(n)));
            if (childAction)
                info.childAction++;
            if (!idOkay || radio.form || hidden || blockedAncestor || !labelsOkay || unsafe || distinct.size !== 1 || !named || !target || childAction)
                continue;
            rows.push({ radio, target, name: named.name, selected: radio.checked, disabled: disabled(group) || disabled(radio) || radio.matches(":disabled") || disabled(target) });
        }
        info.admitted = rows.length;
        info.uniqueNames = new Set(rows.map(x => x.name.toLowerCase())).size;
        info.ariaNames = labelAriaNames.length;
        info.uniqueAria = new Set(labelAriaNames.map(x => x.toLowerCase())).size;
        info.radioAria = radioAriaNames.length;
        info.uniqueRadioAria = new Set(radioAriaNames.map(x => x.toLowerCase())).size;
        const frequency = new Map();
        for (const row of rows) {
            const key = row.name.toLowerCase();
            frequency.set(key, (frequency.get(key) || 0) + 1);
        }
        info.duplicateMax = Math.max(0, ...frequency.values());
        info.duplicateGroups = Array.from(frequency.values()).filter(n => n > 1).length;
        diagnostic(!groupExact ? "radio-group" : rows.length !== inputs.length ? "row" : info.uniqueNames !== rows.length ? "name-ambiguity" : "confirmed");
        if (!groupExact || rows.length !== inputs.length)
            return null;
        // All physical radio/label owners are confirmed. A duplicate display
        // name does not invalidate other unique choices; withhold only the
        // indistinguishable rows and never invent identifying names or IDs.
        return { group, rows: rows.map(pet => { const ambiguous = (frequency.get(pet.name.toLowerCase()) || 0) > 1; return { ...pet, ambiguous, disabled: pet.disabled || ambiguous }; }) };
    };
    // Never read a value while discovering this editor. Only explicitly
    // associated visible fields in the exact Personalization section qualify.
    const canonicalSettingsAction = (value) => { try {
        const u = new URL(value);
        return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash ? u.origin + u.pathname.replace(/\/$/u, "") : null;
    }
    catch {
        return null;
    } };
    let textDiagnostic = "field=0; associated=0; form=0; save=0";
    // Structural diagnostics only: distinguish a field outside the ranked
    // section, an alternative editor type and a closed owned editor trigger.
    // Never read a text-field value, preview, accessible description or
    // arbitrary button content to diagnose the unavailable editor.
    const textStructureDiagnostic = () => {
        if (category !== "Personalization" || route !== "https://chatgpt.com/settings/personalization" || popup)
            return { detail: "", evidence: false };
        const clamp = (n) => Math.min(n, 99);
        const count = (selector, scope = document) => {
            const all = Array.from(scope.querySelectorAll(selector)).filter(outsideNav);
            return `${clamp(all.filter(visible).length)}/${clamp(all.length)}`;
        };
        const native = 'textarea,input[type="text"],input:not([type])';
        const editor = '[role="textbox"],[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]';
        const triggers = Array.from(document.querySelectorAll('button,[role="button"]')).filter(n => outsideNav(n) && visible(n));
        if (triggers.length > 350)
            return { detail: "; structure=over-budget", evidence: false };
        // XPath returns only exact matching static label elements; no account
        // instruction or preview string is projected into this diagnostic.
        const result = document.evaluate(".//*[not(*) and normalize-space(text())='Custom Instructions']", document.body, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
        if (result.snapshotLength > 40)
            return { detail: "; structure=over-budget", evidence: false };
        const labels = [];
        for (let i = 0; i < result.snapshotLength; i++) {
            const n = result.snapshotItem(i);
            if (n instanceof Element && visible(n) && outsideNav(n) && !n.closest('textarea,input,[contenteditable],[role="textbox"]'))
                labels.push(n);
        }
        const exactTrigger = triggers.filter(n => n.getAttribute("aria-label") === "Custom Instructions" ||
            labels.some(labelNode => n.contains(labelNode) || Boolean(labelNode.id && document.querySelectorAll('#' + CSS.escape(labelNode.id)).length === 1 &&
                (n.getAttribute("aria-labelledby") || "").split(/\s+/u).includes(labelNode.id))));
        const dialogTrigger = exactTrigger.filter(n => n.getAttribute("aria-haspopup") === "dialog" || [...(n.getAttribute("aria-controls") || "").split(/\s+/u), ...(n.getAttribute("aria-owns") || "").split(/\s+/u)].some(id => id && document.querySelectorAll('#' + CSS.escape(id)).length === 1 && document.getElementById(id)?.matches('[role="dialog"]')));
        const closedTriggers = dialogTrigger.filter(n => n.getAttribute("aria-expanded") === "false" || n.getAttribute("data-state") === "closed");
        // Generic sibling buttons are counted only as possible row evidence;
        // they are NOT eligible for activation or owner promotion here.
        const rowButtons = new Set();
        for (const labelNode of labels)
            for (let ancestor = labelNode.parentElement, depth = 0; ancestor && ancestor !== document.body && depth < 5 && outsideNav(ancestor); ancestor = ancestor.parentElement, depth++) {
                const buttons = triggers.filter(n => ancestor.contains(n));
                if (buttons.length === 1) {
                    rowButtons.add(buttons[0]);
                    break;
                }
                if (buttons.length > 1)
                    break;
            }
        return { detail: `; structure: native=${count(native)}; scoped=${region ? count(native, region) : "0/0"}; alt=${count(editor)}; labels=${clamp(labels.length)}; scoped-labels=${clamp(labels.filter(n => region?.contains(n)).length)}; triggers=${clamp(exactTrigger.length)}; dialog=${clamp(dialogTrigger.length)}; closed=${clamp(closedTriggers.length)}; row=${clamp(rowButtons.size)}`, evidence: labels.length > 0 || exactTrigger.length > 0 };
    };
    const textEvidence = () => {
        if (category !== "Personalization" || popup || route !== "https://chatgpt.com/settings/personalization" || !region ||
            Date.now() >= input.expiresAt || canonicalSettingsAction(location.href) !== route || !heading.isConnected || !region.isConnected ||
            !region.contains(heading) || !visible(heading) || display(heading) !== "Personalization" || livePopups().length)
            return null;
        const liveHeadings = shown(document, 'h1,[role="heading"][aria-level="1"]').filter(n => categoryIndex(display(n)) >= 0);
        if (liveHeadings.length !== 1 || liveHeadings[0] !== heading)
            return null;
        const fieldNodes = shown(region, 'textarea,input[type="text"],input:not([type])').filter((n) => (n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement) && outsideNav(n));
        textDiagnostic = `field=${Math.min(fieldNodes.length, 99)}; associated=0; form=0; save=0`;
        if (fieldNodes.length > 30)
            return null;
        const exact = (n) => display(n) === "Custom Instructions";
        const associated = (n) => {
            const by = Array.from(n.labels ?? []).filter(visible), ids = (n.getAttribute("aria-labelledby") || "").split(/\s+/u).filter(Boolean);
            const linked = ids.length === 1 && document.querySelectorAll('#' + CSS.escape(ids[0])).length === 1 ? document.getElementById(ids[0]) : null;
            return n.getAttribute("aria-label") === "Custom Instructions" || by.length === 1 && exact(by[0]) || Boolean(linked && visible(linked) && region.contains(linked) && exact(linked));
        };
        const candidates = fieldNodes.filter(associated);
        textDiagnostic = `field=${fieldNodes.length}; associated=${candidates.length}; form=0; save=0`;
        if (candidates.length !== 1)
            return null;
        const field = candidates[0], form = field.form;
        if (field.disabled || field.readOnly || field.maxLength < 1 || field.maxLength > 8192 || !form || !region.contains(form) || !form.contains(field) || !visible(form) || !outsideNav(form))
            return null;
        textDiagnostic = `field=${fieldNodes.length}; associated=1; form=1; save=0`;
        const elements = Array.from(form.elements);
        if (elements.length > 10 || elements.some(n => n !== field && !(n instanceof HTMLButtonElement)))
            return null;
        const saves = shown(form, "button").filter((n) => n instanceof HTMLButtonElement && n.form === form && label(n) === "Save");
        textDiagnostic = `field=${fieldNodes.length}; associated=1; form=1; save=${saves.length}`;
        if (saves.length !== 1 || saves[0].closest('a,area,[href],[target],[role="link"]') || saves[0].hasAttribute("formaction") || saves[0].hasAttribute("formtarget") || saves[0].hasAttribute("formmethod") || saves[0].hasAttribute("formenctype") || saves[0].hasAttribute("formnovalidate") || saves[0].querySelector('button,input,select,textarea,a,[href],[role="button"]'))
            return null;
        // Unknown additional controls, including semantic ARIA controls, can
        // make a Save commit unrelated account changes. Refuse such forms.
        if (shown(form, 'input,textarea,select,button,[contenteditable],[role="button"],[role="switch"],[role="checkbox"],[role="combobox"]').some(n => n !== field && n !== saves[0] && !(n instanceof HTMLButtonElement && n.form === form && label(n) === "Cancel" && n.type === "button")))
            return null;
        const save = saves[0];
        if (form.getAttribute("aria-busy") === "true" || save.getAttribute("aria-busy") === "true" || field.getAttribute("aria-busy") === "true")
            return null;
        // A native submit must never use a GET query or a different target.
        // JavaScript-controlled type=button needs no browser form navigation.
        if (save.type !== "button" && (save.type !== "submit" || form.method !== "post" || form.target && form.target !== "_self" || canonicalSettingsAction(form.action) !== route))
            return null;
        textDiagnostic += `; clean=${disabled(save) ? 1 : 0}`;
        return { field, form, save };
    };
    // Connected-app read-only catalogue. Every projected name belongs to an
    // exact verified development-app settings link in one section-owned row
    // cluster. No link, internal app ID, permission value or other row text
    // enters the receipt. There is intentionally no navigation or mutation.
    function pluginCatalogEvidence() {
        const counts = { region: 0, lists: 0, labelled: 0, rows: 0, linked: 0, permissionLabels: 0, ambiguous: 0, globalLinks: 0, regionLinks: 0, outerLinks: 0, sectionOwned: 0, rowCluster: 0, clusterRows: 0, duplicateLinks: 0, named: 0, unnamed: 0, headingRows: 0, markedRows: 0, uniqueTextRows: 0, linkTextRows: 0, linkAriaRows: 0, linkLinkedRows: 0, siblingNamed: 0, ambiguousTitles: 0, primaryTitle: 0, primaryCandidates: 0, primaryDescriptions: 0, primaryPairs: 0, primaryName: 0, primaryPart: 0, primaryDetail: 0, primaryAll: 0 };
        let names = [];
        let entries = [];
        const diagnostic = () => ({ names, entries, detail: `plugin-catalog: region=${counts.region}; lists=${counts.lists}; labelled=${counts.labelled}; rows=${counts.rows}; linkedRows=${counts.linked}; permissionLabels=${counts.permissionLabels}; ambiguous=${counts.ambiguous}; globalLinks=${counts.globalLinks}; regionLinks=${counts.regionLinks}; outerLinks=${counts.outerLinks}; sectionOwned=${counts.sectionOwned}; rowCluster=${counts.rowCluster}; clusterRows=${counts.clusterRows}; duplicateLinks=${counts.duplicateLinks}; named=${counts.named}; unnamed=${counts.unnamed}; headings=${counts.headingRows}; markedTitle=${counts.markedRows}; uniqueText=${counts.uniqueTextRows}; linkText=${counts.linkTextRows}; linkAria=${counts.linkAriaRows}; linkLinked=${counts.linkLinkedRows}; siblingNamed=${counts.siblingNamed}; ambiguousTitle=${counts.ambiguousTitles}; primaryTitle=${counts.primaryTitle}; primaryGates=${counts.primaryCandidates}/${counts.primaryDescriptions}/${counts.primaryPairs}/${counts.primaryName}/${counts.primaryPart}/${counts.primaryDetail}/${counts.primaryAll}` });
        if (category !== "Plugins" || popup || !visible(heading) || !navRoot)
            return diagnostic();
        // First prove actual visible exact source-known settings links outside
        // navigation, independently of the ranked content region. Names are
        // examined only after the full cluster and region ownership are proven.
        const exactPluginLink = (link) => {
            if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") || link.target && link.target !== "_self")
                return false;
            try {
                const u = new URL(link.href);
                return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash &&
                    /^\/settings\/plugins-settings\/plugin_(?:asdk_app_|connector_(?:1p_)?)[a-f0-9]{24,64}$/u.test(u.pathname);
            }
            catch {
                return false;
            }
        };
        const globalCandidates = shown(document, 'a[href^="/settings/plugins-settings/plugin_asdk_app_"],a[href^="https://chatgpt.com/settings/plugins-settings/plugin_asdk_app_"],a[href^="/settings/plugins-settings/plugin_connector_"],a[href^="https://chatgpt.com/settings/plugins-settings/plugin_connector_"]').filter(outsideNav).filter(exactPluginLink);
        counts.globalLinks = Math.min(globalCandidates.length, 99);
        counts.regionLinks = Math.min(globalCandidates.filter(link => region?.contains(link)).length, 99);
        counts.outerLinks = Math.min(globalCandidates.filter(link => !region?.contains(link)).length, 99);
        if (globalCandidates.length > 80) {
            counts.ambiguous = 1;
            return diagnostic();
        }
        const seenGlobal = new Set(globalCandidates.map(link => link.href));
        counts.duplicateLinks = globalCandidates.length - seenGlobal.size;
        // A cluster never provides a new action/content scope. Every
        // candidate must belong to one exact heading-owned settings layout,
        // bounded before body or a second H1. Do not accept a detached sidebar
        // or unrelated document area simply because it uses the same URL family.
        if (globalCandidates.length) {
            let owner = null;
            for (let ancestor = heading.parentElement, depth = 0; ancestor && ancestor !== document.body && depth < 16 && outsideNav(ancestor); ancestor = ancestor.parentElement, depth++) {
                const heads = shown(ancestor, 'h1,[role="heading"][aria-level="1"]').filter(outsideNav);
                if (heads.length !== 1 || heads[0] !== heading)
                    break;
                if (globalCandidates.every(link => ancestor.contains(link))) {
                    owner = ancestor;
                    break;
                }
                if (ancestor.contains(navRoot))
                    break;
            }
            if (owner) {
                counts.sectionOwned = globalCandidates.length;
                if (globalCandidates.length >= 2 && counts.duplicateLinks === 0) {
                    let cluster = null;
                    for (let ancestor = globalCandidates[0].parentElement, depth = 0; ancestor && owner.contains(ancestor) && depth < 12; ancestor = ancestor.parentElement, depth++) {
                        if (ancestor.contains(heading) || ancestor.contains(navRoot))
                            break;
                        if (globalCandidates.every(link => ancestor.contains(link))) {
                            cluster = ancestor;
                            break;
                        }
                    }
                    if (cluster) {
                        const rowChildren = Array.from(cluster.children).filter(child => globalCandidates.some(link => child.contains(link)));
                        if (rowChildren.length === globalCandidates.length && rowChildren.every(child => globalCandidates.filter(link => child.contains(link)).length === 1)) {
                            counts.rowCluster = 1;
                            counts.clusterRows = rowChildren.length;
                            if (region && globalCandidates.every(link => region.contains(link)) && region.contains(cluster)) {
                                const appName = (value) => {
                                    const name = bounded(value);
                                    if (!name || !/\p{L}/u.test(name) || /(?:plugin_(?:asdk_app_|connector_(?:1p_)?)|[a-f0-9]{24,}|(?:https?:\/\/|@))/iu.test(name) ||
                                        /^(?:Settings|Manage|Configure|Details|Open|Connect|Disconnect|Enable|Disable|Permission|Permissions|Connected|Installed|Enabled|Disabled|Active|Inactive|Allow|Deny|Always|Never|Automatic|Ask|Ayarlar|Yönet|Ayrıntılar|Bağla|Bağlantıyı kes|Bağlı|Yüklü|Etkin|Devre dışı)$/iu.test(name) ||
                                        /\b(?:always allow|always ask|ask each time|ask every time|never allow|permission|permissions|disconnect|grant access|revoke access|open settings|manage app)\b/iu.test(name) ||
                                        /^(?:Connected (?:to|with)|Installed (?:on|in)|Bağlı olduğu|Bağlantı kuruldu|Yüklendiği yer)\b/iu.test(name))
                                        return "";
                                    return name;
                                };
                                const renderedParts = (root, row) => {
                                    if (!row.contains(root) || !visible(root))
                                        return null;
                                    const bounds = root.getBoundingClientRect(), rowBounds = row.getBoundingClientRect(), parts = [];
                                    const transparent = (value) => value === "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/iu.test(value) || /\/\s*0(?:\.0+)?%?\s*\)$/u.test(value);
                                    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
                                    let count = 0;
                                    for (let text = walker.nextNode(); text && count < 80; text = walker.nextNode(), count++) {
                                        const parent = text.parentElement, raw = text.nodeValue || "";
                                        if (!parent || !normalize(raw) || !visible(parent) || parent.closest("script,style,template,textarea,[contenteditable]"))
                                            continue;
                                        let clear = true;
                                        const style = getComputedStyle(parent);
                                        if (parseFloat(style.fontSize) <= 0 || transparent(style.color) || transparent(style.webkitTextFillColor))
                                            continue;
                                        for (let el = parent; el; el = el.parentElement) {
                                            const s = getComputedStyle(el);
                                            if (s.display === "none" || s.visibility !== "visible" || Number(s.opacity) === 0 || s.contentVisibility === "hidden" || s.clipPath !== "none" || s.clip !== "auto") {
                                                clear = false;
                                                break;
                                            }
                                        }
                                        if (!clear)
                                            continue;
                                        const range = document.createRange();
                                        range.selectNodeContents(text);
                                        const actual = Array.from(range.getClientRects()).some(rect => {
                                            let left = Math.max(rect.left, bounds.left, rowBounds.left), right = Math.min(rect.right, bounds.right, rowBounds.right), top = Math.max(rect.top, bounds.top, rowBounds.top), bottom = Math.min(rect.bottom, bounds.bottom, rowBounds.bottom);
                                            for (let el = parent; el; el = el.parentElement) {
                                                const s = getComputedStyle(el), b = el.getBoundingClientRect();
                                                if (/^(?:hidden|clip|scroll|auto)$/u.test(s.overflowX)) {
                                                    left = Math.max(left, b.left);
                                                    right = Math.min(right, b.right);
                                                }
                                                if (/^(?:hidden|clip|scroll|auto)$/u.test(s.overflowY)) {
                                                    top = Math.max(top, b.top);
                                                    bottom = Math.min(bottom, b.bottom);
                                                }
                                                if (right <= left || bottom <= top)
                                                    return false;
                                            }
                                            return right > left && bottom > top;
                                        });
                                        if (actual)
                                            parts.push(bounded(raw));
                                    }
                                    return count < 80 ? parts : null;
                                };
                                const exactName = (link, row) => {
                                    const direct = display(link), aria = link.getAttribute("aria-label"), linked = link.getAttribute("aria-labelledby"), title = link.getAttribute("title");
                                    let accessible = "", linkedProof = false;
                                    if (aria !== null) {
                                        accessible = appName(aria);
                                        if (!accessible)
                                            return "";
                                    }
                                    if (linked !== null) {
                                        const ids = linked.split(/\s+/u).filter(Boolean);
                                        if (ids.length !== 1)
                                            return "";
                                        const matches = document.querySelectorAll('#' + CSS.escape(ids[0]));
                                        const target = matches.length === 1 ? matches[0] : null;
                                        if (!target || !row.contains(target) || !visible(target) || !outsideNav(target))
                                            return "";
                                        const named = appName(display(target)), parts = renderedParts(target, row);
                                        if (!named || !parts || parts.length !== 1 || parts[0] !== named || accessible && accessible !== named)
                                            return "";
                                        accessible = named;
                                        linkedProof = true;
                                    }
                                    const parts = renderedParts(link, row);
                                    if (!parts)
                                        return "";
                                    if (accessible) {
                                        // Explicit names still need one positive exact visible
                                        // text range in the link or its exact associated label.
                                        if (parts.filter(part => part === accessible).length !== 1 && !(linkedProof && parts.length === 0))
                                            return "";
                                    }
                                    else {
                                        if (parts.length !== 1 || parts[0] !== direct)
                                            return "";
                                        accessible = appName(parts[0]);
                                        if (!accessible)
                                            return "";
                                    }
                                    if (title !== null && appName(title) !== accessible)
                                        return "";
                                    return accessible;
                                };
                                // The exact observed primary/description pair remains
                                // legitimate in the detached settings view even when its
                                // Range is clipped outside the current scroll viewport.
                                // Only this proven pair may use DOM-rendered text evidence;
                                // arbitrary sibling labels still require renderedParts.
                                const primaryPairText = (link, title, description) => {
                                    // innerText on the exact independent pair is the layout
                                    // evidence. A detached WebContents may have no painted
                                    // Range; inspect only this pair's bounded owned text nodes.
                                    const clean = (target) => {
                                        const displayed = normalize(target.innerText || "");
                                        if (!displayed || displayed.length > 600 || !visible(target))
                                            return false;
                                        const pieces = [];
                                        let scanned = 0;
                                        const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
                                        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
                                            if (++scanned > 80)
                                                return false;
                                            const parent = text.parentElement, raw = text.nodeValue || "";
                                            if (!parent || !normalize(raw))
                                                continue;
                                            if (parent.closest('script,style,template,textarea,[contenteditable],[hidden],[inert],[aria-hidden="true"]'))
                                                return false;
                                            for (let element = parent; element && link.contains(element); element = element.parentElement) {
                                                const style = getComputedStyle(element);
                                                if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0 || style.contentVisibility === "hidden" ||
                                                    Boolean(style.clipPath && style.clipPath !== "none") || Boolean(style.clip && style.clip !== "auto"))
                                                    return false;
                                            }
                                            const style = getComputedStyle(parent), transparent = (value) => value === "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/iu.test(value) || /\/\s*0(?:\.0+)?%?\s*\)$/u.test(value);
                                            if (parseFloat(style.fontSize) <= 0 || transparent(style.color) || transparent(style.webkitTextFillColor))
                                                return false;
                                            pieces.push(raw);
                                        }
                                        return pieces.length > 0 && normalize(pieces.join("")) === displayed;
                                    };
                                    let allOwned = true, scanned = 0;
                                    const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
                                    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
                                        if (++scanned > 100)
                                            return null;
                                        const parent = text.parentElement, raw = text.nodeValue || "";
                                        if (!parent || !normalize(raw) || title.contains(parent) || description.contains(parent))
                                            continue;
                                        // Decorative SVG or explicitly hidden text is not a
                                        // third visible field; other text makes the pair ambiguous.
                                        if (parent.closest('svg,[hidden],[inert],[aria-hidden="true"]'))
                                            continue;
                                        allOwned = false;
                                    }
                                    return { nameProof: clean(title), detailProof: clean(description), allOwned };
                                };
                                // The actual connected-app settings row uses a linked title
                                // DIV with exact typography tokens next to a separate
                                // description DIV. Both are independently rendered; do not
                                // concatenate status, account or permission strings into a name.
                                const primaryTitle = (link, row) => {
                                    if (!row.contains(link))
                                        return { status: "conflict" };
                                    const candidates = shown(link, 'div.text-default.font-medium.break-words').filter(n => outsideNav(n) && !n.querySelector('a,button,input,textarea,select,[role="button"],[role="link"],[contenteditable]'));
                                    const descriptions = shown(link, 'div.text-xs.leading-4.text-secondary').filter(n => outsideNav(n) && !n.querySelector('a,button,input,textarea,select,[role="button"],[role="link"],[contenteditable]'));
                                    counts.primaryCandidates += candidates.length;
                                    counts.primaryDescriptions += descriptions.length;
                                    if (!candidates.length)
                                        return { status: "absent" };
                                    if (candidates.length !== 1 || descriptions.length !== 1 || candidates[0].parentElement !== descriptions[0].parentElement || candidates[0].contains(descriptions[0]) || descriptions[0].contains(candidates[0]))
                                        return { status: "conflict" };
                                    counts.primaryPairs++;
                                    const node = candidates[0], description = descriptions[0], name = appName(display(node)), evidence = primaryPairText(link, node, description);
                                    const nameProof = Boolean(name && evidence?.nameProof);
                                    const detailProof = Boolean(evidence?.detailProof), allProof = Boolean(evidence?.allOwned);
                                    if (name)
                                        counts.primaryName++;
                                    if (nameProof)
                                        counts.primaryPart++;
                                    if (detailProof)
                                        counts.primaryDetail++;
                                    if (allProof)
                                        counts.primaryAll++;
                                    if (!name || !nameProof || !detailProof || !allProof)
                                        return { status: "conflict" };
                                    for (const attr of ["aria-label", "title"]) {
                                        const actual = link.getAttribute(attr);
                                        if (actual !== null && bounded(actual) !== name && !titleAction(actual))
                                            return { status: "conflict" };
                                    }
                                    const labelled = link.getAttribute("aria-labelledby");
                                    if (labelled !== null) {
                                        const ids = labelled.split(/\s+/u).filter(Boolean);
                                        if (ids.length !== 1 || document.querySelectorAll('#' + CSS.escape(ids[0])).length !== 1 || document.getElementById(ids[0]) !== node)
                                            return { status: "conflict" };
                                    }
                                    counts.primaryTitle++;
                                    return { status: "valid", name };
                                };
                                const titleAction = (value) => /^(?:Settings|App settings|Plugin settings|Open settings|Manage|Manage app|Configure|Details|Ayarlar|Uygulama ayarları|Eklenti ayarları|Yönet|Ayrıntılar)$/iu.test(bounded(value));
                                const siblingName = (link, row) => {
                                    const headingNodes = shown(row, 'h2,h3,h4,h5,h6,[role="heading"][aria-level]').filter(n => outsideNav(n) && !link.contains(n) && !n.contains(link));
                                    const markedNodes = shown(row, '[data-app-name],[data-plugin-name],[data-app-title],[data-plugin-title],[data-testid="app-name"],[data-testid="plugin-name"],[data-testid="app-title"],[data-testid="plugin-title"],[data-slot="card-title"]').filter(n => outsideNav(n) && !link.contains(n) && !n.contains(link));
                                    const validTitle = (node) => {
                                        if (node.closest('a,button,input,select,textarea,[role="button"],[role="link"],[contenteditable]') || node.querySelector('a,button,input,select,textarea,[role="button"],[role="link"],[contenteditable]'))
                                            return "";
                                        const name = appName(display(node)), parts = renderedParts(node, row);
                                        return name && parts?.length === 1 && parts[0] === name ? name : "";
                                    };
                                    const headings = headingNodes.map(node => ({ node, name: validTitle(node) })).filter(x => x.name);
                                    const marked = markedNodes.map(node => ({ node, name: validTitle(node) })).filter(x => x.name);
                                    if (headings.length)
                                        counts.headingRows++;
                                    if (marked.length)
                                        counts.markedRows++;
                                    const rowParts = renderedParts(row, row);
                                    if (rowParts && rowParts.filter(part => appName(part)).length === 1)
                                        counts.uniqueTextRows++;
                                    const linkParts = renderedParts(link, row);
                                    if (linkParts?.some(part => Boolean(part)))
                                        counts.linkTextRows++;
                                    if (link.hasAttribute("aria-label"))
                                        counts.linkAriaRows++;
                                    if (link.hasAttribute("aria-labelledby"))
                                        counts.linkLinkedRows++;
                                    const candidates = [...new Map([...headings, ...marked].map(x => [x.node, x])).values()];
                                    if (candidates.length === 0)
                                        return { status: "absent" };
                                    if (candidates.length > 1) {
                                        counts.ambiguousTitles++;
                                        return { status: "conflict" };
                                    }
                                    const name = candidates[0].name;
                                    // A separate exact title is not enough if the link itself
                                    // explicitly identifies another app. A known generic
                                    // Settings action label is not an app identity.
                                    for (const attr of ["aria-label", "title"]) {
                                        const value = link.getAttribute(attr);
                                        if (value !== null && bounded(value) !== name && !titleAction(value))
                                            return { status: "conflict" };
                                    }
                                    const linked = link.getAttribute("aria-labelledby");
                                    if (linked !== null) {
                                        const ids = linked.split(/\s+/u).filter(Boolean);
                                        if (ids.length !== 1)
                                            return { status: "conflict" };
                                        const matches = document.querySelectorAll('#' + CSS.escape(ids[0]));
                                        const target = matches.length === 1 ? matches[0] : null;
                                        if (!target || !row.contains(target) || !visible(target) || !outsideNav(target))
                                            return { status: "conflict" };
                                        const text = display(target), parts = renderedParts(target, row);
                                        if (!parts || parts.length !== 1 || parts[0] !== text || text !== name && !titleAction(text))
                                            return { status: "conflict" };
                                    }
                                    if (!linkParts || linkParts.some(part => part && /\p{L}/u.test(part) && part !== name && !titleAction(part)))
                                        return { status: "conflict" };
                                    return { status: "valid", name };
                                };
                                const proposed = rowChildren.map(row => {
                                    const link = globalCandidates.find(link => row.contains(link));
                                    const sibling = siblingName(link, row), direct = exactName(link, row), primary = primaryTitle(link, row);
                                    if (sibling.status === "conflict" || primary.status === "conflict")
                                        return "";
                                    if (primary.status === "valid") {
                                        if (direct && direct !== primary.name || sibling.status === "valid" && sibling.name !== primary.name)
                                            return "";
                                        return primary.name;
                                    }
                                    if (direct)
                                        return sibling.status === "valid" && sibling.name !== direct ? "" : direct;
                                    if (sibling.status === "valid") {
                                        counts.siblingNamed++;
                                        return sibling.name;
                                    }
                                    return "";
                                });
                                names = proposed.filter(name => Boolean(name) && proposed.filter(other => equal(other, name)).length === 1);
                                entries = proposed.flatMap((name, index) => names.includes(name) ? [{ name, link: globalCandidates.find(link => rowChildren[index].contains(link)) }] : []);
                                counts.named = names.length;
                                counts.unnamed = proposed.length - names.length;
                            }
                        }
                        else
                            counts.ambiguous = 1;
                    }
                }
            }
        }
        if (!region || !region.contains(heading))
            return diagnostic();
        counts.region = 1;
        const catalogLabel = (value) => /^(?:Connected apps|Installed apps|Connected plugins|Bağlı uygulamalar|Yüklü uygulamalar|Bağlı eklentiler)$/u.test(value);
        const permissionLabel = (value) => /^(?:Permission|Permissions|İzin|İzinler)$/u.test(value);
        const containers = shown(region, 'ul,ol,[role="list"],table,[role="table"]').filter(outsideNav);
        counts.lists = Math.min(containers.length, 99);
        if (containers.length > 60) {
            counts.ambiguous = 1;
            return diagnostic();
        }
        const labelled = containers.filter(container => {
            const ids = (container.getAttribute("aria-labelledby") || "").split(/\s+/u).filter(Boolean);
            if (ids.length !== 1)
                return false;
            const matches = document.querySelectorAll('#' + CSS.escape(ids[0])), label = matches.length === 1 ? matches[0] : null;
            return Boolean(label && region.contains(label) && outsideNav(label) && visible(label) && catalogLabel(display(label)));
        });
        counts.labelled = labelled.length;
        if (labelled.length !== 1) {
            counts.ambiguous = labelled.length > 1 ? 1 : 0;
            return diagnostic();
        }
        const container = labelled[0];
        const rowSelector = container.matches('table,[role="table"]') ? 'tr,[role="row"]' : 'li,[role="listitem"]';
        const rows = shown(container, rowSelector).filter(row => outsideNav(row) && row.closest('ul,ol,[role="list"],table,[role="table"]') === container &&
            !row.parentElement?.closest(rowSelector) && !row.matches('tr:has(th),[role="row"]:has([role="columnheader"])'));
        counts.rows = Math.min(rows.length, 99);
        if (rows.length > 80) {
            counts.ambiguous = 1;
            return diagnostic();
        }
        const linksFor = (row) => shown(row, 'a[href]').filter(exactPluginLink);
        const seenLinks = new Set();
        for (const row of rows) {
            const links = linksFor(row);
            if (links.length !== 1) {
                if (links.length > 1)
                    counts.ambiguous = 1;
                continue;
            }
            const href = links[0].href;
            if (seenLinks.has(href)) {
                counts.ambiguous = 1;
                continue;
            }
            seenLinks.add(href);
            counts.linked++;
            // Only the presence of an exact field label on the same semantic row
            // is counted; connection status/permission choices are not inferred.
            const labels = shown(row, 'dt,label,[data-setting-label]').filter(node => outsideNav(node) && permissionLabel(display(node)));
            if (labels.length === 1)
                counts.permissionLabels++;
            else if (labels.length > 1)
                counts.ambiguous = 1;
        }
        return diagnostic();
    }
    const languageField = (name) => (category === "General" || category === "Voice") && /^(?:App language|Language|Display language|Spoken language|Uygulama dili|Dil|Görüntüleme dili|Konuşma dili)$/iu.test(name);
    const stripLanguageDirection = (value) => {
        // Direction isolates and embeddings are ordinary wrappers around
        // multilingual text. Only remove balanced non-overriding wrappers;
        // directional overrides, unmatched closers and arbitrary controls fail.
        const stack = [];
        let plain = "";
        for (const ch of value) {
            if (ch === "\u202d" || ch === "\u202e")
                return "";
            if (["\u202a", "\u202b", "\u2066", "\u2067", "\u2068"].includes(ch)) {
                stack.push(ch === "\u202a" || ch === "\u202b" ? "\u202c" : "\u2069");
                continue;
            }
            if (ch === "\u202c" || ch === "\u2069") {
                if (stack.pop() !== ch)
                    return "";
                continue;
            }
            if (ch === "\u200e" || ch === "\u200f" || ch === "\u061c")
                continue;
            plain += ch;
        }
        return stack.length ? "" : plain;
    };
    const languageName = (value) => {
        const name = bounded(stripLanguageDirection(value));
        return name && safeChoice(name) && /\p{L}/u.test(name) && /^[\p{L}\p{M}\p{Zs}\p{Nd}()（）.,'’·・\-–]+$/u.test(name) &&
            !/\b(?:start|open|click|preview|play|call|record|test|navigate|manage|account|settings|cancel|save|reset|remove|disconnect)\b/iu.test(name) ? name : "";
    };
    // Some multilingual option renderers have no HTMLElement.innerText.
    // Accept fallback text only where a real rendered range belongs to
    // this exact visible semantic option. Generated CSS text is diagnostic
    // or conflicting evidence only; it cannot independently admit a row.
    const renderedLanguageEvidence = (node) => {
        const stats = { tagOption: node instanceof HTMLOptionElement ? 1 : 0, child: 0, range: 0, pseudo: 0, title: node.hasAttribute("title") ? 1 : 0, lang: node.hasAttribute("lang") ? 1 : 0 };
        const elements = Array.from(node.querySelectorAll("*"));
        stats.child = Math.min(elements.length, 99);
        if (elements.length > 80)
            return { name: "", stats };
        const candidates = [];
        const generated = [];
        const visual = (element) => {
            if (!visible(element))
                return false;
            for (let n = element; n; n = n.parentElement) {
                const s = getComputedStyle(n);
                if (s.display === "none" || s.visibility !== "visible" || Number(s.opacity) === 0 || s.contentVisibility === "hidden" ||
                    s.clipPath !== "none" || s.clip !== "auto")
                    return false;
            }
            return true;
        };
        const box = node.getBoundingClientRect();
        const textVisible = (element) => {
            const s = getComputedStyle(element);
            const transparent = (value) => value === "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/iu.test(value) || /\/\s*0(?:\.0+)?%?\s*\)$/u.test(value);
            return parseFloat(s.fontSize) > 0 && !transparent(s.color) && !transparent(s.webkitTextFillColor);
        };
        const unClipped = (r, parent) => {
            let left = Math.max(r.left, box.left), right = Math.min(r.right, box.right), top = Math.max(r.top, box.top), bottom = Math.min(r.bottom, box.bottom);
            for (let element = parent; element; element = element.parentElement) {
                const s = getComputedStyle(element), b = element.getBoundingClientRect();
                if (/^(?:hidden|clip|scroll|auto)$/u.test(s.overflowX)) {
                    left = Math.max(left, b.left);
                    right = Math.min(right, b.right);
                }
                if (/^(?:hidden|clip|scroll|auto)$/u.test(s.overflowY)) {
                    top = Math.max(top, b.top);
                    bottom = Math.min(bottom, b.bottom);
                }
                if (right <= left || bottom <= top)
                    return false;
            }
            return right > left && bottom > top;
        };
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let count = 0;
        for (let text = walker.nextNode(); text && count < 120; text = walker.nextNode(), count++) {
            const parent = text.parentElement, raw = text.nodeValue || "";
            if (!parent || !normalize(raw) || !visual(parent) || !textVisible(parent) || parent.closest("script,style,template,textarea,[contenteditable]"))
                continue;
            const range = document.createRange();
            range.selectNodeContents(text);
            const shown = Array.from(range.getClientRects()).some(r => r.width > 0 && r.height > 0 && unClipped(r, parent));
            if (shown) {
                stats.range++;
                const name = languageName(raw);
                if (!name)
                    return { name: "", stats };
                candidates.push(name);
            }
        }
        if (count >= 120)
            return { name: "", stats };
        for (const element of [node, ...elements]) {
            if (!visual(element))
                continue;
            for (const pseudo of ["::before", "::after"]) {
                const style = getComputedStyle(element, pseudo), content = style.content;
                if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0 || parseFloat(style.fontSize) <= 0 || !content || content === "none" || content === "normal" || content === '""')
                    continue;
                // A resolved, single quoted CSS text literal only; no image, URL,
                // counter, raw attributes or generated markup is projected.
                if (!content.startsWith('"') || !content.endsWith('"'))
                    return { name: "", stats };
                let raw;
                try {
                    raw = JSON.parse(content);
                }
                catch {
                    return { name: "", stats };
                }
                if (typeof raw !== "string" || !normalize(raw))
                    continue;
                stats.pseudo++;
                const name = languageName(raw);
                if (!name)
                    return { name: "", stats };
                generated.push(name);
            }
        }
        const unique = [...new Set(candidates)];
        return { name: unique.length === 1 && generated.every(name => name === unique[0]) ? unique[0] : "", stats };
    };
    const optionPresentation = (node, field) => {
        const standard = label(node), rawAria = node.getAttribute("aria-label") || "", rawVisible = node.innerText || "";
        const explicitLinked = node.getAttribute("aria-labelledby");
        const refs = (explicitLinked || "").split(/\s+/u).filter(Boolean);
        const linkedNodes = refs.map(id => document.querySelectorAll('#' + CSS.escape(id)));
        const validLinks = explicitLinked === null || refs.length > 0 && refs.length <= 8 && new Set(refs).size === refs.length && linkedNodes.every(nodes => nodes.length === 1 && visible(nodes[0]));
        const linkedLabel = validLinks && explicitLinked !== null ? linkedNodes.map(nodes => nodes[0].innerText || "").join(" ") : "";
        const raw = rawAria || linkedLabel || rawVisible;
        const rejected = () => ({ name: "", reason: !normalize(raw) ? "empty" : normalize(raw).length > 100 ? "length" : /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/u.test(raw) ? "direction" : /[\u0000-\u001f\u007f]/u.test(normalize(raw)) ? "control" : /@|https?:\/\/|\b\d{7,}\b/iu.test(raw) ? "private" : "unsafe" });
        if (!validLinks || explicitLinked !== null && !normalize(linkedLabel))
            return rejected();
        if (languageField(field)) {
            // When rendered language labels have directional wrappers, recover
            // the actual text, not a guessed language catalog or hidden value.
            // Even ordinary innerText may describe a clipped offscreen option.
            // Require actual positive rendered text evidence at admission and
            // again after focus; scroll discovery alone supplies no click right.
            const fallback = renderedLanguageEvidence(node), ordinary = languageName(rawVisible);
            const actual = fallback.name;
            const rejectedLanguage = () => ({ ...rejected(), rendered: fallback.stats });
            if (!actual || normalize(rawVisible) && ordinary !== actual)
                return rejectedLanguage();
            if (rawAria) {
                const accessible = languageName(rawAria);
                if (!accessible || accessible !== actual)
                    return rejectedLanguage();
            }
            if (explicitLinked !== null && languageName(linkedLabel) !== actual)
                return rejectedLanguage();
            const title = node.getAttribute("title");
            if (title !== null && languageName(title) !== actual)
                return rejectedLanguage();
            return { name: actual, rendered: fallback.stats };
        }
        if (category === "Personalization") {
            const base = /^(?:Base style and tone|Style and tone)$/iu.test(field);
            const levels = /^(?:Warm|Warmth|Enthusiastic|Headers & Lists|Emoji|Visual answers)$/iu.test(field);
            const names = base ? ["Default", "Professional", "Friendly", "Candid", "Quirky", "Efficient", "Cynical"] : levels ? ["More", "Default", "Less"] : [];
            if (names.length) {
                const sl = bounded(rawVisible);
                const primary = names.filter(x => sl === x || sl.startsWith(x + " "));
                // A genuine visible primary leaf must independently prove a split.
                // A compound arbitrary row is never promoted to a guessed option.
                if (primary.length === 1) {
                    const name = primary[0], detail = sl === name ? "" : sl.slice(name.length + 1);
                    const leaves = shown(node, "span,div,p,strong").filter(n => !n.children.length && display(n) === name);
                    if ((!detail || leaves.length === 1) && safeChoice(name) && (!detail || safeChoice(detail)) && (!rawAria || standard === sl || standard === name) && (!standard || standard === sl || standard === name) &&
                        (explicitLinked === null || bounded(linkedLabel) === sl || bounded(linkedLabel) === name))
                        return { name, ...(detail ? { detail } : {}) };
                }
                return rejected();
            }
        }
        if (rawAria && !bounded(rawAria))
            return rejected();
        return standard && safeChoice(standard) ? { name: standard } : rejected();
    };
    const popupOptionState = (node, popup, name, currentValue) => {
        const role = node.getAttribute("role");
        const check = role === "menuitemcheckbox" || popup.getAttribute("aria-multiselectable") === "true" && role === "option";
        const status = role === "option" ? node.getAttribute("aria-selected") : node.getAttribute("aria-checked") ?? node.getAttribute("aria-selected");
        const selected = status === "true" || status === null && Boolean(currentValue) && equal(name, currentValue);
        return { role, check, status, selected };
    };
    // Only this exact provider-visible data-control setting has a separate
    // human confirmation flow. The generic menu cannot mutate this row.
    const privacyEvidence = () => {
        if (category !== "Data controls" || popup || route !== "https://chatgpt.com/settings/data-controls" || canonicalSettingsAction(location.href) !== route ||
            Date.now() >= input.expiresAt || !region || !region.isConnected || !heading.isConnected || !region.contains(heading) || !visible(heading) || display(heading) !== "Data controls" || livePopups().length)
            return null;
        const liveHeadings = shown(document, 'h1,[role="heading"][aria-level="1"]').filter(n => categoryIndex(display(n)) >= 0);
        if (liveHeadings.length !== 1 || liveHeadings[0] !== heading)
            return null;
        const controls = controlsIn(region)?.outer ?? [];
        const named = controls.filter(n => fieldLabel(n, region) === "Improve the model for everyone");
        if (named.length !== 1)
            return null;
        const node = named[0];
        if (!node.matches('input[type="checkbox"],[role="switch"],[role="checkbox"]') || !visible(node) || disabled(node) || !localAction(node) || node.getAttribute("aria-busy") === "true" || node.getAttribute("aria-haspopup") && node.getAttribute("aria-haspopup") !== "false" || node.hasAttribute("aria-expanded"))
            return null;
        const expected = "Improve the model for everyone", aria = node.getAttribute("aria-label"), linked = node.getAttribute("aria-labelledby");
        if (aria !== null && bounded(aria) !== expected)
            return null;
        const ownLabel = display(node);
        let positive = ownLabel === expected;
        const known = (name) => safeLabel("Data controls", name);
        const visibleLabels = known(ownLabel) ? [ownLabel] : [];
        if (linked !== null) {
            const ids = linked.split(/\s+/u).filter(Boolean);
            if (ids.length !== 1)
                return null;
            const matches = document.querySelectorAll('#' + CSS.escape(ids[0]));
            if (matches.length !== 1 || !region.contains(matches[0]) || !visible(matches[0]) || display(matches[0]) !== expected)
                return null;
            visibleLabels.push(expected);
            positive = true;
        }
        if (node instanceof HTMLInputElement) {
            const associated = Array.from(node.labels ?? []).filter(visible);
            for (const item of associated) {
                const name = display(item);
                if (name !== expected)
                    return null;
                visibleLabels.push(name);
                positive = true;
            }
        }
        // Nearby exact field names are proof only inside the bounded row with
        // one semantic control, never the whole settings section. A conflicting
        // visible Work-network/GPC label forbids the consent exception.
        for (let parent = node.parentElement, depth = 0; parent && parent !== region && depth < 7 && outsideNav(parent); parent = parent.parentElement, depth++) {
            const siblings = controlsIn(parent)?.outer ?? [];
            if (siblings.length !== 1 || siblings[0] !== node)
                break;
            const names = shown(parent, 'label,[data-setting-label],h2,h3,p,span,div').filter(n => outsideNav(n) && !n.contains(node) && !node.contains(n)).map(display).filter(known);
            visibleLabels.push(...names);
            if (names.includes(expected))
                positive = true;
        }
        if (!positive || visibleLabels.some(name => name !== expected))
            return null;
        const checked = node.getAttribute("aria-checked");
        if (node instanceof HTMLInputElement && node.type === "checkbox") {
            if (node.indeterminate || checked !== null && checked !== String(node.checked))
                return null;
            return { node, value: node.checked };
        }
        return checked === "true" || checked === "false" ? { node, value: checked === "true" } : null;
    };
    // Archived chats are user-owned records, not generic setting controls.
    // The provider's established UI groups rows (including No project) with
    // separate Unarchive/Delete buttons. Delete is never admitted here.
    const archiveRestoreLabel = /^(?:Unarchive|Unarchive chat|Arşivden çıkar|Arşivden kaldır)$/iu;
    const archiveDeleteLabel = /^(?:Delete|Delete chat|Sil|Sohbeti sil)$/iu;
    const archiveRoute = "https://chatgpt.com/settings/archived-chats";
    const archiveDestination = (node) => {
        try {
            const url = new URL(node.href);
            return url.origin === "https://chatgpt.com" && !url.username && !url.password &&
                /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(url.pathname) ? url.origin + url.pathname.replace(/\/$/u, "") : null;
        }
        catch {
            return null;
        }
    };
    const archiveSemanticRowSelector = 'tr,[role="row"],li,[role="listitem"],[data-sidebar-archive-chatgpt-id]';
    const archiveSemanticRow = (node) => node.matches(archiveSemanticRowSelector);
    const archiveActionFacts = (scope, limit) => {
        const raw = scope.querySelectorAll('button,[role="button"]');
        if (raw.length > limit)
            return null;
        const actions = Array.from(raw).filter((node) => node instanceof HTMLElement && visible(node) && outsideNav(node));
        const restore = actions.filter(node => archiveRestoreLabel.test(label(node))), remove = actions.filter(node => archiveDeleteLabel.test(label(node)));
        const semanticRows = scope.querySelectorAll(archiveSemanticRowSelector);
        if (semanticRows.length > 1200)
            return null;
        return { actions, restore, remove, semanticRows: Array.from(semanticRows).filter(node => visible(node) && outsideNav(node)).length };
    };
    const archiveEmptyLabel = /^(?:No archived chats(?: yet)?|You have no archived chats|Arşivlenmiş sohbet yok|Arşivlenmiş sohbetiniz yok)$/iu;
    const archiveCloudLabel = /^(?:Couldn't load cloud chats|Could not load cloud chats|Bulut sohbetleri yüklenemedi)$/iu;
    const archiveStatusNodes = (scope, limit) => {
        const raw = scope.querySelectorAll('p,span,div,[role="status"],[role="alert"]');
        if (raw.length > limit)
            return null;
        // Match fixed known status text only; do not disclose any other content
        // when diagnosing the document or a candidate section.
        return Array.from(raw).filter(node => visible(node) && outsideNav(node) && (archiveEmptyLabel.test(display(node)) || archiveCloudLabel.test(display(node))))
            .filter(node => !Array.from(node.children).some(child => visible(child) && (archiveEmptyLabel.test(display(child)) || archiveCloudLabel.test(display(child)))));
    };
    const archiveEvidence = () => {
        if (category !== "Archived chats" || popup || route !== archiveRoute || canonicalSettingsAction(location.href) !== route ||
            !heading.isConnected || !visible(heading) || livePopups().length || Date.now() >= input.expiresAt)
            return null;
        const currentHeadings = shown(document, 'h1,[role="heading"][aria-level="1"]').filter(node => categoryIndex(display(node)) >= 0);
        if (currentHeadings.length !== 1 || currentHeadings[0] !== heading || !navRoot)
            return null;
        const documentFacts = archiveActionFacts(document, 1200), documentStatus = archiveStatusNodes(document, 4000);
        const original = region && region.isConnected && region.contains(heading) ? region : null;
        const originalFacts = original ? archiveActionFacts(original, 400) : null;
        let archiveRegion = original ?? heading.parentElement, expanded = !original, scopeMatches = 0;
        const docActions = documentFacts ? [...documentFacts.restore, ...documentFacts.remove] : [];
        const statuses = documentStatus ?? [];
        // Generic settings scope ranking uses known preference labels, which
        // archived rows do not have. Re-derive a read-only content boundary:
        // all exact visible archive pairs/statuses outside nav must fit the
        // smallest same-heading ancestor, with each pair in one distinct
        // semantic row or exact conversation-link row. Never broaden to body,
        // another settings section, or arbitrary conversation/sidebar content.
        const needsExpansion = Boolean(documentFacts && documentStatus &&
            (!originalFacts || docActions.some(node => !original?.contains(node)) || statuses.some(node => !original?.contains(node))));
        const pairedIn = (scope) => {
            if (!documentFacts || documentFacts.restore.length !== documentFacts.remove.length || documentFacts.restore.length > 50)
                return false;
            const seen = [], seenDeletes = [];
            for (const button of documentFacts.restore) {
                let paired = false;
                for (let candidate = button.parentElement, depth = 0; candidate && candidate !== scope && depth < 8; candidate = candidate.parentElement, depth++) {
                    if (!visible(candidate) || !outsideNav(candidate) || candidate.contains(heading) || candidate.contains(navRoot))
                        break;
                    const restores = documentFacts.restore.filter(node => candidate.contains(node)), deletes = documentFacts.remove.filter(node => candidate.contains(node));
                    if (restores.length > 1 || deletes.length > 1)
                        break;
                    if (restores.length !== 1 || restores[0] !== button || deletes.length !== 1)
                        continue;
                    const links = shown(candidate, 'a[href]').filter(node => node instanceof HTMLAnchorElement && Boolean(archiveDestination(node)));
                    if (!archiveSemanticRow(candidate) && links.length !== 1)
                        continue;
                    if (seen.some(node => node.contains(candidate) || candidate.contains(node)) || seenDeletes.includes(deletes[0]))
                        return false;
                    seen.push(candidate);
                    seenDeletes.push(deletes[0]);
                    paired = true;
                    break;
                }
                if (!paired)
                    return false;
            }
            return seen.length === documentFacts.restore.length && seenDeletes.length === documentFacts.remove.length;
        };
        if (needsExpansion && (docActions.length > 0 || statuses.length > 0)) {
            const candidates = [];
            for (let node = heading.parentElement, depth = 0; node && node !== document.body && depth < 16; node = node.parentElement, depth++) {
                if (!outsideNav(node))
                    break;
                const shared = node.contains(navRoot);
                const heads = shown(node, 'h1,[role="heading"][aria-level="1"]').filter(outsideNav);
                if (heads.length === 1 && heads[0] === heading && docActions.every(item => node.contains(item)) && statuses.every(item => node.contains(item)) &&
                    (docActions.length === 0 || pairedIn(node)) && archiveActionFacts(node, 400) && archiveStatusNodes(node, 2400))
                    candidates.push(node);
                if (shared)
                    break;
            }
            scopeMatches = candidates.length;
            // Ancestors of one exact heading form a single chain. Select the
            // smallest satisfying boundary; any new scope is display-only.
            if (candidates.length) {
                archiveRegion = candidates[0];
                expanded = archiveRegion !== original;
            }
        }
        if (!archiveRegion || !archiveRegion.isConnected || !archiveRegion.contains(heading))
            return null;
        const scopeFacts = archiveActionFacts(archiveRegion, 400), scopeStatus = archiveStatusNodes(archiveRegion, 2400);
        const count = (value) => value === undefined ? 999 : Math.min(value, 99);
        const diagnosticFacts = `-dr${count(documentFacts?.restore.length)}-dd${count(documentFacts?.remove.length)}-dn${count(documentFacts?.restore.filter(n => n instanceof HTMLButtonElement).length)}-db${count(documentFacts?.remove.filter(n => n instanceof HTMLButtonElement).length)}-ds${count(documentFacts?.semanticRows)}-sr${count(scopeFacts?.restore.length)}-sd${count(scopeFacts?.remove.length)}-sn${count(scopeFacts?.restore.filter(n => n instanceof HTMLButtonElement).length)}-sb${count(scopeFacts?.remove.filter(n => n instanceof HTMLButtonElement).length)}-ss${count(scopeFacts?.semanticRows)}-dt${count(documentStatus?.length)}-st${count(scopeStatus?.length)}-x${expanded ? 1 : 0}-p${count(scopeMatches)}`;
        if (!scopeFacts || !scopeStatus)
            return { rows: [], empty: false, cloudWarning: false, settled: false, partial: true, region: archiveRegion, diagnostic: "archive-scope-bounded" + diagnosticFacts };
        const { actions, restore: restoreButtons, remove: deleteButtons } = scopeFacts;
        const safeArchiveButton = (node) => node instanceof HTMLButtonElement && visible(node) && !disabled(node) && !node.matches(":disabled") && localAction(node) &&
            !node.form && !["submit", "reset"].includes((node.getAttribute("type") ?? "").toLowerCase()) && !node.hasAttribute("aria-haspopup") && !node.hasAttribute("aria-expanded") && node.getAttribute("aria-busy") !== "true";
        const readTitle = (row) => {
            const links = shown(row, 'a[href]').filter((node) => node instanceof HTMLAnchorElement && !node.hasAttribute("download") &&
                (!node.target || node.target === "_self") && Boolean(archiveDestination(node)) && Boolean(display(node)));
            if (links.length > 1)
                return null;
            const link = links[0];
            if (link) {
                const title = display(link), destination = archiveDestination(link);
                if (!title || !destination)
                    return null;
                const marker = row.getAttribute("data-sidebar-archive-chatgpt-id");
                if (marker !== null && destination.split("/").at(-1) !== marker)
                    return null;
                return { title, link, destination, hrefIdentity: link.href };
            }
            const titles = shown(row, '[data-conversation-title],[data-thread-title-trigger],[role="rowheader"],th[scope="row"]')
                .filter(node => !archiveRestoreLabel.test(display(node)) && !archiveDeleteLabel.test(display(node)) && Boolean(display(node)));
            const unique = titles.filter(node => !titles.some(other => other !== node && node.contains(other)));
            if (unique.length === 1)
                return { title: display(unique[0]) };
            if (unique.length || !archiveSemanticRow(row))
                return null;
            // A semantic row may present a plain non-action title cell rather
            // than a link. Require one unique visible text leaf outside both
            // controls; any date/secondary text ambiguity remains unavailable.
            const raw = row.querySelectorAll('p,span,div,td,[role="cell"]');
            if (raw.length > 64)
                return null;
            const textLeaves = Array.from(raw).filter(node => visible(node) && !actions.some(action => action.contains(node) || node.contains(action)) &&
                !node.closest('a,button,[role="button"],[role="link"]') && Boolean(display(node)) && !archiveRestoreLabel.test(display(node)) && !archiveDeleteLabel.test(display(node)) &&
                !/^(?:No project|Proje yok)$/iu.test(display(node)) && !archiveEmptyLabel.test(display(node)) && !archiveCloudLabel.test(display(node)) && !/^\d[\d .:/-]*$/u.test(display(node)));
            const leaves = textLeaves.filter(node => !textLeaves.some(other => node !== other && node.contains(other)));
            return leaves.length === 1 ? { title: display(leaves[0]) } : null;
        };
        const groupOf = (row) => {
            for (let parent = row.parentElement, depth = 0; parent && parent !== archiveRegion && depth < 8; parent = parent.parentElement, depth++) {
                const headings = shown(parent, 'h2,h3,[role="heading"]').filter(node => node !== heading && !row.contains(node));
                if (headings.length === 1) {
                    const name = display(headings[0]);
                    if (/^(?:No project|Proje yok)$/iu.test(name))
                        return name;
                    if (name && parent.matches('section,[role="group"],[aria-labelledby]'))
                        return name;
                }
                if (headings.length > 1)
                    break;
            }
            return undefined;
        };
        const result = [];
        let unsupported = 0;
        for (const button of restoreButtons.slice(0, 50)) {
            let row = null, deleteButton, titleProof = null;
            for (let candidate = button.parentElement, depth = 0; candidate && candidate !== archiveRegion && depth < 8; candidate = candidate.parentElement, depth++) {
                if (!visible(candidate) || !outsideNav(candidate) || candidate.contains(heading) || candidate.contains(navRoot))
                    break;
                const restores = restoreButtons.filter(node => candidate.contains(node)), deletes = deleteButtons.filter(node => candidate.contains(node));
                if (restores.length > 1 || deletes.length > 1)
                    break;
                if (restores.length !== 1 || restores[0] !== button || deletes.length !== 1)
                    continue;
                const proof = readTitle(candidate);
                if (!proof)
                    continue;
                if (!archiveSemanticRow(candidate) && !proof.link)
                    continue;
                row = candidate;
                deleteButton = deletes[0];
                titleProof = proof;
                break;
            }
            if (!row || !deleteButton || !titleProof || result.some(item => item.node === row || item.button === button || item.deleteButton === deleteButton)) {
                unsupported++;
                continue;
            }
            const group = groupOf(row), rowActions = actions.filter(node => row.contains(node));
            const mutable = Boolean(!expanded && titleProof.link && titleProof.destination && archiveSemanticRow(row) && rowActions.length === 2 && safeArchiveButton(button) &&
                rowActions.includes(deleteButton) && !row.querySelector('input,textarea,select,form,[contenteditable="true"],[aria-busy="true"]'));
            result.push({ node: row, button, deleteButton, ...titleProof, ...(group ? { group } : {}), mutable });
        }
        for (const row of result) {
            if (result.some(other => other !== row && (other.node.contains(row.node) || row.node.contains(other.node) || Boolean(row.destination && other.destination === row.destination) ||
                other.title === row.title && other.group === row.group)))
                row.mutable = false;
        }
        const empty = scopeStatus.some(node => archiveEmptyLabel.test(display(node))), cloudWarning = scopeStatus.some(node => archiveCloudLabel.test(display(node)));
        const virtual = Array.from(archiveRegion.querySelectorAll('[aria-rowcount],[data-virtualized],[data-virtualized-list],[data-testid*="virtualized"]')).some(node => node.hasAttribute("aria-rowcount") ? (!/^\d+$/u.test(node.getAttribute("aria-rowcount") ?? "") || Number(node.getAttribute("aria-rowcount")) > result.length) : true);
        const busy = archiveRegion.matches('[aria-busy="true"]') || Boolean(archiveRegion.querySelector('[aria-busy="true"],[role="progressbar"],[data-testid*="loading"]'));
        const settled = Boolean(!expanded && documentFacts && documentStatus && docActions.every(node => archiveRegion.contains(node)) && statuses.every(node => archiveRegion.contains(node)) &&
            !busy && !virtual && restoreButtons.length === result.length && deleteButtons.length === result.length && unsupported === 0 && restoreButtons.length <= 50);
        return { rows: result, empty, cloudWarning, settled, partial: !settled || cloudWarning, region: archiveRegion,
            diagnostic: `archive-rows:r${count(restoreButtons.length)}-d${count(deleteButtons.length)}-a${result.length}-u${count(unsupported)}-b${busy ? 1 : 0}-v${virtual ? 1 : 0}-c${cloudWarning ? 1 : 0}` + diagnosticFacts };
    };
    const sameArchiveRow = (a, b) => a.node === b.node && a.button === b.button && a.deleteButton === b.deleteButton &&
        a.link === b.link && a.destination === b.destination && a.hrefIdentity === b.hrefIdentity && a.title === b.title && a.group === b.group;
    const languageDisabled = (node, field) => {
        if (!languageField(field))
            return disabled(node);
        if (node.getAttribute("aria-disabled") === "true" || node.hasAttribute("disabled") || node.matches(":disabled") ||
            node.parentElement?.closest('[aria-disabled="true"],[disabled],[data-disabled]') || getComputedStyle(node).pointerEvents === "none")
            return true;
        const data = node.getAttribute("data-disabled");
        return data !== null && !(data === "false" && node.getAttribute("aria-disabled") === "false");
    };
    const languageViewport = (popup, field) => {
        if (!languageField(field))
            return null;
        const options = shown(popup, '[role="option"],[role="menuitemradio"],[role="radio"],[role="menuitem"]');
        if (options.length < 2 || options.length > 350)
            return null;
        const ancestors = [];
        for (let node = options[0].parentElement; node && popup.contains(node); node = node.parentElement) {
            if (node instanceof HTMLElement && options.every(option => node.contains(option)) && visible(node) &&
                /^(?:auto|scroll)$/u.test(getComputedStyle(node).overflowY) && node.clientHeight >= 32 && node.scrollHeight - node.clientHeight >= 8)
                ancestors.push(node);
            if (node === popup)
                break;
        }
        // Never guess among nested competing scroll regions.
        if (ancestors.length !== 1)
            return null;
        const node = ancestors[0], max = Math.max(0, node.scrollHeight - node.clientHeight), top = node.scrollTop, step = Math.max(24, Math.floor(node.clientHeight * .78));
        if (!Number.isFinite(top) || top < 0 || top > max + 2)
            return null;
        return { node, max, top, previous: Math.max(0, Math.round(top - step)), next: Math.min(max, Math.round(top + step)) };
    };
    if (input.operation.startsWith("shortcut-")) {
        if (category !== "Keyboard" || popup || route !== "https://chatgpt.com/settings/keyboard-shortcuts" || !input.shortcut || livePopups().length)
            return refuse("shortcut-unverified");
        const catalog = keyboardCatalogue();
        if (input.operation === "shortcut-open") {
            const prior = state.last, row = prior?.rows.find(r => r.item.id === input.id);
            if (!prior || prior.fingerprint !== input.fingerprint || prior.route !== route || prior.category !== category || row?.action !== "shortcut-open" || !row.node)
                return refuse("shortcut-stale");
            const item = catalog.items.find(x => x.button === row.node && x.name === row.item.label && x.detail === row.item.detail);
            if (!item || !item.button)
                return refuse("shortcut-unverified");
            delete state.last;
            state.shortcut = { token: input.shortcut, route, document: state.document, expires: Date.now() + 120_000, rowId: item.row.id, label: item.name, oldKeys: item.keys, phase: "opening" };
            const lease = input.shortcut;
            setTimeout(() => { if (state.shortcut?.token === lease)
                delete state.shortcut; }, 120_000);
            item.button.click();
            return { status: "shortcut-opened" };
        }
        const grant = state.shortcut;
        if (!grant || grant.token !== input.shortcut || grant.route !== route || grant.document !== state.document || Date.now() >= grant.expires)
            return refuse("shortcut-stale");
        const item = catalog.items.find(x => x.row.id === grant.rowId && x.name === grant.label);
        if (!item)
            return waiting("shortcut-row-unverified");
        const captureNames = [`Shortcut for ${item.name}`, `Keyboard shortcut for ${item.name}`, `Set shortcut for ${item.name}`, `Record shortcut for ${item.name}`, `Record keyboard shortcut for ${item.name}`, `Shortcut recording for ${item.name}`, `Shortcut capture for ${item.name}`, `${item.name} shortcut recording`, `${item.name} için kısayol`, `${item.name} için klavye kısayolu`, `${item.name} için kısayol ayarla`, `${item.name} için kısayol kaydı`];
        const readCapture = () => {
            const raw = shown(item.row, 'input[data-codex-shortcut-capture]');
            const physical = raw.filter((n) => n instanceof HTMLInputElement && n.type === "text" && n.readOnly && !n.disabled && !n.form && n.getAttribute("aria-disabled") !== "true" && !n.closest('a,[role="link"],form'));
            const capture = physical.filter(n => captureNames.includes(n.getAttribute("aria-label") || "") && !n.hasAttribute("aria-labelledby") && !n.hasAttribute("title"));
            const cancel = shortcutButton(item.row, item.name, "cancel");
            const buttons = shown(item.row, 'button,[role="button"]'), fields = shown(item.row, 'input,textarea,select,[contenteditable],[role="textbox"]');
            const global = document.querySelectorAll('input[data-codex-shortcut-capture]').length;
            const soleEditor = capture.length === 1 && Boolean(cancel) && buttons.length === 1 && buttons[0] === cancel && fields.length === 1 && fields[0] === capture[0] && global === 1;
            const gate = `shortcut-editor-unverified-${Math.min(raw.length, 99)}-${Math.min(physical.length, 99)}-${Math.min(capture.length, 99)}-${Number(Boolean(cancel))}-${Math.min(buttons.length, 99)}-${Math.min(fields.length, 99)}-${Math.min(global, 99)}-${Number(document.activeElement === capture[0])}`;
            return { capture, cancel, soleEditor, gate };
        };
        let proof = readCapture();
        let { capture, cancel, soleEditor } = proof;
        if (input.operation === "shortcut-read") {
            if (grant.phase !== "opening" || !soleEditor || !cancel)
                return waiting(proof.gate);
            if (document.activeElement !== capture[0] && !grant.focusAttempted) {
                const exact = capture[0], exactCancel = cancel;
                // Focus is local, not a key event or preference mutation. The
                // hidden view can leave the exact owned capture unfocused after
                // the Edit trigger. Attempt once and re-prove after handlers.
                grant.focusAttempted = true;
                exact.focus({ preventScroll: true });
                if (Date.now() >= input.expiresAt || Date.now() >= grant.expires || location.href !== route || !item.row.isConnected || item.row.id !== grant.rowId ||
                    shown(item.row, 'h3,[role="heading"][aria-level="3"]').filter(n => display(n) === grant.label).length !== 1)
                    return refuse("shortcut-editor-stale");
                proof = readCapture();
                ({ capture, cancel, soleEditor } = proof);
                if (!soleEditor || capture[0] !== exact || cancel !== exactCancel)
                    return refuse("shortcut-editor-stale");
            }
            if (document.activeElement !== capture[0])
                return waiting(proof.gate);
            grant.phase = "editing";
            grant.row = item.row;
            grant.input = capture[0];
            grant.cancel = cancel;
            return { status: "shortcut-editor", label: grant.label, ...(grant.oldKeys.length ? { current: grant.oldKeys.join(" + ") } : {}) };
        }
        if (input.operation === "shortcut-verify") {
            if (grant.phase !== "applied" || !grant.expected || capture.length || !item.button || !shortcutMatches(item.keys, grant.expected))
                return waiting("shortcut-change-unconfirmed");
            delete state.shortcut;
            return { status: "shortcut-verified" };
        }
        if (input.operation === "shortcut-return") {
            if (grant.phase !== "cancelled" || capture.length || !item.button || JSON.stringify(item.keys) !== JSON.stringify(grant.oldKeys))
                return waiting("shortcut-cancel-unconfirmed");
            delete state.shortcut;
            return { status: "shortcut-cancelled" };
        }
        if (grant.phase !== "editing" || item.row !== grant.row || !soleEditor || capture[0] !== grant.input || cancel !== grant.cancel || document.activeElement !== grant.input)
            return refuse("shortcut-editor-stale");
        if (input.operation === "shortcut-cancel") {
            grant.phase = "cancelled";
            cancel.click();
            return { status: "shortcut-cancelled" };
        }
        if (input.operation !== "shortcut-apply" || !validChord(input.chord) || shortcutMatches(grant.oldKeys, input.chord))
            return refuse("shortcut-chord-unverified");
        grant.phase = "applied";
        grant.expected = input.chord;
        // Exactly one local keydown to the verified readonly provider capture.
        // No global shortcut, key replay, text assignment or guessed default.
        grant.input.dispatchEvent(new KeyboardEvent("keydown", { ...input.chord, bubbles: true, cancelable: true }));
        return { status: "shortcut-applied" };
    }
    const rows = [];
    let title = "Settings", partial = false, popupPage = null, popupScroll, popupDiagnostic = popupOwnerDiagnostic;
    const appendCategories = () => {
        for (const node of uniqueCategories) {
            const name = label(node);
            const idx = categoryIndex(name);
            if (idx < 0)
                continue;
            const anchor = node instanceof HTMLAnchorElement, destination = anchor ? categoryDestination(node) : null;
            const safeNavigation = safeCategoryClick(node);
            rows.push({ node, action: "navigate", value: categories[idx][0], ...(destination ? { destination } : {}), item: { id: `category:${idx}`, label: name, selected: idx === sectionIndex, disabled: disabled(node) || !safeNavigation, kind: "submenu" } });
        }
    };
    if (popup && drop && drop.voice) {
        title = drop.label;
        const proof = voiceDialog();
        popupDiagnostic = voiceDialogDiagnostic;
        if (!proof) {
            partial = true;
            const cancelProof = voiceDialogShell();
            if (cancelProof)
                rows.push({ node: cancelProof.cancel, action: "voice-cancel", value: cancelProof.session.baseline, item: { id: "voice-cancel", label: "Cancel", kind: "choice", disabled: disabled(cancelProof.cancel) } });
            rows.push({ node: null, action: "unavailable", item: { id: "voice-dialog-unavailable", label: "Voice choices unavailable", detail: popupDiagnostic, disabled: true, kind: "dialog" } });
        }
        else {
            rows.push({ node: proof.cancel, action: "voice-cancel", value: proof.session.baseline, item: { id: "voice-cancel", label: "Cancel", kind: "choice", disabled: disabled(proof.cancel) } });
            rows.push({ node: proof.done, action: "voice-done", value: proof.selected.name, item: { id: "voice-done", label: "Done", detail: proof.selected.name, kind: "choice", disabled: disabled(proof.done) } });
            rows.push({ node: null, action: "unavailable", item: { id: "voice-draft-notice", label: "Choosing a voice may play its preview. Done saves the preference.", disabled: true, kind: "dialog" } });
            for (const [i, option] of proof.options.entries())
                rows.push({ node: option.span, action: "voice-select", value: option.name, voiceRadio: option.radio, voiceLabel: option.label, voiceSpan: option.span, voiceGroup: proof.group,
                    item: { id: "voice-option:" + i, label: option.name, selected: option.selected, disabled: option.disabled, kind: "choice" } });
        }
    }
    else if (popup && drop) {
        title = drop.label;
        rows.push({ item: { id: "back", label: "Back to settings", kind: "submenu" }, node: drop.node, action: "back" });
        // For these explicitly admitted benign fields, a genuine owned menuitem is
        // itself a selectable semantic row. Its label comes from the actual
        // rendered menu, never a guessed list. Unknown commands, links, nested
        // controls and submenu entries are not interpreted as setting choices.
        const leafField = (category === "General" && /^(?:App language|Language|Display language|Uygulama dili|Dil|Görüntüleme dili|Send message)$/iu.test(drop.label)) ||
            (category === "Personalization" && /^(?:Base style and tone|Style and tone|Warm|Warmth|Enthusiastic|Enthusiasm|Headers & Lists|Headers and lists|Headings and lists|Emoji|Visual answers|Temel stil ve ton|Temel üslup ve ton|Stil ve ton|Samimi|Samimiyet|Coşkulu|Coşku|Başlıklar ve listeler|Görsel yanıtlar)$/iu.test(drop.label)) ||
            (category === "Voice" && /^(?:Language|Read aloud model|Dil)$/iu.test(drop.label));
        const standardSelector = '[role="option"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="radio"]';
        const genericSelector = '[role="menuitem"],button[aria-selected],button[aria-checked],[role="button"][aria-selected],[role="button"][aria-checked]';
        const candidates = shown(popup, standardSelector + ',' + genericSelector).filter(n => n instanceof HTMLElement);
        const leaf = (node) => !node.closest('a[href]') && (!node.getAttribute("aria-haspopup") || node.getAttribute("aria-haspopup") === "false") &&
            !node.hasAttribute("aria-expanded") && !node.querySelector('button,a[href],input,select,textarea,[role="button"],[role="menuitem"],[role="option"],[role="radio"],[role="menuitemradio"],[role="menuitemcheckbox"]');
        const admitted = [];
        let generic = 0, standard = 0, skipped = 0, nested = 0, actionRejected = 0, leafRejected = 0, labelRejected = 0, stateRejected = 0, optionRole = 0, radioRole = 0, checkRole = 0, unsafeLink = 0, unsafeForm = 0, unsafeChild = 0, unsafeAncestor = 0;
        const rejectionCounts = { empty: 0, length: 0, direction: 0, control: 0, private: 0, unsafe: 0 };
        const renderedCounts = { tested: 0, admitted: 0, tagOption: 0, child: 0, range: 0, pseudo: 0, title: 0, lang: 0 };
        const disabledCounts = { ariaTrue: 0, ariaFalse: 0, native: 0, dataEmpty: 0, dataTrue: 0, dataFalse: 0, dataOther: 0, pointer: 0, ancestor: 0, ambiguous: 0 };
        const currentValue = controlValue(drop.node, drop.label);
        if (candidates.length <= 350)
            for (const node of candidates) {
                if (candidates.some(other => other !== node && other.contains(node))) {
                    nested++;
                    skipped++;
                    continue;
                }
                const extra = !node.matches(standardSelector);
                if (extra)
                    generic++;
                else
                    standard++;
                if (!localAction(node)) {
                    actionRejected++;
                    skipped++;
                    if (node.closest('a,area,[href],[target],[role="link"]'))
                        unsafeLink++;
                    if (node.closest('form,[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') || (node instanceof HTMLButtonElement || node instanceof HTMLInputElement || node instanceof HTMLSelectElement) && node.form)
                        unsafeForm++;
                    const actionable = 'button,a,area,[href],[target],input,select,textarea,form,summary,[role="link"],[role="button"],[role="menuitem"],[role="option"],[role="radio"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="checkbox"],[role="switch"],[role="combobox"],[contenteditable="true"]';
                    if (node.querySelector(actionable + ',[tabindex]:not([tabindex="-1"])'))
                        unsafeChild++;
                    if (node.parentElement?.closest(actionable))
                        unsafeAncestor++;
                    continue;
                }
                if (extra && (!leafField || !leaf(node))) {
                    leafRejected++;
                    skipped++;
                    continue;
                }
                const presentation = optionPresentation(node, drop.label), name = presentation.name;
                if (presentation.rendered) {
                    renderedCounts.tested++;
                    if (name)
                        renderedCounts.admitted++;
                    for (const key of ["tagOption", "child", "range", "pseudo", "title", "lang"])
                        renderedCounts[key] += presentation.rendered[key];
                }
                if (!safeChoice(name)) {
                    labelRejected++;
                    skipped++;
                    const reason = presentation.reason ?? "unsafe";
                    rejectionCounts[reason] = (rejectionCounts[reason] ?? 0) + 1;
                    continue;
                }
                const { role, check, status, selected } = popupOptionState(node, popup, name, currentValue);
                if (role === "option")
                    optionRole++;
                else if (role === "radio" || role === "menuitemradio")
                    radioRole++;
                else if (role === "menuitemcheckbox")
                    checkRole++;
                if ((check || role === "radio" || category === "Voice" && /^(?:Voice|Voice selection|Ses|Ses seçimi)$/iu.test(drop.label)) && status !== "true" && status !== "false") {
                    stateRejected++;
                    skipped++;
                    continue;
                }
                const ariaDisabled = node.getAttribute("aria-disabled"), dataDisabled = node.getAttribute("data-disabled");
                if (ariaDisabled === "true")
                    disabledCounts.ariaTrue++;
                if (ariaDisabled === "false")
                    disabledCounts.ariaFalse++;
                if (node.hasAttribute("disabled") || node.matches(":disabled"))
                    disabledCounts.native++;
                if (dataDisabled === "")
                    disabledCounts.dataEmpty++;
                else if (dataDisabled === "true")
                    disabledCounts.dataTrue++;
                else if (dataDisabled === "false")
                    disabledCounts.dataFalse++;
                else if (dataDisabled !== null)
                    disabledCounts.dataOther++;
                if (getComputedStyle(node).pointerEvents === "none")
                    disabledCounts.pointer++;
                if (node.parentElement?.closest('[aria-disabled="true"],[disabled],[data-disabled]'))
                    disabledCounts.ancestor++;
                admitted.push({ node, name, ...(presentation.detail ? { detail: presentation.detail } : {}), generic: extra, check, selected, disabled: languageDisabled(node, drop.label) });
            }
        const limit = 160, pageSize = 80, available = admitted.slice(0, limit);
        const maxPage = Math.max(0, Math.ceil(available.length / pageSize) - 1);
        drop.page = Math.min(drop.page, maxPage);
        popupPage = drop.page;
        const start = drop.page * pageSize, end = Math.min(start + pageSize, available.length);
        disabledCounts.ambiguous = available.filter(x => admitted.filter(y => equal(x.name, y.name)).length !== 1).length;
        const enabled = available.filter(x => !x.disabled && admitted.filter(y => equal(x.name, y.name)).length === 1).length;
        const viewport = languageViewport(popup, drop.label);
        if (viewport)
            popupScroll = viewport.top;
        popupDiagnostic = `popup-options: raw=${Math.min(candidates.length, 999)};standard=${standard};generic=${generic};admitted=${available.length};enabled=${enabled};skipped=${skipped};nested=${nested};action=${actionRejected};leaf=${leafRejected};label=${labelRejected};labelReasons=${Object.values(rejectionCounts).join("/")};rendered=${Object.values(renderedCounts).map(x => Math.min(x, 9999)).join("/")};disabled=${Object.values(disabledCounts).join("/")};scroll=${viewport ? 1 : 0};state=${stateRejected};roles=${optionRole}/${radioRole}/${checkRole};fences=${unsafeLink}/${unsafeForm}/${unsafeChild}/${unsafeAncestor};page=${drop.page + 1}/${maxPage + 1}`;
        partial = skipped > 0 || candidates.length > 350 || admitted.length > limit || enabled === 0;
        if (currentValue && safeChoice(currentValue) && !admitted.some(x => x.selected || equal(x.name, currentValue)) && !(popup.getAttribute("aria-multiselectable") === "true" || admitted.some(x => x.check))) {
            rows.push({ node: null, action: "unavailable", item: { id: "current-value", label: currentValue, detail: "Current setting", selected: true, disabled: true, kind: "choice" } });
        }
        if (viewport && viewport.top >= 2)
            rows.push({ node: viewport.node, action: "scroll-page", value: String(viewport.previous), item: { id: "scroll:previous", label: "Scroll up", kind: "submenu" } });
        if (drop.page > 0)
            rows.push({ node: drop.node, action: "page", value: String(drop.page - 1), item: { id: "page:previous", label: "Previous options", kind: "submenu" } });
        for (let i = start; i < end; i++) {
            const option = available[i];
            const ambiguous = admitted.filter(other => equal(other.name, option.name)).length !== 1;
            if (ambiguous)
                partial = true;
            rows.push({ node: option.node, action: option.check ? "check-option" : "option", value: option.check ? String(!option.selected) : option.name, item: { id: `option:${i}`, label: option.name, ...(option.detail ? { detail: option.detail } : {}), selected: option.selected, disabled: option.disabled || ambiguous, kind: "choice", ...(option.check ? { control: "switch" } : {}) } });
        }
        if (viewport && viewport.max - viewport.top >= 2)
            rows.push({ node: viewport.node, action: "scroll-page", value: String(viewport.next), item: { id: "scroll:next", label: "Scroll down", kind: "submenu" } });
        if (drop.page < maxPage)
            rows.push({ node: drop.node, action: "page", value: String(drop.page + 1), item: { id: "page:next", label: "More options", kind: "submenu" } });
        if (enabled === 0)
            rows.push({ node: null, action: "unavailable", item: { id: "option-unavailable", label: "No selectable options currently visible", detail: popupDiagnostic, disabled: true, kind: "dialog" } });
        else if (admitted.length > limit || candidates.length > 350)
            rows.push({ node: null, action: "unavailable", item: { id: "option-unavailable", label: "Additional options unavailable", detail: popupDiagnostic, disabled: true, kind: "dialog" } });
    }
    else if (input.mode === "categories") {
        appendCategories();
    }
    else {
        title = display(heading);
        // Keep the genuine category navigation available for the entire native
        // settings workspace. Menus for provider controls remain isolated and
        // never inherit these navigation actions while a popup is open.
        appendCategories();
        rows.push({ item: { id: "back", label: "Back to settings", kind: "submenu" }, node: null, action: "back" });
        const contentStart = rows.length;
        const nativeVoiceShortcut = category === "Voice" ? voiceShortcutEvidence() : null;
        if (nativeVoiceShortcut?.trigger && nativeVoiceShortcut.trigger.getAttribute("aria-expanded") === "false")
            rows.push({ node: nativeVoiceShortcut.trigger, action: "shortcut-open", item: { id: "voice-dictation-shortcut", label: "Dictation shortcut", detail: nativeVoiceShortcut.key, kind: "dialog", control: "shortcut" } });
        const dictionaryControl = category === "Voice" ? dictionaryTrigger() : null;
        if (dictionaryControl)
            rows.push({ node: dictionaryControl, action: "dictionary-open", item: { id: "voice-dictionary-add", label: "Voice dictionary", kind: "dialog", control: "text" } });
        let total = 0, popups = 0, generic = 0, known = 0, switches = 0, selects = 0, closedTriggers = 0;
        if (region) {
            const observed = controlsIn(region);
            const outer = observed?.outer ?? [];
            total = Math.min(outer.length, 999);
            popups = Math.min(outer.filter(n => n.matches(popupSelector)).length, 999);
            closedTriggers = Math.min(outer.filter(closedPopupTrigger).length, 999);
            generic = Math.min(outer.filter(n => !n.matches(controlSelector)).length, 999);
            switches = Math.min(outer.filter(n => n.matches('input[type="checkbox"],[role="switch"],[role="checkbox"]')).length, 999);
            selects = Math.min(outer.filter(n => n instanceof HTMLSelectElement).length, 999);
            if (observed && outer.length <= 160) {
                const candidates = outer.map(node => ({ node, name: fieldLabel(node, region) }));
                known = candidates.filter(x => Boolean(x.name)).length;
                for (const { node, name } of candidates) {
                    if (!name) {
                        if (node.matches(controlSelector))
                            partial = true;
                        continue;
                    }
                    // Duplicate field names are ambiguous. Do not admit either node.
                    if (candidates.filter(x => x.name && equal(x.name, name)).length !== 1) {
                        partial = true;
                        continue;
                    }
                    const value = controlValue(node, name);
                    const voice = voiceOwner(node, region);
                    const voiceSelector = category === "Voice" ? voiceSelectorTrigger(node, region) : null;
                    if (voiceSelector) {
                        rows.push({ node, action: "voice-open", value: voiceSelector.meaning.current, item: { id: "voice:" + voiceSelector.id, label: name, detail: voiceSelector.meaning.current, kind: "submenu" } });
                        continue;
                    }
                    if (category === "Voice" && voice && (!voice.spec.mutable || !voice.meaning)) {
                        if (voice.id === "voice-composer-dictation-shortcut" && nativeVoiceShortcut?.trigger === node)
                            continue;
                        if (voice.id === "voice-account-dictionary" && dictionaryControl === node)
                            continue;
                        partial = true;
                        if (voice.spec.kind === "switch") {
                            if (value !== "true" && value !== "false")
                                continue;
                            rows.push({ node, action: "unavailable", item: { id: "voice:" + voice.id, label: name, selected: value === "true", disabled: true, kind: "choice", control: "switch" } });
                        }
                        else
                            rows.push({ node, action: "unavailable", item: { id: "voice:" + voice.id, label: name, ...(value && safeOption(value) && safeVoiceOption(value) ? { detail: value } : {}), disabled: true, kind: "dialog" } });
                        continue;
                    }
                    const toggle = node.matches('input[type="checkbox"],[role="switch"],[role="checkbox"]');
                    if (toggle) {
                        if (value !== "true" && value !== "false") {
                            partial = true;
                            continue;
                        }
                        if (category === "Voice" && (voice?.id !== "voice-live-transcription" || !voice.meaning)) {
                            const checked = node instanceof HTMLInputElement && node.type === "checkbox" && !node.indeterminate ? String(node.checked) : node.getAttribute("aria-checked");
                            if (checked !== "true" && checked !== "false") {
                                partial = true;
                                continue;
                            }
                            partial = true;
                            rows.push({ node, action: "unavailable", item: { id: `control:${rows.length}`, label: name, selected: checked === "true", disabled: true, kind: "choice", control: "switch" } });
                            continue;
                        }
                        if (category === "Data controls" && name === "Improve the model for everyone") {
                            const proof = privacyEvidence();
                            if (proof?.node === node) {
                                rows.push({ node, action: "privacy-prepare", item: { id: "model-improvement", label: name, selected: proof.value, kind: "choice", control: "privacy-switch" } });
                                continue;
                            }
                        }
                        if (!mutableLabel(category, name))
                            partial = true;
                        rows.push({ node, action: "toggle", value: value === "true" ? "false" : "true", item: { id: `control:${rows.length}`, label: name, selected: value === "true", disabled: disabled(node) || !mutableLabel(category, name), kind: "choice", control: "switch" } });
                    }
                    else if (!mutableLabel(category, name)) {
                        partial = true;
                        continue;
                    }
                    else if (node instanceof HTMLSelectElement) {
                        if (node.multiple || node.options.length < 1 || node.options.length > 70) {
                            partial = true;
                            continue;
                        }
                        const selectable = Array.from(node.options).filter(o => !o.hidden && !o.closest('[hidden]')).map(option => ({ option, name: bounded(option.label) }));
                        for (const entry of selectable) {
                            if (!safeChoice(entry.name)) {
                                partial = true;
                                continue;
                            }
                            rows.push({ node, action: "option", value: String(entry.option.index), item: { id: `control:${rows.length}`, label: `${name}: ${entry.name}`, selected: entry.option.selected, disabled: disabled(node) || entry.option.disabled || Boolean(entry.option.parentElement?.hasAttribute("disabled")), kind: "choice" } });
                        }
                    }
                    else if (popupControl(node) && localAction(node) && voicePreferencePopup(node, name)) {
                        rows.push({ node, action: "dropdown", value: name, item: { id: `control:${rows.length}`, label: name, ...(value && safeOption(value) ? { detail: value } : {}), disabled: disabled(node), kind: "submenu" } });
                    }
                    else {
                        // Actual known field and state, but no established selectable
                        // popup or toggle: display only, never treat a button as a
                        // generic click path. Color fields may have a genuine hex value.
                        partial = true;
                        rows.push({ node, action: "unavailable", item: { id: `control:${rows.length}`, label: name, ...(value && safeOption(value) ? { detail: value } : {}), disabled: true, kind: "dialog" } });
                    }
                }
            }
            else
                partial = true;
        }
        if (category === "Pets") {
            const pets = petsEvidence();
            if (pets)
                for (const [i, pet] of pets.rows.entries()) {
                    if (pet.ambiguous)
                        partial = true;
                    rows.push({ node: pet.target, petRadio: pet.radio, petGroup: pets.group, action: "pet-select", value: pet.name, item: { id: "pet:" + i, label: pet.name, selected: pet.selected, disabled: pet.disabled, kind: "choice", ...(pet.ambiguous ? { detail: "Another pet has the same visible name; exact selection is unavailable." } : {}) } });
                }
            else {
                partial = true;
                rows.push({ node: null, action: "unavailable", item: { id: "pets-unavailable", label: "Pet choices unavailable", detail: petDiagnostic, disabled: true, kind: "dialog" } });
            }
            const uploads = document.querySelectorAll('#chatgpt-pet-upload');
            if (uploads.length === 1 && region?.contains(uploads[0]) && visible(uploads[0])) {
                const trigger = petTrigger();
                if (trigger && input.petPicker)
                    rows.push({ node: trigger, action: "pet-upload-open", item: { id: "pet-upload", label: "Upload a pet", kind: "submenu" } });
                else {
                    partial = true;
                    rows.push({ node: null, action: "unavailable", item: { id: "pet-upload", label: "Upload a pet", detail: petTriggerDiagnostic, disabled: true, kind: "dialog" } });
                }
            }
        }
        if (category === "Voice" && partial && region) {
            // Bounded structural counts only: no voice names, current values,
            // descriptions, markup, account data or guessed provider controls.
            const fields = ["Voice", "Voice selection", "Language", "Intelligence", "Background conversations", "Start with Voice"];
            const controls = controlsIn(region)?.outer ?? [];
            const labelNodes = shown(region, 'label,[data-setting-label],h2,h3,p,span,div').filter(outsideNav);
            const capped = labelNodes.slice(0, 2400);
            const evidence = fields.map(name => {
                const labels = capped.filter(n => display(n) === name).length;
                const explicit = controls.filter(n => splitField(label(n))?.name === name).length;
                const associated = controls.filter(n => fieldLabel(n, region) === name).length;
                return [labels, explicit, associated].map(x => Math.min(x, 99)).join("/");
            }).join(";");
            const raw = controls.length, aria = controls.filter(n => Boolean(n.getAttribute("aria-label"))).length, linked = controls.filter(n => Boolean(n.getAttribute("aria-labelledby"))).length;
            rows.push({ node: null, action: "unavailable", item: { id: "voice-unverified", label: "Some voice settings are unavailable", detail: `voice-fields labels/explicit/associated (Voice; Voice selection; Language; Intelligence; Background conversations; Start with Voice): ${evidence}; raw=${raw}; aria=${aria}; linked=${linked}; selectors=${["voice-account-voice", "voice-dot-voice"].map(id => id + ":" + voiceMeaningDiagnostics[id] + "/" + voiceSelectorDiagnostics[id]).join(";")}`, disabled: true, kind: "dialog" } });
        }
        if (category === "Personalization") {
            const trigger = instructionTrigger(), editor = textEvidence();
            if (trigger && region?.contains(trigger))
                rows.push({ node: trigger, action: "edit-instruction-view", item: { id: "custom-instructions", label: "Custom Instructions", kind: "dialog", control: "text" } });
            else if (editor && disabled(editor.save))
                rows.push({ node: editor.field, action: "edit-text", item: { id: "custom-instructions", label: "Custom Instructions", kind: "dialog", control: "text" } });
            else {
                partial = true;
                const structure = textStructureDiagnostic();
                if (structure.evidence)
                    rows.push({ node: null, action: "unavailable", item: { id: "custom-instructions", label: "Custom Instructions", detail: `Explicit text field and Save ownership not verified (${textDiagnostic}${structure.detail})`, kind: "dialog", control: "text", disabled: true } });
            }
        }
        if (category === "Keyboard") {
            partial = true;
            const keyboard = keyboardCatalogue();
            for (const [index, item] of keyboard.items.entries())
                rows.push({ node: item.button ?? null, action: item.button ? "shortcut-open" : "unavailable", item: { id: `keyboard-catalog:${index}`, label: item.name, ...(item.detail ? { detail: item.detail } : {}), disabled: !item.button, kind: "dialog", ...(item.button ? { control: "shortcut" } : {}) } });
            rows.push({ node: null, action: "unavailable", item: { id: "keyboard-catalog-diagnostic", label: keyboard.items.some(item => item.button) ? "Keyboard shortcuts" : keyboard.items.length ? "Keyboard shortcuts are read-only" : "Keyboard shortcuts unavailable", detail: keyboard.detail, disabled: true, kind: "dialog" } });
        }
        if (category === "Plugins") {
            partial = true;
            const catalog = pluginCatalogEvidence();
            for (const [index, entry] of catalog.entries.entries()) {
                const canOpen = route === "https://chatgpt.com/settings/plugins-settings";
                rows.push({ node: canOpen ? entry.link : null, action: canOpen ? "plugin-detail" : "unavailable", ...(canOpen ? { destination: entry.link.href } : {}), item: { id: `plugin-catalog:${index}`, label: entry.name, disabled: !canOpen, kind: canOpen ? "submenu" : "dialog" } });
            }
            rows.push({ node: null, action: "unavailable", item: { id: "plugin-catalog-diagnostic", label: catalog.names.length ? "Connected app settings are read-only" : "Connected app catalog unavailable", detail: catalog.detail, disabled: true, kind: "dialog" } });
        }
        if (category === "Archived chats") {
            const archive = archiveEvidence();
            if (archive) {
                // No claim of complete account history: this is only actual visible
                // rows. The provider's cloud warning remains visible as a read-only fact.
                partial = true;
                for (const [index, row] of archive.rows.entries())
                    rows.push({ node: row.button, action: row.mutable && archive.settled ? "archive-prepare" : "unavailable", archive: row,
                        item: { id: `archive:${index}`, label: row.title, ...(row.group ? { detail: row.group } : {}), kind: "dialog", disabled: true } });
                if (archive.empty && !archive.rows.length)
                    rows.push({ node: null, action: "unavailable", item: { id: "archive-empty", label: "No archived chats", kind: "dialog", disabled: true } });
                if (archive.cloudWarning)
                    rows.push({ node: null, action: "unavailable", item: { id: "archive-cloud-warning", label: "Couldn't load cloud chats", kind: "dialog", disabled: true } });
                if (!archive.rows.length && !archive.empty || !archive.settled)
                    rows.push({ node: null, action: "unavailable", item: { id: "archive-unverified", label: "Some archived chat rows unavailable", detail: archive.diagnostic, kind: "dialog", disabled: true } });
            }
        }
        if (rows.length === contentStart) {
            partial = true;
            rows.push({ node: null, action: "unavailable", item: { id: "unavailable", label: "No supported controls in this section", detail: `settings-controls: region=${region ? 1 : 0}; scopes=${scopeCount}; depth=${scopeDepth}; shared=${scopeShared ? 1 : 0}; raw=${scopeRaw}; labels=${scopeLabels}; controls=${total}; popup=${popups}; closed=${closedTriggers}; generic=${generic}; switch=${switches}; select=${selects}; known=${known}`, kind: "dialog", disabled: true } });
        }
    }
    if (rows.length === 0 || rows.length > 100 || new Set(rows.map(r => r.item.id)).size !== rows.length)
        return refuse("rows-unverified");
    const fingerprint = JSON.stringify([state.document, route, input.mode, category, Boolean(popup), partial, popupScroll ?? null, rows.map(r => [r.item, r.action, r.value, r.destination])]);
    const view = { route, document: state.document, category, title, fingerprint, items: rows.map(r => r.item), popup: Boolean(popup), partial, popupPage, ...(popupScroll !== undefined ? { popupScroll } : {}), popupDiagnostic, ...(rows.some(r => r.action === "plugin-detail") ? { pluginEntries: rows.filter(r => r.action === "plugin-detail" && r.destination).map(r => ({ id: r.item.id, label: r.item.label, destination: r.destination })) } : {}), ...(rows.some(r => r.action === "edit-instruction-view") ? { instructionView: true } : {}), ...(category === "Archived chats" ? { archiveRestorable: rows.filter(r => r.action === "archive-prepare").map(r => r.item.id) } : {}), navigation: rows.filter(r => r.action === "navigate" && r.value && !r.item.disabled).map(r => ({ id: r.item.id, label: r.item.label, category: r.value, ...(r.destination ? { destination: r.destination } : {}) })) };
    if (input.operation === "read") {
        state.last = { fingerprint, rows, mode: input.mode, route, category };
        return { status: "ready", view };
    }
    if (input.operation === "dismiss") {
        if (!popup || !drop)
            return refuse("popup-unverified");
        if (drop.voice) {
            const proof = voiceDialogShell();
            if (!proof || disabled(proof.cancel))
                return refuse("voice-cancel-unverified");
            proof.cancel.click();
            delete state.last;
            return { status: "dispatched", action: "voice-cancel", label: drop.label, expected: proof.session.baseline };
        }
        const focus = document.activeElement;
        const target = focus instanceof HTMLElement && popup.contains(focus) ? focus : popup;
        target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        delete state.last;
        return { status: "dispatched", action: "back" };
    }
    if (input.operation === "text-open" || input.operation === "text-save" || input.operation === "text-cancel" || input.operation === "text-verify") {
        if (category !== "Personalization" || popup || !input.editor)
            return refuse("text-editor-unverified");
        if (input.operation === "text-cancel") {
            if (state.editor?.token !== input.editor)
                return refuse("text-editor-stale");
            delete state.editor;
            return { status: "text-confirmed" };
        }
        const evidence = textEvidence();
        if (!evidence)
            return refuse("text-editor-unverified");
        const { field, form, save } = evidence;
        if (input.operation === "text-open") {
            const prior = state.last;
            if (!disabled(save) || input.id !== "custom-instructions" || !prior || prior.fingerprint !== input.fingerprint || fingerprint !== input.fingerprint || prior.rows.find(r => r.item.id === input.id)?.node !== field)
                return refuse("text-editor-stale");
            delete state.last;
            const value = field.value;
            if (value.length > field.maxLength)
                return refuse("text-editor-unverified");
            state.editor = { token: input.editor, field, form, save, baseline: value, maxLength: field.maxLength, route, heading, document: state.document };
            const lease = state.editor.token;
            setTimeout(() => { if (state.editor?.token === lease)
                delete state.editor; }, 600_000);
            return { status: "text-open", value, maxLength: field.maxLength };
        }
        const editor = state.editor;
        if (!editor || editor.token !== input.editor || editor.route !== route || editor.document !== state.document || editor.heading !== heading || editor.field !== field || editor.form !== form || editor.save !== save || editor.maxLength !== field.maxLength)
            return refuse("text-editor-stale");
        if (input.operation === "text-verify") {
            if (editor.expected === undefined)
                return refuse("text-save-unverified");
            // Readback alone can merely reflect the unsaved form's local state.
            // Require its exact Save to become unavailable after the one dispatch.
            if (field.value !== editor.expected || !disabled(save) || form.getAttribute("aria-busy") === "true" || save.getAttribute("aria-busy") === "true")
                return waiting("text-save-unconfirmed");
            return { status: "text-confirmed" };
        }
        if (editor.expected !== undefined || typeof input.text !== "string" || !input.text.length || input.text.length > editor.maxLength || input.text === editor.baseline || field.value !== editor.baseline || !disabled(save))
            return refuse("text-save-unverified");
        // The initial Save must be disabled (clean state) to prove that this
        // explicit edit is the sole dirty change and post-Save disabled means
        // the provider accepted that exact change. No generic form injection.
        editor.expected = input.text;
        editor.baseline = "";
        const lease = editor.token;
        setTimeout(() => { if (state.editor?.token === lease)
            delete state.editor; }, 6000);
        const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, input.text);
        field.dispatchEvent(new Event("input", { bubbles: true }));
        const afterInput = textEvidence();
        if (!afterInput || afterInput.field !== field || afterInput.form !== form || afterInput.save !== save || field.value !== input.text || livePopups().length)
            return refuse("text-save-unconfirmed");
        field.dispatchEvent(new Event("change", { bubbles: true }));
        const fresh = textEvidence();
        if (!fresh || fresh.field !== field || fresh.form !== form || fresh.save !== save || field.value !== input.text || disabled(save) || livePopups().length)
            return refuse("text-save-unconfirmed");
        save.click();
        return { status: "text-dispatched" };
    }
    if (input.operation === "privacy-prepare" || input.operation === "privacy-confirm" || input.operation === "privacy-cancel" || input.operation === "privacy-verify") {
        if (category !== "Data controls" || popup || !input.privacy)
            return refuse("privacy-unverified");
        const grant = state.privacy;
        if (input.operation === "privacy-cancel") {
            if (grant?.token !== input.privacy)
                return refuse("privacy-stale");
            delete state.privacy;
            return { status: "privacy-confirmed" };
        }
        const proof = privacyEvidence();
        if (!proof)
            return refuse("privacy-unverified");
        if (input.operation === "privacy-prepare") {
            const prior = state.last;
            const row = prior?.rows.find(r => r.item.id === input.id);
            if (input.id !== "model-improvement" || !prior || prior.fingerprint !== input.fingerprint || fingerprint !== input.fingerprint || row?.node !== proof.node || row.action !== "privacy-prepare" || row.item.selected !== proof.value)
                return refuse("privacy-stale");
            delete state.last;
            state.privacy = { token: input.privacy, node: proof.node, heading, route, document: state.document, from: proof.value, to: !proof.value, expires: Date.now() + 60_000, dispatched: false };
            const lease = input.privacy;
            setTimeout(() => { if (state.privacy?.token === lease)
                delete state.privacy; }, 60_000);
            return { status: "privacy-prepared", from: proof.value, to: !proof.value };
        }
        if (!grant || grant.token !== input.privacy || grant.route !== route || grant.document !== state.document || Date.now() >= grant.expires)
            return refuse("privacy-stale");
        if (input.operation === "privacy-verify") {
            return grant.dispatched && proof.value === grant.to ? { status: "privacy-confirmed" } : waiting("privacy-value-unconfirmed");
        }
        if (grant.dispatched || grant.node !== proof.node || grant.heading !== heading || proof.value !== grant.from)
            return refuse("privacy-stale");
        // Consume prior confirmation before the sole dispatch. Provider-owned
        // confirmation dialogs, if any, are not handled or approved here.
        grant.dispatched = true;
        const final = privacyEvidence();
        if (!final || final.node !== proof.node || final.value !== grant.from)
            return refuse("privacy-stale");
        final.node.click();
        return { status: "privacy-dispatched" };
    }
    if (input.operation === "archive-prepare" || input.operation === "archive-confirm" || input.operation === "archive-cancel" || input.operation === "archive-verify") {
        if (category !== "Archived chats" || route !== archiveRoute || popup || !input.archive)
            return refuse("archive-unverified");
        const grant = state.archive;
        if (input.operation === "archive-cancel") {
            if (grant?.token !== input.archive)
                return refuse("archive-stale");
            delete state.archive;
            return { status: "archive-confirmed" };
        }
        const proof = archiveEvidence();
        if (!proof || !proof.settled)
            return refuse("archive-unverified");
        if (input.operation === "archive-prepare") {
            const prior = state.last, row = prior?.rows.find(candidate => candidate.item.id === input.id);
            const matches = proof.rows.filter(candidate => row?.archive && sameArchiveRow(candidate, row.archive) && candidate.mutable);
            if (!prior || prior.fingerprint !== input.fingerprint || fingerprint !== input.fingerprint || row?.action !== "archive-prepare" ||
                matches.length !== 1 || !matches[0].destination || prior.rows.filter(candidate => candidate.archive?.destination === matches[0].destination).length !== 1)
                return refuse("archive-stale");
            delete state.last;
            const chosen = matches[0];
            state.archive = { token: input.archive, row: chosen, remaining: proof.rows.filter(candidate => candidate !== chosen), heading, region: proof.region, route, document: state.document, expires: Date.now() + 60_000, dispatched: false };
            const lease = input.archive;
            setTimeout(() => { if (state.archive?.token === lease)
                delete state.archive; }, 60_000);
            return { status: "archive-prepared", title: chosen.title, ...(chosen.group ? { group: chosen.group } : {}) };
        }
        if (!grant || grant.token !== input.archive || grant.route !== route || grant.document !== state.document || grant.heading !== heading || grant.region !== proof.region ||
            Date.now() >= grant.expires)
            return refuse("archive-stale");
        const unchangedRemaining = (items) => items.length === grant.remaining.length && grant.remaining.every(row => items.filter(item => sameArchiveRow(item, row)).length === 1);
        if (input.operation === "archive-verify") {
            // A row merely becoming hidden/virtualized or another row moving
            // is not proof of restoration. Last-row removal additionally needs
            // the provider's genuine visible empty state.
            const remainingLinks = proof.region.querySelectorAll('a[href]');
            const targetAbsent = remainingLinks.length <= 512 && !Array.from(remainingLinks).some(node => node instanceof HTMLAnchorElement && archiveDestination(node) === grant.row.destination);
            const absent = grant.dispatched && !grant.row.node.isConnected && !grant.row.button.isConnected && targetAbsent &&
                !proof.rows.some(row => row.destination === grant.row.destination) && unchangedRemaining(proof.rows) &&
                (proof.rows.length > 0 || proof.empty);
            return absent ? { status: "archive-confirmed" } : waiting("archive-value-unconfirmed");
        }
        if (grant.dispatched)
            return refuse("archive-stale");
        const matching = proof.rows.filter(row => sameArchiveRow(row, grant.row) && row.mutable);
        if (matching.length !== 1 || !unchangedRemaining(proof.rows.filter(row => row !== matching[0])))
            return refuse("archive-stale");
        const final = archiveEvidence();
        if (!final || !final.settled || final.region !== grant.region || final.rows.filter(row => sameArchiveRow(row, grant.row) && row.mutable).length !== 1 ||
            !unchangedRemaining(final.rows.filter(row => !sameArchiveRow(row, grant.row))) || Date.now() >= input.expiresAt)
            return refuse("archive-stale");
        // Consume human confirmation before the only click. Never invoke the
        // adjacent Delete button or a provider confirmation popup.
        grant.dispatched = true;
        grant.row.button.click();
        return { status: "archive-dispatched" };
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
    const readOnlyCategory = !popup && row.action === "navigate" && previous?.action === "navigate" &&
        previous.item.label === row.item.label && previous.value === row.value && previous.destination === row.destination && !previous.item.disabled;
    const localBack = input.mode === "section" && !popup && row.action === "back" && row.item.id === "back" && previous?.action === "back" && previous.item.id === "back" && previous.node === null && row.node === null;
    if (!readOnlyCategory && !localBack && (input.fingerprint !== fingerprint || rows.length !== prior.rows.length || rows.some((r, i) => r.action !== "navigate" && (r.node !== prior.rows[i].node || r.petRadio !== prior.rows[i].petRadio || r.petGroup !== prior.rows[i].petGroup || r.voiceRadio !== prior.rows[i].voiceRadio || r.voiceLabel !== prior.rows[i].voiceLabel || r.voiceSpan !== prior.rows[i].voiceSpan || r.voiceGroup !== prior.rows[i].voiceGroup))))
        return refuse("menu-node-changed");
    const node = row.node;
    delete state.last;
    if (row.action === "pet-upload-open" && !popup && node && input.petPicker && category === "Pets" && petTrigger() === node && livePopups().length === 0 && node instanceof HTMLButtonElement) {
        state.petUpload = { lease: input.nonce, trigger: node, route, document: state.document, phase: "opening" };
        node.click();
        return { status: "dispatched", action: "pet-upload-open", label: "Upload a pet" };
    }
    if (row.action === "voice-open" && !popup && node) {
        const proof = voiceSelectorTrigger(node, region);
        if (!proof || proof.spec.name !== row.item.label || proof.meaning?.current !== row.value || livePopups().length)
            return refuse("voice-trigger-unverified");
        state.drop = { node, heading, label: row.item.label, route, category, page: 0, opened: false, dispatch: "click", voice: { entry: proof.entry, id: proof.id, baseline: row.value, pending: row.value, opened: false } };
        node.click();
        return { status: "dispatched", action: "voice-open", label: row.item.label };
    }
    if (drop?.voice && popup && row.action === "voice-cancel") {
        const proof = voiceDialogShell();
        if (!proof || proof.cancel !== node || row.value !== proof.session.baseline || disabled(proof.cancel))
            return refuse("voice-cancel-unverified");
        proof.cancel.click();
        return { status: "dispatched", action: "voice-cancel", label: drop.label, expected: proof.session.baseline };
    }
    if (drop?.voice && popup && ["voice-select", "voice-done"].includes(row.action)) {
        const proof = voiceDialog();
        if (!proof)
            return refuse("voice-dialog-unverified");
        if (row.action === "voice-select") {
            const option = proof.options.find(o => o.radio === row.voiceRadio && o.label === row.voiceLabel && o.span === row.voiceSpan && o.span === node && o.name === row.value && o.selected === row.item.selected && !o.disabled);
            if (!option || proof.group !== row.voiceGroup)
                return refuse("voice-choice-unverified");
            const before = proof.selected.name;
            if (!option.selected) {
                proof.session.pending = option.name;
                option.radio.click();
            }
            return { status: "dispatched", action: "voice-select", label: drop.label, before, expected: option.name };
        }
        const save = row.action === "voice-done", button = save ? proof.done : proof.cancel, expected = save ? proof.selected.name : proof.session.baseline;
        if (button !== node || row.value !== expected || disabled(button))
            return refuse("voice-action-unverified");
        button.click();
        return { status: "dispatched", action: save ? "voice-done" : "voice-cancel", label: drop.label, expected };
    }
    if (row.action === "scroll-page" && popup && drop && node && row.value !== undefined) {
        const viewport = languageViewport(popup, drop.label), target = Number(row.value);
        if (!viewport || viewport.node !== node || !Number.isFinite(target) || target !== (row.item.id === "scroll:previous" ? viewport.previous : row.item.id === "scroll:next" ? viewport.next : -1) || Math.abs(target - viewport.top) < 2 || popupFor(drop.node) !== popup)
            return refuse("popup-scroll-unverified");
        // A single reversible offset change in the actual owned viewport.
        // No focus, keyboard/selection action, global scroll or retry.
        node.scrollTo({ top: target, behavior: "instant" });
        return { status: "dispatched", action: "scroll-page", expected: String(target) };
    }
    if (row.action === "page" && popup && drop && row.node === drop.node && row.value !== undefined) {
        const page = Number(row.value);
        if (!Number.isInteger(page) || page < 0 || page > 1 || Math.abs(page - drop.page) !== 1)
            return refuse("popup-page-unverified");
        drop.page = page;
        return { status: "dispatched", action: "page", expected: String(page) };
    }
    if (row.action === "plugin-detail" && !popup && category === "Plugins" && route === "https://chatgpt.com/settings/plugins-settings") {
        const catalog = pluginCatalogEvidence(), entry = catalog.entries.find(x => x.link === node && x.name === row.item.label && x.link.href === row.destination);
        if (!entry || !row.destination || !visible(entry.link) || !/^https:\/\/chatgpt\.com\/settings\/plugins-settings\/plugin_(?:asdk_app_|connector_(?:1p_)?)[a-f0-9]{24,64}$/u.test(row.destination))
            return refuse("plugin-detail-target-changed");
        if (entry.link.hasAttribute("download") || entry.link.target && entry.link.target !== "_self" || entry.link.href !== row.destination)
            return refuse("plugin-detail-target-changed");
        entry.link.click();
        return { status: "dispatched", action: "plugin-detail", label: row.item.label, destination: row.destination };
    }
    if (row.action === "back") {
        if (popup && drop) {
            const focus = document.activeElement;
            const target = focus instanceof HTMLElement && popup.contains(focus) ? focus : popup;
            target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        }
        return { status: "dispatched", action: "back" };
    }
    if (!node || !visible(node) || (popup && drop && (row.action === "option" || row.action === "check-option") ? languageDisabled(node, drop.label) : disabled(node)))
        return refuse("control-unavailable");
    if (row.action === "navigate") {
        if (row.value === category)
            return { status: "dispatched", action: "navigate", category, ...(row.destination ? { destination: row.destination } : {}) };
        if (!safeCategoryClick(node))
            return refuse("category-target-unavailable");
        if (row.destination) {
            if (categoryDestination(node) !== row.destination)
                return refuse("category-destination-changed");
            location.assign(row.destination);
            return { status: "dispatched", action: "navigate", category: row.value, destination: row.destination };
        }
        node.click();
        return { status: "dispatched", action: "navigate", category: row.value };
    }
    if (row.action === "pet-select" && !popup) {
        const pets = petsEvidence(), p = pets?.rows.filter(x => x.target === node && x.radio === row.petRadio && pets.group === row.petGroup && x.name === row.item.label && x.name === row.value && x.selected === row.item.selected && !x.disabled);
        if (!p || p.length !== 1)
            return refuse("pet-selection-unverified");
        const before = pets.rows.find(x => x.selected).name;
        // Associated label activation follows the provider's ordinary native
        // radio behavior. No focus, raw value assignment, or retry.
        if (!p[0].selected)
            node.click();
        return { status: "dispatched", action: "pet-select", label: row.item.label, before, expected: row.item.label };
    }
    if (row.action === "toggle" && !popup && category === "Voice" && voiceOwner(node)?.id === "voice-live-transcription" && voiceOwner(node)?.meaning) {
        const before = controlValue(node, row.item.label);
        if ((before !== "true" && before !== "false") || row.value !== (before === "true" ? "false" : "true") || !localAction(node))
            return refuse("control-unavailable");
        node.click();
        return { status: "dispatched", action: "toggle", label: row.item.label, before, expected: row.value };
    }
    if (row.action === "toggle" && category !== "Voice" && mutableLabel(category, row.item.label) && !popup) {
        const before = controlValue(node);
        node.click();
        return { status: "dispatched", action: "toggle", label: row.item.label, before, expected: row.value };
    }
    if (row.action === "dropdown" && !popup && mutableLabel(category, row.item.label) && popupControl(node) && localAction(node) && voicePreferencePopup(node, row.item.label) && node.getAttribute("aria-expanded") !== "true") {
        // Native non-Radix button activation is click-based; a synthetic Enter
        // does not trigger its browser default action. Radix keyboard controls
        // and custom ARIA controls retain their proven keyboard path. Dispatch
        // exactly once, then observe rather than guessing a second action.
        const dispatch = node.getAttribute("aria-haspopup") === "dialog" || node instanceof HTMLButtonElement && !node.hasAttribute("data-state") ? "click" : "key";
        const voiceSnapshot = () => ({ field: fieldLabel(node, region), name: label(node), value: controlValue(node, row.item.label),
            semantics: ["role", "aria-haspopup", "aria-controls", "aria-owns", "aria-expanded", "data-state"].map(attr => node.getAttribute(attr)) });
        const beforeVoice = category === "Voice" ? voiceSnapshot() : null;
        if (beforeVoice && beforeVoice.field !== row.item.label)
            return refuse("control-unavailable");
        node.focus({ preventScroll: true });
        if (!localAction(node) || !visible(node) || disabled(node) || livePopups().length || !popupControl(node) || !voicePreferencePopup(node, row.item.label) || node.getAttribute("aria-expanded") === "true")
            return refuse("control-unavailable");
        if (beforeVoice) {
            const fresh = voiceSnapshot();
            if (fresh.field !== row.item.label || fresh.name !== beforeVoice.name || fresh.value !== beforeVoice.value || !fresh.semantics.every((value, i) => value === beforeVoice.semantics[i]))
                return refuse("control-unavailable");
        }
        state.drop = { node, heading, label: row.item.label, route, category, page: 0, opened: false, dispatch };
        if (dispatch === "click")
            node.click();
        else
            node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
        return { status: "dispatched", action: "dropdown", label: row.item.label };
    }
    if (row.action === "option" && node instanceof HTMLSelectElement && !popup) {
        const index = Number(row.value), option = node.options[index];
        if (!option || option.disabled || option.hidden || !safeChoice(bounded(option.label)))
            return refuse();
        const before = controlValue(node), expected = bounded(option.label);
        if (!option.selected) {
            node.selectedIndex = index;
            node.dispatchEvent(new Event("input", { bubbles: true }));
            node.dispatchEvent(new Event("change", { bubbles: true }));
        }
        return { status: "dispatched", action: "option", label: row.item.label, before, expected };
    }
    const focusOption = (node, popup, field, fieldName, row) => {
        if (category === "Voice" && !voicePreferencePopup(field, fieldName))
            return false;
        const beforePresentation = optionPresentation(node, fieldName), beforeLabel = beforePresentation.name, beforeValue = controlValue(field, fieldName), before = popupOptionState(node, popup, beforeLabel, beforeValue);
        if (beforeLabel !== row.item.label || beforePresentation.detail !== row.item.detail || !safeChoice(beforeLabel) || before.selected !== row.item.selected || before.check !== (row.action === "check-option"))
            return false;
        const beforeSemantics = [node.getAttribute("aria-haspopup"), node.getAttribute("aria-expanded"), node.hasAttribute("data-state"), node.hasAttribute("data-radix-collection-item")];
        node.focus({ preventScroll: true });
        if (!localAction(node) || !visible(node) || languageDisabled(node, fieldName) || popupFor(field) !== popup || !popup.contains(node) || category === "Voice" && !voicePreferencePopup(field, fieldName))
            return false;
        const afterPresentation = optionPresentation(node, fieldName), afterLabel = afterPresentation.name, afterValue = controlValue(field, fieldName), after = popupOptionState(node, popup, afterLabel, afterValue);
        const afterSemantics = [node.getAttribute("aria-haspopup"), node.getAttribute("aria-expanded"), node.hasAttribute("data-state"), node.hasAttribute("data-radix-collection-item")];
        return afterLabel === row.item.label && afterPresentation.detail === row.item.detail && safeChoice(afterLabel) && beforeValue === afterValue &&
            before.role === after.role && before.check === after.check && before.status === after.status && before.selected === after.selected &&
            beforeSemantics.every((value, i) => value === afterSemantics[i]);
    };
    if (row.action === "check-option" && popup && drop && popup.contains(node) && localAction(node) && mutableLabel(category, drop.label) && safeChoice(row.item.label)) {
        const before = String(row.item.selected === true);
        if (!focusOption(node, popup, drop.node, drop.label, row))
            return refuse("control-unavailable");
        node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
        return { status: "dispatched", action: "check-option", label: row.item.label, before, expected: row.value };
    }
    if (row.action === "option" && popup && drop && popup.contains(node) && localAction(node) && mutableLabel(category, drop.label) && safeChoice(row.item.label)) {
        const before = controlValue(drop.node, drop.label);
        if (!focusOption(node, popup, drop.node, drop.label, row))
            return refuse("control-unavailable");
        if (node.getAttribute("role") === "radio" || node instanceof HTMLButtonElement && !node.hasAttribute("data-radix-collection-item") && !node.hasAttribute("data-state") && !node.matches('[role="option"],[role="menuitemradio"]'))
            node.click();
        else
            node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
        return { status: "dispatched", action: "option", label: drop.label, before, expected: row.value };
    }
    return refuse();
}
function canonicalSettingsRoute(value) { try {
    const u = new URL(value);
    return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash && /^\/settings(?:\/[a-z0-9-]+|\/plugins-settings\/plugin_(?:asdk_app_|connector_(?:1p_)?)[a-f0-9]{24,64}(?:\/permissions)?)?\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
}
catch {
    return null;
} }
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
export function createAssistantAccountSettings(contents, petContext) {
    const petTransport = petContext ? createPetUploadHandoff(contents, petContext) : null;
    let petFile = null;
    const owner = randomUUID();
    let disposed = false, busy = false, instructionQueryLease = false;
    let textEditor = null;
    let privacyGrant = null;
    let archiveGrant = null;
    let pluginToolGrant = null;
    let detailTarget = null;
    let shortcutEditor = null;
    let current = null;
    const refuse = (reason) => ({ outcome: "refused", reason });
    const uncertain = (reason) => ({ outcome: "uncertain", reason });
    const alive = () => !disposed && !contents.isDestroyed();
    async function act(operation, token, id, stillSelected, petDraft) {
        if (!alive() || !stillSelected() || busy || textEditor || privacyGrant || archiveGrant || shortcutEditor || pluginToolGrant)
            return refuse("settings-unavailable");
        if ((operation === "select" && id === "pet-upload-submit") !== Boolean(petDraft))
            return refuse("settings-pet-upload-draft-unverified");
        if (operation !== "open" && (!current || current.token !== token))
            return refuse("settings-stale");
        if (operation === "select" && (!id || !current?.view.items.some(item => item.id === id && !item.disabled && item.control !== "text" && item.control !== "privacy-switch" && item.control !== "shortcut" && item.control !== "plugin-tool-switch" && item.control !== "plugin-permission-choice")))
            return refuse("settings-choice");
        if (operation === "open" && (token !== undefined || id !== undefined) || operation === "close" && id !== undefined)
            return refuse("settings-request");
        const prior = current;
        current = null;
        busy = true;
        const deadline = Date.now() + (id === "pet-file-pick" ? 120_000 : 8500);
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
                const script = `(${pageSettings.toString()})(${JSON.stringify({ petPicker: Boolean(petTransport), ...request, ...(detailTarget ? { pluginDetail: detailTarget } : {}), owner, nonce: randomUUID(), expiresAt })})`;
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
        const readSettledSection = async (predicate, ms = 4300) => {
            const until = Math.min(deadline, Date.now() + ms);
            let latest = null, seenAt = 0, stableAt = 0, positive = 0;
            while (alive() && stillSelected() && Date.now() < until) {
                const result = await call({ operation: "read", mode: "section" });
                if (result?.status === "ready" && predicate(result.view)) {
                    const now = Date.now(), view = result.view;
                    if (!seenAt)
                        seenAt = now;
                    if (latest?.fingerprint === view.fingerprint)
                        positive++;
                    else {
                        stableAt = now;
                        positive = 1;
                    }
                    latest = view;
                    const unsupported = view.items.every(item => item.id === "back" || /^category:\d+$/u.test(item.id) || item.disabled && item.kind === "dialog");
                    // Let slow provider rows hydrate before issuing an actionable menu
                    // token. A genuinely unknown category still yields a bounded result.
                    if (positive >= 3 && now - stableAt >= 340 && now - seenAt >= (unsupported ? 1800 : 1350))
                        return view;
                }
                else if (result?.status === "ready") {
                    machineReason = "observed-state-differs";
                    latest = null;
                    seenAt = 0;
                    stableAt = 0;
                    positive = 0;
                }
                await sleep(120);
            }
            return alive() && stillSelected() && latest && Date.now() - stableAt >= 200 && positive >= 2 ? latest : null;
        };
        const readSettledPopup = async (predicate, ms = 3300) => {
            const until = Math.min(deadline, Date.now() + ms);
            let latest = null, seenAt = 0, stableAt = 0, positive = 0;
            while (alive() && stillSelected() && Date.now() < until) {
                const result = await call({ operation: "read", mode: "section" });
                if (result?.status === "ready" && predicate(result.view)) {
                    const now = Date.now(), view = result.view;
                    if (!seenAt)
                        seenAt = now;
                    if (latest?.fingerprint === view.fingerprint)
                        positive++;
                    else {
                        stableAt = now;
                        positive = 1;
                    }
                    latest = view;
                    const selectable = view.items.some(item => (item.id.startsWith("option:") || item.id.startsWith("voice-option:")) && !item.disabled);
                    if (positive >= 3 && now - stableAt >= 280 && now - seenAt >= (selectable ? 650 : 2200))
                        return view;
                }
                else if (result?.status === "ready") {
                    machineReason = result.view.popupDiagnostic;
                    latest = null;
                    seenAt = 0;
                    stableAt = 0;
                    positive = 0;
                }
                else {
                    latest = null;
                    seenAt = 0;
                    stableAt = 0;
                    positive = 0;
                }
                await sleep(100);
            }
            return alive() && stillSelected() && latest && Date.now() - stableAt >= 200 && positive >= 2 ? latest : null;
        };
        const present = (view, mode, outcome = "confirmed", reason) => {
            const next = randomUUID();
            current = { token: next, view, mode };
            return { outcome, ...(reason ? { reason } : {}), menu: { token: next, title: view.title, items: view.items, ...(view.partial ? { partial: true } : {}) } };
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
                const closed = await readUntil(mode, v => !v.popup && v.route === view.route && (dismissed.action !== "voice-cancel" || v.items.filter(item => item.id.startsWith("voice:") && item.label === dismissed.label && item.detail === dismissed.expected).length === 1), 1300);
                if (closed && dismissed.action === "pet-upload-cancel") {
                    petTransport?.cancelConfirmed();
                    petFile = null;
                }
                return closed ? { outcome: "confirmed" } : uncertain("settings-popup-close-unconfirmed");
            }
            const pluginEntry = view.pluginEntries?.find(row => row.id === id);
            if (pluginEntry) {
                const fresh = await readUntil(mode, v => v.route === view.route && v.category === "Plugins" && !v.popup && v.pluginEntries?.some(row => row.id === pluginEntry.id && row.label === pluginEntry.label && row.destination === pluginEntry.destination) === true, 1800);
                if (!fresh)
                    return refuse(`settings-plugin-detail-preflight:${machineReason}`);
                detailTarget = { route: pluginEntry.destination, label: pluginEntry.label, catalogRoute: view.route };
                const dispatched = await call({ operation: "choose", mode, route: fresh.route, document: fresh.document, fingerprint: fresh.fingerprint, id: pluginEntry.id });
                if (dispatched && dispatched.status !== "dispatched") {
                    detailTarget = null;
                    return refuse(`settings-plugin-detail-dispatch:${machineReason}`);
                }
                if (dispatched?.status === "dispatched" && (dispatched.action !== "plugin-detail" || dispatched.destination !== pluginEntry.destination || dispatched.label !== pluginEntry.label)) {
                    detailTarget = null;
                    return uncertain("settings-plugin-detail-receipt-mismatch");
                }
                const next = await readSettledSection(v => v.pluginDetailOpen === true && v.route === pluginEntry.destination && v.title === pluginEntry.label, 4600);
                if (next)
                    return present(next, "section");
                detailTarget = null;
                return uncertain(`settings-plugin-detail-navigation:${machineReason}`);
            }
            if (view.pluginDetailOpen && id === "plugin-permissions") {
                if (!detailTarget || detailTarget.route !== view.route || detailTarget.permissionOpen)
                    return refuse("plugin-permission-owner-unverified");
                const expected = detailTarget.route + "/permissions";
                detailTarget.permissionOpen = true;
                const dispatched = await call({ operation: "choose", mode, route: view.route, document: view.document, fingerprint: view.fingerprint, id });
                if (dispatched && dispatched.status !== "dispatched") {
                    delete detailTarget.permissionOpen;
                    return refuse("plugin-permission-dispatch-unconfirmed");
                }
                if (dispatched?.status === "dispatched" && (dispatched.action !== "plugin-permissions" || dispatched.destination !== expected))
                    return uncertain("plugin-permission-receipt-mismatch");
                const next = await readSettledSection(v => v.route === expected && v.pluginPermissionsOpen === true, 4600);
                return next ? present(next, "section") : uncertain("plugin-permission-navigation-unconfirmed");
            }
            if (view.pluginPermissionsOpen && id === "plugin-permissions-back") {
                if (!detailTarget?.permissionOpen || detailTarget.route + "/permissions" !== view.route)
                    return refuse("plugin-permission-owner-unverified");
                const expected = detailTarget.route;
                const dispatched = await call({ operation: "choose", mode, route: view.route, document: view.document, fingerprint: view.fingerprint, id });
                if (dispatched && dispatched.status !== "dispatched")
                    return refuse("plugin-permission-back-unconfirmed");
                if (dispatched?.status === "dispatched" && (dispatched.action !== "plugin-permissions-back" || dispatched.destination !== expected))
                    return uncertain("plugin-permission-back-mismatch");
                const next = await readSettledSection(v => v.route === expected && v.pluginDetailOpen === true, 4600);
                if (next)
                    delete detailTarget.permissionOpen;
                return next ? present(next, "section") : uncertain("plugin-permission-back-unconfirmed");
            }
            if (view.pluginDetailOpen && id === "plugin-back") {
                if (!detailTarget || detailTarget.route !== view.route)
                    return refuse("plugin-detail-owner-unverified");
                const expected = detailTarget.catalogRoute;
                const dispatched = await call({ operation: "choose", mode, route: view.route, document: view.document, fingerprint: view.fingerprint, id });
                if (dispatched && dispatched.status !== "dispatched")
                    return refuse("plugin-back-dispatch-unconfirmed");
                if (dispatched?.status === "dispatched" && (dispatched.action !== "plugin-back" || dispatched.destination !== expected))
                    return uncertain("plugin-back-receipt-mismatch");
                const next = await readSettledSection(v => v.route === expected && v.category === "Plugins" && !v.pluginDetailOpen, 4600);
                detailTarget = null;
                return next ? present(next, "section") : uncertain("plugin-back-unconfirmed");
            }
            // A category is an explicit read-only navigation, not a settings
            // mutation. Re-observe the same route and source heading before its
            // single dispatch; this tolerates a provider hydration/remount without
            // reusing a prior-document node. The destination must still be the
            // exact category originally offered to the user.
            const requestedCategory = !view.popup ? view.navigation.find(row => row.id === id) : undefined;
            if (requestedCategory) {
                const fresh = await readUntil(mode, v => v.route === view.route && v.category === view.category && !v.popup &&
                    v.navigation.some(row => row.id === requestedCategory.id && row.label === requestedCategory.label && row.category === requestedCategory.category && row.destination === requestedCategory.destination), 1800);
                if (!fresh) {
                    const reason = `settings-navigation-preflight:${machineReason}`;
                    const source = await readUntil(mode, v => v.route === view.route && v.category === view.category && !v.popup, 700);
                    return source ? present(source, mode, "refused", reason) : refuse(reason);
                }
                const dispatch = await call({ operation: "choose", mode, route: fresh.route, document: fresh.document, fingerprint: fresh.fingerprint, id: requestedCategory.id });
                const dispatchReason = machineReason;
                if (dispatch && dispatch.status !== "dispatched") {
                    const reason = `settings-navigation-dispatch:${dispatchReason}`;
                    const source = await readUntil(mode, v => v.route === view.route && v.category === view.category && !v.popup, 700);
                    return source ? present(source, mode, "refused", reason) : refuse(reason);
                }
                if (dispatch?.status === "dispatched" && (dispatch.action !== "navigate" || dispatch.category !== requestedCategory.category || dispatch.destination !== requestedCategory.destination))
                    return uncertain("settings-navigation-receipt-mismatch");
                // A full navigation can destroy the click's isolated context before
                // its receipt returns. Never click again. A later exact destination
                // observation is sufficient only for this non-mutating navigation.
                const next = await readSettledSection(v => v.category === requestedCategory.category && !v.popup &&
                    (!requestedCategory.destination || v.route === requestedCategory.destination), 5000);
                if (next)
                    return present(next, "section");
                const reason = `settings-navigation-unconfirmed:${dispatchReason}:${machineReason}`;
                // A failed destination observation is not proof of closure or a
                // second click. Keep only a newly observed exact source menu so the
                // user can explicitly choose a different category without reopening.
                const source = await readUntil(mode, v => v.route === view.route && v.category === view.category && !v.popup, 900);
                return source ? present(source, mode, "uncertain", reason) : uncertain(reason);
            }
            if (id === "pet-upload-submit" && (!petFile || !petTransport?.ready(petFile)))
                return refuse("pet-file-stale");
            const result = await call({ operation: "choose", mode, route: view.route, document: view.document, fingerprint: view.fingerprint, id: id, ...(id === "pet-upload-submit" && petFile && petDraft ? { petFile, petDraft } : {}) });
            if (!result)
                return uncertain(`settings-selection-unconfirmed:${machineReason}`);
            if (result.status === "pet-file-admitted") {
                if (!petTransport)
                    return refuse("pet-picker-unavailable");
                const check = async () => { const proof = await call({ operation: "pet-file-check", mode, route: view.route, document: view.document, petLease: result.lease }); return proof?.status === "pet-file-admitted" && proof.lease === result.lease; };
                const chosen = await petTransport.pick(check);
                if (chosen.outcome === "staged") {
                    const verified = await call({ operation: "pet-file-confirm", mode, route: view.route, document: view.document, petLease: result.lease, petFile: chosen.file });
                    if (verified?.status !== "pet-file-verified")
                        return uncertain("pet-file-unconfirmed");
                    petFile = chosen.file;
                    const next = await readUntil("section", v => v.popup && v.route === view.route && v.items.some(i => i.id === "pet-upload-submit" && !i.disabled), 1800);
                    return next ? present(next, "section") : uncertain("pet-file-unconfirmed");
                }
                if (chosen.outcome === "uncertain")
                    return uncertain("pet-file-unconfirmed");
                const reset = await call({ operation: "pet-file-check", mode, route: view.route, document: view.document, petLease: result.lease, petPicker: false });
                if (reset?.status !== "pet-file-verified")
                    return uncertain("pet-picker-close-unconfirmed");
                const next = await readUntil("section", v => v.popup && v.route === view.route, 1500);
                return next ? present(next, "section", chosen.outcome === "cancelled" ? "confirmed" : "refused", ("reason" in chosen ? chosen.reason : undefined)) : refuse("pet-picker-unavailable");
            }
            if (result.status !== "dispatched") {
                const reason = machineReason;
                const fresh = await readUntil(mode, v => v.route === view.route, 800);
                return fresh ? present(fresh, mode, "refused", `settings-selection-stale:${reason}`) : refuse(`settings-selection-stale:${reason}`);
            }
            if (result.action === "navigate")
                return uncertain("settings-navigation-not-admitted");
            if (result.action === "back") {
                const nextMode = view.popup ? "section" : "categories";
                const next = nextMode === "section" ? await readSettledSection(v => !v.popup && v.route === view.route, 2200) : await readUntil(nextMode, v => !v.popup && v.route === view.route, 1500);
                return next ? present(next, nextMode) : uncertain("settings-navigation-unconfirmed");
            }
            if (result.action === "pet-upload-open") {
                const next = await readSettledPopup(v => v.popup && v.title === "Upload a pet" && v.route === view.route, 3300);
                return next ? present(next, "section") : uncertain(`settings-pet-upload-dialog-unconfirmed:${machineReason}`);
            }
            if (result.action === "pet-upload-cancel") {
                const next = await readSettledSection(v => !v.popup && v.route === view.route, 3000);
                if (next) {
                    petTransport?.cancelConfirmed();
                    petFile = null;
                    return present(next, "section");
                }
                return uncertain("pet-cancel-unconfirmed");
            }
            if (result.action === "pet-upload-submit") {
                // No observed success receipt/custom-pet identity is available.
                // Wait for possible provider closure, but retain the owning view
                // and staged file if the receipt remains uncertain. No replay.
                const finished = await readUntil("section", v => v.route === view.route && !v.popup && v.popupDiagnostic === "pet-upload-submitted-unverified", 4000);
                const observed = finished ?? await readUntil("section", v => v.route === view.route && v.popupDiagnostic === "pet-upload-submitted-unverified", 500);
                return observed ? present(observed, "section", "uncertain", "pet-upload-submitted-unverified") : uncertain("pet-upload-submitted-unverified");
            }
            if (result.action === "dropdown" || result.action === "voice-open") {
                const next = await readSettledPopup(v => v.popup && v.title === result.label && v.route === view.route, 3300);
                return next ? present(next, "section") : uncertain(`settings-options-unconfirmed:${machineReason}`);
            }
            if (result.action === "voice-select") {
                const next = await readUntil("section", v => v.popup && v.title === result.label && v.route === view.route && v.items.filter(item => item.id.startsWith("voice-option:") && item.label === result.expected && item.selected).length === 1, 1900);
                return next ? present(next, "section") : uncertain("voice-selection-unconfirmed");
            }
            if (result.action === "voice-done" || result.action === "voice-cancel") {
                const next = await readSettledSection(v => !v.popup && v.route === view.route && v.items.filter(item => item.id.startsWith("voice:") && item.label === result.label && item.detail === result.expected).length === 1, 3000);
                return next ? present(next, "section") : uncertain("voice-preference-unconfirmed");
            }
            if (result.action === "scroll-page") {
                const next = await readSettledPopup(v => v.popup && v.title === view.title && v.route === view.route && typeof v.popupScroll === "number" && Math.abs(v.popupScroll - Number(result.expected)) <= 2, 3100);
                return next ? present(next, "section") : uncertain(`settings-options-scroll-unconfirmed:${machineReason}`);
            }
            if (result.action === "page") {
                const next = await readSettledPopup(v => v.popup && v.title === view.title && v.route === view.route && v.popupPage === Number(result.expected), 1800);
                return next ? present(next, "section") : uncertain(`settings-options-page-unconfirmed:${machineReason}`);
            }
            if (result.action === "check-option") {
                // A multiselect remains open after a genuine choice. Verify the
                // exact option's new visible selected state; never re-open a popup
                // or implicitly close it when the provider behaves differently.
                const next = await readUntil("section", v => v.route === view.route && v.popup && v.title === view.title && v.items.filter(item => item.id.startsWith("option:") && item.label === result.label && item.selected === (result.expected === "true")).length === 1, 1900);
                if (next)
                    return present(next, "section");
                const fresh = await readUntil("section", v => v.route === view.route, 500);
                return fresh ? present(fresh, "section", "uncertain", "settings-multiselect-unconfirmed") : uncertain("settings-multiselect-unconfirmed");
            }
            // A genuine option/switch is never clicked a second time. Read only
            // after dispatch, and require the expected selected value or state.
            const expected = (v) => v.route === view.route && v.items.some(item => result.action === "pet-select" ? !v.popup && item.id.startsWith("pet:") && item.label === result.expected && item.selected === true : result.action === "toggle" ? !v.popup && item.id.startsWith("control:") && item.label === result.label && item.selected === (result.expected === "true") : v.popup ? item.id.startsWith("option:") && v.title === result.label && item.label === result.expected && item.selected === true : item.id.startsWith("control:") && (item.selected && item.label === result.label || item.label === result.label && item.detail === result.expected));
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
    async function actText(operation, token, id, value, stillSelected) {
        if (!alive() || !stillSelected() || busy || privacyGrant || archiveGrant || shortcutEditor || pluginToolGrant)
            return refuse("settings-unavailable");
        if (operation === "open") {
            if (textEditor || !current || current.token !== token || id !== "custom-instructions" && id !== "voice-dictionary-add" || value !== undefined || !current.view.items.some(item => item.id === id && !item.disabled && item.control === "text"))
                return refuse("text-editor-stale");
        }
        else if (!textEditor || textEditor.token !== token || id !== undefined || operation === "cancel" && value !== undefined || operation === "save" && (textEditor.fields ? (!value || typeof value !== "object" || Object.keys(value).length !== 4 || Object.entries(textEditor.fields).some(([key, max]) => typeof value[key] !== "string" || value[key].length > max)) : typeof value !== "string" || value.length < 1 || value.length > textEditor.maxLength))
            return refuse("text-editor-stale");
        const prior = current, editor = textEditor;
        current = null;
        textEditor = null;
        busy = true;
        const deadline = Date.now() + 7000;
        const route = prior?.view.route ?? editor?.route, document = prior?.view.document ?? editor?.document;
        const instructionOwned = route === "https://chatgpt.com/settings/personalization" && (prior?.view.instructionView === true || Boolean(editor?.fields));
        if (instructionOwned)
            instructionQueryLease = true;
        const exactInstructionQuery = () => instructionOwned && instructionQueryLease && contents.getURL() === "https://chatgpt.com/settings/personalization?instructions=chatgpt";
        const compatible = () => Boolean(route && document && alive() && stillSelected() && Date.now() < deadline && (canonicalSettingsRoute(contents.getURL()) === route || exactInstructionQuery()) && !contents.isLoadingMainFrame());
        async function call(request) {
            if (!compatible())
                return null;
            const expiresAt = Math.min(deadline, Date.now() + 1000);
            let timer;
            try {
                const script = `(${pageSettings.toString()})(${JSON.stringify({ ...request, ...(instructionOwned && instructionQueryLease ? { instructionQuery: true } : {}), owner, nonce: randomUUID(), route, document, mode: "section", expiresAt })})`;
                const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1004, [{ code: script }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
                return compatible() && result && typeof result.status === "string" ? result : null;
            }
            catch {
                return null;
            }
            finally {
                if (timer)
                    clearTimeout(timer);
            }
        }
        async function menu(outcome, reason) {
            const r = await call({ operation: "read" });
            if (r?.status !== "ready" || r.view.category !== (route === "https://chatgpt.com/settings/voice" ? "Voice" : "Personalization") || r.view.popup)
                return { outcome, ...(reason ? { reason } : {}) };
            const next = randomUUID();
            current = { token: next, view: r.view, mode: "section" };
            return { outcome, ...(reason ? { reason } : {}), menu: { token: next, title: r.view.title, items: r.view.items, ...(r.view.partial ? { partial: true } : {}) } };
        }
        try {
            if (operation === "open" && prior) {
                const next = randomUUID();
                if (id === "voice-dictionary-add") {
                    const opened = await call({ operation: "dictionary-open", editor: next, id, fingerprint: prior.view.fingerprint });
                    if (opened?.status !== "dictionary-opened")
                        return uncertain("dictionary-editor-unverified");
                    while (compatible()) {
                        const read = await call({ operation: "dictionary-read", editor: next });
                        if (read?.status === "dictionary-editor") {
                            textEditor = { token: next, route: prior.view.route, document: prior.view.document, maxLength: 100, dictionary: true };
                            return { outcome: "confirmed", editor: { token: next, label: "Voice dictionary", value: "", maxLength: 100 } };
                        }
                        if (read?.status === "refused")
                            break;
                        await sleep(120);
                    }
                    return uncertain("dictionary-editor-unverified");
                }
                if (prior.view.instructionView) {
                    const opened = await call({ operation: "instruction-open", editor: next, id: id, fingerprint: prior.view.fingerprint });
                    if (opened?.status !== "instruction-opened")
                        return menu("refused", opened?.status === "refused" ? opened.reason : "instruction-gate-open-receipt");
                    let gate = "instruction-gate-editor-receipt";
                    while (compatible()) {
                        const r = await call({ operation: "instruction-read", editor: next });
                        if (r?.status === "instruction-fields" && r.fields.length === 4 && r.fields.every(field => typeof field.value === "string" && Number.isInteger(field.maxLength) && field.maxLength > 0 && field.maxLength <= 8192 && field.value.length <= field.maxLength)) {
                            const first = r.fields.find(field => field.id === "instructions");
                            if (!first)
                                return menu("refused", "instruction-editor-unverified");
                            textEditor = { token: next, route: prior.view.route, document: prior.view.document, maxLength: first.maxLength, fields: Object.fromEntries(r.fields.map(field => [field.id, field.maxLength])) };
                            return { outcome: "confirmed", editor: { token: next, label: "Custom Instructions", value: first.value, maxLength: first.maxLength, fields: r.fields } };
                        }
                        if (r?.status === "refused" || r?.status === "waiting")
                            gate = r.reason;
                        if (r?.status === "refused")
                            break;
                        await sleep(120);
                    }
                    return uncertain(gate);
                }
                const r = await call({ operation: "text-open", editor: next, id: id, fingerprint: prior.view.fingerprint });
                if (r?.status !== "text-open" || typeof r.value !== "string" || r.value.length > 8192 || !Number.isInteger(r.maxLength) || r.maxLength < 1 || r.maxLength > 8192 || r.value.length > r.maxLength)
                    return menu("refused", "text-editor-unverified");
                textEditor = { token: next, route: prior.view.route, document: prior.view.document, maxLength: r.maxLength };
                return { outcome: "confirmed", editor: { token: next, label: "Custom Instructions", value: r.value, maxLength: r.maxLength } };
            }
            if (!editor)
                return refuse("text-editor-stale");
            if (editor.dictionary) {
                if (operation === "save") {
                    if (typeof value !== "string" || value !== value.trim() || !value || value.length > 100 || /[\u0000-\u001f\u007f]/u.test(value))
                        return refuse("dictionary-word-unverified");
                    const sent = await call({ operation: "dictionary-save", editor: editor.token, text: value });
                    if (sent?.status !== "dictionary-saved")
                        return uncertain("dictionary-save-unconfirmed");
                    let stable = 0, observations = 0;
                    while (compatible()) {
                        const verified = await call({ operation: "dictionary-verify", editor: editor.token });
                        if (verified?.status === "dictionary-verified") {
                            if (!stable)
                                stable = Date.now();
                            observations++;
                            if (observations >= 3 && Date.now() - stable >= 500)
                                break;
                        }
                        else {
                            stable = 0;
                            observations = 0;
                        }
                        await sleep(120);
                    }
                    if (observations < 3 || Date.now() - stable < 500)
                        return uncertain("dictionary-save-unconfirmed");
                }
                const closed = await call({ operation: "dictionary-close", editor: editor.token });
                if (closed?.status !== "dictionary-closed")
                    return operation === "save" ? { outcome: "confirmed" } : uncertain("dictionary-close-unconfirmed");
                while (compatible()) {
                    const returned = await call({ operation: "dictionary-return", editor: editor.token });
                    if (returned?.status === "dictionary-closed")
                        return menu("confirmed");
                    await sleep(120);
                }
                return operation === "save" ? { outcome: "confirmed" } : uncertain("dictionary-close-unconfirmed");
            }
            if (editor.fields) {
                if (operation === "cancel") {
                    const r = await call({ operation: "instruction-cancel", editor: editor.token });
                    if (r?.status !== "instruction-cancelled")
                        return uncertain("instruction-cancel-unconfirmed");
                    while (compatible()) {
                        const result = await call({ operation: "instruction-return", editor: editor.token });
                        if (result?.status === "instruction-cancelled")
                            return menu("confirmed");
                        await sleep(120);
                    }
                    return uncertain("instruction-cancel-unconfirmed");
                }
                const sent = await call({ operation: "instruction-save", editor: editor.token, fields: value });
                if (sent?.status !== "instruction-saved")
                    return uncertain("instruction-save-unconfirmed");
                let stable = 0, observations = 0;
                while (compatible()) {
                    const verified = await call({ operation: "instruction-verify", editor: editor.token });
                    if (verified?.status === "instruction-verified") {
                        if (!stable)
                            stable = Date.now();
                        observations++;
                        if (observations >= 3 && Date.now() - stable >= 700) {
                            const finished = await call({ operation: "instruction-finish", editor: editor.token });
                            if (finished?.status !== "instruction-cancelled")
                                return { outcome: "confirmed" };
                            while (compatible()) {
                                const returned = await call({ operation: "instruction-return", editor: editor.token });
                                if (returned?.status === "instruction-cancelled")
                                    return menu("confirmed");
                                await sleep(120);
                            }
                            return { outcome: "confirmed" };
                        }
                    }
                    else {
                        stable = 0;
                        observations = 0;
                    }
                    await sleep(120);
                }
                return uncertain("instruction-save-unconfirmed");
            }
            if (operation === "cancel") {
                const r = await call({ operation: "text-cancel", editor: editor.token });
                return menu(r?.status === "text-confirmed" ? "confirmed" : "uncertain", r?.status === "text-confirmed" ? undefined : "text-editor-close-unconfirmed");
            }
            const r = await call({ operation: "text-save", editor: editor.token, text: value });
            if (r?.status !== "text-dispatched") {
                await call({ operation: "text-cancel", editor: editor.token });
                return menu("uncertain", "text-save-unconfirmed");
            }
            let stable = 0, observations = 0;
            while (compatible()) {
                const checked = await call({ operation: "text-verify", editor: editor.token });
                if (checked?.status === "text-confirmed") {
                    if (!stable)
                        stable = Date.now();
                    observations++;
                    if (observations >= 3 && Date.now() - stable >= 700) {
                        await call({ operation: "text-cancel", editor: editor.token });
                        return menu("confirmed");
                    }
                }
                else {
                    stable = 0;
                    observations = 0;
                }
                await sleep(120);
            }
            return uncertain("text-save-unconfirmed");
        }
        finally {
            busy = false;
            if (!textEditor && alive() && canonicalSettingsRoute(contents.getURL()) === route)
                instructionQueryLease = false;
        }
    }
    async function actPrivacy(operation, token, id, stillSelected) {
        if (!alive() || !stillSelected() || busy || textEditor || archiveGrant || shortcutEditor || pluginToolGrant)
            return refuse("settings-unavailable");
        if (privacyGrant && Date.now() >= privacyGrant.expires)
            privacyGrant = null;
        if (operation === "prepare") {
            if (privacyGrant || !current || current.token !== token || id !== "model-improvement" || !current.view.items.some(item => item.id === id && !item.disabled && item.control === "privacy-switch"))
                return refuse("privacy-stale");
        }
        else if (!privacyGrant || privacyGrant.token !== token || id !== undefined)
            return refuse("privacy-stale");
        const prior = current, grant = privacyGrant;
        current = null;
        privacyGrant = null;
        busy = true;
        const deadline = Date.now() + 5000, route = prior?.view.route ?? grant?.route, document = prior?.view.document ?? grant?.document;
        const compatible = () => Boolean(route && document && alive() && stillSelected() && Date.now() < deadline && canonicalSettingsRoute(contents.getURL()) === route && !contents.isLoadingMainFrame());
        async function call(request) {
            if (!compatible())
                return null;
            const expiresAt = Math.min(deadline, Date.now() + 1000);
            let timer;
            try {
                const script = `(${pageSettings.toString()})(${JSON.stringify({ ...request, owner, nonce: randomUUID(), route, document, mode: "section", expiresAt })})`;
                const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1004, [{ code: script }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
                return compatible() && result && typeof result.status === "string" ? result : null;
            }
            catch {
                return null;
            }
            finally {
                if (timer)
                    clearTimeout(timer);
            }
        }
        async function menu(outcome, reason) {
            const r = await call({ operation: "read" });
            if (r?.status !== "ready" || r.view.category !== "Data controls" || r.view.popup)
                return { outcome, ...(reason ? { reason } : {}) };
            const next = randomUUID();
            current = { token: next, view: r.view, mode: "section" };
            return { outcome, ...(reason ? { reason } : {}), menu: { token: next, title: r.view.title, items: r.view.items, ...(r.view.partial ? { partial: true } : {}) } };
        }
        try {
            if (operation === "prepare" && prior) {
                const next = randomUUID(), r = await call({ operation: "privacy-prepare", privacy: next, id: id, fingerprint: prior.view.fingerprint });
                if (r?.status !== "privacy-prepared" || typeof r.from !== "boolean" || r.to !== !r.from)
                    return menu("refused", "privacy-unverified");
                privacyGrant = { token: next, route: prior.view.route, document: prior.view.document, from: r.from, to: r.to, expires: Date.now() + 60_000 };
                setTimeout(() => { if (privacyGrant?.token === next)
                    privacyGrant = null; }, 60_000);
                return { outcome: "confirmed", confirmation: { token: next, label: "Improve the model for everyone", from: r.from, to: r.to } };
            }
            if (!grant)
                return refuse("privacy-stale");
            if (operation === "cancel") {
                await call({ operation: "privacy-cancel", privacy: grant.token });
                return menu("confirmed");
            }
            const r = await call({ operation: "privacy-confirm", privacy: grant.token });
            if (r?.status !== "privacy-dispatched") {
                await call({ operation: "privacy-cancel", privacy: grant.token });
                return menu(r?.status === "refused" ? "refused" : "uncertain", "privacy-confirm-unverified");
            }
            let stable = 0, observations = 0;
            while (compatible()) {
                const checked = await call({ operation: "privacy-verify", privacy: grant.token });
                if (checked?.status === "refused" && checked.reason.startsWith("unowned-popup"))
                    return menu("uncertain", "privacy-provider-confirmation-unverified");
                if (checked?.status === "privacy-confirmed") {
                    if (!stable)
                        stable = Date.now();
                    observations++;
                    if (observations >= 3 && Date.now() - stable >= 500) {
                        await call({ operation: "privacy-cancel", privacy: grant.token });
                        return menu("confirmed");
                    }
                }
                else {
                    stable = 0;
                    observations = 0;
                }
                await sleep(120);
            }
            return uncertain("privacy-value-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    // Main-only until the native restore confirmation is wired and the
    // exact provider row shape is verified live. Generic settings selections
    // cannot invoke this separate human confirmation action.
    async function actArchive(operation, token, id, stillSelected) {
        if (!alive() || !stillSelected() || busy || textEditor || privacyGrant || shortcutEditor || pluginToolGrant)
            return refuse("settings-unavailable");
        if (archiveGrant && Date.now() >= archiveGrant.expires)
            archiveGrant = null;
        if (operation === "prepare") {
            if (archiveGrant || !current || current.token !== token || !id || !current.view.archiveRestorable?.includes(id))
                return refuse("archive-stale");
        }
        else if (!archiveGrant || archiveGrant.token !== token || id !== undefined)
            return refuse("archive-stale");
        const prior = current, grant = archiveGrant;
        current = null;
        archiveGrant = null;
        busy = true;
        const deadline = Date.now() + 6000, route = prior?.view.route ?? grant?.route, document = prior?.view.document ?? grant?.document;
        const compatible = () => Boolean(route && document && alive() && stillSelected() && Date.now() < deadline && canonicalSettingsRoute(contents.getURL()) === route && !contents.isLoadingMainFrame());
        async function call(request) {
            if (!compatible())
                return null;
            const expiresAt = Math.min(deadline, Date.now() + 1200);
            let timer;
            try {
                const script = `(${pageSettings.toString()})(${JSON.stringify({ ...request, owner, nonce: randomUUID(), route, document, mode: "section", expiresAt })})`;
                const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1004, [{ code: script }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
                return compatible() && result && typeof result.status === "string" ? result : null;
            }
            catch {
                return null;
            }
            finally {
                if (timer)
                    clearTimeout(timer);
            }
        }
        async function menu(outcome, reason) {
            const result = await call({ operation: "read" });
            if (result?.status !== "ready" || result.view.category !== "Archived chats" || result.view.popup)
                return { outcome, ...(reason ? { reason } : {}) };
            const next = randomUUID();
            current = { token: next, view: result.view, mode: "section" };
            return { outcome, ...(reason ? { reason } : {}), menu: { token: next, title: result.view.title, items: result.view.items, partial: true } };
        }
        try {
            if (operation === "prepare" && prior) {
                const next = randomUUID(), result = await call({ operation: "archive-prepare", archive: next, id: id, fingerprint: prior.view.fingerprint });
                const selected = prior.view.items.find(item => item.id === id);
                if (result?.status !== "archive-prepared" || result.title !== selected?.label || result.group !== selected?.detail)
                    return menu("refused", "archive-unverified");
                archiveGrant = { token: next, route: prior.view.route, document: prior.view.document, title: result.title, ...(result.group ? { group: result.group } : {}), expires: Date.now() + 60_000 };
                setTimeout(() => { if (archiveGrant?.token === next)
                    archiveGrant = null; }, 60_000);
                return { outcome: "confirmed", confirmation: { token: next, label: "Unarchive chat", title: result.title, ...(result.group ? { group: result.group } : {}) } };
            }
            if (!grant)
                return refuse("archive-stale");
            if (operation === "cancel") {
                const result = await call({ operation: "archive-cancel", archive: grant.token });
                return menu(result?.status === "archive-confirmed" ? "confirmed" : "uncertain", result?.status === "archive-confirmed" ? undefined : "archive-close-unconfirmed");
            }
            const dispatch = await call({ operation: "archive-confirm", archive: grant.token });
            if (dispatch?.status !== "archive-dispatched")
                return menu(dispatch?.status === "refused" ? "refused" : "uncertain", "archive-confirm-unverified");
            let stable = 0, observations = 0;
            while (compatible()) {
                const proof = await call({ operation: "archive-verify", archive: grant.token });
                if (proof?.status === "refused" && proof.reason.startsWith("unowned-popup"))
                    return uncertain("archive-provider-confirmation-unverified");
                if (proof?.status === "archive-confirmed") {
                    if (!stable)
                        stable = Date.now();
                    observations++;
                    if (observations >= 3 && Date.now() - stable >= 500) {
                        await call({ operation: "archive-cancel", archive: grant.token });
                        return menu("confirmed");
                    }
                }
                else {
                    stable = 0;
                    observations = 0;
                }
                await sleep(120);
            }
            return uncertain("archive-value-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    async function actShortcut(operation, token, id, chord, stillSelected) {
        if (!alive() || !stillSelected() || busy || textEditor || privacyGrant || archiveGrant || pluginToolGrant)
            return refuse("settings-unavailable");
        if (shortcutEditor && Date.now() >= shortcutEditor.expires)
            shortcutEditor = null;
        if (operation === "open") {
            if (shortcutEditor || !current || current.token !== token || !id || chord !== undefined || !current.view.items.some(item => item.id === id && item.control === "shortcut" && !item.disabled))
                return refuse("shortcut-stale");
        }
        else if (!shortcutEditor || shortcutEditor.token !== token || id !== undefined || operation === "cancel" && chord !== undefined || operation === "apply" && !chord)
            return refuse("shortcut-stale");
        const prior = current, editor = shortcutEditor;
        current = null;
        shortcutEditor = null;
        busy = true;
        const deadline = Date.now() + 5500, route = prior?.view.route ?? editor?.route, document = prior?.view.document ?? editor?.document;
        let machineReason = "not-observed";
        const compatible = () => Boolean(route && document && alive() && stillSelected() && Date.now() < deadline && canonicalSettingsRoute(contents.getURL()) === route && !contents.isLoadingMainFrame());
        async function call(request) {
            if (!compatible()) {
                machineReason = "owner-or-route-changed";
                return null;
            }
            const expiresAt = Math.min(deadline, Date.now() + 1200);
            let timer;
            try {
                const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1004, [{ code: `(${pageSettings.toString()})(${JSON.stringify({ ...request, owner, nonce: randomUUID(), route, document, mode: "section", expiresAt })})` }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
                if (!compatible()) {
                    machineReason = "owner-or-route-changed";
                    return null;
                }
                if (!result || typeof result.status !== "string") {
                    machineReason = "isolated-operation-timeout";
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
        async function menu(outcome, reason) {
            const r = await call({ operation: "read" });
            if (r?.status !== "ready" || r.view.category !== (route === "https://chatgpt.com/settings/voice" ? "Voice" : "Keyboard") || r.view.popup)
                return { outcome, ...(reason ? { reason } : {}) };
            const next = randomUUID();
            current = { token: next, view: r.view, mode: "section" };
            return { outcome, ...(reason ? { reason } : {}), menu: { token: next, title: r.view.title, items: r.view.items, ...(r.view.partial ? { partial: true } : {}) } };
        }
        try {
            if (operation === "open" && prior) {
                const next = randomUUID(), r = await call({ operation: "shortcut-open", shortcut: next, id: id, fingerprint: prior.view.fingerprint });
                if (r?.status !== "shortcut-opened")
                    return menu("refused", `shortcut-open-unverified:${machineReason}`);
                while (compatible()) {
                    const read = await call({ operation: "shortcut-read", shortcut: next });
                    if (read?.status === "shortcut-editor") {
                        shortcutEditor = { token: next, route: prior.view.route, document: prior.view.document, expires: Date.now() + 120_000 };
                        return { outcome: "confirmed", editor: { token: next, label: read.label, ...(read.current ? { current: read.current } : {}) } };
                    }
                    if (read?.status === "refused")
                        break;
                    await sleep(120);
                }
                return uncertain(`shortcut-editor-unconfirmed:${machineReason}`);
            }
            if (!editor)
                return refuse("shortcut-stale");
            const sent = await call(operation === "apply" ? { operation: "shortcut-apply", shortcut: editor.token, chord: chord } : { operation: "shortcut-cancel", shortcut: editor.token });
            if (sent?.status !== (operation === "apply" ? "shortcut-applied" : "shortcut-cancelled"))
                return uncertain(`shortcut-action-unconfirmed:${machineReason}`);
            while (compatible()) {
                const read = await call({ operation: operation === "apply" ? "shortcut-verify" : "shortcut-return", shortcut: editor.token });
                if (read?.status === (operation === "apply" ? "shortcut-verified" : "shortcut-cancelled"))
                    return menu("confirmed");
                if (read?.status === "refused")
                    break;
                await sleep(120);
            }
            return uncertain(`shortcut-action-unconfirmed:${machineReason}`);
        }
        finally {
            busy = false;
        }
    }
    async function actPluginTool(operation, token, id, stillSelected) {
        if (!alive() || !stillSelected() || busy || textEditor || privacyGrant || archiveGrant || shortcutEditor || !detailTarget)
            return refuse("settings-unavailable");
        if (pluginToolGrant && Date.now() >= pluginToolGrant.expires)
            pluginToolGrant = null;
        if (operation === "prepare") {
            if (pluginToolGrant || !current || current.token !== token || !id || !(current.view.pluginDetailOpen || current.view.pluginPermissionsOpen) || !current.view.items.some(item => item.id === id && !item.disabled && (item.control === "plugin-tool-switch" || item.control === "plugin-permission-choice")))
                return refuse("plugin-tool-stale");
        }
        else if (!pluginToolGrant || pluginToolGrant.token !== token || id !== undefined)
            return refuse("plugin-tool-stale");
        const prior = current, grant = pluginToolGrant;
        current = null;
        pluginToolGrant = null;
        busy = true;
        const deadline = Date.now() + 5000, route = prior?.view.route ?? grant?.route, document = prior?.view.document ?? grant?.document;
        const compatible = () => Boolean(route && document && (detailTarget?.route === route || detailTarget?.permissionOpen && detailTarget.route + "/permissions" === route) && alive() && stillSelected() && Date.now() < deadline && canonicalSettingsRoute(contents.getURL()) === route && !contents.isLoadingMainFrame());
        async function call(request) {
            if (!compatible())
                return null;
            const expiresAt = Math.min(deadline, Date.now() + 1000);
            let timer;
            try {
                const script = `(${pageSettings.toString()})(${JSON.stringify({ ...request, pluginDetail: detailTarget, owner, nonce: randomUUID(), route, document, mode: "section", expiresAt })})`;
                const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1004, [{ code: script }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
                return compatible() && result && typeof result.status === "string" ? result : null;
            }
            catch {
                return null;
            }
            finally {
                if (timer)
                    clearTimeout(timer);
            }
        }
        async function menu(outcome, reason) {
            const r = await call({ operation: "read" });
            if (r?.status !== "ready" || !(r.view.pluginDetailOpen && r.view.title === detailTarget?.label || r.view.pluginPermissionsOpen && r.view.title === detailTarget?.label + " · Permissions") || r.view.popup)
                return { outcome, ...(reason ? { reason } : {}) };
            const next = randomUUID();
            current = { token: next, view: r.view, mode: "section" };
            return { outcome, ...(reason ? { reason } : {}), menu: { token: next, title: r.view.title, items: r.view.items, ...(r.view.partial ? { partial: true } : {}) } };
        }
        try {
            if (operation === "prepare" && prior) {
                const next = randomUUID(), r = await call({ operation: "plugin-tool-prepare", pluginTool: next, id: id, fingerprint: prior.view.fingerprint });
                const item = prior.view.items.find(x => x.id === id);
                if (prior.view.pluginPermissionsOpen && r?.status === "plugin-permission-prepared" && r.app === detailTarget?.label && item?.control === "plugin-permission-choice" &&
                    item.id === `plugin-permission:${r.to}` && prior.view.items.filter(x => x.id === `plugin-permission:${r.from}` && x.selected === true).length === 1 &&
                    (r.from > 0 && r.to === 0 || r.from === 3 && r.to < 3)) {
                    const confirmation = { kind: "permission", token: next, app: r.app, tool: "Permissions", from: r.from, to: r.to };
                    pluginToolGrant = { ...confirmation, route: prior.view.route, document: prior.view.document, expires: Date.now() + 60_000 };
                    setTimeout(() => { if (pluginToolGrant?.token === next)
                        pluginToolGrant = null; }, 60_000);
                    return { outcome: "confirmed", confirmation };
                }
                if (r?.status !== "plugin-tool-prepared" || r.app !== prior.view.title || r.tool !== item?.label || typeof r.from !== "boolean" || r.from !== item.selected || r.to !== !r.from)
                    return menu("refused", "plugin-tool-unverified");
                pluginToolGrant = { token: next, route: prior.view.route, document: prior.view.document, app: r.app, tool: r.tool, from: r.from, to: r.to, expires: Date.now() + 60_000 };
                setTimeout(() => { if (pluginToolGrant?.token === next)
                    pluginToolGrant = null; }, 60_000);
                return { outcome: "confirmed", confirmation: { token: next, app: r.app, tool: r.tool, from: r.from, to: r.to } };
            }
            if (!grant)
                return refuse("plugin-tool-stale");
            if (operation === "cancel") {
                await call({ operation: "plugin-tool-cancel", pluginTool: grant.token });
                return menu("confirmed");
            }
            const r = await call({ operation: "plugin-tool-confirm", pluginTool: grant.token });
            if (r?.status !== "plugin-tool-dispatched") {
                await call({ operation: "plugin-tool-cancel", pluginTool: grant.token });
                return menu(r?.status === "refused" ? "refused" : "uncertain", "plugin-tool-confirm-unverified");
            }
            let stable = 0, observations = 0;
            while (compatible()) {
                const checked = await call({ operation: "plugin-tool-verify", pluginTool: grant.token });
                if (checked?.status === "refused" && (checked.reason === "plugin-detail-owner-unverified" || checked.reason === "plugin-permission-owner-unverified"))
                    return uncertain("plugin-tool-provider-confirmation-unverified");
                if (checked?.status === "plugin-tool-confirmed") {
                    if (!stable)
                        stable = Date.now();
                    observations++;
                    if (observations >= 3 && Date.now() - stable >= 500) {
                        await call({ operation: "plugin-tool-cancel", pluginTool: grant.token });
                        return menu("confirmed");
                    }
                }
                else {
                    stable = 0;
                    observations = 0;
                }
                await sleep(120);
            }
            return uncertain("plugin-tool-value-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    return { act, actText, actPrivacy, actArchive, actShortcut, actPluginTool, allowsInstructionRoute(value) { return !disposed && instructionQueryLease && value === "https://chatgpt.com/settings/personalization?instructions=chatgpt"; }, allowsPluginRoute(value) { return !disposed && detailTarget !== null && (canonicalSettingsRoute(value) === detailTarget.route || detailTarget.permissionOpen === true && canonicalSettingsRoute(value) === detailTarget.route + "/permissions"); }, dispose() { disposed = true; instructionQueryLease = false; current = null; textEditor = null; privacyGrant = null; archiveGrant = null; shortcutEditor = null; pluginToolGrant = null; detailTarget = null; petTransport?.dispose(); } };
}
