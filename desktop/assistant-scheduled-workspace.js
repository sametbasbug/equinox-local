import { createWorkspacePaintProof } from "./assistant-workspace-paint.js";
// A read-only, bounded projection from the genuine Scheduled table. No
// provider click, form, task detail prompt, internal state, or arbitrary JS.
function scheduledCatalogue(expiresAt, paint) {
    if (location.href !== "https://chatgpt.com/scheduled" || Date.now() >= expiresAt || document.readyState === "loading")
        return null;
    const { shown, clean, paintedLeaf } = paint(expiresAt);
    const mains = [...document.querySelectorAll('main[data-app-shell-main-surface]')].filter(shown);
    if (mains.length !== 1 || [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[aria-modal="true"],dialog[open]')].some(shown))
        return null;
    const main = mains[0], headings = [...main.querySelectorAll('h1')].filter(shown);
    if (headings.length !== 1)
        return null;
    const title = paintedLeaf(headings[0], 100), turkish = title === "Zamanlananlar";
    if (!turkish && title !== "Scheduled")
        return null;
    const tables = [...main.querySelectorAll('[role="table"]')].filter(shown);
    if (tables.length !== 1)
        return null;
    const table = tables[0];
    if (table.getAttribute('aria-label') !== (turkish ? "Zamanlanmış görevler" : "Scheduled tasks"))
        return null;
    const headers = [...table.querySelectorAll('[role="columnheader"]')];
    const headText = headers.map(e => clean(e.textContent, 100));
    if (headers.length !== 3 || headText[0] !== (turkish ? "Görev" : "Task") || headText[1] !== (turkish ? "Sonraki çalıştırma" : "Next run") || headText[2] !== (turkish ? "Zamanlananlar" : "Schedule") ||
        new Set(headers.map(e => e.closest('[role="row"]'))).size !== 1)
        return null;
    const header = headers[0].closest('[role="row"]');
    if (!header || header.closest('[role="table"]') !== table)
        return null;
    const allRows = [...table.querySelectorAll('[role="row"]')].filter(e => e !== header);
    if (allRows.length > 1000)
        return null;
    const rows = allRows.filter(shown);
    // An empty table alone cannot prove zero tasks: hydration/filters may hide rows.
    if (!rows.length)
        return null;
    const items = [];
    let partial = rows.length > 100 || rows.length !== allRows.length;
    for (const row of rows.slice(0, 100)) {
        if (Date.now() >= expiresAt)
            return null;
        const cells = [...row.querySelectorAll('[role="cell"]')];
        if (row.closest('[role="table"]') !== table || cells.length !== 3 || cells.some(c => !shown(c) || c.closest('[role="row"]') !== row) || cells[0].parentElement !== row || cells[1].parentElement !== cells[2].parentElement || cells[1].parentElement?.parentElement !== row) {
            partial = true;
            continue;
        }
        const cell = cells[0], buttons = [...cell.querySelectorAll('button')].filter(shown), labels = [...cell.querySelectorAll('span:not([aria-hidden])>span:not([aria-hidden])')].filter(e => shown(e) && e.children.length === 0 && e.parentElement?.parentElement === cell);
        const button = buttons[0];
        if (cell.querySelectorAll("button").length !== 1 || buttons.length !== 1 || labels.length !== 1 || !(button instanceof HTMLButtonElement) || button.parentElement !== cell || button.type !== "button" || button.form || button.children.length || button.disabled || button.getAttribute('aria-disabled') === "true" || cells[1].children.length || cells[2].children.length) {
            partial = true;
            continue;
        }
        const task = paintedLeaf(labels[0], 200), next = paintedLeaf(cells[1], 500), schedule = paintedLeaf(cells[2], 100);
        if (!task || !next || !schedule || button.getAttribute('aria-label') !== task) {
            partial = true;
            continue;
        }
        // Third column is schedule wording, not an inferred active/paused flag.
        items.push({ title: task, detail: next, status: schedule });
    }
    if (!items.length || Date.now() >= expiresAt)
        return null;
    return { kind: "scheduled", title, items, partial };
}
export async function readScheduledWorkspace(contents, stillSelected) {
    const deadline = Date.now() + 6000;
    const compatible = () => !contents.isDestroyed() && stillSelected() && contents.getURL() === "https://chatgpt.com/scheduled" && Date.now() < deadline && !contents.isLoadingMainFrame();
    let fingerprint = "", stable = 0;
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
            const catalogue = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1013, [{ code: `(${scheduledCatalogue.toString()})(${expiresAt},${createWorkspacePaintProof.toString()})` }]),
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
