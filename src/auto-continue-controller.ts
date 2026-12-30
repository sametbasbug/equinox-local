import type {GoalState} from "./task-goal.js";
import type {SteeringState} from "./task-steering.js";
import {scheduledArmCanRun,type TaskSchedule} from "./task-schedule.js";
type BrowserContext = "agent" | "user" | "native";
type BrowserInstance = {
  ready?: boolean;
  nativeViewVisible?: boolean;
  nativeViewAvailable?: boolean;
  extension?: { instanceId?: string; capabilityVersions?: { autoContinue?: number } };
  host?: { instanceId?: string };
};
type BrowserTarget = {
  browserContext: BrowserContext;
  browserInstanceId: string;
  mode: string;
  tabId: number;
  conversationId: string;
  canonicalUrl: string;
  title?: string | undefined;
  userEpoch: string;
  assistantTurnKey: string;
  autoContinueVersion?: number | undefined;
};
type BoundChat = Pick<BrowserTarget, "browserContext" | "browserInstanceId" | "tabId" | "conversationId" | "canonicalUrl">;
type Continuation = {
  continuationId: string;
  steeringOnly?: boolean;
  status: string;
  expiresAt: string;
  checkpointRevision: number;
  target: BrowserTarget | null;
  chainId: string | null;
  hop: number;
  goalDirected?: boolean;
};
type Task = {
  taskId: string;
  checkpointRevision: number;
  status: string;
  title: string;
  chatBinding: BoundChat | null;
  continuation: Continuation | null;
  schedule?: TaskSchedule;
  goal?:GoalState;
};
type TargetResponse = {
  mode?: string;
  status?: string;
  reason?: string;
  target?: Partial<BrowserTarget> & {generationActive?: boolean};
};
type BrowserTab = {id?: unknown; tabId?: unknown; url?: string};
type InspectedTurn = {
  tabId?: number;
  canonicalUrl?: string;
  conversationId?: string;
  userEpoch?: string;
  assistantTurnKey?: string;
  generationActive?: boolean;
  composerReady?: boolean;
  composerEmpty?: boolean;
  title?: string;
};
type CapsuleStore = {
  readInternal: (taskId: string) => Promise<Task>;
  read: (taskId: string) => Promise<unknown>;
  bindChat: (args: {taskId: string; binding: BoundChat;expectedBinding?:BoundChat|null;expectedRevision?:number}) => Promise<unknown>;
  rebindChat: (args: {taskId: string; expectedBinding: BoundChat | null; binding: BoundChat}) => Promise<unknown>;
  reacquireScheduledChat: (args: {taskId:string;expectedBinding:BoundChat;binding:BoundChat;occurrenceId:string}) => Promise<unknown>;
  armContinuation: (args: {taskId: string; ttlMinutes: number; chainId: string | null; hop: number; target: BrowserTarget; expectedRevision?: number|undefined; steeringOnly?:boolean;goalDirected?:boolean;scheduledOccurrenceId?:string|undefined;assertAllowed?:()=>void;allowInitialBinding?:boolean}) => Promise<Task>;
  queuedSteeringTasks: () => Promise<string[]>;
  cancelContinuation: (taskId: string, reason: string, expectedContinuationId?: string) => Promise<unknown>;
  expireContinuation: (taskId: string, continuationId: string) => Promise<unknown>;
  reserveContinuationDelivery: (taskId:string,continuationId:string,validate?:(candidate:{checkpointRevision:number;steering?:SteeringState;goal?:GoalState;schedule?:TaskSchedule})=>void) => Promise<{checkpointRevision:number;steering?:SteeringState;goal?:GoalState;schedule?:TaskSchedule}>;
  settleContinuationDelivery: (taskId: string, continuationId: string, status: string, reason?: string) => Promise<unknown>;
  settleScheduledBeforeDispatch: (taskId:string,continuationId:string,expectedScheduleRevision:number,retry:boolean) => Promise<unknown>;
  reconcileContinuationsAfterRestart: () => Promise<{resumable: Task[]; retired: unknown[]}>;
};
type BrowserBridge = {
  snapshot: (target?:{browserContext:string;browserInstanceId?:string}) => {contexts?: Record<string, BrowserInstance>};
  call: (method: string, args: object, opts: {context: string; timeoutMs: number}) => Promise<unknown>;
};
type AgentControl = {
  snapshot: () => {paused: boolean;pauseCount?:number};
  assertMutationAllowed: (reason: string) => void;
};
type AutoContinueEvent = {
  component: string; type: string; severity: string; status: string; message: string;
  details: Record<string, unknown>;
};
type ControllerOptions = {
  store: CapsuleStore;
  browserBridge: BrowserBridge;
  agentControl: AgentControl;
  onEvent?: ((event: AutoContinueEvent) => unknown) | null;
  now?: () => number;
  setTimeoutImpl?: typeof setTimeout;
  clearTimeoutImpl?: typeof clearTimeout;
  pollMs?: number;
  quietMs?: number;
  getMaxChainHops?: () => number;
  beforeGoalDelivery?:(taskId:string,continuationId:string)=>Promise<"wait"|"ready">;
};
type AutoContinueController = {
  arm: (args: {taskId: string; ttlMinutes?: number}) => Promise<Task>;
  armBound: (args: {taskId: string; ttlMinutes?: number; preferredContext?: BrowserContext; expectedRevision?: number|undefined; expectedBinding?: BoundChat; allowCurrentTargetSelection?:boolean; steeringOnly?:boolean; goalDirected?:boolean; scheduledOccurrenceId?:string}) => Promise<Task>;
  cancel: (taskId: string, reason?: string) => Promise<unknown>;
  pollSteering: () => Promise<void>;
  start: () => Promise<{resumed: number; retired: number}>;
  shutdown: () => Promise<void>;
  resolveTarget: (preferredContext?: BrowserContext) => Promise<BrowserTarget>;
  resolveBoundTarget: (taskId: string, preferredContext?: BrowserContext) => Promise<BrowserTarget>;
  captureBinding: (taskId: string, preferredContext?: BrowserContext,expectedRevision?:number) => Promise<unknown>;
  rebindCurrent: (taskId: string, preferredContext?: BrowserContext) => Promise<unknown>;
};

