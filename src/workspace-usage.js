import { normalizeReviewerUsage } from "./task-reviewer.js";
export function summarizeReviewerUsage(tasks, from, to) {
    const models = new Map();
    let completed = 0, reported = 0, latestAt = null;
    for (const task of tasks) {
        const r = task.reviewer;
        if (r?.status !== "completed" || typeof r.finishedAt !== "string")
            continue;
        const stamp = Date.parse(r.finishedAt);
        if (!Number.isFinite(stamp) || stamp < from || stamp > to)
            continue;
        completed++;
        const usage = normalizeReviewerUsage(r.result?.usage), model = r.result?.reportedModel;
        if (!usage || typeof model !== "string" || !/^[a-zA-Z0-9._:-]{1,120}$/u.test(model))
            continue;
        reported++;
        if (!latestAt || stamp > Date.parse(latestAt))
            latestAt = r.finishedAt;
        const row = models.get(model) ?? { model, responses: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 };
        row.responses++;
        row.inputTokens += usage.inputTokens;
        row.outputTokens += usage.outputTokens;
        row.totalTokens += usage.totalTokens;
        models.set(model, row);
    }
    const rows = [...models.values()].sort((a, b) => b.totalTokens - a.totalTokens || a.model.localeCompare(b.model));
    const total = reported ? rows.reduce((sum, row) => ({ inputTokens: sum.inputTokens + row.inputTokens, outputTokens: sum.outputTokens + row.outputTokens, totalTokens: sum.totalTokens + row.totalTokens }), { inputTokens: 0, outputTokens: 0, totalTokens: 0 }) : null;
    return { scope: "latest-retained-completed-review-per-task", completed, reported, missing: completed - reported, latestAt, total, models: rows };
}
