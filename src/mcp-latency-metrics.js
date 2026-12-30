const executionStages = ["authorizationMs", "admissionMs", "handlerMs", "responsePreparationMs", "receiptPersistenceMs", "totalMs"];
const httpStages = ["sdkCreationMs", "bodyMs", "transportConnectMs", "dispatchToFinishMs", "totalMs"];
function createSampler(stages, now) {
    const capacity = 256;
    const entries = new Array(capacity);
    let cursor = 0;
    const record = (timing) => {
        // Copy only the fixed numeric fields, never arbitrary caller data.
        if (stages.some(stage => !Number.isFinite(timing[stage]) || timing[stage] < 0))
            return;
        const metrics = Object.fromEntries(stages.map(stage => [stage, timing[stage]]));
        entries[cursor] = { at: now(), timing: metrics };
        cursor = (cursor + 1) % capacity;
    };
    const summarize = (windowMs) => {
        const end = now(), start = end - windowMs;
        const samples = entries.filter(entry => entry && entry.at >= start && entry.at <= end)
            .map(entry => entry.timing);
        const round = (value) => Math.round(value * 10) / 10;
        const result = Object.fromEntries(stages.map(stage => {
            const sorted = samples.map(timing => timing[stage]).sort((a, b) => a - b);
            if (!sorted.length)
                return [stage, null];
            const percentile = (fraction) => round(sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]);
            return [stage, { p50: percentile(0.5), p95: percentile(0.95), max: round(sorted[sorted.length - 1]) }];
        }));
        return { samples: samples.length, stages: result };
    };
    return { record, summarize };
}
export function createMcpLatencyMetrics(now = () => Date.now()) {
    const execution = createSampler(executionStages, now), http = createSampler(httpStages, now);
    const turnIdentity = createSampler(["totalMs"], now);
    const browserIdentityProbe = createSampler(["totalMs"], now);
    return {
        recordExecution: execution.record,
        recordHttp: http.record,
        recordTurnIdentity: turnIdentity.record,
        recordBrowserIdentityProbe: browserIdentityProbe.record,
        summarize: (windowMs) => ({
            execution: execution.summarize(windowMs),
            privateHttp: http.summarize(windowMs),
            turnIdentity: turnIdentity.summarize(windowMs),
            browserIdentityProbe: browserIdentityProbe.summarize(windowMs),
            scope: "Global runtime-local timings only; up to 256 recent completions per path since this runtime started, filtered by the requested window.",
            caveat: "Execution samples count admitted replay-owned invocations only, not rejected callers or suppressed deliveries. Private HTTP samples count authenticated local 2xx POST responses reaching finish, including protocol-only requests. Turn identity samples measure MCP-associated budget identity resolution; Browser identity probe samples measure just the parallel bridge observations when needed. These stages overlap handler time and exclude background polling. Not remote connector latency, per-task attribution, or proof of delivery. Existing durable execution duration is unchanged.",
        }),
    };
}
