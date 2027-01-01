import { createWorkspacePaintProof, applyWorkspaceExplicitClip } from "./assistant-workspace-paint.js";
// Only exact visible names and the existing provider file/page label.
// No preview/editor text, page content, identifiers, links, exports or clicks.
function spaceCatalogue(expiresAt, paint, clip) {
    if (location.href !== "https://chatgpt.com/space" || Date.now() >= expiresAt || document.readyState === "loading")
        return { reason: "workspace-space-route" };
    const { shown, clean, paintedLeaf, audit, activePopup } = paint(expiresAt, clip);
    const rawMains = [...document.querySelectorAll('main[data-app-shell-main-surface]')];
    if (rawMains.length > 8)
        return { reason: "workspace-space-owner-budget" };
    const mains = rawMains.filter(shown);
    if (mains.length !== 1)
        return { reason: "workspace-space-owner-" + [rawMains.length, mains.length, rawMains.length === 1 ? audit(rawMains[0]) : 0].join("-") };
    if (activePopup())
        return { reason: "workspace-space-popup" };
    const main = mains[0];
    // Preview cards may contain headings of their own. The only admitted page
    // heading is the visible Space heading outside the recommendation grid.
    const headingName = (node, exact) => node instanceof HTMLElement && shown(node) && clean(node.textContent, 80) === exact && clean(node.innerText, 80) === exact;
    const headings = [...main.querySelectorAll('h1')].filter(node => !node.closest('[role="grid"],[role="row"],a[href]') && headingName(node, "Space"));
    if (headings.length !== 1) {
        const candidates = [...main.querySelectorAll('h1')].filter(node => !node.closest('[role="grid"],[role="row"],a[href]'));
        return { reason: "workspace-space-heading-" + [Math.min(999, candidates.length), Math.min(999, candidates.filter(shown).length), Math.min(999, candidates.filter(n => clean(n.textContent, 80) === "Space").length), candidates.length === 1 ? audit(candidates[0]) : 0].join("-") };
    }
    const tabs = [...main.querySelectorAll('[role="tablist"]')].filter(shown);
    const selected = tabs.length === 1 ? [...tabs[0].querySelectorAll('[role="tab"][aria-selected="true"]')] : [];
    if (selected.length !== 1 || !(selected[0] instanceof HTMLButtonElement) || selected[0].type !== "button" || selected[0].form || !shown(selected[0]) || selected[0].closest('[role="tablist"]') !== tabs[0])
        return { reason: "workspace-space-tab-" + [Math.min(999, tabs.length), Math.min(999, selected.length), selected[0] && shown(selected[0]) ? 1 : 0].join("-") };
    const tab = selected[0], recommendation = clean(tab.innerText, 80), grids = [...main.querySelectorAll('[role="grid"]')].filter(shown), grid = grids[0];
    const gridLabel = clean(grid?.getAttribute('aria-label'), 100);
    if (grids.length !== 1 || !grid || !gridLabel || grid.hasAttribute('aria-labelledby') || grid.getAttribute('aria-multiselectable') !== "true" || grid.getAttribute('tabindex') !== "-1" || grid.closest('[role="tablist"]'))
        return { reason: "workspace-space-grid-" + [Math.min(999, grids.length), gridLabel ? 1 : 0, grid?.getAttribute('aria-multiselectable') === "true" ? 1 : 0, grid?.getAttribute('tabindex') === "-1" ? 1 : 0].join("-") };
    // If the selected tab supplies a reciprocal panel reference, it must
    // own this exact grid. Older actual Space surfaces expose the unique
    // grid directly under main without a tabpanel; neither path is clicked.
    const controls = tab.getAttribute("aria-controls"), panel = grid.closest('[role="tabpanel"]');
    if (controls !== null) {
        const refs = controls && !/\s/u.test(controls) ? document.querySelectorAll('#' + CSS.escape(controls)) : [];
        const owner = refs.length === 1 ? refs[0] : undefined;
        if (!owner || !main.contains(owner) || owner !== grid && owner !== panel || owner !== grid && (!tab.id || owner.getAttribute('aria-labelledby') !== tab.id || document.querySelectorAll('#' + CSS.escape(tab.id)).length !== 1))
            return { reason: "workspace-space-panel-owner" };
    }
    else if (panel && panel.getAttribute("aria-labelledby") && (!tab.id || panel.getAttribute("aria-labelledby") !== tab.id || document.querySelectorAll('#' + CSS.escape(tab.id)).length !== 1))
        return { reason: "workspace-space-panel-owner" };
    const knownTR = recommendation === "Önerilen" && gridLabel === "Önerilen içerik", knownEN = recommendation === "Recommended" && gridLabel === "Recommended content";
    const group = knownTR || knownEN ? gridLabel : undefined;
    const rows = [...grid.querySelectorAll('[role="row"]')];
    if (!rows.length || rows.length > 160)
        return { reason: "workspace-space-rows" };
    const exactRoute = (link) => {
        try {
            const u = new URL(link.href);
            return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash && /^\/space\/(?:page_[a-f0-9]{32}|file\/libfile_[a-f0-9]{32})$/u.test(u.pathname) ? u.pathname : null;
        }
        catch {
            return null;
        }
    };
    const paths = new Map();
    for (const link of grid.querySelectorAll('a[data-library-item-action]')) {
        if (Date.now() >= expiresAt)
            return { reason: "workspace-space-budget" };
        if (!(link instanceof HTMLAnchorElement))
            continue;
        const route = exactRoute(link);
        if (route)
            paths.set(route, (paths.get(route) ?? 0) + 1);
    }
    const items = [];
    let rowOK = 0, columnsOK = 0, linkOK = 0, pathOK = 0, labelOK = 0;
    const linkShape = [0, 0, 0, 0, 0, 0, 0];
    for (const row of rows) {
        if (Date.now() >= expiresAt)
            return { reason: "workspace-space-budget" };
        if (!shown(row) || row.closest('[role="grid"]') !== grid || row.getAttribute('aria-disabled') !== "false" || row.getAttribute('aria-selected') !== "false")
            continue;
        rowOK++;
        const cols = [...row.querySelectorAll('[data-library-column]')];
        if (cols.length !== 4 || cols.some((col, index) => col.getAttribute('role') !== "gridcell" || col.getAttribute('data-library-column') !== ['selection', 'name', 'shared', 'actions'][index] || col.closest('[role="row"]') !== row))
            continue;
        columnsOK++;
        const name = cols[1], links = [...name.querySelectorAll('a[data-library-item-action]')], titles = [...name.querySelectorAll('span[data-library-item-title]')], link = links[0], title = titles[0];
        // The visible title may sit inside an inline presentation wrapper.
        // The exact typed anchor must still uniquely own it and the row.
        // The link itself can be boxless; the admitted visible object is its
        // exact painted title, not an interaction with the anchor's rectangle.
        // A hidden/clip/opacity ancestor still defeats the title's full proof.
        const shape = [links.length === 1 && row.querySelectorAll('a[data-library-item-action]').length === 1, titles.length === 1 && row.querySelectorAll('[data-library-item-title]').length === 1, link instanceof HTMLAnchorElement, Boolean(link && title && link.contains(title) && title.closest('a') === link), Boolean(title && shown(title)), Boolean(link && !link.hasAttribute('download') && !link.hasAttribute('target')), Boolean(link && !link.querySelector('a,button,input,textarea,select,[role="button"],[contenteditable],iframe'))];
        shape.forEach((ok, index) => { if (ok)
            linkShape[index]++; });
        if (shape.some(ok => !ok) || !(link instanceof HTMLAnchorElement) || !title)
            continue;
        linkOK++;
        const path = exactRoute(link);
        if (!path || paths.get(path) !== 1)
            continue;
        pathOK++;
        const label = paintedLeaf(title, 200), accessible = clean(link.getAttribute('aria-label'), 210), rowLabel = clean(row.getAttribute('aria-label'), 210);
        if (!label || !accessible || accessible !== rowLabel)
            continue;
        labelOK++;
        if (path.startsWith('/space/page_')) {
            if (accessible !== label)
                continue;
            items.push({ title: label, ...(group ? { group } : {}), status: knownTR ? "Sayfa" : "Page" });
        }
        else {
            if (!accessible.startsWith(label))
                continue;
            const suffix = accessible.slice(label.length);
            if (!/^\.[a-z0-9]{1,8}$/iu.test(suffix))
                continue;
            items.push({ title: label, ...(group ? { group } : {}), status: (knownTR ? "Dosya" : "File") + " · " + suffix });
        }
        if (items.length >= 100)
            break;
    }
    if (!items.length || Date.now() >= expiresAt)
        return { reason: columnsOK && !linkOK ? "workspace-space-link-" + linkShape.join("-") : "workspace-space-item-proof-" + [rows.length, rowOK, columnsOK, linkOK, pathOK, labelOK].join("-") };
    // The visible Space catalogue is intrinsically a partial library view; no claim
    // that all Space documents are loaded, visible or accessible.
    return { catalogue: { kind: "space", title: "Space", items, partial: true } };
}
export async function readSpaceWorkspace(contents, stillSelected) {
    const deadline = Date.now() + 7000;
    const compatible = () => !contents.isDestroyed() && stillSelected() && contents.getURL() === "https://chatgpt.com/space" && Date.now() < deadline && !contents.isLoadingMainFrame();
    let fingerprint = "", stable = 0, lastReason = "workspace-space-unverified";
    while (Date.now() < deadline) {
        if (contents.isDestroyed() || !stillSelected() || contents.getURL() !== "https://chatgpt.com/space")
            return { outcome: "refused", reason: "workspace-owner-changed" };
        if (!compatible()) {
            await new Promise(resolve => setTimeout(resolve, 120));
            continue;
        }
        const expiresAt = Math.min(deadline, Date.now() + 2200);
        let timer;
        try {
            const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1014, [{ code: `(${spaceCatalogue.toString()})(${expiresAt},${createWorkspacePaintProof.toString()},${applyWorkspaceExplicitClip.toString()})` }]),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
            const catalogue = result?.catalogue;
            if (result?.reason && /^workspace-space-[a-z0-9-]{1,48}$/u.test(result.reason))
                lastReason = result.reason;
            if (!compatible())
                break;
            if (catalogue && Date.now() < expiresAt) {
                const current = JSON.stringify(catalogue);
                stable = fingerprint === current ? stable + 1 : 1;
                fingerprint = current;
                if (stable >= 2)
                    return { outcome: "confirmed", catalogue };
            }
            else {
                stable = 0;
                fingerprint = "";
            }
        }
        catch {
            stable = 0;
            fingerprint = "";
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
        await new Promise(resolve => setTimeout(resolve, 180));
    }
    return { outcome: "refused", reason: lastReason };
}
