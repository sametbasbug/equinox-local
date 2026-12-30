import fs from "node:fs/promises";
import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";

import { equinoxLocalPlatformPaths } from "./equinox-local-platform.js";

type TurnBudgetSettings = Readonly<{
  enabled: boolean;
  cutoffMinutes: number;
  warningMinutes: number;
  checkpointMinutes: number;
  fallbackResetMinutes: number;
  autoContinueMaxHops: number;
  managedChatLimit: number;
  workerLimit:number;
}>;
type TurnStage = "running" | "checkpoint" | "finalize" | "overdue";
type BudgetSource = "browser" | "native" | "fallback";
type ActiveBudget = {
  key: string;
  source: BudgetSource;
  browserContext: string | null;
  title: string | null;
  nativeInstanceId: string | null;
  nativeTabId: number | null;
  startedAtMs: number;
  lastInvocationAtMs: number;
  lastObservedAtMs: number;
  active: boolean;
  notices: Set<string>;
};
type TurnIdentityInput = {
  status?: unknown;
  idleContexts?: unknown;
  pinned?: unknown;
  userEpoch?: unknown;
  assistantTurnKey?: unknown;
  generationStartedAtMs?: unknown;
  browserContext?: unknown;
  conversationId?: unknown;
  title?: unknown;
  nativeInstanceId?: unknown;
  nativeTabId?: unknown;
  nativeMatchEligible?: unknown;
  browserInstanceId?: unknown;
  tabId?: unknown;
  generationActive?: unknown;
};
type ActiveIdentity = {
  key: string;
  browserContext: string;
  generationStartedAtMs: number | null;
  title: string;
  nativeInstanceId: string | null;
  nativeTabId: number | null;
};
type IdentityProbe =
  | Readonly<{status: "unknown"}>
  | Readonly<{status: "ambiguous"}>
  | Readonly<{status: "idle"; idleContexts: readonly string[]; pinned: boolean}>
  | Readonly<{status: "active"; identity: Readonly<ActiveIdentity>}>;
type BudgetNoticeOptions = {
  stage: TurnStage;
  cutoffMinutes: number;
  warningMinutes:number;
  checkpointMinutes:number;
  elapsedMs: number;
  remainingMs: number;
  source: BudgetSource;
  firstNotice: boolean;
};
type BudgetContext = {firstNotice?: boolean; waitClamped?: boolean; budgetKey?:string};
type BudgetInvocation = {
  arguments?: Record<string, unknown>;
  [key: string]: unknown;
};
type BudgetResult = {
  content?: Array<{type?: string; text?: string; [key: string]: unknown}>;
  structuredContent?: {text?: unknown; [key: string]: unknown};
  [key: string]: unknown;
};
type FileSystem = Pick<typeof fs, "readFile" | "mkdir" | "chmod" | "writeFile" | "rename" | "unlink">;
type TurnBudgetControllerOptions = {
  settingsPath?: string;
  fsImpl?: FileSystem;
  now?: () => number;
  getRequestId?: () => string | null;
  resolveTurnIdentity?: (requestId: string | null) => Promise<unknown>;
};
type BudgetSettingsPathOptions = {
  platform?: string;
  arch?: string;
  env?: NodeJS.ProcessEnv;
};

export const TURN_BUDGET_DEFAULTS = Object.freeze({
  enabled: true,
  cutoffMinutes: 22,
  warningMinutes: 18,
  checkpointMinutes: 20,
  maxCutoffMinutes: 60,
  minCutoffMinutes: 5,
  fallbackResetMinutes: 2,
  autoContinueMaxHops: 20,
  managedChatLimit: 0,
  workerLimit:2,
  minAutoContinueMaxHops: 1,
  maxAutoContinueMaxHops: 100,
  minFallbackResetMinutes: 1,
  maxFallbackResetMinutes: 120,
  finalizationReserveMs: 60_000,
});

