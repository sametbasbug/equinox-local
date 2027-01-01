import { BrowserWindow } from "electron";
import { applyWorkspaceExplicitClip } from "./assistant-workspace-paint.js";
export const imagesWorkspaceUrl = "https://chatgpt.com/images/";
export function isImagesWorkspaceRoute(value) { return value === imagesWorkspaceUrl; }
function pageImagesWorkspace(open, expiresAt, explicitClip, ax) {
    const refuse = (reason) => ({ status: "refused", reason });
    const wait = (reason) => ({ status: "waiting", reason });
    if (location.href !== "https://chatgpt.com/images/" || Date.now() >= expiresAt)
        return refuse("images-workspace-route");
    if (document.readyState === "loading")
        return wait("images-workspace-loading");
    const clip = (v) => /^(?:hidden|clip|auto|scroll|overlay)$/u.test(v);
    const bounds = (e, failed) => {
        const no = (code) => { failed?.(code); return null; };
        if (!e.isConnected)
            return no(1);
        if (e.closest('[hidden],[inert],[aria-hidden="true"],[data-state="closed"]'))
            return no(3);
        let left = 0, top = 0, right = innerWidth, bottom = innerHeight, depth = 0, alpha = 1;
        for (let n = e; n; n = n.parentElement) {
            if (++depth > 80 || Date.now() >= expiresAt)
                return no(2);
            const s = getComputedStyle(n), opacity = Number(s.opacity);
            alpha *= opacity;
            if (s.display === "none" || s.visibility !== "visible" || s.contentVisibility === "hidden")
                return no(4);
            if (!Number.isFinite(opacity) || alpha < 0.05)
                return no(5);
            const clipBounds = { left, right, top, bottom }, clipCode = explicitClip(n, s, clipBounds, expiresAt);
            if (clipCode)
                return no(clipCode);
            ({ left, right, top, bottom } = clipBounds);
            if (s.filter !== "none")
                return no(71);
            // Only the physical, independently AX-verified tablist may use a
            // mask. No other element (including all gallery items) is exempt.
            if (s.maskImage && s.maskImage !== "none" && n !== ax?.group)
                return no(7);
            const noClipBox = s.display === "contents" || s.display === "inline" && /^(?:SPAN|B|I|EM|STRONG|SMALL|LABEL)$/u.test(n.tagName);
            const paint = /(?:^|\s)(?:paint|strict|content)(?:\s|$)/u.test(s.contain) || s.contentVisibility === "auto";
            if (n instanceof HTMLElement && !noClipBox && (n !== e || paint || clip(s.overflowX) || clip(s.overflowY))) {
                const r = n.getBoundingClientRect(), x = r.left + n.clientLeft, y = r.top + n.clientTop;
                if (paint || clip(s.overflowX)) {
                    left = Math.max(left, x);
                    right = Math.min(right, x + n.clientWidth);
                }
                if (paint || clip(s.overflowY)) {
                    top = Math.max(top, y);
                    bottom = Math.min(bottom, y + n.clientHeight);
                }
            }
            if (right <= left || bottom <= top)
                return no(8);
        }
        return { left, top, right, bottom };
    };
    const shown = (e) => { const b = bounds(e), r = e.getBoundingClientRect(); return !!b && r.width > 0 && r.height > 0 && Math.min(b.right, r.right) > Math.max(b.left, r.left) && Math.min(b.bottom, r.bottom) > Math.max(b.top, r.top); };
    const clean = (v, max) => { const s = (v ?? "").trim(); return s && s.length <= max && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s) ? s : ""; };
    const painted = (e, max) => {
        if (!(e instanceof HTMLElement) || !shown(e) || e.querySelectorAll("*").length > 12 || e.querySelector("a,button,input,select,textarea,[role=button],[aria-hidden=true],script,style,template,[contenteditable]"))
            return "";
        const value = clean(e.innerText, max), b = bounds(e), s = getComputedStyle(e);
        if (!value || !b || clean(e.textContent, max) !== value || parseFloat(s.fontSize) <= 0 || [s.color, s.webkitTextFillColor].some(v => v === "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/iu.test(v) || /\/\s*0(?:\.0+)?%?\s*\)$/u.test(v)))
            return "";
        const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        let glyphs = 0, scanned = 0;
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
            if (++scanned > 16 || Date.now() >= expiresAt)
                return "";
            if (!t.textContent?.trim())
                continue;
            const parent = t.parentElement, pb = parent && bounds(parent);
            if (!parent || !pb)
                return "";
            const ps = getComputedStyle(parent);
            if (parseFloat(ps.fontSize) <= 0 || [ps.color, ps.webkitTextFillColor].some(v => v === "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/iu.test(v) || /\/\s*0(?:\.0+)?%?\s*\)$/u.test(v)))
                return "";
            const range = document.createRange();
            range.selectNodeContents(t);
            const rs = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0);
            if (!rs.length || rs.some(r => r.left < pb.left - 1 || r.right > pb.right + 1 || r.top < pb.top - 1 || r.bottom > pb.bottom + 1))
                return "";
            glyphs += rs.length;
        }
        return glyphs ? value : "";
    };
    const activePopup = () => { const popups = document.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[aria-modal="true"]'); return popups.length > 80 || [...popups].some(n => n.matches('dialog[open]') || shown(n) || n.matches('[aria-modal="true"],[data-state="open"],[role="dialog"],[role="alertdialog"]') && !n.closest('[hidden],[inert],[data-state="closed"]') && n.getBoundingClientRect().width > 0 && n.getBoundingClientRect().height > 0 && getComputedStyle(n).display !== "none" && getComputedStyle(n).visibility === "visible"); };
    if (activePopup())
        return refuse("images-workspace-popup");
    const rawMains = [...document.querySelectorAll('main[data-app-shell-main-surface]')];
    if (rawMains.length > 8)
        return refuse("images-workspace-owner-budget");
    const mains = rawMains.filter(shown);
    if (mains.length !== 1) {
        let code = 0;
        if (rawMains.length === 1) {
            const b = bounds(rawMains[0], v => { code = v; });
            if (b)
                code = 9;
        }
        return wait("images-workspace-owner-" + [rawMains.length, mains.length, code].join("-"));
    }
    const main = mains[0];
    const headings = [...main.querySelectorAll('h1')].filter(shown), title = headings.length === 1 ? painted(headings[0], 100) : "", tr = title === "Görselleştirme";
    if (!tr && title !== "Images") {
        const first = headings.length === 1 ? headings[0] : undefined;
        return wait("images-workspace-heading-" + [Math.min(9, headings.length), first && ["Görselleştirme", "Images"].includes(clean(first.textContent, 100)) ? 1 : 0, first instanceof HTMLElement && ["Görselleştirme", "Images"].includes(clean(first.innerText, 100)) ? 1 : 0].join("-"));
    }
    const rawGroups = [...main.querySelectorAll('[role="tablist"]')], tablist = rawGroups[0];
    if (rawGroups.length !== 1 || !tablist || !tablist.isConnected || tablist.closest('[hidden],[inert],[aria-hidden="true"],[data-state="closed"]'))
        return wait("images-workspace-tabs-" + [Math.min(999, rawGroups.length), 0].join("-"));
    // An accessibility tablist can be a boxless display:contents wrapper.
    // Its exact two individually painted children and reciprocal selected
    // panel below prove the group; do not require its own viewport rectangle.
    // No hidden/inert/zero-opacity ancestor or clipping guard is relaxed.
    if (ax && (ax.main !== main || ax.group !== tablist || !tablist.isConnected || getComputedStyle(tablist).filter !== "none" || getComputedStyle(tablist).maskImage === "none"))
        return refuse("images-workspace-ax-group");
    let groupCode = 0;
    const groupBounds = bounds(tablist, v => { groupCode = v; });
    if (!groupBounds)
        return wait("images-workspace-tab-group-" + groupCode);
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    if (tabs.length !== 2 || tabs.some(t => !(t instanceof HTMLButtonElement) || t.type !== "button" || t.form || t.disabled || t.getAttribute("aria-disabled") === "true" || !shown(t) || t.closest('[role="tablist"]') !== tablist || t.querySelector('a,button,input,select,textarea,[role="button"],[href],[contenteditable],[tabindex]') || t.getAttribute('aria-labelledby')))
        return refuse("images-workspace-tab-proof-" + [Math.min(999, tabs.length), Math.min(999, tabs.filter(shown).length)].join("-"));
    const panelNodes = [...main.querySelectorAll('[role="tabpanel"]')].filter(shown), panel = panelNodes[0];
    const owns = (tab) => panelNodes.length === 1 && panel && !tablist.contains(panel) && tab.id && document.querySelectorAll('[id]').length <= 5000 && [...document.querySelectorAll('[id]')].filter(e => e.id === tab.id).length === 1 && panel.getAttribute('aria-labelledby') === tab.id && tab.getAttribute('aria-controls') === panel.id && panel.id && [...document.querySelectorAll('[id]')].filter(e => e.id === panel.id).length === 1;
    // Unknown names are never action choices. Diagnostic labels require the
    // same physical positive AX tab objects and visible literal text, an exact
    // selected reciprocal panel, no contradictory names, and a short
    // letters-only public navigation shape. No IDs or gallery titles are read.
    if (ax?.diagnostic) {
        const selectedTabs = tabs.filter(t => t.getAttribute("aria-selected") === "true");
        if (tabs.some((t, i) => t !== ax.tabs[i] || !["true", "false"].includes(t.getAttribute("aria-selected") ?? "") || ax.selected[i] !== null && String(ax.selected[i]) !== t.getAttribute("aria-selected")) || selectedTabs.length !== 1 || !owns(selectedTabs[0]))
            return wait(ax.diagnostic + "-owner");
        const labels = tabs.map((t, i) => {
            const visible = painted(t, 40), name = ax.names[i] ?? "", aria = t.getAttribute("aria-label"), title = t.getAttribute("title");
            return visible === name && /^[\p{L}\p{M}]+(?: [\p{L}\p{M}]+){0,4}$/u.test(name) && (!aria || clean(aria, 40) === name) && (!title || clean(title, 40) === name) ? name : "";
        });
        return { status: "waiting", reason: ax.diagnostic, ...(labels.every(Boolean) && new Set(labels).size === 2 ? { observedTabLabels: labels } : {}) };
    }
    const exactTab = (t, names) => { const name = painted(t, 60), aria = t.getAttribute("aria-label"), title = t.getAttribute("title"); return names.includes(name) && (!aria || clean(aria, 60) === name) && (!title || clean(title, 60) === name); };
    // Independent bilingual labels, not guessed locale from the heading or
    // an unrelated tablist aria-label. Physical reciprocal panel proof
    // below remains mandatory before the single personal-gallery click.
    const explores = tabs.filter(t => exactTab(t, ["Keşfet", "Explore", "Discover"])), personal = tabs.filter(t => exactTab(t, ["Görsellerin", "Your images", "Yours"]));
    const explore = explores[0], yours = personal[0];
    if (ax && (tabs.some((t, i) => t !== ax.tabs[i] || painted(t, 60) !== ax.names[i] || t.getAttribute("aria-selected") !== String(ax.selected[i])) || ax.selected.filter(Boolean).length !== 1))
        return refuse("images-workspace-ax-stale");
    if (explores.length !== 1 || personal.length !== 1 || !explore || !yours || explore === yours)
        return wait("images-workspace-tab-label-" + [explores.length, personal.length].join("-"));
    if (explore.getAttribute('aria-selected') === 'true' && yours.getAttribute('aria-selected') === 'false') {
        if (!owns(explore))
            return wait("images-workspace-explore-owner");
        if (!open)
            return wait("images-workspace-personal-tab");
        if (Date.now() >= expiresAt || activePopup() || location.href !== "https://chatgpt.com/images/" || !shown(yours) || !yours.isConnected || !owns(explore))
            return refuse("images-workspace-tab-stale");
        yours.click();
        return { status: "opened", reason: "images-workspace-personal-opening" };
    }
    if (yours.getAttribute('aria-selected') !== 'true' || explore.getAttribute('aria-selected') !== 'false' || !owns(yours) || !panel || panel.getAttribute('aria-busy') !== 'false')
        return wait("images-workspace-personal-owner");
    const raw = [...panel.querySelectorAll('button[data-image-preview-tile]')];
    if (raw.length > 160)
        return refuse("images-workspace-budget");
    // No unobserved blank-state wording is guessed. A missing grid is not
    // positive evidence of no images (lazy hydration can briefly be empty).
    if (!raw.length)
        return wait("images-workspace-tiles");
    const items = [];
    for (const t of raw) {
        if (Date.now() >= expiresAt)
            return refuse("images-workspace-expired");
        if (!(t instanceof HTMLButtonElement) || t.type !== "button" || t.form || t.disabled || t.getAttribute('aria-disabled') === 'true' || !shown(t) || !t.parentElement?.classList.contains('group/yours-image') || t.parentElement.querySelectorAll('button[data-image-preview-tile]').length !== 1 || t.closest('[role="tabpanel"]') !== panel || t.querySelector('a,button,input,select,textarea,[role="button"]'))
            continue;
        const images = t.querySelectorAll('img'), img = images[0], frame = t.children[0];
        if (images.length !== 1 || !(img instanceof HTMLImageElement) || !frame || frame.tagName !== 'SPAN' || !frame.contains(img) || !shown(img) || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0 || img.alt !== "")
            continue;
        // The visible button's actual accessible name is the gallery title;
        // there is no visible caption. Do not read hidden sr-only descriptions
        // or any image source attributes. Contradictory labels are refused.
        const label = clean(t.getAttribute('aria-label'), 200);
        if (!label || t.hasAttribute('aria-labelledby') || t.hasAttribute('title'))
            continue;
        items.push({ title: label });
    }
    if (activePopup() || location.href !== "https://chatgpt.com/images/" || Date.now() >= expiresAt)
        return refuse("images-workspace-owner-changed");
    if (!items.length)
        return wait("images-workspace-image-proof");
    // Pagination is unverified; report only loaded visible tiles.
    return { status: "ready", title: painted(yours, 60), items, partial: true };
}
// CDP is restricted to the one-shot, hidden, compositor-owned Images
// BrowserWindow. No generic debugger operation or arbitrary selectors are
// exposed to the renderer. Resolve the same physical nodes into an isolated
// execution context, so a replacement with the same IDs cannot reuse proof.
async function readImagesAxTabs(contents, current, open, expiresAt) {
    const failed = (reason) => ({ status: "waiting", reason: "images-workspace-ax-" + reason });
    const owner = BrowserWindow.fromWebContents(contents);
    if (!owner || owner.isDestroyed() || owner.isVisible() || !contents.isOffscreen() || contents.debugger.isAttached() || !current())
        return failed("owner");
    let attached = false, timer;
    const alive = () => current() && Date.now() < expiresAt && !owner.isDestroyed() && !owner.isVisible() && contents.isOffscreen() && !contents.isLoadingMainFrame();
    const bounded = async (method, params = {}) => {
        if (!alive())
            throw new Error("stale");
        try {
            const result = await Promise.race([contents.debugger.sendCommand(method, params), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("deadline")), Math.max(1, expiresAt - Date.now())); })]);
            if (!alive())
                throw new Error("stale");
            return result;
        }
        finally {
            if (timer)
                clearTimeout(timer);
            timer = undefined;
        }
    };
    const nodeId = (v) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
    const query = async (parent, selector, count) => {
        const r = await bounded("DOM.querySelectorAll", { nodeId: parent, selector });
        return r.nodeIds?.length === count && r.nodeIds.every(nodeId) ? r.nodeIds : [];
    };
    // Bitmask: missing/multiple=1, ignored=2, backend=4, role=8,
    // missing/unsafe name=16, non-allowlisted name=32, selected count=64,
    // selected value type=128, disabled count/value=256/512.
    async function inspectAx(id, role) {
        const result = await bounded("Accessibility.getPartialAXTree", { nodeId: id, fetchRelatives: false });
        const n = result.nodes?.length === 1 ? result.nodes[0] : undefined;
        if (!n)
            return { code: 1 };
        const code = (n.ignored === false ? 0 : 2) | (nodeId(n.backendDOMNodeId) ? 0 : 4) | (n.role?.value === role ? 0 : 8);
        return { node: n, code };
    }
    try {
        contents.debugger.attach("1.3");
        attached = true;
        const d = await bounded("DOM.getDocument", { depth: 0 });
        if (!nodeId(d.root?.nodeId))
            return failed("document");
        const main = await query(d.root.nodeId, "main[data-app-shell-main-surface]", 1);
        if (!main[0])
            return failed("main");
        const group = await query(main[0], '[role="tablist"]', 1);
        if (!group[0])
            return failed("group");
        const tabs = await query(group[0], '[role="tab"]', 2);
        if (tabs.length !== 2)
            return failed("count");
        const groupProof = await inspectAx(group[0], "tablist"), groupAx = groupProof.node;
        if (groupProof.code || !groupAx)
            return failed("group-role-" + groupProof.code);
        const names = [], selected = [], backend = [groupAx.backendDOMNodeId], codes = [];
        let physical = true;
        for (const id of tabs) {
            const proof = await inspectAx(id, "tab"), ax = proof.node, name = ax?.name?.value;
            const state = ax?.properties?.filter(p => p.name === "selected") ?? [], disabled = ax?.properties?.filter(p => p.name === "disabled") ?? [];
            const safeName = typeof name === "string" && name.length <= 40 && /^[\p{L}\p{M}]+(?: [\p{L}\p{M}]+){0,4}$/u.test(name) ? name : "";
            const selectedValue = state.length === 1 && typeof state[0]?.value?.value === "boolean" ? state[0].value.value : null;
            const code = proof.code | (!safeName ? 16 : !["Explore", "Keşfet", "Discover", "Your images", "Görsellerin", "Yours"].includes(safeName) ? 32 : 0) | (state.length !== 1 ? 64 : 0) | (state.length === 1 && selectedValue === null ? 128 : 0) | (disabled.length > 1 ? 256 : 0) | (disabled.some(p => p.value?.value !== false) ? 512 : 0);
            codes.push(code);
            if (proof.code || !ax) {
                physical = false;
                continue;
            }
            names.push(safeName);
            selected.push(selectedValue);
            backend.push(ax.backendDOMNodeId);
        }
        const diagnostic = codes.some(Boolean) ? "images-workspace-ax-tab-role-" + codes.join("-") : "";
        if (!physical || new Set(backend).size !== 3)
            return failed("tab-role-" + codes.join("-"));
        const pair = selected.filter(Boolean).length === 1 && names.filter(n => ["Explore", "Keşfet", "Discover"].includes(n)).length === 1 && names.filter(n => ["Your images", "Görsellerin", "Yours"].includes(n)).length === 1;
        const diagnosticReason = diagnostic || (!pair ? "images-workspace-ax-tab-pair" : "");
        const tree = await bounded("Page.getFrameTree");
        const frame = tree.frameTree?.frame;
        if (!frame?.id || frame.url !== imagesWorkspaceUrl)
            return failed("frame");
        const context = await bounded("Page.createIsolatedWorld", { frameId: frame.id, worldName: "EL Images AX proof" });
        if (!nodeId(context.executionContextId))
            return failed("world");
        const resolve = async (params) => {
            const r = await bounded("DOM.resolveNode", { ...params, executionContextId: context.executionContextId, objectGroup: "EL Images AX proof" });
            return r.object?.objectId;
        };
        const mainObject = await resolve({ nodeId: main[0] });
        const objects = [];
        for (const backendNodeId of backend) {
            const object = await resolve({ backendNodeId });
            if (!object)
                return failed("nodes");
            objects.push(object);
        }
        if (!mainObject || objects.some(o => !o) || !alive())
            return failed("nodes");
        const result = await bounded("Runtime.callFunctionOn", { objectId: mainObject, functionDeclaration: `function(group,a,b){return (${pageImagesWorkspace.toString()})(${open && !diagnosticReason},${expiresAt},${applyWorkspaceExplicitClip.toString()},{main:this,group,tabs:[a,b],names:${JSON.stringify(names)},selected:${JSON.stringify(selected)},diagnostic:${JSON.stringify(diagnosticReason)}})}`, arguments: objects.map(objectId => ({ objectId })), returnByValue: true });
        if (result.exceptionDetails || !result.result?.value)
            return failed("receipt");
        const value = result.result.value;
        if (diagnosticReason && value.status !== "ready" && !value.reason.startsWith(diagnosticReason))
            return { status: "waiting", reason: diagnosticReason + "-dom" };
        return value;
    }
    catch {
        return { status: "refused", reason: "images-workspace-ax-uncertain" };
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
export async function readImagesWorkspace(contents, stillSelected) {
    const deadline = Date.now() + 6000;
    let dispatched = false, previous = "", stable = 0, lastReason = "images-workspace-loading";
    let observedTabLabels;
    const current = () => !contents.isDestroyed() && stillSelected() && isImagesWorkspaceRoute(contents.getURL()) && Date.now() < deadline;
    while (current()) {
        if (contents.isLoadingMainFrame()) {
            await new Promise(r => setTimeout(r, 120));
            continue;
        }
        const expiresAt = Math.min(deadline, Date.now() + 1300);
        let timer;
        try {
            let result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1015, [{ code: `(${pageImagesWorkspace.toString()})(${!dispatched},${expiresAt},${applyWorkspaceExplicitClip.toString()})` }]), new Promise(r => { timer = setTimeout(() => r(null), Math.max(1, expiresAt - Date.now())); })]);
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
            if (!current())
                break;
            if (result?.status === "waiting" && result.reason === "images-workspace-tab-group-7") {
                result = await readImagesAxTabs(contents, current, !dispatched, Math.min(deadline, Date.now() + 1300));
                if (!current())
                    break;
            }
            // A timed-out isolated execution may already have clicked the tab;
            // no automatic replay of that read-only navigation is permitted.
            if (!result) {
                observedTabLabels = undefined;
                dispatched = true;
                lastReason = "images-workspace-receipt";
                stable = 0;
                previous = "";
            }
            else if (result.status === "opened") {
                observedTabLabels = undefined;
                dispatched = true;
                lastReason = result.reason;
                stable = 0;
                previous = "";
            }
            else if (result.status === "refused")
                return { outcome: "refused", reason: result.reason, ...(result.observedTabLabels ? { observedTabLabels: result.observedTabLabels } : {}) };
            else if (result.status === "ready" && Date.now() < deadline) {
                const fingerprint = JSON.stringify(result.items);
                stable = previous === fingerprint ? stable + 1 : 1;
                previous = fingerprint;
                if (stable >= 2)
                    return { outcome: "confirmed", catalogue: { kind: "images", title: result.title, items: result.items, partial: result.partial } };
            }
            else {
                stable = 0;
                previous = "";
                if (result.status === "waiting") {
                    lastReason = result.reason;
                    observedTabLabels = result.observedTabLabels;
                }
            }
        }
        catch {
            observedTabLabels = undefined;
            dispatched = true;
            lastReason = "images-workspace-isolated-context";
            stable = 0;
            previous = "";
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
        await new Promise(r => setTimeout(r, 150));
    }
    return { outcome: "uncertain", reason: lastReason, ...(observedTabLabels ? { observedTabLabels } : {}) };
}
