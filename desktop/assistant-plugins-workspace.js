import { applyWorkspaceExplicitClip } from "./assistant-workspace-paint.js";
const root = "https://chatgpt.com/plugins";
export function pluginsWorkspaceUrl(query) {
    if (query === undefined || query === "")
        return root;
    if (typeof query !== "string" || query !== query.trim() || query.length > 120 || /[\u0000-\u001f\u007f]/u.test(query))
        return null;
    const url = new URL(root);
    url.searchParams.set("search", query);
    return url.href;
}
export function isPluginsWorkspaceRoute(value, query) {
    const expected = pluginsWorkspaceUrl(query);
    if (!expected)
        return false;
    try {
        const actual = new URL(value);
        const wanted = new URL(expected);
        return actual.origin === wanted.origin && actual.pathname === "/plugins" &&
            !actual.username && !actual.password && !actual.hash &&
            Array.from(actual.searchParams.entries()).length === (query ? 1 : 0) &&
            actual.searchParams.get("search") === wanted.searchParams.get("search");
    }
    catch {
        return false;
    }
}
// This isolated read projects only public-facing directory cards from the
// exact observed provider /plugins page. It does not click, read private
// application metadata, install anything, or return route IDs to the UI.
function pagePluginsWorkspace(query, expiresAt, explicitClip) {
    const refuse = (reason) => ({ status: "refused", reason });
    const wait = (reason) => ({ status: "waiting", reason });
    const normalize = (text) => text.replace(/\s+/gu, " ").trim();
    const clean = (text, max) => {
        const value = normalize(text);
        return value && value.length <= max && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value) ? value : "";
    };
    try {
        const url = new URL(location.href);
        if (url.origin !== "https://chatgpt.com" || url.pathname !== "/plugins" ||
            url.username || url.password || url.hash || Array.from(url.searchParams.entries()).length !== (query ? 1 : 0) ||
            url.searchParams.get("search") !== (query || null))
            return refuse("plugins-workspace-route");
    }
    catch {
        return refuse("plugins-workspace-route");
    }
    if (Date.now() >= expiresAt)
        return refuse("plugins-workspace-expired");
    if (document.readyState === "loading")
        return wait("plugins-workspace-loading");
    const clips = (value) => /^(?:hidden|clip|auto|scroll|overlay)$/u.test(value);
    const noClipBox = (node, style) => style.display === "contents" || style.display === "inline" && /^(?:SPAN|B|I|EM|STRONG|SMALL|LABEL)$/u.test(node.tagName);
    const paintContains = (style) => /(?:^|\s)(?:paint|strict|content)(?:\s|$)/u.test(style.contain) || style.contentVisibility === "auto";
    const clippedBounds = (node, failed) => {
        const no = (code) => { failed?.(code); return null; };
        if (!node.isConnected)
            return no(1);
        if (node.closest('[hidden],[inert],[aria-hidden="true"],[data-state="closed"]'))
            return no(3);
        let bounds = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        for (let ancestor = node, depth = 0; ancestor; ancestor = ancestor.parentElement, depth++) {
            if (depth >= 80 || Date.now() >= expiresAt)
                return no(2);
            const style = getComputedStyle(ancestor);
            if (style.display === "none" || style.visibility !== "visible" || style.contentVisibility === "hidden")
                return no(4);
            if (Number(style.opacity) <= 0)
                return no(5);
            const clipCode = explicitClip(ancestor, style, bounds, expiresAt);
            if (clipCode)
                return no(clipCode);
            if (/opacity\(\s*0(?:\.0+)?%?\s*\)/iu.test(style.filter) || style.maskImage && style.maskImage !== "none")
                return no(7);
            if (ancestor !== node && !noClipBox(ancestor, style) && (paintContains(style) || clips(style.overflowX) || clips(style.overflowY))) {
                const paint = paintContains(style), r = ancestor.getBoundingClientRect();
                if (paint || clips(style.overflowX)) {
                    bounds.left = Math.max(bounds.left, r.left + ancestor.clientLeft);
                    bounds.right = Math.min(bounds.right, r.left + ancestor.clientLeft + ancestor.clientWidth);
                }
                if (paint || clips(style.overflowY)) {
                    bounds.top = Math.max(bounds.top, r.top + ancestor.clientTop);
                    bounds.bottom = Math.min(bounds.bottom, r.top + ancestor.clientTop + ancestor.clientHeight);
                }
            }
            if (bounds.right <= bounds.left || bounds.bottom <= bounds.top)
                return no(8);
        }
        return bounds;
    };
    const visible = (node) => {
        const bounds = clippedBounds(node), rect = node.getBoundingClientRect();
        return Boolean(bounds && rect.width > 0 && rect.height > 0 && Math.min(bounds.right, rect.right) > Math.max(bounds.left, rect.left) &&
            Math.min(bounds.bottom, rect.bottom) > Math.max(bounds.top, rect.top));
    };
    // A positive exact text range, not mere innerText/textContent equality,
    // proves the requested characters are actually within the visible
    // viewport and every clipping ancestor. Truncated or clipped text is
    // omitted rather than returning the hidden full value.
    const display = (node, max) => {
        const value = clean(node.innerText || "", max);
        if (!value || !visible(node))
            return "";
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), parts = [];
        let scanned = 0;
        const transparent = (value) => value === "transparent" ||
            /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/iu.test(value) || /\/\s*0(?:\.0+)?%?\s*\)$/u.test(value);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
            if (++scanned > 80 || Date.now() >= expiresAt)
                return "";
            const raw = text.nodeValue || "", parent = text.parentElement;
            if (!normalize(raw) || !parent)
                continue;
            const bounds = clippedBounds(parent), style = getComputedStyle(parent);
            if (!bounds || parent.closest("script,style,template,textarea,[contenteditable]") || parseFloat(style.fontSize) <= 0 ||
                transparent(style.color) || transparent(style.webkitTextFillColor))
                return "";
            const range = document.createRange();
            range.selectNodeContents(text);
            // The node's own overflow can clip the text even when its box is
            // visible (the provider's truncate/ellipsis title is a common case).
            const own = parent.getBoundingClientRect();
            if (!noClipBox(parent, style) && (paintContains(style) || clips(style.overflowX))) {
                bounds.left = Math.max(bounds.left, own.left + parent.clientLeft);
                bounds.right = Math.min(bounds.right, own.left + parent.clientLeft + parent.clientWidth);
            }
            if (!noClipBox(parent, style) && (paintContains(style) || clips(style.overflowY))) {
                bounds.top = Math.max(bounds.top, own.top + parent.clientTop);
                bounds.bottom = Math.min(bounds.bottom, own.top + parent.clientTop + parent.clientHeight);
            }
            const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0);
            if (!rects.length || rects.some(rect => rect.left < bounds.left - 0.5 || rect.right > bounds.right + 0.5 ||
                rect.top < bounds.top - 0.5 || rect.bottom > bounds.bottom + 0.5))
                return "";
            parts.push(raw);
        }
        return parts.length > 0 && clean(parts.join(""), max) === value ? value : "";
    };
    // Never read an underlying directory through an active foreign popup
    // or modal. No popup is opened or dismissed by this read-only adapter.
    const popupActive = (node) => {
        if (node.matches("dialog[open]"))
            return true;
        if (visible(node))
            return true;
        // An explicit modal/open popup can temporarily have opacity zero
        // during animation and still own the interaction surface. Fail
        // closed rather than reading the underlying directory during that
        // transition; known closed/hidden stale overlays are excluded.
        if (!node.matches('[aria-modal="true"],[role="dialog"],[role="alertdialog"],[data-state="open"]') ||
            node.closest('[hidden],[inert],[data-state="closed"]'))
            return false;
        const rect = node.getBoundingClientRect(), style = getComputedStyle(node);
        return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility === "visible";
    };
    const popupNodes = document.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[aria-modal="true"]');
    if (popupNodes.length > 80 || Array.from(popupNodes).some(popupActive))
        return refuse("plugins-workspace-popup");
    const outsideNav = (node) => !node.closest('nav,aside,[role="navigation"],[role="complementary"]');
    const rawHeadings = Array.from(document.querySelectorAll("main h1,main [role=heading][aria-level='1'],[role=main] h1")).filter(outsideNav);
    if (rawHeadings.length > 32)
        return refuse("plugins-workspace-heading-budget");
    const headings = rawHeadings.filter(visible);
    const ownerHeads = headings.filter(node => ["Plugins", "Eklentiler"].includes(display(node, 80)));
    if (ownerHeads.length !== 1 || headings.length !== 1) {
        const first = rawHeadings.length === 1 ? rawHeadings[0] : undefined;
        let paintCode = 0;
        if (first) {
            const b = clippedBounds(first, code => { paintCode = code; });
            if (b && !visible(first))
                paintCode = 9;
        }
        const raw = first && ["Plugins", "Eklentiler"].includes(clean(first.textContent ?? "", 80));
        const inner = first instanceof HTMLElement && ["Plugins", "Eklentiler"].includes(clean(first.innerText, 80));
        return wait("plugins-workspace-heading-" + [rawHeadings.length, headings.length, raw ? 1 : 0, inner ? 1 : 0, ownerHeads.length, paintCode].join("-"));
    }
    const owner = ownerHeads[0].closest("main,[role=main]");
    if (!(owner instanceof HTMLElement) || !visible(owner))
        return refuse("plugins-workspace-owner");
    const searchFields = owner.querySelectorAll("#plugins-store-page-search");
    const search = searchFields[0];
    if (searchFields.length !== 1 || !(search instanceof HTMLInputElement) || search.type !== "text" || !visible(search) ||
        search.value !== query || search.disabled || search.readOnly)
        return wait("plugins-workspace-search");
    // Exact observed card routes, never arbitrary external links or settings
    // links. The title independently resolves via actual unique aria-labelledby.
    const exactLink = (node) => {
        if (!(node instanceof HTMLAnchorElement) || node.hasAttribute("download") || node.target && node.target !== "_self")
            return false;
        try {
            const url = new URL(node.href);
            return url.origin === "https://chatgpt.com" && !url.username && !url.password && !url.search && !url.hash &&
                /^\/plugins\/plugin_(?:asdk_app_|connector_(?:1p_)?)[a-f0-9]{24,64}$/u.test(url.pathname);
        }
        catch {
            return false;
        }
    };
    const rawLinks = owner.querySelectorAll('a[href^="/plugins/plugin_"],a[href^="https://chatgpt.com/plugins/plugin_"]');
    if (rawLinks.length > 240)
        return refuse("plugins-workspace-budget");
    const links = Array.from(rawLinks).filter(visible).filter(outsideNav).filter(exactLink);
    if (!links.length)
        return wait("plugins-workspace-cards");
    const rows = [];
    let omitted = 0;
    const seen = new Set();
    for (const link of links) {
        if (Date.now() >= expiresAt)
            return refuse("plugins-workspace-expired");
        const card = link.parentElement, refs = (link.getAttribute("aria-labelledby") || "").split(/\s+/u).filter(Boolean);
        if (!(card instanceof HTMLDivElement) || card.children.length !== 2 || card.children[0] !== link ||
            !card.classList.contains("relative") || !card.classList.contains("rounded-2xl") || !owner.contains(card) || !visible(card) ||
            !link.classList.contains("absolute") || !link.classList.contains("inset-0") || link.children.length ||
            link.hasAttribute("aria-label") || link.hasAttribute("title") || refs.length !== 1) {
            omitted++;
            continue;
        }
        const found = document.querySelectorAll("#" + CSS.escape(refs[0])), titleNode = found[0];
        if (found.length !== 1 || !(titleNode instanceof HTMLDivElement) || !card.contains(titleNode) || !visible(titleNode) ||
            !titleNode.classList.contains("text-default") || !titleNode.classList.contains("truncate") || !titleNode.classList.contains("font-medium") ||
            titleNode.closest("button,a,[role=button],[role=link]") || titleNode.querySelector("button,a,input,textarea,select,[role=button],[role=link],[contenteditable]")) {
            omitted++;
            continue;
        }
        const title = display(titleNode, 100);
        if (!title || clean(titleNode.textContent || "", 100) !== title || /plugin_(?:asdk_app_|connector_)|https?:\/\/|@|[a-f0-9]{24,}/iu.test(title)) {
            omitted++;
            continue;
        }
        // Exact same title/description copy wrapper. Do not concatenate the
        // card's install/connect/menu buttons, hidden values or account status.
        const copy = titleNode.parentElement, sibling = copy?.children[1];
        let detail = "";
        if (copy?.children.length === 2 && copy.children[0] === titleNode && sibling instanceof HTMLDivElement && visible(sibling) &&
            !sibling.closest("button,a,[role=button],[role=link]") && !sibling.querySelector("button,a,input,textarea,select,[role=button],[role=link],[contenteditable]")) {
            const description = display(sibling, 240);
            if (description && clean(sibling.textContent || "", 240) === description)
                detail = description;
        }
        let group = "";
        const section = card.closest("section");
        if (!query) {
            if (!(section instanceof HTMLElement) || !owner.contains(section) || !visible(section)) {
                omitted++;
                continue;
            }
            // A visible card can be in a partially scrolled category whose
            // H2 is not presently rendered. Keep the card's exact section
            // ownership, but omit that unseen category label.
            const groupHeads = Array.from(section.querySelectorAll("h2"));
            const categoryLinks = Array.from(section.querySelectorAll('a[href^="/plugins?category="],a[href^="https://chatgpt.com/plugins?category="]'));
            const valid = categoryLinks.filter(node => {
                if (!(node instanceof HTMLAnchorElement))
                    return false;
                try {
                    const url = new URL(node.href);
                    return url.origin === "https://chatgpt.com" && url.pathname === "/plugins" && !url.hash && !url.username && !url.password &&
                        Array.from(url.searchParams.entries()).length === 1 && /^[a-z0-9-]{1,60}$/u.test(url.searchParams.get("category") || "");
                }
                catch {
                    return false;
                }
            });
            if (groupHeads.length !== 1 || valid.length !== 1 || !groupHeads[0].contains(valid[0])) {
                omitted++;
                continue;
            }
            const visibleGroup = display(groupHeads[0], 80);
            if (visibleGroup && display(valid[0], 80) === visibleGroup)
                group = visibleGroup;
            else
                omitted++;
        }
        else if (section && owner.contains(section)) {
            // The actual search surface is a single results grid, no categories.
            omitted++;
            continue;
        }
        // The same public app may appear in several actual categories; retain
        // that grouping but never project duplicate cards inside one category.
        const key = group + "\u0000" + link.href;
        if (seen.has(key)) {
            omitted++;
            continue;
        }
        seen.add(key);
        const item = { title };
        if (detail)
            item.detail = detail;
        if (group)
            item.group = group;
        rows.push(item);
    }
    if (Array.from(document.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[aria-modal="true"]')).some(popupActive))
        return refuse("plugins-workspace-popup");
    if (!rows.length)
        return wait("plugins-workspace-card-proof");
    // Only the loaded public cards are known. No claim that an infinite
    // directory, category preview or search result has been fully loaded.
    return { status: "ready", items: rows.slice(0, 160), partial: true };
}
export async function readPluginsWorkspace(contents, stillSelected, query) {
    const expected = pluginsWorkspaceUrl(query);
    if (!expected)
        return { outcome: "refused", reason: "plugins-workspace-request" };
    const deadline = Date.now() + 6000;
    const compatible = () => !contents.isDestroyed() && stillSelected() &&
        Date.now() < deadline && isPluginsWorkspaceRoute(contents.getURL(), query) && !contents.isLoadingMainFrame();
    let lastReason = "plugins-workspace-loading", previous = "", stable = 0;
    while (!contents.isDestroyed() && stillSelected() && Date.now() < deadline) {
        if (!compatible()) {
            if (!isPluginsWorkspaceRoute(contents.getURL(), query))
                return { outcome: "refused", reason: "plugins-workspace-route" };
            await new Promise(resolve => setTimeout(resolve, 120));
            continue;
        }
        const expiresAt = Math.min(deadline, Date.now() + 1300);
        let timer;
        try {
            const code = `(${pagePluginsWorkspace.toString()})(${JSON.stringify(query || "")},${expiresAt},${applyWorkspaceExplicitClip.toString()})`;
            const result = await Promise.race([
                contents.executeJavaScriptInIsolatedWorld(1012, [{ code }]),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })
            ]);
            if (!compatible())
                break;
            if (result?.status === "ready") {
                const fingerprint = JSON.stringify(result.items);
                stable = previous === fingerprint ? stable + 1 : 1;
                previous = fingerprint;
                if (stable >= 2)
                    return { outcome: "confirmed", catalogue: { kind: "plugins", title: "Plugins", items: result.items, partial: result.partial } };
            }
            else {
                stable = 0;
                previous = "";
                lastReason = result?.status === "waiting" || result?.status === "refused" ? result.reason : "plugins-workspace-receipt";
                if (result?.status === "refused")
                    return { outcome: "refused", reason: lastReason };
            }
        }
        catch {
            lastReason = "plugins-workspace-isolated-context";
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
        await new Promise(resolve => setTimeout(resolve, 140));
    }
    return { outcome: "uncertain", reason: lastReason };
}