export function normalizeTurnBudgetSettings(value: unknown = {}, {legacy=false}={}): TurnBudgetSettings {
  const settingsInput = value as Record<string, unknown>;
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Turn Budget settings must be an object.");
  const enabled = settingsInput.enabled === undefined ? true : settingsInput.enabled;
  if (typeof enabled !== "boolean") throw new Error("Turn Budget enabled must be true or false.");
  const rawCutoff = settingsInput.cutoffMinutes === undefined ? TURN_BUDGET_DEFAULTS.cutoffMinutes : settingsInput.cutoffMinutes;
  // Only migrate old cutoff-only files, not invalid new writes.
  const cutoffMinutes = legacy && settingsInput.warningMinutes===undefined && settingsInput.checkpointMinutes===undefined
    && typeof rawCutoff==="number" && Number.isInteger(rawCutoff) && rawCutoff>TURN_BUDGET_DEFAULTS.maxCutoffMinutes && rawCutoff<=120 ? TURN_BUDGET_DEFAULTS.maxCutoffMinutes : rawCutoff;
  if (typeof cutoffMinutes !== "number" || !Number.isInteger(cutoffMinutes) || cutoffMinutes < TURN_BUDGET_DEFAULTS.minCutoffMinutes || cutoffMinutes > TURN_BUDGET_DEFAULTS.maxCutoffMinutes) {
    throw new Error(`Turn Budget cutoffMinutes must be between ${TURN_BUDGET_DEFAULTS.minCutoffMinutes} and ${TURN_BUDGET_DEFAULTS.maxCutoffMinutes}.`);
  }
  const warningMinutes = settingsInput.warningMinutes === undefined ? cutoffMinutes - 4 : settingsInput.warningMinutes;
  const checkpointMinutes = settingsInput.checkpointMinutes === undefined ? cutoffMinutes - 2 : settingsInput.checkpointMinutes;
  if(typeof warningMinutes!=="number"||!Number.isInteger(warningMinutes)||warningMinutes<1||
     typeof checkpointMinutes!=="number"||!Number.isInteger(checkpointMinutes)||warningMinutes>=checkpointMinutes||checkpointMinutes>=cutoffMinutes)
    throw new Error("Turn Budget thresholds must be integers: 1 <= warning < checkpoint < cutoff <= 60.");
  const rawFallback = settingsInput.fallbackResetMinutes === undefined
    ? TURN_BUDGET_DEFAULTS.fallbackResetMinutes
    : settingsInput.fallbackResetMinutes;
  const fallbackResetMinutes = legacy && rawCutoff!==cutoffMinutes && typeof rawFallback==="number" && Number.isInteger(rawFallback) && rawFallback<=Number(rawCutoff) ? Math.min(rawFallback,cutoffMinutes) : rawFallback;
  if (
    typeof fallbackResetMinutes !== "number" || !Number.isInteger(fallbackResetMinutes) ||
    fallbackResetMinutes < TURN_BUDGET_DEFAULTS.minFallbackResetMinutes ||
    fallbackResetMinutes > TURN_BUDGET_DEFAULTS.maxFallbackResetMinutes ||
    fallbackResetMinutes > cutoffMinutes
  ) {
    throw new Error(`Turn Budget fallbackResetMinutes must be between ${TURN_BUDGET_DEFAULTS.minFallbackResetMinutes} and cutoffMinutes (${cutoffMinutes}).`);
  }
  const autoContinueMaxHops = settingsInput.autoContinueMaxHops === undefined
    ? TURN_BUDGET_DEFAULTS.autoContinueMaxHops
    : settingsInput.autoContinueMaxHops;
  if (typeof autoContinueMaxHops !== "number" || !Number.isInteger(autoContinueMaxHops) || autoContinueMaxHops < TURN_BUDGET_DEFAULTS.minAutoContinueMaxHops || autoContinueMaxHops > TURN_BUDGET_DEFAULTS.maxAutoContinueMaxHops) {
    throw new Error(`Auto Continue max hops must be between ${TURN_BUDGET_DEFAULTS.minAutoContinueMaxHops} and ${TURN_BUDGET_DEFAULTS.maxAutoContinueMaxHops}.`);
  }
  const savedChatLimit=settingsInput.managedChatLimit??TURN_BUDGET_DEFAULTS.managedChatLimit;
  const managedChatLimit=legacy&&(savedChatLimit===11||savedChatLimit===12)?10:savedChatLimit;
  if(typeof managedChatLimit!=="number"||!Number.isInteger(managedChatLimit)||managedChatLimit<0||managedChatLimit>10)
    throw new Error("Managed chat limit must be between 0 and 10.");
  const workerLimit=settingsInput.workerLimit??TURN_BUDGET_DEFAULTS.workerLimit;
  if(typeof workerLimit!=="number"||!Number.isInteger(workerLimit)||workerLimit<1||workerLimit>8)throw new Error("Worker limit must be between 1 and 8.");
  return Object.freeze({ enabled, warningMinutes, checkpointMinutes, cutoffMinutes, fallbackResetMinutes, autoContinueMaxHops, managedChatLimit,workerLimit });
}

