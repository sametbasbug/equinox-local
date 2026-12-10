type TaskStatus = "active" | "completed" | "cancelled" | (string & {});
type TaskRecord = {
  taskId?: unknown;
  title?: unknown;
  status?: TaskStatus;
  checkpointRevision?: unknown;
  updatedAt?: unknown;
  completedAt?: unknown;
  freshResume?: {status?: string; resumeId?: unknown} | null;
  continuation?: {status?: string} | null;
  schedule?: {last?: {id?: string;status?: string;settledAt?: string}} | null;
};
type RuntimeStatus = {
  health?: {state?: unknown} | null;
  agentControl?: {
    paused?: boolean;
    state?: string;
    activeWork?: {total?: unknown; terminals?: unknown; processes?: unknown} | null;
  } | null;
  browser?: {contexts?: {agent?: {ready?: boolean} | null} | null} | null;
};
type OnboardingStatus = {
  available?: boolean;
  setupComplete?: boolean;
  needsAttention?: boolean;
  connectedThroughTunnel?: boolean;
  issue?: unknown;
};
type PresentationOptions = {
  status?: unknown;
  tasks?: unknown;
  onboarding?: unknown;
  now?: number;
};

const SUCCESS_STATE_WINDOW_MS = 60_000;
const COMPLETION_NOTIFICATION_WINDOW_MS = 5 * 60_000;
const MAX_TITLE_CHARS = 120;

function boundedTitle(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "Untitled task";
  return text.length <= MAX_TITLE_CHARS ? text : `${text.slice(0, MAX_TITLE_CHARS - 1)}…`;
}

