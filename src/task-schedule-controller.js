export function createTaskScheduleController({ store, isPaused, withTaskLock, arm, notify, pollMs = 10000, now = Date.now }) {
    let stopped = true, timer;
    let running;
    let cursor = 0;
    async function advance(taskId) {
        let notice = null;
        await withTaskLock(taskId, async () => {
            if (stopped)
                return;
            let task = await store.read(taskId);
            let s = task.schedule;
            if (!s)
                return;
            if (s.last?.settledAt && !s.last.noticeAt) {
                notice = await store.claimScheduleNotice(taskId, s.last.id);
                task = await store.read(taskId);
                s = task.schedule;
            }
            if (!s?.enabled || isPaused() || task.status !== "active")
                return;
            if (!s.last || !["queued", "reserved"].includes(s.last.status)) {
                if (!s.nextDueAt || Date.parse(s.nextDueAt) > now())
                    return;
                const result = await store.queueScheduledOccurrence({ taskId, expectedRevision: task.checkpointRevision, expectedScheduleRevision: s.revision });
                task = result.task;
                s = task.schedule;
            }
            // A previously armed occurrence is owned exclusively by its existing
            // continuation. Never arm again, even after timeout or runtime restart.
            if (stopped || isPaused() || !s?.enabled || s.last?.status !== "queued" || s.last.armId || task.humanInput || task.humanStep?.status === "open" || task.reviewer?.status === "running" || task.admission?.status === "sleeping" || task.continuation?.status === "armed" || task.continuation?.status === "delivering")
                return;
            await arm(taskId, task.checkpointRevision, s.last.id);
        }).catch(() => { });
        // Claim before emitting. A crash may omit a notification but cannot replay
        // it or the model delivery. Neither notification includes instruction text.
        if (notice)
            await notify(notice).catch(() => { });
    }
    async function sweep() {
        const tasks = await store.scheduledTasks();
        if (!tasks.length)
            return;
        const count = Math.min(tasks.length, 8);
        for (let i = 0; i < count && !stopped; i++)
            await advance(tasks[(cursor + i) % tasks.length].taskId);
        cursor = (cursor + count) % tasks.length;
    }
    function tick() {
        if (stopped || running)
            return running ?? Promise.resolve();
        running = sweep().catch(() => { }).finally(() => { running = undefined; });
        return running;
    }
    function start() {
        if (!stopped)
            return;
        stopped = false;
        timer = setInterval(() => void tick(), pollMs);
        timer.unref?.();
        void tick();
    }
    async function shutdown() {
        stopped = true;
        if (timer)
            clearInterval(timer);
        timer = undefined;
        await running;
    }
    return Object.freeze({ start, shutdown, tick });
}
