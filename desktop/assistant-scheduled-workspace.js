import { createWorkspacePaintProof, applyWorkspaceExplicitClip } from "./assistant-workspace-paint.js";
// A read-only, bounded projection from the genuine Scheduled table. No
// provider click, form, task detail prompt, internal state, or arbitrary JS.
function scheduledCatalogue(expiresAt, paint, clip) {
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
    if (table.getAttribute('aria-label') !== (turkish ? "Zamanlanmış görevler" : "Scheduled tasks"))
        return { reason: "workspace-scheduled-table-label" };
    const headers = [...table.querySelectorAll('[role="columnheader"]')];
    const headText = headers.map(e => clean(e.textContent, 100));
    if (headers.length !== 3 || headText[0] !== (turkish ? "Görev" : "Task") || headText[1] !== (turkish ? "Sonraki çalıştırma" : "Next run") || headText[2] !== (turkish ? "Zamanlananlar" : "Schedule") ||
        new Set(headers.map(e => e.closest('[role="row"]'))).size !== 1)
        return { reason: "workspace-scheduled-columns" };
    const header = headers[0].closest('[role="row"]');
    if (!header || header.closest('[role="table"]') !== table)
        return { reason: "workspace-scheduled-header-row" };
    const allRows = [...table.querySelectorAll('[role="row"]')].filter(e => e !== header);
    if (allRows.length > 1000)
        return { reason: "workspace-scheduled-rows-budget" };
    const rows = allRows.filter(shown);
    // An empty table alone cannot prove zero tasks: hydration/filters may hide rows.
    if (!rows.length)
        return { reason: "workspace-scheduled-visible-rows" };
    const items = [];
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
        items.push({ title: task, detail: next, status: schedule });
    }
    if (!items.length || Date.now() >= expiresAt)
        return { reason: "workspace-scheduled-item-proof-" + [Math.min(999, rows.length), shapeOK, controlsOK, textOK].join("-") };
    return { catalogue: { kind: "scheduled", title, items, partial } };
}
export async function readScheduledWorkspace(contents, stillSelected) {
    const deadline = Date.now() + 6000;
    const compatible = () => !contents.isDestroyed() && stillSelected() && contents.getURL() === "https://chatgpt.com/scheduled" && Date.now() < deadline && !contents.isLoadingMainFrame();
    let fingerprint = "", stable = 0, lastReason = "workspace-scheduled-unverified";
    while (Date.now() < deadline) {
        if (contents.isDestroyed() || !stillSelected() || contents.getURL() !== "https://chatgpt.com/scheduled")
            return { outcome: "refused", reason: "workspace-owner-changed" };
        if (!compatible()) {
            await new Promise(resolve => setTimeout(resolve, 120));
            continue;
        }
        const expiresAt = Math.min(deadline, Date.now() + 1300);
        let timer;
        try {
            const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1013, [{ code: `(${scheduledCatalogue.toString()})(${expiresAt},${createWorkspacePaintProof.toString()},${applyWorkspaceExplicitClip.toString()})` }]),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expiresAt - Date.now())); })]);
            const catalogue = result?.catalogue;
            if (result?.reason && /^workspace-scheduled-[a-z0-9-]{1,48}$/u.test(result.reason))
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