export function defaultTurnBudgetSettingsPath(homeDir = os.homedir(), { platform = process.platform, arch = process.arch, env = process.env }: BudgetSettingsPathOptions = {}): string {
  return equinoxLocalPlatformPaths({ platform, arch, homeDir, env }).turnBudgetPath;
}

async function readSettingsFile(settingsPath: string, fsImpl: FileSystem): Promise<TurnBudgetSettings> {
  try { return normalizeTurnBudgetSettings(JSON.parse(await fsImpl.readFile(settingsPath, "utf8")), {legacy:true}); }
  catch (error) { if ((error as NodeJS.ErrnoException | null | undefined)?.code === "ENOENT") return normalizeTurnBudgetSettings(); throw error; }
}

function stageForElapsed(elapsedMs: number, settings:TurnBudgetSettings): TurnStage {
  if (elapsedMs >= settings.cutoffMinutes * 60_000) return "overdue";
  if (elapsedMs >= settings.checkpointMinutes * 60_000) return "finalize";
  if (elapsedMs >= settings.warningMinutes * 60_000) return "checkpoint";
  return "running";
}

function clampWaitMs(waitMs: unknown, remainingMs: number) {
  if (!Number.isInteger(waitMs) || (waitMs as number) < 0) return waitMs;
  const cap = Math.max(0, remainingMs - TURN_BUDGET_DEFAULTS.finalizationReserveMs);
  return Math.max(0, Math.min(waitMs as number, Math.floor(cap)));
}

function noticeFor({ stage, cutoffMinutes, warningMinutes,checkpointMinutes,elapsedMs, remainingMs, source, firstNotice }: BudgetNoticeOptions): string | null {
  const elapsedMin = Math.max(0, elapsedMs / 60_000);
  const remainingMin = Math.max(0, remainingMs / 60_000);
  const timing=source==="fallback"?" (shared fallback estimate, not an identified turn)":"";
  const prefix="[Equinox Local · Turn Budget] ";
  if(firstNotice){
    const origin=source==="native"?"observed native generation":source==="browser"?"observed browser generation":"first uncorrelated tool use";
    return `${prefix}${cutoffMinutes}m local safety budget from ${origin}${timing}. At ${warningMinutes}m avoid new long work; ${checkpointMinutes}m checkpoint; ${cutoffMinutes}m final. If unfinished: task_checkpoint(auto_continue=true), then normal final.`;
  }
  if(stage==="checkpoint")return `${prefix}About ${remainingMin.toFixed(1)}m remain${timing}. Finish the bounded step; avoid new long work; retain active process IDs.`;
  if(stage==="finalize")return `${prefix}CHECKPOINT WINDOW: ${remainingMin.toFixed(1)}m remain (${elapsedMin.toFixed(1)}m elapsed)${timing}. Save safe state and process IDs; if unfinished arm auto_continue and send a normal final. Avoid long waits.`;
  if(stage==="overdue")return `${prefix}SAFETY CUTOFF REACHED (${cutoffMinutes}m)${timing}. Stop substantial work, save task_checkpoint(auto_continue=true) if needed, then send a normal final immediately.`;
  return null;
}

function appendNotice(result: unknown, notice: string) {
  if (!notice || !result || typeof result !== "object") return result;
  const typedResult = result as BudgetResult;
  const content = Array.isArray(typedResult.content) ? typedResult.content.map((item) => ({ ...item })) : [];
  const textIndex = content.findIndex((item) => item?.type === "text" && typeof item.text === "string");
  if (textIndex >= 0) content[textIndex]!.text = `${content[textIndex]!.text}\n\n${notice}`;
  else content.push({ type: "text", text: notice });
  const next = { ...typedResult, content };
  if (typedResult.structuredContent && typeof typedResult.structuredContent === "object" && typeof typedResult.structuredContent.text === "string") {
    next.structuredContent = { ...typedResult.structuredContent, text: `${typedResult.structuredContent.text}\n\n${notice}` };
  }
  return next;
}