const REQUIRED_AUTO_CONTINUE_VERSION = 1;
const DEFAULT_POLL_MS = 600;
const DEFAULT_QUIET_MS = 1_200;
const IDENTITY_RECOVERY_MS = 5_000;
const RESTART_RECONNECT_MS = 30_000;
const NATIVE_RESTART_RECONNECT_MS = 120_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function continuationPrompt(taskId: string, checkpointRevision: number): string {
  return [
    `Continue task ${taskId} from checkpoint ${checkpointRevision}.`,
    "Read the latest Equinox Local Task Capsule and continue its objective from the safe checkpoint.",
  ].join(" ");
}

function extensionAutoContinueVersion(contextSnapshot: BrowserInstance | undefined): number {
  return Number(contextSnapshot?.extension?.capabilityVersions?.autoContinue) || 0;
}

export function createAutoContinueController({
  store,
  browserBridge,
  agentControl,
  onEvent = null,
  now = () => Date.now(),
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
  pollMs = DEFAULT_POLL_MS,
  quietMs = DEFAULT_QUIET_MS,
  getMaxChainHops = () => 20,
  beforeGoalDelivery,
}: ControllerOptions = {} as ControllerOptions): AutoContinueController {
  if (!store || !browserBridge?.call || !browserBridge?.snapshot || !agentControl?.snapshot || !agentControl?.assertMutationAllowed) {
    throw new Error("Auto Continue controller dependencies are missing.");
  }
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const quietSince = new Map<string, number>();
  const identityMissingSince = new Map<string, number>();
  // Only one classified, read-only timeout retry per armed delivery.
  const inspectRetries = new Set<string>();
  const restartReconnectUntil = new Map<string, number>();
  const reconnectWaiting = new Set<string>();
  const activeDeliveries = new Set<string>();
  const inFlightTicks = new Set<Promise<void>>();
  let stopped = true;
  let steeringPoll: Promise<void> | undefined;
  let steeringCursor = 0;

  const emit = (event: AutoContinueEvent): void => {
    if (typeof onEvent === "function") void Promise.resolve(onEvent(event)).catch(() => {});
  };

  const clearMonitor = (continuationId: string): void => {
    const timer = timers.get(continuationId);
    if (timer) clearTimeoutImpl(timer);
    timers.delete(continuationId);
    quietSince.delete(continuationId);
    identityMissingSince.delete(continuationId);
    inspectRetries.delete(continuationId);
    restartReconnectUntil.delete(continuationId);
    reconnectWaiting.delete(continuationId);
  };

  const schedule = (taskId: string, continuationId: string, delayMs = pollMs): void => {
    if (stopped || timers.has(continuationId)) return;
    const timer = setTimeoutImpl(() => {
      timers.delete(continuationId);
      const run = Promise.resolve().then(() => tick(taskId, continuationId));
      inFlightTicks.add(run);
      void run.then(
        () => inFlightTicks.delete(run),
        () => inFlightTicks.delete(run),
      );
    }, delayMs);
    timer?.unref?.();
    timers.set(continuationId, timer);
  };

  const callContext = async (context: string, method: string, args: object, timeoutMs = 5_000): Promise<unknown> => (
    browserBridge.call(method, args, { context, timeoutMs })
  );

  const resolveTarget = async (preferredContext?: BrowserContext): Promise<BrowserTarget> => {
    const snapshot = browserBridge.snapshot();
    const contexts: {context: BrowserContext; instanceId: string | null; result: TargetResponse}[] = [];
    const outdated: BrowserContext[] = [];
    for (const context of ["agent", "user", "native"] as const) {
      if (preferredContext && context !== preferredContext) continue;
      const state = snapshot?.contexts?.[context];
      if (!state?.ready) continue;
      if (extensionAutoContinueVersion(state) < REQUIRED_AUTO_CONTINUE_VERSION) {
        outdated.push(context);
        continue;
      }
      try {
        const result = await callContext(context, "continuation.target.resolve", {}) as TargetResponse;
        contexts.push({ context, instanceId: state.extension?.instanceId || state.host?.instanceId || null, result });
      } catch (error) {
        contexts.push({ context, instanceId: state.extension?.instanceId || null, result: { mode: "task-tab", status: "error", reason: errorMessage(error) } });
      }
    }

    const pinned = contexts.filter((item) => item.result?.mode === "pinned");
    if (pinned.length > 1) throw new Error("Auto Continue is pinned in more than one Chrome profile. Keep only one explicit pin.");
    let selected: (typeof contexts)[number] | null = null;
    if (pinned.length === 1) {
      if (pinned[0]!.result?.status !== "ready") {
        throw new Error(`Pinned Auto Continue target is not ready: ${pinned[0]!.result?.reason || pinned[0]!.result?.status || "unknown"}.`);
      }
      selected = pinned[0]!;
    } else {
      const ready = contexts.filter((item) => item.result?.mode === "task-tab" && item.result?.status === "ready");
      if (ready.length !== 1) {
        if (ready.length > 1) throw new Error("More than one ChatGPT target is generating. Select the intended context explicitly or pin the Chrome conversation.");
        if (outdated.length > 0 && contexts.length === 0) throw new Error("Auto Continue requires the current Equinox Browser extension in the active Chrome profile.");
        throw new Error("Auto Continue could not identify exactly one generating ChatGPT conversation. Keep the intended task response generating.");
      }
      selected = ready[0]!;
    }

    const target = selected!.result?.target;
    if (!target || !target.generationActive || !target.userEpoch || !target.assistantTurnKey || !selected.instanceId) {
      throw new Error("Auto Continue target did not provide a complete generation identity.");
    }
    return {
      browserContext: selected!.context,
      browserInstanceId: selected!.instanceId!,
      mode: selected!.result.mode!,
      tabId: target.tabId!,
      conversationId: target.conversationId!,
      canonicalUrl: target.canonicalUrl!,
      title: target.title,
      userEpoch: target.userEpoch!,
      assistantTurnKey: target.assistantTurnKey!,
      autoContinueVersion: target.autoContinueVersion,
    };
  };

  // Explicit chat rebind must not inherit a stale Auto Continue pin from
  // the old conversation. Use already-shipped read-only Browser commands,
  // so rebind works without requiring a Chrome Web Store extension update.
  const resolveGeneratingTarget = async (preferredContext?: BrowserContext): Promise<BrowserTarget> => {
    const snapshot = browserBridge.snapshot();
    const candidates: BrowserTarget[] = [];
    for (const context of ["agent", "user", "native"] as const) {
      if (preferredContext && context !== preferredContext) continue;
      const state = snapshot?.contexts?.[context];
      if (!state?.ready) continue;
      const instanceId = state.extension?.instanceId || state.host?.instanceId;
      const version = extensionAutoContinueVersion(state);
      if (!instanceId || version < REQUIRED_AUTO_CONTINUE_VERSION) continue;
      if (context === "native") {
        try { candidates.push(await resolveTarget("native")); } catch { /* No generating native conversation. */ }
        continue;
      }
      const tabs = await callContext(context, "tabs.list", {}, 5_000) as BrowserTab[];
      const conversations = (Array.isArray(tabs) ? tabs : []).filter((tab) => {
        try {
          const url = new URL(String(tab.url || ""));
          return url.protocol === "https:" && url.hostname === "chatgpt.com" && !url.username && !url.password
            && !url.port && !url.search && !url.hash
            && /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9-]{8,160}\/?$/u.test(url.pathname);
        } catch { return false; }
      });
      if (conversations.length > 30) throw new Error("Too many open ChatGPT conversations to safely resolve a task rebind.");
      for (const tab of conversations) {
        const tabId = Number(tab.id ?? tab.tabId);
        if (!Number.isSafeInteger(tabId) || tabId < 1) continue;
        let inspected: InspectedTurn;
        try { inspected = await callContext(context, "continuation.inspect", {tabId}) as InspectedTurn; }
        catch { continue; }
        // The provider canonicalizes optional trailing slashes. Reject a
        // changed route without requiring raw Chrome URL string identity.
        const observedUrl = new URL(String(tab.url));
        const canonicalRoute = observedUrl.origin + observedUrl.pathname.replace(/\/$/u, "");
        if (!inspected?.generationActive || !inspected.userEpoch || !inspected.assistantTurnKey
          || !inspected.conversationId || !inspected.canonicalUrl || inspected.tabId !== tabId
          || inspected.canonicalUrl !== canonicalRoute) continue;
        candidates.push({browserContext:context,browserInstanceId:instanceId,mode:"task-tab",
          tabId,conversationId:inspected.conversationId,canonicalUrl:inspected.canonicalUrl,
          title:inspected.title,userEpoch:inspected.userEpoch,assistantTurnKey:inspected.assistantTurnKey,autoContinueVersion:version});
      }
    }
    if (candidates.length !== 1) throw new Error(candidates.length
      ? "Multiple ChatGPT conversations are generating; task rebind requires exactly one current conversation."
      : "No verified ChatGPT conversation is currently generating in the task's browser context.");
    return candidates[0]!;
  };

  const reacquireBoundTab = async ({ context, conversationId, canonicalUrl }: {context: BrowserContext; conversationId: string; canonicalUrl?:string}): Promise<{tabId: number; canonicalUrl: string}> => {
    const tabs = await callContext(context, "tabs.list", {}, 5_000) as BrowserTab[];
    const matches = (Array.isArray(tabs) ? tabs : []).filter((tab) => {
      try {
        const url = new URL(String(tab?.url || ""));
        const match = url.pathname.match(/\/c\/([^/]+)\/?$/u);
        return match?.[1] === conversationId&&(!canonicalUrl||
          (!url.username&&!url.password&&url.origin==="https://chatgpt.com"&&
            (url.origin+url.pathname).replace(/\/$/u,"")===canonicalUrl.replace(/\/$/u,"")));
      } catch {
        return false;
      }
    });
    if (matches.length !== 1) {
      if (matches.length > 1) throw new Error("More than one ChatGPT tab matches the task's exact conversation; Auto Continue will not guess.");
      throw new Error("The task's bound ChatGPT conversation is not open in the expected Browser context. If the user manually resumed this task in another conversation in the same context, use task_rebind_chat while that conversation is generating, then arm again.");
    }
    const tabId = Number(matches[0]?.id ?? matches[0]?.tabId);
    if (!Number.isInteger(tabId) || tabId < 1) throw new Error("The reacquired ChatGPT tab id is invalid.");
    return { tabId, canonicalUrl: String(matches[0]?.url || "") };
  };

  const resolveBoundTarget = async (taskId: string, preferredContext?: BrowserContext, requireBinding=false, exactOnly=false, requireIdle=false, scheduledOccurrenceId?:string): Promise<BrowserTarget> => {
    const task = await store.readInternal(taskId);
    const binding = requireBinding ? task.chatBinding : task.chatBinding || task.continuation?.target || null;
    if (!binding) {
      if(requireBinding)throw new Error("The task has no verified conversation binding.");
      return resolveTarget(preferredContext);
    }
    if (preferredContext && binding.browserContext !== preferredContext)
      throw new Error("The task is bound to another ChatGPT context. Use task_rebind_chat with the explicit context while the intended conversation is generating, then arm again.");
    const snapshot = browserBridge.snapshot(binding);
    const contextState = snapshot?.contexts?.[binding.browserContext];
    if (!contextState?.ready) throw new Error("The task's bound ChatGPT browser context is not connected.");
    const instanceId = contextState.extension?.instanceId || contextState.host?.instanceId || null;
    if (!instanceId || instanceId !== binding.browserInstanceId) throw new Error(binding.browserContext === "native"
      ? "The native Assistant instance changed. Open the task conversation, then use task_rebind_chat with chat_context native while its response is generating."
      : "The task's bound ChatGPT browser instance changed. Open the task conversation and checkpoint it again.");
    const autoContinueVersion = extensionAutoContinueVersion(contextState);
    if (autoContinueVersion < REQUIRED_AUTO_CONTINUE_VERSION) throw new Error("The task's bound browser needs the current Equinox Browser Auto Continue capability.");
    if(scheduledOccurrenceId&&contextState.nativeViewVisible===false&&contextState.nativeViewAvailable!==true)throw new Error("The bound native Chat conversation is not visible.");
    let tabId = binding.tabId;
    let canonicalUrl = binding.canonicalUrl;
    let inspected: InspectedTurn | null = null;
    try {
      inspected = await callContext(binding.browserContext, "continuation.inspect", { tabId }, requireIdle ? 1_000 : 5_000) as InspectedTurn;
    } catch {
      inspected = null;
    }
    const matchesScheduledTab=()=>inspected?.tabId===tabId&&inspected.canonicalUrl===binding.canonicalUrl.replace(/\/$/u,"");
    if (inspected?.conversationId !== binding.conversationId||(scheduledOccurrenceId&&!matchesScheduledTab())) {
      if(exactOnly)throw new Error("The conversation must retain its exact saved tab and instance.");
      if (binding.browserContext === "native") throw new Error("The bound native Chat conversation is not open.");
      const reacquired = await reacquireBoundTab({ context: binding.browserContext, conversationId: binding.conversationId,
        ...(scheduledOccurrenceId?{canonicalUrl:binding.canonicalUrl}:{}) });
      tabId = reacquired.tabId;
      canonicalUrl = reacquired.canonicalUrl || canonicalUrl;
      inspected = await callContext(binding.browserContext, "continuation.inspect", { tabId }) as InspectedTurn;
      if (inspected?.conversationId !== binding.conversationId) throw new Error("The reacquired ChatGPT tab no longer contains the expected conversation.");
      if(!scheduledOccurrenceId)await store.bindChat({ taskId,expectedBinding:task.chatBinding,expectedRevision:task.checkpointRevision,binding: {
        browserContext: binding.browserContext,
        browserInstanceId: instanceId,
        tabId,
        conversationId: binding.conversationId,
        canonicalUrl,
      } });
    }
    if(exactOnly&&(inspected?.tabId!==tabId||inspected.canonicalUrl!==canonicalUrl))
      throw new Error("The observed tab does not match the exact saved conversation.");
    if(requireIdle&&(inspected?.generationActive!==false||inspected.composerReady!==true||inspected.composerEmpty!==true))
      throw new Error("The saved conversation is not ready for queued steering.");
    if (!inspected?.userEpoch || !inspected?.assistantTurnKey) throw new Error("The task's bound ChatGPT conversation does not expose a complete turn identity yet.");
    if(scheduledOccurrenceId){
      const live=browserBridge.snapshot(binding)?.contexts?.[binding.browserContext];
      if(!matchesScheduledTab()||!live?.ready||(live.extension?.instanceId||live.host?.instanceId)!==instanceId)
        throw new Error("The scheduled ChatGPT conversation changed during inspection.");
      canonicalUrl=inspected.canonicalUrl!;
      if(tabId!==binding.tabId||canonicalUrl!==binding.canonicalUrl)
        await store.reacquireScheduledChat({taskId,expectedBinding:binding,occurrenceId:scheduledOccurrenceId,binding:{...binding,tabId,canonicalUrl}});
    }
    return {
      browserContext: binding.browserContext,
      browserInstanceId: instanceId,
      mode: "task-tab",
      tabId,
      conversationId: binding.conversationId,
      canonicalUrl,
      title: inspected.title || task.title || "ChatGPT",
      userEpoch: inspected.userEpoch,
      assistantTurnKey: inspected.assistantTurnKey,
      autoContinueVersion,
    };
  };

  const captureBinding = async (taskId: string, preferredContext?: BrowserContext,expectedRevision?:number): Promise<unknown> => {
    try {
      const task = await store.readInternal(taskId);
      if(expectedRevision!==undefined&&task.checkpointRevision!==expectedRevision)return store.read(taskId);
      const existing = task.chatBinding || task.continuation?.target || null;
      // Checkpoints must not silently transfer a live Chrome task to another
      // native/account context, or vice versa.
      if (existing && preferredContext && existing.browserContext !== preferredContext) return store.read(taskId);
      const target = await resolveTarget(existing?.browserContext || preferredContext);
      if (existing && (target.browserContext !== existing.browserContext || target.conversationId !== existing.conversationId)) return store.read(taskId);
      return await store.bindChat({ taskId,expectedBinding:task.chatBinding,expectedRevision:task.checkpointRevision,binding: { browserContext: target.browserContext, browserInstanceId: target.browserInstanceId, tabId: target.tabId, conversationId: target.conversationId, canonicalUrl: target.canonicalUrl } });
    } catch {
      return store.read(taskId);
    }
  };

  const rebindCurrent = async (taskId: string, preferredContext?: BrowserContext): Promise<unknown> => {
    agentControl.assertMutationAllowed("task_rebind_chat");
    const task = await store.readInternal(taskId);
    if (task.status !== "active") throw new Error("Only active Task Capsules can be rebound to a conversation.");
    const current = task.chatBinding;
    const prior = current || task.continuation?.target || null;
    const priorContext = prior?.browserContext;
    const crossing = Boolean(priorContext && preferredContext && priorContext !== preferredContext);
    // A human can open the SAME conversation in the native Assistant or
    // personal Chrome. Only an explicit context request may move it.
    // The isolated Agent Browser is never eligible for a context transfer.
    if (crossing && !(priorContext === "native" && preferredContext === "user" ||
        priorContext === "user" && preferredContext === "native"))
      throw new Error("Task rebind cannot switch between isolated browser contexts.");
    const target = await resolveGeneratingTarget(preferredContext || priorContext);
    if (crossing && (!prior || target.conversationId !== prior.conversationId ||
        target.canonicalUrl !== prior.canonicalUrl))
      throw new Error("Moving between Your Browser and native Assistant requires the same verified ChatGPT conversation.");
    if (!crossing && priorContext && target.browserContext !== priorContext)
      throw new Error("Rebind target is outside the Task Capsule's browser context.");
    // Target is resolved from the verified generating ChatGPT turn, never
    // supplied as a raw URL, arbitrary tab id or user-entered conversation.
    return store.rebindChat({ taskId, expectedBinding: current, binding: {
      browserContext: target.browserContext,
      browserInstanceId: target.browserInstanceId,
      tabId: target.tabId,
      conversationId: target.conversationId,
      canonicalUrl: target.canonicalUrl,
    } });
  };

  const cancelForReason = async (taskId: string, continuationId: string, reason: string): Promise<void> => {
    clearMonitor(continuationId);
    try {
      await store.cancelContinuation(taskId, reason, continuationId);
    } catch {
      // Task may have been completed or cancelled by the human.
    }
  };

  const tick = async (taskId: string, continuationId: string): Promise<void> => {
    if (stopped) return;
    let task: Task;
    try {
      task = await store.readInternal(taskId);
    } catch {
      clearMonitor(continuationId);
      return;
    }
    const continuation = task.continuation;
    if (!continuation || continuation.continuationId !== continuationId || continuation.status !== "armed") {
      clearMonitor(continuationId);
      return;
    }
    if (Date.parse(continuation.expiresAt) <= now()) {
      await store.expireContinuation(taskId, continuationId).catch(() => {});
      clearMonitor(continuationId);
      return;
    }
    if (agentControl.snapshot().paused) {
      await cancelForReason(taskId, continuationId, "agent_paused");
      return;
    }
    const scheduledArm=task.schedule?.last?.armId===continuationId;
    const queuedSteeringArm=continuation.steeringOnly&&!scheduledArm;
    const target = continuation.target;
    if (!target) {
      await cancelForReason(taskId, continuationId, "missing_browser_target");
      return;
    }

    // An armed, never-dispatched checkpoint survives an orderly runtime
    // update. Native Messaging can reconnect after the controller starts.
    // Wait only for its saved browser instance, and never replay delivery.
    const waitForRestartBrowser = (): boolean => {
      const deadline = restartReconnectUntil.get(continuationId) ?? 0;
      if (now() >= deadline || stopped || agentControl.snapshot().paused) return false;
      const current = browserBridge.snapshot(target)?.contexts?.[target.browserContext];
      const identity = current?.extension?.instanceId || current?.host?.instanceId;
      if (current?.ready && identity && identity !== target.browserInstanceId) return false;
      if (!reconnectWaiting.has(continuationId)) {
        reconnectWaiting.add(continuationId);
        emit({component:"auto-continue",type:"continuation.browser_reconnecting",severity:"info",status:"waiting",message:"Waiting for the saved browser to reconnect after runtime restart.",details:{taskId}});
      }
      quietSince.delete(continuationId);
      schedule(taskId, continuationId, Math.min(1000, deadline-now()));
      return true;
    };
    let state: InspectedTurn | null;
    try {
      const context = browserBridge.snapshot(target)?.contexts?.[target.browserContext];
      const liveInstance=context?.extension?.instanceId||context?.host?.instanceId;
      if(!context?.ready||!liveInstance){
        if(waitForRestartBrowser())return;
        throw new Error("Bound browser is unavailable.");
      }
      if(liveInstance!==target.browserInstanceId)throw new Error("Bound browser identity changed.");
      if (target.browserContext === "native") {
        // A local navigation, dialog or minimize does not change the bound
        // conversation. Wait on this exact live view, never a stale fallback.
        if (context.nativeViewVisible === false && context.nativeViewAvailable!==true) {
          if(queuedSteeringArm){
            await cancelForReason(taskId,continuationId,"browser_target_unavailable");
            return;
          }
          quietSince.delete(continuationId);
          schedule(taskId, continuationId);
          return;
        }
      }
      try{
        state = await callContext(target.browserContext, "continuation.inspect", { tabId: target.tabId,
          ...(target.browserContext==="native"?{browserInstanceId:target.browserInstanceId}:{}) }) as InspectedTurn;
      }catch(error){
        const current=browserBridge.snapshot(target)?.contexts?.[target.browserContext];
        const sameConnection=current?.ready&&(current.extension?.instanceId||current.host?.instanceId)===target.browserInstanceId;
        if(target.browserContext==="native"||!(error instanceof Error)||error.message!=="Equinox Browser command timed out: continuation.inspect"||
            !sameConnection||inspectRetries.has(continuationId)||stopped||agentControl.snapshot().paused||
            Date.parse(continuation.expiresAt)<=now()+1500)throw error;
        inspectRetries.add(continuationId);
        quietSince.delete(continuationId);
        emit({component:"auto-continue",type:"continuation.inspect_retry",severity:"info",status:"waiting",message:"Retrying one timed-out read on the exact bound browser.",details:{taskId}});
        state=await callContext(target.browserContext,"continuation.inspect",{tabId:target.tabId},1500) as InspectedTurn;
        const after=browserBridge.snapshot(target)?.contexts?.[target.browserContext];
        if(!after?.ready||(after.extension?.instanceId||after.host?.instanceId)!==target.browserInstanceId)throw new Error("Bound browser identity changed.");
        if(state?.conversationId===target.conversationId&&state.canonicalUrl===target.canonicalUrl&&state.tabId===target.tabId&&
           state.userEpoch===target.userEpoch&&state.assistantTurnKey===target.assistantTurnKey){
          emit({component:"auto-continue",type:"continuation.inspect_recovered",severity:"info",status:"recovered",message:"The original conversation and turn were observed after a read timeout.",details:{taskId}});
        }
      }
    } catch {
      if(waitForRestartBrowser())return;
      await cancelForReason(taskId, continuationId, "browser_target_unavailable");
      return;
    }
    if (state?.conversationId !== target.conversationId || state?.canonicalUrl !== target.canonicalUrl || state?.tabId !== target.tabId) {
      // The restored native WebContents can briefly expose another route
      // while the provider hydrates. Keep the original target immutable;
      // only a read on the exact saved instance/tab may resume delivery.
      // Outside the restart grace, an observed navigation cancels as before.
      if(target.browserContext==="native"&&state?.tabId===target.tabId&&waitForRestartBrowser())return;
      emit({component:"auto-continue",type:"continuation.route_changed",severity:"info",status:"cancelled",message:"The exact saved conversation route did not match.",details:{taskId,tabMatches:state?.tabId===target.tabId,conversationMatches:state?.conversationId===target.conversationId,routeMatches:state?.canonicalUrl===target.canonicalUrl}});
      await cancelForReason(taskId, continuationId, "conversation_changed");
      return;
    }
    restartReconnectUntil.delete(continuationId);
    if(reconnectWaiting.delete(continuationId)){
      emit({component:"auto-continue",type:"continuation.browser_reconnected",severity:"info",status:"recovered",message:"Saved browser reconnected and the original conversation route was observed.",details:{taskId}});
    }
    // A known changed identity must cancel immediately. Missing DOM keys
    // are not evidence of a new user message; briefly wait for the exact
    // original identity, without adopting a replacement or delivering.
    if (state.userEpoch && state.userEpoch !== target.userEpoch) {
      emit({component:"auto-continue",type:"continuation.identity_changed",severity:"info",status:"cancelled",message:"Observed user turn identity changed.",details:{taskId,field:"user",generationActive:state.generationActive===true}});
      await cancelForReason(taskId, continuationId, "human_interruption");
      return;
    }
    if (state.assistantTurnKey && state.assistantTurnKey !== target.assistantTurnKey) {
      emit({component:"auto-continue",type:"continuation.identity_changed",severity:"info",status:"cancelled",message:"Observed assistant turn identity changed.",details:{taskId,field:"assistant",generationActive:state.generationActive===true}});
      await cancelForReason(taskId, continuationId, "assistant_turn_changed");
      return;
    }
    if (!state.userEpoch || !state.assistantTurnKey) {
      quietSince.delete(continuationId);
      const first=identityMissingSince.get(continuationId)??now();
      if(!identityMissingSince.has(continuationId)){
        identityMissingSince.set(continuationId,first);
        emit({component:"auto-continue",type:"continuation.identity_missing",severity:"info",status:"waiting",message:"Waiting for the original turn identity to become observable.",details:{taskId,userMissing:!state.userEpoch,assistantMissing:!state.assistantTurnKey}});
      }
      if(now()-first>=IDENTITY_RECOVERY_MS){
        await cancelForReason(taskId,continuationId,"turn_identity_unavailable");
        return;
      }
      schedule(taskId,continuationId);
      return;
    }
    if(identityMissingSince.delete(continuationId)){
      emit({component:"auto-continue",type:"continuation.identity_restored",severity:"info",status:"waiting",message:"Original turn identity became observable again.",details:{taskId}});
    }
    if (state.generationActive || ((queuedSteeringArm||scheduledArm) && state.generationActive !== false)) {
      if(queuedSteeringArm){
        await cancelForReason(taskId,continuationId,"assistant_turn_active");
        return;
      }
      quietSince.delete(continuationId);
      schedule(taskId, continuationId);
      return;
    }
    if (!state?.composerReady || !state?.composerEmpty) {
      await cancelForReason(taskId, continuationId, "composer_not_empty");
      return;
    }

    const firstQuietAt = quietSince.get(continuationId);
    if (!firstQuietAt) {
      quietSince.set(continuationId, now());
      schedule(taskId, continuationId, quietMs);
      return;
    }
    const remainingQuiet = quietMs - (now() - firstQuietAt);
    if (remainingQuiet > 0) {
      schedule(taskId, continuationId, Math.max(50, remainingQuiet));
      return;
    }
    if (activeDeliveries.has(target.browserInstanceId)) {
      schedule(taskId, continuationId);
      return;
    }

    if(continuation.goalDirected&&task.goal?.reviewer&&beforeGoalDelivery){
      let review:"wait"|"ready";
      try{review=await beforeGoalDelivery(taskId,continuationId);}catch{review="wait";}
      if(review==="wait"){schedule(taskId,continuationId);return;}
      // Re-read the saved arm after asynchronous reviewer work. It may have
      // been paused, cancelled or superseded while the reviewer was running.
      const fresh=await store.readInternal(taskId);
      if(fresh.continuation?.continuationId!==continuationId||fresh.continuation.status!=="armed"||agentControl.snapshot().paused)return;
      if(activeDeliveries.has(target.browserInstanceId)){quietSince.delete(continuationId);schedule(taskId,continuationId);return;}
    }
    activeDeliveries.add(target.browserInstanceId);
    let dispatchStarted=false;
    let scheduledRevision:number|undefined;
    try {
      agentControl.assertMutationAllowed("continuation_delivery");
      let prompt="";
      const reservation=await store.reserveContinuationDelivery(taskId,continuationId,candidate=>{
        const instructions=candidate.steering?.items.filter(item=>item.status==="reserved"&&item.reservationId===continuationId)??[];
        // Compact fixed templates preserve the full 1400-character human
        // queue and the existing 2000-character Chrome sender contract.
        const goalInstruction=candidate.goal?.pendingDelivery===continuationId?"\n\nGoal Mode: follow the saved objective. Checkpoint unfinished work; finish when met. If blocked or uncertain, explain and wait for the human.":"";
        const reviewInstruction=candidate.goal?.reviewer&&candidate.goal.review?.checkpointRevision===candidate.checkpointRevision
          ?"\n\nTreat goal.review as advisory evidence; never claim unavailable approval.":"";
        prompt=continuationPrompt(taskId,candidate.checkpointRevision)+goalInstruction+reviewInstruction+(instructions.length
          ? "\n\nAdditional instructions from the human (in order):\n"+instructions.map((item,index)=>String(index+1)+". "+item.text).join("\n")
          : "");
        if(prompt.length>2000)throw new Error("Continuation prompt exceeds the supported size.");
      });
      if(scheduledArm)scheduledRevision=reservation.schedule?.revision;
      clearMonitor(continuationId);
      if(scheduledArm&&reservation.schedule){
        const live=await store.readInternal(taskId);
        const current=live.schedule;
        const eligible=current?.revision===reservation.schedule.revision&&scheduledArmCanRun(current)&&
          current.last?.status==="reserved"&&current.last.armId===continuationId&&
          live.continuation?.continuationId===continuationId&&live.continuation.status==="delivering";
        const context=browserBridge.snapshot(target)?.contexts?.[target.browserContext];
        if(!eligible||stopped||agentControl.snapshot().paused||!context?.ready||(context.nativeViewVisible===false&&context.nativeViewAvailable!==true)||
            (context.extension?.instanceId||context.host?.instanceId)!==target.browserInstanceId){
          await store.settleScheduledBeforeDispatch(taskId,continuationId,reservation.schedule.revision,eligible);
          return;
        }
      }
      agentControl.assertMutationAllowed("continuation_delivery");
      emit({ component: "auto-continue", type: "continuation.delivery_started", severity: "info", status: "delivering", message: "Auto Continue began a guarded ChatGPT delivery.", details: { taskId, browserContext: target.browserContext } });
      let result: {confirmed?: boolean; duplicatePrevented?: boolean};
      try {
        dispatchStarted=true;
        result = await callContext(target.browserContext, "continuation.deliver", {
          continuationId,
          ...(target.browserContext === "native" ? {browserInstanceId: target.browserInstanceId} : {}),
          tabId: target.tabId!,
          conversationId: target.conversationId!,
          userEpoch: target.userEpoch!,
          assistantTurnKey: target.assistantTurnKey!,
          prompt,
        }, 10_000) as {confirmed?: boolean; duplicatePrevented?: boolean};
      } catch (error) {
        await store.settleContinuationDelivery(taskId, continuationId, "failed", "browser_delivery_ambiguous_error");
        emit({ component: "auto-continue", type: "continuation.delivery_failed", severity: "warn", status: "failed", message: "Auto Continue browser delivery failed and will not be retried.", details: { taskId, error: errorMessage(error).slice(0, 300) } });
        return;
      }
      if (result?.confirmed === true) {
        await store.settleContinuationDelivery(taskId, continuationId, "delivered");
      } else {
        await store.settleContinuationDelivery(taskId, continuationId, "failed", result?.duplicatePrevented ? "duplicate_delivery_prevented" : "browser_delivery_unconfirmed");
      }
    } catch (error) {
      const current = await store.readInternal(taskId).catch(() => null);
      if((error as {code?:string})?.code==="TASK_ADMISSION_QUEUED"&&current?.continuation?.continuationId===continuationId&&current.continuation.status==="armed"){
        quietSince.delete(continuationId);
        schedule(taskId,continuationId,Math.max(pollMs,1200));
        return;
      }
      clearMonitor(continuationId);
      if(current?.continuation?.continuationId===continuationId&&current.continuation.status==="armed"){
        await store.cancelContinuation(taskId,"delivery_guard_failed",continuationId).catch(()=>{});
      }
      if (current?.continuation?.continuationId === continuationId && current.continuation.status === "delivering") {
        if(!dispatchStarted&&scheduledRevision!==undefined)
          await store.settleScheduledBeforeDispatch(taskId,continuationId,scheduledRevision,stopped||agentControl.snapshot().paused).catch(()=>{});
        else await store.settleContinuationDelivery(taskId, continuationId, "failed", "delivery_guard_failed").catch(() => {});
      }
      emit({ component: "auto-continue", type: "continuation.guard_failed", severity: "warn", status: "failed", message: "Auto Continue stopped at a delivery guard.", details: { taskId, error: errorMessage(error).slice(0, 300) } });
    } finally {
      activeDeliveries.delete(target.browserInstanceId);
    }
  };

  const armWithResolver = async ({ taskId, ttlMinutes = 15, resolver, expectedRevision, steeringOnly=false, goalDirected=false, scheduledOccurrenceId,allowInitialBinding=false }: {taskId: string; ttlMinutes?: number; resolver: (taskId: string) => Promise<BrowserTarget>; expectedRevision?:number|undefined;steeringOnly?:boolean;goalDirected?:boolean;scheduledOccurrenceId?:string|undefined;allowInitialBinding?:boolean}): Promise<Task> => {
    agentControl.assertMutationAllowed("continuation_arm");
    const stopEpoch=agentControl.snapshot().pauseCount;
    const assertSameAdmission=()=>{
      if(stopped||stopEpoch!==undefined&&agentControl.snapshot().pauseCount!==stopEpoch)
        throw new Error("Auto Continue arm was interrupted by Emergency Stop or shutdown.");
      agentControl.assertMutationAllowed("continuation_arm");
    };
    const task = await store.readInternal(taskId);
    if (task.status !== "active") throw new Error("Only an active Task Capsule can arm Auto Continue.");
    if(expectedRevision!==undefined&&task.checkpointRevision!==expectedRevision)throw new Error("The checkpoint changed before continuation was armed.");
    const previous = task.continuation;
    const continuingChain = !scheduledOccurrenceId && previous?.status === "delivered" && Boolean(previous.goalDirected)===goalDirected && previous.chainId;
    const hop = continuingChain ? previous.hop + 1 : 1;
    const maxChainHops = getMaxChainHops();
    if (!Number.isInteger(maxChainHops) || maxChainHops < 1 || maxChainHops > 100) throw new Error("Auto Continue max-hop setting is invalid.");
    if (hop > maxChainHops) throw new Error(`Auto Continue chain reached the ${maxChainHops}-turn safety limit. Arm a new task/checkpoint chain explicitly.`);
    const target = await resolver(taskId);
    assertSameAdmission();
    const armed = await store.armContinuation({ taskId, ttlMinutes, chainId: continuingChain ? previous.chainId : null, hop, target, expectedRevision:task.checkpointRevision, steeringOnly, goalDirected, scheduledOccurrenceId,assertAllowed:assertSameAdmission,allowInitialBinding:allowInitialBinding&&!task.chatBinding&&!task.continuation?.target });
    schedule(taskId, armed.continuation!.continuationId);
    return armed;
  };
  const arm = async ({ taskId, ttlMinutes = 15 }: {taskId: string; ttlMinutes?: number} = {} as {taskId:string}) => armWithResolver({ taskId, ttlMinutes, resolver: async () => resolveTarget(),allowInitialBinding:true });
  const armBound: AutoContinueController["armBound"] = async ({ taskId, ttlMinutes = 15, preferredContext, expectedRevision, expectedBinding, allowCurrentTargetSelection=false, steeringOnly=false, goalDirected=false, scheduledOccurrenceId }) => {
    const exact=expectedBinding!==undefined||(!allowCurrentTargetSelection&&expectedRevision!==undefined)||steeringOnly||goalDirected;
    return armWithResolver({ taskId, ttlMinutes, expectedRevision, steeringOnly, goalDirected, scheduledOccurrenceId,allowInitialBinding:!exact,resolver: async id=>{
      const target=await resolveBoundTarget(id,preferredContext,exact,exact&&!goalDirected&&!scheduledOccurrenceId,Boolean(scheduledOccurrenceId),scheduledOccurrenceId);
      if(expectedBinding&&(target.browserContext!==expectedBinding.browserContext||target.browserInstanceId!==expectedBinding.browserInstanceId||
          target.tabId!==expectedBinding.tabId||target.conversationId!==expectedBinding.conversationId||target.canonicalUrl!==expectedBinding.canonicalUrl))
        throw new Error("The saved conversation changed before continuation was armed.");
      return target;
    } });
  };

  const advanceQueuedSteering = async (): Promise<void> => {
    const taskIds=await store.queuedSteeringTasks();
    if(!taskIds.length)return;
    const count=Math.min(8,taskIds.length);
    for(let i=0;i<count&&!stopped&&!agentControl.snapshot().paused;i++){
      const taskId=taskIds[(steeringCursor+i)%taskIds.length]!;
      try {
        const task=await store.readInternal(taskId);
        const context=task.chatBinding&&browserBridge.snapshot(task.chatBinding).contexts?.[task.chatBinding.browserContext];
        if(!context?.ready||(context.nativeViewVisible===false&&context.nativeViewAvailable!==true))continue;
        await armWithResolver({taskId,expectedRevision:task.checkpointRevision,steeringOnly:true,
          resolver:id=>resolveBoundTarget(id,undefined,true,true,true)});
      } catch {
        // This only arms work. A temporary blocker leaves the saved queue
        // available for the next observation of the same conversation.
      }
    }
    steeringCursor=(steeringCursor+count)%taskIds.length;
  };
  const pollSteering = (): Promise<void> => {
    if(stopped||agentControl.snapshot().paused)return Promise.resolve();
    steeringPoll??=advanceQueuedSteering().finally(()=>{steeringPoll=undefined;});
    return steeringPoll;
  };

  const cancel = async (taskId: string, reason = "agent_cancelled"): Promise<unknown> => {
    const current = await store.readInternal(taskId);
    if (current.continuation?.continuationId) clearMonitor(current.continuation.continuationId);
    return store.cancelContinuation(taskId, reason);
  };

  const start = async (): Promise<{resumed: number; retired: number}> => {
    const reconciled = await store.reconcileContinuationsAfterRestart();
    stopped = false;
    for (const task of reconciled.resumable) {
      if (task.continuation?.continuationId) {
        const id = task.continuation.continuationId;
        restartReconnectUntil.set(id, Math.min(now()+(task.continuation.target?.browserContext==="native"?NATIVE_RESTART_RECONNECT_MS:RESTART_RECONNECT_MS), Date.parse(task.continuation.expiresAt)));
        schedule(task.taskId,id);
      }
    }
    return { resumed: reconciled.resumable.length, retired: reconciled.retired.length };
  };

  const shutdown = async (): Promise<void> => {
    stopped = true;
    for (const continuationId of [...timers.keys()]) clearMonitor(continuationId);
    await Promise.allSettled([...inFlightTicks,steeringPoll]);
    // A tick may have already removed its timer when shutdown starts.
    // Clear every remaining monitor entry only after those ticks settle.
    quietSince.clear();identityMissingSince.clear();inspectRetries.clear();
    restartReconnectUntil.clear();reconnectWaiting.clear();activeDeliveries.clear();
  };

  return Object.freeze({ arm, armBound, cancel, pollSteering, start, shutdown, resolveTarget, resolveBoundTarget, captureBinding, rebindCurrent });
}
