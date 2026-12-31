import { randomUUID } from "node:crypto";
import { createSidebarOptions } from "./assistant-sidebar-options.js";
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
    const rendered = (el) => {
        if (!el.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        for (let n = el, depth = 0; n && depth < 24; n = n.parentElement, depth++) {
            const style = getComputedStyle(n);
            if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0 ||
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
    const historyNav = () => {
        const sidebar = document.querySelectorAll('#app-shell-sidebar');
        if (sidebar.length !== 1)
            return null;
        const nav = shown(sidebar[0], 'nav,[role="navigation"]').filter(n => /^(?:Chat history|Sohbet geçmişi)$/iu.test(n.getAttribute("aria-label") ?? ""));
        return nav.length === 1 ? nav[0] : null;
    };
    let rowFailure = "sidebar-row-identity";
    const hoverTokens = ["opacity-0", "group-focus-visible:opacity-100", "group-hover:opacity-100", "group-has-[:focus-visible]:opacity-100", "[@media(hover:none)]:opacity-100", "has-[[data-state=open]]:opacity-100"];
    const exactHoverTrigger = (node, row, title) => {
        if (!(node instanceof HTMLButtonElement) || !safeAction(node) || node.getAttribute("type") !== "button" || !node.id || document.querySelectorAll('#' + CSS.escape(node.id)).length !== 1 ||
            node.closest('[role="group"][data-sidebar-archive-chatgpt-id][data-sidebar-cycle-item]') !== row ||
            !node.matches('button[aria-haspopup="menu"][aria-expanded][data-state][aria-label]'))
            return false;
        const expanded = node.getAttribute("aria-expanded"), state = node.getAttribute("data-state");
        if (!(expanded === "false" && state === "closed" || expanded === "true" && state === "open"))
            return false;
        const spoken = tidy(node.getAttribute("aria-label") ?? ""), tooltip = tidy(node.getAttribute("title") ?? "");
        if (!title || !spoken || tooltip && tooltip !== spoken ||
            !(/^(?:Sohbet işlemleri|Conversation actions|Chat actions)$/iu.test(spoken) || spoken === title + " için sohbet işlemleri" ||
                spoken === "Conversation actions for " + title || spoken === "Chat actions for " + title))
            return false;
        if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only') || !visible(row))
            return false;
        const hoverWrapper = node.parentElement?.parentElement;
        let hiddenHover = 0;
        for (let part = node, depth = 0; part && depth < 24; part = part.parentElement, depth++) {
            const css = getComputedStyle(part);
            if (css.display === "none" || css.visibility !== "visible" || css.clip !== "auto" || /^(?:inset\(50%|circle\(0)/u.test(css.clipPath))
                return false;
            if (Number(css.opacity) === 0) {
                // Actual provider makes this one exact two-level DIV wrapper
                // invisible until hover/focus/menu-open. Never allow arbitrary
                // hidden ancestors, the row itself, or a second hidden wrapper.
                if (++hiddenHover !== 1 || part !== hoverWrapper || !(part instanceof HTMLDivElement) || part === row || !row.contains(part) ||
                    !hoverTokens.every(token => part.classList.contains(token)) ||
                    part.querySelectorAll('button[aria-haspopup="menu"]').length !== 1)
                    return false;
            }
        }
        const box = node.getBoundingClientRect();
        return box.width >= 2 && box.height >= 2;
    };
    const rows = () => {
        rowFailure = "sidebar-row-nav";
        const nav = historyNav();
        if (!nav)
            return [];
        rowFailure = "sidebar-row-link";
        return shown(nav, 'a[data-interactive-row-link][href]').flatMap(node => {
            if (!(node instanceof HTMLAnchorElement) || routeOf(node.href) !== "https://chatgpt.com" + input.id || node.hasAttribute("download") || node.target && node.target !== "_self")
                return [];
            rowFailure = "sidebar-row-owner";
            const title = node.closest('[data-thread-title-trigger]'), row = node.closest('[role="group"][data-sidebar-archive-chatgpt-id][data-sidebar-cycle-item]');
            if (!title || !row || !row.contains(title) || !nav.contains(row) || row.getAttribute("data-sidebar-archive-chatgpt-id") !== input.id.split("/").at(-1))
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
    const projectRows = () => {
        const nav = historyNav(), out = [];
        if (!nav)
            return out;
        const outers = shown(nav, '[data-sidebar-project-container-id][data-sidebar-project-kind="local"]');
        if (outers.length > 96)
            return out;
        for (const outer of outers) {
            const rows = shown(outer, '[role="group"][data-app-action-sidebar-project-row][data-app-action-sidebar-project-id][data-app-action-sidebar-project-label][data-sidebar-project-expandable]');
            if (rows.length !== 1)
                continue;
            const row = rows[0], id = row.getAttribute("data-app-action-sidebar-project-id") ?? "";
            if (!/^g-p-[a-f0-9]{32}$/u.test(id) || outer.getAttribute("data-sidebar-project-container-id") !== "project:" + id)
                continue;
            const buttons = shown(row, 'button[data-interactive-row-button][data-sidebar-row-label][aria-expanded][aria-label]');
            if (buttons.length !== 1 || !(buttons[0] instanceof HTMLButtonElement))
                continue;
            const button = buttons[0], title = tidy(row.getAttribute("data-app-action-sidebar-project-label") ?? "");
            const evidence = [label(button), tidy(button.getAttribute("aria-label") ?? ""), ...[button.getAttribute("data-sidebar-row-label"), row.getAttribute("aria-label")].filter(value => Boolean(value?.trim())).map(value => tidy(value))];
            const expanded = button.getAttribute("aria-expanded");
            if (!title || title.length > 200 || /[\u0000-\u001f\u007f]/u.test(title) || !evidence.every(value => value === title) || !["true", "false"].includes(expanded ?? ""))
                continue;
            out.push({ id: "project:" + id, title, outer, row, button, expanded: expanded === "true" });
        }
        return out;
    };
    const world = globalThis;
    const finish = (state, status) => {
        // Record only opaque ownership + terminal category before returning.
        // Lost IPC replies can re-read this exact proof; no action repeats and
        // no rename draft, title, clipboard text or provider data survives.
        world.__equinoxNativeSidebarTerminal = { key: state.key, document: state.document, id: state.id, route: state.route, operation: status === "closed" ? "close-proof" : "verify", status };
        delete world.__equinoxNativeSidebarAction;
        return { status };
    };
    const same = (row, state) => row.row === state.row.row && row.anchor === state.row.anchor && row.button === state.row.button && row.title === state.row.title;
    const current = (state) => { const candidates = rows(); return candidates.length === 1 && same(candidates[0], state) ? candidates[0] : null; };
    const exactLink = (trigger) => {
        if (trigger.getAttribute("aria-expanded") !== "true" || trigger.getAttribute("data-state") !== "open" || !trigger.id ||
            document.querySelectorAll('#' + CSS.escape(trigger.id)).length !== 1)
            return null;
        const linked = trigger.getAttribute("aria-controls")?.trim();
        if (!linked || /\s/u.test(linked))
            return null;
        const matches = document.querySelectorAll('#' + CSS.escape(linked));
        const menu = matches[0];
        if (matches.length !== 1 || !(menu instanceof HTMLElement) || !menu.matches('[role="menu"][data-state="open"][data-radix-menu-content]') || menu.getAttribute("aria-labelledby") !== trigger.id || !visible(menu))
            return null;
        return menu;
    };
    const popup = (state, allowSubmenu = false) => {
        const row = current(state);
        if (!row)
            return null;
        const found = exactLink(row.button);
        if (!found || state.popup && state.popup !== found)
            return null;
        const sub = allowSubmenu && state.submenuTrigger ? exactLink(state.submenuTrigger) : null;
        if (state.submenu && sub && state.submenu !== sub)
            return null;
        if (popups().some(n => n !== found && n !== sub && (!n.contains(found) && !found.contains(n) && (!sub || !n.contains(sub) && !sub.contains(n)) || n.matches('[role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"]'))))
            return null;
        return found;
    };
    const exactNamed = (node, pattern) => {
        const raw = label(node);
        if (!pattern.test(raw))
            return false;
        for (const attribute of ["aria-label", "title"]) {
            const value = tidy(node.getAttribute(attribute) ?? "");
            if (value && value !== raw)
                return false;
        }
        if (node.hasAttribute("aria-labelledby")) {
            const ids = (node.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u).filter(Boolean);
            if (!ids.length || new Set(ids).size !== ids.length)
                return false;
            const labels = ids.map(id => { const match = document.querySelectorAll('#' + CSS.escape(id)); return match.length === 1 && visible(match[0]) ? label(match[0]) : ""; });
            if (labels.some(value => !value) || labels.join(" ") !== raw)
                return false;
        }
        return true;
    };
    const submenu = (state, outer) => {
        const trigger = state.submenuTrigger;
        if (!trigger || !outer.contains(trigger) || trigger.closest('[role="menu"]') !== outer || !safeAction(trigger) ||
            !exactNamed(trigger, /^(?:Move to project|Projeye taşı)$/iu) || trigger.getAttribute("aria-haspopup") !== "menu")
            return null;
        const sub = exactLink(trigger);
        if (!sub || sub === outer || state.submenu && state.submenu !== sub)
            return null;
        return sub;
    };
    const parseTargets = (sub) => {
        const nodes = shown(sub, '[role="menuitem"]');
        if (!nodes.length || nodes.length > 96)
            return null;
        const projects = projectRows(), choices = new Map(), items = [];
        const counts = new Map();
        for (const node of nodes) {
            const title = label(node);
            counts.set(title, (counts.get(title) ?? 0) + 1);
        }
        for (const [index, node] of nodes.entries()) {
            if (!(node instanceof HTMLElement) || node.closest('[role="menu"]') !== sub || !node.hasAttribute("data-radix-collection-item"))
                return null;
            const title = label(node);
            if (!title || title.length > 200 || /[\u0000-\u001f\u007f]/u.test(title))
                return null;
            const named = projects.filter(project => project.title === title);
            const owner = named.length === 1 && projects.filter(project => project.id === named[0].id).length === 1 ? named[0] : null;
            const selectable = Boolean(owner && counts.get(title) === 1 && owner.expanded && !input.id.startsWith("/g/" + owner.id.slice(8)) && input.route !== "https://chatgpt.com" + input.id &&
                exactNamed(node, new RegExp("^" + title.replace(/[.*+?^{}()|[\]\\]/g, "\\$&") + "$", "u")) && safeAction(node) && !node.hasAttribute("aria-haspopup") &&
                !/^(?:New project|Yeni proje)$/iu.test(title));
            const id = owner?.id ?? "unavailable:" + index;
            if (selectable && owner)
                choices.set(id, { node, owner });
            items.push({ id: counts.get(title) === 1 ? id : "unavailable:" + index, label: title, disabled: !selectable });
        }
        return { items, choices };
    };
    const parse = (node) => {
        const choices = new Map(), items = [], seen = new Set();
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
            if (seen.has(id))
                return null;
            seen.add(id);
            const aria = tidy(item.getAttribute("aria-label") ?? "");
            if (aria && !match[0][1].test(aria))
                return null;
            const collection = item.hasAttribute("data-radix-collection-item");
            const move = collection && id === "move-project" && safeAction(item) && item.getAttribute("aria-haspopup") === "menu" && item.getAttribute("aria-expanded") === "false" && item.getAttribute("data-state") === "closed" && Boolean(item.id) && exactNamed(item, /^(?:Move to project|Projeye taşı)$/iu);
            const copy = collection && id === "copy-link" && safeAction(item) && !item.hasAttribute("aria-haspopup") && exactNamed(item, /^(?:Copy link|Bağlantıyı kopyala)$/iu);
            const archive = id === "archive" && item instanceof HTMLDivElement && collection && safeAction(item) &&
                !["aria-haspopup", "aria-expanded", "aria-controls", "aria-label", "aria-labelledby", "title", "data-state", "target", "formaction", "formtarget", "formmethod", "formenctype", "formnovalidate"].some(attr => item.hasAttribute(attr)) &&
                !item.querySelector('[role="button"],[role="menuitem"],[role="link"],[href],[tabindex="0"]') && exactNamed(item, match[0][1]);
            const allow = move || copy || archive || collection && ["pin", "unpin", "rename"].includes(id) && safeAction(item) && !item.hasAttribute("aria-haspopup") && exactNamed(item, match[0][1]);
            if (allow)
                choices.set(id, item);
            items.push({ id, label: copy ? "Copy conversation link" : raw, disabled: !allow, ...(!allow && (id === "pin" || id === "unpin") ? { detail: "sidebar-pin-menu-control" } : {}), ...(id === "archive" ? { confirmation: true, ...(!allow ? { detail: "sidebar-archive-menu-control" } : {}) } : {}), ...(id === "rename" ? { text: true } : {}) });
        }
        if (choices.has("pin") && choices.has("unpin"))
            return null;
        return { items, choices };
    };
    const category = (name) => {
        if (/^(?:Pinned|Pinned chats|Sabitlenenler|Sabitlenmiş sohbetler|Sabitlenen sohbetler)$/iu.test(name))
            return "pinned";
        if (/^(?:Recent|Recents|Recent chats|Chats|Your chats|Yakın zamanlılar|Son sohbetler|Sohbetler|Sohbetleriniz)$/iu.test(name))
            return "recent";
        if (/^(?:Projects|Projeler)$/iu.test(name))
            return "projects";
        return null;
    };
    const exactSectionTitle = (heading, button) => {
        // The current provider's H2 contains its one toggle. The toggle has
        // one visible direct title SPAN, a hidden keyboard-help SPAN and a
        // decorative arrow. Detached WebContents may expose the hidden help
        // in innerText or reject the H2's nested button in generic text walks.
        if (heading.children.length === 1 && heading.firstElementChild === button) {
            const children = Array.from(button.children);
            const titles = children.filter(child => child.matches('span.min-w-0.truncate') && visible(child));
            const hidden = children.filter(child => child.matches('span[hidden][id]') && !rendered(child));
            const icons = children.filter(child => child.namespaceURI === "http://www.w3.org/2000/svg" && child.localName === "svg" && child.getAttribute("aria-hidden") === "true" && !child.querySelector('text,a,[href],[xlink\\:href]'));
            const stray = (node) => Array.from(node.childNodes).some(child => child.nodeType === Node.TEXT_NODE && Boolean(child.nodeValue?.trim()));
            if (titles.length === 1 && hidden.length <= 1 && icons.length <= 1 && titles.length + hidden.length + icons.length === children.length && !stray(heading) && !stray(button)) {
                const title = titles[0], direct = Array.from(title.childNodes);
                if (!title.children.length && direct.filter(child => child.nodeType === Node.TEXT_NODE && Boolean(child.nodeValue?.trim())).length === 1) {
                    const name = tidy(title.textContent ?? "");
                    if (name && category(name)) {
                        // An exact hidden help suffix is not visible heading text.
                        const help = hidden.length ? tidy(hidden[0].textContent ?? "") : "";
                        const names = [heading.innerText, button.innerText].map(value => tidy(value ?? "")).filter(Boolean);
                        if (names.every(value => value === name || help && (value === name + help || value === name + " " + help)))
                            return name;
                    }
                }
            }
            if (children.some(child => child.matches('span.min-w-0.truncate')))
                return "";
        }
        // Older exact owned layouts keep the existing strict rendered proof.
        const ownHeading = label(heading), ownToggle = label(button), name = ownHeading || ownToggle;
        return name && (!ownHeading || ownHeading === name) && (!ownToggle || ownToggle === name) ? name : "";
    };
    const sectionFailures = new Map();
    const sectionKind = (internal) => internal === "Pinned" ? "pinned" : internal === "Recents" ? "recent" : internal === "Projects" ? "projects" : null;
    const historySections = () => {
        const nav = historyNav(), sections = [];
        sectionFailures.clear();
        if (!nav)
            return sections;
        const candidates = Array.from(nav.querySelectorAll('section[data-app-action-sidebar-section][data-app-action-sidebar-section-heading][data-app-action-sidebar-section-collapsed][data-sidebar-recents]'));
        if (candidates.length > 16)
            return sections;
        for (const section of candidates) {
            const internal = section.getAttribute("data-app-action-sidebar-section-heading"), kind = sectionKind(internal);
            if (!kind)
                continue;
            sectionFailures.set(kind, "marker");
            if (!visible(section) || section.getAttribute("data-app-action-sidebar-section") !== "" || section.getAttribute("data-sidebar-recents") !== (kind === "recent" ? "true" : "false") ||
                candidates.filter(candidate => candidate.getAttribute("data-app-action-sidebar-section-heading") === internal).length !== 1)
                continue;
            sectionFailures.set(kind, "heading");
            const headings = shown(section, "h2").filter(heading => !heading.closest('[data-sidebar-archive-chatgpt-id],[data-sidebar-project-container-id][data-sidebar-project-kind]') && heading.closest('section[data-app-action-sidebar-section]') === section);
            if (headings.length !== 1)
                continue;
            const heading = headings[0];
            sectionFailures.set(kind, "toggle");
            const toggles = shown(section, 'button[data-app-action-sidebar-section-toggle][aria-expanded]').filter(button => button.closest('section[data-app-action-sidebar-section]') === section);
            if (toggles.length !== 1 || !(toggles[0] instanceof HTMLButtonElement))
                continue;
            const button = toggles[0];
            if (!button.contains(heading) && !heading.contains(button))
                continue;
            sectionFailures.set(kind, "label");
            const name = exactSectionTitle(heading, button);
            if (!name || category(name) !== kind ||
                [heading.getAttribute("aria-label"), button.getAttribute("aria-label"), heading.getAttribute("title"), button.getAttribute("title")].filter(value => Boolean(value?.trim())).some(value => tidy(value) !== name))
                continue;
            sectionFailures.set(kind, "expanded");
            const expanded = button.getAttribute("aria-expanded") === "true";
            if (!["true", "false"].includes(button.getAttribute("aria-expanded") ?? "") || section.getAttribute("data-app-action-sidebar-section-collapsed") !== String(!expanded))
                continue;
            sectionFailures.set(kind, "content");
            let content = null;
            for (let owner = heading.parentElement, depth = 0; owner && section.contains(owner) && depth < 6; owner = owner.parentElement, depth++) {
                const headingChild = Array.from(owner.children).find(child => child === heading || child.contains(heading));
                const contentCandidates = Array.from(owner.children).filter(child => child !== headingChild && child.matches('div[aria-hidden]'));
                if (contentCandidates.length === 1) {
                    content = contentCandidates[0];
                    break;
                }
                if (contentCandidates.length > 1 || owner === section)
                    break;
            }
            if (!content || content.getAttribute("aria-hidden") !== (expanded ? "false" : "true") || content.contains(button))
                continue;
            const exactLabelledBy = (node) => {
                if (!node.hasAttribute("aria-labelledby"))
                    return true;
                const ids = (node.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u).filter(Boolean);
                if (!ids.length || ids.length > 8 || new Set(ids).size !== ids.length)
                    return false;
                const labels = ids.map(id => {
                    const matches = document.querySelectorAll('#' + CSS.escape(id));
                    return matches.length === 1 && visible(matches[0]) ? (matches[0] === heading || matches[0] === button ? name : label(matches[0])) : "";
                });
                return labels.every(Boolean) && labels.join(" ") === name;
            };
            sectionFailures.set(kind, "label");
            if (!exactLabelledBy(heading) || !exactLabelledBy(button) || !exactLabelledBy(content))
                continue;
            sectionFailures.delete(kind);
            sections.push({ kind, content, expanded });
        }
        return sections;
    };
    let groupFailure = "section";
    const groupOf = (row) => {
        groupFailure = "section";
        // Only the provider's paired project-container owner denotes a
        // project. Its unpaired decorative markers also appear on ordinary
        // rows. Project URLs themselves never admit pin/archive as history.
        if (input.id.startsWith("/g/") || row.row.closest('[data-sidebar-project-container-id][data-sidebar-project-kind]')) {
            groupFailure = "project";
            return "";
        }
        const owners = historySections().filter(section => section.expanded && section.content.contains(row.row));
        if (owners.length === 1) {
            const physical = row.row.closest('section[data-app-action-sidebar-section][data-app-action-sidebar-section-heading]');
            if (!physical || sectionKind(physical.getAttribute("data-app-action-sidebar-section-heading")) !== owners[0].kind || !physical.contains(owners[0].content)) {
                groupFailure = "physical";
                return "";
            }
            groupFailure = "ready";
            return owners[0].kind;
        }
        if (owners.length > 1) {
            groupFailure = "multiple";
            return "";
        }
        const actual = row.row.closest('section[data-app-action-sidebar-section][data-app-action-sidebar-section-heading]');
        const kind = sectionKind(actual?.getAttribute("data-app-action-sidebar-section-heading") ?? null);
        groupFailure = kind ? sectionFailures.get(kind) ?? "content" : "section";
        return "";
    };
    const pinGate = (state, action) => {
        if (action !== "pin" && action !== "unpin")
            return null;
        const row = current(state), source = action === "pin" ? "recent" : "pinned", destination = action === "pin" ? "pinned" : "recent";
        if (!row)
            return "sidebar-pin-row-owner";
        const currentGroup = groupOf(row);
        if (state.group !== source || currentGroup !== source)
            return "sidebar-pin-source-" + (currentGroup ? "group-mismatch" : groupFailure);
        const target = historySections().find(section => section.kind === destination);
        if (!target)
            return "sidebar-pin-destination-" + (sectionFailures.get(destination) ?? "section");
        return target.expanded ? null : "sidebar-pin-destination-collapsed";
    };
    const archiveSource = (state, found) => {
        // Archiving the currently open conversation can navigate. Do not
        // dispatch until cross-route outcome ownership is independently proven.
        if (input.route.endsWith("/c/" + input.id.split("/").at(-1)) || input.id.startsWith("/g/"))
            return null;
        const row = current(state), nav = historyNav();
        if (!row || !nav || state.popup !== found || popup(state) !== found || !state.baseline || label(row.anchor) !== state.baseline)
            return null;
        const kind = groupOf(row);
        if ((kind !== "pinned" && kind !== "recent") || kind !== state.group)
            return null;
        const sections = historySections().filter(section => section.kind === kind && section.expanded && section.content.contains(row.row));
        const chat = input.id.split("/").at(-1);
        const all = Array.from(nav.querySelectorAll('[data-sidebar-archive-chatgpt-id]')).filter(node => node.getAttribute("data-sidebar-archive-chatgpt-id") === chat);
        if (sections.length !== 1 || all.length !== 1 || all[0] !== row.row)
            return null;
        return { nav, content: sections[0].content, kind, popup: found, chat };
    };
    const parentMenu = (state, found) => {
        const parsed = parse(found);
        if (!parsed)
            return null;
        for (const item of parsed.items) {
            const gate = item.id === "archive" && !archiveSource(state, found) ? (input.route.endsWith("/c/" + input.id.split("/").at(-1)) ? "sidebar-archive-active-conversation" : input.id.startsWith("/g/") ? "sidebar-archive-project-conversation" : "sidebar-archive-source-unverified") : pinGate(state, item.id);
            if (gate && !item.disabled) {
                item.disabled = true;
                item.detail = gate;
                parsed.choices.delete(item.id);
            }
        }
        return parsed;
    };
    const restoreParent = (state) => {
        const original = state.popup;
        if (!original || !current(state))
            return null;
        if (!state.restoredParent) {
            const trigger = state.submenuTrigger, child = state.submenu;
            if (!state.closingSubmenu || !trigger || !child || !trigger.isConnected || !original.contains(trigger) ||
                trigger.closest('[role="menu"]') !== original || trigger.getAttribute("aria-expanded") !== "false" || trigger.getAttribute("data-state") !== "closed" ||
                !trigger.hasAttribute("data-radix-collection-item") || !safeAction(trigger) || !exactNamed(trigger, /^(?:Move to project|Projeye taşı)$/iu) ||
                visible(child) || popup(state, true) !== original)
                return null;
            delete state.submenuTrigger;
            delete state.submenu;
            delete state.projectChoices;
            delete state.closingSubmenu;
            state.restoredParent = true;
        }
        // Repeatable read-only proof: the original reciprocal parent is still
        // the only open menu; never send a second Escape automatically.
        if (popup(state) !== original)
            return null;
        const parsed = parentMenu(state, original);
        if (!parsed)
            return null;
        state.choices = parsed.choices;
        return { status: "open", items: parsed.items, document: state.document, restoredParent: true };
    };
    if (input.op === "open") {
        // A different actual route invalidates old isolated ownership. A
        // native host navigation also invalidates its generation and token.
        if (world.__equinoxNativeSidebarAction?.route !== input.route)
            delete world.__equinoxNativeSidebarAction;
        if (world.__equinoxNativeSidebarTerminal?.route !== input.route)
            delete world.__equinoxNativeSidebarTerminal;
        if (world.__equinoxNativeSidebarAction || popups().length)
            return no("sidebar-popup-conflict");
        const candidates = rows();
        if (candidates.length !== 1)
            return no(candidates.length > 1 ? "sidebar-row-identity" : rowFailure);
        const row = candidates[0];
        if (row.button.getAttribute("aria-expanded") !== "false" || row.button.getAttribute("data-state") !== "closed")
            return no("sidebar-trigger-state");
        const state = { key: input.key, document: input.key, route: input.route, id: input.id, row, baseline: label(row.anchor), group: groupOf(row) };
        delete world.__equinoxNativeSidebarTerminal;
        world.__equinoxNativeSidebarAction = state;
        // A single exact pointerdown mirrors the provider's Radix menu trigger.
        // No second attempt or arbitrary click when the UI does not open.
        row.button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true }));
        return { status: "dispatched", document: state.document };
    }
    const state = world.__equinoxNativeSidebarAction;
    if (!state) {
        const terminal = world.__equinoxNativeSidebarTerminal;
        if (terminal && terminal.key === input.key && terminal.document === input.document && terminal.id === input.id && terminal.route === input.route &&
            (terminal.operation === "verify" && (input.op === "verify" || input.op === "verify-read") || terminal.operation === "close-proof" && input.op === "close-proof"))
            return { status: terminal.status };
    }
    if (!state || state.key !== input.key || state.document !== input.document || state.route !== input.route || state.id !== input.id)
        return no("sidebar-session");
    if (input.op === "verify" || input.op === "verify-read") {
        if (!state.dispatched)
            return no("sidebar-action-unadmitted");
        const candidates = rows();
        // The exact archive menu was invoked once. Disappearance does not
        // prove archive: the sidebar may virtualize or remount. Retire only
        // the closed original menu on the same stable history section; the
        // result remains explicitly uncertain, even if the row disappeared.
        if (state.dispatched === "archive") {
            const source = state.archiveSource, nav = historyNav();
            if (!source || nav !== source.nav || !source.content.isConnected || !nav.contains(source.content) || popups().length || visible(source.popup) || source.popup.isConnected && source.popup.getAttribute("data-state") !== "closed")
                return { status: "waiting" };
            const sections = historySections().filter(section => section.kind === source.kind && section.expanded && section.content === source.content);
            if (sections.length !== 1)
                return { status: "waiting" };
            const markers = Array.from(nav.querySelectorAll('[data-sidebar-archive-chatgpt-id]')).filter(n => n.getAttribute("data-sidebar-archive-chatgpt-id") === source.chat);
            const links = Array.from(nav.querySelectorAll('a[data-interactive-row-link][href]')).filter(n => n instanceof HTMLAnchorElement && n.pathname.split("/").at(-1) === source.chat);
            // A vanished row is closure evidence only; if still present, the
            // unchanged original trigger must itself be positively closed.
            const missing = markers.length === 0 && links.length === 0 && candidates.length === 0 && !state.row.row.isConnected;
            const unchanged = markers.length === 1 && markers[0] === state.row.row && links.length === 1 && links[0] === state.row.anchor &&
                candidates.length === 1 && same(candidates[0], state) && label(state.row.anchor) === state.baseline && state.row.button.getAttribute("aria-expanded") === "false" &&
                state.row.button.getAttribute("data-state") === "closed" && !state.row.button.hasAttribute("aria-controls");
            if (!missing && !unchanged)
                return { status: "waiting" };
            return finish(state, "unverified-closed");
        }
        if (state.dispatched === "move-project") {
            const target = state.moveTarget, projects = projectRows();
            if (!target || popups().length)
                return { status: "waiting" };
            const owners = projects.filter(project => project.id === target.id && project.title === target.title && project.expanded);
            if (owners.length !== 1 || candidates.length !== 0)
                return { status: "waiting" };
            const nav = historyNav();
            if (!nav)
                return { status: "waiting" };
            const allChat = shown(nav, 'a[data-interactive-row-link][href]').filter(node => node instanceof HTMLAnchorElement &&
                /\/c\//u.test(node.pathname) && node.pathname.split("/").at(-1) === target.chat);
            const targetId = target.id.slice(8);
            const matching = allChat.filter(node => node instanceof HTMLAnchorElement && owners[0].outer.contains(node) && node.closest('[data-sidebar-project-container-id]') === owners[0].outer &&
                routeOf(node.href) === node.origin + node.pathname && new RegExp("^/g/" + targetId + "(?:-[a-z0-9][a-z0-9-]{0,126})?/c/" + target.chat + "$", "u").test(node.pathname) &&
                label(node) === state.baseline && !node.hasAttribute("download") && (!node.target || node.target === "_self"));
            if (allChat.length === 1 && matching.length === 1) {
                return finish(state, "confirmed");
            }
            return { status: "waiting" };
        }
        if (state.dispatched === "rename") {
            if (state.renameSaved && candidates.length === 1 && label(candidates[0].anchor) === state.text && popups().length === 0) {
                return finish(state, "confirmed");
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
            const group = groupOf(candidates[0]), source = state.dispatched === "pin" ? "recent" : "pinned", destination = state.dispatched === "pin" ? "pinned" : "recent";
            if (state.group === source && group === destination && label(candidates[0].anchor) === state.baseline) {
                return finish(state, "confirmed");
            }
        }
        return { status: "waiting" };
    }
    if (state.dispatched)
        return no("sidebar-action-pending");
    if (input.op === "close-proof") {
        if (popups().length === 0 && current(state) && current(state).button.getAttribute("aria-expanded") !== "true") {
            return finish(state, "closed");
        }
        return restoreParent(state) ?? { status: "waiting" };
    }
    const found = popup(state, Boolean(state.submenuTrigger));
    if (!found) {
        if (input.op === "close" && popups().length === 0 && current(state) && current(state).button.getAttribute("aria-expanded") !== "true") {
            return finish(state, "closed");
        }
        return { status: "waiting" };
    }
    state.popup = found;
    if (input.op === "close") {
        // Only dismiss the exact admitted menu, never global Escape.
        const row = current(state);
        if (!row)
            return no("sidebar-row-changed");
        const sub = state.submenuTrigger ? submenu(state, found) : null;
        if (state.submenuTrigger && !sub)
            return no("sidebar-submenu-changed");
        delete state.restoredParent;
        state.closingSubmenu = Boolean(sub);
        (sub ?? found).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        return { status: "dispatched" };
    }
    if (input.op === "read-submenu" || input.op === "move-project") {
        const sub = submenu(state, found);
        if (!sub)
            return { status: "waiting" };
        state.submenu = sub;
        const parsed = parseTargets(sub);
        if (!parsed)
            return no("sidebar-submenu-shape");
        if (input.op === "read-submenu") {
            state.projectChoices = parsed.choices;
            return { status: "open", projectTargets: parsed.items, document: state.document };
        }
        const choice = input.projectId ? parsed.choices.get(input.projectId) : null, prior = input.projectId ? state.projectChoices?.get(input.projectId) : null;
        if (!choice || !prior || choice.node !== prior.node || choice.owner.outer !== prior.owner.outer || choice.owner.row !== prior.owner.row || choice.owner.button !== prior.owner.button || choice.owner.title !== prior.owner.title || popup(state, true) !== found || submenu(state, found) !== sub || Date.now() >= input.expires)
            return no("sidebar-move-target-changed");
        state.moveTarget = { id: choice.owner.id, title: choice.owner.title, chat: input.id.split("/").at(-1) };
        state.dispatched = "move-project";
        choice.node.click();
        return { status: "dispatched" };
    }
    if (state.submenuTrigger)
        return no("sidebar-submenu-active");
    const parsed = parentMenu(state, found);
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
    delete state.restoredParent;
    delete state.closingSubmenu;
    if (action === "copy-link") {
        if (!exactNamed(node, /^(?:Copy link|Bağlantıyı kopyala)$/iu))
            return no("sidebar-copy-link-changed");
        // Never invoke the site's Copy action (which may have different link
        // semantics). Dismiss only the exact admitted menu; the native host
        // will copy the already admitted canonical row path after close proof.
        found.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        return { status: "dispatched" };
    }
    if (action === "move-project") {
        if (node.getAttribute("aria-haspopup") !== "menu" || node.getAttribute("aria-expanded") !== "false" || node.getAttribute("data-state") !== "closed" || !node.id)
            return no("sidebar-submenu-changed");
        state.submenuTrigger = node;
        node.click();
        return { status: "dispatched" };
    }
    if (action === "archive") {
        const source = archiveSource(state, found);
        if (input.confirmed !== true || !source || input.text !== undefined || input.projectId !== undefined || Date.now() >= input.expires || routeOf(location.href) !== input.route)
            return no("sidebar-archive-source-unverified");
        state.archiveSource = source;
    }
    state.dispatched = action;
    if (input.text !== undefined)
        state.text = input.text;
    node.click();
    return { status: "dispatched" };
}
export function createAssistantSidebarActions(contents, copyCanonicalLink) {
    const options = createSidebarOptions(contents);
    let session = null, terminal = null, busy = false, disposed = false, generation = 0;
    const invalidate = (details) => { if (details && !details.isMainFrame)
        return; generation++; session = null; terminal = null; };
    const gone = () => invalidate();
    contents.on("did-start-navigation", invalidate);
    contents.on("render-process-gone", gone);
    const refused = (reason) => ({ outcome: "refused", reason });
    const uncertain = (reason) => ({ outcome: "uncertain", reason, pending: true });
    const archiveUnverified = () => ({ outcome: "uncertain", reason: "sidebar-archive-result-unverified", pending: false, menuClosed: true });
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
        if (busy || session || options.isOpen() || !stillSelected())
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
        if (admitted.projectTargets || !item || action === "copy-link" && !copyCanonicalLink || item.confirmation && !confirmed || action === "rename" && (!text || text.trim() !== text || text.length > 200))
            return refused("sidebar-action-unadmitted");
        busy = true;
        admitted.pending = true;
        admitted.phase = action === "move-project" ? "submenu" : action === "copy-link" ? "copy-close" : "action";
        try {
            const expires = Date.now() + 5000;
            const result = await execute({ op: "act", key: admitted.key, route, id, document: admitted.document, action, ...(text !== undefined ? { text } : {}), ...(action === "archive" && confirmed ? { confirmed: true } : {}), expires }, stillSelected);
            if (result?.status === "refused") {
                admitted.pending = false;
                delete admitted.phase;
                return refused(result.reason ?? "sidebar-action-refused");
            }
            if (!result || session !== admitted)
                return uncertain("sidebar-action-unconfirmed");
            if (action === "copy-link") {
                const verified = await poll({ op: "close-proof", key: admitted.key, route, id, document: admitted.document, expires }, stillSelected, p => p.status === "closed" || p.status === "refused");
                if (verified?.status !== "closed" || session !== admitted)
                    return uncertain("sidebar-copy-close-unconfirmed");
                // Explicit trusted user gesture was the original request; recover
                // is read-only and never writes the clipboard. The URL comes only
                // from the already admitted exact row ID, not provider page text.
                let copied = false;
                try {
                    copied = stillSelected() && !disposed && Boolean(copyCanonicalLink?.("https://chatgpt.com" + id));
                }
                catch { /* clipboard unavailable */ }
                terminal = { route, id, ...(!copied ? { copyFailed: true } : {}) };
                session = null;
                return copied ? { outcome: "confirmed", menuClosed: true } : { outcome: "refused", reason: "sidebar-copy-failed", menuClosed: true };
            }
            if (action === "move-project") {
                const next = await poll({ op: "read-submenu", key: admitted.key, route, id, document: admitted.document, expires }, stillSelected, p => p.status === "open" || p.status === "refused");
                if (next?.status !== "open" || !next.projectTargets || session !== admitted)
                    return uncertain("sidebar-submenu-unconfirmed");
                admitted.pending = false;
                delete admitted.phase;
                admitted.items = [];
                admitted.projectTargets = next.projectTargets;
                admitted.token = randomUUID();
                return { outcome: "confirmed", menu: { token: admitted.token, items: [], projectTargets: admitted.projectTargets } };
            }
            const verified = await poll({ op: "verify", key: admitted.key, route, id, document: admitted.document, expires }, stillSelected, p => p.status === "confirmed" || p.status === "unverified-closed" || p.status === "refused");
            if (action === "archive" && verified?.status === "unverified-closed" && session === admitted) {
                terminal = { route, id, archiveUnverified: true };
                session = null;
                return archiveUnverified();
            }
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
    async function moveProject(route, token, id, projectId, stillSelected) {
        const admitted = session;
        if (busy || !admitted || admitted.pending || admitted.route !== route || admitted.id !== id || admitted.token !== token || Date.now() >= admitted.expires || !stillSelected() ||
            !/^project:g-p-[a-f0-9]{32}$/u.test(projectId) || !admitted.projectTargets?.some(target => target.id === projectId && !target.disabled))
            return refused("sidebar-move-target-unadmitted");
        busy = true;
        admitted.pending = true;
        admitted.phase = "action";
        try {
            const expires = Date.now() + 5000;
            const result = await execute({ op: "move-project", key: admitted.key, route, id, document: admitted.document, projectId, expires }, stillSelected);
            if (result?.status === "refused") {
                admitted.pending = false;
                delete admitted.phase;
                return refused(result.reason ?? "sidebar-move-target-refused");
            }
            if (!result || session !== admitted || result.status !== "dispatched")
                return uncertain("sidebar-move-unconfirmed");
            const verified = await poll({ op: "verify", key: admitted.key, route, id, document: admitted.document, expires }, stillSelected, p => p.status === "confirmed" || p.status === "refused");
            if (verified?.status === "confirmed" && session === admitted) {
                terminal = { route, id };
                session = null;
                return { outcome: "confirmed" };
            }
            return uncertain("sidebar-move-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    const restoredMenu = (a, probe) => {
        if (probe.status !== "open" || probe.restoredParent !== true || !probe.items || session !== a || a.phase !== "close" || !a.projectTargets)
            return null;
        a.pending = false;
        delete a.phase;
        delete a.projectTargets;
        a.items = probe.items;
        a.token = randomUUID();
        a.expires = Date.now() + 60000;
        return { outcome: "confirmed", menu: { token: a.token, items: a.items } };
    };
    async function close(route, token, id, stillSelected) {
        const a = session;
        if (busy || !a || a.pending || a.route !== route || a.token !== token || a.id !== id || !stillSelected())
            return refused("sidebar-close-unadmitted");
        busy = true;
        a.pending = true;
        a.phase = "close";
        try {
            const expires = Date.now() + 2500, input = { op: "close", key: a.key, route, id, document: a.document, expires };
            const out = await execute(input, stillSelected);
            const verified = out?.status === "closed" ? out : out?.status === "dispatched" ? await poll({ ...input, op: "close-proof" }, stillSelected, p => p.status === "closed" || p.status === "refused" || p.status === "open" && p.restoredParent === true) : null;
            if (verified?.status === "closed" && session === a) {
                terminal = { route, id };
                session = null;
                return { outcome: "confirmed" };
            }
            const restored = verified ? restoredMenu(a, verified) : null;
            if (restored)
                return restored;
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
            return terminal?.route === route && terminal.id === id ? terminal.archiveUnverified ? archiveUnverified() : terminal.copyFailed ? { outcome: "refused", reason: "sidebar-copy-not-performed", menuClosed: true } : { outcome: "confirmed" } : refused("sidebar-recovery-unadmitted");
        if (a.route !== route || a.id !== id)
            return refused("sidebar-recovery-unadmitted");
        if (!a.pending)
            return { outcome: "confirmed", menu: { token: a.token, items: a.items, ...(a.projectTargets ? { projectTargets: a.projectTargets } : {}) } };
        busy = true;
        try {
            const expires = Date.now() + 2500;
            const probe = await execute({ op: a.phase === "open" ? "read" : a.phase === "submenu" ? "read-submenu" : (a.phase === "close" || a.phase === "copy-close") ? "close-proof" : "verify-read", key: a.key, route, id, document: a.document, expires }, stillSelected);
            if (session !== a)
                return uncertain("sidebar-session-changed");
            if (a.phase === "open" && probe?.status === "open" && probe.items && Date.now() < a.expires) {
                a.pending = false;
                delete a.phase;
                a.items = probe.items;
                return { outcome: "confirmed", menu: { token: a.token, items: a.items } };
            }
            if (a.phase === "submenu" && probe?.status === "open" && probe.projectTargets && Date.now() < a.expires) {
                a.pending = false;
                delete a.phase;
                a.items = [];
                a.projectTargets = probe.projectTargets;
                a.token = randomUUID();
                return { outcome: "confirmed", menu: { token: a.token, items: [], projectTargets: a.projectTargets } };
            }
            const restored = probe ? restoredMenu(a, probe) : null;
            if (restored)
                return restored;
            if (probe?.status === "unverified-closed" && a.phase === "action") {
                terminal = { route, id, archiveUnverified: true };
                session = null;
                return archiveUnverified();
            }
            if (probe?.status === "closed" || probe?.status === "confirmed") {
                const copyFailed = a.phase === "copy-close";
                terminal = { route, id, ...(copyFailed ? { copyFailed: true } : {}) };
                session = null;
                return copyFailed ? { outcome: "refused", reason: "sidebar-copy-not-performed", menuClosed: true } : { outcome: "confirmed" };
            }
            return uncertain("sidebar-recovery-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    return { menu, act, moveProject, close, recover, options, isOpen: () => Boolean(session) || options.isOpen(), observe: () => session ? { route: session.route, id: session.id, pending: Boolean(session.pending) } : options.observe(), dispose() { options.dispose(); disposed = true; invalidate(); contents.removeListener("did-start-navigation", invalidate); contents.removeListener("render-process-gone", gone); } };
}
