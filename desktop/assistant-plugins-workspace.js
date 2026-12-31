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
function pagePluginsWorkspace(query, expiresAt) {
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
    const visible = (node) => {
        if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],[data-state="closed"]'))
            return false;
        const rect = node.getBoundingClientRect(), style = getComputedStyle(node);
        return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility === "visible";
    };
    const shown = (scope, selector) => Array.from(scope.querySelectorAll(selector)).filter(visible);
    const display = (node, max) => clean(node.innerText || "", max);
    const outsideNav = (node) => !node.closest('nav,aside,[role="navigation"],[role="complementary"]');
    const headings = shown(document, "main h1,main [role=heading][aria-level='1'],[role=main] h1").filter(outsideNav);
    const ownerHeads = headings.filter(node => ["Plugins", "Eklentiler"].includes(display(node, 80)));
    if (ownerHeads.length !== 1 || headings.length !== 1)
        return wait("plugins-workspace-heading");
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
    const links = shown(owner, 'a[href^="/plugins/plugin_"],a[href^="https://chatgpt.com/plugins/plugin_"]').filter(outsideNav).filter(exactLink);
    if (!links.length)
        return wait("plugins-workspace-cards");
    if (links.length > 240)
        return refuse("plugins-workspace-budget");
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
            const groupHeads = shown(section, "h2");
            const categoryLinks = shown(section, 'a[href^="/plugins?category="],a[href^="https://chatgpt.com/plugins?category="]');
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
            group = display(groupHeads[0], 80);
            if (!group || display(valid[0], 80) !== group) {
                omitted++;
                continue;
            }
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
            const code = `(${pagePluginsWorkspace.toString()})(${JSON.stringify(query || "")},${expiresAt})`;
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