// A native turn is keyed by its exact tab and observed turn pair, not its mutable start timestamp.
// Never expose this key via public status or derive it from a title.
function exactNativeKey(value: TurnIdentityInput, timestamp: number): string | null {
  const { nativeInstanceId, nativeTabId, conversationId, userEpoch, assistantTurnKey, generationStartedAtMs } = value;
  const id = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 200;
  if (value.browserContext !== "native" || typeof nativeInstanceId !== "string" || !/^native-[a-f0-9-]{36}$/u.test(nativeInstanceId)
    || !Number.isSafeInteger(nativeTabId) || Number(nativeTabId) < 1 || !id(conversationId) || !id(userEpoch) || !id(assistantTurnKey)
    || generationStartedAtMs !== null && generationStartedAtMs !== undefined
      && (!Number.isSafeInteger(generationStartedAtMs) || Number(generationStartedAtMs) <= 0
        || Number(generationStartedAtMs) > timestamp + 1_000 || timestamp - Number(generationStartedAtMs) > 2 * 60 * 60_000)) return null;
  // Generation start is mutable observation data, not identity. A stable key
  // lets every poll and tool result join the same turn even if its first
  // timestamp arrives a little later than the initial DOM observation.
  return "native:" + JSON.stringify([nativeInstanceId, nativeTabId, conversationId, userEpoch, assistantTurnKey]);
}

