import { getReviewerProfile, runReviewerInference } from "./task-reviewer-provider.js";
import { normalizeReviewResult } from "./task-reviewer.js";
export function createTaskReviewerController({ store, agentControl, checkProfile = getReviewerProfile, infer = runReviewerInference, timeoutMs = 30000, onError = () => { } }) {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000)
        throw new Error("Reviewer timeout is invalid.");
    const runs = new Map();
    let accepting = true;
    const start = async (input) => {
        if (!accepting || runs.has(input.taskId))
            throw new Error("Reviewer is busy or stopping.");
        agentControl.assertMutationAllowed("reviewer_start");
        await checkProfile(input.profileId);
        agentControl.assertMutationAllowed("reviewer_start");
        if (!accepting)
            throw new Error("Reviewer is stopping.");
        const reviewer = await store.reserveReviewer(input);
        const abort = new AbortController();
        const run = { abort, promise: Promise.resolve() };
        runs.set(input.taskId, run);
        run.promise = (async () => {
            let status = "unavailable";
            let result;
            let timedOut = false;
            const timer = setTimeout(() => { timedOut = true; abort.abort(); }, timeoutMs);
            timer.unref?.();
            let removeAbort = () => { };
            try {
                if (!accepting)
                    abort.abort();
                agentControl.assertMutationAllowed("reviewer_inference");
                abort.signal.throwIfAborted();
                const interrupted = new Promise((_, reject) => {
                    const handler = () => reject(new Error("Reviewer interrupted."));
                    abort.signal.addEventListener("abort", handler, { once: true });
                    removeAbort = () => abort.signal.removeEventListener("abort", handler);
                });
                result = normalizeReviewResult(await Promise.race([infer(reviewer, abort.signal), interrupted]));
                abort.signal.throwIfAborted();
                status = "completed";
            }
            catch (error) {
                status = timedOut || /timed out/iu.test(error instanceof Error ? error.message : "") ? "timeout" : abort.signal.aborted ? "interrupted" : "unavailable";
                result = undefined;
            }
            finally {
                clearTimeout(timer);
                removeAbort();
                try {
                    await store.settleReviewer({ taskId: input.taskId, requestId: reviewer.requestId, status, ...(result ? { result } : {}) });
                }
                catch {
                    // A missing durable settlement must stay reserved until recovery,
                    // never masquerade as a successful or automatically replayable run.
                    onError("Reviewer receipt could not be saved. Runtime recovery is required.");
                }
                finally {
                    if (runs.get(input.taskId) === run)
                        runs.delete(input.taskId);
                }
            }
        })();
        return store.read(input.taskId);
    };
    const stop = async (input) => {
        const task = await store.readInternal(input.taskId);
        if (task.checkpointRevision !== input.expectedRevision || task.reviewer?.revision !== input.expectedReviewerRevision)
            throw Object.assign(new Error("Reviewer changed. Refresh first."), { code: "TASK_CAPSULE_REVISION_CONFLICT" });
        if (task.reviewer.status !== "running")
            throw new Error("No running reviewer to stop.");
        const run = runs.get(input.taskId);
        if (!run)
            throw new Error("Reviewer receipt requires runtime recovery.");
        run.abort.abort();
        await run.promise;
        return store.read(input.taskId);
    };
    const stopAll = async () => {
        const current = [...runs.values()];
        for (const run of current)
            run.abort.abort();
        await Promise.allSettled(current.map(run => run.promise));
    };
    const shutdown = async () => { accepting = false; await stopAll(); };
    return Object.freeze({ start, stop, stopAll, shutdown, resume: () => { accepting = true; } });
}
