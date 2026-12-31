import { randomUUID } from "node:crypto";
const WORLD = 1019;
export const validSidebarOptionId = (id) => id === "group:projects-options" || id === "group:recent-options";
export const validSidebarOptionChoice = (id) => typeof id === "string" && /^(?:sort|arrangement|filters|sections|updated|manual|by-project|single-list|chatgpt|codex|pages|slides|spreadsheets|files|project-chats|dot-chats|scheduled|pinned|projects)$/u.test(id);
// Fixed isolated-world provider controls. The renderer supplies only
// exact opaque admission and known preference keys, never DOM/URLs.
function sidebarOptionsOperation(input) {
    const refuse = (reason) => ({ status: "refused", reason });
    const wait = () => ({ status: "waiting" });
    const routeNow = () => { try {
        const url = new URL(location.href);
        return url.origin === "https://chatgpt.com" && !url.username && !url.password && !url.search && !url.hash && (url.pathname === "/" || /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(url.pathname)) ? url.origin + (url.pathname === "/" ? "/" : url.pathname.replace(/\/$/u, "")) : null;
    }
    catch {
        return null;
    } };
    const routeLive = () => routeNow() === input.route && document.readyState !== "loading" && Date.now() < input.expires;
    if (!routeLive())
        return refuse("sidebar-options-route");
    const tidy = (value) => value.trim().replace(/\s+/gu, " ");
    const geometry = (node, allowHover = false) => {
        if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        const box = node.getBoundingClientRect();
        if (box.width < 2 || box.height < 2)
            return false;
        for (let part = node, depth = 0; part && depth < 24; part = part.parentElement, depth++) {
            const css = getComputedStyle(part);
            if (css.visibility !== "visible" || css.display === "none" || css.clip !== "auto" || /^(?:inset\(50%|circle\(0)/u.test(css.clipPath))
                return false;
            if (Number(css.opacity) === 0) {
                // The exact header control group is revealed on hover/focus. No
                // arbitrary hidden parent, hidden section or unowned control.
                if (!allowHover || part !== node.parentElement || !part.classList.contains("items-center") || !part.classList.contains("gap-1") || part.querySelectorAll('button[aria-haspopup="menu"]').length !== 1)
                    return false;
            }
        }
        return true;
    };
    const bounded = (root, selector, max) => { const nodes = root.querySelectorAll(selector); return nodes.length <= max ? Array.from(nodes) : null; };
    const uniqueId = (id) => { if (!id || id.length > 200 || /[\s\u0000-\u001f]/u.test(id))
        return null; const nodes = document.querySelectorAll("#" + CSS.escape(id)); return nodes.length === 1 ? nodes[0] : null; };
    const label = (node) => tidy((node instanceof HTMLElement ? node.innerText : "") || node.textContent || "");
    const exactNamed = (node, names, ariaOnly = false) => {
        const a = node.getAttribute("aria-label"), title = node.getAttribute("title"), text = label(node);
        if (node.hasAttribute("aria-labelledby"))
            return false;
        const found = [a, title, text || null].filter((value) => value !== null).map(tidy);
        return found.length > 0 && (!ariaOnly || Boolean(a && names.includes(tidy(a)))) && found.every(name => names.includes(name));
    };
    const useGlyph = (node, owner) => {
        if (node.namespaceURI !== "http://www.w3.org/2000/svg" || node.localName !== "use" || node.children.length)
            return false;
        const svg = node.closest("svg");
        if (!svg || !owner.contains(svg) || svg.getAttribute("aria-hidden") !== "true" || svg.closest('a,area,button,[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="link"],[role="button"]') !== owner)
            return false;
        let part = node, count = 0;
        for (; part && count++ < 8; part = part.parentElement) {
            if (part.hasAttribute("role") || part.hasAttribute("tabindex") || part.hasAttribute("focusable") && part.getAttribute("focusable") !== "false" || Array.from(part.attributes).some(a => /^on/iu.test(a.name)))
                return false;
            if (part === svg)
                break;
        }
        if (part !== svg)
            return false;
        const h = node.getAttribute("href"), x = node.getAttributeNS("http://www.w3.org/1999/xlink", "href");
        if (!h && !x || h !== null && x !== null && h !== x)
            return false;
        try {
            const url = new URL(h ?? x, location.href);
            return url.origin === location.origin && url.protocol === "https:" && !url.username && !url.password && !url.search &&
                /^\/cdn\/assets\/startup-v2\/optimized\/assets\/icons-[a-f0-9]{8,64}\.svg$/u.test(url.pathname) && /^#codex-icon-[a-z0-9-]{1,120}$/u.test(url.hash);
        }
        catch {
            return false;
        }
    };
    const local = (node) => {
        if (node.closest('a,area,[href],[role="link"],form,[target],[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate],[aria-disabled="true"],[data-disabled]') ||
            node.querySelector('a,area,button,input,textarea,select,form,[role="button"],[role="link"],[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[contenteditable="true"],[target],[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]'))
            return false;
        if (node instanceof HTMLButtonElement && (node.type !== "button" || node.form || node.disabled))
            return false;
        const refs = bounded(node, '[href],[xlink\\:href]', 16);
        return Boolean(refs?.every(ref => useGlyph(ref, node)));
    };
    const closed = (trigger) => trigger.getAttribute("aria-haspopup") === "menu" && trigger.getAttribute("aria-expanded") === "false" && trigger.getAttribute("data-state") === "closed" && !trigger.hasAttribute("aria-controls");
    const popupNodes = () => bounded(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]', 32)?.filter(node => geometry(node) && !node.closest('[data-state="closed"]')) ?? null;
    const linked = (trigger) => {
        if (trigger.getAttribute("aria-haspopup") !== "menu" || trigger.getAttribute("aria-expanded") !== "true" || trigger.getAttribute("data-state") !== "open" || uniqueId(trigger.id) !== trigger)
            return null;
        const node = uniqueId(trigger.getAttribute("aria-controls"));
        return node instanceof HTMLElement && node.matches('[role="menu"][data-radix-menu-content][data-state="open"]') && node.getAttribute("aria-labelledby") === trigger.id && geometry(node) ? node : null;
    };
    const group = input.id === "group:projects-options" ? "Projects" : input.id === "group:recent-options" ? "Recents" : null;
    const names = group === "Projects" ? ["Proje kenar çubuğu seçenekleri", "Project sidebar options"] : ["Sohbet kenar çubuğu seçenekleri", "Chat sidebar options"];
    const sectionNames = group === "Projects" ? ["Projeler", "Projects"] : ["Yakın zamanlılar", "Recents", "Recent chats", "Chats", "Your chats", "Sohbetler"];
    const owner = () => {
        if (!group)
            return null;
        const sidebar = document.querySelectorAll("#app-shell-sidebar");
        if (sidebar.length !== 1)
            return null;
        const navs = bounded(sidebar[0], 'nav[aria-label],[role="navigation"][aria-label]', 8)?.filter(n => /^(?:Chat history|Conversation history|Sohbet geçmişi)$/iu.test(n.getAttribute("aria-label") ?? "") && n.isConnected && !n.closest('[hidden],[inert],[aria-hidden="true"]'));
        if (navs?.length !== 1)
            return null;
        const nav = navs[0], sections = bounded(nav, 'section[data-app-action-sidebar-section][data-app-action-sidebar-section-heading][data-sidebar-recents]', 16)?.filter(n => n.getAttribute("data-app-action-sidebar-section-heading") === group);
        if (sections?.length !== 1)
            return null;
        const section = sections[0];
        if (section.getAttribute("data-app-action-sidebar-section") !== "" || section.getAttribute("data-sidebar-recents") !== (group === "Recents" ? "true" : "false") || !section.isConnected || section.closest('[hidden],[inert],[aria-hidden="true"]'))
            return null;
        const headings = bounded(section, "h2", 8)?.filter(n => n.closest('section[data-app-action-sidebar-section]') === section && !n.closest('[data-sidebar-archive-chatgpt-id],[data-sidebar-project-container-id][data-sidebar-project-kind]') && geometry(n));
        if (headings?.length !== 1)
            return null;
        const heading = headings[0], toggles = bounded(heading, 'button[data-app-action-sidebar-section-toggle][aria-expanded]', 4);
        if (toggles?.length !== 1 || !(toggles[0] instanceof HTMLButtonElement))
            return null;
        const toggle = toggles[0], span = bounded(toggle, 'span.min-w-0.truncate', 4);
        const title = span?.length === 1 && span[0].parentElement === toggle && geometry(span[0]) && !span[0].children.length ? tidy(span[0].textContent ?? "") : "";
        if (!sectionNames.includes(title) || !["true", "false"].includes(toggle.getAttribute("aria-expanded") ?? "") || section.getAttribute("data-app-action-sidebar-section-collapsed") !== String(toggle.getAttribute("aria-expanded") !== "true"))
            return null;
        const selector = names.map(name => 'button[aria-haspopup="menu"][aria-label="' + CSS.escape(name) + '"]').join(",");
        const candidates = bounded(section, selector, 4)?.filter(n => names.includes(tidy(n.getAttribute("aria-label") ?? "")));
        if (candidates?.length !== 1 || !(candidates[0] instanceof HTMLButtonElement))
            return null;
        const anchor = candidates[0];
        if (!anchor.id || uniqueId(anchor.id) !== anchor || !geometry(anchor, true) || !local(anchor) || !exactNamed(anchor, names, true) || anchor.getAttribute("data-color") !== "secondary" ||
            anchor.getAttribute("data-variant") !== "transparent" || anchor.getAttribute("data-size") !== "xs" || !anchor.hasAttribute("data-pill") || !anchor.hasAttribute("data-uniform"))
            return null;
        let header = null, content = null;
        for (let wrap = heading.parentElement, depth = 0; wrap && section.contains(wrap) && depth++ < 6; wrap = wrap.parentElement) {
            const head = Array.from(wrap.children).find(node => node.contains(heading));
            const contents = Array.from(wrap.children).filter(node => node !== head && node.matches('div[aria-hidden]'));
            if (contents.length === 1 && head?.contains(anchor)) {
                header = head;
                content = contents[0];
                break;
            }
            if (contents.length > 1)
                break;
        }
        if (!header || !content || content.contains(anchor) || content.getAttribute("aria-hidden") !== String(toggle.getAttribute("aria-expanded") !== "true"))
            return null;
        return { nav, section, header, content, heading, anchor };
    };
    const sameOwner = (a, b) => Boolean(b && a.nav === b.nav && a.section === b.section && a.header === b.header && a.content === b.content && a.heading === b.heading && a.anchor === b.anchor);
    const noDraft = (allowedPopups = []) => {
        if (!routeLive() || document.querySelector('form[data-logged-out]') || new Set(allowedPopups).size !== allowedPopups.length ||
            allowedPopups.some(node => !node.isConnected || !node.matches('[role="menu"][data-radix-menu-content][data-state="open"]')))
            return false;
        // Hidden/inert editors can retain drafts even when a menu obscures
        // the background. Positively prove every existing composer/editor.
        const forms = bounded(document, 'form[data-chatgpt-composer]', 8);
        if (forms?.length !== 1 || !(forms[0] instanceof HTMLFormElement))
            return false;
        const form = forms[0], known = bounded(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]', 8);
        if (known?.length !== 1 || !(known[0] instanceof HTMLElement))
            return false;
        const editor = known[0];
        const empty = (text) => !((text ?? "").replace(/[\s\u200b]/gu, ""));
        if (!form.isConnected || !editor.isConnected || !form.contains(editor) || !empty(editor.innerText) || !empty(editor.textContent) ||
            form.action !== input.route || form.target && form.target !== "_self" || document.querySelector('base[target]:not([target="_self"])') ||
            editor.querySelector('img,a[href],button,[role="button"],input,textarea,select,iframe,canvas,object,embed,audio,video,[contenteditable="false"],[data-testid*="attachment"],[class*="resource-card"]') ||
            form.querySelector('[data-testid*="attachment"],[class*="resource-card"],[data-system-hint-type],[data-prompt-link-href],[data-testid="stop-button"],[data-testid="stop-generating-button"],[aria-busy="true"]'))
            return false;
        const editors = bounded(document, '[contenteditable="true"],[contenteditable="plaintext-only"],textarea,[role="textbox"]', 64);
        if (editors?.length !== 1 || editors[0] !== editor)
            return false;
        const markers = bounded(document, '[data-composer-markdown],[data-composer-draft],[data-provider-draft],[data-chatgpt-draft],[data-draft-text],[data-inline-selection-pill],[app-mention-name],[data-system-hint-type],[data-prompt-link-href]', 128);
        if (!markers || markers.some(node => node !== editor || node.matches('[data-composer-draft],[data-provider-draft],[data-chatgpt-draft],[data-draft-text],[data-inline-selection-pill],[app-mention-name],[data-system-hint-type],[data-prompt-link-href]')))
            return false;
        const formInputs = bounded(form, 'input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"]', 64);
        if (!formInputs || formInputs.some(node => node !== editor && (!(node instanceof HTMLInputElement) || node.type !== "file" || node.files === null || node.files.length !== 0)))
            return false;
        const inputs = bounded(document, 'input:not([type="hidden"]),textarea,select,iframe,[data-testid*="approval"]', 4096);
        if (!inputs || inputs.some(node => !(node instanceof HTMLInputElement) || node.type !== "file" || node.files === null || node.files.length !== 0))
            return false;
        // Only the exact reciprocal menu(s) admitted by this session can
        // be open. Closed, fully unpainted Radix menus may animate out.
        const foreign = bounded(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-homepage-takeover]:not([data-homepage-takeover="false"]),[data-composer-expanded]:not([data-composer-expanded="false"])', 128);
        if (!foreign || foreign.some(node => !allowedPopups.includes(node) && !(node.matches('[role="menu"][data-radix-menu-content][data-state="closed"]') && !geometry(node))))
            return false;
        const controls = bounded(form, 'button,[role="button"],[role="switch"],[role="checkbox"]', 128);
        if (!controls || controls.some(node => {
            const names = [node.getAttribute("aria-label"), node.getAttribute("title"), label(node)].filter((value) => value !== null).map(tidy);
            if (["aria-pressed", "aria-checked", "aria-selected"].some(attr => node.getAttribute(attr) === "true") ||
                names.some(name => /^(?:Stop|Durdur|Stop generating|Stop streaming|Stop response|Yanıtı durdur|Oluşturmayı durdur)$/iu.test(name) ||
                    /^(?:Remove|Turn off|Disable|Kaldır|Devre dışı bırak)\s+|(?:\s+kaldır|\s+devre dışı bırak)$/iu.test(name)))
                return true;
            if (node.matches('[data-composer-body] button.bg-composer-primary') && !node.matches('[data-testid="send-button"][type="submit"]') &&
                !names.some(name => /^(?:Send|Send prompt|Send message|Gönder|İlet|Mesajı gönder|Voice mode|Start voice mode|Start voice|Use voice mode|Sesli mod|Sesli modu başlat|Sesli sohbeti başlat|Sesli iletişimi başlat)$/iu.test(name)) && !node.hasAttribute("aria-haspopup"))
                return true;
            return false;
        }))
            return false;
        const approvals = bounded(document, 'button,[role="button"],[role="menuitem"]', 4096);
        if (!approvals || approvals.some(node => !allowedPopups.some(popup => popup.contains(node)) &&
            [node.getAttribute("aria-label"), node.getAttribute("title"), label(node)].filter((value) => value !== null).map(tidy).some(name => /^(?:Approve|Approve once|Allow|Always allow|Confirm action|Onayla|Bir kez onayla|İzin ver|Her zaman izin ver|İşlemi onayla)$/iu.test(name))))
            return false;
        return true;
    };
    const world = globalThis;
    const finish = (state, status) => { world.__equinoxSidebarOptionsTerminal = { owner: state.owner, token: state.token, id: state.id, route: state.route, document: document, status }; delete world.__equinoxSidebarOptions; return { status }; };
    const rootDefinitions = group === "Projects" ? [
        { id: "sort", names: ["Sohbetleri sıralama ölçütü", "Sort chats by", "Sort chats"] }, { id: "expand-all", names: ["Tüm projeleri genişlet", "Expand all projects", "Tüm projeleri daralt", "Collapse all projects"] }
    ] : [
        { id: "arrangement", names: ["Kenar çubuğunu düzenle", "Organize sidebar"] }, { id: "sort", names: ["Sıralama ölçütü", "Sort by"] },
        { id: "filters", names: ["Filtreleme ölçütü", "Filter by"] }, { id: "sections", names: ["Bölümleri göster", "Show sections"] }
    ];
    const definition = {
        sort: [{ id: "updated", names: ["Son güncelleme", "Last updated"] }, { id: "manual", names: ["Manuel sıralama", "Manual order"] }],
        arrangement: [{ id: "by-project", names: ["Projeye göre", "By project"] }, { id: "single-list", names: ["Tek listede", "In a single list", "Single list"] }],
        filters: [{ id: "chatgpt", names: ["ChatGPT"] }, { id: "codex", names: ["Codex"] }, { id: "pages", names: ["Sayfalar", "Pages"] }, { id: "slides", names: ["Slaytlar", "Slides"] },
            { id: "spreadsheets", names: ["Elektronik tablolar", "Spreadsheets"] }, { id: "files", names: ["Diğer dosyalar", "Other files"] }, { id: "project-chats", names: ["Proje sohbetleri", "Project chats"] },
            { id: "dot-chats", names: ["dot'unun oluşturduğu sohbetler", "Chats created by your dot"] }, { id: "scheduled", names: ["Zamanlanmış çalıştırmalar", "Scheduled runs"] }],
        sections: [{ id: "pinned", names: ["Sabitlenenler", "Pinned"] }, { id: "projects", names: ["Projeler", "Projects"] }]
    };
    const rootRows = (popup) => {
        const items = bounded(popup, '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]', 16)?.filter(n => geometry(n));
        if (!items?.length || items.length !== rootDefinitions.length)
            return null;
        const rows = [];
        for (const node of items) {
            if (!(node instanceof HTMLElement) || node.tagName !== "DIV" || node.getAttribute("role") !== "menuitem" || node.closest('[role="menu"]') !== popup || !node.hasAttribute("data-radix-collection-item") || !local(node))
                return null;
            const def = rootDefinitions.filter(row => exactNamed(node, row.names));
            if (def.length !== 1 || rows.some(row => row.item.id === def[0].id))
                return null;
            const id = def[0].id, submenu = id !== "expand-all";
            if (submenu && (node.getAttribute("aria-haspopup") !== "menu" || uniqueId(node.id) !== node || !closed(node) && !linked(node)) || !submenu && node.hasAttribute("aria-haspopup"))
                return null;
            rows.push({ item: { id, label: label(node), kind: submenu ? "submenu" : "unavailable", disabled: !submenu }, node });
        }
        return rows;
    };
    const leafRows = (popup, level) => {
        if (level === "root")
            return null;
        const defs = definition[level], radio = level === "sort" || level === "arrangement", role = radio ? "menuitemradio" : "menuitemcheckbox";
        const items = bounded(popup, '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]', 24)?.filter(n => geometry(n));
        if (items?.length !== defs.length)
            return null;
        const rows = [];
        for (const node of items) {
            if (!(node instanceof HTMLElement) || node.tagName !== "DIV" || node.closest('[role="menu"]') !== popup || node.getAttribute("role") !== role || !node.hasAttribute("data-radix-collection-item") ||
                node.hasAttribute("aria-haspopup") || node.hasAttribute("aria-controls") || node.hasAttribute("aria-expanded") || !local(node))
                return null;
            const checked = node.getAttribute("aria-checked");
            if (!["true", "false"].includes(checked ?? "") || node.getAttribute("data-state") !== (checked === "true" ? "checked" : "unchecked"))
                return null;
            const defsHere = defs.filter(def => exactNamed(node, def.names));
            if (defsHere.length !== 1 || rows.some(row => row.item.id === defsHere[0].id))
                return null;
            rows.push({ item: { id: defsHere[0].id, label: label(node), kind: radio ? "choice" : "toggle", selected: checked === "true", disabled: radio && checked === "true" }, node });
        }
        return radio && rows.filter(row => row.item.selected).length !== 1 ? null : rows;
    };
    const menu = (state, rows, level, unverified = false) => { state.rows = rows.map(row => row.item.id === state.blockedChoice ? { node: row.node, item: { ...row.item, disabled: true } } : row); state.level = level; return { status: unverified ? "unverified-ready" : "ready", level, items: state.rows.map(row => row.item) }; };
    const keyboard = (node, key) => node.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
    const previous = world.__equinoxSidebarOptions;
    if (input.operation === "open") {
        if (previous && previous.document === document || popupNodes()?.length !== 0 || !noDraft())
            return refuse("sidebar-options-busy");
        const original = owner();
        if (!original || !closed(original.anchor) || !routeLive())
            return refuse("sidebar-options-owner");
        original.anchor.focus();
        if (document.activeElement !== original.anchor || !sameOwner(original, owner()) || !routeLive() || !noDraft() || popupNodes()?.length !== 0 || !closed(original.anchor))
            return refuse("sidebar-options-owner");
        delete world.__equinoxSidebarOptionsTerminal;
        world.__equinoxSidebarOptions = { owner: input.owner, token: input.token, id: input.id, route: input.route, document, anchorOwner: original, level: "root", rows: [], phase: "opening" };
        keyboard(original.anchor, "Enter");
        return { status: "dispatched" };
    }
    if (!previous) {
        const terminal = world.__equinoxSidebarOptionsTerminal;
        if (terminal && terminal.owner === input.owner && terminal.token === input.token && terminal.id === input.id && terminal.route === input.route && terminal.document === document && ["recover", "read-close", "verify"].includes(input.operation))
            return { status: terminal.status };
        if (input.operation === "recover") {
            const fresh = owner();
            if (fresh && closed(fresh.anchor) && popupNodes()?.length === 0 && noDraft() && routeLive()) {
                world.__equinoxSidebarOptionsTerminal = { owner: input.owner, token: input.token, id: input.id, route: input.route, document, status: "unverified-closed" };
                return { status: "unverified-closed" };
            }
        }
        return refuse("sidebar-options-session");
    }
    const state = previous;
    if (state.owner !== input.owner || state.token !== input.token || state.id !== input.id || state.route !== input.route || state.document !== document)
        return refuse("sidebar-options-owner-changed");
    const freshOwner = owner();
    if (!sameOwner(state.anchorOwner, freshOwner)) {
        // A preference can remount its exact section. This is never a
        // successful setting receipt; release only a positively closed
        // document, no popups/drafts and retired original menu.
        if (input.operation === "recover" && state.phase === "selecting" && freshOwner && closed(freshOwner.anchor) && popupNodes()?.length === 0 &&
            (!state.root || !state.root.isConnected || state.root.getAttribute("data-state") === "closed") && noDraft() && routeLive())
            return finish(state, "unverified-closed");
        return refuse("sidebar-options-owner-changed");
    }
    const anchor = state.anchorOwner.anchor, p = popupNodes();
    if (!p)
        return refuse("sidebar-options-popup-bounded");
    const root = linked(anchor);
    const rootOnly = Boolean(root && p.length === 1 && p[0] === root);
    const sub = state.trigger ? linked(state.trigger) : null;
    const both = Boolean(root && sub && p.length === 2 && p.includes(root) && p.includes(sub) && root !== sub && state.trigger?.closest('[role="menu"]') === root);
    const exactClosed = closed(anchor) && p.length === 0 && (!state.root || !state.root.isConnected || state.root.getAttribute("data-state") === "closed");
    const recover = input.operation === "recover";
    if (input.operation === "read-root" || recover && state.phase === "opening") {
        if (!rootOnly || !root || !noDraft([root]))
            return recover && exactClosed ? finish(state, "unverified-closed") : wait();
        const rows = rootRows(root);
        if (!rows)
            return refuse("sidebar-options-root-shape");
        state.root = root;
        state.phase = "root";
        return menu(state, rows, "root");
    }
    if (input.operation === "submenu") {
        if (state.phase !== "root" || !rootOnly || root !== state.root || !root || !noDraft([root]))
            return refuse("sidebar-options-root-changed");
        const rows = rootRows(root), fresh = rows?.find(row => row.item.id === input.choice && row.item.kind === "submenu"), prior = state.rows.find(row => row.item.id === input.choice);
        if (!fresh || !prior || fresh.node !== prior.node || !closed(fresh.node) || !routeLive())
            return refuse("sidebar-options-choice-changed");
        fresh.node.focus();
        if (document.activeElement !== fresh.node || linked(anchor) !== root || !sameOwner(state.anchorOwner, owner()) || fresh.node.closest('[role="menu"]') !== root || !local(fresh.node) || !exactNamed(fresh.node, [fresh.item.label]) || !closed(fresh.node) || !noDraft([root]) || !routeLive())
            return refuse("sidebar-options-choice-changed");
        state.trigger = fresh.node;
        state.level = fresh.item.id;
        state.phase = "sub-opening";
        keyboard(fresh.node, "ArrowRight");
        return { status: "dispatched" };
    }
    if (input.operation === "read-sub" || recover && state.phase === "sub-opening") {
        if (!both || !root || root !== state.root || !sub || !noDraft([root, sub])) {
            if (recover && rootOnly && root === state.root && root && state.trigger && closed(state.trigger) && noDraft([root])) {
                const rows = rootRows(root);
                if (rows) {
                    state.phase = "root";
                    delete state.trigger;
                    return menu(state, rows, "root", true);
                }
            }
            return recover && exactClosed ? finish(state, "unverified-closed") : wait();
        }
        const rows = leafRows(sub, state.level);
        if (!rows)
            return refuse("sidebar-options-submenu-shape");
        state.sub = sub;
        state.phase = "sub";
        return menu(state, rows, state.level);
    }
    if (input.operation === "select") {
        if (state.phase !== "sub" || !both || root !== state.root || sub !== state.sub || !root || !sub || !noDraft([root, sub]))
            return refuse("sidebar-options-submenu-changed");
        const rows = leafRows(sub, state.level), fresh = rows?.find(row => row.item.id === input.choice && !row.item.disabled), prior = state.rows.find(row => row.item.id === input.choice && !row.item.disabled);
        if (!rows || !fresh || !prior || fresh.node !== prior.node || fresh.item.selected !== prior.item.selected || fresh.item.kind !== prior.item.kind ||
            state.rows.some(row => !rows.some(other => other.item.id === row.item.id && other.node === row.node && other.item.selected === row.item.selected)) ||
            !routeLive() || !sameOwner(state.anchorOwner, owner()) || linked(anchor) !== root || linked(state.trigger) !== sub || !noDraft([root, sub]))
            return refuse("sidebar-options-choice-changed");
        const expected = fresh.item.kind === "choice" ? true : !fresh.item.selected;
        state.pending = { choice: fresh.item.id, expected, before: Object.fromEntries(rows.map(row => [row.item.id, row.item.selected === true])), reopenRoot: false, reopenSub: false };
        state.phase = "selecting";
        fresh.node.click();
        return { status: "dispatched" };
    }
    if (input.operation === "verify" || recover && state.phase === "selecting") {
        const pending = state.pending;
        if (state.phase !== "selecting" || !pending)
            return refuse("sidebar-options-verification-owner");
        if (both && root && root === state.root && sub && (!state.sub || state.sub === sub) && noDraft([root, sub])) {
            const rows = leafRows(sub, state.level);
            if (!rows)
                return wait();
            const target = rows.find(row => row.item.id === pending.choice);
            const radio = state.level === "sort" || state.level === "arrangement";
            if (target?.item.selected === pending.expected && rows.every(row => row.item.id === pending.choice || row.item.selected === (radio ? false : pending.before[row.item.id]))) {
                state.sub = sub;
                state.phase = "sub";
                delete state.pending;
                return menu(state, rows, state.level);
            }
            if (recover) {
                state.sub = sub;
                state.phase = "sub";
                state.blockedChoice = pending.choice;
                delete state.pending;
                return menu(state, rows, state.level, true);
            }
            return wait();
        }
        // The real provider may close the menus upon selection. Reopen only
        // the same exact closed trigger and exact submenu, once each, solely
        // to read checked state. Never re-click the preference leaf.
        if (!recover && exactClosed && !pending.reopenRoot && !pending.reopenSub && noDraft()) {
            anchor.focus();
            if (document.activeElement !== anchor || !sameOwner(state.anchorOwner, owner()) || !closed(anchor) || popupNodes()?.length !== 0 || !noDraft() || !routeLive())
                return wait();
            pending.reopenRoot = true;
            delete state.root;
            delete state.sub;
            delete state.trigger;
            keyboard(anchor, "Enter");
            return { status: "dispatched" };
        }
        if (rootOnly && root && !pending.reopenSub && noDraft([root])) {
            const rows = rootRows(root), choice = rows?.find(row => row.item.id === state.level && row.item.kind === "submenu");
            if (recover && rows) {
                state.root = root;
                state.phase = "root";
                state.blockedChoice = pending.choice;
                delete state.pending;
                delete state.sub;
                delete state.trigger;
                return menu(state, rows, "root", true);
            }
            if (recover || !choice || !closed(choice.node) || state.root && state.root !== root)
                return wait();
            choice.node.focus();
            if (document.activeElement !== choice.node || !sameOwner(state.anchorOwner, owner()) || linked(anchor) !== root || choice.node.closest('[role="menu"]') !== root || !local(choice.node) || !exactNamed(choice.node, [choice.item.label]) || !closed(choice.node) || !noDraft([root]) || !routeLive())
                return wait();
            pending.reopenSub = true;
            state.root = root;
            state.trigger = choice.node;
            delete state.sub;
            keyboard(choice.node, "ArrowRight");
            return { status: "dispatched" };
        }
        // Recovery remains observational. If both old/new menu attempts
        // are positively closed, retire with no assertion about the setting.
        if (recover && exactClosed)
            return finish(state, "unverified-closed");
        return wait();
    }
    if (input.operation === "back") {
        if (state.phase !== "sub" || !both || root !== state.root || sub !== state.sub || !sub || !routeLive())
            return refuse("sidebar-options-close-owner");
        state.phase = "back";
        keyboard(sub, "Escape");
        return { status: "dispatched" };
    }
    if (input.operation === "read-back" || recover && state.phase === "back") {
        if (!rootOnly || root !== state.root || !root || !state.trigger || !closed(state.trigger) || state.sub?.isConnected && state.sub.getAttribute("data-state") !== "closed")
            return recover && exactClosed ? finish(state, "closed") : wait();
        const rows = rootRows(root);
        if (!rows)
            return refuse("sidebar-options-root-shape");
        state.phase = "root";
        delete state.trigger;
        delete state.sub;
        return menu(state, rows, "root");
    }
    if (input.operation === "close") {
        if (state.phase !== "root" || !rootOnly || root !== state.root || !root || !routeLive())
            return refuse("sidebar-options-close-owner");
        state.phase = "closing";
        keyboard(root, "Escape");
        return { status: "dispatched" };
    }
    if (input.operation === "read-close" || recover && state.phase === "closing")
        return exactClosed ? finish(state, "closed") : wait();
    if (recover && exactClosed && (state.phase === "root" || state.phase === "sub"))
        return finish(state, "closed");
    if (recover && state.phase === "root" && rootOnly && root === state.root && root && noDraft([root])) {
        const rows = rootRows(root);
        return rows ? menu(state, rows, "root") : wait();
    }
    if (recover && state.phase === "sub" && both && root && root === state.root && sub === state.sub && sub && noDraft([root, sub])) {
        const rows = leafRows(sub, state.level);
        return rows ? menu(state, rows, state.level) : wait();
    }
    return refuse("sidebar-options-operation");
}
export function createSidebarOptions(contents) {
    const owner = randomUUID();
    let current = null, terminal = null, busy = false, disposed = false, epoch = 0;
    const invalidate = (event) => { if (event && !event.isMainFrame)
        return; epoch++; current = null; terminal = null; };
    const gone = () => invalidate();
    contents.on("did-start-navigation", invalidate);
    contents.on("render-process-gone", gone);
    const refused = (reason) => ({ outcome: "refused", reason });
    const uncertain = (reason) => ({ outcome: "uncertain", reason, pending: true });
    const evaluate = async (session, operation, selected, expires, choice) => {
        if (disposed || contents.isDestroyed() || contents.isLoadingMainFrame() || !selected() || Date.now() >= expires || contents.getURL() !== session.route)
            return null;
        const generation = epoch, input = { operation, route: session.route, id: session.id, owner, token: session.key, expires, ...(choice ? { choice } : {}) };
        let timer;
        try {
            const out = await Promise.race([contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: "(" + sidebarOptionsOperation.toString() + ")(" + JSON.stringify(input) + ")" }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expires - Date.now())); })]);
            return epoch === generation && current === session && selected() && !disposed ? out : null;
        }
        catch {
            return null;
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    };
    const poll = async (session, op, selected, expires) => {
        while (Date.now() < expires) {
            const out = await evaluate(session, op, selected, expires);
            if (!out || !["waiting", "dispatched"].includes(out.status))
                return out;
            await new Promise(resolve => setTimeout(resolve, 80));
        }
        return null;
    };
    const receipt = (session, out) => {
        if (!out || current !== session)
            return uncertain("sidebar-options-unconfirmed");
        if ((out.status === "ready" || out.status === "unverified-ready") && out.level && out.items) {
            session.phase = out.level === "root" ? "root" : "sub";
            session.pending = false;
            session.token = randomUUID();
            session.menu = { token: session.token, level: out.level, items: out.items };
            return out.status === "unverified-ready" ? { outcome: "uncertain", reason: "sidebar-options-result-unverified", pending: false, options: session.menu } : { outcome: "confirmed", options: session.menu };
        }
        if (out.status === "closed" || out.status === "unverified-closed") {
            terminal = { route: session.route, id: session.id, unverified: out.status === "unverified-closed" };
            current = null;
            return terminal.unverified ? { outcome: "uncertain", reason: "sidebar-options-result-unverified", pending: false, menuClosed: true } : { outcome: "confirmed", menuClosed: true };
        }
        return uncertain(out.reason ?? "sidebar-options-unconfirmed");
    };
    async function open(route, id, selected) {
        if (busy || current || !selected() || !validSidebarOptionId(id))
            return refused("sidebar-options-busy");
        busy = true;
        try {
            const session = { route, id, key: randomUUID(), token: randomUUID(), phase: "opening", pending: true };
            current = session;
            terminal = null;
            const expires = Date.now() + 3000;
            const first = await evaluate(session, "open", selected, expires);
            if (first?.status === "refused") {
                if (current === session)
                    current = null;
                return refused(first.reason ?? "sidebar-options-unavailable");
            }
            if (first?.status !== "dispatched")
                return uncertain("sidebar-options-open-unconfirmed");
            return receipt(session, await poll(session, "read-root", selected, expires));
        }
        finally {
            busy = false;
        }
    }
    async function act(route, id, token, op, selected, choice) {
        const session = current;
        if (busy || !session || session.route !== route || session.id !== id || session.token !== token || session.pending || !selected())
            return refused("sidebar-options-unadmitted");
        const expected = op === "submenu" || op === "close" ? "root" : "sub";
        if (session.phase !== expected || op === "submenu" && !session.menu?.items.some(row => row.id === choice && !row.disabled && row.kind === "submenu") ||
            op === "select" && !session.menu?.items.some(row => row.id === choice && !row.disabled && (row.kind === "choice" || row.kind === "toggle")))
            return refused("sidebar-options-unadmitted");
        busy = true;
        const original = session.phase;
        session.pending = true;
        session.token = randomUUID();
        session.phase = op === "submenu" ? "sub-opening" : op === "select" ? "selecting" : op === "back" ? "back" : "closing";
        try {
            const expires = Date.now() + (op === "select" ? 6500 : 3000), first = await evaluate(session, op, selected, expires, choice);
            if (first?.status === "refused") {
                session.phase = original;
                return uncertain(first.reason ?? "sidebar-options-refused");
            }
            if (first?.status !== "dispatched")
                return uncertain("sidebar-options-unconfirmed");
            return receipt(session, await poll(session, op === "submenu" ? "read-sub" : op === "select" ? "verify" : op === "back" ? "read-back" : "read-close", selected, expires));
        }
        finally {
            busy = false;
        }
    }
    async function recover(route, id, selected) {
        const session = current;
        if (busy || !selected())
            return refused("sidebar-options-recovery");
        if (!session)
            return terminal?.route === route && terminal.id === id ? terminal.unverified ? { outcome: "uncertain", reason: "sidebar-options-result-unverified", pending: false, menuClosed: true } : { outcome: "confirmed", menuClosed: true } : refused("sidebar-options-recovery");
        if (session.route !== route || session.id !== id)
            return refused("sidebar-options-recovery");
        busy = true;
        try {
            return receipt(session, await poll(session, "recover", selected, Date.now() + 3500));
        }
        finally {
            busy = false;
        }
    }
    return { open, act, recover, isOpen: () => !!current, observe: () => current ? { route: current.route, id: current.id, pending: current.pending } : null,
        dispose() { disposed = true; invalidate(); contents.removeListener("did-start-navigation", invalidate); contents.removeListener("render-process-gone", gone); } };
}