export function createTurnBudgetController({ settingsPath = defaultTurnBudgetSettingsPath(), fsImpl = fs, now = () => Date.now(),
  getRequestId = () => null, resolveTurnIdentity = async () => null }: TurnBudgetControllerOptions = {}) {
  let settings = normalizeTurnBudgetSettings();
  const budgets = new Map<string, ActiveBudget>();
  const maxBudgets = 128;
  const completedRetentionMs = 2 * 60 * 60_000;
  const maxTurnAgeMs = 2 * 60 * 60_000;

  async function initialize() { settings = await readSettingsFile(settingsPath, fsImpl); return snapshot(); }
  let settingsWrite: Promise<unknown> = Promise.resolve();
  function updateSettings(next: unknown) {
    const normalized = normalizeTurnBudgetSettings(next);
    const write = settingsWrite.then(async () => {
      const parent = path.dirname(settingsPath);
      await fsImpl.mkdir(parent, { recursive: true, mode: 0o700 });
      await fsImpl.chmod(parent, 0o700).catch(() => {});
      const tempPath = `${settingsPath}.${randomBytes(8).toString("hex")}.tmp`;
      try {
        await fsImpl.writeFile(tempPath, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600, flag: "wx" });
        await fsImpl.rename(tempPath, settingsPath);
      } finally { await fsImpl.unlink(tempPath).catch(() => {}); }
      settings = normalized;
      if (!settings.enabled) budgets.clear();
      return snapshot();
    });
    settingsWrite = write.catch(() => {});
    return write;
  }
  function pruneBudgets(timestamp = now()) {
    for (const [key, budget] of budgets) {
      if (budget.nativeInstanceId && timestamp - budget.lastObservedAtMs >= 5_000) budget.active = false;
      const fallbackExpired = budget.source === "fallback"
        && timestamp - budget.lastInvocationAtMs >= settings.fallbackResetMinutes * 60_000;
      const completedExpired = !budget.active && timestamp - budget.lastInvocationAtMs >= completedRetentionMs;
      const tooOld = timestamp - budget.startedAtMs >= maxTurnAgeMs && timestamp - budget.lastInvocationAtMs >= completedRetentionMs;
      if (fallbackExpired || completedExpired || tooOld) budgets.delete(key);
    }
    while (budgets.size > maxBudgets) {
      const oldestInactive = [...budgets].find(([, budget]) => !budget.active);
      budgets.delete((oldestInactive ?? budgets.entries().next().value!)[0]);
    }
  }
  function markIdleContexts(contexts: readonly string[]) {
    if (!contexts.length) return;
    for (const budget of budgets.values()) {
      if (budget.browserContext && contexts.includes(budget.browserContext)) budget.active = false;
    }
  }
  function identityFromInput(value: TurnIdentityInput, timestamp: number): ActiveIdentity | null {
    const userEpoch = typeof value.userEpoch === "string" && value.userEpoch ? value.userEpoch : null;
    const assistantTurnKey = typeof value.assistantTurnKey === "string" && value.assistantTurnKey ? value.assistantTurnKey : null;
    if (!userEpoch && !assistantTurnKey) return null;
    const browserContext = typeof value.browserContext === "string" ? value.browserContext : "unknown";
    const conversationId = typeof value.conversationId === "string" && value.conversationId ? value.conversationId : "unknown";
    const turnKey = JSON.stringify([userEpoch, assistantTurnKey]);
    const nativeIdentity = browserContext === "native" && typeof value.nativeInstanceId === "string"
      && /^native-[a-f0-9-]{36}$/u.test(value.nativeInstanceId) && Number.isSafeInteger(value.nativeTabId) && Number(value.nativeTabId) > 0;
    const nativeKey = exactNativeKey(value, timestamp);
    const nativeInstanceId = nativeIdentity ? value.nativeInstanceId as string : null;
    const nativeTabId = nativeIdentity ? Number(value.nativeTabId) : null;
    const browserInstanceId = typeof value.browserInstanceId === "string" ? value.browserInstanceId : "unknown";
    const tabId = Number.isSafeInteger(value.tabId) ? Number(value.tabId) : "unknown";
    const key = nativeKey ?? (nativeIdentity
      ? `native:${JSON.stringify([nativeInstanceId,nativeTabId,conversationId,turnKey])}`
      : `${browserContext}:${browserInstanceId}:${tabId}:${conversationId}:${turnKey}`);
    const startedAt = value.generationStartedAtMs;
    if (nativeIdentity && typeof startedAt === "number"
      && (!Number.isSafeInteger(startedAt) || startedAt <= 0 || startedAt > timestamp + 1_000 || timestamp - startedAt > maxTurnAgeMs)) return null;
    const generationStartedAtMs = typeof startedAt === "number" && Number.isSafeInteger(startedAt)
      && startedAt > 0 && startedAt <= timestamp + 1_000 && timestamp - startedAt <= maxTurnAgeMs ? Math.min(startedAt,timestamp) : null;
    return Object.freeze({
      key, browserContext, generationStartedAtMs,
      title: typeof value.title === "string" ? value.title.slice(0, 160) : "ChatGPT",
      nativeInstanceId, nativeTabId,
    });
  }
  function ensureBudget(identity: ActiveIdentity, timestamp: number): ActiveBudget {
    // A verified generation supersedes an unattributed fallback; never resume
    // that fallback later as though it belonged to this identified turn.
    for (const [key, existing] of budgets) if (existing.source === "fallback") budgets.delete(key);
    let budget = budgets.get(identity.key);
    if (!budget) {
      budget = {
        key: identity.key, source: identity.browserContext === "native" ? "native" : "browser",
        browserContext: identity.browserContext, title: identity.title,
        nativeInstanceId: identity.nativeInstanceId, nativeTabId: identity.nativeTabId,
        startedAtMs: identity.generationStartedAtMs ?? timestamp, lastInvocationAtMs: timestamp,
        lastObservedAtMs: timestamp, active: true, notices: new Set(),
      };
      budgets.set(identity.key, budget);
    } else {
      if (identity.generationStartedAtMs !== null && identity.generationStartedAtMs < budget.startedAtMs) {
        budget.startedAtMs = identity.generationStartedAtMs;
      }
      budget.title = identity.title;
      budget.active = true;
      budget.lastObservedAtMs = timestamp;
      budgets.delete(identity.key);
      budgets.set(identity.key, budget);
    }
    pruneBudgets(timestamp);
    return budget;
  }
  function ensureFallback(timestamp: number): ActiveBudget {
    // Keep the legacy single fallback for transports without tab evidence.
    const key = "fallback:anonymous";
    let budget = budgets.get(key);
    if (!budget || timestamp - budget.lastInvocationAtMs >= settings.fallbackResetMinutes * 60_000) {
      budget = {
        key, source: "fallback", browserContext: null, title: null, nativeInstanceId: null, nativeTabId: null,
        startedAtMs: timestamp, lastInvocationAtMs: timestamp, lastObservedAtMs: timestamp, active: true, notices: new Set(),
      };
      budgets.set(key, budget);
    } else {
      budget.active = true;
      budget.lastInvocationAtMs = timestamp;
      budgets.delete(key);
      budgets.set(key, budget);
    }
    pruneBudgets(timestamp);
    return budget;
  }
  async function resolveIdentitySafe(requestId: string | null): Promise<IdentityProbe> {
    try {
      const result = await resolveTurnIdentity(requestId) as TurnIdentityInput | null;
      if (!result || typeof result !== "object") return Object.freeze({ status: "unknown" });
      if (result.status === "ambiguous") return Object.freeze({ status: "ambiguous" });
      if (result.status === "idle") {
        const idleContexts = Array.isArray(result.idleContexts)
          ? result.idleContexts.filter((value) => value === "agent" || value === "user" || value === "native")
          : [];
        return Object.freeze({ status: "idle", idleContexts: Object.freeze([...new Set(idleContexts)]), pinned: result.pinned === true });
      }
      const identity = identityFromInput(result, now());
      if (!identity) return Object.freeze({ status: "unknown" });
      return Object.freeze({ status: "active", identity });
    } catch {
      return Object.freeze({ status: "unknown" });
    }
  }
  async function prepareInvocation(toolName: string, input: unknown) {
    const timestamp = now();
    if (!settings.enabled) return Object.freeze({ input, firstNotice: false, waitClamped: false });
    pruneBudgets(timestamp);
    let requestId: string | null = null;
    try { requestId = getRequestId(); } catch { /* Missing request context stays unattributed. */ }
    const probe = await resolveIdentitySafe(requestId);
    if (probe.status === "ambiguous") {
      // Never attach an uncorrelated tool call to whichever tab happens to be visible.
      return Object.freeze({ input, firstNotice: false, waitClamped: false });
    }
    if (probe.status === "idle" && probe.pinned) {
      markIdleContexts(probe.idleContexts);
      return Object.freeze({ input, firstNotice: false, waitClamped: false });
    }
    if (probe.status === "idle") markIdleContexts(probe.idleContexts);
    const budget = probe.status === "active"
      ? ensureBudget(probe.identity, timestamp)
      : ensureFallback(timestamp);
    const prepared=prepareWithBudget(toolName,input,budget);
    const admissionAt=now();
    const operation=input&&typeof input==="object"?(input as BudgetInvocation).operation:null;
    if(toolName!=="runtime_call"||!(operation==="parallel_batch"||operation==="read_batch"))return prepared;
    // This closure belongs only to the just-admitted batch. The first
    // concurrent wave may reuse its timing budget, never another request's
    // identity. Do not refresh lastObservedAt or guess a new owner. If the
    // budget was retired/replaced, changed/disabled, or the wave is delayed,
    // run the ordinary fresh observation path.
    const prepareRelated=async(relatedTool:string,relatedInput:unknown)=>{
      const at=now();
      pruneBudgets(at);
      let sameRequest=false;
      try {sameRequest=getRequestId()===requestId;}catch{/* unattributed changed context */}
      if(!settings.enabled||!sameRequest||!budget.active||budgets.get(budget.key)!==budget||at-admissionAt>1000)
        return prepareInvocation(relatedTool,relatedInput);
      return prepareWithBudget(relatedTool,relatedInput,budget);
    };
    return Object.freeze({...prepared,prepareRelated});
  }
  function prepareWithBudget(toolName:string,input:unknown,budget:ActiveBudget){
    const admittedAt = now();
    budget.lastInvocationAtMs = admittedAt;
    const elapsedMs = Math.max(0, admittedAt - budget.startedAtMs);
    const remainingMs = Math.max(0, settings.cutoffMinutes * 60_000 - elapsedMs);
    let adjustedInput = input;
    let waitClamped = false;
    if (toolName === "runtime_call" && input && typeof input === "object" && (input as BudgetInvocation).arguments && typeof (input as BudgetInvocation).arguments === "object") {
      const args = (input as BudgetInvocation).arguments!;
      const operation = (input as BudgetInvocation).operation;
      const defaultWait = operation === "terminal_exec" || operation === "process_wait" ? 30_000
        : operation === "process_logs" || operation === "terminal_read" ? 0 : undefined;
      const originalWait = args.wait_ms ?? defaultWait;
      const adjustedWait = defaultWait === undefined ? originalWait : clampWaitMs(originalWait, remainingMs);
      if (Number.isInteger(originalWait) && Number.isInteger(adjustedWait) && (adjustedWait as number) < (originalWait as number)) {
        adjustedInput = { ...input, arguments: { ...(input as BudgetInvocation).arguments, wait_ms: adjustedWait } };
        waitClamped = true;
      }
    }
    return Object.freeze({ input: adjustedInput, firstNotice: !budget.notices.has("start"), waitClamped, budgetKey: budget.key });
  }
  function decorateResult(result: unknown, context: BudgetContext = {}) {
    if (!settings.enabled || !context.budgetKey) return result;
    const budget = budgets.get(context.budgetKey);
    if (!budget) return result;
    const timestamp = now();
    budget.lastInvocationAtMs = timestamp;
    const elapsedMs = Math.max(0, timestamp - budget.startedAtMs);
    const cutoffMs = settings.cutoffMinutes * 60_000;
    const remainingMs = Math.max(0, cutoffMs - elapsedMs);
    const stage = stageForElapsed(elapsedMs, settings);
    const notices = [];
    if (context.firstNotice && !budget.notices.has("start")) {
      budget.notices.add("start");
      notices.push(noticeFor({ stage, cutoffMinutes: settings.cutoffMinutes, warningMinutes: settings.warningMinutes,
        checkpointMinutes: settings.checkpointMinutes, elapsedMs, remainingMs, source: budget.source, firstNotice: true }));
    }
    if (stage !== "running" && !budget.notices.has(stage)) {
      budget.notices.add(stage);
      notices.push(noticeFor({ stage, cutoffMinutes: settings.cutoffMinutes, warningMinutes: settings.warningMinutes,
        checkpointMinutes: settings.checkpointMinutes, elapsedMs, remainingMs, source: budget.source, firstNotice: false }));
    }
    if (context.waitClamped) notices.push("[Equinox Local · Turn Budget] A requested blocking wait was shortened so control returns before the safety cutoff.");
    return appendNotice(result, notices.filter(Boolean).join("\n"));
  }
  async function refreshSnapshot() {
    if (!settings.enabled) return snapshot();
    const timestamp = now();
    pruneBudgets(timestamp);
    const probe = await resolveIdentitySafe(null);
    if (probe.status === "active") ensureBudget(probe.identity, timestamp);
    else if (probe.status === "idle") markIdleContexts(probe.idleContexts);
    return snapshot();
  }

  function snapshot() {
    const timestamp = now();
    pruneBudgets(timestamp);
    const base = {
      enabled: settings.enabled, cutoffMinutes: settings.cutoffMinutes, warningMinutes: settings.warningMinutes,
      checkpointMinutes: settings.checkpointMinutes, fallbackResetMinutes: settings.fallbackResetMinutes,
      autoContinueMaxHops: settings.autoContinueMaxHops, managedChatLimit: settings.managedChatLimit, workerLimit: settings.workerLimit,
    };
    const activeTurns = settings.enabled ? [...budgets.values()].filter(budget => budget.active).map(budget => {
      const elapsedMs = Math.max(0, timestamp - budget.startedAtMs);
      return Object.freeze({
        source: budget.source, browserContext: budget.browserContext, title: budget.title,
        startedAt: new Date(budget.startedAtMs).toISOString(), elapsedMs,
        remainingMs: Math.max(0, settings.cutoffMinutes * 60_000 - elapsedMs), stage: stageForElapsed(elapsedMs, settings),
      });
    }) : [];
    return Object.freeze({ ...base, active: activeTurns.length === 1 ? activeTurns[0] : null, activeTurns: Object.freeze(activeTurns) });
  }
  function nativeRemainingMs(observation: TurnIdentityInput): number | null {
    if (!settings.enabled) return null;
    const timestamp = now();
    const identity = identityFromInput({ ...observation, browserContext: "native" }, timestamp);
    if (!identity?.nativeInstanceId || !identity.nativeTabId) {
      if (typeof observation.nativeInstanceId === "string" && Number.isSafeInteger(observation.nativeTabId)) {
        for (const budget of budgets.values()) {
          if (budget.nativeInstanceId === observation.nativeInstanceId && budget.nativeTabId === observation.nativeTabId) budget.active = false;
        }
      }
      return null;
    }
    if (observation.generationActive !== true) {
      for (const budget of budgets.values()) {
        if (budget.nativeInstanceId === identity.nativeInstanceId && budget.nativeTabId === identity.nativeTabId) budget.active = false;
      }
      return null;
    }
    const budget = ensureBudget(identity, timestamp);
    budget.active = true;
    budget.lastObservedAtMs = timestamp;
    return Math.max(0, settings.cutoffMinutes * 60_000 - Math.max(0, timestamp - budget.startedAtMs));
  }
  return Object.freeze({ initialize, updateSettings, prepareInvocation, decorateResult, refreshSnapshot, snapshot, nativeRemainingMs });
}

export const __test = Object.freeze({ normalizeSettings:normalizeTurnBudgetSettings, stageForElapsed, clampWaitMs, appendNotice });
