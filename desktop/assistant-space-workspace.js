import { createWorkspacePaintProof } from "./assistant-workspace-paint.js";
// Only exact visible names and the existing provider file/page label.
// No preview/editor text, page content, identifiers, links, exports or clicks.
function spaceCatalogue(expiresAt, paint) {
    if (location.href !== "https://chatgpt.com/space" || Date.now() >= expiresAt || document.readyState === "loading")
        return null;
    const { shown, clean, paintedLeaf } = paint(expiresAt);
    const mains = [...document.querySelectorAll('main[data-app-shell-main-surface]')].filter(shown);
    if (mains.length !== 1 || [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[aria-modal="true"],dialog[open]')].some(shown))
        return null;
    const main = mains[0];
    // Preview cards may contain headings of their own. The only admitted page
    // heading is the visible Space heading outside the recommendation grid.
    const headingName = (node, exact) => node instanceof HTMLElement && shown(node) && clean(node.textContent, 80) === exact && clean(node.innerText, 80) === exact;
    const headings = [...main.querySelectorAll('h1')].filter(node => !node.closest('[role="grid"],[role="row"],a[href]') && headingName(node, "Space"));
    if (headings.length !== 1)
        return null;
    const tabs = [...main.querySelectorAll('[role="tablist"]')].filter(shown);
    const selected = tabs.length === 1 ? [...tabs[0].querySelectorAll('[role="tab"][aria-selected="true"]')].filter(shown) : [];
    if (selected.length !== 1 || !(selected[0] instanceof HTMLButtonElement) || selected[0].type !== "button" || selected[0].form)
        return null;
    const recommendation = clean(selected[0].textContent, 80);
    if (!["Önerilen", "Recommended"].includes(recommendation) || !headingName(selected[0], recommendation))
        return null;
    const grids = [...main.querySelectorAll('[role="grid"]')].filter(shown), grid = grids[0];
    const group = recommendation === "Önerilen" ? "Önerilen içerik" : "Recommended content";
    if (grids.length !== 1 || !grid || grid.getAttribute('aria-label') !== group || grid.getAttribute('aria-multiselectable') !== "true" || grid.getAttribute('tabindex') !== "-1")
        return null;
    const rows = [...grid.querySelectorAll('[role="row"]')];
    if (!rows.length || rows.length > 160)
        return null;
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
            return null;
        if (!(link instanceof HTMLAnchorElement))
            continue;
        const route = exactRoute(link);
        if (route)
            paths.set(route, (paths.get(route) ?? 0) + 1);
    }
    const items = [];
    for (const row of rows) {
        if (Date.now() >= expiresAt)
            return null;
        if (!shown(row) || row.closest('[role="grid"]') !== grid || row.getAttribute('aria-disabled') !== "false" || row.getAttribute('aria-selected') !== "false")
            continue;
        const cols = [...row.querySelectorAll('[data-library-column]')];
        if (cols.length !== 4 || cols.some((col, index) => col.getAttribute('role') !== "gridcell" || col.getAttribute('data-library-column') !== ['selection', 'name', 'shared', 'actions'][index] || col.closest('[role="row"]') !== row))
            continue;
        const name = cols[1], links = [...name.querySelectorAll('a[data-library-item-action]')], titles = [...name.querySelectorAll('span[data-library-item-title]')], link = links[0], title = titles[0];
        if (links.length !== 1 || row.querySelectorAll('a[data-library-item-action]').length !== 1 || titles.length !== 1 || row.querySelectorAll('[data-library-item-title]').length !== 1 || !(link instanceof HTMLAnchorElement) || !title || title.parentElement !== link || !shown(link) || link.hasAttribute('download') || link.hasAttribute('target'))
            continue;
        const path = exactRoute(link);
        if (!path || paths.get(path) !== 1)
            continue;
        const label = paintedLeaf(title, 200), accessible = clean(link.getAttribute('aria-label'), 210), rowLabel = clean(row.getAttribute('aria-label'), 210);
        if (!label || !accessible || accessible !== rowLabel)
            continue;
        if (path.startsWith('/space/page_')) {
            if (accessible !== label)
                continue;
            items.push({ title: label, group, status: recommendation === "Önerilen" ? "Sayfa" : "Page" });
        }
        else {
            if (!accessible.startsWith(label))
                continue;
            const suffix = accessible.slice(label.length);
            if (!/^\.[a-z0-9]{1,8}$/iu.test(suffix))
                continue;
            items.push({ title: label, group, status: (recommendation === "Önerilen" ? "Dosya" : "File") + " · " + suffix });
        }
        if (items.length >= 100)
            break;
    }
    if (!items.length || Date.now() >= expiresAt)
        return null;
    // Recommended content is intrinsically a partial library view; no claim
    // that all Space documents are loaded, visible or accessible.
    return { kind: "space", title: "Space", items, partial: true };
}
export async function readSpaceWorkspace(contents, stillSelected) {
    const deadline = Date.now() + 6000;
    const compatible = () => !contents.isDestroyed() && stillSelected() && contents.getURL() === "https://chatgpt.com/space" && Date.now() < deadline && !contents.isLoadingMainFrame();
    let fingerprint = "", stable = 0;
    while (Date.now() < deadline) {
        if (contents.isDestroyed() || !stillSelected() || contents.getURL() !== "https://chatgpt.com/space")
            return { outcome: "refused", reason: "workspace-owner-changed" };
        if (!compatible()) {
            await new Promise(resolve => setTimeout(resolve, 120));
            continue;
        }
        const expiresAt = Math.min(deadline, Date.now() + 1300);
        let timer;
        try {
            const catalogue = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1014, [{ code: `(${spaceCatalogue.toString()})(${expiresAt},${createWorkspacePaintProof.toString()})` }]),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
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
    return { outcome: "refused", reason: "workspace-catalogue-unverified" };
}
