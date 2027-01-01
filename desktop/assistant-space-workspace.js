import { BrowserWindow } from "electron";
import { createWorkspacePaintProof, applyWorkspaceExplicitClip } from "./assistant-workspace-paint.js";
function spaceCatalogue(expiresAt, paint, clip, ax) {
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
    if (ax && ax.grid !== grid)
        return { reason: "workspace-space-ax-grid" };
    const allLinks = [...grid.querySelectorAll('a[data-library-item-action]')];
    if (allLinks.length > 160)
        return { reason: "workspace-space-link-budget" };
    const paths = new Map();
    for (const link of allLinks) {
        if (Date.now() >= expiresAt)
            return { reason: "workspace-space-budget" };
        if (!(link instanceof HTMLAnchorElement))
            continue;
        const route = exactRoute(link);
        if (route)
            paths.set(route, (paths.get(route) ?? 0) + 1);
    }
    // A fallback title must be the exact leaf inside a visible, typed
    // canonical link's own visible name cell. Logical presentation only:
    // never permit hidden/inert, zero-opacity, filter or arbitrary clipping.
    // aria-hidden on a visually rendered presentation duplicate does not
    // mean CSS-hidden. Admit it only below the exact positive AX anchor;
    // never exempt hidden/inert/closed, or an aria-hidden link/row/ancestor.
    const passiveDuplicate = (n, title, link) => {
        if (n === title)
            return !n.matches('[tabindex],[contenteditable],[aria-controls],[aria-owns],[href],[target]') && (!n.hasAttribute("role") || ["none", "presentation"].includes(n.getAttribute("role") ?? ""));
        if (n === link || !link.contains(n) || !n.contains(title) || !/^(?:SPAN|DIV)$/u.test(n.tagName) || n.childElementCount !== 1 || n.querySelectorAll('[data-library-item-title]').length !== 1 || n.textContent !== title.textContent)
            return false;
        return !n.matches('[role],[tabindex],[contenteditable],[aria-label],[aria-labelledby],[aria-controls],[aria-owns],[href],[target],[data-state]') && !n.querySelector('a,button,input,select,textarea,iframe,[role="button"],[contenteditable],[tabindex]');
    };
    const logicalTitle = (title, link, name, row) => {
        if (!(title instanceof HTMLElement) || title.tagName !== "SPAN" || title.children.length || title.childNodes.length > 16 || !shown(name) || !shown(row) || title.closest('[hidden],[inert],[data-state="closed"]') || link.closest('[aria-hidden="true"]') || link.hasAttribute("aria-labelledby") || link.hasAttribute("title") || row.hasAttribute("aria-labelledby"))
            return "";
        const text = clean(title.textContent, 200);
        if (!text || clean(title.innerText, 200) !== text || title.hasAttribute("aria-labelledby") || title.hasAttribute("aria-label") && clean(title.getAttribute("aria-label"), 200) !== text || title.hasAttribute("title") && clean(title.getAttribute("title"), 200) !== text || link.hasAttribute("role") && link.getAttribute("role") !== "link" || ![3, 7, 9].includes(audit(title)))
            return "";
        if ([...title.childNodes].some(n => n.nodeType !== Node.TEXT_NODE && n.nodeType !== Node.COMMENT_NODE))
            return "";
        let depth = 0, mask = false, ariaDuplicate = false, alpha = 1;
        const bounds = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        for (let n = title; n && n !== row; n = n.parentElement) {
            if (++depth > 20 || Date.now() >= expiresAt)
                return "";
            const v = getComputedStyle(n), opacity = Number(v.opacity);
            alpha *= opacity;
            if (n.getAttribute("aria-hidden") === "true") {
                if (!passiveDuplicate(n, title, link))
                    return "";
                ariaDuplicate = true;
            }
            if (n.matches('[hidden],[inert],[data-state="closed"]') || v.display === "none" || v.visibility !== "visible" || v.contentVisibility === "hidden" || !Number.isFinite(alpha) || alpha < 0.05 || v.filter !== "none")
                return "";
            if (clip(n, v, bounds, expiresAt))
                return "";
            const noBox = v.display === "contents" || v.display === "inline" && /^(?:SPAN|B|I|EM|STRONG|SMALL|LABEL)$/u.test(n.tagName);
            if (n instanceof HTMLElement && !noBox) {
                const r = n.getBoundingClientRect(), x = r.left + n.clientLeft, y = r.top + n.clientTop;
                const contain = /(?:^|\s)(?:paint|strict|content)(?:\s|$)/u.test(v.contain) || v.contentVisibility === "auto";
                if (contain || ["hidden", "clip", "scroll", "auto"].includes(v.overflowX)) {
                    bounds.left = Math.max(bounds.left, x);
                    bounds.right = Math.min(bounds.right, x + n.clientWidth);
                }
                if (contain || ["hidden", "clip", "scroll", "auto"].includes(v.overflowY)) {
                    bounds.top = Math.max(bounds.top, y);
                    bounds.bottom = Math.min(bounds.bottom, y + n.clientHeight);
                }
            }
            if (bounds.right <= bounds.left || bounds.bottom <= bounds.top)
                return "";
            if (v.maskImage && v.maskImage !== "none")
                mask = true;
        }
        const tstyle = getComputedStyle(title);
        if (parseFloat(tstyle.fontSize) <= 0 || [tstyle.color, tstyle.webkitTextFillColor].some(v => v === "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/iu.test(v) || /\/\s*0(?:\.0+)?%?\s*\)$/u.test(v)))
            return "";
        const cell = name.getBoundingClientRect(), rr = row.getBoundingClientRect();
        const inside = (r) => r.width > 0 && r.height > 0 && r.left >= Math.max(cell.left, rr.left, bounds.left) - 1 && r.right <= Math.min(cell.right, rr.right, bounds.right) + 1 && r.top >= Math.max(cell.top, rr.top, bounds.top) - 1 && r.bottom <= Math.min(cell.bottom, rr.bottom, bounds.bottom) + 1;
        // A true boxless leaf can lack its own rect, but its direct text
        // must still have a positive range inside its verified visible cell.
        if (audit(title) === 3 && !ariaDuplicate)
            return "";
        if (!ariaDuplicate && !mask && tstyle.display !== "contents" && getComputedStyle(link).display !== "contents")
            return "";
        let glyphs = 0;
        for (const child of title.childNodes) {
            if (!child.textContent?.trim())
                continue;
            const range = document.createRange();
            range.selectNodeContents(child);
            const rects = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0);
            if (!rects.length || rects.length > 64 || rects.some(r => !inside(r)))
                return "";
            glyphs += rects.length;
        }
        return glyphs ? text : "";
    };
    const candidates = [], ready = [], titleAudit = new Map(), audit3 = [0, 0, 0, 0, 0, 0];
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
        if (shape.some((ok, index) => index !== 4 && !ok) || !(link instanceof HTMLAnchorElement) || !title)
            continue;
        linkOK++;
        const path = exactRoute(link);
        if (!path || paths.get(path) !== 1)
            continue;
        pathOK++;
        let label = shape[4] ? paintedLeaf(title, 200) : "";
        const accessible = clean(link.getAttribute('aria-label'), 210), rowLabel = clean(row.getAttribute('aria-label'), 210);
        if (!accessible || accessible !== rowLabel)
            continue;
        if (!label) {
            const code = audit(title);
            titleAudit.set(code, (titleAudit.get(code) ?? 0) + 1);
            if (code === 3) {
                const reasons = [!!title.closest("[hidden]"), !!title.closest("[inert]"), title.getAttribute("aria-hidden") === "true", !!title.parentElement?.closest('[aria-hidden="true"]') && !link.closest('[aria-hidden="true"]'), !!link.closest('[aria-hidden="true"]'), !!title.closest('[data-state="closed"]')];
                reasons.forEach((v, i) => { if (v)
                    audit3[i]++; });
            }
            const logical = logicalTitle(title, link, name, row);
            if (!logical || (path.startsWith('/space/page_') ? logical !== accessible : !accessible.startsWith(logical) || !/^\.[a-z0-9]{1,8}$/iu.test(accessible.slice(logical.length))))
                continue;
            if (ax) {
                const index = ax.links.indexOf(link);
                if (index < 0)
                    continue;
                if (!ax.names) {
                    ready.push(index);
                    continue;
                }
                if (ax.names[index] !== accessible)
                    continue;
                label = logical;
            }
            else {
                const index = allLinks.indexOf(link);
                if (index >= 0 && candidates.length < 24)
                    candidates.push(index);
                continue;
            }
        }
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
    if (ax && !ax.names)
        return { axReady: ready };
    if (!items.length || Date.now() >= expiresAt)
        return { ...(candidates.length && !ax ? { axCandidates: candidates } : {}), reason: titleAudit.get(3) ? "workspace-space-title3-" + audit3.join("-") : columnsOK && !linkOK ? "workspace-space-link-" + linkShape.join("-") : "workspace-space-item-proof-" + [rows.length, rowOK, columnsOK, linkOK, pathOK, labelOK, ...[0, 3, 4, 5, 7, 8, 9].map(code => titleAudit.get(code) ?? 0)].join("-") };
    // The visible Space catalogue is intrinsically a partial library view; no claim
    // that all Space documents are loaded, visible or accessible.
    return { catalogue: { kind: "space", title: "Space", items, partial: true } };
}
// Only this owned, hidden Space compositor may use fixed CDP methods.
// Stage exact candidate physical objects in an isolated execution context,
// re-prove visibility/ownership before requesting any AX name, then bind the
// same object references and matching AX names to a final DOM read.
async function readSpaceAxLinks(contents, current, indices, expiresAt) {
    const fail = (reason) => ({ reason: "workspace-space-ax-" + reason });
    const owner = BrowserWindow.fromWebContents(contents);
    if (!owner || owner.isDestroyed() || owner.isVisible() || !contents.isOffscreen() || contents.debugger.isAttached() || !current() || !indices.length || indices.length > 24 || new Set(indices).size !== indices.length || indices.some(i => !Number.isSafeInteger(i) || i < 0 || i >= 160))
        return fail("owner");
    let attached = false, timer;
    const alive = () => current() && Date.now() < expiresAt && !owner.isDestroyed() && !owner.isVisible() && contents.isOffscreen();
    const bounded = async (method, params = {}) => {
        if (!alive())
            throw new Error("stale");
        try {
            const v = await Promise.race([contents.debugger.sendCommand(method, params), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("deadline")), Math.max(1, expiresAt - Date.now())); })]);
            if (!alive())
                throw new Error("stale");
            return v;
        }
        finally {
            if (timer)
                clearTimeout(timer);
            timer = undefined;
        }
    };
    const nodeId = (v) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
    const query = async (parent, selector, maximum) => {
        const result = await bounded("DOM.querySelectorAll", { nodeId: parent, selector });
        return result.nodeIds && result.nodeIds.length <= maximum && result.nodeIds.every(nodeId) ? result.nodeIds : [];
    };
    try {
        contents.debugger.attach("1.3");
        attached = true;
        const doc = await bounded("DOM.getDocument", { depth: 0 });
        if (!nodeId(doc.root?.nodeId))
            return fail("document");
        const main = await query(doc.root.nodeId, 'main[data-app-shell-main-surface]', 1);
        if (main.length !== 1)
            return fail("main");
        const grids = await query(main[0], '[role="grid"]', 1);
        if (grids.length !== 1)
            return fail("grid");
        const anchors = await query(grids[0], 'a[data-library-item-action]', 160);
        if (indices.some(i => !anchors[i]))
            return fail("count");
        const tree = await bounded("Page.getFrameTree");
        const frame = tree.frameTree?.frame;
        if (!frame?.id || frame.url !== "https://chatgpt.com/space")
            return fail("frame");
        const world = await bounded("Page.createIsolatedWorld", { frameId: frame.id, worldName: "EL Space AX proof" });
        if (!nodeId(world.executionContextId))
            return fail("world");
        const resolve = async (nodeId) => {
            const r = await bounded("DOM.resolveNode", { nodeId, executionContextId: world.executionContextId, objectGroup: "EL Space AX proof" });
            return r.object?.objectId;
        };
        const gridObject = await resolve(grids[0]);
        if (!gridObject)
            return fail("grid-object");
        const links = [];
        for (const i of indices) {
            const object = await resolve(anchors[i]);
            if (!object)
                return fail("link-object");
            links.push(object);
        }
        const run = async (names) => {
            const result = await bounded("Runtime.callFunctionOn", { objectId: gridObject, functionDeclaration: `function(...links){return (${spaceCatalogue.toString()})(${expiresAt},${createWorkspacePaintProof.toString()},${applyWorkspaceExplicitClip.toString()},{grid:this,links${names ? ",names:" + JSON.stringify(names) : ""}})}`, arguments: links.map(objectId => ({ objectId })), returnByValue: true });
            return !result.exceptionDetails && result.result?.value ? result.result.value : fail("receipt");
        };
        const initial = await run();
        const admitted = initial.axReady;
        if (!admitted?.length || admitted.length > links.length || new Set(admitted).size !== admitted.length || admitted.some(i => !Number.isSafeInteger(i) || i < 0 || i >= links.length))
            return fail("preflight");
        const names = Array(links.length).fill("");
        for (const i of admitted) {
            // Re-prove physical ownership and visibility immediately before
            // reading the exact link node; never inspect the full AX tree.
            const fresh = await run();
            if (!fresh.axReady?.includes(i))
                continue;
            const ax = await bounded("Accessibility.getPartialAXTree", { objectId: links[i], fetchRelatives: false });
            const n = ax.nodes?.length === 1 ? ax.nodes[0] : undefined, name = n?.name?.value;
            if (n?.ignored !== false || !nodeId(n.backendDOMNodeId) || n.role?.value !== "link" || typeof name !== "string" || !name || name.length > 210 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name))
                continue;
            names[i] = name;
        }
        if (!names.some(Boolean))
            return fail("link-role");
        return await run(names);
    }
    catch {
        return fail("uncertain");
    }
    finally {
        if (timer)
            clearTimeout(timer);
        if (attached && !contents.isDestroyed() && contents.debugger.isAttached())
            try {
                contents.debugger.detach();
            }
            catch { }
    }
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
            let result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1014, [{ code: `(${spaceCatalogue.toString()})(${expiresAt},${createWorkspacePaintProof.toString()},${applyWorkspaceExplicitClip.toString()})` }]),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
            if (!compatible())
                break;
            if (!result?.catalogue && result?.axCandidates?.length)
                result = await readSpaceAxLinks(contents, compatible, result.axCandidates, Math.min(deadline, Date.now() + 2200));
            const catalogue = result?.catalogue;
            if (result?.reason && /^workspace-space-[a-z0-9-]{1,48}$/u.test(result.reason))
                lastReason = result.reason;
            if (!compatible())
                break;
            if (catalogue && compatible()) {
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
