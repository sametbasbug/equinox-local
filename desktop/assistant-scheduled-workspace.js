import { createWorkspacePaintProof, applyWorkspaceExplicitClip } from "./assistant-workspace-paint.js";
// A read-only, bounded projection from the genuine Scheduled table. No
// provider click, form, task detail prompt, internal state, or arbitrary JS.
// An optional scan only scrolls a positively owned, offscreen table.
function scheduledCatalogue(expiresAt, paint, clip, scan) {
    if (location.href !== "https://chatgpt.com/scheduled" || Date.now() >= expiresAt || document.readyState === "loading")
        return { reason: "workspace-scheduled-route" };
    const { shown, clean, paintedLeaf, audit, activePopup } = paint(expiresAt, clip);
    const rawMains = [...document.querySelectorAll('main[data-app-shell-main-surface]')];
    if (rawMains.length > 8)
        return { reason: "workspace-scheduled-owner-budget" };
    const mains = rawMains.filter(shown);
    if (mains.length !== 1)
        return { reason: "workspace-scheduled-owner-" + [rawMains.length, mains.length, rawMains.length === 1 ? audit(rawMains[0]) : 0].join("-") };
    if (activePopup())
        return { reason: "workspace-scheduled-popup" };
    const main = mains[0], rawHeadings = [...main.querySelectorAll('h1')], headings = rawHeadings.filter(shown);
    if (rawHeadings.length > 16)
        return { reason: "workspace-scheduled-heading-budget" };
    if (headings.length !== 1)
        return { reason: "workspace-scheduled-heading-" + [rawHeadings.length, headings.length, rawHeadings.length === 1 ? audit(rawHeadings[0]) : 0].join("-") };
    const title = paintedLeaf(headings[0], 100), turkish = title === "Zamanlananlar";
    if (!turkish && title !== "Scheduled") {
        const h = headings[0];
        return { reason: "workspace-scheduled-heading-paint-" + [h.children.length ? 1 : 0, ["Scheduled", "Zamanlananlar"].includes(clean(h.textContent, 100)) ? 1 : 0, h instanceof HTMLElement && ["Scheduled", "Zamanlananlar"].includes(clean(h.innerText, 100)) ? 1 : 0].join("-") };
    }
    const tables = [...main.querySelectorAll('[role="table"]')].filter(shown);
    if (tables.length !== 1)
        return { reason: "workspace-scheduled-table" };
    const table = tables[0];
    if (!["Zamanlanmış görevler", "Scheduled tasks"].includes(table.getAttribute('aria-label') ?? ""))
        return { reason: "workspace-scheduled-table-label" };
    const headers = [...table.querySelectorAll('[role="columnheader"]')];
    // This is a read-only catalogue. Exact table identity, three distinct
    // owned visible headers and the already verified row shape establish
    // columns without coupling the projection to mutable locale wording.
    const headerRows = new Set(headers.map(e => e.closest('[role="row"]')));
    const header = headers[0]?.closest('[role="row"]');
    const names = headers.map(e => e instanceof HTMLElement ? clean(e.innerText, 100) : "");
    const world = window;
    const stored = world.__equinoxScheduledScan;
    // After an owned scroll, the initial column header can leave the
    // viewport. Retain only its physical nodes and exact previously
    // observed names, never accept a newly hidden/replaced header.
    const retainedHeader = Boolean(scan && stored?.nonce === scan.nonce && stored.table === table && stored.headers.length === headers.length && stored.headers.every((e, i) => e === headers[i] && stored.headerNames[i] === names[i]));
    const declared = headers.map(e => clean(e.getAttribute("aria-label"), 100));
    const distinct = names.length === 3 && names.every(Boolean) && new Set(names).size === 3;
    if (headers.length !== 3 || headerRows.size !== 1 || !header || header.closest('[role="table"]') !== table ||
        headers.some(e => e.closest('[role="table"]') !== table || !retainedHeader && !shown(e) || e.querySelector('[role="columnheader"],[role="row"],[role="table"]')) ||
        !distinct || declared.some((v, i) => v && v !== names[i]))
        return { reason: "workspace-scheduled-columns-" + [Math.min(999, headers.length), Math.min(999, headers.filter(shown).length), Math.min(999, headerRows.size), names.every(Boolean) ? 1 : 0, distinct ? 1 : 0, header?.closest('[role="table"]') === table ? 1 : 0].join("-") };
    const allRows = [...table.querySelectorAll('[role="row"]')].filter(e => e !== header);
    if (allRows.length > 1000)
        return { reason: "workspace-scheduled-rows-budget" };
    const rows = allRows.filter(shown);
    // An empty table alone cannot prove zero tasks: hydration/filters may hide rows.
    if (!rows.length)
        return { reason: "workspace-scheduled-visible-rows" };
    const items = [];
    const records = [];
    let shapeOK = 0, controlsOK = 0, textOK = 0;
    let partial = rows.length > 100 || rows.length !== allRows.length;
    for (const row of rows.slice(0, 100)) {
        if (Date.now() >= expiresAt)
            return { reason: "workspace-scheduled-budget" };
        const cells = [...row.querySelectorAll('[role="cell"]')];
        if (row.closest('[role="table"]') !== table || cells.length !== 3 || cells.some(c => !shown(c) || c.closest('[role="row"]') !== row) || cells[0].parentElement !== row || cells[1].parentElement !== cells[2].parentElement || cells[1].parentElement?.parentElement !== row) {
            partial = true;
            continue;
        }
        shapeOK++;
        const cell = cells[0], buttons = [...cell.querySelectorAll('button')].filter(shown), labels = [...cell.querySelectorAll('span:not([aria-hidden])>span:not([aria-hidden])')].filter(e => shown(e) && e.children.length === 0 && e.parentElement?.parentElement === cell);
        const button = buttons[0];
        if (cell.querySelectorAll("button").length !== 1 || buttons.length !== 1 || labels.length !== 1 || !(button instanceof HTMLButtonElement) || button.parentElement !== cell || button.type !== "button" || button.form || button.children.length || button.disabled || button.getAttribute('aria-disabled') === "true" || cells[1].children.length || cells[2].children.length) {
            partial = true;
            continue;
        }
        controlsOK++;
        const task = paintedLeaf(labels[0], 200), next = paintedLeaf(cells[1], 500), schedule = paintedLeaf(cells[2], 100);
        if (!task || !next || !schedule || button.getAttribute('aria-label') !== task) {
            partial = true;
            continue;
        }
        textOK++;
        // Third column is schedule wording, not an inferred active/paused flag.
        const item = { title: task, detail: next, status: schedule };
        items.push(item);
        records.push({ index: allRows.indexOf(row), item });
    }
    if (!items.length || Date.now() >= expiresAt)
        return { reason: "workspace-scheduled-item-proof-" + [Math.min(999, rows.length), shapeOK, controlsOK, textOK].join("-") };
    const catalogue = { kind: "scheduled", title, items, partial };
    if (!scan || allRows.length > 100)
        return { catalogue };
    let scroller = null;
    for (let p = table.parentElement, depth = 0; p && depth++ < 48; p = p.parentElement) {
        if (Date.now() >= expiresAt)
            return { catalogue };
        if (p.scrollHeight - p.clientHeight > 2 && p.clientHeight > 0 && ["auto", "scroll", "overlay"].includes(getComputedStyle(p).overflowY) && shown(p)) {
            scroller = p;
            break;
        }
    }
    if (!scroller && document.scrollingElement instanceof HTMLElement && document.scrollingElement.contains(table) && document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight > 2)
        scroller = document.scrollingElement;
    if (!scroller || !scroller.contains(table) || activePopup())
        return { catalogue };
    const top = scroller.scrollTop, max = Math.max(0, scroller.scrollHeight - scroller.clientHeight), client = scroller.clientHeight;
    if (![top, max, client].every(Number.isFinite) || top < 0 || max < top - 1 || client < 40)
        return { catalogue };
    let owner = world.__equinoxScheduledScan;
    if (!owner && scan.step === "read") {
        owner = { nonce: scan.nonce, table, rows: allRows, headers, headerNames: names, scroller };
        world.__equinoxScheduledScan = owner;
    }
    if (!owner || owner.nonce !== scan.nonce || owner.table !== table || owner.scroller !== scroller || owner.rows.length !== allRows.length || owner.rows.some((r, i) => r !== allRows[i]))
        return { catalogue, reason: "workspace-scheduled-scan-owner" };
    if (scan.step === "next") {
        if (typeof scan.expectedTop !== "number" || owner.lastReadTop === undefined || Math.abs(owner.lastReadTop - top) > 1 || Math.abs(scan.expectedTop - top) > 1 || max - top <= 2 || Date.now() >= expiresAt || location.href !== "https://chatgpt.com/scheduled")
            return { reason: "workspace-scheduled-scan-stale" };
        delete owner.lastReadTop;
        const next = Math.min(max, top + Math.max(1, Math.floor(client * .70)));
        scroller.scrollTo({ top: next, behavior: "instant" });
        return scroller.scrollTop > top + 1 ? { moved: true } : { reason: "workspace-scheduled-scan-stalled" };
    }
    owner.lastReadTop = top;
    return { catalogue, page: { total: allRows.length, top, max, client, records } };
}
export async function readScheduledWorkspace(contents, stillSelected) {
    const deadline = Date.now() + 7300, nonce = globalThis.crypto.randomUUID();
    const owner = () => !contents.isDestroyed() && stillSelected() && contents.getURL() === "https://chatgpt.com/scheduled";
    const compatible = () => owner() && Date.now() < deadline && !contents.isLoadingMainFrame();
    let lastReason = "workspace-scheduled-unverified";
    const probe = async (step, expectedTop) => {
        if (!compatible())
            return null;
        const expiresAt = Math.min(deadline, Date.now() + 1500);
        let timer;
        try {
            const scan = { nonce, step, ...(expectedTop !== undefined ? { expectedTop } : {}) };
            const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1013, [{ code: `(${scheduledCatalogue.toString()})(${expiresAt},${createWorkspacePaintProof.toString()},${applyWorkspaceExplicitClip.toString()},${JSON.stringify(scan)})` }]),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
            if (result?.reason && /^workspace-scheduled-[a-z0-9-]{1,48}$/u.test(result.reason))
                lastReason = result.reason;
            return owner() && result && Date.now() < expiresAt ? result : null;
        }
        catch {
            return null;
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    };
    const stablePage = async () => {
        let fingerprint = "", stable = 0;
        while (Date.now() < deadline && owner()) {
            if (compatible()) {
                const result = await probe("read");
                if (result?.catalogue) {
                    const current = JSON.stringify({ catalogue: result.catalogue, page: result.page });
                    stable = fingerprint === current ? stable + 1 : 1;
                    fingerprint = current;
                    if (stable >= 2)
                        return result;
                }
                else {
                    stable = 0;
                    fingerprint = "";
                }
            }
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        return null;
    };
    const first = await stablePage();
    if (!owner())
        return { outcome: "refused", reason: "workspace-owner-changed" };
    if (!first?.catalogue)
        return { outcome: "refused", reason: lastReason };
    const base = first.catalogue;
    if (!first.page || !base.partial)
        return { outcome: "confirmed", catalogue: base };
    let page = first.page;
    const found = new Map(page.records.map(r => [r.index, r.item]));
    // Each subsequent view must overlap known records and keep the exact
    // total/order. A changed row, incomplete receipt or no movement ends
    // the scan without replay; the already verified subset remains usable.
    for (let pass = 0; pass < 12 && found.size < page.total && page.max - page.top > 2 && compatible(); pass++) {
        const moved = await probe("next", page.top);
        if (!moved?.moved)
            break;
        const next = await stablePage(), p = next?.page;
        if (!p || p.total !== page.total || p.top <= page.top + 1 || !p.records.some(r => found.has(r.index)) ||
            p.records.some(r => found.has(r.index) && JSON.stringify(found.get(r.index)) !== JSON.stringify(r.item)))
            break;
        for (const record of p.records)
            found.set(record.index, record.item);
        page = p;
    }
    if (!owner())
        return { outcome: "refused", reason: "workspace-owner-changed" };
    return { outcome: "confirmed", catalogue: { ...base, items: [...found.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item), partial: found.size !== page.total } };
}