function timeMs(value: unknown): number {
  const parsed = Date.parse(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function newest(tasks: TaskRecord[], predicate: (task: TaskRecord) => boolean, timestamp: "updatedAt" | "completedAt" = "updatedAt"): TaskRecord | null {
  return tasks
    .filter(predicate)
    .sort((left, right) => timeMs(right[timestamp]) - timeMs(left[timestamp]))[0] ?? null;
}

function taskSummary(task: TaskRecord | null) {
  if (!task) return null;
  return Object.freeze({
    taskId: task.taskId,
    title: boundedTitle(task.title),
    status: task.status,
    checkpointRevision: task.checkpointRevision,
    updatedAt: task.updatedAt ?? null,
    freshResumeStatus: task.freshResume?.status ?? null,
    continuationStatus: task.continuation?.status ?? null,
  });
}

function notificationFor({ tasks, healthState, nowMs }: {tasks: TaskRecord[]; healthState: string; nowMs: number}) {
  const freshResumeTask = newest(
    tasks,
    (task) => task.status === "active" && task.freshResume?.status === "ambiguous",
  );
  if (freshResumeTask) {
    const resumeKey = freshResumeTask.freshResume?.resumeId
      ?? `checkpoint-${freshResumeTask.checkpointRevision}`;
    return Object.freeze({
      id: `fresh-resume-attention:${freshResumeTask.taskId}:${resumeKey}`,
      kind: "fresh_resume_attention",
      title: "Equinox Local needs attention",
      body: `${boundedTitle(freshResumeTask.title)} needs Fresh Chat Resume recovery.`,
      taskId: freshResumeTask.taskId,
    });
  }

  if (["ATTENTION REQUIRED", "ATTENTION_REQUIRED", "CRITICAL"].includes(healthState)) {
    return Object.freeze({
      id: `runtime-attention:${healthState}`,
      kind: "runtime_attention",
      title: "Equinox Local needs attention",
      body: "Runtime health requires your attention. Open Control Center for details.",
      taskId: null,
    });
  }

  const completedTask = newest(tasks, (task) => task.status === "completed" && Boolean(task.completedAt), "completedAt");
  const settledSchedules=tasks.filter(task=>{
    const last=task.schedule?.last;
    return Boolean(last?.id&&["sent","skipped","ambiguous"].includes(last.status??"")&&last.settledAt&&
      nowMs>=timeMs(last.settledAt)&&nowMs-timeMs(last.settledAt)<=COMPLETION_NOTIFICATION_WINDOW_MS);
  }).sort((a,b)=>timeMs(b.schedule?.last?.settledAt)-timeMs(a.schedule?.last?.settledAt));
  const scheduledTask=settledSchedules[0],last=scheduledTask?.schedule?.last;
  if(scheduledTask&&last&&timeMs(last.settledAt)>timeMs(completedTask?.completedAt)){
    const outcome=last.status==="sent"?"Scheduled instruction delivered":last.status==="skipped"?"Scheduled occurrence skipped":"Scheduled delivery unconfirmed";
    return Object.freeze({
      id:`scheduled-occurrence:${scheduledTask.taskId}:${last.id}:${last.status}`,
      kind:"scheduled_occurrence",title:outcome,body:boundedTitle(scheduledTask.title),taskId:scheduledTask.taskId,
    });
  }
  if (
    completedTask
    && nowMs >= timeMs(completedTask.completedAt)
    && nowMs - timeMs(completedTask.completedAt) <= COMPLETION_NOTIFICATION_WINDOW_MS
  ) {
    return Object.freeze({
      id: `task-completed:${completedTask.taskId}:${completedTask.completedAt}`,
      kind: "task_completed",
      title: "Task completed",
      body: boundedTitle(completedTask.title),
      taskId: completedTask.taskId,
    });
  }

  return null;
}

export function deriveEquinoxLocalPresentationState({
  status, tasks = [], onboarding = null, now = Date.now(),
}: PresentationOptions = {}) {
  const safeStatus: RuntimeStatus = status && typeof status === "object" ? status as RuntimeStatus : {};
  const safeTasks: TaskRecord[] = Array.isArray(tasks) ? tasks.filter((task) => task && typeof task === "object") as TaskRecord[] : [];
  const safeOnboarding: OnboardingStatus = onboarding && typeof onboarding === "object" ? onboarding as OnboardingStatus : {};
  const nowMs = Number.isFinite(now) ? now : Date.now();
  const healthState = String(safeStatus.health?.state ?? "UNKNOWN").toUpperCase();
  const paused = safeStatus.agentControl?.paused === true || safeStatus.agentControl?.state === "PAUSED";
  const activeWork = safeStatus.agentControl?.activeWork ?? {};
  const activeWorkCount = Number.isInteger(activeWork.total)
    ? Math.max(0, activeWork.total as number)
    : Math.max(0, Number(activeWork.terminals ?? 0)) + Math.max(0, Number(activeWork.processes ?? 0));
  const agentBrowserReady = safeStatus.browser?.contexts?.agent?.ready === true;
  const activeTask = newest(safeTasks, (task) => task.status === "active");
  const attentionTask = newest(
    safeTasks,
    (task) => task.status === "active" && task.freshResume?.status === "ambiguous",
  );
  const waitingTask = newest(
    safeTasks,
    (task) => task.status === "active" && (
      ["prepared", "creating"].includes(task.freshResume?.status as string)
      || ["armed", "delivering"].includes(task.continuation?.status as string)
    ),
  );
  const latestCompletedTask = newest(safeTasks, (task) => task.status === "completed" && Boolean(task.completedAt), "completedAt");
  const completedAtMs = latestCompletedTask ? timeMs(latestCompletedTask.completedAt) : 0;
  const recentlyCompleted = latestCompletedTask
    && nowMs >= completedAtMs
    && nowMs - completedAtMs <= SUCCESS_STATE_WINDOW_MS;
  const healthNeedsAttention = healthState !== "HEALTHY";
  const setupAvailable = safeOnboarding.available === true;
  const setupComplete = !setupAvailable || safeOnboarding.setupComplete === true;
  const setupRequired = setupAvailable && !setupComplete;
  const setupNeedsAttention = setupAvailable && safeOnboarding.needsAttention === true;

  let state = "idle";
  let label = "Idle";
  let detail = "Ready for agent work";

  if (paused) {
    state = "emergency_stopped";
    label = "Emergency Stopped";
    detail = "Agent mutations are paused";
  } else if (attentionTask || healthNeedsAttention || setupNeedsAttention) {
    state = "needs_attention";
    label = "Needs Attention";
    detail = attentionTask
      ? `${boundedTitle(attentionTask.title)} needs recovery`
      : setupNeedsAttention
        ? (typeof safeOnboarding.issue === "string" && safeOnboarding.issue.trim()
          ? safeOnboarding.issue.trim().slice(0, 160)
          : "First-time setup needs attention")
        : "Runtime health needs attention";
  } else if (setupRequired) {
    state = "setup_required";
    label = "Setup Required";
    detail = safeOnboarding.connectedThroughTunnel === true
      ? "Finish first-time setup in Control Center"
      : "Open Control Center to finish first-time setup";
  } else if (waitingTask) {
    state = "waiting";
    label = "Waiting";
    detail = `${boundedTitle(waitingTask.title)} is waiting for continuation`;
  } else if (activeWorkCount > 0) {
    state = "working";
    label = "Working";
    detail = `${activeWorkCount} managed operation${activeWorkCount === 1 ? "" : "s"} active`;
  } else if (recentlyCompleted) {
    state = "success";
    label = "Completed";
    detail = boundedTitle(latestCompletedTask.title);
  }

  return Object.freeze({
    schemaVersion: 1,
    generatedAt: new Date(nowMs).toISOString(),
    state,
    label,
    detail,
    task: taskSummary(activeTask ?? (recentlyCompleted ? latestCompletedTask : null)),
    runtime: Object.freeze({
      healthState,
      paused,
      activeWorkCount,
    }),
    browser: Object.freeze({
      agentReady: agentBrowserReady,
    }),
    setup: Object.freeze({
      available: setupAvailable,
      complete: setupComplete,
      needsAttention: setupNeedsAttention,
    }),
    notification: notificationFor({ tasks: safeTasks, healthState, nowMs }),
  });
}
