import fs from "node:fs/promises";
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
type BudgetSource = "browser" | "fallback";
type ActiveBudget = {
  key: string;
  source: BudgetSource;
  browserContext: string | null;
  title: string | null;
  startedAtMs: number;
  lastInvocationAtMs: number;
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
};
type ActiveIdentity = {
  key: string;
  browserContext: string;
  generationStartedAtMs: number | null;
  title: string;
  nativeProof: string | null;
};
type IdentityProbe =
  | Readonly<{status: "unknown"}>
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
type FileSystem = Pick<typeof fs, "readFile" | "mkdir" | "chmod" | "writeFile">;
type TurnBudgetControllerOptions = {
  settingsPath?: string;
  fsImpl?: FileSystem;
  now?: () => number;
  resolveTurnIdentity?: () => Promise<unknown>;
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
  if (firstNotice) return `[Equinox Local · Turn Budget] This assistant turn has a ${cutoffMinutes}-minute safety cutoff starting ${source === "browser" ? "when Equinox Browser first observed ChatGPT generation (independent of the first Local tool call)" : "from the first Equinox Local use (fallback mode)"}. At elapsed minute ${warningMinutes}, avoid new long work; at ${checkpointMinutes}, prepare checkpoint; by ${cutoffMinutes}, prioritize final. For unfinished work, save task_checkpoint with auto_continue=true and send a normal final response.`;
  if (stage === "checkpoint") return `[Equinox Local · Turn Budget] About ${remainingMin.toFixed(1)} minutes remain before the ${cutoffMinutes}-minute safety cutoff. Avoid starting new long work. Finish the current bounded step; keep any running process ID for the next checkpoint.`;
  if (stage === "finalize") return `[Equinox Local · Turn Budget] CHECKPOINT WINDOW: about ${remainingMin.toFixed(1)} minutes remain before the ${cutoffMinutes}-minute safety cutoff (${elapsedMin.toFixed(1)}m elapsed). Prepare and save the current safe checkpoint now. Preserve active process IDs; if work remains, arm auto_continue and send a normal final response. Avoid long tool waits.`;
  if (stage === "overdue") return `[Equinox Local · Turn Budget] SAFETY CUTOFF REACHED (${cutoffMinutes}m). Do not start or continue substantial work. Persist task_checkpoint with auto_continue=true if needed, then send the user a normal final response immediately.`;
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

// The native display uses the full observed pair, instance and generation start.
// Never expose this key via public status or derive it from a title.
function exactNativeKey(value: TurnIdentityInput, timestamp: number): string | null {
  const { nativeInstanceId, nativeTabId, conversationId, userEpoch, assistantTurnKey, generationStartedAtMs } = value;
  const id = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 200;
  if (value.browserContext !== "native" || typeof nativeInstanceId !== "string" || !/^native-[a-f0-9-]{36}$/u.test(nativeInstanceId)
    || !Number.isSafeInteger(nativeTabId) || Number(nativeTabId) < 1 || !id(conversationId) || !id(userEpoch) || !id(assistantTurnKey)
    || !Number.isSafeInteger(generationStartedAtMs) || Number(generationStartedAtMs) <= 0 || Number(generationStartedAtMs) > timestamp
    || timestamp - Number(generationStartedAtMs) > 2 * 60 * 60_000) return null;
  return "native:" + JSON.stringify([nativeInstanceId, nativeTabId, conversationId, userEpoch, assistantTurnKey, generationStartedAtMs]);
}

export function createTurnBudgetController({ settingsPath = defaultTurnBudgetSettingsPath(), fsImpl = fs, now = () => Date.now(), resolveTurnIdentity = async () => null }: TurnBudgetControllerOptions = {}) {
  let settings = normalizeTurnBudgetSettings();
  let active: ActiveBudget | null = null;
  let nativeProof: {budgetKey: string; exactKey: string; observedAt: number} | null = null;

  async function initialize() { settings = await readSettingsFile(settingsPath, fsImpl); return snapshot(); }
  async function updateSettings(next: unknown) {
    const normalized = normalizeTurnBudgetSettings(next);
    const parent = path.dirname(settingsPath);
    await fsImpl.mkdir(parent, { recursive: true, mode: 0o700 });
    await fsImpl.chmod(parent, 0o700).catch(() => {});
    await fsImpl.writeFile(settingsPath, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 });
    await fsImpl.chmod(settingsPath, 0o600).catch(() => {});
    settings = normalized;
    if (!settings.enabled) { active = null; nativeProof = null; }
    return snapshot();
  }
  function expireStaleFallback(timestamp = now()) {
    if (
      active?.source === "fallback" &&
      timestamp - active.lastInvocationAtMs >= settings.fallbackResetMinutes * 60_000
    ) {
      active = null;
      return true;
    }
    return false;
  }

  async function resolveIdentitySafe(): Promise<IdentityProbe> {
    try {
      const result = await resolveTurnIdentity() as TurnIdentityInput | null;
      if (!result || typeof result !== "object") return Object.freeze({ status: "unknown" });
      if (result.status === "idle") {
        const idleContexts = Array.isArray(result.idleContexts)
          ? result.idleContexts.filter((value) => value === "agent" || value === "user" || value === "native")
          : [];
        return Object.freeze({ status: "idle", idleContexts: Object.freeze([...new Set(idleContexts)]), pinned: result.pinned === true });
      }
      const userEpoch = typeof result.userEpoch === "string" && result.userEpoch ? result.userEpoch : null;
      const assistantTurnKey = typeof result.assistantTurnKey === "string" && result.assistantTurnKey ? result.assistantTurnKey : null;
      if (!userEpoch && !assistantTurnKey) return Object.freeze({ status: "unknown" });
      const time = now();
      const startedAt = result.generationStartedAtMs;
      const generationStartedAtMs = typeof startedAt === "number" && Number.isSafeInteger(startedAt)
        && startedAt > 0 && startedAt <= time && time - startedAt <= 2 * 60 * 60_000
        ? startedAt : null;
      const context = (result.browserContext || "unknown") as string;
      const conversationId = (result.conversationId || "unknown") as string;
      const turnKey = userEpoch ? `user:${userEpoch}` : `assistant:${assistantTurnKey}`;
      const nativeKey = exactNativeKey(result, time);
      return Object.freeze({
        status: "active",
        identity: Object.freeze({
          key: `${context}:${conversationId}:${turnKey}`,
          nativeProof: result.nativeMatchEligible === true ? nativeKey : null,
          browserContext: context,
          generationStartedAtMs,
          title: typeof result.title === "string" ? result.title.slice(0, 160) : "ChatGPT",
        }),
      });
    } catch {
      return Object.freeze({ status: "unknown" });
    }
  }
  async function resolveWithProof(): Promise<IdentityProbe> {
    const probe = await resolveIdentitySafe();
    nativeProof = probe.status === "active" && probe.identity.nativeProof
      ? {budgetKey: probe.identity.key, exactKey: probe.identity.nativeProof, observedAt: now()} : null;
    return probe;
  }
  function nativeRemainingMs(observation: TurnIdentityInput): number | null {
    const timestamp = now();
    if (!settings.enabled || active?.source !== "browser" || active.browserContext !== "native"
      || !nativeProof || timestamp - nativeProof.observedAt > 5_000
      || nativeProof.budgetKey !== active.key || exactNativeKey(observation, timestamp) !== nativeProof.exactKey) return null;
    return Math.max(0, settings.cutoffMinutes * 60_000 - Math.max(0, timestamp - active.startedAtMs));
  }
  function generationStart(identity: ActiveIdentity | null, timestamp: number) {
    return identity?.generationStartedAtMs ?? timestamp;
  }

  async function prepareInvocation(toolName: string, input: unknown) {
    const timestamp = now();
    if (!settings.enabled) { active = null; return Object.freeze({ input, firstNotice: false, waitClamped: false }); }
    expireStaleFallback(timestamp);
    const probe = await resolveWithProof();
    // A newly pinned idle conversation must revoke the stale browser timer
    // immediately, including on tool invocations between background polls.
    if (probe.status === "idle" && probe.pinned) {
      active = null;
      // A pinned-but-idle conversation is not an agent turn. In particular,
      // do not create a fallback budget just because a Local tool was called.
      return Object.freeze({ input, firstNotice: false, waitClamped: false });
    }
    if (active?.source === "browser" && probe.status === "idle"
      && probe.idleContexts.includes(active.browserContext as string)) active = null;
    const identity = probe.status === "active" ? probe.identity : null;
    if (identity) {
      if (!active || active.key !== identity.key) active = { key: identity.key, source: "browser", browserContext: identity.browserContext, title: identity.title, startedAtMs: generationStart(identity, timestamp), lastInvocationAtMs: timestamp, notices: new Set() };
      else if (identity.generationStartedAtMs && identity.generationStartedAtMs < active.startedAtMs) active.startedAtMs = identity.generationStartedAtMs;
    } else if (!active) {
      active = { key: `fallback:${timestamp}`, source: "fallback", browserContext: null, title: null, startedAtMs: timestamp, lastInvocationAtMs: timestamp, notices: new Set() };
    }
    const admittedAt=now();
    active.lastInvocationAtMs = admittedAt;
    const elapsedMs = Math.max(0, admittedAt - active.startedAtMs);
    const remainingMs = Math.max(0, settings.cutoffMinutes * 60_000 - elapsedMs);
    let adjustedInput = input;
    let waitClamped = false;
    if (toolName === "runtime_call" && input && typeof input === "object" && (input as BudgetInvocation).arguments && typeof (input as BudgetInvocation).arguments === "object") {
      const args=(input as BudgetInvocation).arguments!;
      const operation=(input as BudgetInvocation).operation;
      const defaultWait=operation==="terminal_exec"||operation==="process_wait"?30_000:
        operation==="process_logs"||operation==="terminal_read"?0:undefined;
      const originalWait = args.wait_ms ?? defaultWait;
      const adjustedWait = defaultWait===undefined?originalWait:clampWaitMs(originalWait, remainingMs);
      if (Number.isInteger(originalWait) && Number.isInteger(adjustedWait) && (adjustedWait as number) < (originalWait as number)) {
        adjustedInput = { ...input, arguments: { ...(input as BudgetInvocation).arguments, wait_ms: adjustedWait } };
        waitClamped = true;
      }
    }
    return Object.freeze({ input: adjustedInput, firstNotice: !active.notices.has("start"), waitClamped, budgetKey:active.key });
  }
  function decorateResult(result: unknown, context: BudgetContext = {}) {
    if (!settings.enabled || !active || context.budgetKey!==active.key) return result;
    const timestamp = now();
    active.lastInvocationAtMs = timestamp;
    const elapsedMs = Math.max(0, timestamp - active.startedAtMs);
    const cutoffMs = settings.cutoffMinutes * 60_000;
    const remainingMs = Math.max(0, cutoffMs - elapsedMs);
    const stage = stageForElapsed(elapsedMs, settings);
    const notices = [];
    if (context.firstNotice && !active.notices.has("start")) { active.notices.add("start"); notices.push(noticeFor({ stage, cutoffMinutes: settings.cutoffMinutes,warningMinutes:settings.warningMinutes,checkpointMinutes:settings.checkpointMinutes,elapsedMs, remainingMs, source: active.source, firstNotice: true })); }
    if (stage !== "running" && !active.notices.has(stage)) { active.notices.add(stage); notices.push(noticeFor({ stage, cutoffMinutes: settings.cutoffMinutes,warningMinutes:settings.warningMinutes,checkpointMinutes:settings.checkpointMinutes,elapsedMs, remainingMs, source: active.source, firstNotice: false })); }
    if (context.waitClamped) notices.push("[Equinox Local · Turn Budget] A requested blocking wait was shortened so control returns before the safety cutoff.");
    return appendNotice(result, notices.filter(Boolean).join("\n"));
  }
  async function refreshSnapshot() {
    if (!settings.enabled) return snapshot();
    const timestamp = now();
    expireStaleFallback(timestamp);
    const probe = await resolveWithProof();
    if (probe.status === "idle" && probe.pinned) {
      active = null;
      return snapshot();
    }
    if (probe.status === "active") {
      const identity = probe.identity;
      // Browser mode starts with an observed ChatGPT generation, independently
      // of agent tool calls. Fallback alone starts from first Local use.
      if (!active || active.source !== "browser" || active.key !== identity.key) {
        active = { key: identity.key, source: "browser", browserContext: identity.browserContext,
          title: identity.title, startedAtMs: generationStart(identity, timestamp), lastInvocationAtMs: timestamp, notices: new Set() };
      } else if (identity.generationStartedAtMs && identity.generationStartedAtMs < active.startedAtMs) {
        active.startedAtMs = identity.generationStartedAtMs;
      }
    } else if (active?.source === "browser" && probe.status === "idle" &&
        probe.idleContexts.includes(active.browserContext as string)) {
      active = null;
    }
    return snapshot();
  }

  function snapshot() {
    const timestamp = now();
    if (settings.enabled) expireStaleFallback(timestamp);
    const base = { enabled: settings.enabled, cutoffMinutes: settings.cutoffMinutes, warningMinutes:settings.warningMinutes,checkpointMinutes:settings.checkpointMinutes,fallbackResetMinutes: settings.fallbackResetMinutes, autoContinueMaxHops: settings.autoContinueMaxHops, managedChatLimit:settings.managedChatLimit,workerLimit:settings.workerLimit };
    if (!settings.enabled) return Object.freeze({ ...base, active: null });
    if (!active) return Object.freeze({ ...base, active: null });
    const elapsedMs = Math.max(0, timestamp - active.startedAtMs);
    const cutoffMs = settings.cutoffMinutes * 60_000;
    return Object.freeze({ ...base, active: Object.freeze({ source: active.source, browserContext: active.browserContext, title: active.title, startedAt: new Date(active.startedAtMs).toISOString(), elapsedMs, remainingMs: Math.max(0, cutoffMs - elapsedMs), stage: stageForElapsed(elapsedMs, settings) }) });
  }
  return Object.freeze({ initialize, updateSettings, prepareInvocation, decorateResult, refreshSnapshot, snapshot, nativeRemainingMs });
}

export const __test = Object.freeze({ normalizeSettings:normalizeTurnBudgetSettings, stageForElapsed, clampWaitMs, appendNotice });
