// A read-only, bounded projection from the genuine Scheduled table. No
// provider click, form, task detail prompt, internal state, or arbitrary JS.
function scheduledCatalogue() {
    if (location.href !== "https://chatgpt.com/scheduled")
        return null;
    const shown = (e) => { const rect = e.getBoundingClientRect(), style = getComputedStyle(e); return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none" && !e.closest('[hidden],[inert],[aria-hidden="true"]'); };
    const clean = (v, max) => { const x = (v ?? "").trim(); return x && x.length <= max && !/[\u0000-\u001f\u007f]/u.test(x) ? x : ""; };
    const mains = [...document.querySelectorAll('main[data-app-shell-main-surface]')].filter(shown);
    if (mains.length !== 1 || document.querySelector('[role="dialog"][aria-modal="true"]'))
        return null;
    const main = mains[0], headings = [...main.querySelectorAll('h1')].filter(shown);
    if (headings.length !== 1)
        return null;
    const title = clean(headings[0].textContent, 100), turkish = title === "Zamanlananlar";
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
    const rows = [...table.querySelectorAll('[role="row"]')].filter(e => e !== header && shown(e));
    // An empty table alone cannot prove zero tasks: hydration/filters may hide rows.
    if (!rows.length)
        return null;
    const items = [];
    let partial = rows.length > 100;
    for (const row of rows.slice(0, 100)) {
        const cells = [...row.querySelectorAll('[role="cell"]')];
        if (row.closest('[role="table"]') !== table || cells.length !== 3 || cells.some(c => !shown(c) || c.closest('[role="row"]') !== row) || cells[0].parentElement !== row || cells[1].parentElement !== cells[2].parentElement || cells[1].parentElement?.parentElement !== row) {
            partial = true;
            continue;
        }
        const cell = cells[0], buttons = [...cell.querySelectorAll('button')].filter(shown), labels = [...cell.querySelectorAll('span:not([aria-hidden])>span:not([aria-hidden])')].filter(e => shown(e) && e.children.length === 0 && e.parentElement?.parentElement === cell);
        const button = buttons[0];
        if (buttons.length !== 1 || labels.length !== 1 || !(button instanceof HTMLButtonElement) || button.parentElement !== cell || button.type !== "button" || button.form || button.children.length || button.disabled || button.getAttribute('aria-disabled') === "true" || cells[1].children.length || cells[2].children.length) {
            partial = true;
            continue;
        }
        const task = clean(labels[0].textContent, 200), next = clean(cells[1].textContent, 500), schedule = clean(cells[2].textContent, 100);
        if (!task || !next || !schedule || button.getAttribute('aria-label') !== task) {
            partial = true;
            continue;
        }
        // Third column is schedule wording, not an inferred active/paused flag.
        items.push({ title: task, detail: next, status: schedule });
    }
    if (!items.length)
        return null;
    return { kind: "scheduled", title, items, partial };
}
export async function readScheduledWorkspace(contents, stillSelected) {
    for (let attempt = 0; attempt < 18; attempt++) {
        if (!stillSelected() || contents.isDestroyed() || contents.getURL() !== "https://chatgpt.com/scheduled")
            return { outcome: "refused", reason: "workspace-owner-changed" };
        const catalogue = await contents.executeJavaScript(`(${scheduledCatalogue.toString()})()`, false).catch(() => null);
        if (!stillSelected() || contents.isDestroyed() || contents.getURL() !== "https://chatgpt.com/scheduled")
            return { outcome: "refused", reason: "workspace-owner-changed" };
        if (catalogue)
            return { outcome: "confirmed", catalogue };
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    return { outcome: "refused", reason: "workspace-catalogue-unverified" };
}
