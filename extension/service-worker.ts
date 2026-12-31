// Canonical TS7 owner of the classic Manifest V3 service worker shipped to Chrome.
// Keep this file a classic script: importScripts loads the packaged bookmark API.
importScripts("bookmarks.js");

// Chrome Native Messaging and drag interception lifetimes.
// Narrow MV3 persistence contract. No new ambient Chrome namespace or
// permissive catch-all API: only the startup consent/identity storage calls.
type WorkerStorageLocal = {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
};
function workerStorageLocal(): WorkerStorageLocal {
  return (globalThis as typeof globalThis & {
    chrome: { storage: { local: WorkerStorageLocal } };
  }).chrome.storage.local;
}

type NativeWorkerMessage = {
  type?: string;
  id?: string | number;
  ok?: boolean;
  result?: unknown;
  error?: string | { message?: string };
  localConnected?: unknown;
  method?: string;
  args?: Record<string, unknown>;
};
type NativeMessagingPort = {
  postMessage(message: Record<string, unknown>): void;
  disconnect(): void;
  onMessage: { addListener(listener: (message: NativeWorkerMessage) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
};
type TabCreationEvent = {
  sequence: number;
  createdAt: string;
  tabId: number;
  windowId: number | null;
  openerTabId: number | null;
};
type DownloadCreationEvent = {
  sequence: number;
  createdAt: string;
  downloadId: number;
};

declare function importScripts(...paths: string[]): void;

type Html5DragInterceptState = {
  armed: boolean;
  settled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  resolve: ((data: unknown) => void) | null;
  reject: ((reason: unknown) => void) | null;
  promise: Promise<unknown> | null;
};

const HOST_NAME = "dev.equinox.browser";
const PROTOCOL_VERSION = "1.3";
const BRIDGE_PROTOCOL_VERSION = 1;
// Keep one sliding debugger lease across active browser-control bursts so Chrome's debugging infobar does not flicker between related actions. Passive ChatGPT turn-state reads do not use debugger.
const DEFAULT_ATTACH_IDLE_MS = 60_000;
const CONTINUATION_MUTATION_DETACH_MS = 250;
const MAX_SNAPSHOT_ELEMENTS = 250;
const SNAPSHOT_VERSION = 10;
const DELTA_SNAPSHOT_VERSION = 2;
const SCREENSHOT_VERSION = 4;
const REACQUIRE_VERSION = 2;
const COMPOUND_ACTION_VERSION = 5;
const FORM_FILL_VERSION = 2;
const DOUBLE_CLICK_VERSION = 1;
const POINTER_DRAG_VERSION = 1;
const HTML5_DRAG_VERSION = 1;
const WAIT_VERSION = 5;
const VIEW_AFTER_VERSION = 2;
const LINK_EXTRACTION_VERSION = 1;
const TABLE_EXTRACTION_VERSION = 2;
const NAVIGATION_VERSION = 2;
const EMULATION_VERSION = 1;
const INPUT_VERSION = 3;
const ACTIONABILITY_VERSION = 7;
const REF_LIFECYCLE_VERSION = 1;
const CLICK_VERSION = 2;
const KNOWN_CLICK_VERSION = 3;
const KNOWN_CLICK_EFFECT_GRANT_MS = 750;
const OBSERVATION_VERSION = 2;
const TOUCH_GESTURE_VERSION = 1;
const BOOKMARKS_VERSION = (globalThis as typeof globalThis & { EquinoxBrowserBookmarks: { BOOKMARKS_VERSION: number } }).EquinoxBrowserBookmarks.BOOKMARKS_VERSION;
const PDF_CONTENT_VERSION = 1;
const DOWNLOAD_LIFECYCLE_VERSION = 1;
const RANGE_VERSION = 2;
const AUTO_CONTINUE_VERSION = 1;
const FRESH_CHAT_RESUME_VERSION = 1;
const CHAT_BRIDGE_VERSION = 13;
const MAX_PDF_DOCUMENT_BYTES = 16 * 1024 * 1024;
const HTML5_DRAG_INTERCEPT_TIMEOUT_MS = 1_500;
const MAX_HTML5_DRAG_ITEMS = 32;
const MAX_HTML5_DRAG_FILES = 16;
const MAX_HTML5_DRAG_DATA_CHARS = 512 * 1024;
const MAX_SNAPSHOT_HISTORY = 8;
const MAX_REF_REGISTRY_ENTRIES = 2_000;
const NETWORK_IDLE_IGNORED_TYPES = new Set(["EventSource", "Media", "WebSocket"]);
const MAX_OBSERVATION_EVENTS = 500;
const CONSOLE_LEVEL_FILTERS = new Set([
  "log", "debug", "info", "error", "warning", "dir", "dirxml", "table", "trace", "clear",
  "startgroup", "startgroupcollapsed", "endgroup", "assert", "profile", "profileend", "count", "timeend",
]);
const NETWORK_RESOURCE_TYPE_FILTERS = new Set([
  "document",
  "stylesheet",
  "image",
  "media",
  "font",
  "script",
  "texttrack",
  "xhr",
  "fetch",
  "prefetch",
  "eventsource",
  "websocket",
  "manifest",
  "signedexchange",
  "ping",
  "cspviolationreport",
  "preflight",
  "fedcm",
  "other",
]);
const MAX_SCREENSHOT_DIMENSION = 20_000;
const MAX_SCREENSHOT_AREA = 20_000_000;
const MAX_SCREENSHOT_PNG_BYTES = 32 * 1024 * 1024;
const RESPONSE_CHUNK_CHARS = 512 * 1024;
const MAX_TAB_CREATION_EVENTS = 200;
const MAX_DOWNLOAD_CREATION_EVENTS = 200;
const MAX_DOWNLOADS_PER_ACTION = 8;
const DOWNLOAD_DISCOVERY_GRACE_MS = 250;
const TAB_CREATION_DISCOVERY_GRACE_MS = 150;
const HISTORY_NAVIGATION_TIMEOUT_MS = 5_000;
const HISTORY_METADATA_SETTLE_MS = 150;
const HISTORY_NAVIGATION_POLL_MS = 50;
const SELF_RELOAD_DELAY_MS = 250;
const NATIVE_RECONNECT_ALARM = "equinox-native-reconnect";
const LOCAL_REQUEST_TIMEOUT_MS = 5_000;
const BROWSER_ENABLED_STORAGE_KEY = "browserEnabled";
const BROWSER_CONTROL_CONSENT_STORAGE_KEY = "browserControlConsentVersion";
const CURRENT_BROWSER_CONTROL_CONSENT_VERSION = 2;
const AGENT_CURSOR_STORAGE_KEY = "agentCursorEnabled";
const AGENT_CURSOR_NAME_STORAGE_KEY = "agentCursorName";
const BROWSER_INSTANCE_ID_STORAGE_KEY = "browserInstanceId";
const BROWSER_CONTEXT_STORAGE_KEY = "browserContext";
const AUTO_CONTINUE_TARGET_STORAGE_KEY = "autoContinueTarget";
const AUTO_CONTINUE_RECEIPTS_STORAGE_KEY = "autoContinueDeliveryReceipts";
const FRESH_CHAT_RESUME_RECEIPTS_STORAGE_KEY = "freshChatResumeReceipts";
const CHAT_BRIDGE_RECEIPTS_STORAGE_KEY = "chatBridgeDeliveryReceipts";
const CHATGPT_CONTINUATION_STATE_PUSH = "equinox.chatgpt.continuationState.push";
const CHATGPT_CONTINUATION_STATE_GET = "equinox.chatgpt.continuationState.get";
const CHATGPT_CONTINUATION_CACHE_MAX_AGE_MS = 2_000;
const MAX_AUTO_CONTINUE_RECEIPTS = 64;
const MAX_FRESH_CHAT_RESUME_RECEIPTS = 64;
const MAX_CHAT_BRIDGE_RECEIPTS = 64;
const BROWSER_CONTEXT_VALUES = new Set(["agent", "user"]);
const AGENT_CURSOR_HOST_ID = "__equinox_browser_agent_cursor__";
const SCREENSHOT_ANNOTATION_HOST_ID = "__equinox_browser_ref_annotations__";
const MAX_SCREENSHOT_ANNOTATIONS = 50;
const DEFAULT_AGENT_CURSOR_NAME = "Agent";
const AGENT_CURSOR_IDLE_MS = 3_500;

function browserCapabilityVersions() {
  return {
    snapshot: SNAPSHOT_VERSION,
    deltaSnapshot: DELTA_SNAPSHOT_VERSION,
    screenshot: SCREENSHOT_VERSION,
    reacquire: REACQUIRE_VERSION,
    compoundAction: COMPOUND_ACTION_VERSION,
    formFill: FORM_FILL_VERSION,
    doubleClick: DOUBLE_CLICK_VERSION,
    pointerDrag: POINTER_DRAG_VERSION,
    html5Drag: HTML5_DRAG_VERSION,
    wait: WAIT_VERSION,
    viewAfter: VIEW_AFTER_VERSION,
    links: LINK_EXTRACTION_VERSION,
    tables: TABLE_EXTRACTION_VERSION,
    navigation: NAVIGATION_VERSION,
    emulation: EMULATION_VERSION,
    input: INPUT_VERSION,
    actionability: ACTIONABILITY_VERSION,
    refLifecycle: REF_LIFECYCLE_VERSION,
    click: CLICK_VERSION,
    knownClick: KNOWN_CLICK_VERSION,
    observation: OBSERVATION_VERSION,
    touchGesture: TOUCH_GESTURE_VERSION,
    bookmarks: BOOKMARKS_VERSION,
    pdfContent: PDF_CONTENT_VERSION,
    downloadLifecycle: DOWNLOAD_LIFECYCLE_VERSION,
    rangeSet: RANGE_VERSION,
    autoContinue: AUTO_CONTINUE_VERSION,
    freshChatResume: FRESH_CHAT_RESUME_VERSION,
    chatBridge: CHAT_BRIDGE_VERSION,
  };
}

const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "textbox",
  "searchbox",
  "checkbox",
  "radio",
  "combobox",
  "listbox",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "tab",
  "switch",
  "slider",
  "spinbutton",
  "option",
  "treeitem",
]);

const READABLE_ROLES = new Set([
  "heading",
  "paragraph",
  "StaticText",
  "alert",
  "status",
  "dialog",
]);

const SEMANTIC_CONTAINER_ROLES = new Set([
  "row",
  "article",
  "listitem",
  "group",
  "region",
]);

const SEMANTIC_CONTEXT_TEXT_ROLES = new Set([
  "statictext",
  "heading",
  "paragraph",
  "cell",
  "gridcell",
]);

// Native domain setup belongs to the exact debugger lease, not to every
// snapshot/semantic poll. No page data or frame tree is cached here.
type DebuggerRoutingLease = {
  pageEnabled: boolean;
  pagePending?: Promise<void>;
  frameRoutingReady: boolean;
  frameRoutingPending?: Promise<void>;
  accessibilityGeneration?: number;
  accessibilityPending?: { generation: number; task: Promise<void> };
};
type DebuggerChildSession = DebuggerRoutingLease & {
  sessionId: string;
  targetId: string | null;
  type: string | null;
  url: string;
  title: string;
};
type AttachedDebuggerTab = DebuggerRoutingLease & {
  attachedAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  persistent: boolean;
  sessions: Map<string, DebuggerChildSession>;
  sessionRevision: number;
  settledSessionRevision?: number;
  settledDocumentGeneration?: number;
  recursiveRoutingPending?: Promise<void>;
};
const attachedTabs = new Map<number, AttachedDebuggerTab>();
const attachingTabs = new Map<number, Promise<void>>();
const detachingTabs = new Map<number, Promise<void>>();
const activeTabOps = new Map<number, {count:number;idleMs:number}>();
function beginTabOperation(tabId:number){
  const active=activeTabOps.get(tabId);
  if(active)active.count++;
  else activeTabOps.set(tabId,{count:1,idleMs:DEFAULT_ATTACH_IDLE_MS});
  const state=attachedTabs.get(tabId);
  if(state?.timer!==null&&state?.timer!==undefined){clearTimeout(state.timer);state.timer=null;}
}
function endTabOperation(tabId:number){
  const active=activeTabOps.get(tabId);
  if(!active||--active.count>0)return;
  activeTabOps.delete(tabId);
  scheduleDetach(tabId,active.idleMs);
}
const refStates = new Map();
const refRegistries = new Map();
type SnapshotHistoryElement = ReadableSnapshotElement & {
  identity: string;
};
type SnapshotHistoryEntry = {
  id: string;
  createdAt: number;
  documentGeneration: number;
  url?: string | undefined;
  mutationCounter: number | null;
  filters: Record<string, unknown>;
  unavailableFrameCount?: number;
  elements: SnapshotHistoryElement[];
  // Once a document/lease is retired, only ref membership is needed for
  // implicit stale-document reacquisition. Keep no old AX payload.
  retiredRefs?: string[];
};
const snapshotHistories = new Map<number, SnapshotHistoryEntry[]>();
// The warm observation path can complete multiple snapshots in one clock
// tick. Keep the existing opaque three-part ID shape but never reuse its
// final stamp inside this worker, even if the wall clock moves backwards.
let lastSnapshotStamp = 0;
function nextSnapshotId(tabId: number, generation: number): string {
  lastSnapshotStamp = Math.max(Date.now(), lastSnapshotStamp + 1);
  return `${tabId}:${generation}:${lastSnapshotStamp}`;
}
const networkWaitStates = new Map<number,Set<{inflight:Set<string>;lastActivityAt:number}>>();
const networkResponseWaitStates = new Map();
const observationStates = new Map();
const dialogStates = new Map();
const html5DragInterceptStates = new Map<number, Html5DragInterceptState>();
let dialogSequence = 0;
const documentGenerations = new Map();
const tabCreationEvents: TabCreationEvent[] = [];
let tabCreationSequence = 0;
const downloadCreationEvents: DownloadCreationEvent[] = [];
let downloadCreationSequence = 0;

let nativePort: NativeMessagingPort | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelayMs = 500;
let immediateReconnectUsed = false;
let lastNativeDisconnectError: string | null = null;
let browserEnabled = false;
let browserEnabledLoaded = false;
let browserEnabledLoadPromise: Promise<boolean> | null = null;
let browserControlConsentVersion = 0;
let browserControlConsentLoaded = false;
let browserControlConsentLoadPromise: Promise<number> | null = null;
let agentCursorEnabled = true;
let agentCursorEnabledLoaded = false;
let agentCursorEnabledLoadPromise: Promise<boolean> | null = null;
let agentCursorName = DEFAULT_AGENT_CURSOR_NAME;
let agentCursorNameLoaded = false;
let agentCursorNameLoadPromise: Promise<string> | null = null;
let browserInstanceId: string | null = null;
let browserContext: "agent" | "user" | "unassigned" = "unassigned";
let browserIdentityLoaded = false;
let browserIdentityLoadPromise: Promise<{ instanceId: string; browserContext: "agent" | "user" | "unassigned" }> | null = null;
let autoContinueTarget: AutoContinueTarget = Object.freeze({ mode: "task-tab" });
let autoContinueTargetLoaded = false;
let autoContinueTargetLoadPromise: Promise<AutoContinueTarget> | null = null;
let autoContinueReceiptMutation = Promise.resolve();
let freshChatResumeReceiptMutation = Promise.resolve();
let chatBridgeReceiptMutation = Promise.resolve();
let localBridgeConnected = false;
let localBridgeGeneration = 0;
function setLocalBridgeConnected(connected: boolean) {
  if (localBridgeConnected !== connected) {
    localBridgeConnected = connected;
    localBridgeGeneration++;
  }
}
type ScopedObservationAdmission = { port: NativeMessagingPort | null; generation: number };
const scopedObservationAdmissions = new WeakMap<object, ScopedObservationAdmission>();
type ScopedDocumentObservation = { tabId: number; generation: number; url: string | undefined; admission: ScopedObservationAdmission };
function scopedDocumentObservation(tab: WorkerTab, admission: ScopedObservationAdmission | undefined): ScopedDocumentObservation {
  if (!Number.isSafeInteger(tab.id) || typeof tab.id !== "number" || tab.id < 1 || !admission ||
      !liveObservationAdmission(admission) || !classifyBrowserPage(tab).debuggerSupported ||
      tab.status === "loading" || tab.pendingUrl)
    throw new Error("Exact Browser document or connection unavailable.");
  return { tabId: tab.id, generation: currentDocumentGeneration(tab.id), url: tab.url, admission };
}
function assertScopedDocument(scope: ScopedDocumentObservation, current: WorkerTab): void {
  if (!liveObservationAdmission(scope.admission) || current.id !== scope.tabId ||
      currentDocumentGeneration(scope.tabId) !== scope.generation || current.url !== scope.url ||
      !classifyBrowserPage(current).debuggerSupported || current.pendingUrl || current.status === "loading")
    throw new Error("Scoped observation stopped: document or Browser connection changed.");
}
async function checkScopedDocument(scope: ScopedDocumentObservation | undefined): Promise<void> {
  if (scope) assertScopedDocument(scope, await workerTabs().get(scope.tabId));
}

function liveObservationAdmission(admission: ScopedObservationAdmission | undefined): boolean {
  return Boolean(admission?.port && nativePort === admission.port && localBridgeConnected &&
    localBridgeGeneration === admission.generation && browserEnabled && hasCurrentBrowserControlConsent());
}
let nextLocalRequestId = 1;
const pendingLocalRequests = new Map();
const intentionallyDisconnectedPorts = new WeakSet<NativeMessagingPort>();
const chatGptContinuationStateCache = new Map<number, ChatGptStateCacheRecord>();

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function errorMessage(error: unknown): string {
  if (error !== null && typeof error === "object" && "message" in error && error.message) {
    return String(error.message);
  }
  return String(error);
}

function rejectPendingHtml5DragIntercept(tabId: number, reason: string): boolean {
  const state = html5DragInterceptStates.get(tabId);
  if (!state) return false;
  html5DragInterceptStates.delete(tabId);
  if (state.timer !== null) clearTimeout(state.timer);
  if (!state.settled) {
    state.settled = true;
    state.reject?.(new Error(reason));
  }
  return true;
}

function beginHtml5DragIntercept(tabId: number, timeoutMs: number = HTML5_DRAG_INTERCEPT_TIMEOUT_MS): Html5DragInterceptState {
  if (html5DragInterceptStates.has(tabId)) {
    throw new Error("Another HTML5 drag interception is already active for this tab");
  }
  const state: Html5DragInterceptState = {
    armed: false,
    settled: false,
    timer: null,
    resolve: null,
    reject: null,
    promise: null,
  };
  state.promise = new Promise((resolve, reject) => {
    state.resolve = resolve;
    state.reject = reject;
  });
  state.promise?.catch(() => {});
  state.timer = setTimeout(() => {
    if (html5DragInterceptStates.get(tabId) !== state || state.settled) return;
    html5DragInterceptStates.delete(tabId);
    state.settled = true;
    state.reject?.(new Error("Timed out waiting for Chrome to intercept an HTML5 drag payload"));
  }, Math.max(100, Math.min(Number(timeoutMs) || HTML5_DRAG_INTERCEPT_TIMEOUT_MS, 5_000)));
  html5DragInterceptStates.set(tabId, state);
  return state;
}

function resolveHtml5DragIntercept(tabId: number, source: { sessionId?: string } | null, params: {data?:unknown} | null) {
  const state = html5DragInterceptStates.get(tabId);
  if (!state) return false;
  if (!state.armed) return false;
  if (source?.sessionId) {
    rejectPendingHtml5DragIntercept(tabId, "HTML5 drag interception from a child CDP session is not supported safely");
    return true;
  }
  html5DragInterceptStates.delete(tabId);
  if (state.timer !== null) clearTimeout(state.timer);
  state.settled = true;
  state.resolve?.(params?.data ?? null);
  return true;
}

function normalizeHtml5DragData(data: unknown) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Chrome did not provide a valid HTML5 drag payload");
  }
  const payload = data as Record<string, unknown>;
  const items: readonly unknown[] = Array.isArray(payload.items) ? payload.items : [];
  const files: readonly unknown[] = Array.isArray(payload.files) ? payload.files : [];
  if (items.length > MAX_HTML5_DRAG_ITEMS) throw new Error("HTML5 drag payload contains too many data items");
  if (files.length > MAX_HTML5_DRAG_FILES) throw new Error("HTML5 drag payload contains too many files");

  let totalChars = 0;
  const normalizedItems = items.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("HTML5 drag payload contains an invalid data item");
    }
    const value = item as Record<string, unknown>;
    const mimeType = String(value.mimeType || "");
    const itemData = String(value.data ?? "");
    const title = value.title == null ? null : String(value.title);
    const baseURL = value.baseURL == null ? null : String(value.baseURL);
    if (!mimeType || mimeType.length > 256) throw new Error("HTML5 drag payload contains an invalid MIME type");
    if (title != null && title.length > 4_096) throw new Error("HTML5 drag payload title is too large");
    if (baseURL != null && baseURL.length > 8_192) throw new Error("HTML5 drag payload base URL is too large");
    totalChars += mimeType.length + itemData.length + (title?.length || 0) + (baseURL?.length || 0);
    return {
      mimeType,
      data: itemData,
      ...(title == null ? {} : { title }),
      ...(baseURL == null ? {} : { baseURL }),
    };
  });
  const normalizedFiles = files.map((file) => {
    const value = String(file || "");
    if (!value || value.length > 8_192) throw new Error("HTML5 drag payload contains an invalid file path");
    totalChars += value.length;
    return value;
  });
  if (totalChars > MAX_HTML5_DRAG_DATA_CHARS) throw new Error("HTML5 drag payload exceeds the bounded data limit");

  const dragOperationsMask = Number(payload.dragOperationsMask);
  if (!Number.isInteger(dragOperationsMask) || dragOperationsMask < 0 || dragOperationsMask > 0xffff_ffff) {
    throw new Error("HTML5 drag payload contains an invalid operation mask");
  }
  return {
    data: {
      items: normalizedItems,
      files: normalizedFiles,
      dragOperationsMask,
    },
    summary: {
      itemCount: normalizedItems.length,
      fileCount: normalizedFiles.length,
      hasFiles: normalizedFiles.length > 0,
      mimeTypes: [...new Set(normalizedItems.map((item) => item.mimeType))].slice(0, 16),
      dragOperationsMask,
    },
  };
}

function rejectPendingLocalRequests(reason: string): void {
  for (const [id, waiter] of pendingLocalRequests.entries()) {
    clearTimeout(waiter.timer);
    pendingLocalRequests.delete(id);
    waiter.reject(new Error(reason));
  }
}

function handleLocalResponse(message: NativeWorkerMessage | null | undefined): boolean {
  if (message?.type !== "extension.response" || message.id == null) return false;
  const id = String(message.id);
  const waiter = pendingLocalRequests.get(id);
  if (!waiter) return true;
  pendingLocalRequests.delete(id);
  clearTimeout(waiter.timer);
  if (message.ok) waiter.resolve(message.result ?? null);
  else {
    const failure = message.error;
    const detail = failure !== null && typeof failure === "object"
      ? failure.message
      : failure;
    waiter.reject(new Error(String(detail || "Equinox Local request failed.")));
  }
  return true;
}

async function requestLocalAction(method: string, args: Record<string, unknown> = {}, { timeoutMs = LOCAL_REQUEST_TIMEOUT_MS }: { timeoutMs?: number } = {}): Promise<unknown> {
  if (typeof method !== "string" || !/^[a-z0-9._-]{1,80}$/u.test(method)) {
    throw new Error("Equinox Local action name is invalid.");
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("Equinox Local action arguments must be an object.");
  }
  if (!nativePort || !localBridgeConnected) {
    throw new Error("Equinox Local is not connected.");
  }
  const id = `local-${nextLocalRequestId++}`;
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingLocalRequests.delete(id);
      reject(new Error(`Equinox Local action timed out: ${method}`));
    }, timeoutMs);
    pendingLocalRequests.set(id, { resolve, reject, timer, method });
    try {
      nativePort!.postMessage({ type: "extension.request", id, method, args });
    } catch (error) {
      pendingLocalRequests.delete(id);
      clearTimeout(timer);
      reject(error);
    }
  });
}

async function openAgentBrowserFromPopup() {
  await ensureBrowserIdentityLoaded();
  if (browserContext === "agent") {
    return {
      opened: false,
      alreadyOpen: true,
      context: browserContext,
    };
  }
  return await requestLocalAction("agent_browser.open");
}

function hasCurrentBrowserControlConsent(): boolean {
  return browserControlConsentVersion === CURRENT_BROWSER_CONTROL_CONSENT_VERSION;
}

async function ensureBrowserControlConsentLoaded(): Promise<number> {
  if (browserControlConsentLoaded) return browserControlConsentVersion;
  if (!browserControlConsentLoadPromise) {
    browserControlConsentLoadPromise = (async () => {
      try {
        const stored = await workerStorageLocal().get(BROWSER_CONTROL_CONSENT_STORAGE_KEY);
        const version = Number(stored?.[BROWSER_CONTROL_CONSENT_STORAGE_KEY]);
        browserControlConsentVersion = Number.isInteger(version) && version > 0 ? version : 0;
      } catch {
        browserControlConsentVersion = 0;
      }
      browserControlConsentLoaded = true;
      return browserControlConsentVersion;
    })();
  }
  return await browserControlConsentLoadPromise;
}

async function ensureBrowserEnabledLoaded(): Promise<boolean> {
  if (browserEnabledLoaded) return browserEnabled;
  if (!browserEnabledLoadPromise) {
    browserEnabledLoadPromise = (async () => {
      await ensureBrowserControlConsentLoaded();
      try {
        const stored = await workerStorageLocal().get(BROWSER_ENABLED_STORAGE_KEY);
        browserEnabled = hasCurrentBrowserControlConsent() && stored?.[BROWSER_ENABLED_STORAGE_KEY] === true;
      } catch {
        browserEnabled = false;
      }
      browserEnabledLoaded = true;
      return browserEnabled;
    })();
  }
  return await browserEnabledLoadPromise;
}

async function ensureAgentCursorEnabledLoaded(): Promise<boolean> {
  if (agentCursorEnabledLoaded) return agentCursorEnabled;
  if (!agentCursorEnabledLoadPromise) {
    agentCursorEnabledLoadPromise = (async () => {
      try {
        const stored = await workerStorageLocal().get(AGENT_CURSOR_STORAGE_KEY);
        agentCursorEnabled = stored?.[AGENT_CURSOR_STORAGE_KEY] !== false;
      } catch {
        agentCursorEnabled = true;
      }
      agentCursorEnabledLoaded = true;
      return agentCursorEnabled;
    })();
  }
  return await agentCursorEnabledLoadPromise;
}

async function ensureAgentCursorNameLoaded(): Promise<string> {
  if (agentCursorNameLoaded) return agentCursorName;
  if (!agentCursorNameLoadPromise) {
    agentCursorNameLoadPromise = (async () => {
      try {
        const stored = await workerStorageLocal().get(AGENT_CURSOR_NAME_STORAGE_KEY);
        agentCursorName = normalizeAgentCursorName(stored?.[AGENT_CURSOR_NAME_STORAGE_KEY]);
      } catch {
        agentCursorName = DEFAULT_AGENT_CURSOR_NAME;
      }
      agentCursorNameLoaded = true;
      return agentCursorName;
    })();
  }
  return await agentCursorNameLoadPromise;
}

function normalizeBrowserContext(value: unknown, { allowUnassigned = true }: { allowUnassigned?: boolean } = {}): "agent" | "user" | "unassigned" {
  if (value === "agent" || value === "user") return value;
  if (allowUnassigned && (value == null || value === "unassigned")) return "unassigned";
  throw new Error(`Unsupported browser context: ${String(value)}`);
}

async function ensureBrowserIdentityLoaded(): Promise<{instanceId: string | null; browserContext: "agent" | "user" | "unassigned"}> {
  if (browserIdentityLoaded) return { instanceId: browserInstanceId, browserContext };
  if (!browserIdentityLoadPromise) {
    browserIdentityLoadPromise = (async () => {
      let stored: Record<string, unknown> = {};
      try {
        stored = await workerStorageLocal().get([
          BROWSER_INSTANCE_ID_STORAGE_KEY,
          BROWSER_CONTEXT_STORAGE_KEY,
        ]);
      } catch {
        stored = {};
      }
      const storedInstanceId = String(stored?.[BROWSER_INSTANCE_ID_STORAGE_KEY] || "").trim();
      browserInstanceId = /^[a-f0-9-]{36}$/iu.test(storedInstanceId)
        ? storedInstanceId.toLowerCase()
        : crypto.randomUUID();
      browserContext = normalizeBrowserContext(stored?.[BROWSER_CONTEXT_STORAGE_KEY]);
      await workerStorageLocal().set({ [BROWSER_INSTANCE_ID_STORAGE_KEY]: browserInstanceId });
      browserIdentityLoaded = true;
      return { instanceId: browserInstanceId, browserContext };
    })();
  }
  return await browserIdentityLoadPromise;
}

async function setBrowserContext(nextContext: unknown) {
  await ensureBrowserIdentityLoaded();
  const normalized = normalizeBrowserContext(nextContext, { allowUnassigned: false });
  await workerStorageLocal().set({ [BROWSER_CONTEXT_STORAGE_KEY]: normalized });
  browserContext = normalized;
  return {
    instanceId: browserInstanceId,
    browserContext,
  };
}

// Scope identity and durable Fresh Chat Resume receipts: remain tied to
// their source conversation and Project before a new chat is submitted.
type ChatGptTabRouteInput = string | { url?: string | null | undefined; title?: string | null | undefined } | null | undefined;
type ChatGptConversationIdentity = Readonly<{ conversationId: string; canonicalUrl: string; title: string }>;
type AutoContinueTarget = Readonly<{ mode: "task-tab" }> | Readonly<{ mode: "pinned"; tabId: number; conversationId: string; canonicalUrl: string; title: string }>;
type ChatGptConversationRoute = Readonly<{
  scopeKind: "root" | "project";
  scopeToken: string | null;
  conversationId: string;
  canonicalUrl: string;
  freshChatUrl: string;
  projectId?: string;
}>;
type ChatGptFreshHomeRoute = Readonly<{
  scopeKind: "root" | "project";
  projectId: string | null;
  canonicalUrl: string;
}>;
type WorkerTab = {
  id?: number | undefined;
  windowId?: number | undefined;
  url?: string | undefined;
  title?: string | undefined;
  status?: string | undefined;
  active?: boolean | undefined;
  openerTabId?: number | undefined;
  index?: number | undefined;
  pinned?: boolean | undefined;
  pendingUrl?: string | undefined;
};
type WorkerTabAccess = {
  get(tabId: number): Promise<WorkerTab>;
  query(filters: Record<string, unknown>): Promise<WorkerTab[]>;
  sendMessage(tabId: number, message: { type: string }): Promise<unknown>;
  create?: (properties: { url: string; active: boolean }) => Promise<WorkerTab>;
  goForward?: (tabId: number) => Promise<void>;
  goBack?: (tabId: number) => Promise<void>;
  update(tabId: number, properties: { url?: string; active?: boolean }): Promise<WorkerTab>;
  remove(tabId: number): Promise<void>;
  onUpdated: { addListener(listener: (tabId: number, changeInfo: { url?: string; status?: string }) => void): void };
  onCreated?: { addListener(listener: (tab: WorkerTab) => void): void };
  onRemoved: { addListener(listener: (tabId: number) => void): void };
};
function workerTabs(): WorkerTabAccess {
  return (globalThis as typeof globalThis & {
    chrome: { tabs: WorkerTabAccess };
  }).chrome.tabs;
}

type FreshChatReceiptStatus =
  | "claimed" | "destination_created" | "filled" | "submitted" | "confirmed" | "ambiguous";
type FreshChatResumeReceipt = {
  resumeId: string;
  status: FreshChatReceiptStatus;
  claimedAt: string;
  updatedAt: string;
  sourceConversationId: string;
  scopeKind: "root" | "project";
  projectId: string | null;
  destinationTabId: number | null;
  destinationConversationId: string | null;
  destinationCanonicalUrl: string | null;
  reason: string | null;
};

type FreshChatReceiptUpdate = Partial<Pick<FreshChatResumeReceipt,
  "status" | "destinationTabId" | "destinationConversationId" |
  "destinationCanonicalUrl" | "reason">>;

function chatGptResumeRoute(tabOrUrl: ChatGptTabRouteInput): ChatGptConversationRoute | null {
  const tab = typeof tabOrUrl === "string" ? { url: tabOrUrl } : (tabOrUrl || {});
  let parsed;
  try {
    parsed = new URL(String(tab.url || ""));
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "chatgpt.com") return null;
  const parts = parsed.pathname.split("/").filter(Boolean);
  const conversationIdValid = (value: unknown): value is string => typeof value==="string"&&/^[A-Za-z0-9-]{8,160}$/u.test(value);
  if (parts.length === 2 && parts[0] === "c" && conversationIdValid(parts[1])) {
    return Object.freeze({
      scopeKind: "root",
      scopeToken: null,
      conversationId: parts[1],
      canonicalUrl: `https://chatgpt.com/c/${parts[1]}`,
      freshChatUrl: "https://chatgpt.com/",
    });
  }
  if (parts.length === 4 && parts[0] === "g" && parts[2] === "c" && conversationIdValid(parts[3])) {
    const scopeToken = String(parts[1] || "");
    const projectMatch = /^(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?$/u.exec(scopeToken);
    if (!projectMatch?.[1]) return null;
    const projectId = projectMatch[1];
    return Object.freeze({
      scopeKind: "project",
      projectId,
      scopeToken,
      conversationId: parts[3],
      canonicalUrl: `https://chatgpt.com/g/${scopeToken}/c/${parts[3]}`,
      freshChatUrl: `https://chatgpt.com/g/${projectId}`,
    });
  }
  return null;
}

function chatGptFreshHomeRoute(tabOrUrl: ChatGptTabRouteInput): ChatGptFreshHomeRoute | null {
  const tab = typeof tabOrUrl === "string" ? { url: tabOrUrl } : (tabOrUrl || {});
  let parsed;
  try {
    parsed = new URL(String(tab.url || ""));
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "chatgpt.com") return null;
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length === 0) {
    return Object.freeze({ scopeKind: "root", projectId: null, canonicalUrl: "https://chatgpt.com/" });
  }
  if (parts.length !== 3 || parts[0] !== "g" || parts[2] !== "project") return null;
  const projectMatch = /^(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?$/u.exec(String(parts[1] || ""));
  if (!projectMatch?.[1]) return null;
  return Object.freeze({
    scopeKind: "project",
    projectId: projectMatch[1],
    canonicalUrl: `https://chatgpt.com/${parts.join("/")}`,
  });
}

function sameFreshChatScope(sourceRoute: ChatGptConversationRoute | null, destinationRoute: ChatGptFreshHomeRoute | ChatGptConversationRoute | null): boolean {
  if (!sourceRoute || !destinationRoute || sourceRoute.scopeKind !== destinationRoute.scopeKind) return false;
  if (sourceRoute.scopeKind === "root") return true;
  return sourceRoute.projectId === destinationRoute.projectId;
}

function withFreshChatResumeReceiptMutation<T>(operation: () => Promise<T>): Promise<T> {
  const run = freshChatResumeReceiptMutation.then(operation, operation);
  freshChatResumeReceiptMutation = run.then(() => {}, () => {});
  return run;
}

async function freshChatResumeReceipts(): Promise<FreshChatResumeReceipt[]> {
  const stored = await workerStorageLocal().get(FRESH_CHAT_RESUME_RECEIPTS_STORAGE_KEY);
  const rows = stored[FRESH_CHAT_RESUME_RECEIPTS_STORAGE_KEY];
  if (!Array.isArray(rows)) return [];
  const validated = rows.filter((row: unknown): row is FreshChatResumeReceipt => {
    if (row === null || typeof row !== "object" || Array.isArray(row)) return false;
    const receipt = row as Record<string, unknown>;
    return typeof receipt.resumeId === "string"
      && typeof receipt.sourceConversationId === "string"
      && (receipt.scopeKind === "root" || receipt.scopeKind === "project")
      && (receipt.status === "claimed" || receipt.status === "destination_created"
        || receipt.status === "filled" || receipt.status === "submitted"
        || receipt.status === "confirmed" || receipt.status === "ambiguous")
      && typeof receipt.claimedAt === "string"
      && typeof receipt.updatedAt === "string"
      && (receipt.projectId == null || typeof receipt.projectId === "string")
      && (receipt.destinationTabId == null || typeof receipt.destinationTabId === "number")
      && (receipt.destinationConversationId == null || typeof receipt.destinationConversationId === "string")
      && (receipt.destinationCanonicalUrl == null || typeof receipt.destinationCanonicalUrl === "string")
      && (receipt.reason == null || typeof receipt.reason === "string");
  });
  // Do not silently discard a corrupt receipt: that could allow resubmitting
  // a previously claimed message under the same id after storage corruption.
  if (validated.length !== rows.length) throw new Error("Fresh Chat Resume receipt store is invalid.");
  return validated;
}

async function findFreshChatResumeReceipt(resumeId: string): Promise<FreshChatResumeReceipt | null> {
  return (await freshChatResumeReceipts()).find((item) => item?.resumeId === resumeId) || null;
}

async function claimFreshChatResumeReceipt(resumeId: string, sourceRoute: ChatGptConversationRoute): Promise<{claimed: boolean; receipt: FreshChatResumeReceipt}> {
  return await withFreshChatResumeReceiptMutation(async () => {
    const current = await freshChatResumeReceipts();
    const existing = current.find((item) => item?.resumeId === resumeId);
    if (existing) return { claimed: false, receipt: existing };
    const receipt: FreshChatResumeReceipt = {
      resumeId,
      status: "claimed",
      claimedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      sourceConversationId: sourceRoute.conversationId,
      scopeKind: sourceRoute.scopeKind,
      projectId: sourceRoute.scopeKind === "project" ? sourceRoute.projectId ?? null : null,
      destinationTabId: null,
      destinationConversationId: null,
      destinationCanonicalUrl: null,
      reason: null,
    };
    await workerStorageLocal().set({
      [FRESH_CHAT_RESUME_RECEIPTS_STORAGE_KEY]: [...current, receipt].slice(-MAX_FRESH_CHAT_RESUME_RECEIPTS),
    });
    return { claimed: true, receipt };
  });
}

async function updateFreshChatResumeReceipt(resumeId: string, patch: FreshChatReceiptUpdate): Promise<FreshChatResumeReceipt> {
  return await withFreshChatResumeReceiptMutation(async () => {
    const current = await freshChatResumeReceipts();
    const index = current.findIndex((item) => item?.resumeId === resumeId);
    if (index < 0) throw new Error("Fresh Chat Resume receipt is missing.");
    const previous=current[index];
    if(!previous)throw new Error("Fresh Chat Resume receipt is missing.");
    const receipt = { ...previous, ...patch, updatedAt: new Date().toISOString() };
    const next = [...current];
    next[index] = receipt;
    await workerStorageLocal().set({ [FRESH_CHAT_RESUME_RECEIPTS_STORAGE_KEY]: next });
    return receipt;
  });
}

function freshChatResumeReceiptResult(receipt: FreshChatResumeReceipt, duplicatePrevented: boolean = false) {
  return {
    freshChatResumeVersion: FRESH_CHAT_RESUME_VERSION,
    resumeId: receipt.resumeId,
    status: receipt.status,
    confirmed: receipt.status === "confirmed",
    ambiguous: receipt.status === "ambiguous" || (duplicatePrevented && receipt.status !== "confirmed"),
    duplicatePrevented,
    scopeKind: receipt.scopeKind,
    projectId: receipt.projectId || null,
    destinationTabId: Number.isInteger(receipt.destinationTabId) ? receipt.destinationTabId : null,
    destinationConversationId: receipt.destinationConversationId || null,
    destinationCanonicalUrl: receipt.destinationCanonicalUrl || null,
    reason: receipt.reason || null,
  };
}

// Shared trusted submit target for Fresh Chat Resume and Telegram Chat Bridge.
// Current ChatGPT: primary action is type=submit after typing (voice/stop stay type=button).
// Previous ChatGPT variants: legacy send test-id or composer-submit-button.
const CHATGPT_SEND_SELECTOR = '[data-composer-body] button.bg-composer-primary[type="submit"], button[data-testid="send-button"][type="submit"], button#composer-submit-button[type="submit"]:not([data-testid="stop-button"])';
// ChatGPT may mount an off-screen editor before its actual visible composer.
// Multiple visible matching editors are ambiguous: never send in that state.
const VISIBLE_CHATGPT_COMPOSER_JS = `(() => {
  const candidates = [...document.querySelectorAll('#prompt-textarea[contenteditable="true"][role="textbox"], [data-composer-markdown][contenteditable="true"][role="textbox"]')];
  const visible = candidates.filter(node => {
    const rect = node.getBoundingClientRect();
    const style = window.getComputedStyle(node);
    return node.isConnected && node.getClientRects().length > 0
      && rect.width > 0 && rect.height > 0
      && style.visibility !== 'hidden' && style.display !== 'none';
  });
  return visible.length === 1 ? visible[0] : null;
})()`;


// ChatGPT's ProseMirror composer represents inserted line breaks as separate
// paragraphs. textContent alone concatenates those paragraphs and rejects
// valid multi-line Goal / steering prompts. Preserve actual text and line
// boundaries rather than weakening the postcondition to substring matching.
const CHATGPT_COMPOSER_PLAIN_TEXT_JS = `(node => {
  const children = Array.from(node.childNodes);
  return children.length && children.every(child => child.nodeType === 1 && child.tagName === 'P')
    ? children.map(child => String(child.textContent || '')).join('\\n')
    : String(node.textContent || '');
})`;

async function freshChatComposerState(tabId: number) {
  const tab = await workerTabs().get(tabId);
  const homeRoute = chatGptFreshHomeRoute(tab);
  if (!homeRoute) throw new Error("Fresh Chat Resume destination is not a supported ChatGPT new-chat page.");
  await requireDebuggableTab(tabId);
  await attachTab(tabId);
  try {
    const result = await send(tabId, "Runtime.evaluate", {
      expression: `(() => {
        /* Fresh Chat Resume composer state */
        const composer = document.querySelector('#prompt-textarea[contenteditable="true"][role="textbox"], [data-composer-markdown][contenteditable="true"][role="textbox"]');
        const userTurns = document.querySelectorAll('[data-message-author-role="user"], section[data-turn="user"]');
        const assistantTurns = document.querySelectorAll('[data-message-author-role="assistant"], section[data-turn="assistant"]');
        const modernTurns = document.querySelectorAll('[data-turn-key]');
        // Modern ChatGPT removed the legacy role nodes. A hydrated turn on a
        // supposedly new/empty destination must fail closed before any send.
        return {
          composerReady: Boolean(composer),
          composerEmpty: Boolean(composer) && !String(composer.textContent || '').trim()
            && !composer.closest('form')?.querySelector(
              'span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"]'),
          userTurnCount: userTurns.length + modernTurns.length,
          assistantTurnCount: assistantTurns.length,
        };
      })()`,
      returnByValue: true,
    });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails?.exception?.description || result.exceptionDetails?.text || "Could not inspect Fresh Chat Resume composer state.");
    const state = cdpObject(result?.result?.value);
    if (!state) throw new Error("Fresh Chat Resume composer state is unavailable.");
    return {
      tabId,
      homeRoute,
      composerReady: state.composerReady === true,
      composerEmpty: state.composerEmpty === true,
      userTurnCount: Number.isInteger(state.userTurnCount) ? state.userTurnCount : 0,
      assistantTurnCount: Number.isInteger(state.assistantTurnCount) ? state.assistantTurnCount : 0,
    };
  } finally {
    scheduleDetach(tabId);
  }
}

async function waitForFreshChatHome(tabId: number, sourceRoute: ChatGptConversationRoute, timeoutMs: number = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let lastUrl = null;
  while (Date.now() < deadline) {
    const tab = await workerTabs().get(tabId);
    lastUrl = tab?.url || null;
    const homeRoute = chatGptFreshHomeRoute(tab);
    if (tab?.status === "complete" && sameFreshChatScope(sourceRoute, homeRoute)) return { tab, homeRoute };
    await sleep(100);
  }
  throw new Error(`Fresh Chat Resume destination did not reach the expected new-chat scope: ${lastUrl || "unknown"}`);
}

async function waitForFreshChatComposer(tabId: number, sourceRoute: ChatGptConversationRoute, timeoutMs: number = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const state = await freshChatComposerState(tabId);
      if (!sameFreshChatScope(sourceRoute, state.homeRoute)) throw new Error("Fresh Chat Resume destination scope changed.");
      if (state.userTurnCount || state.assistantTurnCount) throw new Error("Fresh Chat Resume destination is not an empty conversation.");
      if (state.composerReady && state.composerEmpty) return state;
    } catch (error) {
      if (/scope changed|not an empty conversation/u.test(errorMessage(error))) throw error;
    }
    await sleep(100);
  }
  throw new Error("Fresh Chat Resume destination composer did not become safely ready.");
}

type FreshChatElementTarget = { backendNodeId: number; frameId: null; sessionId: null };
type FreshChatActionOptions = { label?: string; agentName?: string | null | undefined };
type ChatGptObserverState = Readonly<{
  generationActive: boolean;
  generationStartedAtMs: number | null;
  userEpoch: string | null;
  assistantTurnKey: string | null;
  composerReady: boolean;
  composerEmpty: boolean;
}>;
type ChatGptStateCacheRecord = Readonly<{ state: ChatGptObserverState; tabUrl: string; observedAt: number }>;


async function selectorTargetWithActionability(tabId: number, selector: string, { label = "selector", agentName }: FreshChatActionOptions = {}) {
  await send(tabId, "Page.bringToFront");
  const activeDeadline = Date.now() + 1_500;
  while (Date.now() < activeDeadline) {
    const tab = await workerTabs().get(tabId);
    if (tab?.active) break;
    await sleep(50);
  }
  const activeTab = await workerTabs().get(tabId);
  if (!activeTab?.active) throw new Error(`Fresh Chat Resume could not activate ${label}.`);

  await send(tabId, "DOM.enable");
  const documentResult = await send(tabId, "DOM.getDocument", { depth: 1 });
  const rootNodeId = documentResult?.root?.nodeId;
  if (!Number.isInteger(rootNodeId)) throw new Error(`Fresh Chat Resume could not inspect ${label}.`);
  const query = await send(tabId, "DOM.querySelector", { nodeId: rootNodeId, selector });
  if (typeof query?.nodeId !== "number" || !Number.isSafeInteger(query.nodeId) || query.nodeId < 1) throw new Error(`Fresh Chat Resume could not find ${label}.`);
  const described = await send(tabId, "DOM.describeNode", { nodeId: query.nodeId });
  const backendNodeId = Number(described?.node?.backendNodeId);
  if (!Number.isInteger(backendNodeId) || backendNodeId < 1) throw new Error(`Fresh Chat Resume could not resolve ${label}.`);

  const target = { backendNodeId, frameId: null, sessionId: null };
  await send(tabId, "DOM.scrollIntoViewIfNeeded", { backendNodeId });
  const box = await send(tabId, "DOM.getBoxModel", { backendNodeId });
  const quad = box?.model?.border || box?.model?.content;
  if (!Array.isArray(quad) || quad.length < 8) throw new Error(`Fresh Chat Resume ${label} has no visible box.`);
  const point = await verifiedClickablePoint(tabId, target, quad, label);
  await showAgentCursor(tabId, point, null, { pulse: true, agentName });
  await send(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  return { target, point };
}

type FormDispatchGuard = { validate: (target: unknown) => void; admit: (target: unknown) => Promise<void>; dispatch: (target: unknown) => void };
// Read-only checks and native field mutations use this same fixed page-side
// guard. No agent-supplied expression or selector is evaluated.
const STRICT_FORM_ACTIONABLE = `function(control, editable) {
  if (!control.isConnected || control.disabled || control.matches?.(':disabled') ||
      control.closest?.('[inert], [aria-disabled="true"]') ||
      control.getAttribute?.('aria-disabled') === 'true' ||
      (editable && (control.readOnly || control.getAttribute?.('aria-readonly') === 'true'))) return false;
  const rect = control.getBoundingClientRect?.();
  const style = globalThis.getComputedStyle?.(control);
  return Boolean(rect && rect.width > 0 && rect.height > 0 &&
    (!style || (style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse' && Number(style.opacity || 1) > 0)) &&
    (typeof control.checkVisibility !== 'function' || control.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})));
}`;

async function setEditableTargetValue(tabId: number, target: FreshChatElementTarget, value: unknown, { label = "element", guard }: { label?: string; guard?: FormDispatchGuard } = {}) {
  const wanted = String(value ?? "");
  const resolved = await send(tabId, "DOM.resolveNode", { backendNodeId: target.backendNodeId }, target.sessionId);
  const objectId = resolved?.object?.objectId;
  if (!objectId) throw new Error(`Unable to resolve editable ${label}.`);
  try {
    if (guard) { await guard.admit(target); guard.dispatch(target); }
    const result = await send(tabId, "Runtime.callFunctionOn", {
      objectId,
      functionDeclaration: `function(nextValue, strictForm) {
        const actionable = (${STRICT_FORM_ACTIONABLE});
        if (strictForm && !actionable(this, true)) throw new Error('Form field is no longer editable');
        if (!strictForm) this.focus();
        const tag = String(this.tagName || '').toUpperCase();
        const inputType = String(this.type || '').toLowerCase();
        const blockedInputTypes = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);
        const nativeEditable = tag === 'TEXTAREA' || (tag === 'INPUT' && !blockedInputTypes.has(inputType));
        const contentEditable = Boolean(this.isContentEditable);
        if (!nativeEditable && !contentEditable) throw new Error('Target is not a supported editable control');
        if (contentEditable) {
          this.textContent = nextValue;
        } else {
          const proto = Object.getPrototypeOf(this);
          const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
            || (globalThis.HTMLInputElement ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') : null)
            || (globalThis.HTMLTextAreaElement ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value') : null);
          if (descriptor && typeof descriptor.set === 'function') descriptor.set.call(this, nextValue);
          else this.value = nextValue;
        }
        this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        const actual = contentEditable ? String(this.textContent ?? '') : String(this.value ?? '');
        return { value: actual, editable: true, kind: contentEditable ? 'contenteditable' : tag.toLowerCase() };
      }`,
      arguments: [{ value: wanted }, { value: Boolean(guard) }],
      returnByValue: true,
    }, target.sessionId);
    if (result?.exceptionDetails) {
      const description = result.exceptionDetails?.exception?.description || result.exceptionDetails?.text;
      throw new Error(description || `Unable to fill ${label}.`);
    }
    const outcome = cdpObject(result?.result?.value) || {};
    if (String(outcome.value ?? "") !== wanted) throw new Error(`Fill postcondition failed for ${label}.`);
    return outcome;
  } finally {
    await send(tabId, "Runtime.releaseObject", { objectId }, target.sessionId).catch(() => {});
  }
}

async function fillSelectorWithSemanticInput(tabId: number, selector: string, value: unknown, { label = "selector", agentName }: FreshChatActionOptions = {}) {
  const { target, point } = await selectorTargetWithActionability(tabId, selector, { label, agentName });
  const outcome = await setEditableTargetValue(tabId, target, value, { label });
  return { target, point, kind: outcome.kind || null };
}

async function clickSelectorWithActionability(tabId: number, selector: string, { label = "selector", agentName }: FreshChatActionOptions = {}) {
  const { target, point } = await selectorTargetWithActionability(tabId, selector, { label, agentName });
  const outcome = await dispatchNormalizedSemanticClick(tabId, target, point, {
    clickCount: 1,
    button: "left",
    modifiers: [],
    delayMs: 0,
  });
  if (outcome.dialog) throw new Error(`Fresh Chat Resume ${label} opened a dialog instead of submitting.`);
  return point;
}

async function createFreshChatResume({ resumeId, sourceTabId, sourceConversationId, prompt }: {
  resumeId?: unknown;
  sourceTabId?: unknown;
  sourceConversationId?: unknown;
  prompt?: unknown;
} = {}) {
  if (typeof resumeId !== "string" || !/^resume-[a-z0-9-]{6,80}$/u.test(resumeId)) {
    throw new Error("Fresh Chat Resume id is invalid.");
  }
  if (typeof sourceTabId !== "number" || !Number.isInteger(sourceTabId) || sourceTabId < 1) throw new Error("Fresh Chat Resume source tab id is invalid.");
  if (typeof sourceConversationId !== "string" || !/^[A-Za-z0-9-]{8,160}$/u.test(sourceConversationId)) {
    throw new Error("Fresh Chat Resume source conversation id is invalid.");
  }
  const message = String(prompt || "");
  if (!message || message.length > 2_000 || /\0/u.test(message)) throw new Error("Fresh Chat Resume prompt is invalid.");

  const prior = await findFreshChatResumeReceipt(resumeId);
  if (prior) {
    if (prior.sourceConversationId !== sourceConversationId) {
      throw new Error("Fresh Chat Resume id is already bound to another source conversation.");
    }
    return freshChatResumeReceiptResult(prior, true);
  }

  const sourceTab = await workerTabs().get(sourceTabId);
  const sourceRoute = chatGptResumeRoute(sourceTab);
  if (!sourceRoute || sourceRoute.conversationId !== sourceConversationId) {
    throw new Error("Fresh Chat Resume source conversation changed or has an unsupported route.");
  }

  const claim = await claimFreshChatResumeReceipt(resumeId, sourceRoute);
  if (!claim.claimed) return freshChatResumeReceiptResult(claim.receipt, true);

  try {
    const tabs = workerTabs();
    if (!tabs.create) throw new Error("Chrome tabs.create API is unavailable.");
    const created = await tabs.create({ url: sourceRoute.freshChatUrl, active: false });
    if (typeof created?.id !== "number" || !Number.isInteger(created.id)) throw new Error("Chrome did not return a Fresh Chat Resume destination tab id.");
    await updateFreshChatResumeReceipt(resumeId, { status: "destination_created", destinationTabId: created.id });

    await waitForFreshChatHome(created.id, sourceRoute);
    await waitForFreshChatComposer(created.id, sourceRoute);

    beginTabOperation(created.id);
    try {
      await requireDebuggableTab(created.id);
      await attachTab(created.id);
      await fillSelectorWithSemanticInput(
        created.id,
        '#prompt-textarea[contenteditable="true"][role="textbox"], [data-composer-markdown][contenteditable="true"][role="textbox"]',
        message,
        { label: "composer" },
      );
      await updateFreshChatResumeReceipt(resumeId, { status: "filled" });
      const submitDeadline = Date.now() + 4_000;
      const submitStableMs = 500;
      let ready = false;
      let readySince = null;
      let lastSubmitReason = "not_ready";
      while (Date.now() < submitDeadline) {
        const destinationTab = await workerTabs().get(created.id);
        const destinationHomeRoute = chatGptFreshHomeRoute(destinationTab);
        if (!sameFreshChatScope(sourceRoute, destinationHomeRoute)) {
          throw new Error("Fresh Chat Resume destination scope changed before submit.");
        }
        const submitTarget = await send(created.id, "Runtime.evaluate", {
          expression: `(() => {
            // Fresh Chat Resume trusted submit target
            const composer = document.querySelector('#prompt-textarea[contenteditable="true"][role="textbox"], [data-composer-markdown][contenteditable="true"][role="textbox"]');
            const button = document.querySelector(${JSON.stringify(CHATGPT_SEND_SELECTOR)});
            const turns = document.querySelectorAll('[data-message-author-role], section[data-turn], [data-turn-key]');
            if (turns.length) return { ready: false, reason: "destination_not_empty" };
            if (!composer || !button || !button.isConnected) return { ready: false, reason: "send_button_missing" };
            if (${CHATGPT_COMPOSER_PLAIN_TEXT_JS}(composer) !== ${JSON.stringify(message)}) return { ready: false, reason: "composer_changed" };
            if (Boolean(button.disabled) || button.getAttribute("aria-disabled") === "true") return { ready: false, reason: "send_disabled" };
            return { ready: true };
          })()`,
          returnByValue: true,
          silent: true,
        });
        if (submitTarget?.exceptionDetails) {
          const submitError = submitTarget.exceptionDetails?.exception?.description
            || submitTarget.exceptionDetails?.text
            || "unknown";
          throw new Error(`Fresh Chat Resume submit target failed: ${submitError}`);
        }
        const candidate = cdpObject(submitTarget?.result?.value);
        if (candidate?.ready === true) {
          if (readySince == null) readySince = Date.now();
          if (Date.now() - readySince >= submitStableMs) {
            ready = true;
            break;
          }
          await sleep(100);
          continue;
        }
        readySince = null;
        lastSubmitReason = typeof candidate?.reason === "string" ? candidate.reason : "not_ready";
        if (lastSubmitReason === "composer_changed" || lastSubmitReason === "destination_not_empty") {
          throw new Error(`Fresh Chat Resume submit target failed: ${lastSubmitReason}`);
        }
        await sleep(100);
      }
      if (!ready) throw new Error(`Fresh Chat Resume submit target timed out: ${lastSubmitReason}`);
      await clickSelectorWithActionability(
        created.id,
        CHATGPT_SEND_SELECTOR,
        { label: "send button" },
      );
      await updateFreshChatResumeReceipt(resumeId, { status: "submitted" });
    } finally {
      scheduleDetach(created.id, CONTINUATION_MUTATION_DETACH_MS);
      endTabOperation(created.id);
    }

    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      await sleep(100);
      const tab = await workerTabs().get(created.id);
      const destinationRoute = chatGptResumeRoute(tab);
      if (destinationRoute && sameFreshChatScope(sourceRoute, destinationRoute)) {
        if (destinationRoute.conversationId === sourceRoute.conversationId) {
          throw new Error("Fresh Chat Resume destination reused the source conversation identity.");
        }
        const confirmed = await updateFreshChatResumeReceipt(resumeId, {
          status: "confirmed",
          destinationConversationId: destinationRoute.conversationId,
          destinationCanonicalUrl: destinationRoute.canonicalUrl,
          reason: null,
        });
        return freshChatResumeReceiptResult(confirmed, false);
      }
      if (destinationRoute && !sameFreshChatScope(sourceRoute, destinationRoute)) {
        throw new Error("Fresh Chat Resume destination conversation scope does not match the source.");
      }
    }
    throw new Error("Fresh Chat Resume destination conversation identity could not be confirmed.");
  } catch (error) {
    const ambiguous = await updateFreshChatResumeReceipt(resumeId, {
      status: "ambiguous",
      reason: errorMessage(error).slice(0, 300),
    }).catch(() => claim.receipt);
    return freshChatResumeReceiptResult(ambiguous, false);
  }
}

function chatGptConversationIdentity(tabOrUrl: ChatGptTabRouteInput): ChatGptConversationIdentity | null {
  const tab = typeof tabOrUrl === "string" ? { url: tabOrUrl } : (tabOrUrl || {});
  const rawUrl = String(tab.url || "");
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "chatgpt.com") return null;
  const parts = parsed.pathname.split("/").filter(Boolean);
  let conversationIndex = -1;
  for (let index = parts.length - 2; index >= 0; index -= 1) {
    if (parts[index] === "c") {
      conversationIndex = index;
      break;
    }
  }
  if (conversationIndex < 0) return null;
  const conversationId = String(parts[conversationIndex + 1] || "");
  if (!/^[A-Za-z0-9-]{8,160}$/u.test(conversationId)) return null;
  const canonicalPath = `/${parts.slice(0, conversationIndex + 2).join("/")}`;
  return {
    conversationId,
    canonicalUrl: `https://chatgpt.com${canonicalPath}`,
    title: String(tab.title || "ChatGPT").slice(0, 200),
  };
}

function normalizeAutoContinueTarget(value: unknown): AutoContinueTarget {
  if (!value || typeof value !== "object" || Array.isArray(value)) return Object.freeze({ mode: "task-tab" });
  const persisted = value as Record<string, unknown>;
  if (persisted.mode === "task-tab") return Object.freeze({ mode: "task-tab" });
  if (persisted.mode !== "pinned" || typeof persisted.tabId !== "number" || !Number.isInteger(persisted.tabId) || persisted.tabId < 1) {
    return Object.freeze({ mode: "task-tab" });
  }
  const conversationId = String(persisted.conversationId || "");
  if (!/^[A-Za-z0-9-]{8,160}$/u.test(conversationId)) return Object.freeze({ mode: "task-tab" });
  return Object.freeze({
    mode: "pinned",
    tabId: persisted.tabId,
    conversationId,
    canonicalUrl: String(persisted.canonicalUrl || "").slice(0, 500),
    title: String(persisted.title || "ChatGPT").slice(0, 200),
  });
}

async function ensureAutoContinueTargetLoaded(): Promise<AutoContinueTarget> {
  if (autoContinueTargetLoaded) return autoContinueTarget;
  if (!autoContinueTargetLoadPromise) {
    autoContinueTargetLoadPromise = (async () => {
      try {
        const stored = await workerStorageLocal().get(AUTO_CONTINUE_TARGET_STORAGE_KEY);
        autoContinueTarget = normalizeAutoContinueTarget(stored?.[AUTO_CONTINUE_TARGET_STORAGE_KEY]);
      } catch {
        autoContinueTarget = Object.freeze({ mode: "task-tab" });
      }
      autoContinueTargetLoaded = true;
      return autoContinueTarget;
    })();
  }
  return await autoContinueTargetLoadPromise;
}

async function listChatGptConversationTabs() {
  const tabs = await workerTabs().query({});
  return tabs.flatMap((tab) => {
    // A tab leaving ChatGPT is not a stable conversation to offer in popup.
    if (typeof tab.pendingUrl === "string" && tab.pendingUrl.length > 0) return [];
    const identity = chatGptConversationIdentity(tab);
    if (!identity || typeof tab.id !== "number" || !Number.isInteger(tab.id)) return [];
    return [{
      tabId: tab.id,
      title: identity.title,
      conversationId: identity.conversationId,
      canonicalUrl: identity.canonicalUrl,
      active: Boolean(tab.active),
    }];
  }).slice(0, 50);
}

async function setAutoContinueTarget({ mode, tabId }: { mode?: unknown; tabId?: unknown } = {}) {
  if (mode === "task-tab") {
    autoContinueTarget = Object.freeze({ mode: "task-tab" });
  } else if (mode === "pinned") {
    if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 1) throw new Error("Pinned Auto Continue target requires a valid tab id.");
    const tab = await workerTabs().get(tabId);
    if (typeof tab.pendingUrl === "string" && tab.pendingUrl.length > 0) {
      throw new Error("Only a committed ChatGPT conversation can be pinned; navigation is pending.");
    }
    const identity = chatGptConversationIdentity(tab);
    if (!identity) throw new Error("Only an open chatgpt.com conversation can be pinned for Auto Continue.");
    autoContinueTarget = Object.freeze({ mode: "pinned", tabId, ...identity });
  } else {
    throw new Error("Auto Continue target mode must be task-tab or pinned.");
  }
  await workerStorageLocal().set({ [AUTO_CONTINUE_TARGET_STORAGE_KEY]: autoContinueTarget });
  autoContinueTargetLoaded = true;
  return await autoContinueTargetStatus();
}

async function autoContinueTargetStatus({ includeTabs = true }: { includeTabs?: boolean } = {}) {
  await ensureAutoContinueTargetLoaded();
  const tabs = includeTabs ? await listChatGptConversationTabs() : [];
  let pinnedValid = null;
  const selectedTarget = autoContinueTarget;
  if (selectedTarget.mode === "pinned") {
    const current = tabs.find((tab) => tab.tabId === selectedTarget.tabId);
    pinnedValid = Boolean(current && current.conversationId === selectedTarget.conversationId
      && current.canonicalUrl === selectedTarget.canonicalUrl);
  }
  return {
    autoContinueVersion: AUTO_CONTINUE_VERSION,
    target: { ...autoContinueTarget },
    pinnedValid,
    tabs,
  };
}

function normalizeChatGptContinuationState(value: unknown): ChatGptObserverState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const received = value as Record<string, unknown>;
  const startedAt = received.generationStartedAtMs;
  return Object.freeze({
    generationActive: received.generationActive === true,
    generationStartedAtMs: received.generationActive === true
      && typeof startedAt === "number" && Number.isSafeInteger(startedAt)
      && startedAt > 0 && startedAt <= Date.now() + 5_000 ? startedAt : null,
    userEpoch: typeof received.userEpoch === "string" ? received.userEpoch.slice(0, 200) : null,
    assistantTurnKey: typeof received.assistantTurnKey === "string" ? received.assistantTurnKey.slice(0, 200) : null,
    composerReady: received.composerReady === true,
    composerEmpty: received.composerEmpty === true,
  });
}

function rememberChatGptContinuationState(tabId: number, tabUrl: string, state: unknown): ChatGptObserverState | null {
  if (!Number.isInteger(tabId) || typeof tabUrl !== "string") return null;
  const normalized = normalizeChatGptContinuationState(state);
  if (!normalized) return null;
  const record = Object.freeze({ state: normalized, tabUrl, observedAt: Date.now() });
  chatGptContinuationStateCache.set(tabId, record);
  return normalized;
}

function cachedChatGptContinuationState(tab: WorkerTab): ChatGptObserverState | null {
  if (typeof tab.id !== "number" || !Number.isInteger(tab.id)) return null;
  const record = chatGptContinuationStateCache.get(tab.id);
  if (!record) return null;
  if (record.tabUrl !== tab.url || Date.now() - record.observedAt > CHATGPT_CONTINUATION_CACHE_MAX_AGE_MS) return null;
  return record.state;
}

async function chatGptContinuationState(tabId: number) {
  const tab = await chooseTab(tabId);
  // A committed conversation URL does not authorize another turn while Chrome
  // is already navigating this tab elsewhere (even before tab.url updates).
  if (typeof tab.pendingUrl === "string" && tab.pendingUrl.length > 0) {
    throw new Error("Auto Continue target has a pending navigation; wait for a committed ChatGPT page.");
  }
  const identity = chatGptConversationIdentity(tab);
  if (!identity || typeof tab.id !== "number" || !Number.isInteger(tab.id) || typeof tab.url !== "string") {
    throw new Error("Auto Continue target is not a valid chatgpt.com conversation tab.");
  }

  let state = null;
  try {
    const response = await workerTabs().sendMessage(tab.id, { type: CHATGPT_CONTINUATION_STATE_GET });
    const received = response && typeof response === "object" && "state" in response ? response.state : null;
    state = rememberChatGptContinuationState(tab.id, tab.url, received);
  } catch {
    state = cachedChatGptContinuationState(tab);
  }
  if (!state) {
    throw new Error("ChatGPT continuation state observer is unavailable. Reload the ChatGPT tab so Equinox Browser can observe turn state without debugger access.");
  }

  return {
    autoContinueVersion: AUTO_CONTINUE_VERSION,
    tabId: tab.id,
    ...identity,
    ...state,
  };
}

// These are independent top-frame read-only observations. A bounded wave
// avoids serial Chrome IPC latency without flooding the MV3 worker. Keep the
// input order and inspect every result before electing a unique target.
async function readConversationTabStates(tabs: Awaited<ReturnType<typeof listChatGptConversationTabs>>) {
  const states: Array<Awaited<ReturnType<typeof chatGptContinuationState>>> = [];
  const concurrency = 8;
  for (let offset = 0; offset < tabs.length; offset += concurrency) {
    const observations = await Promise.allSettled(tabs.slice(offset, offset + concurrency)
      .map(tab => chatGptContinuationState(tab.tabId)));
    for (const observation of observations) {
      if (observation.status === "fulfilled") states.push(observation.value);
      // A disappearing/restricted tab or missing observer is not eligible.
    }
  }
  return states;
}

async function resolveAutoContinueTarget() {
  await ensureAutoContinueTargetLoaded();
  const selectedTarget = autoContinueTarget;
  if (selectedTarget.mode === "pinned") {
    let tab;
    try {
      tab = await workerTabs().get(selectedTarget.tabId);
    } catch {
      return { autoContinueVersion: AUTO_CONTINUE_VERSION, mode: "pinned", status: "invalid", reason: "pinned_tab_closed" };
    }
    // Pinning the last committed URL must not survive an in-flight navigation.
    const identity = typeof tab.pendingUrl === "string" && tab.pendingUrl.length > 0
      ? null : chatGptConversationIdentity(tab);
    if (!identity || identity.conversationId !== selectedTarget.conversationId
      || identity.canonicalUrl !== selectedTarget.canonicalUrl) {
      return { autoContinueVersion: AUTO_CONTINUE_VERSION, mode: "pinned", status: "invalid", reason: "pinned_conversation_changed" };
    }
    if (typeof tab.id !== "number" || tab.id !== selectedTarget.tabId) {
      return { autoContinueVersion: AUTO_CONTINUE_VERSION, mode: "pinned", status: "invalid", reason: "pinned_tab_changed" };
    }
    const state = await chatGptContinuationState(tab.id);
    return {
      autoContinueVersion: AUTO_CONTINUE_VERSION,
      mode: "pinned",
      status: state.generationActive && state.assistantTurnKey ? "ready" : "idle",
      target: state,
    };
  }

  const tabs = await listChatGptConversationTabs();
  const generating = [];
  for (const state of await readConversationTabStates(tabs)) {
    if (state.generationActive && state.assistantTurnKey) generating.push(state);
  }
  if (generating.length === 1) {
    return { autoContinueVersion: AUTO_CONTINUE_VERSION, mode: "task-tab", status: "ready", target: generating[0] };
  }
  return {
    autoContinueVersion: AUTO_CONTINUE_VERSION,
    mode: "task-tab",
    status: generating.length === 0 ? "idle" : "ambiguous",
    reason: generating.length === 0 ? "no_generating_chatgpt_tab" : "multiple_generating_chatgpt_tabs",
    candidateCount: generating.length,
  };
}

async function resolveTurnBudgetTarget() {
  // Auto Continue's explicit pin is also the Turn Budget scope. Never fall
  // through to a different generating tab when the pinned one is idle/closed.
  await ensureAutoContinueTargetLoaded();
  if (autoContinueTarget.mode === "pinned") {
    const pinned = autoContinueTarget;
    let tab: WorkerTab;
    try { tab = await workerTabs().get(pinned.tabId); }
    catch { return { mode: "pinned", status: "idle", reason: "pinned_tab_closed" }; }
    const identity = typeof tab.pendingUrl === "string" && tab.pendingUrl.length > 0
      ? null : chatGptConversationIdentity(tab);
    if (!identity || identity.conversationId !== pinned.conversationId
      || identity.canonicalUrl !== pinned.canonicalUrl) {
      return { mode: "pinned", status: "idle", reason: "pinned_conversation_changed" };
    }
    let state: Awaited<ReturnType<typeof chatGptContinuationState>>;
    try { state = await chatGptContinuationState(pinned.tabId); }
    catch { return { mode: "pinned", status: "idle", reason: "pinned_observer_unavailable" }; }
    if (state.generationActive && (state.userEpoch || state.assistantTurnKey)) {
      return { mode: "pinned", status: "ready", target: state };
    }
    if (state.composerReady && !state.composerEmpty) {
      return { mode: "pinned", status: "composing", reason: "draft_not_turn_completion" };
    }
    return { mode: "pinned", status: "idle", reason: "pinned_tab_not_generating" };
  }

  const tabs = await listChatGptConversationTabs();
  const generating = [];
  let composing = false;
  for (const state of await readConversationTabStates(tabs)) {
    if (state.generationActive && (state.userEpoch || state.assistantTurnKey)) generating.push(state);
    // A draft can temporarily change ChatGPT's stop/send-button markup.
    // It is not evidence that an already observed assistant turn ended.
    if (state.composerReady && !state.composerEmpty) composing = true;
  }
  if (generating.length === 1) {
    return { status: "ready", target: generating[0] };
  }
  if (generating.length === 0 && composing) return { status: "composing", reason: "draft_not_turn_completion" };
  return {
    status: generating.length === 0 ? "idle" : "ambiguous",
    reason: generating.length === 0 ? "no_generating_chatgpt_tab" : "multiple_generating_chatgpt_tabs",
    candidateCount: generating.length,
  };
}

// Storage is user/browser-controlled state: never trust a persisted delivery
// token merely because it comes from Chrome's local storage array.
type DeliveryReceipt = {
  continuationId?: string;
  deliveryId?: string;
  claimedAt?: string;
};
async function storedDeliveryReceipts(storageKey: string, idField: "continuationId" | "deliveryId"): Promise<DeliveryReceipt[]> {
  const data = await workerStorageLocal().get(storageKey);
  const rows = data[storageKey];
  if (!Array.isArray(rows)) return [];
  const validated = rows.filter((item: unknown): item is DeliveryReceipt => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const record = item as Record<string, unknown>;
    return typeof record[idField] === "string";
  });
  if (validated.length !== rows.length) throw new Error("Delivery receipt store is invalid.");
  return validated;
}

function withAutoContinueReceiptMutation<T>(operation: () => Promise<T>): Promise<T> {
  const run = autoContinueReceiptMutation.then(operation, operation);
  autoContinueReceiptMutation = run.then(() => {}, () => {});
  return run;
}

async function hasAutoContinueReceipt(continuationId: string): Promise<boolean> {
  const current = await storedDeliveryReceipts(AUTO_CONTINUE_RECEIPTS_STORAGE_KEY, "continuationId");
  return current.some((item) => item?.continuationId === continuationId);
}

async function claimAutoContinueReceipt(continuationId: string): Promise<boolean> {
  return await withAutoContinueReceiptMutation(async () => {
    const current = await storedDeliveryReceipts(AUTO_CONTINUE_RECEIPTS_STORAGE_KEY, "continuationId");
    if (current.some((item) => item?.continuationId === continuationId)) return false;
    const next = [...current, { continuationId, claimedAt: new Date().toISOString() }]
      .slice(-MAX_AUTO_CONTINUE_RECEIPTS);
    await workerStorageLocal().set({ [AUTO_CONTINUE_RECEIPTS_STORAGE_KEY]: next });
    return true;
  });
}

function withChatBridgeReceiptMutation<T>(operation: () => Promise<T>): Promise<T> {
  const run = chatBridgeReceiptMutation.then(operation, operation);
  chatBridgeReceiptMutation = run.then(() => {}, () => {});
  return run;
}

async function hasChatBridgeReceipt(deliveryId: string): Promise<boolean> {
  const current = await storedDeliveryReceipts(CHAT_BRIDGE_RECEIPTS_STORAGE_KEY, "deliveryId");
  return current.some((item) => item?.deliveryId === deliveryId);
}

async function claimChatBridgeReceipt(deliveryId: string): Promise<boolean> {
  return await withChatBridgeReceiptMutation(async () => {
    const current = await storedDeliveryReceipts(CHAT_BRIDGE_RECEIPTS_STORAGE_KEY, "deliveryId");
    if (current.some((item) => item?.deliveryId === deliveryId)) return false;
    const next = [...current, { deliveryId, claimedAt: new Date().toISOString() }]
      .slice(-MAX_CHAT_BRIDGE_RECEIPTS);
    await workerStorageLocal().set({ [CHAT_BRIDGE_RECEIPTS_STORAGE_KEY]: next });
    return true;
  });
}

async function assertAutoContinueConversationStillCommitted(
  tabId: number,
  expectedCanonicalUrl: string,
  pinnedAdmission: Extract<AutoContinueTarget, { mode: "pinned" }> | null = null,
): Promise<void> {
  const tab = await workerTabs().get(tabId);
  if (typeof tab.pendingUrl === "string" && tab.pendingUrl.length > 0) {
    throw new Error("Auto Continue target has a pending navigation; refusing to mutate or submit the composer.");
  }
  const current = chatGptConversationIdentity(tab);
  if (!current || current.canonicalUrl !== expectedCanonicalUrl) {
    throw new Error("Auto Continue conversation changed before composing or submitting.");
  }
  // A user repinning the popup during an in-flight CDP mutation revokes the
  // original pinned delivery, even while the tab itself stays committed.
  if (pinnedAdmission && (autoContinueTarget.mode !== "pinned"
    || autoContinueTarget.tabId !== pinnedAdmission.tabId
    || autoContinueTarget.conversationId !== pinnedAdmission.conversationId
    || autoContinueTarget.canonicalUrl !== pinnedAdmission.canonicalUrl)) {
    throw new Error("Pinned Auto Continue target changed before composing or submitting.");
  }
}

async function deliverAutoContinuation({
  continuationId,
  tabId,
  conversationId,
  userEpoch,
  assistantTurnKey,
  prompt,
}: {
  continuationId?: unknown;
  tabId?: unknown;
  conversationId?: unknown;
  userEpoch?: unknown;
  assistantTurnKey?: unknown;
  prompt?: unknown;
} = {}) {
  if (typeof continuationId !== "string" || !/^cont-[a-z0-9-]{6,80}$/u.test(continuationId)) {
    throw new Error("Auto Continue delivery id is invalid.");
  }
  if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 1) throw new Error("Auto Continue delivery tab id is invalid.");
  if (typeof conversationId !== "string" || !/^[A-Za-z0-9-]{8,160}$/u.test(conversationId)) {
    throw new Error("Auto Continue conversation id is invalid.");
  }
  if (typeof userEpoch !== "string" || userEpoch.length < 1 || userEpoch.length > 200) {
    throw new Error("Auto Continue user epoch is invalid.");
  }
  if (typeof assistantTurnKey !== "string" || assistantTurnKey.length < 1 || assistantTurnKey.length > 200) {
    throw new Error("Auto Continue assistant turn key is invalid.");
  }
  const message = String(prompt || "");
  if (!message || message.length > 2_000 || /\0/u.test(message)) throw new Error("Auto Continue prompt is invalid.");

  if (await hasAutoContinueReceipt(continuationId)) {
    return {
      autoContinueVersion: AUTO_CONTINUE_VERSION,
      continuationId,
      tabId,
      confirmed: false,
      duplicatePrevented: true,
      ambiguous: false,
    };
  }

  const before = await chatGptContinuationState(tabId);
  if (before.conversationId !== conversationId) throw new Error("Auto Continue conversation changed before delivery.");
  if (before.userEpoch !== userEpoch) throw new Error("A new user message arrived before Auto Continue delivery.");
  if (before.assistantTurnKey !== assistantTurnKey) throw new Error("The assistant turn changed before Auto Continue delivery.");
  if (before.generationActive) throw new Error("ChatGPT is still generating; Auto Continue delivery is not ready.");
  if (!before.composerReady || !before.composerEmpty) throw new Error("ChatGPT composer is unavailable or contains human input.");

  // A pinned target's route scope must be honored at the final delivery
  // boundary too, not just in the popup or earlier target resolution.
  await ensureAutoContinueTargetLoaded();
  if (autoContinueTarget.mode === "pinned" && (
    autoContinueTarget.tabId !== tabId
    || autoContinueTarget.conversationId !== conversationId
    || autoContinueTarget.canonicalUrl !== before.canonicalUrl
  )) {
    throw new Error("Pinned Auto Continue conversation route changed before delivery.");
  }

  const pinnedAdmission = autoContinueTarget.mode === "pinned" ? autoContinueTarget : null;
  const claimed = await claimAutoContinueReceipt(continuationId);
  if (!claimed) {
    return {
      autoContinueVersion: AUTO_CONTINUE_VERSION,
      continuationId,
      tabId,
      confirmed: false,
      duplicatePrevented: true,
      ambiguous: false,
    };
  }

  const hadDebuggerAttachment = attachedTabs.has(tabId);
  await requireDebuggableTab(tabId);
  await attachTab(tabId);
  try {
    const focusResult = await send(tabId, "Runtime.evaluate", {
    expression: `(() => {
      const composer = ${VISIBLE_CHATGPT_COMPOSER_JS};
      if (!composer) throw new Error('ChatGPT composer is unavailable');
      if (String(composer.textContent || '').trim()) throw new Error('ChatGPT composer is not empty');
      composer.focus();
      return { focused: document.activeElement === composer };
    })()`,
    returnByValue: true,
  });
  if (focusResult?.exceptionDetails || cdpObject(focusResult?.result?.value)?.focused !== true) {
    throw new Error(focusResult?.exceptionDetails?.exception?.description || focusResult?.exceptionDetails?.text || "Auto Continue could not focus the ChatGPT composer.");
  }
  await assertAutoContinueConversationStillCommitted(tabId, before.canonicalUrl, pinnedAdmission);
  await send(tabId, "Input.insertText", { text: message });
  const fillResult = await send(tabId, "Runtime.evaluate", {
    expression: `(() => {
      const composer = ${VISIBLE_CHATGPT_COMPOSER_JS};
      return composer ? ${CHATGPT_COMPOSER_PLAIN_TEXT_JS}(composer) : null;
    })()`,
    returnByValue: true,
  });
  if (fillResult?.exceptionDetails || String(fillResult?.result?.value || "") !== message) {
    throw new Error(fillResult?.exceptionDetails?.exception?.description || fillResult?.exceptionDetails?.text || "Auto Continue composer fill postcondition failed.");
  }
  await sleep(50);
  await assertAutoContinueConversationStillCommitted(tabId, before.canonicalUrl, pinnedAdmission);
  await dispatchKeyChord(tabId, "Enter", null);

  const deadline = Date.now() + 4_000;
  while (Date.now() < deadline) {
    await sleep(100);
    try {
      const after = await chatGptContinuationState(tabId);
      if (after.conversationId !== conversationId) break;
      if (after.userEpoch && after.userEpoch !== userEpoch) {
        return {
          autoContinueVersion: AUTO_CONTINUE_VERSION,
          continuationId,
          tabId,
          confirmed: true,
          duplicatePrevented: false,
          ambiguous: false,
        };
      }
    } catch {
      break;
    }
  }
    return {
      autoContinueVersion: AUTO_CONTINUE_VERSION,
      continuationId,
      tabId,
      confirmed: false,
      duplicatePrevented: false,
      ambiguous: true,
    };
  } finally {
    if (!hadDebuggerAttachment) {
      scheduleDetach(tabId, CONTINUATION_MUTATION_DETACH_MS);
    }
  }
}



async function readChatBridgeAttachedState(tabId: number) {
  // The existing Auto Continue content observer is the canonical, modern
  // data-turn-key/search-unit/ProseMirror reader. Chat Bridge must use the SAME
  // user/assistant epochs and generation state instead of the removed legacy
  // data-message-id DOM; never infer an idle conversation from missing old nodes.
  const state = await chatGptContinuationState(tabId);
  const normalized = normalizeChatGptContinuationState(state);
  if (!normalized) throw new Error("Chat Bridge current ChatGPT observer returned invalid turn state.");
  return normalized;
}

async function inspectChatBridgeState({ tabId }: { tabId?: unknown } = {}) {
  if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 1) throw new Error("Chat Bridge inspect tab id is invalid.");
  const tab = await chooseTab(tabId);
  const identity = chatGptConversationIdentity(tab);
  if (!identity) throw new Error("Chat Bridge target is not a chatgpt.com conversation.");
  await requireDebuggableTab(tabId);
  const state = await readChatBridgeAttachedState(tabId);
  return {
    chatBridgeVersion: CHAT_BRIDGE_VERSION,
    tabId,
    ...identity,
    ...state,
  };
}

async function deliverChatBridgeMessage({
  deliveryId,
  tabId,
  conversationId,
  userEpoch,
  assistantTurnKey,
  text,
  toolName,toolKind,
  filePath,fileName,fileSize,filePaths,fileNames,fileSizes,
}: {
  deliveryId?: unknown;
  tabId?: unknown;
  conversationId?: unknown;
  userEpoch?: unknown;
  assistantTurnKey?: unknown;
  text?: unknown;
  toolName?: unknown;toolKind?: unknown;
  filePath?:unknown;fileName?:unknown;fileSize?:unknown;
  filePaths?:unknown;fileNames?:unknown;fileSizes?:unknown;
} = {}) {
  if (typeof deliveryId !== "string" || !/^tgb-[a-z0-9-]{6,80}$/u.test(deliveryId)) {
    throw new Error("Chat Bridge delivery id is invalid.");
  }
  if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 1) throw new Error("Chat Bridge delivery tab id is invalid.");
  if (typeof conversationId !== "string" || !/^[A-Za-z0-9-]{8,160}$/u.test(conversationId)) {
    throw new Error("Chat Bridge conversation id is invalid.");
  }
  if (typeof userEpoch !== "string" || userEpoch.length < 1 || userEpoch.length > 200) {
    throw new Error("Chat Bridge user epoch is invalid.");
  }
  if (typeof assistantTurnKey !== "string" || assistantTurnKey.length < 1 || assistantTurnKey.length > 200) {
    throw new Error("Chat Bridge assistant turn key is invalid.");
  }
  const message = String(text || "");
  if ((!message && filePath===undefined&&filePaths===undefined)||message.length>4_000||/\0/u.test(message))
    throw new Error("Chat Bridge requires message text or a selected file.");
  if(toolName!==undefined&&(typeof toolName!=="string"||!toolName.trim()
    ||toolName.length>90||/[\x00-\x1f\x7f]/u.test(toolName)
    ||!["tool","app"].includes(String(toolKind))))
    throw new Error("Chat Bridge selected tool identity is invalid.");
  if(toolName===undefined&&toolKind!==undefined)
    throw new Error("Chat Bridge tool kind requires an actual provider choice.");
  const toolMode=typeof toolName==="string"&&toolKind==="tool"
    ?(/^(Web search|Web araması)$/iu.test(toolName)?"search"
      :/^(Create image|Görsel oluştur)$/iu.test(toolName)?"picture"
      :/^(Deep research|Derin araştırma)$/iu.test(toolName)?"research":null)
    :typeof toolName==="string"&&toolKind==="app"
      &&/^(Gmail|Equinox Local)$/u.test(toolName)?"app":null;
  if(toolName!==undefined&&!toolMode)
    throw new Error("This provider tool needs its own verified composer workflow.");
  const expectedHint=toolMode==="search"?"search":toolMode==="picture"?"picture_v2":null;
  if(filePath!==undefined&&(typeof filePath!=="string"||filePath.length<2||filePath.length>4096
    ||!(filePath.startsWith("/")||/^[a-z]:[\\/]/iu.test(filePath))
    ||typeof fileName!=="string"||!fileName.trim()||fileName.length>255
    ||/[/\\\x00-\x1f\x7f]/u.test(fileName)
    ||!Number.isSafeInteger(fileSize)||Number(fileSize)<1||Number(fileSize)>100*1024*1024))
    throw new Error("Chat Bridge file selection is invalid.");
  if(filePath===undefined&&(fileName!==undefined||fileSize!==undefined))
    throw new Error("Chat Bridge file details require an explicit local file.");
  const batchProvided=filePaths!==undefined||fileNames!==undefined||fileSizes!==undefined;
  if(batchProvided&&(!Array.isArray(filePaths)||!Array.isArray(fileNames)
    ||!Array.isArray(fileSizes)||filePaths.length<2||filePaths.length>4
    ||filePaths.length!==fileNames.length||filePaths.length!==fileSizes.length
    ||filePath!==undefined||fileName!==undefined||fileSize!==undefined))
    throw new Error("Chat Bridge batch file identities are invalid.");
  const batch=batchProvided?(filePaths as unknown[]).map((item:unknown,index:number)=>({
    path:item,name:(fileNames as unknown[])[index],size:(fileSizes as unknown[])[index]
  })):[];
  if(batch.some(item=>typeof item.path!=="string"||item.path.length<2||item.path.length>4096
    ||!(item.path.startsWith("/")||/^[a-z]:[\\/]/iu.test(item.path))
    ||typeof item.name!=="string"||!item.name.trim()||item.name.length>255
    ||/[/\\\x00-\x1f\x7f]/u.test(item.name)
    ||!Number.isSafeInteger(item.size)||Number(item.size)<1||Number(item.size)>100*1024*1024)
    ||new Set(batch.map(item=>item.name)).size!==batch.length
    ||batch.reduce((total,item)=>total+(item.size as number),0)>100*1024*1024)
    throw new Error("Chat Bridge batch includes an invalid or duplicate file.");
  const attachments=typeof filePath==="string"
    ?[{path:filePath,name:String(fileName),size:Number(fileSize)}]:batch as Array<{path:string;name:string;size:number}>;
  if(attachments.length&&toolName!==undefined)
    throw new Error("Simultaneous tool mode and attachments are not yet supported.");


  if (await hasChatBridgeReceipt(deliveryId)) {
    return {
      chatBridgeVersion: CHAT_BRIDGE_VERSION,
      deliveryId,
      tabId,
      confirmed: false,
      duplicatePrevented: true,
      ambiguous: false,
    };
  }

  await requireDebuggableTab(tabId);
  await attachTab(tabId);
  let stage = "attached";
  try {
    const before = await readChatBridgeAttachedState(tabId);
    const tab = await chooseTab(tabId);
    const identity = chatGptConversationIdentity(tab);
    if (identity?.conversationId !== conversationId) throw new Error("Chat Bridge conversation changed before delivery.");
    if (before.userEpoch !== userEpoch) throw new Error("A new user message arrived before Chat Bridge delivery.");
    if (before.assistantTurnKey !== assistantTurnKey) throw new Error("The assistant turn changed before Chat Bridge delivery.");
    if (before.generationActive) throw new Error("ChatGPT is still generating; Chat Bridge delivery is not ready.");
    if (!before.composerReady || !before.composerEmpty) throw new Error("ChatGPT composer is unavailable or contains human input.");

    const claimed = await claimChatBridgeReceipt(deliveryId);
    if (!claimed) {
      return {
        chatBridgeVersion: CHAT_BRIDGE_VERSION,
        deliveryId,
        tabId,
        confirmed: false,
        duplicatePrevented: true,
        ambiguous: false,
        stage: "duplicate_prevented",
      };
    }
    stage = "claimed";

    if(typeof toolName==="string"){
      // Only the account's actual provider menu can stage this mode.
      // No hidden provider endpoint or spoofed attachment capability.
      const selected=await send(tabId,"Runtime.evaluate",{
        expression:`(async()=>{
          if(location.origin!=="https://chatgpt.com")return{selected:false,reason:"origin"};
          const composer=${VISIBLE_CHATGPT_COMPOSER_JS};
          if(!composer||String(composer.textContent||"").trim())
            return{selected:false,reason:"composer_not_empty"};
          const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
          const triggers=[...document.querySelectorAll('button[data-composer-navigation-target="add-context"]')]
            .filter(x=>x.getClientRects().length);
          if(triggers.length!==1)return{selected:false,reason:"menu_unavailable"};
          if(triggers[0].getAttribute('aria-expanded')!=='true')triggers[0].click();
          let candidates=[];
          for(let n=0;n<25;n++){
            const sections=[...document.querySelectorAll('[data-mention-section-id]')]
              .filter(x=>x.getClientRects().length
                &&x.getAttribute('data-mention-section-id')===${JSON.stringify(toolKind==="app"?"plugins":"chatgpt-primary")});
            candidates=sections.flatMap(section=>[...section.querySelectorAll('button[data-list-navigation-item]')]
              .filter(row=>row.getClientRects().length
                &&String(row.querySelector('span.truncate.shrink-0')?.textContent||'').trim()===${JSON.stringify(toolName)}));
            if(candidates.length)break;
            await pause(100);
          }
          if(candidates.length!==1)return{selected:false,reason:"tool_not_offered"};
          candidates[0].click();
          for(let n=0;n<35;n++){
            await pause(85);
            const marks=[...composer.querySelectorAll(
              '[data-inline-selection-pill],[app-mention-name][app-mention-display-name]')];
            if(marks.length!==1)continue;
            const mark=marks[0];
            const hint=${JSON.stringify(expectedHint)};
            const valid=hint
              ?mark.hasAttribute('data-inline-selection-pill')
                &&mark.getAttribute('data-system-hint-label')===${JSON.stringify(toolName)}
                &&mark.getAttribute('data-system-hint-type')===hint
                &&mark.getAttribute('data-prompt-link-href')==='chatgpt-system-hint://'+hint
              :mark.getAttribute('app-mention-display-name')===${JSON.stringify(toolName)}
                &&!!mark.getAttribute('app-mention-name')
                &&String(mark.getAttribute('data-prompt-link-href')||'').startsWith('app://')
                &&mark.getAttribute('app-mention-path')===mark.getAttribute('data-prompt-link-href');
            if(!valid)break;
            const empty=composer.cloneNode(true);
            empty.querySelector('[data-inline-selection-pill],[app-mention-name]')?.remove();
            if(String(empty.textContent||'').trim())break;
            if(triggers[0].getAttribute('aria-expanded')==='true')break;
            return{selected:true,kind:hint?'hint':'app',marker:hint||'app'};
          }
          return{selected:false,reason:"provider_tool_not_confirmed"};
        })()`,awaitPromise:true,returnByValue:true,silent:true});
      const value=cdpObject(selected?.result?.value);
      if(selected?.exceptionDetails||value?.selected!==true
        ||value.kind!==(expectedHint?"hint":"app")
        ||value.marker!==(expectedHint||"app"))
        throw new Error("ChatGPT did not confirm the requested account tool before message submission.");
      stage="tool_confirmed";
    }

    if(attachments.length){
      // Obtain the one exact, user-visible ChatGPT composer form's generic
      // hidden file input. Do not touch camera/image-only inputs.
      const inputProbe=await send(tabId,"Runtime.evaluate",{
        expression:`(() => {
          const composer=${VISIBLE_CHATGPT_COMPOSER_JS};
          const form=composer?.closest('form');
          if(!form||String(composer.textContent||'').trim())
            return{ready:false,reason:'composer_drifted'};
          const inputs=[...form.querySelectorAll('input[type="file"][multiple]')]
            .filter(x=>!x.getAttribute('accept'));
          if(inputs.length!==1||!/^[A-Za-z0-9_-]{1,100}$/u.test(inputs[0].id||''))
            return{ready:false,reason:'file_input_ambiguous'};
          if(form.querySelector('span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"],img[alt]'))
            return{ready:false,reason:'existing_attachment'};
          return{ready:true,id:inputs[0].id};
        })()`,returnByValue:true,silent:true});
      const input=cdpObject(inputProbe?.result?.value);
      if(inputProbe?.exceptionDetails||input?.ready!==true||typeof input.id!=="string")
        throw new Error("ChatGPT file input was not uniquely confirmed.");
      await send(tabId,"DOM.enable");
      const document=await send(tabId,"DOM.getDocument",{depth:1});
      const root=Number(document?.root?.nodeId);
      if(!Number.isSafeInteger(root)||root<1)throw new Error("ChatGPT document is unavailable for file upload.");
      const query=await send(tabId,"DOM.querySelector",{nodeId:root,selector:"#"+input.id});
      const fileInputNode=Number(query?.nodeId);
      if(!Number.isSafeInteger(fileInputNode)||fileInputNode<1)
        throw new Error("ChatGPT file input changed before upload.");
      await send(tabId,"DOM.setFileInputFiles",{files:attachments.map(item=>item.path),nodeId:fileInputNode});
      stage="file_staged";
      // This is a browser upload, not yet a confirmed provider attachment.
      // Never send while the React provider is still processing the file.
      let attached=false,stability=0;
      for(let n=0;n<100;n++){
        await sleep(180);
        const observation=await send(tabId,"Runtime.evaluate",{
          expression:`(() => {
            const composer=${VISIBLE_CHATGPT_COMPOSER_JS};
            const form=composer?.closest('form');
            if(!composer||!form||String(composer.textContent||'').trim())
              return{ready:false,reason:'composer_changed'};
            const names=${JSON.stringify(attachments.map(item=>item.name))};
            const buttons=[...form.querySelectorAll('button[aria-label]')];
            const cards=[...form.querySelectorAll('span[class*="group/composer-attachment"],img[alt]')]
              .filter(item=>item.getClientRects().length);
            const confirmed=names.every(name=>
              buttons.filter(x=>x.getClientRects().length&&x.getAttribute('aria-label')===name).length
                +cards.filter(x=>x.tagName==="IMG"&&x.getAttribute('alt')===name).length===1
              &&buttons.filter(x=>x.getClientRects().length
                &&String(x.getAttribute('aria-label')||'').startsWith(name+' ')
                &&/remove|kaldır/iu.test(x.getAttribute('aria-label')||'')).length===1);
            const busy=!!form.querySelector('[aria-busy="true"],[data-testid*="upload-progress"]');
            return{ready:confirmed&&cards.length===names.length&&!busy,
              confirmed,cardCount:cards.length,busy};
          })()`,returnByValue:true,silent:true});
        const value=cdpObject(observation?.result?.value);
        if(observation?.exceptionDetails)break;
        if(value?.ready===true)stability++;else stability=0;
        if(stability>=4){attached=true;break;}
      }
      if(!attached)throw new Error("ChatGPT has not confirmed the file attachment; no message was submitted.");
      stage="file_confirmed";
    }

    const focusResult = await send(tabId, "Runtime.evaluate", {
      expression: `(() => {
        const composer = ${VISIBLE_CHATGPT_COMPOSER_JS};
        if (!composer) throw new Error('ChatGPT composer is unavailable');
        const marks = composer.querySelectorAll(
          '[data-inline-selection-pill],[app-mention-name][app-mention-display-name]');
        if(${JSON.stringify(typeof toolName==="string")}){
          const mark=marks[0];
          const hint=${JSON.stringify(expectedHint)};
          const valid=mark&&marks.length===1&&(hint
            ?mark.getAttribute('data-system-hint-label')===${JSON.stringify(toolName??"")}
              &&mark.getAttribute('data-system-hint-type')===hint
            :mark.getAttribute('app-mention-display-name')===${JSON.stringify(toolName??"")}
              &&String(mark.getAttribute('data-prompt-link-href')||'').startsWith('app://'));
          if(!valid)throw new Error('ChatGPT tool selection changed before text entry');
          const rest=composer.cloneNode(true);
          rest.querySelector('[data-inline-selection-pill],[app-mention-name]')?.remove();
          if(String(rest.textContent||'').trim())throw new Error('ChatGPT composer already contains human input');
        }else if(marks.length||String(composer.textContent||'').trim()){
          throw new Error('ChatGPT composer is not empty');
        }
        composer.focus();
        if(${JSON.stringify(typeof toolName==="string")}){
          const selection=getSelection(),range=document.createRange();
          range.selectNodeContents(composer);
          range.collapse(false);
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
        return { focused: document.activeElement === composer };
      })()`,
      returnByValue: true,
      silent: true,
    });
    if (focusResult?.exceptionDetails || cdpObject(focusResult?.result?.value)?.focused !== true) {
      throw new Error(focusResult?.exceptionDetails?.exception?.description || focusResult?.exceptionDetails?.text || "Chat Bridge could not focus the ChatGPT composer.");
    }
    if(message)await send(tabId, "Input.insertText", { text: message });
    stage = "filled";

    const chatBridgeSendSelector = CHATGPT_SEND_SELECTOR;
    const submitDeadline = Date.now() + 4_000;
    let submitReady = false;
    let lastSubmitReason = "not_ready";
    while (Date.now() < submitDeadline) {
      const submitTarget = await send(tabId, "Runtime.evaluate", {
        expression: `(() => {
          // Chat Bridge trusted submit readiness after real Input.insertText.
          const composer = ${VISIBLE_CHATGPT_COMPOSER_JS};
          const button = document.querySelector(${JSON.stringify(chatBridgeSendSelector)});
          if (!composer) return { ready: false, reason: "composer_missing" };
          if (!String(composer.textContent || '').trim() && !${JSON.stringify(attachments.length>0)})
            return { ready: false, reason: "composer_empty" };
          if (!button || !button.isConnected) return { ready: false, reason: "send_button_missing" };
          if (button.getAttribute('data-testid') === 'stop-button') return { ready: false, reason: "generation_active" };
          if (Boolean(button.disabled) || button.getAttribute('aria-disabled') === 'true') return { ready: false, reason: "send_disabled" };
          return { ready: true, reason: null };
        })()`,
        returnByValue: true,
        silent: true,
      });
      if (submitTarget?.exceptionDetails) throw new Error(submitTarget.exceptionDetails?.exception?.description || submitTarget.exceptionDetails?.text || "Chat Bridge submit readiness failed.");
      const candidate = cdpObject(submitTarget?.result?.value);
      if (candidate?.ready === true) { submitReady = true; break; }
      lastSubmitReason = typeof candidate?.reason === "string" ? candidate.reason : "not_ready";
      if (lastSubmitReason === "composer_missing" || lastSubmitReason === "generation_active") {
        throw new Error(`Chat Bridge submit target failed: ${lastSubmitReason}.`);
      }
      await sleep(100);
    }
    if (!submitReady) throw new Error(`Chat Bridge submit target timed out: ${lastSubmitReason}.`);
    stage = "submit_ready";

    // Activating the exact submit control with a trusted Enter key avoids a
    // coordinate click against ChatGPT's moving, 36px composer action. A
    // missed mouse click previously left the Telegram message staged forever.
    // Do not fall back to a second submit: the durable receipt owns this one
    // attempt, and only a changed user epoch can confirm delivery.
    const submitFocus = await send(tabId, "Runtime.evaluate", {
      expression: `(() => {
        // Chat Bridge coordinate-free submit: focus the trusted Send button.
        const composer = ${VISIBLE_CHATGPT_COMPOSER_JS};
        const button = document.querySelector(${JSON.stringify(chatBridgeSendSelector)});
        // Input.insertText turns line breaks into sibling <p> nodes in
        // ChatGPT's contenteditable composer. textContent silently drops the
        // paragraph boundaries, so exact multi-line delivery must restore
        // those separators before matching the staged source message.
        const clone=composer?.cloneNode(true);
        const marks=clone?.querySelectorAll(
          '[data-inline-selection-pill],[app-mention-name][app-mention-display-name]');
        if(${JSON.stringify(typeof toolName==="string")}){
          const mark=marks?.[0],hint=${JSON.stringify(expectedHint)};
          const valid=mark&&marks?.length===1&&(hint
            ?mark.getAttribute('data-system-hint-label')===${JSON.stringify(toolName??"")}
              &&mark.getAttribute('data-system-hint-type')===hint
            :mark.getAttribute('app-mention-display-name')===${JSON.stringify(toolName??"")}
              &&String(mark.getAttribute('data-prompt-link-href')||'').startsWith('app://'));
          if(!valid)return{focused:false,reason:"tool_changed"};
          mark.remove();
        }else if(marks?.length){
          return{focused:false,reason:"unexpected_tool"};
        }
        const children=clone?Array.from(clone.children):[];
        const stagedText=children.length&&children.every(node=>node.tagName==='P')
          ?children.map(node=>String(node.textContent||'')).join('\\n').trim()
          :String(clone?.textContent||'').trim();
        if(!composer||stagedText!==${JSON.stringify(message.trim())})
          return{focused:false,reason:"composer_changed"};
        if(${JSON.stringify(attachments.length>0)}){
          const form=composer.closest('form');
          const buttons=[...(form?.querySelectorAll('button[aria-label]')||[])];
          const names=${JSON.stringify(attachments.map(item=>item.name))};
          const cards=[...(form?.querySelectorAll('span[class*="group/composer-attachment"],img[alt]')||[])]
            .filter(item=>item.getClientRects().length);
          const confirmed=names.every(name=>
            buttons.filter(x=>x.getClientRects().length
              &&x.getAttribute('aria-label')===name).length
              +cards.filter(x=>x.tagName==="IMG"&&x.getAttribute('alt')===name).length===1
            &&buttons.filter(x=>x.getClientRects().length
              &&String(x.getAttribute('aria-label')||'').startsWith(name+' ')
              &&/remove|kaldır/iu.test(x.getAttribute('aria-label')||'')).length===1);
          const busy=!!form?.querySelector('[aria-busy="true"],[data-testid*="upload-progress"]');
          if(!confirmed||cards.length!==names.length||busy)
            return{focused:false,reason:"attachments_changed"};
        }
        if (!button || !button.isConnected || button.type !== 'submit') return { focused: false, reason: "send_button_missing" };
        const form = composer.closest('form');
        if (!form || button.closest('form') !== form) return { focused: false, reason: "send_button_scope_changed" };
        if (button.disabled || button.getAttribute('aria-disabled') === 'true') return { focused: false, reason: "send_disabled" };
        button.focus({ preventScroll: true });
        return { focused: document.activeElement === button, reason: document.activeElement === button ? null : "send_focus_failed" };
      })()`,
      returnByValue: true,
      silent: true,
    });
    if (submitFocus?.exceptionDetails || cdpObject(submitFocus?.result?.value)?.focused !== true) {
      const reason = submitFocus?.exceptionDetails?.exception?.description
        || submitFocus?.exceptionDetails?.text
        || cdpObject(submitFocus?.result?.value)?.reason
        || "unknown";
      throw new Error(`Chat Bridge could not focus the trusted Send button: ${reason}.`);
    }
    stage = "submit_focused";
    // Reserve the irreversible send boundary BEFORE dispatching Enter.
    // The keyboard operation can partially deliver and then throw.
    stage = "submission_attempted";
    await dispatchKeyChord(tabId, "Enter");
    stage = "submitted_keyboard";

    const deadline = Date.now() + 6_000;
    while (Date.now() < deadline) {
      await sleep(100);
      const after = await readChatBridgeAttachedState(tabId);
      const currentTab = await chooseTab(tabId);
      const currentIdentity = chatGptConversationIdentity(currentTab);
      if (currentIdentity?.conversationId !== conversationId) break;
      if (after.userEpoch && after.userEpoch !== userEpoch) {
        stage = "epoch_confirmed";
        return {
          chatBridgeVersion: CHAT_BRIDGE_VERSION,
          deliveryId,
          tabId,
          confirmed: true,
          duplicatePrevented: false,
          ambiguous: false,
          stage,
          userEpoch: after.userEpoch,
          previousAssistantTurnKey: assistantTurnKey,
        };
      }
    }
    return {
      chatBridgeVersion: CHAT_BRIDGE_VERSION,
      deliveryId,
      tabId,
      confirmed: false,
      duplicatePrevented: false,
      ambiguous: true,
      stage,
    };
  }catch(error){
    // Until the single trusted Enter/Send boundary, the provider draft may
    // have changed, but the user's message was definitely NOT submitted.
    // Return this proof distinctly from a timeout after the irreversible send.
    if(stage!=="submission_attempted"
      &&stage!=="submitted_keyboard"&&stage!=="epoch_confirmed"){
      return{chatBridgeVersion:CHAT_BRIDGE_VERSION,deliveryId,tabId,
        confirmed:false,duplicatePrevented:false,ambiguous:false,
        notSubmitted:true,stage,
        reason:"provider_composer_not_ready"};
    }
    throw error;
  }finally{
    scheduleDetach(tabId, CONTINUATION_MUTATION_DETACH_MS);
  }
}

// Optional v12 semantic projection, executed read-only in the exact selected
// assistant subtree. No remote HTML or URL is exposed. Unexpected media and
// complex structures fall back to the original plain v11 transcript.
const CHAT_BRIDGE_RICH_CONTENT_SCRIPT = String.raw`const projectChatBridgeRichText = (scope, maxChars) => {
  const modern = scope.querySelectorAll('[class*="MarkdownRoot"]');
  const roots = modern.length ? modern : scope.querySelectorAll('.markdown, .prose');
  // Do not claim a complete rich answer when the provider has multiple
  // independent render roots or a media/structured card.
  if (roots.length !== 1) return null;
  const root = roots[0];
  // A substantial image/widget makes the Markdown root insufficient.
  // Tiny visible citation favicons and hidden icons are not answer media;
  // they must not discard otherwise verified headings, lists and code.
  if (hasChatBridgeVisibleMedia(scope)) return null;
  const skipTags = new Set(['SCRIPT','STYLE','BUTTON','SVG','NAV','NOSCRIPT','INPUT','TEXTAREA','CANVAS','IFRAME']);
  const visible = (node) => node.nodeType !== 1 || (!skipTags.has(node.tagName)
    && !node.hasAttribute('hidden') && node.getAttribute('aria-hidden') !== 'true'
    && !node.classList.contains('sr-only'));
  let visited=0,semantic=0,overflow=false;
  const tick=String.fromCharCode(96);
  const inline=(node,depth=0,literalCode=false) => {
    if (++visited>2000 || depth>24) { overflow=true; return ''; }
    if (node.nodeType===3) {
      const text=node.nodeValue||'';
      // Literal Markdown-shaped prose would be reinterpreted by the renderer.
      // Refuse semantic projection rather than misrepresent source content.
      if (!literalCode && (text.includes(tick) || text.includes('*')
        || /\[[^\]\n]{1,180}\]\(https?:\/\/[^)\s]+\)/u.test(text)
        || /(?:^|\n)\s*(?:#{1,6}\s|[-+*]\s|>\s|---\s*$)/m.test(text))) overflow=true;
      return text;
    }
    if (node.nodeType!==1 || !visible(node)) return '';
    const tag=node.tagName;
    if (tag==='BR') return '\n';
    if (tag==='UL'||tag==='OL'||tag==='PRE') return '';
    const text=[...node.childNodes].map(child=>inline(child,depth+1,literalCode||tag==='CODE')).join('');
    if (!text.trim()) return text;
    if (tag==='CODE') {
      if (text.includes(tick)||text.includes('\n')) { overflow=true; return ''; }
      semantic++;
      const runs=text.match(new RegExp(tick+'+','g'))||[];
      const mark=tick.repeat(Math.max(1,...runs.map(run=>run.length+1)));
      return mark+text+mark;
    }
    if (tag==='STRONG'||tag==='B') { semantic++; return '**'+text+'**'; }
    if (tag==='EM'||tag==='I') { semantic++; return '*'+text+'*'; }
    // Transmit only the public HTTPS destination of a real visible anchor.
    // The native renderer offers an explicit Copy link action, not silent
    // navigation or a generic URL proxy. Ambiguous URLs stay plain labels.
    if (tag==='A') {
      let target=null;
      try {
        const raw=node.getAttribute('href');
        if(raw)target=new URL(raw,location.href);
      }catch{}
      if(target&&target.protocol==='https:'&&!target.username&&!target.password
        &&!target.port&&target.hostname&&target.href.length<=2048
        &&!/[()[\]\n|]/.test(text)&&text.length<=180
        &&!/[()\s]/.test(target.href)
        &&!(target.hostname==='chatgpt.com'&&/^\/backend-api(?:\/|$)/u.test(target.pathname))) {
        semantic++;
        return '['+text+']('+target.href+')';
      }
    }
    return text;
  };
  const blocks=[];
  const add=text=>{if (text&&text.trim()) blocks.push(text.trim());};
  const walk=(node,depth=0)=>{
    if (++visited>2000 || depth>24) { overflow=true; return; }
    let pending='';
    const flush=()=>{add(pending);pending='';};
    for (const child of node.childNodes) {
      if (overflow) return;
      if (child.nodeType===3) { pending+=child.nodeValue||''; continue; }
      if (child.nodeType!==1||!visible(child)) continue;
      const tag=child.tagName;
      if (/^H[1-6]$/.test(tag)) {
        flush();semantic++;add('#'.repeat(Number(tag[1]))+' '+inline(child));continue;
      }
      if (tag==='P') { flush();add(inline(child));continue; }
      if (tag==='UL'||tag==='OL') {
        flush();semantic++;
        const items=[...child.children].filter(item=>item.tagName==='LI').slice(0,80);
        const start=tag==='OL'&&Number.isSafeInteger(child.start)&&child.start>0?child.start:1;
        add(items.map((item,index)=>(tag==='UL'?'- ':String(start+index)+'. ')+inline(item)).join('\n'));
        continue;
      }
      if(tag==='TABLE'){
        flush();
        const rows=[...child.querySelectorAll('tr')];
        if(rows.length<1||rows.length>80){overflow=true;return;}
        const parsed=rows.map(row=>[...row.children]
          .filter(cell=>cell.tagName==='TH'||cell.tagName==='TD')
          .map(cell=>{
            const text=inline(cell);
            if(text.includes('|')||text.includes('\n')||text.length>1000)overflow=true;
            return text.trim();
          }));
        const width=parsed[0]?.length||0;
        if(overflow||width<2||width>12||parsed.some(row=>row.length!==width)){
          overflow=true;return;
        }
        const tableRow=row=>'| '+row.join(' | ')+' |';
        semantic++;
        add(tableRow(parsed[0])+'\n'+tableRow(parsed[0].map(()=>'---'))
          +parsed.slice(1).map(row=>'\n'+tableRow(row)).join(''));
        continue;
      }
      if (tag==='PRE') {
        flush();semantic++;
        const code=child.querySelector('code');
        const raw=String(code?.textContent||child.textContent||'').trimEnd();
        const runs=raw.match(new RegExp(tick+'+','g'))||[];
        const fence=tick.repeat(Math.max(3,...runs.map(run=>run.length+1)));
        add(fence+'\n'+raw+'\n'+fence);continue;
      }
      if (tag==='BLOCKQUOTE') {
        flush();semantic++;
        add(String(child.innerText||'').trim().split('\n').map(line=>'> '+line).join('\n'));
        continue;
      }
      if (tag==='HR') { flush();add('---');continue; }
      if ((tag==='DIV'||tag==='SECTION'||tag==='ARTICLE')
        && child.querySelector('p,h1,h2,h3,h4,h5,h6,ul,ol,pre,blockquote,hr,table')) {
        flush();walk(child,depth+1);continue;
      }
      // Adjacent non-semantic widget wrappers can be visually separated
      // even when the DOM contains no literal whitespace between them.
      if(tag==='DIV'&&pending&&!/\s$/.test(pending))pending+=' ';
      pending+=inline(child);
    }
    flush();
  };
  walk(root);
  if (overflow||semantic===0) return null;
  const formatted=blocks.join('\n\n').trim();
  if (!formatted||[...formatted].length>maxChars) return null;
  const normalize=value=>value.replace(/^\s*\|(?:\s*:?-{3,}:?\s*\|){2,}\s*$/gm,'')
    .replace(/\[([^\]\n]{1,180})\]\(https:\/\/[^)\s]{1,2048}\)/g,'$1')
    .replace(/\|/g,'').replace(/[\x60*_#>]/g,'')
    .replace(/^\s*(?:\d+[.)]|[-+])\s+/gm,'').replace(/\s+/g,' ').trim();
  const actual=normalize(String(root.innerText||'')), projected=normalize(formatted);
  // The entire visible text must agree after removing only generated syntax.
  // Prefix/length comparisons can silently swap content from hidden siblings.
  // Compare the FULL visible character stream, ignoring styling-created
  // whitespace only. Any missing/extra substantive character falls back.
  if (!actual || projected.replace(/\s+/g,'') !== actual.replace(/\s+/g,'')) return null;
  return formatted;
};
// A small citation favicon must not be mistaken for a generated image.
// Only genuinely displayed media is marked, never its URL or source HTML.
const hasChatBridgeVisibleMedia = (scope) => [...scope.querySelectorAll('img,svg,video,canvas,iframe,math')]
  .some(node => {
    if (!node.getClientRects().length || node.closest('[aria-hidden="true"]')) return false;
    const kind=String(node.localName||node.tagName).toLowerCase();
    if (kind === 'img' || kind === 'svg') {
      const box=node.getBoundingClientRect();
      return box.width >= 48 && box.height >= 48;
    }
    return true;
  });
// Exclude the speaker heading ONLY when the real DOM labels it as
// accessibility-only H4. A reply that quotes those words remains untouched.
const readChatBridgeVisibleText = (scope) => {
  const raw = String(scope.innerText || scope.textContent || '').trim();
  const first = scope.firstElementChild;
  if (first?.tagName === 'H4' && first.classList.contains('sr-only')) {
    const heading = String(first.innerText || first.textContent || '').trim();
    // ChatGPT's in-progress assistant placeholder may use the concatenated
    // accessibility label "ChatGPT dedi:ChatGPT" without a newline. Do not
    // expose it as a streamed reply, but do not strip genuine assistant prose
    // if the browser already excluded the screen-reader heading from innerText.
    if (/^(?:ChatGPT dedi:|ChatGPT said:)(?:ChatGPT)?$/u.test(heading)
        && raw.startsWith(heading)) {
      const remaining = raw.slice(heading.length).trim();
      const visibleChildren = [...scope.children].slice(1)
        .map(child => String(child.innerText || child.textContent || '').trim())
        .filter(Boolean).join('\n');
      const normalize = text => text.replace(/\s+/gu, '');
      if (normalize(remaining) === normalize(visibleChildren)) return remaining;
    }
  }
  return raw;
};`;

// Only exact selected conversations can disclose bounded recent text to
// the first-party Local Chat UI. No remote page HTML or arbitrary DOM API.
/**
 * Read only the conversations already rendered in the user's ChatGPT navigation.
 * No private provider API, cookie access, background pagination or account-wide
 * history claim. A virtualized/incomplete sidebar is explicitly partial.
 */
/**
 * Account model controls are read from the signed-in provider's actual native
 * menu. This exposes only choices the page offers, never a hardcoded catalog.
 * Explicit Native Chat clicks own discovery/selection. Read does not open UI.
 */
async function chatBridgeModelControl({tabId,conversationId,action="read",choice,direction}:{
  tabId?:unknown;conversationId?:unknown;action?:"read"|"discover"|"choose"|"power";
  choice?:unknown;direction?:unknown
}={}) {
  const onNewChatHome=conversationId===null;
  if(!Number.isSafeInteger(tabId)||Number(tabId)<1
    ||(!onNewChatHome&&(typeof conversationId!=="string"
      ||!/^[a-zA-Z0-9-]{8,160}$/u.test(conversationId)))
    ||!["read","discover","choose","power"].includes(action)
    ||(action==="choose"&&(typeof choice!=="string"||choice.length>80||!choice.trim()))
    ||(action==="power"&&!["left","right"].includes(String(direction))))
    throw new Error("ChatGPT model control arguments are invalid.");
  const tab=await chooseTab(Number(tabId));
  const homeUrl=onNewChatHome&&typeof tab.url==="string"
    ?new URL(tab.url):null;
  if(onNewChatHome
    ?!(homeUrl?.origin==="https://chatgpt.com"&&homeUrl.pathname==="/")
    :chatGptConversationIdentity(tab)?.conversationId!==conversationId)
    throw new Error("Model control conversation changed.");
  if(action!=="read"&&!onNewChatHome){
    const state=await readChatBridgeAttachedState(Number(tabId));
    if(state.generationActive)
      throw new Error("Wait until ChatGPT finishes the current response before changing model settings.");
  }
  await requireDebuggableTab(Number(tabId));await attachTab(Number(tabId));
  try{
    const result=await send(Number(tabId),"Runtime.evaluate",{expression:`(async () => {
      if(location.origin!=='https://chatgpt.com')return{available:false,reason:'origin'};
      // A newly created ChatGPT tab can report document complete before
      // React hydrates its composer. Retry discovery, never a model click.
      const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      let trigger=[];
      for(let n=0;n<35;n++){
        trigger=[...document.querySelectorAll('button')].filter(b=>
          b.getClientRects().length&&
          (b.getAttribute('data-composer-navigation-target')==='reasoning'
            ||/model/i.test(b.getAttribute('aria-label')||'')));
        if(trigger.length===1)break;
        await pause(80);
      }
      if(trigger.length!==1)return{available:false,reason:'picker-unavailable'};
      const button=trigger[0];
      const current=String(button.innerText||'').replace(/\\s+/gu,' ').trim().slice(0,80);
      const menu=()=>[...document.querySelectorAll('[role="menu"]')].find(x=>
        x.getClientRects().length&&x.querySelector('[data-model-picker-view]'));
      const power=()=>{
        const slider=menu()?.querySelector('[role="slider"][aria-valuenow]');
        if(!slider)return null;
        const min=Number(slider.getAttribute('aria-valuemin')),max=Number(slider.getAttribute('aria-valuemax')),
          value=Number(slider.getAttribute('aria-valuenow'));
        return Number.isInteger(value)&&Number.isInteger(min)&&Number.isInteger(max)
          &&min>=0&&max<=12&&value>=min&&value<=max?{value,min,max,label:current}:null;
      };
      if(${JSON.stringify(action)}==='read')
        return{available:true,current,choices:[],power:null,discovered:false};
      const composer=document.querySelector('#prompt-textarea,[contenteditable="true"][data-testid*="composer"],[contenteditable="true"][role="textbox"]');
      const draft=String(composer?.innerText||composer?.textContent||'').trim();
      const composerSurface=composer?.closest('form')||composer?.closest('[data-chatgpt-composer]')||composer?.parentElement?.parentElement;
      const attachments=!!composerSurface?.querySelector('span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"]');
      const stop=[...document.querySelectorAll('button')].some(b=>
        /^(Stop|Durdur|Stop generating|Stop streaming)$/iu.test(
          String(b.getAttribute('aria-label')||b.textContent||'').trim())&&b.getClientRects().length);
      if(!composer||draft||attachments||stop)return{available:false,reason:'busy'};
      const originallyOpen=!!menu();
      if(!originallyOpen)button.click();
      for(let i=0;i<12&&!menu();i++)await pause(60);
      if(!menu())return{available:false,reason:'picker-open-failed'};
      let beforePower=power();
      // Provider model choices occupy its advanced view. This is a view
      // transition, not a model mutation.
      const toggle=menu()?.querySelector('[data-model-picker-view-toggle]');
      if(${JSON.stringify(action)}!=='power'&&toggle
        &&menu()?.querySelector('[role="menuitemradio"]')?.closest('[inert]')){
        toggle.click();await pause(150);
      }
      const choices=()=>[...(menu()?.querySelectorAll('[role="menuitemradio"]')||[])]
        .filter(x=>!x.closest('[inert],[aria-hidden="true"]'))
        .map(x=>({label:String(x.innerText||'').replace(/\\s+/gu,' ').trim().slice(0,80),
          selected:x.getAttribute('aria-checked')==='true'}))
        .filter(x=>x.label);
      let options=choices();
      let chosen=null,confirmed=false;
      const action=${JSON.stringify(action)};
      if(action==='choose'){
        const exact=options.filter(x=>x.label===${JSON.stringify(choice??"")});
        if(exact.length===1){
          const row=[...(menu()?.querySelectorAll('[role="menuitemradio"]')||[])]
            .find(x=>!x.closest('[inert],[aria-hidden="true"]')
              &&String(x.innerText||'').replace(/\\s+/gu,' ').trim()===exact[0].label);
          if(row){row.click();chosen=exact[0].label;await pause(190);}
        }
        if(chosen){
          if(!menu()) {button.click();for(let i=0;i<12&&!menu();i++)await pause(60);}
          const t=menu()?.querySelector('[data-model-picker-view-toggle]');
          if(t&&menu()?.querySelector('[role="menuitemradio"]')?.closest('[inert]')) {t.click();await pause(120);}
          options=choices();
          confirmed=options.filter(x=>x.label===chosen&&x.selected).length===1;
        }
      }else if(action==='power'){
        // Use the provider's own slider menuitem. No synthetic values or
        // unoffered effort levels are sent to ChatGPT.
        const effort=menu()?.querySelector('[data-reasoning-slider]');
        if(effort && beforePower){
          effort.focus();
          const key=${JSON.stringify(direction??"left")}==='left'?'ArrowLeft':'ArrowRight';
          effort.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}));
          effort.dispatchEvent(new KeyboardEvent('keyup',{key,code:key,bubbles:true}));
          await pause(160);
          const after=power();
          confirmed=!!after&&after.value!==beforePower.value;
          beforePower=after||beforePower;
          // Restore the model catalog after changing effort, without
          // clicking or mutating another model choice.
          const reveal=menu()?.querySelector('[data-model-picker-view-toggle]');
          if(reveal&&menu()?.querySelector('[role="menuitemradio"]')?.closest('[inert]')){
            reveal.click();await pause(140);
          }
          options=choices();
        }
      }
      const afterModel=options.find(x=>x.selected)?.label||null;
      if(menu()){
        const ownedMenu=menu();
        ownedMenu?.focus();
        ownedMenu?.dispatchEvent(new KeyboardEvent('keydown',
          {key:'Escape',code:'Escape',bubbles:true,cancelable:true}));
        for(let i=0;i<12&&menu();i++)await pause(60);
      }
      return{available:true,current:String(button.innerText||current).trim().slice(0,80),
        choices:options.slice(0,20),power:beforePower,selectedModel:afterModel,
        discovered:true,confirmed:action==='discover'||confirmed,
        changed:chosen,closed:!menu()};
    })()`,returnByValue:true,awaitPromise:true,silent:true});
    if(result?.exceptionDetails)throw new Error("ChatGPT model inspection failed.");
    const value:any=cdpObject(result?.result?.value);
    if(!value||typeof value.available!=="boolean")throw new Error("ChatGPT model selection returned invalid data.");
    const after=await chooseTab(Number(tabId));
    if(after.pendingUrl||(onNewChatHome
      ?after.url!==tab.url
      :chatGptConversationIdentity(after)?.conversationId!==conversationId))
      throw new Error("ChatGPT model selection conversation drifted.");
    if(action!=="read"&&value.available===true&&value.closed!==true)
      throw new Error("ChatGPT model selection menu did not close after inspection.");
    if(action==="choose"&&value.confirmed!==true)
      throw new Error("The requested model could not be confirmed in ChatGPT. Keep the current model.");
    if(action==="power"&&value.confirmed!==true)
      throw new Error("ChatGPT did not confirm an effort change; inspect the provider's current control.");
    return{chatBridgeVersion:CHAT_BRIDGE_VERSION,tabId:Number(tabId),conversationId,
      available:value.available===true,reason:String(value.reason||"").slice(0,80),
      current:String(value.current||"").slice(0,80),
      selectedModel:typeof value.selectedModel==="string"?value.selectedModel:null,
      choices:Array.isArray(value.choices)?value.choices.slice(0,20).filter((x:any)=>
        typeof x?.label==="string"&&x.label.length>0&&x.label.length<=80)
        .map((x:any)=>({label:x.label,selected:x.selected===true})):[],
      power:value.power&&Number.isInteger(value.power.value)?value.power:null,
      discovered:value.discovered===true,confirmed:value.confirmed===true,closed:value.closed===true};
  }finally{scheduleDetach(Number(tabId),CONTINUATION_MUTATION_DETACH_MS);}
}


/** Discover model/effort choices on an isolated, temporary home tab.
 * New Chat composer users can pick before creating their first real turn. */
async function stageChatBridgeNewComposer({
  tabId,text,toolName,toolKind,filePath,fileName,fileSize,filePaths,fileNames,fileSizes,
}:{
  tabId?:unknown;text?:unknown;toolName?:unknown;toolKind?:unknown;
  filePath?:unknown;fileName?:unknown;fileSize?:unknown;
  filePaths?:unknown;fileNames?:unknown;fileSizes?:unknown;
}={}) {
  if(!Number.isSafeInteger(tabId)||Number(tabId)<1
    ||typeof text!=="string"||(!text.trim()&&filePath===undefined&&filePaths===undefined)||text.length>4000||/[\r\0]/u.test(text)
    ||(toolName!==undefined&&(typeof toolName!=="string"||!toolName.trim()
      ||toolName.length>90||!["tool","app"].includes(String(toolKind))))
    ||(toolName===undefined&&toolKind!==undefined))
    throw new Error("New Chat staging requires an exact tab plus a prompt or selected file.");
  const hint=toolKind==="tool"
    ?(/^(Web search|Web araması)$/iu.test(String(toolName))?"search"
      :/^(Create image|Görsel oluştur)$/iu.test(String(toolName))?"picture_v2":null)
    :null;
  if(toolName!==undefined&&!(hint||toolKind==="tool"&&/^(Deep research|Derin araştırma)$/iu.test(String(toolName))
    ||toolKind==="app"&&/^(Gmail|Equinox Local)$/u.test(String(toolName))))
    throw new Error("This tool needs a different provider workflow.");
  if(filePath!==undefined&&(typeof filePath!=="string"||filePath.length<2||filePath.length>4096
    ||!(filePath.startsWith("/")||/^[a-z]:[\\/]/iu.test(filePath))
    ||typeof fileName!=="string"||!fileName.trim()||fileName.length>255
    ||/[/\\\x00-\x1f\x7f]/u.test(fileName)
    ||!Number.isSafeInteger(fileSize)||Number(fileSize)<1||Number(fileSize)>100*1024*1024))
    throw new Error("New Chat file selection is invalid.");
  const batchProvided=filePaths!==undefined||fileNames!==undefined||fileSizes!==undefined;
  if(batchProvided&&(!Array.isArray(filePaths)||!Array.isArray(fileNames)||!Array.isArray(fileSizes)
    ||filePaths.length<2||filePaths.length>4||filePaths.length!==fileNames.length
    ||filePaths.length!==fileSizes.length||filePath!==undefined||fileName!==undefined
    ||fileSize!==undefined))
    throw new Error("New Chat batch file identities are invalid.");
  const batch=batchProvided?(filePaths as unknown[]).map((value:unknown,index:number)=>({
    path:value,name:(fileNames as unknown[])[index],size:(fileSizes as unknown[])[index]
  })):[];
  if(batch.some(item=>typeof item.path!=="string"||item.path.length<2||item.path.length>4096
    ||!(item.path.startsWith("/")||/^[a-z]:[\\/]/iu.test(item.path))
    ||typeof item.name!=="string"||!item.name.trim()||item.name.length>255
    ||/[/\\\x00-\x1f\x7f]/u.test(item.name)
    ||!Number.isSafeInteger(item.size)||Number(item.size)<1||Number(item.size)>100*1024*1024)
    ||new Set(batch.map(item=>item.name)).size!==batch.length
    ||batch.reduce((sum,item)=>sum+Number(item.size),0)>100*1024*1024)
    throw new Error("New Chat batch includes invalid, duplicate or oversized files.");
  const attachments=typeof filePath==="string"
    ?[{path:filePath,name:String(fileName),size:Number(fileSize)}]:
    batch as Array<{path:string;name:string;size:number}>;
  if(filePath===undefined&&(fileName!==undefined||fileSize!==undefined)
    ||attachments.length&&toolName!==undefined
    ||!attachments.length&&toolName===undefined)
    throw new Error("New Chat needs a real provider tool or a selected file set.");
  const id=Number(tabId);
  const tab=await waitForTab(id,
    item=>item.status==="complete"&&!item.pendingUrl&&item.url==="https://chatgpt.com/",10_000);
  if(tab.pendingUrl||tab.url!=="https://chatgpt.com/")
    throw new Error("New Chat staging requires the exact fresh ChatGPT Home tab.");
  await requireDebuggableTab(id);await attachTab(id);
  try{
    if(typeof toolName==="string"){
      const result=await send(id,"Runtime.evaluate",{
      expression:`(async()=>{
        if(location.origin!=='https://chatgpt.com'||location.pathname!=='/'
          ||document.querySelectorAll('[data-turn-key],[data-message-author-role]').length)
          return{staged:false,reason:'route'};
        const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
        let composer=null,form=null;
        for(let n=0;n<30;n++){
          composer=${VISIBLE_CHATGPT_COMPOSER_JS};
          form=composer?.closest('form');
          if(form)break;
          await sleep(100);
        }
        if(!composer||!form||String(composer.textContent||'').trim()
          ||form.querySelector('span[class*="group/composer-attachment"]'))
          return{staged:false,reason:'existing_draft'};
        const trigger=[...document.querySelectorAll('button[data-composer-navigation-target="add-context"]')]
          .filter(x=>x.getClientRects().length);
        if(trigger.length!==1)return{staged:false,reason:'menu'};
        if(trigger[0].getAttribute('aria-expanded')!=='true')trigger[0].click();
        let offered=[];
        for(let n=0;n<30;n++){
          offered=[...document.querySelectorAll(
            '[data-mention-section-id=${JSON.stringify(toolKind==="app"?"plugins":"chatgpt-primary")}] button[data-list-navigation-item]')]
            .filter(x=>x.getClientRects().length
              &&String(x.querySelector('span.truncate.shrink-0')?.textContent||'').trim()===${JSON.stringify(toolName)});
          if(offered.length)break;await sleep(100);
        }
        if(offered.length!==1)return{staged:false,reason:'not_offered'};
        offered[0].click();
        for(let n=0;n<35;n++){
          await sleep(90);
          const marks=[...composer.querySelectorAll(
            '[data-inline-selection-pill],[app-mention-name][app-mention-display-name]')];
          if(marks.length!==1)continue;
          const mark=marks[0],hint=${JSON.stringify(hint)};
          const valid=hint
            ?mark.getAttribute('data-system-hint-label')===${JSON.stringify(toolName)}
              &&mark.getAttribute('data-system-hint-type')===hint
              &&mark.getAttribute('data-prompt-link-href')==='chatgpt-system-hint://'+hint
            :mark.getAttribute('app-mention-display-name')===${JSON.stringify(toolName)}
              &&!!mark.getAttribute('app-mention-name')
              &&String(mark.getAttribute('data-prompt-link-href')||'').startsWith('app://')
              &&mark.getAttribute('app-mention-path')===mark.getAttribute('data-prompt-link-href');
          const clone=composer.cloneNode(true);
          clone.querySelector('[data-inline-selection-pill],[app-mention-name]')?.remove();
          if(!valid||String(clone.textContent||'').trim())return{staged:false,reason:'marker'};
          composer.focus();
          const selection=getSelection(),range=document.createRange();
          range.selectNodeContents(composer);range.collapse(false);
          selection?.removeAllRanges();selection?.addRange(range);
          if(document.activeElement!==composer)return{staged:false,reason:'focus'};
          return{staged:true};
        }
        return{staged:false,reason:'marker_not_ready'};
      })()`,awaitPromise:true,returnByValue:true,silent:true});
    if(result?.exceptionDetails||cdpObject(result?.result?.value)?.staged!==true)
      throw new Error("The provider did not verify the requested New Chat tool.");
    }
    const message=String(text).trim(),expectedHint=hint;
    if(attachments.length){
      // Obtain the one exact, user-visible ChatGPT composer form's generic
      // hidden file input. Do not touch camera/image-only inputs.
      const inputProbe=await send(id,"Runtime.evaluate",{
        expression:`(async() => {
          const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
          let composer=null,form=null;
          for(let n=0;n<30;n++){
            composer=${VISIBLE_CHATGPT_COMPOSER_JS};
            form=composer?.closest('form');
            if(form)break;
            await pause(100);
          }
          if(!form||String(composer.textContent||'').trim()
            ||location.origin!=='https://chatgpt.com'||location.pathname!=='/'
            ||document.querySelectorAll('[data-turn-key],[data-message-author-role]').length)
            return{ready:false,reason:'composer_drifted'};
          const inputs=[...form.querySelectorAll('input[type="file"][multiple]')]
            .filter(x=>!x.getAttribute('accept'));
          if(inputs.length!==1||!/^[A-Za-z0-9_-]{1,100}$/u.test(inputs[0].id||''))
            return{ready:false,reason:'file_input_ambiguous'};
          if(form.querySelector('span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"],img[alt]'))
            return{ready:false,reason:'existing_attachment'};
          return{ready:true,id:inputs[0].id};
        })()`,returnByValue:true,awaitPromise:true,silent:true});
      const input=cdpObject(inputProbe?.result?.value);
      if(inputProbe?.exceptionDetails||input?.ready!==true||typeof input.id!=="string")
        throw new Error("ChatGPT file input was not uniquely confirmed.");
      await send(id,"DOM.enable");
      const document=await send(id,"DOM.getDocument",{depth:1});
      const root=Number(document?.root?.nodeId);
      if(!Number.isSafeInteger(root)||root<1)throw new Error("ChatGPT document is unavailable for file upload.");
      const query=await send(id,"DOM.querySelector",{nodeId:root,selector:"#"+input.id});
      const fileInputNode=Number(query?.nodeId);
      if(!Number.isSafeInteger(fileInputNode)||fileInputNode<1)
        throw new Error("ChatGPT file input changed before upload.");
      await send(id,"DOM.setFileInputFiles",{files:attachments.map(item=>item.path),nodeId:fileInputNode});

      // This is a browser upload, not yet a confirmed provider attachment.
      // Never send while the React provider is still processing the file.
      let attached=false,stability=0;
      for(let n=0;n<100;n++){
        await sleep(180);
        const observation=await send(id,"Runtime.evaluate",{
          expression:`(() => {
            const composer=${VISIBLE_CHATGPT_COMPOSER_JS};
            const form=composer?.closest('form');
            if(!composer||!form||String(composer.textContent||'').trim())
              return{ready:false,reason:'composer_changed'};
            const names=${JSON.stringify(attachments.map(item=>item.name))};
            const buttons=[...form.querySelectorAll('button[aria-label]')]
              .filter(x=>x.getClientRects().length);
            const cards=[...form.querySelectorAll('span[class*="group/composer-attachment"],img[alt]')]
              .filter(x=>x.getClientRects().length);
            const confirmed=cards.length===names.length&&names.every(name=>
              buttons.filter(x=>x.getAttribute('aria-label')===name).length
                +cards.filter(x=>x.tagName==="IMG"&&x.getAttribute('alt')===name).length===1
              &&buttons.filter(x=>String(x.getAttribute('aria-label')||'').startsWith(name+' ')
                &&/remove|kaldır/iu.test(x.getAttribute('aria-label')||'')).length===1);
            const busy=!!form.querySelector('[aria-busy="true"],[data-testid*="upload-progress"]');
            return{ready:confirmed&&!busy,confirmed,cardCount:cards.length,busy};
          })()`,returnByValue:true,silent:true});
        const value=cdpObject(observation?.result?.value);
        if(observation?.exceptionDetails)break;
        if(value?.ready===true)stability++;else stability=0;
        if(stability>=4){attached=true;break;}
      }
      if(!attached)throw new Error("ChatGPT has not confirmed the file attachment; no message was submitted.");

    }

    const focusResult = await send(id, "Runtime.evaluate", {
      expression: `(() => {
        const composer = ${VISIBLE_CHATGPT_COMPOSER_JS};
        if (!composer) throw new Error('ChatGPT composer is unavailable');
        const marks = composer.querySelectorAll(
          '[data-inline-selection-pill],[app-mention-name][app-mention-display-name]');
        if(${JSON.stringify(typeof toolName==="string")}){
          const mark=marks[0];
          const hint=${JSON.stringify(expectedHint)};
          const valid=mark&&marks.length===1&&(hint
            ?mark.getAttribute('data-system-hint-label')===${JSON.stringify(toolName??"")}
              &&mark.getAttribute('data-system-hint-type')===hint
            :mark.getAttribute('app-mention-display-name')===${JSON.stringify(toolName??"")}
              &&String(mark.getAttribute('data-prompt-link-href')||'').startsWith('app://'));
          if(!valid)throw new Error('ChatGPT tool selection changed before text entry');
          const rest=composer.cloneNode(true);
          rest.querySelector('[data-inline-selection-pill],[app-mention-name]')?.remove();
          if(String(rest.textContent||'').trim())throw new Error('ChatGPT composer already contains human input');
        }else if(marks.length||String(composer.textContent||'').trim()){
          throw new Error('ChatGPT composer is not empty');
        }
        composer.focus();
        {
          const selection=getSelection(),range=document.createRange();
          range.selectNodeContents(composer);
          range.collapse(false);
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
        return { focused: document.activeElement === composer };
      })()`,
      returnByValue: true,
      silent: true,
    });
    if (focusResult?.exceptionDetails || cdpObject(focusResult?.result?.value)?.focused !== true) {
      throw new Error(focusResult?.exceptionDetails?.exception?.description || focusResult?.exceptionDetails?.text || "Chat Bridge could not focus the ChatGPT composer.");
    }
    if(message)await send(id,"Input.insertText",{text:message});
    const confirmed=await send(id,"Runtime.evaluate",{
      expression:`(() => {
        if(location.origin!=='https://chatgpt.com'||location.pathname!=='/'
          ||document.querySelectorAll('[data-turn-key],[data-message-author-role]').length)
          return{ready:false};
        const composer=${VISIBLE_CHATGPT_COMPOSER_JS};
        if(!composer)return{ready:false};
        const clone=composer.cloneNode(true);
        const marks=[...clone.querySelectorAll(
          '[data-inline-selection-pill],[app-mention-name][app-mention-display-name]')];
        if(${JSON.stringify(typeof toolName==="string")}){
          if(marks.length!==1)return{ready:false};
          const mark=marks[0],hint=${JSON.stringify(hint)};
          if(!(hint
            ?mark.getAttribute('data-system-hint-label')===${JSON.stringify(toolName)}
              &&mark.getAttribute('data-system-hint-type')===hint
            :mark.getAttribute('app-mention-display-name')===${JSON.stringify(toolName)}
              &&String(mark.getAttribute('data-prompt-link-href')||'').startsWith('app://')))
            return{ready:false};
          mark.remove();
        }else if(marks.length)return{ready:false};
        if(${JSON.stringify(attachments.length>0)}){
          const form=composer.closest('form');
          const names=${JSON.stringify(attachments.map(item=>item.name))};
          const buttons=[...(form?.querySelectorAll('button[aria-label]')||[])]
            .filter(x=>x.getClientRects().length);
          const cards=[...(form?.querySelectorAll('span[class*="group/composer-attachment"],img[alt]')||[])]
            .filter(x=>x.getClientRects().length);
          const confirmed=cards.length===names.length&&names.every(name=>
            buttons.filter(x=>x.getAttribute('aria-label')===name).length
              +cards.filter(x=>x.tagName==="IMG"&&x.getAttribute('alt')===name).length===1
            &&buttons.filter(x=>String(x.getAttribute('aria-label')||'').startsWith(name+' ')
              &&/remove|kaldır/iu.test(x.getAttribute('aria-label')||'')).length===1);
          if(!confirmed||form?.querySelector('[aria-busy="true"],[data-testid*="upload-progress"]'))
            return{ready:false};
        }
        const paragraphs=[...clone.children];
        const exactText=paragraphs.length&&paragraphs.every(node=>node.tagName==='P')
          ?paragraphs.map(node=>String(node.textContent||'')).join('\\n').trim()
          :String(clone.textContent||'').trim();
        return{ready:exactText===${JSON.stringify(message)}};
      })()`,returnByValue:true,silent:true});
    if(confirmed?.exceptionDetails||cdpObject(confirmed?.result?.value)?.ready!==true)
      throw new Error("The provider first message text or tool mark changed.");
    return{chatBridgeVersion:CHAT_BRIDGE_VERSION,tabId:id,staged:true,tool:toolName??null,
      file:attachments.length>0,fileCount:attachments.length};
  }finally{scheduleDetach(id,CONTINUATION_MUTATION_DETACH_MS);}
}

async function readChatBridgeRecent({tabId,conversationId,maxItems}:{
  tabId?:unknown;conversationId?:unknown;maxItems?:unknown;
}={}) {
  if(!Number.isSafeInteger(tabId)||Number(tabId)<1||typeof conversationId!=="string"||!/^[A-Za-z0-9-]{8,160}$/u.test(conversationId))throw new Error("Chat history identity is invalid.");
  // The signed public Local rejects more than 24 items and does not send maxItems.
  // A modern Local must explicitly negotiate the 48-item projection.
  if(maxItems!==undefined&&maxItems!==24&&maxItems!==48)
    throw new Error("Unsupported Chat Bridge recent-history item limit.");
  const itemLimit=maxItems===48?48:24;
  const turnLimit=itemLimit/2;
  const tab=await chooseTab(Number(tabId));
  if(chatGptConversationIdentity(tab)?.conversationId!==conversationId)throw new Error("Chat history conversation changed.");
  const state=await chatGptContinuationState(Number(tabId));
  if(state.conversationId!==conversationId)throw new Error("Chat history observer identity changed.");
  await requireDebuggableTab(Number(tabId));await attachTab(Number(tabId));
  try{
    const result=await send(Number(tabId),"Runtime.evaluate",{expression:`(() => {
      ${CHAT_BRIDGE_RICH_CONTENT_SCRIPT}
      const turns=[...document.querySelectorAll('[data-turn-key]')],out=[];
      const readUserAttachments=(content)=>{
        const documentNames=[...content.querySelectorAll('button[aria-label][class*="resource-card"]')]
          .filter(b=>b.getClientRects().length)
          .map(b=>String(b.getAttribute('aria-label')||'').trim())
          .filter(Boolean);
        const images=[...content.querySelectorAll('button[aria-haspopup="dialog"] > img[alt]')]
          .filter(img=>img.getClientRects().length);
        // Local and the native cards admit at most 12 attachments combined.
        // An oversized visible provider turn must not invalidate the entire
        // recent-history response or cause its attachment cards to disappear.
        const fileNames=documentNames.slice(0,12);
        return{attachmentFileNames:fileNames,
          attachmentImageCount:Math.min(images.length,12-fileNames.length)};
      };
      // ChatGPT virtualizes older turns. A large inline top spacer above the
      // first rendered turn proves prior turns are NOT present in this DOM,
      // even when fewer than 24 currently rendered turns are observed.
      const first=turns[0],scroller=first?.closest('.thread-scroll-container');
      let virtualizedBefore=false;
      for(let node=first?.parentElement,depth=0;node&&node!==scroller&&depth<6;
        node=node.parentElement,depth++){
        const offset=Number.parseFloat(node.style.marginTop||'0');
        if(Number.isFinite(offset)&&offset>64&&scroller?.contains(node)){
          virtualizedBefore=true;break;
        }
      }
      let remaining=96000,remainingRich=72000,ambiguousUnits=false;
      for(const turn of turns.slice(-${turnLimit}))for(const role of ['user','assistant']){
        const units=[...turn.querySelectorAll('[data-chatgpt-search-unit-key$=":'+role+'"]')];
        if(units.length>1){ambiguousUnits=true;continue;}
        const unit=units[0];
        if(!unit||remaining<=0)continue;
        const content=unit.querySelector('[data-chatgpt-selection-message-id]')||unit;
        const attachments=role==='user'?readUserAttachments(content):null;
        const raw=role==='assistant'?readChatBridgeVisibleText(content):
          String(content.innerText||content.textContent||'').trim();
        const hasRichMedia=role==='assistant'&&hasChatBridgeVisibleMedia(content);
        if(!raw&&!attachments?.attachmentFileNames.length&&!attachments?.attachmentImageCount&&!hasRichMedia)continue;
        const chars=[...raw],limit=Math.min(12000,remaining,chars.length);
        const id=String(unit.getAttribute('data-chatgpt-search-message-ids')||turn.getAttribute('data-turn-key')||'').split(/\s+/u)[0].slice(0,200);
        const richText=role==='assistant'&&chars.length<=limit
          ?projectChatBridgeRichText(content,Math.min(14000,remainingRich)):null;
        if(richText)remainingRich-=[...richText].length;
        const versionsAvailable=role==='assistant'&&[...turn.querySelectorAll('button[aria-label]')]
          .filter(b=>b.getClientRects().length
            &&/^(View versions|Sürümleri görüntüle)$/iu.test(String(b.getAttribute('aria-label')||'').trim())).length===1;
        // Both the user turn and assistant response share the parent turn key.
        // This is exact provider identity, not a text-based approximation.
        const turnKey=String(turn.getAttribute('data-turn-key')||'').trim().split(/\s+/u)[0];
        out.push({id:id+':'+role,role,text:chars.slice(0,limit).join(''),truncated:chars.length>limit,
          ...(turnKey&&turnKey.length<=200?{turnKey}:{}),
          richText,versionsAvailable,hasRichMedia,...(attachments??{})});remaining-=limit;
      }
      if(turns.length===0)for(const unit of [...document.querySelectorAll('[data-message-author-role="user"], [data-message-author-role="assistant"]')].slice(-${itemLimit})){
        const role=unit.getAttribute('data-message-author-role');
        const attachments=role==='user'?readUserAttachments(unit):null;
        const raw=role==='assistant'?readChatBridgeVisibleText(unit):
          String(unit.innerText||unit.textContent||'').trim();
        const hasRichMedia=role==='assistant'&&hasChatBridgeVisibleMedia(unit);
        if((!raw&&!attachments?.attachmentFileNames.length&&!attachments?.attachmentImageCount&&!hasRichMedia)||remaining<=0)continue;
        const chars=[...raw],limit=Math.min(12000,remaining,chars.length);
        const richText=role==='assistant'&&chars.length<=limit
          ?projectChatBridgeRichText(unit,Math.min(14000,remainingRich)):null;
        if(richText)remainingRich-=[...richText].length;
        out.push({id:String(unit.getAttribute('data-message-id')||'').slice(0,200)+':'+role,role,text:chars.slice(0,limit).join(''),truncated:chars.length>limit,richText,
          hasRichMedia,...(attachments??{})});remaining-=limit;
      }
      return{items:out.slice(-${itemLimit}),partial:turns.length>${turnLimit}||remaining<=0||ambiguousUnits||virtualizedBefore,
        observedTurns:turns.length};
    })()`,returnByValue:true,silent:true});
    if(result?.exceptionDetails)throw new Error("Chat history inspection failed.");
    const value=cdpObject(result?.result?.value);
    if(!Array.isArray(value?.items)||value.items.length>itemLimit)throw new Error("Chat history payload is invalid.");
    const items=value.items.map((item:any)=>{
      if(!item||!["user","assistant"].includes(item.role)||typeof item.text!=="string"||item.text.length>14000||typeof item.id!=="string"||item.id.length>220)throw new Error("Chat history message is invalid.");
      if(item.turnKey!==undefined
        &&(typeof item.turnKey!=='string'
          ||!item.turnKey||item.turnKey.length>200||/[\x00-\x20\x7f]/u.test(item.turnKey)))
        throw new Error("Chat history provider turn identity is invalid.");
      if(item.hasRichMedia!==undefined&&(item.role!=="assistant"&&item.hasRichMedia!==false
        ||typeof item.hasRichMedia!=="boolean"))
        throw new Error("Chat history rich-media indicator is invalid.");
      const validRich=item.role==="assistant"&&typeof item.richText==="string"&&[...item.richText].length<=14000;
      const fileNames=item.role==='user'?item.attachmentFileNames:[];
      const images=item.role==='user'?item.attachmentImageCount:0;
      if(!Array.isArray(fileNames)||fileNames.length>12
        ||fileNames.some((name:any)=>typeof name!=="string"||!name.trim()||name.length>255)
        ||new Set(fileNames).size!==fileNames.length
        ||!Number.isInteger(images)||images<0||images>12)
        throw new Error("Chat history attachment evidence is invalid.");
      return{id:item.id,role:item.role,text:item.text,truncated:item.truncated===true,
        ...(typeof item.turnKey==='string'?{turnKey:item.turnKey}:{}),
        richText:validRich?item.richText:null,versionsAvailable:item.role==='assistant'&&item.versionsAvailable===true,
        hasRichMedia:item.role==='assistant'&&item.hasRichMedia===true,
        ...(item.role==='user'?{attachmentFileNames:fileNames,attachmentImageCount:images}:{})};
    });
    const after=await chooseTab(Number(tabId));
    if(after.pendingUrl||chatGptConversationIdentity(after)?.conversationId!==conversationId)throw new Error("Chat history tab changed during read.");
    // Re-read the generation state AFTER observing the DOM. Using the old
    // pre-read state can drop a reply that finished during this inspection.
    const finalState=await chatGptContinuationState(Number(tabId));
    if(finalState.conversationId!==conversationId)throw new Error("Chat history turn drifted.");
    if(finalState.generationActive&&items.at(-1)?.role==="assistant")items.pop();
    return{chatBridgeVersion:CHAT_BRIDGE_VERSION,items,partial:value.partial===true,observedTurns:Number(value.observedTurns)||0};
  }finally{scheduleDetach(Number(tabId),CONTINUATION_MUTATION_DETACH_MS);}
}

// A transient, strictly read-only partial assistant preview. It never
// represents a completed answer, tool result, or provider stream event.
async function readChatBridgeLive({tabId,conversationId,userEpoch}:{tabId?:unknown;conversationId?:unknown;userEpoch?:unknown}={}) {
  if(!Number.isSafeInteger(tabId)||Number(tabId)<1||typeof conversationId!=="string"||
      !/^[A-Za-z0-9-]{8,160}$/u.test(conversationId)||typeof userEpoch!=="string"||
      userEpoch.length<1||userEpoch.length>200)throw new Error("Live Chat preview identity is invalid.");
  const selectedId=Number(tabId);
  const before=await chooseTab(selectedId);
  if(before.pendingUrl||chatGptConversationIdentity(before)?.conversationId!==conversationId)
    return{chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"drifted"};
  const state=await chatGptContinuationState(selectedId);
  if(state.conversationId!==conversationId||state.userEpoch!==userEpoch)
    return{chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"drifted"};
  if(!state.generationActive)return{chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"idle"};
  if(!state.assistantTurnKey)return{chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"generating",text:""};
  await requireDebuggableTab(selectedId);await attachTab(selectedId);
  try{
    const result=await send(selectedId,"Runtime.evaluate",{expression:`(() => {
      ${CHAT_BRIDGE_RICH_CONTENT_SCRIPT}
      const key=${JSON.stringify(state.assistantTurnKey)};
      const modern=[...document.querySelectorAll('[data-turn-key]')].find(t=>t.getAttribute('data-turn-key')===key);
      const units=modern?[...modern.querySelectorAll('[data-chatgpt-search-unit-key$=":assistant"][data-chatgpt-search-message-ids]')]:[];
      if(modern&&units.length!==1)return{text:"",truncated:false};
      const modernAssistant=units[0]||null;
      const legacy=[...document.querySelectorAll('[data-message-author-role="assistant"][data-message-id]')].find(t=>t.getAttribute('data-message-id')===key);
      const root=modernAssistant||legacy;
      if(!root)return{text:"",truncated:false};
      const content=modernAssistant?(modernAssistant.querySelector('[data-chatgpt-selection-message-id]')||modernAssistant):root;
      const chars=[...readChatBridgeVisibleText(content)];
      const richText=chars.length<=3200?projectChatBridgeRichText(content,4000):null;
      return{text:chars.slice(0,3200).join(''),truncated:chars.length>3200,richText};
    })()`,returnByValue:true,silent:true});
    if(result?.exceptionDetails)throw new Error("Live Chat preview read failed.");
    const item=cdpObject(result?.result?.value);
    if(!item||typeof item.text!=="string"||[...item.text].length>3200)
      throw new Error("Live Chat preview payload is invalid.");
    const after=await chooseTab(selectedId);
    if(after.pendingUrl||chatGptConversationIdentity(after)?.conversationId!==conversationId)
      return{chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"drifted"};
    const updated=await chatGptContinuationState(selectedId);
    if(updated.conversationId!==conversationId||updated.userEpoch!==userEpoch)
      return{chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"drifted"};
    if(!updated.generationActive)return{chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"idle"};
    return{chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"generating",text:item.text,truncated:item.truncated===true,
      richText:typeof item.richText==="string"&&[...item.richText].length<=4000?item.richText:null};
  }finally{scheduleDetach(selectedId,CONTINUATION_MUTATION_DETACH_MS);}
}

async function readChatBridgeFinalResponse({
  tabId,
  conversationId,
  userEpoch,
  previousAssistantTurnKey,
}: {
  tabId?: unknown;
  conversationId?: unknown;
  userEpoch?: unknown;
  previousAssistantTurnKey?: unknown;
} = {}) {
  if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 1) throw new Error("Chat Bridge response tab id is invalid.");
  if (typeof conversationId !== "string" || !/^[A-Za-z0-9-]{8,160}$/u.test(conversationId)) throw new Error("Chat Bridge response conversation id is invalid.");
  if (typeof userEpoch !== "string" || userEpoch.length < 1 || userEpoch.length > 200) throw new Error("Chat Bridge response user epoch is invalid.");
  if (previousAssistantTurnKey !== null && (typeof previousAssistantTurnKey !== "string" || previousAssistantTurnKey.length < 1 || previousAssistantTurnKey.length > 200)) throw new Error("Chat Bridge previous assistant turn key is invalid.");

  const state = await chatGptContinuationState(tabId);
  if (state.conversationId !== conversationId) return { chatBridgeVersion: CHAT_BRIDGE_VERSION, status: "drifted", reason: "conversation_changed" };
  if (state.userEpoch !== userEpoch) return { chatBridgeVersion: CHAT_BRIDGE_VERSION, status: "drifted", reason: "user_epoch_changed" };
  if (state.generationActive) return { chatBridgeVersion: CHAT_BRIDGE_VERSION, status: "waiting" };
  if (!state.assistantTurnKey || state.assistantTurnKey === previousAssistantTurnKey) {
    return { chatBridgeVersion: CHAT_BRIDGE_VERSION, status: "waiting" };
  }

  await requireDebuggableTab(tabId);
  await attachTab(tabId);
  try {
    const result = await send(tabId, "Runtime.evaluate", {
      expression: `(() => {
        ${CHAT_BRIDGE_RICH_CONTENT_SCRIPT}
        // Chat Bridge final response: read only the exact completed assistant turn requested by Local.
        const key = ${JSON.stringify(state.assistantTurnKey)};
        // In current ChatGPT the observer's assistantTurnKey is the parent
        // data-turn-key (the user epoch), not an old data-message-id. Resolve
        // the *same exact turn* and read only its assistant render subtree.
        const modernTurn = [...document.querySelectorAll('[data-turn-key]')]
          .find((node) => node.getAttribute('data-turn-key') === key);
        const modernUnits = modernTurn ? [...modernTurn.querySelectorAll('[data-chatgpt-search-unit-key$=":assistant"][data-chatgpt-search-message-ids]')] : [];
        if (modernTurn && modernUnits.length !== 1) return { found: false };
        const modernAssistant = modernUnits[0] || null;
        const legacyRoots = [...document.querySelectorAll('section[data-turn="assistant"][data-testid], [data-message-author-role="assistant"][data-message-id]')]
          .filter((node) => node.getAttribute('data-testid') === key || node.getAttribute('data-message-id') === key);
        if (!modernAssistant && legacyRoots.length !== 1) return { found: false };
        const legacyRoot = legacyRoots[0];
        const root = modernAssistant || legacyRoot;
        if (!root) return { found: false };
        const body = modernAssistant
          ? (modernAssistant.querySelector('[data-chatgpt-selection-message-id]') || modernAssistant)
          : (legacyRoot.matches('[data-message-author-role="assistant"]')
            ? legacyRoot : (legacyRoot.querySelector('[data-message-author-role="assistant"]') || legacyRoot));
        const raw = readChatBridgeVisibleText(body);
        const hasRichMedia = hasChatBridgeVisibleMedia(body);
        if (!raw && !hasRichMedia) return { found: true, empty: true };
        const chars = [...raw];
        const maxChars = 12000;
        const richText=chars.length<=maxChars?projectChatBridgeRichText(body,14000):null;
        return {
          found: true,
          empty: false,
          text: chars.slice(0, maxChars).join(''),
          truncated: chars.length > maxChars,
          richText,
          hasRichMedia,
          messageIdentity:modernAssistant?.getAttribute('data-chatgpt-search-message-ids')
            ||legacyRoot?.getAttribute('data-message-id')||legacyRoot?.getAttribute('data-testid')||null,
        };
      })()`,
      returnByValue: true,
    });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.text || "Chat Bridge final response read failed.");
    const value = cdpObject(result?.result?.value);
    if (!value?.found || value.empty || typeof value.text !== "string"
      || typeof value.hasRichMedia !== "boolean"
      || (!value.text.trim() && !value.hasRichMedia)) {
      return { chatBridgeVersion: CHAT_BRIDGE_VERSION, status: "waiting" };
    }

    const after=await chooseTab(tabId);
    if(after.pendingUrl||chatGptConversationIdentity(after)?.conversationId!==conversationId)
      return {chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"drifted",reason:"conversation_changed"};
    const latest=await chatGptContinuationState(tabId);
    if(latest.conversationId!==conversationId||latest.userEpoch!==userEpoch||latest.assistantTurnKey!==state.assistantTurnKey)
      return {chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"drifted",reason:"turn_changed"};
    if(latest.generationActive)return {chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"waiting"};
    if(typeof value.messageIdentity!=="string"||!value.messageIdentity||value.messageIdentity.length>220)
      return {chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"waiting"};
    const postRead=await send(tabId,"Runtime.evaluate",{expression:`(() => {
      const key=${JSON.stringify(state.assistantTurnKey)};
      const turn=[...document.querySelectorAll('[data-turn-key]')].find(node=>node.getAttribute('data-turn-key')===key);
      const units=turn?[...turn.querySelectorAll('[data-chatgpt-search-unit-key$=":assistant"][data-chatgpt-search-message-ids]')]:[];
      if(turn)return units.length===1?units[0].getAttribute('data-chatgpt-search-message-ids'):null;
      const matches=[...document.querySelectorAll('section[data-turn="assistant"][data-testid], [data-message-author-role="assistant"][data-message-id]')]
        .filter(node=>node.getAttribute('data-message-id')===key||node.getAttribute('data-testid')===key);
      return matches.length===1?(matches[0].getAttribute('data-message-id')||matches[0].getAttribute('data-testid')):null;
    })()`,returnByValue:true,silent:true});
    if(postRead?.exceptionDetails||postRead?.result?.value!==value.messageIdentity)
      return {chatBridgeVersion:CHAT_BRIDGE_VERSION,status:"drifted",reason:"assistant_message_changed"};
    return {
      chatBridgeVersion: CHAT_BRIDGE_VERSION,
      status: "ready",
      assistantTurnKey: state.assistantTurnKey,
      text: value.text,
      truncated: value.truncated === true,
      richText:typeof value.richText==="string"&&[...value.richText].length<=14000?value.richText:null,
      hasRichMedia:value.hasRichMedia===true,
    };
  } finally {
    scheduleDetach(tabId, CONTINUATION_MUTATION_DETACH_MS);
  }
}

// Scoped MV3 startup/reconnect contracts; these helpers are TypeScript-only
// and are not wired into the shipping Chrome worker.
type WorkerAlarms = {
  clear(name: string): Promise<boolean>;
  create(name: string, info: { when: number }): void;
  onAlarm: { addListener(listener: (alarm: { name?: string }) => void): void };
};
function workerAlarms(): WorkerAlarms {
  return (globalThis as typeof globalThis & { chrome: { alarms: WorkerAlarms } }).chrome.alarms;
}
type WorkerRuntime = {
  getManifest(): { version: string };
  id: string;
  reload(): void;
  lastError?: { message?: string };
  connectNative(hostName: string): NativeMessagingPort;
  onMessage?: { addListener(listener: (message: unknown, sender: { id?: string; tab?: WorkerTab; url?: string; frameId?: number }, sendResponse: (payload: unknown) => void) => boolean | void): void };
  onStartup: { addListener(listener: () => void): void };
  onInstalled: { addListener(listener: () => void): void };
};
function workerRuntime(): WorkerRuntime {
  return (globalThis as typeof globalThis & { chrome: { runtime: WorkerRuntime } }).chrome.runtime;
}

function clearReconnectSchedule() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectDelayMs = 500;
  immediateReconnectUsed = false;
  void workerAlarms().clear(NATIVE_RECONNECT_ALARM);
}

async function popupStatus() {
  await Promise.all([
    ensureBrowserControlConsentLoaded(),
    ensureBrowserEnabledLoaded(),
    ensureAgentCursorEnabledLoaded(),
    ensureAgentCursorNameLoaded(),
    ensureBrowserIdentityLoaded(),
    ensureAutoContinueTargetLoaded(),
  ]);
  const consentAccepted = hasCurrentBrowserControlConsent();
  let tab = null;
  if (browserEnabled && consentAccepted) {
    try {
      tab = await chooseTab();
    } catch {
      // Chrome can transiently have no tab while windows are closing.
    }
  }
  const policy = tab ? classifyBrowserPage(tab) : null;
  const autoContinue = await autoContinueTargetStatus({ includeTabs: browserEnabled && consentAccepted });
  return {
    enabled: browserEnabled,
    consentAccepted,
    consentVersion: browserControlConsentVersion,
    requiredConsentVersion: CURRENT_BROWSER_CONTROL_CONSENT_VERSION,
    agentCursorEnabled,
    agentCursorName,
    nativeHostConnected: Boolean(nativePort),
    localConnected: localBridgeConnected,
    extensionVersion: workerRuntime().getManifest().version,
    browserContext,
    browserInstanceId,
    lastNativeDisconnectError,
    autoContinue,
    tab: tab
      ? {
          id: tab.id,
          title: tab.title || "",
          url: redactTabUrl(tab.url) || "",
          pageKind: policy?.kind || "unknown",
          debuggerSupported: Boolean(policy?.debuggerSupported),
        }
      : null,
  };
}

async function setBrowserEnabled(nextEnabled: unknown) {
  if (typeof nextEnabled !== "boolean") throw new Error("enabled must be boolean.");
  await ensureBrowserEnabledLoaded();
  const enabled = nextEnabled;
  if (enabled && !hasCurrentBrowserControlConsent()) {
    throw new Error("Browser control requires consent in the Equinox Browser extension popup.");
  }
  if (browserEnabled === enabled) return await popupStatus();

  await workerStorageLocal().set({ [BROWSER_ENABLED_STORAGE_KEY]: enabled });
  browserEnabled = enabled;

  if (!enabled) {
    await browserDisconnect();
  }
  lastNativeDisconnectError = null;
  connectNativeHost();

  return await popupStatus();
}

async function acceptBrowserControlConsent() {
  await ensureBrowserEnabledLoaded();
  await workerStorageLocal().set({
    [BROWSER_CONTROL_CONSENT_STORAGE_KEY]: CURRENT_BROWSER_CONTROL_CONSENT_VERSION,
    [BROWSER_ENABLED_STORAGE_KEY]: true,
  });
  browserControlConsentVersion = CURRENT_BROWSER_CONTROL_CONSENT_VERSION;
  browserControlConsentLoaded = true;
  browserEnabled = true;
  browserEnabledLoaded = true;
  lastNativeDisconnectError = null;
  connectNativeHost();
  return await popupStatus();
}

async function setAgentCursorEnabled(nextEnabled: unknown) {
  if (typeof nextEnabled !== "boolean") throw new Error("agentCursorEnabled must be boolean.");
  await ensureAgentCursorEnabledLoaded();
  const enabled = nextEnabled;
  await workerStorageLocal().set({ [AGENT_CURSOR_STORAGE_KEY]: enabled });
  agentCursorEnabled = enabled;
  return await popupStatus();
}

async function setAgentCursorName(nextName: unknown) {
  await ensureAgentCursorNameLoaded();
  const normalized = normalizeAgentCursorName(nextName);
  await workerStorageLocal().set({ [AGENT_CURSOR_NAME_STORAGE_KEY]: normalized });
  agentCursorName = normalized;
  return await popupStatus();
}

async function updateBrowserSettings(nextSettings: unknown = {}) {
  if (!nextSettings || typeof nextSettings !== "object" || Array.isArray(nextSettings)) {
    throw new Error("Browser settings must be an object.");
  }
  const settings = nextSettings as Record<string, unknown>;
  const allowed = new Set(["enabled", "agentCursorEnabled", "agentCursorName"]);
  for (const key of Object.keys(settings)) {
    if (!allowed.has(key)) throw new Error(`Unsupported browser setting: ${key}`);
  }
  if (Object.hasOwn(nextSettings, "enabled") && typeof settings.enabled !== "boolean") {
    throw new Error("enabled must be boolean.");
  }
  if (Object.hasOwn(nextSettings, "agentCursorEnabled") && typeof settings.agentCursorEnabled !== "boolean") {
    throw new Error("agentCursorEnabled must be boolean.");
  }
  if (Object.hasOwn(nextSettings, "agentCursorName") && typeof settings.agentCursorName !== "string") {
    throw new Error("agentCursorName must be text.");
  }
  if (Object.hasOwn(nextSettings, "enabled")) await setBrowserEnabled(settings.enabled);
  if (Object.hasOwn(nextSettings, "agentCursorEnabled")) await setAgentCursorEnabled(settings.agentCursorEnabled);
  if (Object.hasOwn(nextSettings, "agentCursorName")) await setAgentCursorName(settings.agentCursorName);
  return await popupStatus();
}

function postNativeResponseForPort(port: NativeMessagingPort | null, payload: Record<string, unknown>): void {
  if (port && nativePort === port) port.postMessage(payload);
}

function postSuccessfulResponse(id: string | number, result: unknown, sourcePort: NativeMessagingPort | null = nativePort) {
  const payload = result && typeof result === "object" && !Array.isArray(result)
    ? result as Record<string, unknown> : null;
  const data = typeof payload?.data === "string" ? payload.data : null;
  if (!payload || !data || data.length <= RESPONSE_CHUNK_CHARS) {
    postNativeResponseForPort(sourcePort, { type: "response", id, ok: true, result });
    return;
  }

  const { data: _data, ...metadata } = payload;
  const total = Math.ceil(data.length / RESPONSE_CHUNK_CHARS);
  for (let index = 0; index < total; index += 1) {
    postNativeResponseForPort(sourcePort, {
      type: "response.chunk",
      id,
      field: "data",
      index,
      total,
      data: data.slice(index * RESPONSE_CHUNK_CHARS, (index + 1) * RESPONSE_CHUNK_CHARS),
    });
  }
  postNativeResponseForPort(sourcePort, {
    type: "response",
    id,
    ok: true,
    result: { ...metadata, streamed: { field: "data", chunks: total } },
  });
}

function isNewTabUrl(url: string = ""): boolean {
  return /^chrome:\/\/(newtab|new-tab-page)\//.test(url);
}

const CHROME_PDF_VIEWER_EXTENSION_ID = "mhjfbmdgcfjbbpaeojofohoefgiehjai";

function isChromeWebStoreUrl(parsed: URL | null): boolean {
  if (!parsed) return false;
  if (parsed.hostname === "chromewebstore.google.com") return true;
  return parsed.hostname === "chrome.google.com" && parsed.pathname.startsWith("/webstore");
}

type BrowserPagePolicy = { kind: string; debuggerSupported: boolean; openSupported: boolean; reason: string | null };
function classifyBrowserPage(tabOrUrl: ChatGptTabRouteInput): BrowserPagePolicy {
  const tab = typeof tabOrUrl === "string" ? { url: tabOrUrl } : (tabOrUrl || {});
  const url = String(tab.url || "");
  const title = String(tab.title || "");
  if (isNewTabUrl(url)) {
    return { kind: "chrome-new-tab", debuggerSupported: false, openSupported: true, reason: "chrome-new-tab" };
  }
  if (url.startsWith("chrome://extensions")) {
    return { kind: "chrome-extensions", debuggerSupported: false, openSupported: false, reason: "chrome-internal" };
  }
  if (url.startsWith("chrome://settings")) {
    return { kind: "chrome-settings", debuggerSupported: false, openSupported: false, reason: "chrome-internal" };
  }
  if (url.startsWith("chrome://")) {
    return { kind: "chrome-internal", debuggerSupported: false, openSupported: false, reason: "chrome-internal" };
  }
  if (url.startsWith("devtools://")) {
    return { kind: "devtools", debuggerSupported: false, openSupported: false, reason: "devtools" };
  }
  if (url.startsWith("chrome-error://")) {
    return { kind: "browser-owned-error", debuggerSupported: false, openSupported: false, reason: "browser-owned" };
  }
  if (url.startsWith("chrome-extension://")) {
    const extensionId = url.slice("chrome-extension://".length).split("/", 1)[0];
    return {
      kind: extensionId === CHROME_PDF_VIEWER_EXTENSION_ID ? "chrome-pdf-viewer-extension" : "chrome-extension-page",
      debuggerSupported: false,
      openSupported: false,
      reason: "chrome-extension-page",
    };
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { kind: "unknown", debuggerSupported: false, openSupported: false, reason: "invalid-url" };
  }
  if (parsed.protocol === "file:") {
    return { kind: "file-url", debuggerSupported: false, openSupported: false, reason: "local-file" };
  }
  if (new Set(["http:", "https:"]).has(parsed.protocol)) {
    if (isChromeWebStoreUrl(parsed)) {
      return { kind: "chrome-web-store", debuggerSupported: false, openSupported: true, reason: "extensions-gallery" };
    }
    if (/^(privacy|security) error$/i.test(title)) {
      return { kind: "browser-owned-interstitial", debuggerSupported: false, openSupported: true, reason: "browser-owned" };
    }
    return { kind: "web", debuggerSupported: true, openSupported: true, reason: null };
  }
  return { kind: "unsupported-scheme", debuggerSupported: false, openSupported: false, reason: parsed.protocol || "unsupported-scheme" };
}

function restrictedPageMessage(policy: Pick<BrowserPagePolicy, "kind" | "reason"> | null): string {
  switch (policy?.kind) {
    case "chrome-new-tab":
      return "Chrome New Tab is restricted. Navigate this same tab to an HTTP(S) page before using debugger-backed commands.";
    case "chrome-extensions":
      return "chrome://extensions is browser-owned UI and cannot be scripted or debugged by Equinox Browser.";
    case "chrome-settings":
      return "chrome://settings is browser-owned UI and cannot be scripted or debugged by Equinox Browser.";
    case "chrome-web-store":
      return "Chrome Web Store is protected by Chrome and cannot be scripted by extensions.";
    case "file-url":
      return "file:// pages are intentionally unsupported. Equinox Browser does not navigate to or debug arbitrary local files.";
    case "browser-owned-interstitial":
    case "browser-owned-error":
      return "This browser-owned error/interstitial page cannot be scripted or debugged by Equinox Browser.";
    case "devtools":
      return "DevTools pages cannot be scripted or debugged by Equinox Browser.";
    case "chrome-extension-page":
    case "chrome-pdf-viewer-extension":
      return "Top-level Chrome extension pages cannot be scripted or debugged by Equinox Browser.";
    case "chrome-internal":
      return "Chrome internal pages cannot be scripted or debugged by Equinox Browser.";
    default:
      return "This browser page type is unsupported by Equinox Browser.";
  }
}

function restrictedPageError(policy: Pick<BrowserPagePolicy, "kind" | "reason"> | null) {
  const error = new Error(restrictedPageMessage(policy)) as Error & {
    code: string; pageKind: string; reason: string;
  };
  error.code = "EQUINOX_RESTRICTED_PAGE";
  error.pageKind = policy?.kind || "unknown";
  error.reason = policy?.reason || "restricted";
  return error;
}

function validateOpenUrl(rawUrl: unknown): string {
  const value = String(rawUrl || "").trim();
  if (!value) throw new Error("URL is required");
  const policy = classifyBrowserPage(value);
  if (!policy.openSupported) throw restrictedPageError(policy);
  if (isNewTabUrl(value)) return value;
  return new URL(value).toString();
}

async function chooseTab(tabId?: number): Promise<WorkerTab> {
  if (typeof tabId === "number" && Number.isInteger(tabId)) return await workerTabs().get(tabId);
  const active = await workerTabs().query({ active: true, lastFocusedWindow: true });
  if (active[0]) return active[0];
  const current = await workerTabs().query({ active: true, currentWindow: true });
  if (current[0]) return current[0];
  const all = await workerTabs().query({});
  if (all[0]) return all[0];
  throw new Error("No Chrome tab is available");
}

async function waitForTab(tabId: number, predicate: (tab: WorkerTab) => boolean, timeoutMs: number = 10_000): Promise<WorkerTab> {
  const deadline = Date.now() + timeoutMs;
  let tab;
  while (Date.now() < deadline) {
    tab = await workerTabs().get(tabId);
    if (predicate(tab)) return tab;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for tab ${tabId}: ${tab?.url || "unknown"}`);
}

function historyNavigationSignal({ initialTab, candidate, initialGeneration, sawLoading, tabId }: { initialTab: WorkerTab; candidate: WorkerTab | null; initialGeneration: number; sawLoading: boolean; tabId: number }): string | null {
  if (currentDocumentGeneration(tabId) !== initialGeneration) return "document_generation";
  if (String(candidate?.url || "") !== String(initialTab?.url || "")) return "url_change";
  if (sawLoading) return "status_cycle";
  if (String(candidate?.title || "") !== String(initialTab?.title || "")) return "title_change";
  return null;
}

async function waitForHistoryNavigation(tabId: number, initialTab: WorkerTab, initialGeneration: number, timeoutMs: number = HISTORY_NAVIGATION_TIMEOUT_MS) {
  const deadline = Date.now() + Math.max(250, Math.min(Number(timeoutMs) || HISTORY_NAVIGATION_TIMEOUT_MS, 10_000));
  let last = initialTab;
  let sawLoading = false;
  let signal = null;
  let stableSignature = null;
  let stableSince = null;

  while (Date.now() < deadline) {
    last = await workerTabs().get(tabId);
    if (last?.status === "loading") sawLoading = true;
    signal = historyNavigationSignal({ initialTab, candidate: last, initialGeneration, sawLoading, tabId });
    if (signal && last?.status !== "loading") {
      const signature = JSON.stringify([
        last?.url || "",
        last?.title || "",
        last?.status || "",
        currentDocumentGeneration(tabId),
      ]);
      if (signature !== stableSignature) {
        stableSignature = signature;
        stableSince = Date.now();
      } else if (stableSince != null && Date.now() - stableSince >= HISTORY_METADATA_SETTLE_MS) {
        return {
          tab: last,
          navigationCommitted: true,
          navigationTimedOut: false,
          metadataSettled: true,
          navigationSignal: signal,
        };
      }
    } else {
      stableSignature = null;
      stableSince = null;
    }
    await sleep(HISTORY_NAVIGATION_POLL_MS);
  }

  return {
    tab: last,
    navigationCommitted: Boolean(signal),
    navigationTimedOut: true,
    metadataSettled: false,
    navigationSignal: signal,
  };
}

// Deliberately scoped to the attach/detach OS debugger lease. CDP response
// shapes belong to separately typed, method-specific protocol operations.
type FrameRoutingCommand =
  | Readonly<{ method: "Page.enable"; params: Record<string, never> }>
  | Readonly<{ method: "Target.setAutoAttach"; params: typeof FRAME_AUTO_ATTACH_OPTIONS }>;
type WorkerDebuggerLease = {
  attach(target: { tabId: number }, protocolVersion: string): Promise<void>;
  detach(target: { tabId: number }): Promise<void>;
  sendCommand(target: { tabId: number; sessionId?: string }, method: FrameRoutingCommand["method"], params: FrameRoutingCommand["params"]): Promise<unknown>;
};
function workerDebuggerLease(): WorkerDebuggerLease {
  return (globalThis as typeof globalThis & { chrome: { debugger: WorkerDebuggerLease } }).chrome.debugger;
}
// Restrict only the two frame-routing CDP methods; leave arbitrary CDP send()
// unchanged until their individual response contracts have been migrated.
async function sendFrameRoutingCommand(tabId: number, command: FrameRoutingCommand, sessionId: string | null = null): Promise<void> {
  const debuggee = sessionId ? { tabId, sessionId } : { tabId };
  await workerDebuggerLease().sendCommand(debuggee, command.method, command.params);
}

type CdpRemoteObject = { type?: string; objectId?: string; description?: string; value?: unknown };
type CdpRuntimeResult = {
  result?: CdpRemoteObject;
  exceptionDetails?: { text?: string; exception?: { description?: string } };
};
type CdpNodeModel = { border?: number[]; content?: number[]; padding?: number[]; margin?: number[] };
type CdpViewportRect = { pageX?: number; pageY?: number; clientWidth?: number; clientHeight?: number; x?: number; y?: number; width?: number; height?: number };
type CdpResponseMap = {
  "Runtime.evaluate": CdpRuntimeResult;
  "Runtime.callFunctionOn": CdpRuntimeResult;
  "DOM.getBoxModel": { model?: CdpNodeModel };
  "DOM.resolveNode": { object?: CdpRemoteObject };
  "DOM.getDocument": { root?: { nodeId?: number; documentURL?: string; baseURL?: string } };
  "DOM.querySelector": { nodeId?: number };
  "DOM.describeNode": { node?: { nodeId?: number; backendNodeId?: number; frameId?: string; nodeName?: string; attributes?: string[]; contentDocument?: { documentURL?: string; baseURL?: string } } };
  "DOM.getFrameOwner": { backendNodeId?: number };
  "Page.getLayoutMetrics": { cssLayoutViewport?: CdpViewportRect; cssContentSize?: CdpViewportRect };
  "Page.getFrameTree": { frameTree?: CdpFrameTreeNode };
  "Page.getNavigationHistory": { entries?: { id: number; url?: string; title?: string }[]; currentIndex?: number };
  "Page.captureScreenshot": { data?: string };
  "Accessibility.getFullAXTree": { nodes: CdpAxNode[] };
  "Accessibility.queryAXTree": { nodes: CdpAxNode[] };
};
type CdpFireAndForgetMethod =
  | "Accessibility.enable"
  | "DOM.enable"
  | "DOM.scrollIntoViewIfNeeded"
  | "DOM.setFileInputFiles"
  | "Emulation.clearDeviceMetricsOverride"
  | "Emulation.setDeviceMetricsOverride"
  | "Emulation.setTouchEmulationEnabled"
  | "Input.cancelDragging"
  | "Input.dispatchDragEvent"
  | "Input.dispatchKeyEvent"
  | "Input.dispatchMouseEvent"
  | "Input.dispatchTouchEvent"
  | "Input.insertText"
  | "Input.setInterceptDrags"
  | "Network.enable"
  | "Network.setCacheDisabled"
  | "Page.bringToFront"
  | "Page.enable"
  | "Page.handleJavaScriptDialog"
  | "Page.navigate"
  | "Page.navigateToHistoryEntry"
  | "Page.reload"
  | "Runtime.enable"
  | "Runtime.releaseObject";
type CdpWorkerMethod = keyof CdpResponseMap | CdpFireAndForgetMethod;
const ALLOWED_WORKER_CDP_METHODS: ReadonlySet<CdpWorkerMethod> = new Set<CdpWorkerMethod>([
  "Accessibility.enable",
  "Accessibility.getFullAXTree",
  "Accessibility.queryAXTree",
  "DOM.describeNode",
  "DOM.enable",
  "DOM.getBoxModel",
  "DOM.getDocument",
  "DOM.getFrameOwner",
  "DOM.querySelector",
  "DOM.resolveNode",
  "DOM.scrollIntoViewIfNeeded",
  "DOM.setFileInputFiles",
  "Emulation.clearDeviceMetricsOverride",
  "Emulation.setDeviceMetricsOverride",
  "Emulation.setTouchEmulationEnabled",
  "Input.cancelDragging",
  "Input.dispatchDragEvent",
  "Input.dispatchKeyEvent",
  "Input.dispatchMouseEvent",
  "Input.dispatchTouchEvent",
  "Input.insertText",
  "Input.setInterceptDrags",
  "Network.enable",
  "Network.setCacheDisabled",
  "Page.bringToFront",
  "Page.captureScreenshot",
  "Page.enable",
  "Page.getFrameTree",
  "Page.getLayoutMetrics",
  "Page.getNavigationHistory",
  "Page.handleJavaScriptDialog",
  "Page.navigate",
  "Page.navigateToHistoryEntry",
  "Page.reload",
  "Runtime.callFunctionOn",
  "Runtime.enable",
  "Runtime.evaluate",
  "Runtime.releaseObject",
]);
type CdpWorkerResponse<M extends CdpWorkerMethod> = M extends keyof CdpResponseMap ? CdpResponseMap[M] : Record<string, never>;
type WorkerCdpCommandApi = { sendCommand(target: { tabId: number; sessionId?: string }, method: CdpWorkerMethod, params: Record<string, unknown>): Promise<unknown> };
function workerCdpCommands(): WorkerCdpCommandApi {
  return (globalThis as typeof globalThis & { chrome: { debugger: WorkerCdpCommandApi } }).chrome.debugger;
}
function checkedCdpCommandResult<M extends CdpWorkerMethod>(method: M, value: unknown): CdpWorkerResponse<M> {
  const response = value == null ? {} : cdpObject(value);
  if (!response) throw new Error(`Chrome CDP ${method} returned a non-object response`);
  if (method === "Runtime.evaluate" || method === "Runtime.callFunctionOn") {
    const result = response.result;
    const remote = result == null ? null : cdpObject(result);
    if (result != null && !remote) throw new Error(`Chrome CDP ${method} returned an invalid remote object`);
    if (remote?.objectId != null && typeof remote.objectId !== "string") throw new Error(`Chrome CDP ${method} has invalid remote object id`);
    if (remote?.type != null && typeof remote.type !== "string") throw new Error(`Chrome CDP ${method} has invalid remote object type`);
    const exception = response.exceptionDetails;
    const details = exception == null ? null : cdpObject(exception);
    if (exception != null && !details) throw new Error(`Chrome CDP ${method} returned invalid exception details`);
    if (details?.text != null && typeof details.text !== "string") throw new Error(`Chrome CDP ${method} returned invalid exception text`);
  } else if (method === "DOM.resolveNode" && response.object != null && !cdpObject(response.object)) {
    throw new Error("Chrome CDP DOM.resolveNode returned invalid object metadata");
  } else if (method === "DOM.getBoxModel" && response.model != null) {
    const model = cdpObject(response.model);
    if (!model) throw new Error("Chrome CDP DOM.getBoxModel returned an invalid box model");
    for (const field of ["border", "content", "padding", "margin"]) {
      const quad = model[field];
      if (quad != null && (!Array.isArray(quad) || quad.length < 8 || !quad.every((n: unknown) => typeof n === "number" && Number.isFinite(n)))) {
        throw new Error(`Chrome CDP DOM.getBoxModel returned invalid ${field} coordinates`);
      }
    }
  } else if (method === "Page.getLayoutMetrics") {
    for (const field of ["cssLayoutViewport", "cssContentSize"]) {
      if (response[field] == null) continue;
      const rect = cdpObject(response[field]);
      if (!rect) throw new Error(`Chrome CDP Page.getLayoutMetrics has invalid ${field}`);
      for (const [key, value] of Object.entries(rect)) {
        if (["pageX", "pageY", "clientWidth", "clientHeight", "x", "y", "width", "height"].includes(key)
            && (typeof value !== "number" || !Number.isFinite(value))) {
          throw new Error(`Chrome CDP Page.getLayoutMetrics has invalid ${field}.${key}`);
        }
      }
    }
  }
  if (method === "Accessibility.getFullAXTree" || method === "Accessibility.queryAXTree") {
    return checkedAxTreeResponse(response) as CdpWorkerResponse<M>;
  }
  if (method === "DOM.querySelector" || method === "DOM.getFrameOwner") {
    const field = method === "DOM.querySelector" ? "nodeId" : "backendNodeId";
    if (response[field] != null && (typeof response[field] !== "number" || !Number.isSafeInteger(response[field]))) {
      throw new Error(`Chrome CDP ${method} returned invalid ${field}`);
    }
  }
  if (method === "DOM.getDocument" && response.root != null) {
    const root = cdpObject(response.root);
    if (!root || (root.nodeId != null && (typeof root.nodeId !== "number" || !Number.isSafeInteger(root.nodeId)))) {
      throw new Error("Chrome CDP DOM.getDocument returned invalid root node");
    }
  }
  if (method === "DOM.describeNode" && response.node != null) {
    const node = cdpObject(response.node);
    if (!node || (node.backendNodeId != null && (typeof node.backendNodeId !== "number" || !Number.isSafeInteger(node.backendNodeId)))) {
      throw new Error("Chrome CDP DOM.describeNode returned invalid node metadata");
    }
  }
  if (method === "Page.getNavigationHistory") {
    if (response.currentIndex != null && (typeof response.currentIndex !== "number" || !Number.isSafeInteger(response.currentIndex))) {
      throw new Error("Chrome CDP Page.getNavigationHistory returned invalid current index");
    }
    if (response.entries != null && (!Array.isArray(response.entries) || !response.entries.every((entry: unknown) => {
      const item = cdpObject(entry);
      return item && typeof item.id === "number" && Number.isSafeInteger(item.id);
    }))) throw new Error("Chrome CDP Page.getNavigationHistory returned invalid entries");
  }
  if (method === "Page.captureScreenshot" && response.data != null && typeof response.data !== "string") {
    throw new Error("Chrome CDP Page.captureScreenshot returned invalid image data");
  }
  // This assertion is confined to known method results AFTER a method-specific shape check.
  // Untrusted Runtime.result.value stays unknown until decoded by its consumer.
  return response as CdpWorkerResponse<M>;
}
async function send<M extends CdpWorkerMethod>(tabId: number | undefined, method: M, params: Record<string, unknown> = {}, sessionId: string | null = null): Promise<CdpWorkerResponse<M>> {
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) throw new Error("CDP command requires a valid Chrome tab id");
  if (!ALLOWED_WORKER_CDP_METHODS.has(method)) throw new Error(`CDP method is not allowlisted: ${String(method)}`);
  const debuggee = sessionId ? { tabId, sessionId } : { tabId };
  const response = await workerCdpCommands().sendCommand(debuggee, method, params);
  return checkedCdpCommandResult(method, response);
}

function currentDocumentGeneration(tabId: number | undefined) {
  return documentGenerations.get(tabId) || 1;
}

// A retired document cannot supply actionable refs or a comparable delta.
// Keep the historical ID/projection/generation contract and ref membership,
// not its AX names, values, backend identities or copied page content. The
// active generation keeps its original complete eight-observation history.
function retireSnapshotGeneration(tabId: number, generation: number): void {
  const history = snapshotHistories.get(tabId);
  if (history) {
    for (let index = 0; index < history.length; index++) {
      const entry = history[index]!;
      if (entry.documentGeneration === generation || entry.retiredRefs) continue;
      const retiredRefs = [...new Set(entry.elements.flatMap(element => element.ref ? [element.ref] : []))];
      // Replace rather than mutate: an already running operation may still
      // hold its original immutable evidence until it reaches its own
      // generation boundary. No new lookup receives that obsolete payload.
      history[index] = { ...entry, elements: [], retiredRefs };
    }
  }
  const source = refStates.get(tabId);
  if (source && source.documentGeneration !== generation && !source.retired) {
    if (!attachedTabs.has(tabId)) {
      refStates.delete(tabId);
    } else {
      // Retain exact stale metadata for the existing generation-churn and
      // radio-uncheck diagnostics. No backend node, field value, label,
      // container proof or known-locator proof survives this boundary.
      const roles = new Map<string, {role: string}>();
      for (const [ref, target] of source.refs) roles.set(ref, { role: target.role });
      refStates.set(tabId, { snapshotId: source.snapshotId, createdAt: source.createdAt,
        documentGeneration: source.documentGeneration, debuggerLease: source.debuggerLease,
        sessionRevision: source.sessionRevision, url: source.url,
        refs: roles, scopeRefs: new Map(), retired: true });
    }
  }
}

function invalidateRefs(tabId: number, { bumpGeneration = false }: { bumpGeneration?: boolean } = {}): void {
  if (bumpGeneration) {
    const generation = currentDocumentGeneration(tabId) + 1;
    documentGenerations.set(tabId, generation);
    refRegistries.delete(tabId);
    retireSnapshotGeneration(tabId, generation);
    return;
  }
  refStates.delete(tabId);
}

function snapshotRefLeaseCurrent(tabId: number | undefined, state: { documentGeneration?: number; debuggerLease?: AttachedDebuggerTab; sessionRevision?: number } | null | undefined): boolean {
  const lease = tabId != null ? attachedTabs.get(tabId) : undefined;
  return Boolean(state && lease && state.debuggerLease === lease && state.sessionRevision === lease.sessionRevision &&
    state.documentGeneration === currentDocumentGeneration(tabId));
}

function refContextMetadata(tabId: number | undefined, { validReason = "current_snapshot", invalidReason = "no_active_snapshot" }: { validReason?: string; invalidReason?: string } = {}) {
  const state = refStates.get(tabId);
  const generation = currentDocumentGeneration(tabId);
  if (!state) {
    return {
      currentSnapshotId: null,
      refContextValid: false,
      freshSnapshotRequired: true,
      refContextReason: invalidReason,
      currentDocumentGeneration: generation,
    };
  }
  if (!snapshotRefLeaseCurrent(tabId, state)) {
    refStates.delete(tabId);
    return {
      currentSnapshotId: null,
      refContextValid: false,
      freshSnapshotRequired: true,
      refContextReason: state.documentGeneration !== generation ? "document_generation_changed" : "frame_topology_changed",
      currentDocumentGeneration: generation,
    };
  }
  return {
    currentSnapshotId: state.snapshotId || null,
    refContextValid: true,
    freshSnapshotRequired: false,
    refContextReason: validReason,
    currentDocumentGeneration: generation,
  };
}

function captureRefContextSource(tabId: number | undefined) {
  const state = refStates.get(tabId);
  return {
    sourceSnapshotId: state?.snapshotId || null,
    sourceDocumentGeneration: state?.documentGeneration ?? currentDocumentGeneration(tabId),
  };
}

function refOperationMetadata(tabId: number | undefined, source: { sourceSnapshotId?: string | null; sourceDocumentGeneration?: number | null } | null = null, options: { validReason?: string; invalidReason?: string } = {}) {
  return {
    refLifecycleVersion: REF_LIFECYCLE_VERSION,
    sourceSnapshotId: source?.sourceSnapshotId ?? null,
    sourceDocumentGeneration: source?.sourceDocumentGeneration ?? currentDocumentGeneration(tabId),
    ...refContextMetadata(tabId, options),
  };
}

function scheduleActionDetach(tabId: number, {
  afterResult = null,
  preserveRefContext = false,
  idleMs = DEFAULT_ATTACH_IDLE_MS,
}: { afterResult?: { ok?: boolean; snapshot?: { snapshot?: { id?: string } } | null } | null; preserveRefContext?: boolean; idleMs?: number } = {}) {
  const hasFreshSnapshot = Boolean(
    afterResult?.ok &&
    afterResult?.snapshot?.snapshot?.id &&
    refStates.get(tabId)?.snapshotId === afterResult.snapshot.snapshot.id
  );
  scheduleDetach(tabId, preserveRefContext || hasFreshSnapshot ? DEFAULT_ATTACH_IDLE_MS : idleMs);
}

function registerChildSession(tabId: number, sessionId: string, targetInfo: { targetId?: string; type?: string; url?: string; title?: string } = {}): DebuggerChildSession | null {
  const state = attachedTabs.get(tabId);
  if (!state || !sessionId) return null;
  const prior = state.sessions.get(sessionId);
  const targetId = targetInfo.targetId || null, type = targetInfo.type || null;
  if (prior && prior.targetId === targetId && prior.type === type) {
    prior.url = targetInfo.url || ""; prior.title = targetInfo.title || "";
    return prior;
  }
  const session: DebuggerChildSession = {
    sessionId, targetId, type, url: targetInfo.url || "", title: targetInfo.title || "",
    pageEnabled: false, frameRoutingReady: false,
  };
  state.sessions.set(sessionId, session);
  state.sessionRevision++;
  // A reused flattened session id is not the same target/lease. Prior
  // backend node ids must never become actionable on the replacement.
  if (prior) invalidateRefs(tabId, { bumpGeneration: true });
  return session;
}

function unregisterChildSession(tabId: number, sessionId: string): void {
  const state = attachedTabs.get(tabId);
  if (!state || !sessionId) return;
  if (state.sessions.delete(sessionId)) state.sessionRevision++;
  invalidateRefs(tabId, { bumpGeneration: true });
}

const FRAME_AUTO_ATTACH_OPTIONS = Object.freeze({
  autoAttach: true,
  waitForDebuggerOnStart: false,
  flatten: true,
});

function frameLeaseCurrent(tabId: number, state: AttachedDebuggerTab, session?: DebuggerChildSession): boolean {
  return attachedTabs.get(tabId) === state && (!session || state.sessions.get(session.sessionId) === session);
}
function assertFrameLeaseCurrent(tabId: number, state: AttachedDebuggerTab, session?: DebuggerChildSession): void {
  if (!frameLeaseCurrent(tabId, state, session)) throw new Error("Browser debugger frame lease changed.");
}
const isFrameSession = (session: DebuggerChildSession) => !session.type || session.type === "iframe";

async function ensureFramePageEnabled(tabId: number, state: AttachedDebuggerTab, session?: DebuggerChildSession): Promise<void> {
  assertFrameLeaseCurrent(tabId, state, session);
  const lease = session ?? state;
  if (lease.pageEnabled) return;
  if (!lease.pagePending) {
    lease.pagePending = (async () => {
      await sendFrameRoutingCommand(tabId, { method: "Page.enable", params: {} }, session?.sessionId);
      assertFrameLeaseCurrent(tabId, state, session);
      lease.pageEnabled = true;
    })();
  }
  const pending = lease.pagePending;
  try { await pending; }
  finally { if (lease.pagePending === pending) delete lease.pagePending; }
}

async function ensureFrameRouting(tabId: number, state: AttachedDebuggerTab, session?: DebuggerChildSession): Promise<void> {
  assertFrameLeaseCurrent(tabId, state, session);
  const lease = session ?? state;
  if (lease.frameRoutingReady) return;
  if (!lease.frameRoutingPending) {
    lease.frameRoutingPending = (async () => {
      await ensureFramePageEnabled(tabId, state, session);
      assertFrameLeaseCurrent(tabId, state, session);
      await sendFrameRoutingCommand(tabId, { method: "Target.setAutoAttach", params: FRAME_AUTO_ATTACH_OPTIONS }, session?.sessionId);
      assertFrameLeaseCurrent(tabId, state, session);
      lease.frameRoutingReady = true;
    })();
  }
  const pending = lease.frameRoutingPending;
  try { await pending; }
  finally { if (lease.frameRoutingPending === pending) delete lease.frameRoutingPending; }
}

async function ensureRecursiveFrameRouting(tabId: number): Promise<void> {
  const state = attachedTabs.get(tabId);
  if (!state) throw new Error("Browser debugger detached before frame routing.");
  if (!state.recursiveRoutingPending) {
    state.recursiveRoutingPending = (async () => {
      await ensureFrameRouting(tabId, state);
      assertFrameLeaseCurrent(tabId, state);
      const settled = () => state.settledSessionRevision === state.sessionRevision &&
        state.settledDocumentGeneration === currentDocumentGeneration(tabId) &&
        [...state.sessions.values()].filter(isFrameSession).every(session => session.frameRoutingReady);
      // The warm path uses no timer and no repeated domain setup.
      if (settled()) return;
      const attempted = new Set<DebuggerChildSession>();
      for (let round = 0; round < 4; round++) {
        const revision = state.sessionRevision, generation = currentDocumentGeneration(tabId);
        const unrouted = [...state.sessions.values()].filter(session =>
          isFrameSession(session) && !session.frameRoutingReady && !attempted.has(session));
        for (const session of unrouted) attempted.add(session);
        await Promise.all(unrouted.map(session => ensureFrameRouting(tabId, state, session).catch(() => {})));
        // Auto-attach notifications may arrive after the command resolves.
        // Keep the prior bounded convergence window on cold/topology changes,
        // comparing exact session revisions rather than merely their count.
        await sleep(25);
        assertFrameLeaseCurrent(tabId, state);
        if (revision === state.sessionRevision && generation === currentDocumentGeneration(tabId) &&
            [...state.sessions.values()].filter(isFrameSession).every(session => session.frameRoutingReady || attempted.has(session))) {
          if ([...state.sessions.values()].filter(isFrameSession).every(session => session.frameRoutingReady)) {
            state.settledSessionRevision = revision;
            state.settledDocumentGeneration = generation;
          }
          break;
        }
      }
    })();
  }
  const pending = state.recursiveRoutingPending;
  try { await pending; }
  finally { if (state.recursiveRoutingPending === pending) delete state.recursiveRoutingPending; }
}

function scheduleDetach(tabId: number | undefined, idleMs: number | null = DEFAULT_ATTACH_IDLE_MS) {
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) return;
  const state = attachedTabs.get(tabId);
  if (!state || state.persistent || currentDialogRecord(tabId)) return;
  if (state.timer !== null) clearTimeout(state.timer);
  state.timer = null;
  const active=activeTabOps.get(tabId);
  if(active){
    // A short internal inspection must not shorten a concurrent snapshot's
    // reference lifetime. Idle time begins only after the last operation.
    active.idleMs=active.count>1||refStates.has(tabId) ? Math.max(active.idleMs,idleMs??0) : idleMs??0;
    return;
  }
  state.timer = setTimeout(() => {
    state.timer=null;
    if(activeTabOps.has(tabId))return;
    void detachTab(tabId).catch(() => {});
  }, idleMs ?? 0);
  // Node tests expose unref(); Chrome MV3 uses numeric timer handles.
  const testTimer: unknown = state.timer;
  if (testTimer && typeof testTimer === "object" && "unref" in testTimer
      && typeof testTimer.unref === "function") {
    testTimer.unref();
  }
}

function normalizeDebuggerAttachError(error: unknown, tab: WorkerTab | null): unknown {
  const message = errorMessage(error);
  if (/extensions gallery cannot be scripted/i.test(message)) {
    return restrictedPageError({ kind: "chrome-web-store", reason: "extensions-gallery" });
  }
  if (/cannot attach to this target/i.test(message)) {
    return restrictedPageError({ kind: "browser-owned-interstitial", reason: "browser-owned" });
  }
  if (/cannot access a chrome:\/\/ url/i.test(message)) {
    return restrictedPageError(classifyBrowserPage(tab));
  }
  return error;
}

async function attachTab(tabId: number | undefined, idleMs = DEFAULT_ATTACH_IDLE_MS, { persistent = false }: { persistent?: boolean } = {}) {
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) throw new Error("Debugger attach requires a valid Chrome tab id");
  const detaching=detachingTabs.get(tabId);
  if(detaching)await detaching;
  if (!attachedTabs.has(tabId)) {
    let pending=attachingTabs.get(tabId);
    if(!pending){
      pending=(async()=>{
        try {
          await workerDebuggerLease().attach({ tabId }, PROTOCOL_VERSION);
        } catch (error) {
          let tab = null;
          try {
            tab = await workerTabs().get(tabId);
          } catch {
            // Preserve the original debugger error if the tab disappeared.
          }
          throw normalizeDebuggerAttachError(error, tab);
        }
        attachedTabs.set(tabId, {
          attachedAt: Date.now(),
          timer: null,
          persistent: false,
          pageEnabled: false,
          frameRoutingReady: false,
          sessions: new Map(),
          sessionRevision: 0,
        });
      })();
      attachingTabs.set(tabId,pending);
    }
    try{await pending;}
    finally{if(attachingTabs.get(tabId)===pending)attachingTabs.delete(tabId);}
  }
  const state = attachedTabs.get(tabId);
  if (!state) throw new Error("Debugger attachment state disappeared after attach.");
  if (persistent) {
    state.persistent = true;
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    return;
  }
  scheduleDetach(tabId, idleMs);
}

async function detachTab(tabId: number | undefined) {
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) return;
  const existing=detachingTabs.get(tabId);
  if(existing)return existing;
  const operation=(async()=>{
    const pending=attachingTabs.get(tabId);
    if(pending)await pending.catch(()=>{});
    const state = attachedTabs.get(tabId);
    if (state?.timer) clearTimeout(state.timer);
    attachedTabs.delete(tabId);
    if (state) invalidateRefs(tabId, { bumpGeneration: true });
    refStates.delete(tabId);
    observationStates.delete(tabId);
    dialogStates.delete(tabId);
    networkWaitStates.delete(tabId);
    networkResponseWaitStates.delete(tabId);
    rejectPendingHtml5DragIntercept(tabId, "Debugger detached while waiting for HTML5 drag interception");
    try {
      await workerDebuggerLease().detach({ tabId });
    } catch {
      // Already detached or tab closed.
    }
  })();
  detachingTabs.set(tabId,operation);
  try{await operation;}
  finally{if(detachingTabs.get(tabId)===operation)detachingTabs.delete(tabId);}

}

async function requireDebuggableTab(tabId: number | undefined) {
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) throw new Error("Debuggable tab requires a valid Chrome tab id");
  const tab = await workerTabs().get(tabId);
  const policy = classifyBrowserPage(tab);
  if (!policy.debuggerSupported) throw restrictedPageError(policy);
  return tab;
}

function pushBounded<T>(list: T[], value: T, limit: number = MAX_OBSERVATION_EVENTS): void {
  list.push(value);
  if (list.length > limit) list.splice(0, list.length - limit);
}

function pushObservationEvent(state: { consoleCursor: number; networkCursor: number; console: Record<string, unknown>[]; network: Record<string, unknown>[] }, stream: "console" | "network", value: Record<string, unknown>): number {
  const cursorField = stream === "console" ? "consoleCursor" : "networkCursor";
  const cursor = (Number(state[cursorField]) || 0) + 1;
  state[cursorField] = cursor;
  pushBounded(state[stream], { cursor, ...value });
  return cursor;
}

function rememberNetworkRequest(state: { networkRequests?: Map<string, unknown> }, requestId: string | null | undefined, metadata: unknown): void {
  if (!requestId) return;
  if (!(state.networkRequests instanceof Map)) state.networkRequests = new Map();
  state.networkRequests.delete(requestId);
  state.networkRequests.set(requestId, metadata);
  while (state.networkRequests.size > MAX_OBSERVATION_EVENTS) {
    const oldest = state.networkRequests.keys().next().value;
    if (oldest == null) break;
    state.networkRequests.delete(oldest);
  }
}

type ObservedNetworkRequest = { method: string | null; url: string | null; status: number | null; mimeType: string | null; type: string | null };
function networkRequestMetadata(state: { networkRequests?: Map<string, unknown> }, requestId: string | null | undefined): ObservedNetworkRequest | null {
  const value = requestId ? state.networkRequests?.get(requestId) : null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  return {
    method: typeof fields.method === "string" ? fields.method : null,
    url: typeof fields.url === "string" ? fields.url : null,
    status: typeof fields.status === "number" && Number.isFinite(fields.status) ? fields.status : null,
    mimeType: typeof fields.mimeType === "string" ? fields.mimeType : null,
    type: typeof fields.type === "string" ? fields.type : null,
  };
}

function forgetNetworkRequest(state: { networkRequests?: Map<string, unknown> }, requestId: string | null | undefined): void {
  if (requestId) state.networkRequests?.delete(requestId);
}

function normalizeObservationCursor(value: unknown, currentCursor: number): number | null {
  if (value == null) return null;
  const cursor = Number(value);
  if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error("Observation cursor must be a non-negative safe integer.");
  if (cursor > currentCursor) throw new Error(`Observation cursor ${cursor} is ahead of the current cursor ${currentCursor}.`);
  return cursor;
}

function getObservation(tabId: number | undefined) {
  const state = observationStates.get(tabId);
  if (!state) throw new Error("Observation is not active for this tab. Call equinox_browser_observe_start first.");
  return state;
}

function currentDialogRecord(tabId: number | undefined) {
  return dialogStates.get(tabId) || null;
}

type DebuggerDialogEvent = {
  type?: unknown;
  message?: unknown;
  defaultPrompt?: unknown;
  url?: unknown;
  hasBrowserHandler?: unknown;
};
function recordDialogState(tabId: number, source: { sessionId?: string } | null, params: DebuggerDialogEvent = {}) {
  const dialog = {
    openedAt: new Date().toISOString(),
    type: params.type || "alert",
    message: String(params.message || "").slice(0, 20_000),
    defaultPrompt: String(params.defaultPrompt || "").slice(0, 20_000),
    url: safeObservedUrl(params.url || ""),
    hasBrowserHandler: Boolean(params.hasBrowserHandler),
    sessionScope: source?.sessionId ? "child" : "root",
  };
  const record = {
    sequence: ++dialogSequence,
    dialog,
    sessionId: source?.sessionId || null,
  };
  dialogStates.set(tabId, record);
  const attachment = attachedTabs.get(tabId);
  if (attachment?.timer) {
    clearTimeout(attachment.timer);
    attachment.timer = null;
  }
  const observation = observationStates.get(tabId);
  if (observation) observation.dialog = dialog;
  return record;
}

function clearDialogState(tabId: number | undefined) {
  dialogStates.delete(tabId);
  const observation = observationStates.get(tabId);
  if (observation) observation.dialog = null;
}

async function waitForNewDialog(tabId: number, afterSequence: number, cancelled: () => boolean, timeoutMs: number = 1_000) {
  const deadline = Date.now() + timeoutMs;
  while (!cancelled() && Date.now() < deadline) {
    const record = currentDialogRecord(tabId);
    if (record && record.sequence > afterSequence) return record.dialog;
    await sleep(20);
  }
  return null;
}

async function settleCommandOrDialog(tabId: number, commandPromise: Promise<unknown>, afterSequence: number) {
  let finished = false;
  try {
    const dialog = await Promise.race([
      commandPromise.then(() => {
        const record = currentDialogRecord(tabId);
        return record && record.sequence > afterSequence ? record.dialog : null;
      }),
      waitForNewDialog(tabId, afterSequence, () => finished),
    ]);
    if (dialog) {
      void commandPromise.catch(() => {});
      return dialog;
    }
    await commandPromise;
    const record = currentDialogRecord(tabId);
    return record && record.sequence > afterSequence ? record.dialog : null;
  } finally { finished = true; }
}

function remoteValue(arg: unknown): unknown {
  if (arg && (typeof arg !== "object" || Array.isArray(arg))) return null;
  const received = arg as Record<string, unknown> | null;
  if (!received) return null;
  if (Object.prototype.hasOwnProperty.call(received, "value")) return received.value;
  if (received.unserializableValue) return received.unserializableValue;
  return received.description ?? received.type ?? null;
}

function safeObservedUrl(rawUrl: unknown): string {
  const value = String(rawUrl || "");
  try {
    const parsed = new URL(value);
    parsed.hash = "";
    parsed.username = "";
    parsed.password = "";
    for (const [key] of parsed.searchParams) {
      if (/(token|key|secret|auth|password|passwd|session|code)/i.test(key)) parsed.searchParams.set(key, "[REDACTED]");
    }
    return parsed.toString().slice(0, 4_000);
  } catch {
    return value.slice(0, 4_000);
  }
}

type ObservationEvent = Record<string, unknown>;
type ObservationReadState = {
  consoleCursor: number;
  networkCursor: number;
  console: ObservationEvent[];
  network: ObservationEvent[];
};
function observationRead(state: ObservationReadState, stream: "console" | "network", {
  limit = 100, clear = false, afterCursor = null, predicate = null,
}: { limit?: unknown; clear?: boolean; afterCursor?: unknown; predicate?: ((event: ObservationEvent) => boolean) | null } = {}) {
  const list = state[stream];
  const boundedLimit = Math.max(1, Math.min(Number(limit) || 100, 500));
  const currentCursor = Number(state[stream === "console" ? "consoleCursor" : "networkCursor"]) || 0;
  const cursor = normalizeObservationCursor(afterCursor, currentCursor);
  if (cursor != null && clear) throw new Error("clear cannot be combined with after_cursor; advance the stable cursor instead.");
  const minAvailableCursor = list.length > 0 ? Math.max(0, Number(list[0]?.cursor) - 1) : currentCursor;
  if (cursor != null && cursor < minAvailableCursor) {
    throw new Error(`Observation cursor ${cursor} is no longer available; the bounded event buffer now starts after cursor ${minAvailableCursor}.`);
  }
  let candidates = cursor == null ? list : list.filter((item) => Number(item?.cursor) > cursor);
  if (typeof predicate === "function") candidates = candidates.filter(predicate);
  let items;
  let hasMore = false;
  let nextCursor = currentCursor;
  if (cursor == null) {
    items = candidates.slice(-boundedLimit);
  } else {
    items = candidates.slice(0, boundedLimit);
    hasMore = candidates.length > items.length;
    if (hasMore && items.length > 0) nextCursor = Number(items[items.length - 1]!.cursor);
  }
  if (clear) list.length = 0;
  return {
    items,
    returned: items.length,
    matched: candidates.length,
    nextCursor,
    currentCursor,
    minAvailableCursor,
    hasMore,
    cleared: Boolean(clear),
  };
}

function normalizeConsoleLevelFilter(level: unknown): string | null {
  if (level == null || level === "") return null;
  const normalized = String(level).trim().toLowerCase();
  if (!CONSOLE_LEVEL_FILTERS.has(normalized)) throw new Error(`Unsupported console level filter: ${String(level)}`);
  return normalized;
}

function consoleEventMatches(event: { level?: unknown; kind?: unknown; text?: unknown; url?: unknown; args?: unknown } | null, { level = null, query = null }: {level?: string|null;query?: string|null} = {}): boolean {
  if (level && String(event?.level || "").toLowerCase() !== level) return false;
  if (!query) return true;
  const normalizedQuery = String(query).toLowerCase();
  const argsText = JSON.stringify(event?.args || []).slice(0, 20_000);
  const haystack = [event?.kind, event?.level, event?.text, event?.url, argsText]
    .filter((value) => value != null)
    .join(" ")
    .toLowerCase();
  return haystack.includes(normalizedQuery);
}

type NetworkFilterInput = { urlContains?: unknown; method?: unknown; status?: unknown; resourceType?: unknown };
type NormalizedNetworkFilters = { urlContains: string | null; method: string | null; status: number | null; resourceType: string | null };
function normalizeNetworkFilters({ urlContains = null, method = null, status = null, resourceType = null }: NetworkFilterInput = {}): NormalizedNetworkFilters {
  const normalizedMethod = method == null || method === "" ? null : String(method).trim().toUpperCase();
  if (normalizedMethod && !/^[A-Z]{1,16}$/.test(normalizedMethod)) throw new Error("Network method filter must contain 1-16 ASCII letters.");
  let normalizedStatus = null;
  if (status != null) {
    normalizedStatus = Number(status);
    if (!Number.isInteger(normalizedStatus) || normalizedStatus < 100 || normalizedStatus > 599) {
      throw new Error("Network status filter must be an integer between 100 and 599.");
    }
  }
  const normalizedResourceType = resourceType == null || resourceType === ""
    ? null
    : String(resourceType).trim().toLowerCase();
  if (normalizedResourceType && !NETWORK_RESOURCE_TYPE_FILTERS.has(normalizedResourceType)) {
    throw new Error(`Unsupported network resource type filter: ${String(resourceType)}`);
  }
  const normalizedUrl = urlContains == null || urlContains === "" ? null : String(urlContains).slice(0, 4_000);
  return {
    urlContains: normalizedUrl,
    method: normalizedMethod,
    status: normalizedStatus,
    resourceType: normalizedResourceType,
  };
}

function networkEventMatches(event: { url?: unknown; method?: unknown; status?: unknown; type?: unknown } | null, filters: Partial<NormalizedNetworkFilters> = {}): boolean {
  if (filters.urlContains && !String(event?.url || "").includes(filters.urlContains)) return false;
  if (filters.method && String(event?.method || "").toUpperCase() !== filters.method) return false;
  if (filters.status != null && Number(event?.status) !== filters.status) return false;
  if (filters.resourceType && String(event?.type || "").toLowerCase() !== filters.resourceType) return false;
  return true;
}

function addNetworkResponseWaitState(tabId: number, state: unknown): void {
  let waiters = networkResponseWaitStates.get(tabId);
  if (!waiters) {
    waiters = new Set();
    networkResponseWaitStates.set(tabId, waiters);
  }
  waiters.add(state);
}

function removeNetworkResponseWaitState(tabId: number, state: unknown): void {
  const waiters = networkResponseWaitStates.get(tabId);
  if (!waiters) return;
  waiters.delete(state);
  if (waiters.size === 0) networkResponseWaitStates.delete(tabId);
}

// CDP Accessibility.AXNode subset. CDP responses remain externally sourced;
// this type is a scoped read contract, not a runtime payload validator.
type CdpAxValue = { value?: unknown };
type CdpAxTextValue = { value?: string };
type CdpAxProperty = { name?: string; value?: CdpAxValue };
type CdpAxNode = {
  nodeId?: string;
  parentId?: string;
  childIds?: string[];
  backendDOMNodeId?: number;
  ignored?: boolean;
  role?: CdpAxTextValue;
  name?: CdpAxTextValue;
  value?: CdpAxValue;
  description?: CdpAxTextValue;
  properties?: CdpAxProperty[];
};
type CdpAxIndex = { byId: Map<string, CdpAxNode>; parentById: Map<string, string> };
// Narrow, runtime-checked CDP result boundaries. Do not claim that the
// generic chrome.debugger.sendCommand() response has one universal shape.
function cdpObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}
function isCdpAxValue(value: unknown): value is CdpAxValue {
  return cdpObject(value) !== null;
}
function isCdpAxNode(value: unknown): value is CdpAxNode {
  const node = cdpObject(value);
  if (!node || typeof node.nodeId !== "string") return false;
  if (node.parentId != null && typeof node.parentId !== "string") return false;
  if (node.childIds != null && (!Array.isArray(node.childIds) || !node.childIds.every((id: unknown) => typeof id === "string"))) return false;
  if (node.backendDOMNodeId != null && (typeof node.backendDOMNodeId !== "number" || !Number.isSafeInteger(node.backendDOMNodeId))) return false;
  for (const field of ["role", "name", "description"]) {
    if (node[field] != null) {
      const text = cdpObject(node[field]);
      if (!text || (text.value != null && typeof text.value !== "string")) return false;
    }
  }
  if (node.value != null && !isCdpAxValue(node.value)) return false;
  if (node.ignored != null && typeof node.ignored !== "boolean") return false;
  if (node.properties != null && (!Array.isArray(node.properties)
      || !node.properties.every((property: unknown) => {
        const item = cdpObject(property);
        return item !== null && typeof item.name === "string"
          && (item.value == null || isCdpAxValue(item.value));
      }))) return false;
  return true;
}
function checkedAxTreeResponse(response: unknown): { nodes: CdpAxNode[] } {
  const payload = cdpObject(response);
  const nodes = payload?.nodes;
  if (!Array.isArray(nodes) || !nodes.every(isCdpAxNode)) {
    throw new Error("Chrome CDP Accessibility response contains an invalid AX tree.");
  }
  return { nodes };
}
function cdpResolvedObjectId(response: unknown): string | null {
  const result = cdpObject(response);
  const object = cdpObject(result?.object);
  return typeof object?.objectId === "string" && object.objectId ? object.objectId : null;
}
// Only these CDP commands are decoded here; unrelated dynamic CDP calls
// retain their original semantics until their own response contracts exist.
function cdpFunctionByValue(response: unknown): unknown {
  const payload = cdpObject(response);
  if (payload?.exceptionDetails != null) return null;
  const result = cdpObject(payload?.result);
  return result?.value ?? null;
}
function checkedCdpFunctionName(response: unknown): { name: string; source: string } | null {
  const value = cdpObject(cdpFunctionByValue(response));
  if (!value) return null;
  const name = String(typeof value.name === "string" ? value.name : "").replace(/\s+/gu, " ").trim().slice(0, 200);
  if (!name) return null;
  return { name, source: String(typeof value.source === "string" ? value.source : "nearby_text").slice(0, 40) };
}
type CdpViewportMetrics = { x: number; y: number; width: number; height: number };
function checkedCdpViewportMetrics(response: unknown): CdpViewportMetrics | null {
  const payload = cdpObject(response);
  // Device-pixel legacy metrics must not be interpreted as CSS coordinates.
  const viewport = cdpObject(payload?.cssLayoutViewport);
  const x = Number(viewport?.pageX ?? 0);
  const y = Number(viewport?.pageY ?? 0);
  const width = Number(viewport?.clientWidth ?? viewport?.width ?? 0);
  const height = Number(viewport?.clientHeight ?? viewport?.height ?? 0);
  return [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0 ? { x, y, width, height } : null;
}
function checkedCdpFrameOwnerId(response: unknown): number | null {
  const payload = cdpObject(response);
  const id = Number(payload?.backendNodeId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
function checkedCdpElementRect(response: unknown): (PageBounds & { width: number; height: number; clientLeft: number; clientTop: number; offsetWidth: number; offsetHeight: number }) | null {
  const value = cdpObject(cdpFunctionByValue(response));
  if (!value) return null;
  const rect = {
    left: value.left, top: value.top, right: value.right, bottom: value.bottom,
    width: value.width, height: value.height, clientLeft: value.clientLeft,
    clientTop: value.clientTop, offsetWidth: value.offsetWidth, offsetHeight: value.offsetHeight,
  };
  if (!Object.values(rect).every((item) => typeof item === "number" && Number.isFinite(item))) return null;
  return rect as PageBounds & { width: number; height: number; clientLeft: number; clientTop: number; offsetWidth: number; offsetHeight: number };
}
function checkedCdpBoxQuad(response: unknown): number[] | null {
  const result = cdpObject(response);
  const model = cdpObject(result?.model);
  const raw = model?.border || model?.content || model?.padding || model?.margin;
  if (!Array.isArray(raw) || raw.length < 8) return null;
  const quad = raw.slice(0, 8).map(Number);
  return quad.every(Number.isFinite) ? quad : null;
}

function axProperty(node: CdpAxNode, name: string): unknown {
  const prop = (node.properties || []).find((item) => item?.name === name);
  return prop?.value?.value ?? null;
}

type CdpFrameTreeNode = {
  frame?: { id?: string; parentId?: string; name?: string; url?: string; securityOrigin?: string; mimeType?: string };
  childFrames?: CdpFrameTreeNode[];
};
type CdpFrameContext = {
  id: string;
  parentId: string | null;
  name: string;
  url: string;
  securityOrigin: string;
  mimeType: string;
  sessionId: string | null;
  targetId: string | null;
  isOopif: boolean;
};
type CdpFrameRoute = { sessionId: string | null; targetId: string | null; isOopif: boolean };
function flattenFrameTree(frameTree: CdpFrameTreeNode | null | undefined, route: CdpFrameRoute, output: CdpFrameContext[] = []): CdpFrameContext[] {
  const frame = frameTree?.frame;
  if (!frame?.id) return output;
  output.push({
    id: frame.id,
    parentId: frame.parentId || null,
    name: frame.name || "",
    url: frame.url || "",
    securityOrigin: frame.securityOrigin || "",
    mimeType: frame.mimeType || "",
    sessionId: route.sessionId || null,
    targetId: route.targetId || null,
    isOopif: Boolean(route.isOopif),
  });
  for (const child of frameTree?.childFrames || []) flattenFrameTree(child, route, output);
  return output;
}

type FrameObservation = { frames: CdpFrameContext[]; state: AttachedDebuggerTab; revision: number; generation: number;
  unresolvedSessions: { frameId: string | null; sessionId: string }[] };
async function collectFrameObservation(tabId: number): Promise<FrameObservation> {
  // Re-read actual root/child frame trees each time. A target replacement
  // occurring during enumeration needs one bounded reconciliation; never
  // install a mixed-session frame list or continue endlessly on churn.
  const state = attachedTabs.get(tabId);
  if (!state) throw new Error("Browser debugger detached before frame enumeration.");
  for (let attempt = 0; attempt < 2; attempt++) {
    await ensureRecursiveFrameRouting(tabId);
    assertFrameLeaseCurrent(tabId, state);
    const revision = state.sessionRevision, generation = currentDocumentGeneration(tabId);
    const contexts = new Map<string, CdpFrameContext>();
    const unresolvedSessions: FrameObservation["unresolvedSessions"] = [];
    const unresolved = (session: DebuggerChildSession) => {
      if (frameLeaseCurrent(tabId, state, session)) unresolvedSessions.push({ frameId: session.targetId, sessionId: session.sessionId });
    };
    const rootTree = await send(tabId, "Page.getFrameTree");
    assertFrameLeaseCurrent(tabId, state);
    const rootFrames = flattenFrameTree(rootTree?.frameTree, { sessionId: null, targetId: null, isOopif: false });
    if (!rootFrames.some(frame => !frame.parentId)) throw new Error("Native main frame tree unavailable.");
    for (const frame of rootFrames) contexts.set(frame.id, frame);
    for (const session of [...state.sessions.values()].filter(isFrameSession)) {
      try {
        // A transient setup failure may leave Page usable; retain the old
        // read attempt, but never repeat successful Page.enable on a lease.
        await ensureFrameRouting(tabId, state, session).catch(() => {});
        assertFrameLeaseCurrent(tabId, state, session);
        if (!session.pageEnabled || !session.frameRoutingReady) { unresolved(session); continue; }
        const childTree = await send(tabId, "Page.getFrameTree", {}, session.sessionId);
        assertFrameLeaseCurrent(tabId, state, session);
        const childFrames = flattenFrameTree(childTree?.frameTree, {
          sessionId: session.sessionId, targetId: session.targetId, isOopif: true,
        });
        if (!childFrames.length) { unresolved(session); continue; }
        for (const frame of childFrames) {
          const existing = contexts.get(frame.id);
          contexts.set(frame.id, { ...existing, ...frame, parentId: frame.parentId || existing?.parentId || null });
        }
      } catch {
        // A still-known child that cannot return its native tree is
        // incomplete, not proof of an empty or absent frame.
        unresolved(session);
      }
    }
    assertFrameLeaseCurrent(tabId, state);
    if (revision === state.sessionRevision && generation === currentDocumentGeneration(tabId)) {
      const missingIds = new Set(unresolvedSessions.flatMap(item => item.frameId ? [item.frameId] : []));
      const unknownChild = unresolvedSessions.some(item => !item.frameId);
      const frames = [...contexts.values()].filter(frame => {
        // Do not silently address an unresolved OOPIF via the root route.
        // Follow only verified native frame ownership; its partial evidence
        // is carried separately for broader snapshot projections.
        if (unknownChild && frame.parentId && !frame.sessionId) return false;
        let current: CdpFrameContext | undefined = frame;
        const seen = new Set<string>();
        while (current) {
          if (missingIds.has(current.id) || seen.has(current.id)) return false;
          seen.add(current.id);
          current = current.parentId ? contexts.get(current.parentId) : undefined;
        }
        return true;
      });
      return { frames, state, revision, generation, unresolvedSessions };
    }
  }
  throw new Error("Browser frame topology changed during observation; take a fresh snapshot.");
}
async function collectFrameContexts(tabId: number): Promise<CdpFrameContext[]> {
  return (await collectFrameObservation(tabId)).frames;
}
function frameObservationCurrent(tabId: number, observation: FrameObservation): boolean {
  return attachedTabs.get(tabId) === observation.state && observation.state.sessionRevision === observation.revision &&
    currentDocumentGeneration(tabId) === observation.generation;
}
function assertFrameObservationCurrent(tabId: number, observation: FrameObservation): void {
  if (!frameObservationCurrent(tabId, observation))
    throw new Error("Browser document or frame topology changed during observation; take a fresh snapshot.");
}

async function ensureFrameAccessibility(tabId: number, frame: CdpFrameContext): Promise<void> {
  const state = attachedTabs.get(tabId);
  if (!state) throw new Error("Browser debugger detached before AX observation.");
  const session = frame.sessionId ? state.sessions.get(frame.sessionId) : undefined;
  if (frame.sessionId && (!session || session.targetId !== frame.targetId))
    throw new Error("Browser accessibility frame lease changed.");
  assertFrameLeaseCurrent(tabId, state, session);
  const lease = session ?? state;
  const generation = currentDocumentGeneration(tabId);
  // Re-enable once per exact document generation (and debugger lease).
  // The AX tree itself is always read freshly below.
  if (lease.accessibilityGeneration === generation) return;
  if (lease.accessibilityPending) {
    const pending = lease.accessibilityPending;
    try { await pending.task; }
    finally { if (lease.accessibilityPending === pending) delete lease.accessibilityPending; }
    assertFrameLeaseCurrent(tabId, state, session);
    if (currentDocumentGeneration(tabId) !== generation)
      throw new Error("Browser document changed before AX observation.");
    if (lease.accessibilityGeneration === generation) return;
  }
  const task = (async () => {
    await send(tabId, "Accessibility.enable", {}, frame.sessionId);
    assertFrameLeaseCurrent(tabId, state, session);
    if (currentDocumentGeneration(tabId) !== generation)
      throw new Error("Browser document changed before AX observation.");
    lease.accessibilityGeneration = generation;
  })();
  const pending = { generation, task };
  lease.accessibilityPending = pending;
  try { await task; }
  finally { if (lease.accessibilityPending === pending) delete lease.accessibilityPending; }
}

async function frameAccessibilityTree(tabId: number, frame: CdpFrameContext, { rootBackendNodeId = null }: { rootBackendNodeId?: number|null } = {}): Promise<{ nodes: CdpAxNode[] }> {
  const state = attachedTabs.get(tabId);
  if (!state) throw new Error("Browser debugger detached before AX observation.");
  const session = frame.sessionId ? state.sessions.get(frame.sessionId) : undefined;
  if (frame.sessionId && (!session || session.targetId !== frame.targetId))
    throw new Error("Browser accessibility frame identity changed.");
  const generation = currentDocumentGeneration(tabId), revision = state.sessionRevision;
  const validate = () => {
    assertFrameLeaseCurrent(tabId, state, session);
    if (currentDocumentGeneration(tabId) !== generation || state.sessionRevision !== revision)
      throw new Error("Browser document or frame topology changed during AX observation.");
  };
  await ensureFrameAccessibility(tabId, frame);
  validate();
  if (Number.isInteger(rootBackendNodeId)) {
    await send(tabId, "DOM.enable", {}, frame.sessionId);
    validate();
    const response = await send(tabId, "Accessibility.queryAXTree", {
      backendNodeId: rootBackendNodeId,
    }, frame.sessionId);
    validate();
    return checkedAxTreeResponse(response);
  }
  let response: unknown;
  try { response = await send(tabId, "Accessibility.getFullAXTree", { frameId: frame.id }, frame.sessionId); }
  catch (error) {
    validate();
    if (!frame.sessionId || (frame.targetId && frame.targetId !== frame.id)) throw error;
    response = await send(tabId, "Accessibility.getFullAXTree", {}, frame.sessionId);
  }
  validate();
  return checkedAxTreeResponse(response);
}

function normalizeSnapshotMode(mode: unknown, includeReadable: unknown): "interactive" | "readable" | "balanced" {
  if (mode == null || mode === "") return includeReadable === false ? "interactive" : "balanced";
  const normalized = String(mode).toLowerCase();
  if (normalized !== "interactive" && normalized !== "readable" && normalized !== "balanced") {
    throw new Error(`Unsupported snapshot mode: ${String(mode)}`);
  }
  return normalized;
}

function normalizeSnapshotScope(scope: unknown): "document" | "viewport" {
  const normalized = String(scope || "document").toLowerCase();
  if (normalized !== "document" && normalized !== "viewport") {
    throw new Error(`Unsupported snapshot scope: ${String(scope)}`);
  }
  return normalized;
}

function isMailSurfaceUrl(rawUrl: unknown): boolean {
  try {
    const parsed = new URL(String(rawUrl || ""));
    const host = parsed.hostname.toLowerCase();
    return (
      host === "mail.google.com" ||
      host === "mail.yahoo.com" ||
      host === "outlook.live.com" ||
      host === "outlook.office.com" ||
      host.endsWith(".proton.me") ||
      host.endsWith(".protonmail.com")
    );
  } catch {
    return false;
  }
}

const AUTH_CODE_LABEL_PATTERN = /(?:otp|2fa(?: code)?|two[- ]factor(?: authentication)? code|one[- ]time(?: password| code)?|verification code|security code|recovery code|account recovery code|backup code|login code|authentication code|confirmation code|passcode|doğrulama kodu(?:nuz(?:dur)?)?|kurtarma kodu|hesap kurtarma kodu|yedek kodu|giriş kodu|kimlik doğrulama kodu|onay kodu|tek kullanımlık(?: şifre| kod)?|tek seferlik(?: doğrulama)?(?: şifre| kodu?(?:nuz(?:dur)?)?)?)/giu;
const AUTH_CODE_TOKEN_PATTERN = /\b(?:\d{4,8}|\d{2,4}[ -]\d{2,4})\b/gu;

function redactContextualAuthCodes(rawValue: unknown): string {
  const value = String(rawValue || "");
  const labels = [...value.matchAll(AUTH_CODE_LABEL_PATTERN)].map((match) => ({
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
  if (labels.length === 0) return value;
  return value.replace(AUTH_CODE_TOKEN_PATTERN, (candidate, offset) => {
    const start = Number(offset) || 0;
    const end = start + candidate.length;
    const digits = candidate.replace(/\D/gu, "");
    if (digits.length < 4 || digits.length > 8) return candidate;
    const contextual = labels.some((label) => (
      (end <= label.start && label.start - end <= 96) ||
      (start >= label.end && start - label.end <= 48)
    ));
    return contextual ? "[REDACTED CODE]" : candidate;
  });
}

function redactSensitiveSnapshotText(rawValue: unknown): {value: unknown; redacted: boolean} {
  if (rawValue == null) return { value: rawValue, redacted: false };
  let value = String(rawValue).replace(/\s+/gu, " ").trim().slice(0, 4_000);
  const original = value;
  if (!value) return { value, redacted: false };
  try {
    if (/^https?:\/\//iu.test(value)) value = safeObservedUrl(value);
  } catch {
    // Keep the bounded text and continue with token masking.
  }
  value = redactContextualAuthCodes(value)
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+\/-]{8,}\b/giu, "$1[REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu, "[REDACTED]")
    .replace(/\b(?:api[ _-]?key|secret|token|session|authorization|password|passwd)\s*[:=]\s*[^\s,;]{6,}/giu, (match) => {
      const separator = match.search(/[:=]/u);
      return separator >= 0 ? `${match.slice(0, separator + 1)}[REDACTED]` : "[REDACTED]";
    })
    .replace(/\b[a-f0-9]{40,}\b/giu, "[REDACTED]")
    .replace(/\b[A-Za-z0-9_\-+/]{48,}={0,2}\b/gu, "[REDACTED]");
  return { value: value.slice(0, 4_000), redacted: value !== original };
}

function isAuxiliaryFrame(frame: CdpFrameContext | null | undefined): boolean {
  const rawUrl = String(frame?.url || "");
  const haystack = `${frame?.name || ""} ${rawUrl}`.toLowerCase();
  if (/(doubleclick|googlesyndication|googleadservices|adservice|adsystem|pagead|analytics|tagmanager|scorecardresearch|quantserve)/u.test(haystack)) {
    return true;
  }
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === "ogs.google.com" && /^\/(?:u\/\d+\/)?widget\/app(?:\/|$)/u.test(parsed.pathname)) return true;
    if (host === "accounts.google.com" && parsed.pathname === "/RotateCookiesPage") return true;
  } catch {
    // Non-URL frame metadata falls back to the bounded name/url classifier above.
  }
  return false;
}

function snapshotFrameRelevance(frame: CdpFrameContext | null | undefined, mainFrameId: string | null | undefined, pageKind: string): number {
  let score = frame?.id === mainFrameId ? 100 : frame?.isOopif ? 60 : 75;
  if (frame?.parentId === mainFrameId) score += 5;
  if (isAuxiliaryFrame(frame)) score -= 120;
  if (pageKind === "chrome-pdf-viewer") {
    const isViewerFrame = String(frame?.url || "").startsWith(`chrome-extension://${CHROME_PDF_VIEWER_EXTENSION_ID}/`);
    if (isViewerFrame) score += 240;
    else if (frame?.mimeType === "application/pdf") score += 80;
  }
  return score;
}

type SnapshotFrameSelector = {
  mainFrameId?: string | null;
  pageKind?: string;
  rootTarget?: { frameId?: string | null | undefined; sessionId?: string | null } | null;
  mainFrameOnly?: boolean;
  excludeAuxiliaryFrames?: boolean;
  activeLayerOnly?: boolean;
  frameId?: string | null | undefined;
};
function selectSnapshotFrames(frames: CdpFrameContext[], {
  mainFrameId,
  pageKind,
  rootTarget = null,
  mainFrameOnly = false,
  excludeAuxiliaryFrames = false,
  activeLayerOnly = false,
  frameId = null,
}: SnapshotFrameSelector = {}): CdpFrameContext[] {
  if (rootTarget) {
    return frames.filter((frame) => (
      frame.id === rootTarget.frameId &&
      (frame.sessionId || null) === (rootTarget.sessionId || null)
    ));
  }
  const selectorCount = [Boolean(mainFrameOnly), Boolean(activeLayerOnly), Boolean(frameId)].filter(Boolean).length;
  if (selectorCount > 1) throw new Error("main_frame_only, active_layer_only and frame_id are mutually exclusive.");
  let selected = [...frames];
  if (frameId) {
    selected = selected.filter((frame) => frame.id === String(frameId));
    if (selected.length === 0) throw new Error(`Snapshot frame_id is unavailable: ${String(frameId)}`);
  } else if (mainFrameOnly) {
    selected = selected.filter((frame) => frame.id === mainFrameId);
  } else if (activeLayerOnly) {
    const ranked = selected
      .map((frame) => ({ frame, score: snapshotFrameRelevance(frame, mainFrameId, pageKind || "") }))
      .sort((a, b) => b.score - a.score);
    selected = ranked[0] ? [ranked[0].frame] : [];
  }
  if (excludeAuxiliaryFrames) selected = selected.filter((frame) => !isAuxiliaryFrame(frame));
  return selected;
}

async function fallbackInteractiveName(tabId: number, frame: CdpFrameContext, backendNodeId: number) {
  if (!Number.isInteger(backendNodeId)) return null;
  let objectId = null;
  try {
    const resolved = await send(tabId, "DOM.resolveNode", { backendNodeId }, frame.sessionId);
    objectId = cdpResolvedObjectId(resolved);
    if (!objectId) return null;
    const result = await send(tabId, "Runtime.callFunctionOn", {
      objectId,
      returnByValue: true,
      functionDeclaration: `function() {
        const clean = (value) => String(value || "").replace(/\\s+/g, " ").trim().slice(0, 200);
        const direct = [
          ["aria-label", this.getAttribute && this.getAttribute("aria-label")],
          ["title", this.getAttribute && this.getAttribute("title")],
          ["alt", this.getAttribute && this.getAttribute("alt")],
        ];
        for (const [source, raw] of direct) {
          const name = clean(raw);
          if (name) return { name, source };
        }
        const labelledBy = this.getAttribute && clean(this.getAttribute("aria-labelledby"));
        if (labelledBy) {
          const names = labelledBy.split(/\\s+/).slice(0, 4).map((id) => clean(document.getElementById(id)?.innerText || document.getElementById(id)?.textContent)).filter(Boolean);
          if (names.length) return { name: clean(names.join(" ")), source: "nearby_text" };
        }
        const candidates = [
          this.innerText,
          this.textContent,
          this.closest && this.closest("label")?.innerText,
          this.previousElementSibling?.innerText,
          this.nextElementSibling?.innerText,
        ];
        for (const raw of candidates) {
          const name = clean(raw);
          if (name) return { name, source: "nearby_text" };
        }
        return null;
      }`,
    }, frame.sessionId);
    return checkedCdpFunctionName(result);
  } catch {
    return null;
  } finally {
    if (objectId) await send(tabId, "Runtime.releaseObject", { objectId }, frame.sessionId).catch(() => {});
  }
}

function nearestSemanticAncestor(node: CdpAxNode | null | undefined, index: CdpAxIndex, roles: ReadonlySet<string> = SEMANTIC_CONTAINER_ROLES): CdpAxNode | null {
  if (node?.nodeId == null) return null;
  let currentId = index.parentById.get(String(node.nodeId)) || null;
  let depth = 0;
  while (currentId && depth < 12) {
    const ancestor = index.byId.get(currentId);
    if (!ancestor) return null;
    const role = normalizedIdentityText(ancestor?.role?.value, 40);
    if (roles.has(role)) return ancestor;
    currentId = index.parentById.get(currentId) || null;
    depth += 1;
  }
  return null;
}

type ReadableSnapshotElement = {
  ref?: string | null;
  frameId?: string | null;
  role?: string;
  name?: string;
  value?: unknown;
  axParentId?: string | null;
  axOrder?: number;
  coalescedInlineCount?: number;
};
function coalesceReadableInlineElements<T extends ReadableSnapshotElement>(elements: T[]): T[] {
  const output: T[] = [];
  for (const element of elements) {
    const previous = output.at(-1);
    const eligible = !element.ref && element.role === "StaticText" && element.name && String(element.name).length <= 120;
    const previousEligible = previous && !previous.ref && previous.role === "StaticText" && previous.name && String(previous.name).length <= 220;
    if (
      eligible && previousEligible &&
      element.frameId === previous.frameId &&
      element.axParentId && element.axParentId === previous.axParentId &&
      Number(element.axOrder) === Number(previous.axOrder) + 1 &&
      (previous.coalescedInlineCount || 1) < 4
    ) {
      const combined = `${previous.name} ${element.name}`.replace(/\s+/gu, " ").trim();
      // Merge only if the complete original text fits. The old unconditional
      // 320-character slice silently removed the tail of some inline text.
      if (combined.length <= 320) {
        previous.name = combined;
        previous.coalescedInlineCount = (previous.coalescedInlineCount || 1) + 1;
        if(element.axOrder===undefined)delete previous.axOrder;else previous.axOrder=element.axOrder;
        continue;
      }
    }
    output.push({ ...element });
  }
  return output;
}

// Remove only a provable duplicate of an already emitted native label.
// Equal strings in unrelated rows/paragraphs are distinct observations.
function representedStaticText(node: CdpAxNode, index: CdpAxIndex, emittedLabels: Map<string, string>, rawName: string): boolean {
  if (node.role?.value !== "StaticText" || !rawName || (node.value?.value != null && node.value.value !== "")) return false;
  if ((node.properties || []).some(property => (property.value?.value != null && property.value.value !== false &&
      ["focusable", "focused", "checked", "pressed", "selected", "expanded", "required", "disabled", "editable", "protected"].includes(property.name || ""))))
    return false;
  const normalized = rawName.replace(/\s+/gu, " ").trim();
  let child = node;
  const seen = new Set<string>();
  for (let depth = 0; depth < 8; depth++) {
    const childId = child.nodeId;
    if (!childId || seen.has(childId)) return false;
    seen.add(childId);
    const parentId = index.parentById.get(childId);
    const parent = parentId ? index.byId.get(parentId) : undefined;
    if (!parentId || !parent || !parent.childIds?.includes(childId) ||
        (child.parentId != null && child.parentId !== parentId)) return false;
    const represented = emittedLabels.get(parentId);
    if (represented != null) return represented === normalized;
    const role = String(parent.role?.value || "").toLowerCase();
    // Do not cross another meaningful semantic region, field or control.
    // Only neutral native wrappers may connect a label to its owner.
    if (!["generic", "none", "presentation"].includes(role) &&
        !(parent.ignored && !role)) return false;
    child = parent;
  }
  return false;
}

function dedupeReadableSnapshotElements<T extends ReadableSnapshotElement & { identity?: string }>(elements: T[]): T[] {
  const seen = new Set<string>();
  return elements.filter((element) => {
    if (element.ref || !element.identity) return true;
    // A repeated native node may appear twice in a malformed AX response,
    // but a distinct node with the same label is not a duplicate.
    if (seen.has(element.identity)) return false;
    seen.add(element.identity);
    return true;
  });
}

function normalizeSnapshotRoles(roles: unknown): Set<string> | null {
  if (!Array.isArray(roles) || roles.length === 0) return null;
  return new Set(
    roles
      .map((role) => String(role || "").trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 50),
  );
}

type ViewportBounds = { x: number; y: number; width: number; height: number };
type PageBounds = { left: number; top: number; right: number; bottom: number };
async function frameViewport(tabId: number, frame: CdpFrameContext): Promise<ViewportBounds | null> {
  const metrics = await send(tabId, "Page.getLayoutMetrics", {}, frame.sessionId);
  const viewport = checkedCdpViewportMetrics(metrics);
  // DOM.getBoxModel quads use viewport CSS coordinates, not document offsets.
  return viewport ? { ...viewport, x: 0, y: 0 } : null;
}

async function backendNodeBounds(tabId: number, frame: Pick<CdpFrameContext, "sessionId"> & Partial<Pick<CdpFrameContext, "id">>, backendNodeId: number | null | undefined): Promise<PageBounds | null> {
  if (!Number.isInteger(backendNodeId)) return null;
  try {
    const result = await send(tabId, "DOM.getBoxModel", { backendNodeId }, frame.sessionId);
    const quad = checkedCdpBoxQuad(result);
    if (!quad) return null;
    const xs = [quad[0], quad[2], quad[4], quad[6]].map(Number);
    const ys = [quad[1], quad[3], quad[5], quad[7]].map(Number);
    if (![...xs, ...ys].every(Number.isFinite)) return null;
    return {
      left: Math.min(...xs),
      top: Math.min(...ys),
      right: Math.max(...xs),
      bottom: Math.max(...ys),
    };
  } catch {
    return null;
  }
}

async function elementViewportRect(tabId: number, sessionId: string | null, backendNodeId: number) {
  if (!Number.isInteger(backendNodeId)) return null;
  let objectId = null;
  try {
    const resolved = await send(tabId, "DOM.resolveNode", { backendNodeId }, sessionId);
    objectId = cdpResolvedObjectId(resolved);
    if (!objectId) return null;
    const evaluated = await send(tabId, "Runtime.callFunctionOn", {
      objectId,
      functionDeclaration: `function() {
        const __equinoxFrameRect = true;
        if (typeof this.getBoundingClientRect !== 'function') return null;
        const rect = this.getBoundingClientRect();
        const width = Number(rect.width);
        const height = Number(rect.height);
        if (![rect.left, rect.top, rect.right, rect.bottom, width, height].every(Number.isFinite)) return null;
        return {
          left: Number(rect.left), top: Number(rect.top), right: Number(rect.right), bottom: Number(rect.bottom),
          width, height, clientLeft: Number(this.clientLeft || 0), clientTop: Number(this.clientTop || 0),
          offsetWidth: Number(this.offsetWidth || width || 1), offsetHeight: Number(this.offsetHeight || height || 1),
        };
      }`,
      returnByValue: true,
      silent: true,
    }, sessionId);
    return checkedCdpElementRect(evaluated);
  } catch {
    return null;
  } finally {
    if (objectId) await send(tabId, "Runtime.releaseObject", { objectId }, sessionId).catch(() => {});
  }
}

async function frameOwnerViewportTransform(tabId: number, childFrame: CdpFrameContext, parentFrame: CdpFrameContext) {
  try {
    await send(tabId, "DOM.enable", {}, parentFrame.sessionId);
    const owner = await send(tabId, "DOM.getFrameOwner", { frameId: childFrame.id }, parentFrame.sessionId);
    const backendNodeId = checkedCdpFrameOwnerId(owner);
    if (backendNodeId === null) return null;
    const rect = await elementViewportRect(tabId, parentFrame.sessionId, backendNodeId);
    if (!rect) return null;
    const scaleX = rect.offsetWidth > 0 ? rect.width / rect.offsetWidth : 1;
    const scaleY = rect.offsetHeight > 0 ? rect.height / rect.offsetHeight : 1;
    return {
      x: rect.left + rect.clientLeft * scaleX,
      y: rect.top + rect.clientTop * scaleY,
      scaleX: Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1,
      scaleY: Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1,
    };
  } catch {
    return null;
  }
}

async function rootPageBoundsForTarget(tabId: number, target: { sessionId?: string | null; backendNodeId: number; frameId: string }, frameContexts: CdpFrameContext[] | null = null): Promise<PageBounds | null> {
  const local = await elementViewportRect(tabId, target.sessionId || null, target.backendNodeId);
  if (!local) return null;
  let bounds = { left: local.left, top: local.top, right: local.right, bottom: local.bottom };
  const frames = frameContexts || await collectFrameContexts(tabId);
  let frame = frames.find((item) => (
    item.id === target.frameId && (item.sessionId || null) === (target.sessionId || null)
  )) || frames.find((item) => item.id === target.frameId);
  const seen = new Set();
  while (frame?.parentId) {
    if (seen.has(frame.id)) return null;
    seen.add(frame.id);
    const parentId = frame.parentId;
    const parent = frames.find((item) => item.id === parentId);
    if (!parent) return null;
    const transform = await frameOwnerViewportTransform(tabId, frame, parent);
    if (!transform) return null;
    bounds = {
      left: transform.x + bounds.left * transform.scaleX,
      top: transform.y + bounds.top * transform.scaleY,
      right: transform.x + bounds.right * transform.scaleX,
      bottom: transform.y + bounds.bottom * transform.scaleY,
    };
    frame = parent;
  }
  const scroll = await send(tabId, "Runtime.evaluate", {
    expression: "({x:Number(window.scrollX||0),y:Number(window.scrollY||0)})",
    returnByValue: true,
    silent: true,
  }).catch(() => null);
  const scrollValue = cdpObject(scroll?.result?.value) || {};
  const scrollX = Number(scrollValue.x) || 0;
  const scrollY = Number(scrollValue.y) || 0;
  return {
    left: bounds.left + scrollX,
    top: bounds.top + scrollY,
    right: bounds.right + scrollX,
    bottom: bounds.bottom + scrollY,
  };
}

function boundsIntersectViewport(bounds: PageBounds | null, viewport: ViewportBounds | null): boolean {
  if (!bounds || !viewport) return false;
  return !(
    bounds.right <= viewport.x ||
    bounds.left >= viewport.x + viewport.width ||
    bounds.bottom <= viewport.y ||
    bounds.top >= viewport.y + viewport.height
  );
}

function rememberSnapshotState(tabId: number, state: SnapshotHistoryEntry): void {
  if (!Number.isInteger(tabId) || !state?.id) return;
  const history = snapshotHistories.get(tabId) || [];
  history.push(state);
  if (history.length > MAX_SNAPSHOT_HISTORY) history.splice(0, history.length - MAX_SNAPSHOT_HISTORY);
  snapshotHistories.set(tabId, history);
}

function snapshotStateById(tabId: number, snapshotId: string): SnapshotHistoryEntry | null {
  const history = snapshotHistories.get(tabId) || [];
  return history.find((item) => item.id === snapshotId) || null;
}

function normalizedIdentityText(value: unknown, maxChars: number = 160): string {
  return String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase()
    .slice(0, Math.max(1, maxChars));
}

function usefulSemanticContextText(value: unknown, targetName: unknown = ""): string | null {
  const text = normalizedIdentityText(value, 96);
  if (!text || text === normalizedIdentityText(targetName, 96)) return null;
  if (/^[\d\s.,:%+()\/-]{1,24}$/u.test(text)) return null;
  if (/^\d+\s*(?:s|m|h|d|w|mo|y|sec|secs|min|mins|hr|hrs|day|days|week|weeks|month|months|year|years)$/iu.test(text)) return null;
  return text;
}

function usefulSemanticContextDisplayText(value: unknown, targetName: unknown = ""): string | null {
  const display = String(value ?? "").replace(/\s+/gu, " ").trim().slice(0, 96);
  return usefulSemanticContextText(display, targetName) ? display : null;
}

function buildAxTreeIndex(nodes: readonly CdpAxNode[] | null | undefined): CdpAxIndex {
  const byId = new Map<string, CdpAxNode>();
  const parentById = new Map<string, string>();
  for (const node of nodes || []) {
    if (node?.nodeId == null) continue;
    byId.set(String(node.nodeId), node);
    if (node.parentId != null) parentById.set(String(node.nodeId), String(node.parentId));
  }
  for (const node of nodes || []) {
    if (node?.nodeId == null || !Array.isArray(node.childIds)) continue;
    const parentId = String(node.nodeId);
    for (const childId of node.childIds) {
      const key = String(childId);
      if (!parentById.has(key)) parentById.set(key, parentId);
    }
  }
  return { byId, parentById };
}

function boundedSemanticContainerSummary(container: CdpAxNode | null, index: CdpAxIndex, targetNode: CdpAxNode | null, { maxParts = 6, maxChars = 320 }: {maxParts?: number;maxChars?: number} = {}): string {
  const parts = [];
  const seen = new Set();
  const targetId = targetNode?.nodeId == null ? null : String(targetNode.nodeId);
  const targetName = targetNode?.name?.value || "";
  const queue = [...(container?.childIds || [])].map(String);
  const visited = new Set();
  while (queue.length > 0 && parts.length < maxParts && visited.size < 80) {
    const nodeId = queue.shift();
    if (nodeId === undefined || visited.has(nodeId)) continue;
    visited.add(nodeId);
    const node = index.byId.get(nodeId);
    if (!node) continue;
    if (nodeId !== targetId) {
      const role = normalizedIdentityText(node?.role?.value, 40);
      const name = usefulSemanticContextDisplayText(node?.name?.value, targetName);
      if (name && SEMANTIC_CONTEXT_TEXT_ROLES.has(role) && !seen.has(name)) {
        seen.add(name);
        parts.push(name);
      }
    }
    for (const childId of node.childIds || []) queue.push(String(childId));
  }
  if (parts.length === 0) {
    const ownName = normalizedIdentityText(container?.name?.value, 200);
    if (ownName) parts.push(ownName);
  }
  return parts.join(" | ").slice(0, maxChars);
}

function semanticContainerIdentity(node: CdpAxNode | null, index: CdpAxIndex): string | null {
  if (node?.nodeId == null) return null;
  let currentId = index.parentById.get(String(node.nodeId)) || null;
  let depth = 0;
  while (currentId && depth < 10) {
    const ancestor = index.byId.get(currentId);
    if (!ancestor) break;
    const role = normalizedIdentityText(ancestor?.role?.value, 40);
    if (SEMANTIC_CONTAINER_ROLES.has(role)) {
      const summary = boundedSemanticContainerSummary(ancestor, index, node);
      if (summary) return `${role}:${normalizedIdentityText(summary, 320)}`;
    }
    currentId = index.parentById.get(currentId) || null;
    depth += 1;
  }
  return null;
}

function semanticInteractiveIdentity(frame: CdpFrameContext, node: CdpAxNode | null, index: CdpAxIndex, nameOverride: unknown = null): string | null {
  const container = semanticContainerIdentity(node, index);
  if (!container) return null;
  const role = normalizedIdentityText(node?.role?.value, 40);
  const name = normalizedIdentityText(nameOverride ?? node?.name?.value, 160);
  if (!role || !name) return null;
  return `semantic:${frame.sessionId || "root"}:${frame.id}:${container}:${role}:${name}`;
}

function refRegistryForGeneration(tabId: number, generation: number) {
  let registry = refRegistries.get(tabId);
  if (!registry || registry.documentGeneration !== generation) {
    registry = {
      documentGeneration: generation,
      nextRefIndex: 1,
      nextContainerRefIndex: 1,
      byIdentity: new Map(),
      byContainerIdentity: new Map(),
    };
    refRegistries.set(tabId, registry);
  }
  if (!Number.isInteger(registry.nextContainerRefIndex)) registry.nextContainerRefIndex = 1;
  if (!(registry.byContainerIdentity instanceof Map)) registry.byContainerIdentity = new Map();
  return registry;
}

function stableRefForIdentity(tabId: number, generation: number, identity: string): string {
  const registry = refRegistryForGeneration(tabId, generation);
  const existing = registry.byIdentity.get(identity);
  if (existing) return existing;
  const ref = `@e${registry.nextRefIndex++}`;
  registry.byIdentity.set(identity, ref);
  while (registry.byIdentity.size > MAX_REF_REGISTRY_ENTRIES) {
    const oldest = registry.byIdentity.keys().next().value;
    if (oldest == null) break;
    registry.byIdentity.delete(oldest);
  }
  return ref;
}

function stableContainerRefForIdentity(tabId: number, generation: number, identity: string): string {
  const registry = refRegistryForGeneration(tabId, generation);
  const existing = registry.byContainerIdentity.get(identity);
  if (existing) return existing;
  const ref = `@c${registry.nextContainerRefIndex++}`;
  registry.byContainerIdentity.set(identity, ref);
  while (registry.byContainerIdentity.size > MAX_REF_REGISTRY_ENTRIES) {
    const oldest = registry.byContainerIdentity.keys().next().value;
    if (oldest == null) break;
    registry.byContainerIdentity.delete(oldest);
  }
  return ref;
}

function publicSnapshotElement(element: ReadableSnapshotElement & { identity?: string; backendNodeId?: number | null }) {
  const {
    backendNodeId: _backendNodeId,
    identity: _identity,
    axParentId: _axParentId,
    axOrder: _axOrder,
    ...publicElement
  } = element;
  return publicElement;
}

function snapshotElementSignature(element: ReadableSnapshotElement): string {
  const { ref: _ref, ...comparable } = publicSnapshotElement(element);
  return JSON.stringify(comparable);
}

function snapshotFilterSignature(filters: Record<string, unknown> | null | undefined): string {
  return JSON.stringify({
    mode: filters?.mode || "balanced",
    scope: filters?.scope || "document",
    maxNodes: Number(filters?.maxNodes) || MAX_SNAPSHOT_ELEMENTS,
    rootRef: filters?.rootRef || null,
    roles: Array.isArray(filters?.roles) ? [...filters.roles].sort() : null,
    query: filters?.query || null,
    mainFrameOnly: Boolean(filters?.mainFrameOnly),
    excludeAuxiliaryFrames: Boolean(filters?.excludeAuxiliaryFrames),
    activeLayerOnly: Boolean(filters?.activeLayerOnly),
    frameId: filters?.frameId || null,
    pruneUnnamedRefs: Boolean(filters?.pruneUnnamedRefs),
    sensitiveText: filters?.sensitiveText === "redact" ? "redact" : "allow",
  });
}

type PublicSnapshotElement = ReturnType<typeof publicSnapshotElement>;
type SnapshotDeltaFields = {
  version: number;
  baseSnapshotId: string | null;
  snapshotId: string;
  fullReplacement: boolean;
  added: PublicSnapshotElement[];
  removed: Array<PublicSnapshotElement & { previousRef: string | null; ref: null }>;
  changed: Array<{ ref: string | null; before: PublicSnapshotElement; after: PublicSnapshotElement }>;
  retainedRefs: string[];
  retainedCount: number;
  retentionRatio: number;
};
type SnapshotDeltaReset = SnapshotDeltaFields & {
  deltaMode: "reset";
  reset: true;
  reason: string;
  baseDocumentGeneration?: number;
  documentGeneration?: number;
  baseRefCount?: number;
  currentRefCount?: number;
  comparableRefCount?: number;
};
type SnapshotDeltaIncremental = SnapshotDeltaFields & {
  deltaMode: "incremental";
  reset: false;
  reason?: never;
};
type SnapshotDeltaResult = SnapshotDeltaReset | SnapshotDeltaIncremental;

function buildSnapshotDelta(base: SnapshotHistoryEntry, currentElements: SnapshotHistoryElement[], snapshotId: string, currentDocumentGeneration: number): SnapshotDeltaResult {
  const baseElements = Array.isArray(base?.elements) ? base.elements : [];
  const resetDelta = (reason: string, details: Record<string, number> = {}): SnapshotDeltaReset => ({
    version: DELTA_SNAPSHOT_VERSION,
    baseSnapshotId: base?.id || null,
    snapshotId,
    deltaMode: "reset",
    reset: true,
    reason,
    fullReplacement: true,
    added: [],
    removed: [],
    changed: [],
    retainedRefs: [],
    retainedCount: 0,
    retentionRatio: 0,
    ...details,
  });
  if (Number.isInteger(base?.documentGeneration) && base.documentGeneration !== currentDocumentGeneration) {
    return resetDelta("document_generation_changed", {
      baseDocumentGeneration: base.documentGeneration,
      documentGeneration: currentDocumentGeneration,
    });
  }
  const baseByIdentity = new Map(baseElements.map((element) => [element.identity, element]));
  const currentByIdentity = new Map(currentElements.map((element) => [element.identity, element]));
  const added = [];
  const removed = [];
  const changed = [];
  const retainedRefs = [];

  for (const current of currentElements) {
    const previous = baseByIdentity.get(current.identity);
    if (!previous) {
      added.push(publicSnapshotElement(current));
      continue;
    }
    if (current.ref) retainedRefs.push(current.ref);
    if (snapshotElementSignature(previous) !== snapshotElementSignature(current)) {
      changed.push({
        ref: current.ref || null,
        before: publicSnapshotElement(previous),
        after: publicSnapshotElement(current),
      });
    }
  }

  for (const previous of baseElements) {
    if (currentByIdentity.has(previous.identity)) continue;
    const publicPrevious = publicSnapshotElement(previous);
    removed.push({
      ...publicPrevious,
      previousRef: publicPrevious.ref || null,
      ref: null,
    });
  }

  const baseRefCount = baseElements.filter((element) => Boolean(element.ref)).length;
  const currentRefCount = currentElements.filter((element) => Boolean(element.ref)).length;
  const comparableRefCount = Math.min(baseRefCount, currentRefCount);
  const retentionRatio = comparableRefCount > 0 ? retainedRefs.length / comparableRefCount : 1;
  if (comparableRefCount > 0 && (retainedRefs.length === 0 || (comparableRefCount >= 8 && retentionRatio < 0.1))) {
    return resetDelta("low_ref_retention", {
      baseRefCount,
      currentRefCount,
      comparableRefCount,
      retentionRatio,
    });
  }
  return {
    version: DELTA_SNAPSHOT_VERSION,
    baseSnapshotId: base.id,
    snapshotId,
    deltaMode: "incremental",
    reset: false,
    fullReplacement: false,
    added,
    removed,
    changed,
    retainedRefs,
    retainedCount: retainedRefs.length,
    retentionRatio,
  };
}

async function semanticProjectionState(tabId: number, { query = "", roles = null, minNodes = 1 }: { query?: string; roles?: string[] | null; minNodes?: number } = {}) {
  const queryNeedle = String(query || "").trim().toLowerCase();
  const roleFilter = Array.isArray(roles) && roles.length
    ? new Set(roles.map((role) => String(role).trim().toLowerCase()).filter(Boolean))
    : null;
  const minimum = Math.max(1, Math.min(Math.floor(Number(minNodes) || 1), MAX_SNAPSHOT_ELEMENTS));
  const observation = await collectFrameObservation(tabId);
  const { frames } = observation;
  const semanticRows = [];
  for (const frame of frames) {
    let tree;
    try {
      tree = await frameAccessibilityTree(tabId, frame);
    } catch {
      assertFrameObservationCurrent(tabId, observation);
      continue;
    }
    assertFrameObservationCurrent(tabId, observation);
    for (const node of tree?.nodes || []) {
      if (!node || node.ignored) continue;
      const role = String(node?.role?.value || "");
      const name = String(node?.name?.value || "");
      const value = node?.value?.value == null ? "" : String(node.value.value);
      const meaningful = INTERACTIVE_ROLES.has(role) || (READABLE_ROLES.has(role) && Boolean(name));
      if (!meaningful) continue;
      if (roleFilter && !roleFilter.has(role.toLowerCase())) continue;
      if (queryNeedle && ![role, name, value].some((part) => part.toLowerCase().includes(queryNeedle))) continue;
      semanticRows.push(`${frame.id}|${role}|${name}|${value}`);
      if (semanticRows.length >= MAX_SNAPSHOT_ELEMENTS) break;
    }
    if (semanticRows.length >= MAX_SNAPSHOT_ELEMENTS) break;
  }
  assertFrameObservationCurrent(tabId, observation);
  return {
    nodeCount: semanticRows.length,
    minNodes: minimum,
    matched: semanticRows.length >= minimum,
    signature: JSON.stringify(semanticRows),
  };
}

function mutationTrackerExpression() {
  return `(() => {
    const key = '__equinox_browser_mutation_tracker__';
    const ignoredHostIds = [
      ${JSON.stringify(AGENT_CURSOR_HOST_ID)},
      ${JSON.stringify(SCREENSHOT_ANNOTATION_HOST_ID)},
    ];
    if (!window[key]) {
      const state = { count: 0 };
      const isIgnoredNode = (node) => {
        if (!node) return false;
        const element = node.nodeType === 1 ? node : node.parentElement;
        if (!element) return false;
        return ignoredHostIds.some((hostId) => (
          element.id === hostId || Boolean(element.closest?.('#' + hostId))
        ));
      };
      const observer = new MutationObserver((records) => {
        const meaningful = records.some((record) => {
          if (isIgnoredNode(record.target)) return false;
          if (record.type === 'childList') {
            const changed = [...record.addedNodes, ...record.removedNodes];
            if (changed.length > 0 && changed.every((node) => isIgnoredNode(node))) return false;
          }
          return true;
        });
        if (meaningful) state.count += 1;
      });
      observer.observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      Object.defineProperty(window, key, { value: state, configurable: true });
    }
    return Number(window[key].count) || 0;
  })()`;
}

async function domMutationCounter(tabId: number) {
  const evaluated = await send(tabId, "Runtime.evaluate", {
    expression: mutationTrackerExpression(),
    returnByValue: true,
  });
  const value = Number(evaluated?.result?.value);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

async function inspectLiveRef(tabId: number, ref: string) {
  const target = lookupRef(tabId, ref);
  let objectId = null;
  try {
    const resolved = await send(tabId, "DOM.resolveNode", { backendNodeId: target.backendNodeId }, target.sessionId);
    objectId = cdpResolvedObjectId(resolved);
    if (!objectId) return { exists: false, visible: false, enabled: false };
    const evaluated = await send(tabId, "Runtime.callFunctionOn", {
      objectId,
      functionDeclaration: `function() {
        const exists = this.isConnected !== false;
        if (!exists) return { exists: false, visible: false, enabled: false };
        const style = globalThis.getComputedStyle ? getComputedStyle(this) : null;
        const rect = typeof this.getBoundingClientRect === 'function' ? this.getBoundingClientRect() : null;
        const hasBox = !rect || (Number(rect.width) > 0 && Number(rect.height) > 0);
        const visible = Boolean(
          hasBox &&
          (!style || (style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse' && Number(style.opacity || 1) > 0))
        );
        const disabled = Boolean(this.disabled) || this.getAttribute?.('aria-disabled') === 'true';
        return { exists: true, visible, enabled: !disabled };
      }`,
      returnByValue: true,
    }, target.sessionId);
    const value = cdpObject(evaluated?.result?.value) || {};
    return {
      exists: Boolean(value.exists),
      visible: Boolean(value.visible),
      enabled: Boolean(value.enabled),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/No node|Could not find node|Node with given id|Cannot find context|object.*not found/i.test(message)) {
      return { exists: false, visible: false, enabled: false };
    }
    throw error;
  } finally {
    if (objectId) await send(tabId, "Runtime.releaseObject", { objectId }, target.sessionId).catch(() => {});
  }
}

function publicFrameContext(frame: CdpFrameContext, mainFrameId: string | null): Record<string, unknown> {
  return {
    id: frame.id,
    parentId: frame.parentId,
    name: frame.name,
    url: redactTabUrl(frame.url),
    securityOrigin: frame.securityOrigin,
    mimeType: frame.mimeType,
    kind: frame.id === mainFrameId ? "main" : "iframe",
    process: frame.isOopif ? "oopif" : "same-process",
    sessionScope: frame.sessionId ? "child" : "root",
  };
}

function formatSnapshotLine(element: ReadableSnapshotElement & {disabled?: boolean;checked?: boolean;selected?: boolean;pressed?: boolean}): string {
  const parts = [];
  if (element.ref) parts.push(element.ref);
  parts.push(element.role || "unknown");
  if (element.name) parts.push(JSON.stringify(element.name));
  if (element.value != null && element.value !== "") parts.push(`value=${JSON.stringify(String(element.value))}`);
  if (element.disabled === true) parts.push("[disabled]");
  if (element.checked != null) parts.push(`[checked=${element.checked}]`);
  if (element.selected != null) parts.push(`[selected=${element.selected}]`);
  if (element.pressed != null) parts.push(`[pressed=${element.pressed}]`);
  if (element.frameId) parts.push(`[frame=${element.frameId}]`);
  return parts.join(" ");
}

function pageKindFromFrames(basePolicy: BrowserPagePolicy | null, frames: CdpFrameContext[] | null): string {
  const frameList = Array.isArray(frames) ? frames : [];
  if (
    frameList.some((frame) => frame?.mimeType === "application/pdf") ||
    frameList.some((frame) => String(frame?.url || "").startsWith(`chrome-extension://${CHROME_PDF_VIEWER_EXTENSION_ID}/`))
  ) {
    return "chrome-pdf-viewer";
  }
  if (frameList.some((frame) => String(frame?.url || "").startsWith("chrome-error://"))) {
    return "browser-owned-error";
  }
  return basePolicy?.kind || "unknown";
}

async function browserPdfData({ tabId }: { tabId?: number } = {}) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("PDF viewer requires a valid Chrome tab ID.");
  const policy = classifyBrowserPage(tab);
  if (!policy.debuggerSupported) throw new Error("PDF data is unavailable on this browser-owned page.");
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  try {
    const frames = await collectFrameContexts(tab.id);
    const pageKind = pageKindFromFrames(policy, frames);
    if (pageKind !== "chrome-pdf-viewer") throw new Error("The selected tab is not a Chrome PDF Viewer document.");
    const viewerFrame = frames.find((frame) => (
      frame?.sessionId &&
      String(frame?.url || "").startsWith(`chrome-extension://${CHROME_PDF_VIEWER_EXTENSION_ID}/`)
    ));
    if (!viewerFrame) throw new Error("Chrome PDF Viewer frame is unavailable.");
    const evaluated = await send(tab.id, "Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const maxBytes = ${MAX_PDF_DOCUMENT_BYTES};
        const viewer = globalThis.viewer || document.getElementById('viewer') || document.querySelector('pdf-viewer');
        const controller = viewer && (viewer.pluginController_ || viewer.pluginController);
        if (!controller || typeof controller.getSaveDataBlock !== 'function') {
          return { unavailable: true, reason: 'plugin_controller_unavailable' };
        }
        const chunks = [];
        let totalFileSize = null;
        let offset = 0;
        let requests = 0;
        while (totalFileSize === null || offset < totalFileSize) {
          if (++requests > 8) return { unavailable: true, reason: 'pdf_block_limit_exceeded' };
          const blockSize = totalFileSize === null ? 0 : Math.min(totalFileSize - offset, 4 * 1024 * 1024);
          const result = await controller.getSaveDataBlock('ORIGINAL', offset, blockSize);
          const reportedTotal = Number(result && result.totalFileSize);
          if (!Number.isInteger(reportedTotal) || reportedTotal < 5) {
            return { unavailable: true, reason: 'pdf_total_size_invalid' };
          }
          if (reportedTotal > maxBytes) return { tooLarge: true, byteLength: reportedTotal };
          if (totalFileSize === null) totalFileSize = reportedTotal;
          else if (reportedTotal !== totalFileSize) return { unavailable: true, reason: 'pdf_total_size_changed' };
          const block = result && result.dataToSave;
          let bytes = null;
          if (block instanceof ArrayBuffer) bytes = new Uint8Array(block);
          else if (ArrayBuffer.isView(block)) bytes = new Uint8Array(block.buffer, block.byteOffset, block.byteLength);
          if (!bytes || bytes.byteLength === 0 || offset + bytes.byteLength > totalFileSize) {
            return { unavailable: true, reason: 'pdf_bytes_unavailable' };
          }
          chunks.push(bytes);
          offset += bytes.byteLength;
        }
        if (offset !== totalFileSize) return { unavailable: true, reason: 'pdf_size_mismatch' };
        const bytes = new Uint8Array(totalFileSize);
        let writeOffset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, writeOffset);
          writeOffset += chunk.byteLength;
        }
        // Chrome 140+ can encode bytes directly, avoiding a large intermediate
        // binary string. Keep the existing path for Chrome 125–139.
        if (typeof bytes.toBase64 === 'function') {
          return { byteLength: bytes.byteLength, blockCount: requests, data: bytes.toBase64() };
        }
        let binary = '';
        const encodeChunkSize = 0x8000;
        for (let index = 0; index < bytes.byteLength; index += encodeChunkSize) {
          binary += String.fromCharCode(...bytes.subarray(index, Math.min(bytes.byteLength, index + encodeChunkSize)));
        }
        return { byteLength: bytes.byteLength, blockCount: requests, data: btoa(binary) };
      })()`,
    }, viewerFrame.sessionId);
    const value = cdpObject(evaluated?.result?.value);
    if (value?.tooLarge) {
      throw new Error(`PDF exceeds the ${MAX_PDF_DOCUMENT_BYTES / 1024 / 1024} MB readable-content limit.`);
    }
    if (value?.unavailable || typeof value?.byteLength !== "number" || !Number.isSafeInteger(value.byteLength) || typeof value?.data !== "string") {
      throw new Error(`Chrome PDF Viewer did not expose readable document bytes${value?.reason ? `: ${value.reason}` : "."}`);
    }
    if (value.byteLength < 5 || value.byteLength > MAX_PDF_DOCUMENT_BYTES) {
      throw new Error(`PDF exceeds the ${MAX_PDF_DOCUMENT_BYTES / 1024 / 1024} MB readable-content limit.`);
    }
    return {
      pdfContentVersion: PDF_CONTENT_VERSION,
      tabId: tab.id,
      byteLength: value.byteLength,
      source: "chrome_pdf_viewer_save_data",
      data: value.data,
    };
  } finally {
    scheduleDetach(tab.id);
  }
}

function normalizeSnapshotOutput(output: unknown): string {
  const value = String(output || "both").toLowerCase();
  if (!new Set(["compact", "structured", "text", "both"]).has(value)) {
    throw new Error(`Unsupported snapshot output mode: ${value}`);
  }
  return value;
}

type SnapshotProjectionResponse = {
  tab: WorkerTab;
  snapshotVersion: number;
  deltaVersion?: number | undefined;
  restricted: boolean;
  pageKind: string;
  debuggerSupported: boolean;
  reason?: string | null;
  snapshot?: { id: string; documentGeneration?: number };
  refCount?: number | undefined;
  containerRefCount?: number | undefined;
  privacy?: Record<string, unknown>;
  elementCount?: number | undefined;
  returnedElementCount?: number | undefined;
  truncated?: boolean;
  unavailableFrames?: { ids: string[]; count: number };
  deltaOnly?: boolean;
  currentSnapshotId?: string | null | undefined;
  refContextValid?: boolean;
  freshSnapshotRequired?: boolean;
  refContextReason?: string;
  currentDocumentGeneration?: number | undefined;
  text?: string;
  frames?: Record<string, unknown>[];
  delta?: SnapshotDeltaResult | null;
  elements?: ReadableSnapshotElement[];
};
function projectSnapshotOutput(response: SnapshotProjectionResponse, output: unknown):SnapshotProjectionResponse & {outputMode:string} {
  const mode = normalizeSnapshotOutput(output);
  if (mode === "both") return { ...response, outputMode: mode };
  const common = {
    tab: response.tab,
    snapshotVersion: response.snapshotVersion,
    deltaVersion: response.deltaVersion,
    restricted: response.restricted,
    pageKind: response.pageKind,
    debuggerSupported: response.debuggerSupported,
    ...(response.reason ? { reason: response.reason } : {}),
    ...(response.snapshot ? { snapshot: response.snapshot } : {}),
    ...(Number.isInteger(response.refCount) ? { refCount: response.refCount } : {}),
    ...(Number.isInteger(response.containerRefCount) ? { containerRefCount: response.containerRefCount } : {}),
    ...(response.privacy ? { privacy: response.privacy } : {}),
    ...(Number.isInteger(response.elementCount) ? { elementCount: response.elementCount } : {}),
    ...(Number.isInteger(response.returnedElementCount) ? { returnedElementCount: response.returnedElementCount } : {}),
    ...(typeof response.truncated === "boolean" ? { truncated: response.truncated } : {}),
    ...(response.unavailableFrames ? { unavailableFrames: response.unavailableFrames } : {}),
    ...(typeof response.deltaOnly === "boolean" ? { deltaOnly: response.deltaOnly } : {}),
    ...(Object.hasOwn(response, "currentSnapshotId") ? { currentSnapshotId: response.currentSnapshotId } : {}),
    ...(typeof response.refContextValid === "boolean" ? { refContextValid: response.refContextValid } : {}),
    ...(typeof response.freshSnapshotRequired === "boolean" ? { freshSnapshotRequired: response.freshSnapshotRequired } : {}),
    ...(response.refContextReason ? { refContextReason: response.refContextReason } : {}),
    ...(Number.isInteger(response.currentDocumentGeneration) ? { currentDocumentGeneration: response.currentDocumentGeneration } : {}),
    outputMode: mode,
  };
  if (mode === "compact") {
    if (response.deltaOnly && response.delta) return { ...common, delta: response.delta };
    return { ...common, text: response.text || "" };
  }
  if (mode === "text") {
    return {
      tab: response.tab,
      snapshotVersion: response.snapshotVersion,
      restricted: response.restricted,
      pageKind: response.pageKind,
      debuggerSupported: response.debuggerSupported,
      ...(response.reason ? { reason: response.reason } : {}),
      ...(response.snapshot ? { snapshot: response.snapshot } : {}),
      ...(response.privacy ? { privacy: response.privacy } : {}),
      ...(response.unavailableFrames ? { unavailableFrames: response.unavailableFrames, truncated: true } : {}),
      ...(Number.isInteger(response.containerRefCount) ? { containerRefCount: response.containerRefCount } : {}),
      outputMode: mode,
      text: response.text || "",
    };
  }
  return {
    ...common,
    frames: response.frames || [],
    delta: response.delta ?? null,
    elements: response.elements || [],
  };
}

function restrictedSnapshot(tab: WorkerTab, policy: Pick<BrowserPagePolicy, "kind" | "reason">, output: unknown = "both") {
  const response = {
    tab: { id: tab.id, windowId: tab.windowId, title: tab.title, url: redactTabUrl(tab.url), active: tab.active },
    restricted: true,
    snapshotVersion: SNAPSHOT_VERSION,
    deltaVersion: DELTA_SNAPSHOT_VERSION,
    pageKind: policy?.kind || "unknown",
    debuggerSupported: false,
    reason: policy?.reason || "restricted",
    text: restrictedPageMessage(policy),
    frames: [],
    refCount: 0,
    elementCount: 0,
    elements: [],
  };
  return projectSnapshotOutput(response, output);
}

type BrowserSnapshotOptions = {
  tabId?: number | undefined;
  includeReadable?: boolean;
  mode?: unknown;
  scope?: unknown;
  maxNodes?: number;
  rootRef?: string | null;
  roles?: unknown;
  query?: string | null;
  mainFrameOnly?: boolean;
  excludeAuxiliaryFrames?: boolean;
  activeLayerOnly?: boolean;
  frameId?: string | null;
  pruneUnnamedRefs?: boolean;
  sensitiveText?: string;
  sinceSnapshotId?: string | null;
  output?: string;
  knownLocator?: unknown; // private exact-match proof for Local click_known
};
async function browserSnapshot({
  tabId,
  includeReadable = true,
  mode,
  scope = "document",
  maxNodes = MAX_SNAPSHOT_ELEMENTS,
  rootRef,
  roles,
  query,
  mainFrameOnly = false,
  excludeAuxiliaryFrames = false,
  activeLayerOnly = false,
  frameId,
  pruneUnnamedRefs = false,
  sensitiveText = "allow",
  sinceSnapshotId,
  output = "both",
  knownLocator,
}: BrowserSnapshotOptions = {}) {
  const snapshotMode = normalizeSnapshotMode(mode, includeReadable);
  const snapshotScope = normalizeSnapshotScope(scope);
  const snapshotOutput = normalizeSnapshotOutput(output);
  const sensitiveTextMode = String(sensitiveText || "allow").toLowerCase();
  if (!new Set(["allow", "redact"]).has(sensitiveTextMode)) {
    throw new Error("sensitiveText must be allow or redact.");
  }
  const privacyRedactionEnabled = sensitiveTextMode === "redact";
  const requestedMaxNodes = Math.max(1, Math.min(
    Number.isFinite(Number(maxNodes)) ? Math.floor(Number(maxNodes)) : MAX_SNAPSHOT_ELEMENTS,
    MAX_SNAPSHOT_ELEMENTS,
  ));
  const roleFilter = normalizeSnapshotRoles(roles);
  const queryNeedle = String(query || "").trim().toLowerCase();
  const locator = knownLocator === undefined ? null : cdpObject(knownLocator);
  if (knownLocator !== undefined && (!locator || Object.keys(locator).length !== 2 ||
      typeof locator.role !== "string" || !locator.role || locator.role.length > 100 ||
      typeof locator.name !== "string" || !locator.name.trim() || locator.name.length > 500 ||
      rootRef || sinceSnapshotId || mainFrameOnly || excludeAuxiliaryFrames || activeLayerOnly || pruneUnnamedRefs ||
      snapshotMode !== "interactive" || snapshotScope !== "document" || snapshotOutput !== "both" ||
      requestedMaxNodes !== MAX_SNAPSHOT_ELEMENTS || sensitiveTextMode !== "allow" ||
      roleFilter?.size !== 1 || !roleFilter.has(locator.role) || queryNeedle !== locator.name.trim().toLowerCase()))
    throw new Error("Known locator proof requires an exact complete native projection.");
  if (rootRef && (mainFrameOnly || activeLayerOnly || frameId)) {
    throw new Error("root_ref cannot be combined with main_frame_only, active_layer_only or frame_id.");
  }
  const filters = {
    mode: snapshotMode,
    scope: snapshotScope,
    maxNodes: requestedMaxNodes,
    rootRef: rootRef || null,
    roles: roleFilter ? [...roleFilter].sort() : null,
    query: queryNeedle || null,
    mainFrameOnly: Boolean(mainFrameOnly),
    excludeAuxiliaryFrames: Boolean(excludeAuxiliaryFrames),
    activeLayerOnly: Boolean(activeLayerOnly),
    frameId: frameId ? String(frameId) : null,
    pruneUnnamedRefs: Boolean(pruneUnnamedRefs),
    sensitiveText: sensitiveTextMode,
  };
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Snapshot requires a valid Chrome tab id.");
  }
  const sourceContext = rootRef ? captureRefContextSource(tab.id) : null;
  const baseSnapshot = sinceSnapshotId
    ? snapshotStateById(tab.id, String(sinceSnapshotId))
    : null;
  if (sinceSnapshotId && !baseSnapshot) {
    throw new Error(`Snapshot id is unavailable or outside the bounded history: ${String(sinceSnapshotId)}`);
  }
  if (baseSnapshot?.unavailableFrameCount)
    throw new Error("The base snapshot has unavailable native frames; take a fresh full snapshot.");
  if (baseSnapshot && snapshotFilterSignature(baseSnapshot.filters) !== snapshotFilterSignature(filters)) {
    throw new Error("Delta snapshot filters must match the base snapshot filters exactly.");
  }
  const policy = classifyBrowserPage(tab);
  if (!policy.debuggerSupported) return restrictedSnapshot(tab, policy, snapshotOutput);
  await requireDebuggableTab(tab.id);
  try {
    await attachTab(tab.id);
  } catch (error) {
    const restrictedError = cdpObject(error);
    if (restrictedError?.code === "EQUINOX_RESTRICTED_PAGE") {
      return restrictedSnapshot(tab, {
        kind: typeof restrictedError.pageKind === "string" ? restrictedError.pageKind : "unknown",
        reason: typeof restrictedError.reason === "string" ? restrictedError.reason : "restricted",
      }, snapshotOutput);
    }
    throw error;
  }
  const observedLease = attachedTabs.get(tab.id);
  if (!observedLease) throw new Error("Browser debugger detached before snapshot.");
  const rootTarget = rootRef ? lookupScopeRef(tab.id, String(rootRef)) : null;
  const observation = await collectFrameObservation(tab.id);
  if (observation.state !== observedLease) throw new Error("Browser debugger lease changed before snapshot.");
  assertFrameObservationCurrent(tab.id, observation);
  const { frames, generation } = observation;
  const pageKind = pageKindFromFrames(policy, frames);
  if (pageKind === "browser-owned-error") {
    await detachTab(tab.id);
    return restrictedSnapshot(tab, { kind: pageKind, reason: "browser-owned" }, snapshotOutput);
  }
  if (rootTarget && rootTarget.documentGeneration !== generation)
    throw new Error("Snapshot root changed during frame observation; take a fresh document snapshot.");
  const mainFrameId = frames.find((frame) => !frame.parentId && !frame.sessionId)?.id || frames[0]?.id || null;
  const selectedFrames = selectSnapshotFrames(frames, {
    mainFrameId,
    pageKind,
    rootTarget,
    mainFrameOnly,
    excludeAuxiliaryFrames,
    activeLayerOnly,
    frameId,
  });
  if (rootTarget && selectedFrames.length !== 1) {
    throw new Error(`Snapshot root ref frame is unavailable: ${String(rootRef)}`);
  }
  if (!selectedFrames.length) throw new Error("No native frame matches this snapshot projection.");
  const selectedFrameIds = new Set(selectedFrames.map((frame) => frame.id));
  const refs = new Map();
  const scopeRefs = new Map();
  const elements = [];
  const broadMailSnapshot = privacyRedactionEnabled && isMailSurfaceUrl(tab.url) && !rootRef && !queryNeedle && !roleFilter && !frameId;
  let sensitiveRedactionCount = 0;
  let truncated = false, observedFrameCount = 0, nativeLocatorMatchCount = 0;
  const exactMainProjection = Boolean(mainFrameId && (mainFrameOnly || frameId === mainFrameId ||
    (rootTarget && rootTarget.frameId === mainFrameId && !rootTarget.sessionId)));
  const unresolved = exactMainProjection ? [] : observation.unresolvedSessions;
  const unavailableFrameIds = new Set<string>(unresolved.flatMap(item => item.frameId ? [item.frameId] : []));
  let unavailableFrameCount = unresolved.length;
  const noteUnavailable = (id: string) => {
    if (!unavailableFrameIds.has(id)) { unavailableFrameIds.add(id); unavailableFrameCount++; }
  };

  for (const frame of selectedFrames) {
    assertFrameObservationCurrent(tab.id, observation);
    if (elements.length >= requestedMaxNodes) {
      truncated = true;
      break;
    }
    let tree;
    try {
      tree = await frameAccessibilityTree(tab.id, frame, {
        rootBackendNodeId: rootTarget?.backendNodeId ?? null,
      });
    } catch (error) {
      assertFrameObservationCurrent(tab.id, observation);
      if (rootTarget) throw error;
      noteUnavailable(frame.id);
      continue;
    }
    assertFrameObservationCurrent(tab.id, observation);
    let viewport: ViewportBounds | null = null;
    if (snapshotScope === "viewport") {
      try { viewport = await frameViewport(tab.id, frame); } catch {}
      if (!viewport) {
        if (rootTarget) throw new Error("Scoped native frame viewport is unavailable.");
        noteUnavailable(frame.id);
        continue;
      }
    }
    observedFrameCount++;
    const nodes = tree?.nodes || [];
    // Count raw native matches before dropping unaddressable/disabled or
    // deduplicated rows: ambiguity is not resolved by projection.
    if (locator) for (const candidate of nodes) {
      if (!candidate.ignored && candidate.role?.value?.toLowerCase() === locator.role &&
          candidate.name?.value === locator.name) nativeLocatorMatchCount++;
    }
    const axIndex = buildAxTreeIndex(nodes);
    const fallbackNames = new Map<number, NonNullable<Awaited<ReturnType<typeof fallbackInteractiveName>>>>();
    const fallbackByBackend = new Map<number, Awaited<ReturnType<typeof fallbackInteractiveName>>>();
    const semanticIdentities = new Map<number, string>();
    const containerSummaries = new Map<number, string>();
    const semanticIdentityCounts = new Map<string, number>();
    const containerIdentityCounts = new Map<string, number>();
    for (let candidateIndex = 0; candidateIndex < nodes.length; candidateIndex++) {
      const candidateNode = nodes[candidateIndex];
      if (!candidateNode || candidateNode.ignored) continue;
      const candidateRole = candidateNode.role?.value || "";
      if (roleFilter && !roleFilter.has(candidateRole.toLowerCase())) continue;
      const candidateBackendId = candidateNode.backendDOMNodeId;
      if (!Number.isInteger(candidateBackendId) || typeof candidateBackendId !== "number") continue;
      if (snapshotMode !== "readable" && INTERACTIVE_ROLES.has(candidateRole)) {
        let candidateName = candidateNode.name?.value || "";
        if (!candidateName.trim()) {
          // A readable-only or role-excluded target cannot contribute an
          // actionable name in this projection. Don't issue CDP reads for it.
          if (!fallbackByBackend.has(candidateBackendId))
            fallbackByBackend.set(candidateBackendId, await fallbackInteractiveName(tab.id, frame, candidateBackendId));
          const fallback = fallbackByBackend.get(candidateBackendId);
          if (fallback?.name) { fallbackNames.set(candidateIndex, fallback); candidateName = fallback.name; }
        }
        const candidateIdentity = semanticInteractiveIdentity(frame, candidateNode, axIndex, candidateName);
        if (candidateIdentity) {
          semanticIdentities.set(candidateIndex, candidateIdentity);
          semanticIdentityCounts.set(candidateIdentity, (semanticIdentityCounts.get(candidateIdentity) || 0) + 1);
        }
      }
      const normalizedRole = normalizedIdentityText(candidateRole, 40);
      if (SEMANTIC_CONTAINER_ROLES.has(normalizedRole)) {
        const summary = boundedSemanticContainerSummary(candidateNode, axIndex, null,
          broadMailSnapshot && normalizedRole === "row" ? { maxParts: 2, maxChars: 220 } : { maxParts: 4, maxChars: 260 });
        if (summary) {
          containerSummaries.set(candidateIndex, summary);
          const identity = `container:${frame.sessionId || "root"}:${frame.id}:${normalizedRole}:${normalizedIdentityText(summary, 260)}`;
          containerIdentityCounts.set(identity, (containerIdentityCounts.get(identity) || 0) + 1);
        }
      }
    }
    const emittedLabels = new Map<string, string>();

    for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
      const node = nodes[nodeIndex];
      if (!node || node.ignored) continue;
      const role = node?.role?.value || "";
      const normalizedRole = normalizedIdentityText(role, 40);
      const backendNodeId = node?.backendDOMNodeId;
      const interactive = INTERACTIVE_ROLES.has(role) && Number.isInteger(backendNodeId);
      const container = SEMANTIC_CONTAINER_ROLES.has(normalizedRole) && Number.isInteger(backendNodeId);
      const fallback = interactive ? fallbackNames.get(nodeIndex) : null;
      let rawName = String(fallback?.name ?? node?.name?.value ?? "");
      const rawValue = node?.value?.value ?? null;
      const readable = READABLE_ROLES.has(role) && Boolean(rawName);
      const mailRowAncestor = broadMailSnapshot && !container ? nearestSemanticAncestor(node, axIndex, new Set(["row"])) : null;
      if (mailRowAncestor && readable && !interactive) continue;
      if (broadMailSnapshot && interactive && mailRowAncestor && rawName.length > 80) {
        const compact = rawName.split(/[,|–—]/u).map((part) => part.trim()).find(Boolean);
        rawName = (compact || rawName).slice(0, 80);
      }

      const containerName = container ? containerSummaries.get(nodeIndex) || "" : "";
      const effectiveRawName = container ? containerName : rawName;
      const containerMatched = container && Boolean(containerName);
      const modeMatched = containerMatched || (snapshotMode !== "readable" && interactive) || (snapshotMode !== "interactive" && readable);
      if (!modeMatched) continue;
      if (interactive && pruneUnnamedRefs && !effectiveRawName.trim()) continue;
      if (roleFilter && !roleFilter.has(String(role).toLowerCase())) continue;
      if (queryNeedle) {
        const haystack = [role, effectiveRawName, rawValue].filter((part) => part != null).map((part) => String(part).toLowerCase());
        if (!haystack.some((part) => part.includes(queryNeedle))) continue;
      }
      if (snapshotMode === "balanced" && !roleFilter &&
          representedStaticText(node, axIndex, emittedLabels, rawName)) continue;
      if (snapshotScope === "viewport") {
        const bounds = await backendNodeBounds(tab.id, frame, backendNodeId);
        if (!boundsIntersectViewport(bounds, viewport)) continue;
      }
      if (elements.length >= requestedMaxNodes) { truncated = true; break; }

      const safeName = privacyRedactionEnabled
        ? redactSensitiveSnapshotText(effectiveRawName)
        : { value: effectiveRawName, redacted: false };
      const safeValue = privacyRedactionEnabled
        ? redactSensitiveSnapshotText(rawValue)
        : { value: rawValue, redacted: false };
      if (safeName.redacted) sensitiveRedactionCount += 1;
      if (safeValue.redacted) sensitiveRedactionCount += 1;
      const name = typeof safeName.value === "string" ? safeName.value : "";
      const value = safeValue.value;
      let identityWithinDocument;
      if (containerMatched) {
        const semanticContainerIdentity = `container:${frame.sessionId || "root"}:${frame.id}:${normalizedRole}:${normalizedIdentityText(containerName, 260)}`;
        identityWithinDocument = containerIdentityCounts.get(semanticContainerIdentity) === 1
          ? semanticContainerIdentity : `container-dom:${frame.sessionId || "root"}:${frame.id}:${backendNodeId}`;
      } else if (interactive) {
        // Broad mail may intentionally compact a long label in the emitted
        // projection; keep its previous distinct identity semantics.
        const nativeName = fallback?.name ?? node.name?.value ?? "";
        const semanticIdentity = effectiveRawName === nativeName ? semanticIdentities.get(nodeIndex) :
          semanticInteractiveIdentity(frame, node, axIndex, effectiveRawName);
        identityWithinDocument = semanticIdentity && semanticIdentityCounts.get(semanticIdentity) === 1
          ? semanticIdentity : `dom:${frame.sessionId || "root"}:${frame.id}:${backendNodeId}`;
      } else {
        identityWithinDocument = `ax:${frame.sessionId || "root"}:${frame.id}:${node?.nodeId || `${nodeIndex}:${role}:${name}:${String(value ?? "")}`}`;
      }

      const element = {
        identity: `${generation}:${identityWithinDocument}`, ref: null as string | null, role, name, value,
        frameId: frame.id, frameProcess: frame.isOopif ? "oopif" : "same-process",
        disabled: axProperty(node, "disabled"), checked: axProperty(node, "checked"), selected: axProperty(node, "selected"),
        pressed: axProperty(node, "pressed"), expanded: axProperty(node, "expanded"), required: axProperty(node, "required"), focusable: axProperty(node, "focusable"),
        backendNodeId: interactive || containerMatched ? backendNodeId??null : null,
        axParentId: node?.parentId == null ? null : String(node.parentId), axOrder: nodeIndex,
        ...(fallback?.source ? { nameSource: fallback.source } : {}),
        ...(containerMatched ? { scopeRef: true, interactive: false } : {}),
        ...(safeName.redacted || safeValue.redacted ? { sensitiveTextRedacted: true } : {}),
        ...(broadMailSnapshot && normalizedRole === "row" && containerMatched ? { privacyMode: "mail_summary" } : {}),
      };
      if ((containerMatched || interactive) && !frameObservationCurrent(tab.id, observation)) {
        // Don't let an old in-flight projection overwrite the stable
        // registry of a newer document while resolving its ref identities.
        scheduleDetach(tab.id);
        throw new Error("Browser document changed during snapshot; take a fresh observation of the exact tab.");
      }
      if (containerMatched) {
        element.ref = stableContainerRefForIdentity(tab.id, generation, identityWithinDocument);
        scopeRefs.set(element.ref, { backendNodeId, role, name, frameId: frame.id, value, sessionId: frame.sessionId,
          targetId: frame.targetId, documentGeneration: generation, kind: "container" });
      } else if (interactive) {
        element.ref = stableRefForIdentity(tab.id, generation, identityWithinDocument);
        refs.set(element.ref, { backendNodeId, role, name, frameId: frame.id, value, sessionId: frame.sessionId,
          targetId: frame.targetId, documentGeneration: generation, kind: "interactive" });
      }
      elements.push(element);
      // Only an actual emitted native label (not a guessed nearby fallback
      // or a container summary) can replace its identical StaticText child.
      if (node.nodeId && !fallback && !containerMatched && effectiveRawName &&
          (interactive || role === "heading" || role === "paragraph") &&
          effectiveRawName === node.name?.value) {
        emittedLabels.set(node.nodeId, effectiveRawName.replace(/\s+/gu, " ").trim());
      }
    }
    if (truncated) break;
  }

  if (!observedFrameCount || (baseSnapshot && unavailableFrameCount)) {
    // An unavailable frame is not evidence of removal. Do not build a
    // delta from a partial fresh observation or install empty refs on
    // failure to read every selected target.
    scheduleDetach(tab.id);
    throw new Error("Native accessibility frame observation is incomplete; take a fresh full snapshot.");
  }
  if (unavailableFrameCount) truncated = true;
  const normalizedElements = dedupeReadableSnapshotElements(coalesceReadableInlineElements(elements));
  const mutationCounter = await domMutationCounter(tab.id).catch(() => null);
  const currentTab = await workerTabs().get(tab.id);
  if (!frameObservationCurrent(tab.id, observation) || currentTab.id !== tab.id || currentTab.url !== tab.url || currentTab.pendingUrl ||
      !classifyBrowserPage(currentTab).debuggerSupported) {
    // A mixed-document tree is not a current observation. Never publish
    // its refs or replace a concurrent newer document's ref registry.
    const prior = refStates.get(tab.id);
    if (prior?.debuggerLease === observedLease && prior.sessionRevision === observation.revision &&
        prior.documentGeneration === generation && prior.url === tab.url) refStates.delete(tab.id);
    if (currentDocumentGeneration(tab.id) !== generation && refRegistries.get(tab.id)?.documentGeneration === generation)
      refRegistries.delete(tab.id);
    scheduleDetach(tab.id);
    throw new Error("Browser document changed during snapshot; take a fresh observation of the exact tab.");
  }
  const snapshotId = nextSnapshotId(tab.id, generation);
  const locatorProof = locator ? { role: locator.role, name: locator.name, frameId: frameId ?? null,
    nativeMatchCount: nativeLocatorMatchCount, complete: !truncated && !unavailableFrameCount } : null;
  refStates.set(tab.id, {
    snapshotId,
    createdAt: Date.now(),
    documentGeneration: generation,
    debuggerLease: observedLease,
    sessionRevision: observation.revision,
    url: tab.url,
    refs,
    scopeRefs,
    ...(locatorProof ? { knownLocatorProof: locatorProof } : {}),
  });
  const historyElements = normalizedElements.map((element) => ({ ...element }));
  const delta = baseSnapshot ? buildSnapshotDelta(baseSnapshot, historyElements, snapshotId, generation) : null;
  rememberSnapshotState(tab.id, {
    id: snapshotId,
    createdAt: Date.now(),
    documentGeneration: generation,
    url: tab.url,
    mutationCounter,
    filters,
    ...(unavailableFrameCount ? { unavailableFrameCount: unavailableFrameCount } : {}),
    elements: historyElements,
  });
  if (delta?.reset) refStates.delete(tab.id);
  scheduleDetach(tab.id);

  const publicElements = normalizedElements.map(publicSnapshotElement);
  const returnedElements = delta
    ? (delta.reset ? [] : [...delta.added, ...delta.changed.map((item) => item.after)])
    : publicElements;
  const responseText = delta
    ? (delta.reset
      ? `Δ reset: ${delta.reason}; take a fresh full snapshot`
      : [
          ...delta.added.map((item) => `+ ${formatSnapshotLine(item)}`),
          ...delta.changed.map((item) => `~ ${formatSnapshotLine(item.after)}`),
          ...delta.removed.map((item) => `- ${formatSnapshotLine({ ...item, ref: item.previousRef || null })}`),
        ].join("\n"))
    : publicElements.map(formatSnapshotLine).join("\n");

  const response = {
    tab: { id: tab.id, windowId: tab.windowId, title: tab.title, url: redactTabUrl(tab.url), active: tab.active },
    snapshotVersion: SNAPSHOT_VERSION,
    ...(rootRef
      ? refOperationMetadata(tab.id, sourceContext, {
          validReason: "root_snapshot_created",
          invalidReason: delta?.reset ? `delta_reset:${delta.reason}` : "no_active_snapshot",
        })
      : refContextMetadata(tab.id, {
          validReason: "snapshot_created",
          invalidReason: delta?.reset ? `delta_reset:${delta.reason}` : "no_active_snapshot",
        })),
    deltaVersion: DELTA_SNAPSHOT_VERSION,
    restricted: false,
    pageKind,
    debuggerSupported: true,
    snapshot: {
      id: snapshotId,
      documentGeneration: generation,
      mainFrameId,
      createdAt: new Date().toISOString(),
      mutationCounter,
      filters,
    },
    privacy: {
      sensitiveTextMode,
      sensitiveTextRedaction: privacyRedactionEnabled,
      sensitiveRedactionCount,
      broadMailSummary: broadMailSnapshot,
    },
    frames: frames.map((frame) => ({
      ...publicFrameContext(frame, mainFrameId),
      relevanceScore: snapshotFrameRelevance(frame, mainFrameId, pageKind),
      auxiliary: isAuxiliaryFrame(frame),
      selected: selectedFrameIds.has(frame.id),
    })),
    refCount: refs.size,
    containerRefCount: scopeRefs.size,
    elementCount: normalizedElements.length,
    returnedElementCount: returnedElements.length,
    truncated,
    ...(unavailableFrameCount ? { unavailableFrames: { ids: [...unavailableFrameIds].filter(id => id.length <= 200).slice(0, 50), count: unavailableFrameCount } } : {}),
    deltaOnly: Boolean(delta),
    ...(locatorProof ? { knownLocatorProof: locatorProof } : {}),
    delta,
    text: responseText,
    elements: returnedElements,
  };
  return projectSnapshotOutput(response, snapshotOutput);
}

type ScreenshotClip = { x: number; y: number; width: number; height: number };
type ScreenshotAnnotationRect = { left: number; top: number; right: number; bottom: number };
type ScreenshotAnnotation = { ref: string; x: number; y: number };
type ScreenshotAnnotationData = {
  labels: ScreenshotAnnotation[];
  mappedOopifRefs: string[];
  skippedOopifRefs: string[];
  skippedOverlapRefs: string[];
  truncated: boolean;
};
function normalizeScreenshotClip(clip: unknown): ScreenshotClip | null {
  if (!clip || typeof clip !== "object") return null;
  const source = clip as Record<string, unknown>;
  const x = Number(source.x);
  const y = Number(source.y);
  const width = Number(source.width);
  const height = Number(source.height);
  if (![x, y, width, height].every(Number.isFinite)) {
    throw new Error("Screenshot clip coordinates must be finite numbers.");
  }
  if (x < 0 || y < 0 || width <= 0 || height <= 0) {
    throw new Error("Screenshot clip requires x/y >= 0 and width/height > 0.");
  }
  return { x, y, width, height };
}

type ObservedLink = { ref: string; name: string; frameId?: string; status: "exact" | "redacted" | "unsupported" | "unavailable"; url?: string; urlPreview?: string };
const SENSITIVE_LINK_SEGMENT = /^(?:token|secret|credential|password|passwd|recover(?:y)?|reset(?:[-_]password)?|password[-_]reset|magic(?:[-_]?link)?|verify(?:[-_]email)?|verification|invite|invites|invitation|invitations|oauth|callback|auth|activation|activate|confirm|login|signin)$/iu;
function parsedObservedLink(raw: unknown, base?: string): URL | null {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 4_000) return null;
  try { return base ? new URL(raw, base) : new URL(raw); } catch { return null; }
}
function observedLinkDestination(raw: unknown, base?: string): Pick<ObservedLink, "status" | "url" | "urlPreview"> {
  const parsed = parsedObservedLink(raw, base);
  if (!parsed) return { status: "unavailable" };
  if (!["http:", "https:"].includes(parsed.protocol)) return { status: "unsupported" };
  try {
    const exact = parsed.href;
    // Bulk discovery is not permission to expose arbitrary query/fragment
    // data (signed/magic links sometimes use unrecognizable parameter names).
    parsed.username = ""; parsed.password = ""; parsed.search = ""; parsed.hash = "";
    const decodedPath = decodeURIComponent(parsed.pathname);
    const segments = decodedPath.split("/").filter(Boolean);
    if (segments.some(segment => SENSITIVE_LINK_SEGMENT.test(segment) ||
          /^(?:magic[-_]?link|invitation|invite|reset[-_]?token|recovery[-_]?code)[-_][a-z0-9%_.-]{1,}$/iu.test(segment)) ||
        /[^\s/]+@[^\s/]+\.[^\s/]+/u.test(decodedPath)) parsed.pathname = "/[REDACTED]";
    const protectedUrl = redactSensitiveSnapshotText(parsed.href).value;
    if (typeof protectedUrl !== "string" || !protectedUrl) return { status: "unavailable" };
    return protectedUrl === exact ? { status: "exact", url: exact } : { status: "redacted", urlPreview: protectedUrl };
  } catch { return { status: "unsupported" }; }
}
// If a label itself contains a displayed credential from its href, prevent
// exact secret tokens (including short values) leaking through label output.
function observedLinkLabel(rawName: unknown, rawHref?: string, base?: string): string {
  let label = String(rawName || "").slice(0, 1_000).replace(/https?:\/\/[^\s<>"']+/giu, candidate => {
    const safe = observedLinkDestination(candidate);
    return safe.url ?? safe.urlPreview ?? "[REDACTED LINK]";
  }).replace(/\b(?:magic[-_ ]?link|invite|invitation|reset|recovery|verification|activation|access|auth)[-_ ]?(?:code|token|key|secret)\s*[:=]\s*[a-z0-9_.%+\/=-]{1,}/giu,
    match => `${match.slice(0, match.search(/[:=]/u) + 1)} [REDACTED]`);
  const parsed = parsedObservedLink(rawHref, base);
  if (!parsed || !["http:", "https:"].includes(parsed.protocol)) return label;
  try {
    const segments = decodeURIComponent(parsed.pathname).split("/").filter(Boolean);
    const firstSecret = segments.findIndex(segment => SENSITIVE_LINK_SEGMENT.test(segment));
    const hash = decodeURIComponent(parsed.hash.slice(1));
    const inlinePathSecrets = segments.flatMap(segment => {
      const match = /^(?:magic[-_]?link|invitation|invite|reset[-_]?token|recovery[-_]?code)[-_]([a-z0-9%_.-]{1,})$/iu.exec(segment);
      return match?.[1] ? [match[1]] : [];
    });
    const secrets = new Set([decodeURIComponent(parsed.username), decodeURIComponent(parsed.password),
      ...parsed.searchParams.values(), ...hash.split(/[&=/?#]/u), ...inlinePathSecrets,
      ...(firstSecret >= 0 ? segments.slice(firstSecret + 1) : [])]);
    for (const secret of secrets) {
      if (!secret.length || secret.length > 1_000) continue;
      for (const variant of [secret, encodeURIComponent(secret)]) {
        if (variant.length < 3) {
          // Redact short known credential values within a label as well as
          // entire-label matches. If a value is embedded ambiguously in a
          // word, suppress that label instead of leaking or guessing.
          const parts = label.split("[REDACTED]");
          const word = /[\p{L}\p{N}_]/u;
          for (const part of parts) {
            let offset = 0, found;
            while ((found = part.indexOf(variant, offset)) >= 0) {
              if (word.test(part[found - 1] || "") || word.test(part[found + variant.length] || ""))
                return "[REDACTED LABEL]";
              offset = found + variant.length;
            }
          }
          label = parts.map(part => part.split(variant).join("[REDACTED]")).join("[REDACTED]");
        } else label = label.split(variant).join("[REDACTED]");
      }
    }
  } catch { /* Nondecodable URL already yields an unavailable destination. */ }
  return label.slice(0, 1_000);
}

async function browserLinks({ tabId, query, scope = "document", maxLinks = 20 }: {
  tabId: number; query?: string; scope?: "document" | "viewport"; maxLinks?: number;
}, admission?: ScopedObservationAdmission) {
  if (!Number.isSafeInteger(tabId) || tabId < 1 || !Number.isSafeInteger(maxLinks) || maxLinks < 1 || maxLinks > 50 ||
      (query != null && (typeof query !== "string" || !query.trim() || query.length > 1_000)) ||
      !["document", "viewport"].includes(scope) || !liveObservationAdmission(admission))
    throw new Error("links requires exact tab, bounded query/limit and live Browser admission");
  const tab = await chooseTab(tabId);
  const generation = currentDocumentGeneration(tabId);
  const started = Date.now(), deadline = started + 20_000;
  const validate = (snapshotId?: string) => {
    if (!liveObservationAdmission(admission) || currentDocumentGeneration(tabId) !== generation ||
        (snapshotId && (refStates.get(tabId)?.snapshotId !== snapshotId || !snapshotRefLeaseCurrent(tabId, refStates.get(tabId)))))
      throw new Error("Observed link document or Browser connection changed");
  };
  validate();
  const fresh = await browserSnapshot({ tabId, mode: "interactive", roles: ["link"], scope, maxNodes: maxLinks,
    ...(query ? { query } : {}), sensitiveText: "redact", output: "structured" });
  validate();
  if (fresh.tab?.id !== tabId) throw new Error("Link snapshot returned a different tab");
  if (fresh.restricted) return {
    linksVersion: LINK_EXTRACTION_VERSION, tabId, restricted: true, reason: fresh.reason || "restricted_page", links: [],
  };
  const snapshotId = fresh.snapshot?.id;
  if (fresh.pageKind !== "web" || !snapshotId || fresh.snapshot?.documentGeneration !== generation ||
      !Array.isArray(fresh.elements)) throw new Error("A current web link snapshot is unavailable");
  validate(snapshotId);
  const mainFrameId = cdpObject(fresh.snapshot)?.mainFrameId;
  const state = refStates.get(tabId);
  const originals = new Map((fresh.elements || []).filter((element) => element.role === "link" && element.ref)
    .map(element => [element.ref!, { ...state.refs.get(element.ref!) }]));
  const rows: ObservedLink[] = [];
  const baseByFrame = new Map<string, string | null>();
  const nativeBaseFor = async (target: FormTarget): Promise<string | undefined> => {
    const key = `${target.sessionId || "root"}:${target.frameId}`;
    if (baseByFrame.has(key)) return baseByFrame.get(key) ?? undefined;
    validate(snapshotId);
    const session = target.sessionId ?? null;
    const tree = await send(tabId, "Page.getFrameTree", {}, session);
    validate(snapshotId);
    let base: string | undefined;
    const exactFrame = flattenFrameTree(tree?.frameTree, { sessionId: session, targetId: null, isOopif: Boolean(session) })
      .find(frame => frame.id === target.frameId);
    if (exactFrame && tree?.frameTree?.frame?.id === target.frameId) {
      const document = await send(tabId, "DOM.getDocument", { depth: 0 }, session);
      validate(snapshotId);
      if (document?.root?.documentURL === exactFrame.url) base = document.root.baseURL;
    } else if (exactFrame) {
      // A same-process subordinate frame can expose its own contentDocument
      // through the actual frame-owner node, without inspecting arbitrary DOM.
      const owner = await send(tabId, "DOM.getFrameOwner", { frameId: target.frameId }, session);
      validate(snapshotId);
      if (Number.isSafeInteger(owner?.backendNodeId)) {
        const described = await send(tabId, "DOM.describeNode", { backendNodeId: owner.backendNodeId, depth: 1 }, session);
        validate(snapshotId);
        if (described?.node?.frameId === target.frameId && described.node.contentDocument?.documentURL === exactFrame.url)
          base = described.node.contentDocument.baseURL;
      }
    }
    const parsed = parsedObservedLink(base);
    const safeBase = parsed && ["http:", "https:"].includes(parsed.protocol) ? parsed.href : null;
    baseByFrame.set(key, safeBase);
    return safeBase ?? undefined;
  };
  let budgetReached = false;
  for (const element of fresh.elements) {
    if (element.role !== "link" || !element.ref) continue;
    if (Date.now() >= deadline) { budgetReached = true; break; }
    const ref = element.ref;
    const original = originals.get(ref);
    let row: ObservedLink = { ref, name: observedLinkLabel(element.name),
      ...(typeof element.frameId === "string" && element.frameId !== mainFrameId ? { frameId: element.frameId } : {}),
      status: "unavailable" };
    try {
      validate(snapshotId);
      const target = lookupRef(tabId, ref);
      if (!original || !sameFormTarget(original, target) || target.role !== "link") throw new Error("Observed link target changed");
      const native = await send(tabId, "DOM.describeNode", { backendNodeId: target.backendNodeId, depth: 0 }, target.sessionId);
      validate(snapshotId);
      if (!sameFormTarget(original, lookupRef(tabId, ref))) throw new Error("Observed link target changed");
      const node = native?.node;
      const attributes = node?.attributes;
      if (node?.backendNodeId === target.backendNodeId && ["A", "AREA"].includes(String(node?.nodeName || "").toUpperCase()) &&
          Array.isArray(attributes) && attributes.length % 2 === 0) {
        const hrefIndex = attributes.findIndex((value, index) => index % 2 === 0 && value === "href");
        if (hrefIndex >= 0) {
          const raw = attributes[hrefIndex + 1];
          let base: string | undefined;
          if (typeof raw === "string" && !parsedObservedLink(raw)) base = await nativeBaseFor(target);
          validate(snapshotId);
          row = { ...row, name: observedLinkLabel(element.name, raw, base), ...observedLinkDestination(raw, base) };
        }
      }
    } catch {
      // Context drift must discard the collection; missing native anchors or
      // unproven relative bases yield only the observed label/ref.
      validate(snapshotId);
    }
    rows.push(row);
  }
  validate(snapshotId);
  const finalTab = await workerTabs().get(tabId);
  validate(snapshotId);
  if (finalTab.id !== tabId || finalTab.url !== tab.url || finalTab.pendingUrl || !classifyBrowserPage(finalTab).debuggerSupported)
    throw new Error("Observed link tab navigated during extraction");
  const beforeMutation = snapshotStateById(tabId, snapshotId)?.mutationCounter;
  const afterMutation = await domMutationCounter(tabId).catch(() => null);
  validate(snapshotId);
  const pageChangedDuringExtraction = beforeMutation == null || afterMutation == null || beforeMutation !== afterMutation;
  // The existing mutation tracker observes the root document only. Child
  // destinations remain at-time reads, not proven fresh action references.
  const frameFreshnessUnverified = rows.some(row => {
    const frame = fresh.elements?.find(element => element.ref === row.ref)?.frameId;
    return typeof mainFrameId !== "string" || typeof frame !== "string" || frame !== mainFrameId;
  });
  const freshSnapshotRequired = pageChangedDuringExtraction || frameFreshnessUnverified;
  if (freshSnapshotRequired && refStates.get(tabId)?.snapshotId === snapshotId) refStates.delete(tabId);
  const safeSource = observedLinkDestination(tab.url);
  return {
    linksVersion: LINK_EXTRACTION_VERSION, tabId, sourceSnapshotId: snapshotId, documentGeneration: generation,
    sourceUrl: safeSource.url ?? safeSource.urlPreview, ...(typeof mainFrameId === "string" ? { mainFrameId } : {}), scope,
    returned: rows.length, observed: fresh.refCount, truncated: Boolean(fresh.truncated || budgetReached), pageChangedDuringExtraction, frameFreshnessUnverified,
    // At-time destinations remain useful, but neither changed pages nor
    // child frames with unverified freshness offer current action refs.
    refContextValid: !freshSnapshotRequired, freshSnapshotRequired,
    links: rows, elapsedMs: Date.now() - started,
  };
}

const AX_TABLE_ROLES = new Set(["table", "grid", "treegrid"]);
const AX_CELL_ROLES = new Set(["cell", "gridcell", "rowheader", "columnheader"]);
type TableCellMetadata = { index: number; role?: "rowheader" | "columnheader"; rowSpan?: number; colSpan?: number; rowIndex?: number; colIndex?: number };
type ObservedTableRow = { cells: string[]; metadata?: TableCellMetadata[]; truncated?: boolean; incomplete?: boolean };
type ObservedTable = { name: string; nameOmitted?: boolean; role: string; rows: ObservedTableRow[]; truncated: boolean; incomplete?: boolean; sensitiveHeaderRedaction?: boolean };
// Localized auth-code labels are shared with snapshot redaction. A fresh,
// non-global expression keeps repeated cell/header checks stateless.
const SECRET_TABLE_LABEL = new RegExp(
  String.raw`\b(?:api[ _-]?(?:key|token)|(?:access|refresh|oauth|auth|session)[ _-]?(?:token|key|id|code)|password|passwd|secret|otp|(?:verification|security|recovery|activation)[ _-]?code|magic[ _-]?link)\b` +
  "|" + AUTH_CODE_LABEL_PATTERN.source, "iu");
const SECRET_TABLE_ASSIGNMENT = new RegExp(`(?:${SECRET_TABLE_LABEL.source})\\s*[:=]\\s*[^\\s,;]+`, "giu");
const AX_PRIVATE_TABLE_ROLES = new Set(["textbox", "searchbox", "spinbutton", "combobox", "textfield", "password", "passwordfield"]);
function tablePrivateAxNode(node: CdpAxNode): boolean {
  if (AX_PRIVATE_TABLE_ROLES.has(String(node.role?.value || "").toLowerCase())) return true;
  // Chrome emits editable as a token (plaintext/richtext), not necessarily
  // a boolean, on contenteditable and generic/gridcell descendants.
  return (node.properties || []).some(property => {
    const name = property.name?.toLowerCase();
    const value = property.value?.value;
    return (name === "editable" || name === "protected") && value !== false && value !== "false";
  });
}
function tableSafeText(raw: unknown): string {
  // Use the same URL protections as link discovery; contextual short
  // credential labels must not bypass text-token redaction.
  return observedLinkLabel(redactSensitiveSnapshotText(raw).value).replace(
    SECRET_TABLE_ASSIGNMENT, match => `${match.slice(0, match.search(/[:=]/u) + 1)} [REDACTED]`);
}
function boundedTableProjection(nodes: CdpAxNode[], { query, maxTables, maxRows, maxColumns }: {
  query?: string; maxTables: number; maxRows: number; maxColumns: number;
}) {
  const byId = new Map<string, CdpAxNode>();
  const role = (node: CdpAxNode) => String(node.role?.value || "").toLowerCase();
  // A global role search alone could find a nested table inside an editable
  // region. Require an unambiguous native ancestry path to the main AX root,
  // including ignored nodes. Conflicting/missing relations are not evidence.
  const incoming = new Map<string, string>(), ambiguous = new Set<string>(), unprovenChildren = new Set<string>();
  let relations = 0;
  for (const node of nodes) {
    const id = node.nodeId!;
    if (byId.has(id)) ambiguous.add(id);
    byId.set(id, node);
    for (const childId of node.childIds || []) {
      if (++relations > 200_000) throw new Error("Native accessibility tree exceeds the bounded table relation budget.");
      const prior = incoming.get(childId);
      if (prior != null && prior !== id) ambiguous.add(childId);
      incoming.set(childId, id);
    }
  }
  // Parent-only relations are incomplete as well. The omitted descendant
  // must not make the claimed parent's aggregate name appear safe.
  for (const node of nodes) {
    const observedParent = incoming.get(node.nodeId!);
    if (node.parentId != null && observedParent !== node.parentId) {
      unprovenChildren.add(node.parentId);
      if (observedParent != null) unprovenChildren.add(observedParent);
    }
  }
  const safePathMemo = new Map<string, boolean>();
  let pathVisits = 0;
  const safePath = (node: CdpAxNode): boolean => {
    const path: string[] = [], seen = new Set<string>();
    let current: CdpAxNode | undefined = node, safe = false;
    while (current?.nodeId != null) {
      const id = current.nodeId;
      if (safePathMemo.has(id)) { safe = safePathMemo.get(id)!; break; }
      if (++pathVisits > 100_000 || seen.has(id) || path.length >= 256) break;
      seen.add(id); path.push(id);
      if (ambiguous.has(id) || tablePrivateAxNode(current)) break;
      const parentId = current.parentId, observedParent = incoming.get(id);
      if (parentId != null && observedParent != null && parentId !== observedParent) break;
      if (parentId == null && observedParent == null) { safe = role(current) === "rootwebarea"; break; }
      // Full-tree observations must establish the actual parent edge, not
      // merely an unresolved parent identifier.
      if (observedParent == null) break;
      current = byId.get(observedParent);
    }
    for (const id of path) safePathMemo.set(id, safe);
    return safe;
  };
  let cells = 0, characters = 0, visits = 0, nameVisits = 0, budgetReached = false, omittedTables = 0;
  const projected: ObservedTable[] = [];
  // Table names may themselves aggregate a private subtree. Suppress the
  // entire name (and never query it) if that subtree cannot be proven safe.
  // Keep the separately bounded row extraction available for public cells.
  const safeTableName = (table: CdpAxNode): boolean => {
    const children = table.childIds || [], seen = new Set<string>();
    if (children.length > 2_000 || unprovenChildren.has(table.nodeId!)) return false;
    const stack = children.slice();
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id) || seen.size >= 2_000 || ++nameVisits > 20_000) return false;
      seen.add(id);
      const node = byId.get(id);
      if (!node || !safePath(node) || unprovenChildren.has(id)) return false;
      for (const child of node.childIds || []) {
        if (stack.length + seen.size >= 2_000) return false;
        stack.push(child);
      }
    }
    return true;
  };
  const tables: { node: CdpAxNode; name: string; nameSafe: boolean }[] = [];
  let matchedTables = 0;
  for (const node of nodes) {
    if (node.ignored || !AX_TABLE_ROLES.has(role(node))) continue;
    if (!safePath(node)) { omittedTables++; continue; }
    // An unfiltered count needs no names for tables beyond the result cap.
    if (!query && matchedTables >= maxTables) { matchedTables++; continue; }
    const nameSafe = safeTableName(node);
    if (query && !nameSafe) { omittedTables++; continue; }
    const rawName = nameSafe ? String(node.name?.value || "") : "";
    const label = SECRET_TABLE_LABEL.exec(rawName);
    const name = tableSafeText(label && (rawName.slice(0, label.index ?? 0).trim() || rawName.slice((label.index ?? 0) + label[0].length).trim())
      ? label[0] + " [REDACTED]" : rawName).slice(0, 300);
    if (!query || name.toLowerCase().includes(query.toLowerCase())) {
      matchedTables++;
      if (tables.length < maxTables) tables.push({ node, name, nameSafe });
    }
  }
  // Native AX relations determine order and containment. Stop at another
  // table or row/cell boundary and at any private (even ignored) region;
  // never include its name/value or walk through to its descendants.
  const collect = (root: CdpAxNode, wanted: Set<string>, boundary: Set<string>, max: number, staticOnly = false) => {
    const children = root.childIds || [];
    const found: CdpAxNode[] = [], stack = children.slice(0, 20_000).reverse(), seen = new Set<string>();
    let truncated = children.length > stack.length, blocked = false, incomplete = unprovenChildren.has(root.nodeId!);
    if (!safePath(root)) return { found, truncated, blocked: true, incomplete: true };
    while (stack.length) {
      if (visits >= 20_000) { budgetReached = true; truncated = true; break; }
      const id = stack.pop()!;
      if (seen.has(id)) { incomplete = true; continue; }
      seen.add(id); visits++;
      const node = byId.get(id);
      if (!node || !safePath(node)) { incomplete = true; blocked = true; continue; }
      const semanticRole = role(node);
      if (boundary.has(semanticRole)) { blocked = true; continue; }
      const children = node.childIds || [];
      if (unprovenChildren.has(id)) incomplete = true;
      if (!node.ignored && wanted.has(semanticRole)) {
        // A native StaticText leaf may have only InlineTextBox children.
        // Anything else (including unresolved/private children) cannot
        // justify returning that node's aggregated accessible name.
        const safeStaticLeaf = !staticOnly || (!unprovenChildren.has(id) && children.length <= 512 && children.every(child => {
          const inline = byId.get(child);
          return inline != null && !unprovenChildren.has(child) && safePath(inline) && role(inline) === "inlinetextbox" && !inline.childIds?.length;
        }));
        if (safeStaticLeaf) {
          if (found.length >= max) { truncated = true; break; }
          found.push(node);
          continue;
        }
        blocked = true; incomplete = true;
      }
      for (let n = children.length - 1; n >= 0; n--) {
        if (stack.length >= 20_000) { truncated = true; budgetReached = true; break; }
        stack.push(children[n]!);
      }
    }
    return { found, truncated, blocked, incomplete };
  };
  const metadataNumber = (node: CdpAxNode, key: string, min: number) => {
    const v = axProperty(node, key) ?? axProperty(node, key.toLowerCase());
    return typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= 1_000_000 ? v : undefined;
  };
  const tableBoundaries = new Set(AX_TABLE_ROLES);
  const cellBoundaries = new Set([...AX_TABLE_ROLES, "row"]);
  for (const { node: table, name, nameSafe } of tables.slice(0, maxTables)) {
    if (budgetReached || cells >= 300 || characters >= 24_000) { budgetReached = true; break; }
    const record: ObservedTable = { name, role: role(table), rows: [], truncated: false,
      ...(!nameSafe ? { nameOmitted: true } : {}) };
    const tableRows = collect(table, new Set(["row"]), tableBoundaries, maxRows);
    let sensitiveColumn = false;
    if (!nameSafe || tableRows.incomplete) record.incomplete = true;
    record.truncated = Boolean(tableRows.truncated || record.incomplete);
    for (const row of tableRows.found) {
      if (budgetReached || cells >= 300 || characters >= 24_000) { record.truncated = true; budgetReached = true; break; }
      const rowCells = collect(row, AX_CELL_ROLES, cellBoundaries, maxColumns);
      const rowResult: ObservedTableRow = { cells: [], ...(rowCells.truncated ? { truncated: true } : {}),
        ...(rowCells.incomplete ? { incomplete: true } : {}) };
      const metadata: TableCellMetadata[] = [];
      let sensitiveRow = false;
      for (const cell of rowCells.found) {
        if (budgetReached || cells >= 300 || characters >= 24_000) { rowResult.truncated = true; budgetReached = true; break; }
        let rawName = typeof cell.name?.value === "string" ? cell.name.value : "";
        // The accessible cell name can aggregate nested-table or editable
        // descendants. Use only proven static leaves when that hierarchy
        // is present or incomplete; never pull editable values or nested rows.
        const textNodes = collect(cell, new Set(["statictext"]), new Set([...cellBoundaries, ...AX_CELL_ROLES]), 16, true);
        if (textNodes.found.length || !rawName || textNodes.blocked || textNodes.truncated || textNodes.incomplete)
          rawName = textNodes.found.map(node => String(node.name?.value || "").slice(0, 500)).join(" ");
        if (textNodes.incomplete) rowResult.incomplete = true;
        if (textNodes.truncated || (textNodes.blocked && !rawName)) rowResult.truncated = true;
        const cellRole = role(cell);
        if (SECRET_TABLE_LABEL.test(rawName)) {
          if (cellRole === "columnheader") sensitiveColumn = true;
          if (cellRole === "rowheader" || rowResult.cells.length === 0) sensitiveRow = true;
        }
        const credentialLabel = SECRET_TABLE_LABEL.exec(rawName);
        // A credential-bearing header may itself include the secret as a
        // short prefix or suffix. Preserve only its recognized label.
        const safeName = credentialLabel && (cellRole === "columnheader" || cellRole === "rowheader" || rowResult.cells.length === 0) &&
          (rawName.slice(0, credentialLabel.index ?? 0).trim() || rawName.slice((credentialLabel.index ?? 0) + credentialLabel[0].length).trim())
          ? credentialLabel[0] + " [REDACTED]" : rawName;
        const value = tableSafeText(safeName);
        const limit = Math.min(500, 24_000 - characters);
        const text = value.slice(0, limit);
        if (text.length < value.length || rawName.length > 4_000) rowResult.truncated = true;
        const ix = rowResult.cells.length;
        rowResult.cells.push(text); cells++; characters += text.length;
        const rowSpan = metadataNumber(cell, "rowSpan", 1), colSpan = metadataNumber(cell, "colSpan", 1);
        const rowIndex = metadataNumber(cell, "rowIndex", 0), colIndex = metadataNumber(cell, "colIndex", 0);
        if (cellRole === "rowheader" || cellRole === "columnheader" || rowSpan || colSpan || rowIndex != null || colIndex != null)
          metadata.push({ index: ix, ...(cellRole === "rowheader" || cellRole === "columnheader" ? { role: cellRole } : {}),
            ...(rowSpan ? { rowSpan } : {}), ...(colSpan ? { colSpan } : {}),
            ...(rowIndex != null ? { rowIndex } : {}), ...(colIndex != null ? { colIndex } : {}) });
      }
      if (metadata.length) rowResult.metadata = metadata;
      if (sensitiveRow) {
        const headers = new Set(metadata.filter(cell => cell.role).map(cell => cell.index));
        rowResult.cells = rowResult.cells.map((text, i) => headers.has(i) || i === 0 && SECRET_TABLE_LABEL.test(text) ? text : "[REDACTED]");
        record.sensitiveHeaderRedaction = true;
      }
      if (!rowResult.cells.length) rowResult.incomplete = true;
      if (rowResult.incomplete) record.incomplete = true;
      if (rowResult.truncated || rowResult.incomplete) record.truncated = true;
      record.rows.push(rowResult);
    }
    if (sensitiveColumn) {
      // AX spans/indices are absent on some tables. Do not guess which data
      // cell aligns with a sensitive credential column: redact data cells
      // conservatively while keeping the observed header labels/structure.
      for (const row of record.rows) {
        const headers = new Set((row.metadata || []).filter(cell => cell.role).map(cell => cell.index));
        row.cells = row.cells.map((text, i) => headers.has(i) ? text : "[REDACTED]");
      }
      record.sensitiveHeaderRedaction = true;
    }
    projected.push(record);
  }
  return { tables: projected, matchedTables, returnedCells: cells,
    ...(omittedTables ? { omittedTables } : {}),
    truncated: budgetReached || omittedTables > 0 || matchedTables > projected.length || projected.some(table => table.truncated) };
}

async function browserTableRead({ tabId, query, maxTables = 2, maxRows = 30, maxColumns = 12 }: {
  tabId: number; query?: string; maxTables?: number; maxRows?: number; maxColumns?: number;
}, admission?: ScopedObservationAdmission) {
  if (!Number.isSafeInteger(tabId) || tabId < 1 || !liveObservationAdmission(admission) ||
      !Number.isSafeInteger(maxTables) || maxTables < 1 || maxTables > 3 ||
      !Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 50 ||
      !Number.isSafeInteger(maxColumns) || maxColumns < 1 || maxColumns > 16 ||
      (query != null && (typeof query !== "string" || !query.trim() || query.length > 1_000)))
    throw new Error("table_read requires the exact observed tab, live admission and bounded table/row/column limits");
  const started = Date.now();
  const tab = await chooseTab(tabId);
  const generation = currentDocumentGeneration(tabId);
  const previousSnapshotId = refStates.get(tabId)?.snapshotId || null;
  const policy = classifyBrowserPage(tab);
  const validate = () => {
    if (!liveObservationAdmission(admission) || currentDocumentGeneration(tabId) !== generation)
      throw new Error("Observed table document or Browser connection changed");
  };
  validate();
  if (tab.id !== tabId || !policy.debuggerSupported || tab.pendingUrl || tab.status === "loading")
    throw new Error("Current web table is unavailable on the exact tab");
  await requireDebuggableTab(tabId);
  await attachTab(tabId);
  try {
    validate();
    const frames = await collectFrameContexts(tabId);
    validate();
    const root = frames.find(frame => !frame.parentId && !frame.sessionId);
    if (!root || pageKindFromFrames(policy, frames) !== "web")
      throw new Error("Main-frame web table is unavailable");
    const tree = await frameAccessibilityTree(tabId, root);
    validate();
    const current = await workerTabs().get(tabId);
    validate();
    if (current.id !== tabId || current.url !== tab.url || current.pendingUrl || current.status === "loading" ||
        !classifyBrowserPage(current).debuggerSupported) throw new Error("Observed table tab changed");
    if (tree.nodes.length > 100_000) throw new Error("Native accessibility tree exceeds the bounded table read budget.");
    const projected = boundedTableProjection(tree.nodes, { ...(query ? { query } : {}), maxTables, maxRows, maxColumns });
    // This at-time native AX extraction is not an action snapshot. Never
    // imply its data carries current refs; only clear the same old context.
    if (previousSnapshotId && refStates.get(tabId)?.snapshotId === previousSnapshotId) refStates.delete(tabId);
    const safeSource = observedLinkDestination(tab.url);
    return { tablesVersion: TABLE_EXTRACTION_VERSION, tabId, documentGeneration: generation,
      sourceUrl: safeSource.url ?? safeSource.urlPreview, frameId: root.id, source: "main_frame_native_accessibility",
      atTime: true, freshSnapshotRequiredForActions: true, ...projected, elapsedMs: Date.now() - started };
  } finally { scheduleDetach(tabId); }
}

function screenshotAnnotationRect(ref: string, x: number, y: number): ScreenshotAnnotationRect {
  const width = Math.max(34, Math.min(96, 12 + String(ref || "").length * 8));
  const height = 18;
  return { left: x - 2, top: y - 2, right: x - 2 + width, bottom: y - 2 + height };
}

function screenshotAnnotationOverlaps(candidate: ScreenshotAnnotationRect, occupied: ScreenshotAnnotationRect[]): boolean {
  return occupied.some((item) => !(
    candidate.right + 2 <= item.left ||
    candidate.left >= item.right + 2 ||
    candidate.bottom + 2 <= item.top ||
    candidate.top >= item.bottom + 2
  ));
}

function placeScreenshotAnnotation(ref: string, anchorX: number, anchorY: number, captureClip: ScreenshotClip, occupied: ScreenshotAnnotationRect[]): ScreenshotAnnotation | null {
  const offsets = [[0, 0], [0, 20], [0, -20], [44, 0], [-44, 0], [44, 20], [-44, 20]] as const;
  for (const [dx, dy] of offsets) {
    const x = Math.max(captureClip.x + 2, Math.min(anchorX + dx, captureClip.x + captureClip.width - 34));
    const y = Math.max(captureClip.y + 2, Math.min(anchorY + dy, captureClip.y + captureClip.height - 18));
    const rect = screenshotAnnotationRect(ref, x, y);
    if (screenshotAnnotationOverlaps(rect, occupied)) continue;
    occupied.push(rect);
    return { ref, x, y };
  }
  return null;
}

function toPageBounds(bounds: PageBounds | null, viewport: ViewportBounds | null): PageBounds | null {
  if (!bounds || !viewport) return null;
  return {
    left: bounds.left + viewport.x, top: bounds.top + viewport.y,
    right: bounds.right + viewport.x, bottom: bounds.bottom + viewport.y,
  };
}

async function buildScreenshotAnnotations(tabId: number, captureClip: ScreenshotClip, rootViewport: ViewportBounds | null): Promise<ScreenshotAnnotationData> {
  const state = refStates.get(tabId);
  if (!state) throw new Error("annotateRefs requires a current snapshot. Take a new snapshot first.");
  if (!snapshotRefLeaseCurrent(tabId, state)) {
    refStates.delete(tabId);
    throw new Error("annotateRefs snapshot refs are stale after document/frame navigation.");
  }
  const viewport = {
    x: captureClip.x,
    y: captureClip.y,
    width: captureClip.width,
    height: captureClip.height,
  };
  const labels = [];
  const mappedOopifRefs = [];
  const skippedOopifRefs = [];
  const skippedOverlapRefs = [];
  const occupied: ScreenshotAnnotationRect[] = [];
  let intersectingRefs = 0;
  const hasOopifRefs = [...state.refs.values()].some((target) => Boolean(target.sessionId));
  const frameContexts = hasOopifRefs ? await collectFrameContexts(tabId) : null;
  const validate = () => {
    if (refStates.get(tabId) !== state || !snapshotRefLeaseCurrent(tabId, state))
      throw new Error("Screenshot annotation refs changed during observation; take a new snapshot.");
  };
  validate();
  for (const [ref, target] of state.refs.entries()) {
    validate();
    lookupRef(tabId, ref);
    const bounds = target.sessionId
      ? await rootPageBoundsForTarget(tabId, target, frameContexts)
      : toPageBounds(await backendNodeBounds(
          tabId,
          { id: target.frameId, sessionId: null },
          target.backendNodeId,
        ), rootViewport);
    if (target.sessionId) {
      if (!bounds) {
        skippedOopifRefs.push(ref);
        continue;
      }
      mappedOopifRefs.push(ref);
    }
    if (!bounds || !boundsIntersectViewport(bounds, viewport)) continue;
    intersectingRefs += 1;
    if (labels.length >= MAX_SCREENSHOT_ANNOTATIONS) continue;
    const placed = placeScreenshotAnnotation(
      ref,
      Math.max(captureClip.x + 2, bounds.left),
      Math.max(captureClip.y + 2, bounds.top),
      captureClip,
      occupied,
    );
    if (placed) labels.push(placed);
    else skippedOverlapRefs.push(ref);
  }
  validate();
  return {
    labels,
    mappedOopifRefs,
    skippedOopifRefs,
    skippedOverlapRefs,
    truncated: intersectingRefs > labels.length,
  };
}

async function injectScreenshotAnnotations(tabId: number, annotationData: ScreenshotAnnotationData): Promise<void> {
  const payload = JSON.stringify({
    hostId: SCREENSHOT_ANNOTATION_HOST_ID,
    labels: annotationData.labels,
  });
  await send(tabId, "Runtime.evaluate", {
    expression: `(() => {
      const data = ${payload};
      document.getElementById(data.hostId)?.remove();
      const root = document.documentElement || document.body;
      if (!root) return 0;
      const host = document.createElement('div');
      host.id = data.hostId;
      host.setAttribute('aria-hidden', 'true');
      Object.assign(host.style, {
        position: 'absolute', left: '0', top: '0', width: '0', height: '0',
        overflow: 'visible', pointerEvents: 'none', zIndex: '2147483647',
        contain: 'none'
      });
      for (const item of data.labels) {
        const label = document.createElement('div');
        label.textContent = item.ref;
        Object.assign(label.style, {
          position: 'absolute', left: item.x + 'px', top: item.y + 'px',
          transform: 'translate(-2px,-2px)', padding: '2px 5px', borderRadius: '5px',
          background: 'rgba(17, 20, 28, .90)', color: '#fff',
          border: '1px solid rgba(255,255,255,.88)',
          boxShadow: '0 1px 4px rgba(0,0,0,.42)',
          font: '700 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace',
          whiteSpace: 'nowrap', pointerEvents: 'none'
        });
        host.appendChild(label);
      }
      root.appendChild(host);
      return data.labels.length;
    })()`,
    returnByValue: true,
  });
}

async function removeScreenshotAnnotations(tabId: number): Promise<void> {
  await send(tabId, "Runtime.evaluate", {
    expression: `document.getElementById(${JSON.stringify(SCREENSHOT_ANNOTATION_HOST_ID)})?.remove(); true`,
    returnByValue: true,
  }).catch(() => {});
}

type ScreenshotRequestOptions = { tabId?: number; fullPage?: boolean; pixelDensity?: string; ref?: string | null; clip?: unknown; annotateRefs?: boolean };
async function browserScreenshot({
  tabId,
  fullPage = false,
  pixelDensity = "css-1x",
  ref,
  clip,
  annotateRefs = false,
}: ScreenshotRequestOptions = {}) {
  const explicitClip = normalizeScreenshotClip(clip);
  const specializedCount = [Boolean(fullPage), Boolean(ref), Boolean(explicitClip)].filter(Boolean).length;
  if (specializedCount > 1) {
    throw new Error("fullPage, ref and clip are mutually exclusive screenshot scopes.");
  }

  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Selected screenshot tab has an invalid Chrome tab ID.");
  }
  const sourceContext = ref ? captureRefContextSource(tab.id) : null;
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  await send(tab.id, "Page.bringToFront");

  const [metrics, dprResult] = await Promise.all([
    send(tab.id, "Page.getLayoutMetrics"),
    send(tab.id, "Runtime.evaluate", {
      expression: "window.devicePixelRatio || 1",
      returnByValue: true,
    }),
  ]);
  const devicePixelRatio = Math.max(0.5, Math.min(Number(dprResult?.result?.value) || 1, 4));
  if (!new Set(["css-1x", "device"]).has(pixelDensity)) {
    throw new Error(`Unsupported screenshot pixel density: ${String(pixelDensity)}`);
  }
  const captureScale = pixelDensity === "device" ? 1 : 1 / devicePixelRatio;
  const viewport = metrics?.cssLayoutViewport;
  const content = metrics?.cssContentSize;
  const rootViewport = checkedCdpViewportMetrics(metrics);

  let sourceKind = fullPage ? "full_page" : "viewport";
  let sourceRef = null;
  let sourceClip = null;
  if (ref) {
    const target = lookupScopeRef(tab.id, String(ref));
    const bounds = target.sessionId
      ? await rootPageBoundsForTarget(tab.id, target)
      : toPageBounds(await backendNodeBounds(
          tab.id,
          { id: target.frameId, sessionId: null },
          target.backendNodeId,
        ), rootViewport);
    if (!bounds) throw new Error(`Element has no safely mappable capturable box: ${String(ref)}`);
    sourceKind = "ref";
    sourceRef = String(ref);
    sourceClip = {
      x: Math.max(0, bounds.left),
      y: Math.max(0, bounds.top),
      width: Math.max(1, bounds.right - bounds.left),
      height: Math.max(1, bounds.bottom - bounds.top),
    };
  } else if (explicitClip) {
    sourceKind = "clip";
    sourceClip = explicitClip;
  }

  const source = sourceClip || (fullPage ? content : viewport);
  const width = Math.ceil(Number(source?.width || (source && "clientWidth" in source ? source.clientWidth : 0) || 0));
  const height = Math.ceil(Number(source?.height || (source && "clientHeight" in source ? source.clientHeight : 0) || 0));

  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("Unable to determine a valid screenshot viewport.");
  }
  const outputWidth = Math.ceil(width * devicePixelRatio * captureScale);
  const outputHeight = Math.ceil(height * devicePixelRatio * captureScale);
  if (
    width > MAX_SCREENSHOT_DIMENSION ||
    height > MAX_SCREENSHOT_DIMENSION ||
    outputWidth > MAX_SCREENSHOT_DIMENSION ||
    outputHeight > MAX_SCREENSHOT_DIMENSION
  ) {
    throw new Error(
      `Screenshot dimensions exceed the ${MAX_SCREENSHOT_DIMENSION}px safety limit: ${outputWidth}x${outputHeight}`,
    );
  }
  if (outputWidth * outputHeight > MAX_SCREENSHOT_AREA) {
    throw new Error(
      `Screenshot area exceeds the ${MAX_SCREENSHOT_AREA.toLocaleString()}px safety limit: ${outputWidth}x${outputHeight}`,
    );
  }

  const captureClip = {
    x: sourceClip ? Number(sourceClip.x) : fullPage ? 0 : Number(viewport?.pageX || 0),
    y: sourceClip ? Number(sourceClip.y) : fullPage ? 0 : Number(viewport?.pageY || 0),
    width,
    height,
    scale: captureScale,
  };
  let annotationData = null;
  if (annotateRefs) {
    annotationData = await buildScreenshotAnnotations(tab.id, captureClip, rootViewport);
    await injectScreenshotAnnotations(tab.id, annotationData);
  }
  let captured;
  try {
    captured = await send(tab.id, "Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: Boolean(fullPage || sourceClip),
      optimizeForSpeed: false,
      clip: captureClip,
    });
  } finally {
    if (annotateRefs) await removeScreenshotAnnotations(tab.id);
  }
  const data = cdpObject(captured)?.data;
  if (typeof data !== "string") throw new Error("Chrome returned an invalid screenshot payload.");
  if (!data) throw new Error("Chrome returned an empty screenshot.");
  const estimatedBytes = Math.floor((data.length * 3) / 4);
  if (estimatedBytes > MAX_SCREENSHOT_PNG_BYTES) {
    throw new Error(
      `Screenshot exceeds the ${MAX_SCREENSHOT_PNG_BYTES / 1024 / 1024} MB transport limit.`,
    );
  }

  scheduleDetach(tab.id);
  return {
    tab: { id: tab.id, windowId: tab.windowId, title: tab.title, url: redactTabUrl(tab.url), active: tab.active },
    screenshotVersion: SCREENSHOT_VERSION,
    source: sourceKind,
    ref: sourceRef,
    ...(sourceRef ? refOperationMetadata(tab.id, sourceContext, { validReason: "ref_screenshot_captured" }) : {}),
    clip: {
      x: captureClip.x,
      y: captureClip.y,
      width: captureClip.width,
      height: captureClip.height,
    },
    annotations: {
      requested: Boolean(annotateRefs),
      annotatedRefs: annotationData?.labels?.map((item) => item.ref) || [],
      mappedOopifRefs: annotationData?.mappedOopifRefs || [],
      skippedOopifRefs: annotationData?.skippedOopifRefs || [],
      skippedOverlapRefs: annotationData?.skippedOverlapRefs || [],
      truncated: Boolean(annotationData?.truncated),
    },
    fullPage: Boolean(fullPage),
    cssWidth: width,
    cssHeight: height,
    devicePixelRatio,
    captureScale,
    pixelDensity,
    pixelWidth: outputWidth,
    pixelHeight: outputHeight,
    mimeType: "image/png",
    data,
  };
}

async function browserFind({ tabId, query, role, exact = false }: { tabId?: number; query?: unknown; role?: unknown; exact?: boolean } = {}) {
  const needle = String(query || "").trim().toLocaleLowerCase();
  if (!needle) throw new Error("query is required");
  const roleNeedle = role ? String(role).trim().toLocaleLowerCase() : null;
  const snapshot = await browserSnapshot({ tabId, includeReadable: true, ...(roleNeedle ? { roles: [roleNeedle] } : {}) });
  if (snapshot.restricted) return { ...snapshot, query, role: role || null, exact: Boolean(exact), matches: [] };
  if (!Array.isArray(snapshot.elements)) throw new Error("Full snapshot elements are unavailable.");
  const matches = snapshot.elements.filter((element: ReadableSnapshotElement) => {
    if (roleNeedle && String(element.role || "").toLocaleLowerCase() !== roleNeedle) return false;
    const haystacks = [element.name, element.value].filter((value) => value != null).map((value) => String(value).toLocaleLowerCase());
    return haystacks.some((value) => exact ? value === needle : value.includes(needle));
  });
  return {
    tab: snapshot.tab,
    query: String(query),
    role: role || null,
    exact: Boolean(exact),
    count: matches.length,
    snapshotId: snapshot.snapshot?.id,
    documentGeneration: snapshot.snapshot?.documentGeneration,
    refContextValid: snapshot.refContextValid,
    freshSnapshotRequired: snapshot.freshSnapshotRequired,
    truncated: Boolean(snapshot.truncated),
    ...(snapshot.unavailableFrames ? { unavailableFrames: snapshot.unavailableFrames } : {}),
    matches,
  };
}

function normalizedReacquireField(value: unknown): string {
  return value == null ? "" : String(value).trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function sameReacquireFingerprint(source: ReadableSnapshotElement | null, candidate: ReadableSnapshotElement | null): boolean {
  return (
    source?.frameId === candidate?.frameId &&
    normalizedReacquireField(source?.role) === normalizedReacquireField(candidate?.role) &&
    normalizedReacquireField(source?.name) === normalizedReacquireField(candidate?.name) &&
    normalizedReacquireField(source?.value) === normalizedReacquireField(candidate?.value)
  );
}

async function browserReacquire({ tabId, oldRef, fromSnapshotId }: { tabId?: number; oldRef?: unknown; fromSnapshotId?: string } = {}) {
  const ref = String(oldRef || "");
  if (!/^@e\d+$/.test(ref)) throw new Error("oldRef must be a snapshot ref such as @e3");
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Reacquire requires a valid Chrome tab ID.");
  }
  const generation = currentDocumentGeneration(tab.id);
  const history = snapshotHistories.get(tab.id) || [];
  const sourceSnapshot = fromSnapshotId
    ? snapshotStateById(tab.id, String(fromSnapshotId))
    : [...history].reverse().find((item) => (
        item.retiredRefs?.includes(ref) || item.elements.some((element) => element.ref === ref)
      ));
  if (!sourceSnapshot) {
    throw new Error(`No bounded source snapshot contains ${ref}. Take a snapshot before attempting reacquire.`);
  }
  if (sourceSnapshot.documentGeneration !== generation) {
    return {
      reacquireVersion: REACQUIRE_VERSION,
      status: "stale_document",
      unique: false,
      confidence: "none",
      oldRef: ref,
      newRef: null,
      sourceSnapshotId: sourceSnapshot.id,
      targetSnapshotId: null,
      candidateCount: 0,
      refContextValid: false,
      freshSnapshotRequired: true,
      sourceDocumentGeneration: sourceSnapshot.documentGeneration,
      currentDocumentGeneration: generation,
    };
  }
  const source = sourceSnapshot.elements.find((element) => element.ref === ref);
  if (!source) throw new Error(`Source snapshot does not contain ref: ${ref}`);

  const fresh = await browserSnapshot({ tabId: tab.id, mode: "interactive" });
  if (fresh.restricted) throw new Error("Reacquire is unavailable on restricted browser pages.");
  if (!fresh.snapshot?.id || !Array.isArray(fresh.elements)) {
    throw new Error("Reacquire requires a full snapshot with a valid identity.");
  }
  const retained = fresh.elements.find((element: ReadableSnapshotElement) => element.ref === ref);
  if (retained) {
    return {
      reacquireVersion: REACQUIRE_VERSION,
      status: "retained",
      unique: true,
      confidence: "exact",
      oldRef: ref,
      newRef: ref,
      sourceSnapshotId: sourceSnapshot.id,
      targetSnapshotId: fresh.snapshot.id,
      candidateCount: 1,
      refContextValid: true,
      freshSnapshotRequired: false,
    };
  }

  const candidates = fresh.elements.filter((element: ReadableSnapshotElement) => element.ref && sameReacquireFingerprint(source, element));
  if (candidates.length === 1) {
    return {
      reacquireVersion: REACQUIRE_VERSION,
      status: "reacquired",
      unique: true,
      confidence: "high",
      oldRef: ref,
      newRef: candidates[0]!.ref,
      sourceSnapshotId: sourceSnapshot.id,
      targetSnapshotId: fresh.snapshot.id,
      candidateCount: 1,
      match: candidates[0],
      refContextValid: true,
      freshSnapshotRequired: false,
    };
  }
  return {
    reacquireVersion: REACQUIRE_VERSION,
    status: candidates.length === 0 ? "not_found" : "ambiguous",
    unique: false,
    confidence: "none",
    oldRef: ref,
    newRef: null,
    sourceSnapshotId: sourceSnapshot.id,
    targetSnapshotId: fresh.snapshot.id,
    candidateCount: candidates.length,
    candidateRefs: candidates.slice(0, 8).map((element: ReadableSnapshotElement) => element.ref),
    refContextValid: true,
    freshSnapshotRequired: false,
  };
}

function lookupRef(tabId: number, ref: string) {
  const state = refStates.get(tabId);
  if (!state) throw new Error("No active snapshot refs for this tab. Take a new snapshot first.");
  const generation = currentDocumentGeneration(tabId);
  const lease = attachedTabs.get(tabId);
  if (!snapshotRefLeaseCurrent(tabId, state)) {
    refStates.delete(tabId);
    throw new Error(`Snapshot ref is stale after document/frame navigation: ${ref}`);
  }
  const item = state.refs.get(ref);
  if (!item) throw new Error(`Snapshot ref not found: ${ref}`);
  if (item.documentGeneration !== generation) {
    refStates.delete(tabId);
    throw new Error(`Snapshot ref is stale after document/frame navigation: ${ref}`);
  }
  if (item.sessionId && (!lease?.sessions.has(item.sessionId) || lease.sessions.get(item.sessionId)?.targetId !== item.targetId)) {
    refStates.delete(tabId);
    throw new Error(`Snapshot ref belongs to a detached frame/session: ${ref}`);
  }
  return item;
}

function lookupScopeRef(tabId: number, ref: string) {
  const state = refStates.get(tabId);
  if (!state) throw new Error("No active snapshot refs for this tab. Take a new snapshot first.");
  const generation = currentDocumentGeneration(tabId);
  const lease = attachedTabs.get(tabId);
  if (!snapshotRefLeaseCurrent(tabId, state)) {
    refStates.delete(tabId);
    throw new Error(`Snapshot ref is stale after document/frame navigation: ${ref}`);
  }
  const item = state.refs.get(ref) || state.scopeRefs?.get(ref);
  if (!item) throw new Error(`Snapshot scope ref not found: ${ref}`);
  if (item.documentGeneration !== generation) {
    refStates.delete(tabId);
    throw new Error(`Snapshot ref is stale after document/frame navigation: ${ref}`);
  }
  if (item.sessionId && (!lease?.sessions.has(item.sessionId) || lease.sessions.get(item.sessionId)?.targetId !== item.targetId)) {
    refStates.delete(tabId);
    throw new Error(`Snapshot ref belongs to a detached frame/session: ${ref}`);
  }
  return item;
}

function quadCenter(quad: readonly number[]): { x: number; y: number } {
  if(quad.length<8||quad.slice(0,8).some(value=>!Number.isFinite(value)))throw new Error("Invalid browser geometry quad.");
  const xs = [quad[0]!, quad[2]!, quad[4]!, quad[6]!];
  const ys = [quad[1]!, quad[3]!, quad[5]!, quad[7]!];
  return {
    x: xs.reduce((sum, value) => sum + value, 0) / xs.length,
    y: ys.reduce((sum, value) => sum + value, 0) / ys.length,
  };
}

function quadPoint(quad: readonly number[], fx: number, fy: number): { x: number; y: number } {
  if(quad.length<8||quad.slice(0,8).some(value=>!Number.isFinite(value)))throw new Error("Invalid browser geometry quad.");
  const p0 = { x: quad[0]!, y: quad[1]! };
  const p1 = { x: quad[2]!, y: quad[3]! };
  const p2 = { x: quad[4]!, y: quad[5]! };
  const p3 = { x: quad[6]!, y: quad[7]! };
  const top = {
    x: p0.x + (p1.x - p0.x) * fx,
    y: p0.y + (p1.y - p0.y) * fx,
  };
  const bottom = {
    x: p3.x + (p2.x - p3.x) * fx,
    y: p3.y + (p2.y - p3.y) * fx,
  };
  return {
    x: top.x + (bottom.x - top.x) * fy,
    y: top.y + (bottom.y - top.y) * fy,
  };
}

function clickCandidatePoints(quad: readonly number[]): Array<{ x: number; y: number }> {
  const fractions = [0.5, 0.2, 0.8, 0.08, 0.92];
  const candidates = [];
  for (const fy of fractions) {
    for (const fx of fractions) {
      candidates.push({
        ...quadPoint(quad, fx, fy),
        distance: ((fx - 0.5) ** 2) + ((fy - 0.5) ** 2),
      });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance);
  return candidates.map(({ x, y }) => ({ x, y }));
}

async function verifiedClickablePoint(tabId: number, target: { backendNodeId: number; sessionId: string | null }, quad: readonly number[], ref: string, exactPoint?: { x: number; y: number }, options: { requireTopAncestry?: boolean; deferRelease?: (objectId:string,sessionId:string|null)=>void } = {}): Promise<{ x: number; y: number }> {
  let objectId = null;
  try {
    const resolved = await send(
      tabId,
      "DOM.resolveNode",
      { backendNodeId: target.backendNodeId },
      target.sessionId,
    );
    objectId = cdpResolvedObjectId(resolved);
    if (!objectId) throw new Error(`Element cannot be resolved for hit testing: ${ref}`);
    const result = await send(tabId, "Runtime.callFunctionOn", {
      objectId,
      functionDeclaration: `function(candidates, exact, requireTopAncestry) {
        if (exact && !this.isConnected) return null;
        const composedContains = (root, node) => {
          let current = node;
          while (current) {
            if (current === root) return true;
            if (current.parentNode) current = current.parentNode;
            else {
              const treeRoot = typeof current.getRootNode === "function" ? current.getRootNode() : null;
              current = treeRoot && treeRoot.host ? treeRoot.host : null;
            }
          }
          return false;
        };
        const frames = [];
        let doc = this.ownerDocument || document;
        // CDP box coordinates are relative to the target session viewport.
        // Same-origin frames share that session; OOPIFs start a new viewport.
        while (doc.defaultView) {
          const frame = doc.defaultView.frameElement;
          if (!frame) break;
          frames.unshift(frame);
          doc = frame.ownerDocument;
        }
        // A cross-origin frameElement can be null before reaching the
        // top-level viewport. That is not proof of an unobscured hit.
        if (requireTopAncestry && (!doc.defaultView || doc.defaultView !== doc.defaultView.top)) return null;
        for (const point of candidates) {
          let x = point.x, y = point.y, unobscured = true;
          for (const frame of frames) {
            let hit = frame.ownerDocument.elementFromPoint(x, y);
            // Follow the frame's actual shadow ancestry (including closed roots)
            // rather than accepting a retargeted host as proof of a hit.
            const roots = [];
            let root = frame.getRootNode();
            while (root && root.host) { roots.unshift(root); root = root.host.getRootNode(); }
            for (const shadow of roots) {
              if (hit !== shadow.host) break;
              hit = shadow.elementFromPoint(x, y);
            }
            const rect = frame.getBoundingClientRect();
            const sx = rect.width / frame.offsetWidth, sy = rect.height / frame.offsetHeight;
            if (hit !== frame || !(sx > 0 && sy > 0)) { unobscured = false; break; }
            const style = frame.ownerDocument.defaultView.getComputedStyle(frame);
            x = (x - rect.left) / sx - frame.clientLeft - (parseFloat(style.paddingLeft) || 0);
            y = (y - rect.top) / sy - frame.clientTop - (parseFloat(style.paddingTop) || 0);
          }
          if (!unobscured) continue;
          let hit = this.ownerDocument.elementFromPoint(x, y);
          if (exact) {
            const roots = [];
            let root = this.getRootNode();
            while (root && root.host) { roots.unshift(root); root = root.host.getRootNode(); }
            for (const shadow of roots) {
              if (hit !== shadow.host) break;
              hit = shadow.elementFromPoint(x, y);
            }
          }
          if (hit && (composedContains(this, hit) || (!exact && composedContains(hit, this)))) return point;
        }
        return null;
      }`,
      arguments: [{ value: exactPoint ? [exactPoint] : clickCandidatePoints(quad) }, { value: Boolean(exactPoint) }, { value: Boolean(options.requireTopAncestry) }],
      returnByValue: true,
      silent: true,
    }, target.sessionId);
    const point = cdpObject(result?.result?.value);
    if (typeof point?.x === "number" && Number.isFinite(point.x) && typeof point?.y === "number" && Number.isFinite(point.y)) return { x: point.x, y: point.y };
    throw new Error(`Element has no unobscured clickable point: ${ref}`);
  } finally {
    if (objectId) {
      if (options.deferRelease) options.deferRelease(objectId, target.sessionId);
      else await send(tabId, "Runtime.releaseObject", { objectId }, target.sessionId).catch(() => {});
    }
  }
}

function normalizeAgentCursorName(value: unknown): string {
  const normalized = String(value || DEFAULT_AGENT_CURSOR_NAME)
    .replace(/[\u0000-\u001f\u007f]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 32);
  return normalized || DEFAULT_AGENT_CURSOR_NAME;
}

type ViewEffect = "foreground" | "scroll_target" | "cursor_overlay" | "mouse_move" | "wheel" | "observe";
type BeforeViewEffect = (effect: Exclude<ViewEffect, "observe">) => Promise<void>;
async function showAgentCursor(tabId: number, point: { x: number; y: number }, sessionId: string | null, { pulse = false, agentName, beforeDispatch }: { pulse?: boolean; agentName?: string | null | undefined; beforeDispatch?: BeforeViewEffect } = {}) {
  if (!(await ensureAgentCursorEnabledLoaded())) return false;
  if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return false;
  const resolvedAgentName = agentName == null
    ? await ensureAgentCursorNameLoaded()
    : normalizeAgentCursorName(agentName);

  const payload = JSON.stringify({
    x: point.x,
    y: point.y,
    pulse: Boolean(pulse),
    hostId: AGENT_CURSOR_HOST_ID,
    agentName: resolvedAgentName,
    idleMs: AGENT_CURSOR_IDLE_MS,
  });
  const expression = `(() => {
    const data = ${payload};
    const root = document.documentElement || document.body;
    if (!root) return false;
    let host = document.getElementById(data.hostId);
    if (!host) {
      host = document.createElement('div');
      host.id = data.hostId;
      host.setAttribute('aria-hidden', 'true');
      Object.assign(host.style, {
        position: 'fixed', left: '0', top: '0', width: '180px', height: '52px',
        zIndex: '2147483647', pointerEvents: 'none', opacity: '0',
        contain: 'layout style', overflow: 'visible', transform: 'translate3d(0,0,0)'
      });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 28 28');
      svg.setAttribute('width', '28');
      svg.setAttribute('height', '28');
      svg.style.pointerEvents = 'none';
      svg.style.filter = 'drop-shadow(0 2px 4px rgba(16, 18, 27, .38))';
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M2 1 L2.2 22 L8.2 16.3 L12.5 26 L16.4 24.2 L12 14.9 L21 14.5 Z');
      path.setAttribute('fill', '#665cff');
      path.setAttribute('stroke', '#ffffff');
      path.setAttribute('stroke-width', '2');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
      const ring = document.createElement('div');
      ring.dataset.equinoxCursorRing = 'true';
      Object.assign(ring.style, {
        position: 'absolute', left: '-7px', top: '-8px', width: '18px', height: '18px',
        border: '2px solid rgba(102, 92, 255, 0.94)', borderRadius: '999px',
        opacity: '0', pointerEvents: 'none', boxSizing: 'border-box'
      });
      const label = document.createElement('div');
      label.dataset.equinoxCursorLabel = 'true';
      Object.assign(label.style, {
        position: 'absolute', left: '22px', top: '21px', display: 'inline-flex',
        alignItems: 'center', gap: '6px', maxWidth: '150px', padding: '4px 8px',
        borderRadius: '999px', background: 'rgba(102, 92, 255, .96)', color: '#ffffff',
        border: '1px solid rgba(255, 255, 255, .46)', boxShadow: '0 4px 14px rgba(55, 45, 170, .28)',
        font: '600 12px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        letterSpacing: '.01em', whiteSpace: 'nowrap', pointerEvents: 'none'
      });
      const dot = document.createElement('span');
      Object.assign(dot.style, {
        width: '7px', height: '7px', flex: '0 0 7px', borderRadius: '999px',
        background: '#ffffff', boxShadow: '0 0 0 3px rgba(255, 255, 255, .18)'
      });
      const name = document.createElement('span');
      name.dataset.equinoxCursorName = 'true';
      name.style.overflow = 'hidden';
      name.style.textOverflow = 'ellipsis';
      name.textContent = data.agentName;
      label.append(dot, name);
      host.append(svg, ring, label);
      root.appendChild(host);
    }
    const name = host.querySelector('[data-equinox-cursor-name]');
    if (name) name.textContent = data.agentName;
    if (host.__equinoxCursorHideTimer) clearTimeout(host.__equinoxCursorHideTimer);
    if (host.__equinoxCursorHideAnimation) {
      try { host.__equinoxCursorHideAnimation.cancel(); } catch {}
      host.__equinoxCursorHideAnimation = null;
    }
    const previous = host.__equinoxCursorPosition || {
      x: Math.max(4, data.x - 54),
      y: Math.max(4, data.y - 38),
    };
    const distance = Math.hypot(data.x - previous.x, data.y - previous.y);
    const duration = Math.max(100, Math.min(260, 90 + distance * 0.16));
    const from = 'translate3d(' + (previous.x - 2) + 'px,' + (previous.y - 1) + 'px,0)';
    const to = 'translate3d(' + (data.x - 2) + 'px,' + (data.y - 1) + 'px,0)';
    host.style.opacity = '1';
    host.animate([
      { transform: from, opacity: host.__equinoxCursorPosition ? 1 : 0.15 },
      { transform: to, opacity: 1 },
    ], { duration, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    host.style.transform = to;
    host.__equinoxCursorPosition = { x: data.x, y: data.y };
    if (data.pulse) {
      const ring = host.querySelector('[data-equinox-cursor-ring]');
      ring?.animate([
        { opacity: 0.88, transform: 'scale(.45)' },
        { opacity: 0, transform: 'scale(1.75)' },
      ], { duration: 300, delay: duration, easing: 'ease-out' });
    }
    host.__equinoxCursorHideTimer = setTimeout(() => {
      const fade = host.animate([
        { opacity: 1 },
        { opacity: 0 },
      ], { duration: 220, easing: 'ease-out', fill: 'forwards' });
      host.__equinoxCursorHideAnimation = fade;
      Promise.resolve(fade.finished).catch(() => {}).then(() => {
        if (host.__equinoxCursorHideAnimation !== fade) return;
        host.style.opacity = '0';
        host.__equinoxCursorHideAnimation = null;
      });
    }, duration + data.idleMs);
    return { duration };
  })()`;

  if (beforeDispatch) await beforeDispatch("cursor_overlay");
  const result = await send(tabId, "Runtime.evaluate", {
    expression,
    returnByValue: true,
    silent: true,
  }, sessionId).catch(() => null);
  const duration = Number(cdpObject(result?.result?.value)?.duration);
  if (Number.isFinite(duration)) await sleep(Math.min(duration, 260));
  return Boolean(result);
}

class PreparationDialogError extends Error {
  constructor(readonly dialog: NonNullable<ReturnType<typeof currentDialogRecord>>["dialog"], readonly snapshotId: string | null) {
    super("JavaScript dialog opened during click preparation; no click was sent.");
  }
}
async function moveAgentCursorToRef(tabId: number, ref: string, { pulse = false, agentName, beforeDispatch, dialogAfterSequence, requireTopAncestry = false, knownGuard }: {
  pulse?: boolean; agentName?: string | null | undefined; beforeDispatch?: BeforeViewEffect; dialogAfterSequence?: number; requireTopAncestry?: boolean; knownGuard?: KnownClickGuard;
} = {}) {
  const target = lookupRef(tabId, ref);
  const preparationSnapshotId = refStates.get(tabId)?.snapshotId || null;
  // Only mouse click preparation elects this dialog-aware path. A hover
  // or scroll event can open a modal before the primary press. Never send
  // the press just because an earlier preparation command settled.
  const prepare = async <T>(command: Promise<T>): Promise<T> => {
    if (dialogAfterSequence != null) {
      const dialog = await settleCommandOrDialog(tabId, command, dialogAfterSequence);
      if (dialog) throw new PreparationDialogError(dialog, preparationSnapshotId);
    }
    return command;
  };
  if (beforeDispatch) await beforeDispatch("foreground");
  await prepare(send(tabId, "Page.bringToFront"));
  if (beforeDispatch) await beforeDispatch("scroll_target");
  await prepare(send(tabId, "DOM.scrollIntoViewIfNeeded", { backendNodeId: target.backendNodeId }, target.sessionId));
  const box = await prepare(send(tabId, "DOM.getBoxModel", { backendNodeId: target.backendNodeId }, target.sessionId));
  const quad = box?.model?.border || box?.model?.content;
  if (!Array.isArray(quad) || quad.length < 8) throw new Error(`Element has no visible box: ${ref}`);
  const point = await prepare(verifiedClickablePoint(tabId, target, quad, ref, undefined, { requireTopAncestry }));
  await prepare(showAgentCursor(tabId, point, target.sessionId, { pulse, agentName, ...(beforeDispatch ? { beforeDispatch } : {}) }));
  if (knownGuard) {
    // A delayed mouse-move grant can change the hover surface without
    // changing the document or ref. The one granted move must be preceded
    // by fresh native AX and exact point evidence, not a guessed coordinate.
    await knownGuard.beforeEffect("mouse_move");
    await prepare(knownGuard.verifyName());
    const hit = await prepare(verifiedClickablePoint(tabId, target, [], ref, point,
      { requireTopAncestry: true, deferRelease: knownGuard.deferRelease }));
    if (hit.x !== point.x || hit.y !== point.y) throw new Error("Known-click hover target changed.");
    knownGuard.markMoveAttempt();
  } else if (beforeDispatch) {
    // A page can re-render during cursor animation. Re-prove the same
    // backend node and hit-test point before a scoped real mouse move.
    const fresh = await send(tabId, "DOM.getBoxModel", { backendNodeId: target.backendNodeId }, target.sessionId);
    const freshQuad = fresh?.model?.border || fresh?.model?.content;
    if (!Array.isArray(freshQuad) || freshQuad.length < 8) throw new Error("Observed view target geometry changed.");
    const freshPoint = await verifiedClickablePoint(tabId, target, freshQuad, ref, undefined, { requireTopAncestry });
    if (Math.abs(freshPoint.x - point.x) > 1 || Math.abs(freshPoint.y - point.y) > 1)
      throw new Error("Observed view target moved before input.");
    await beforeDispatch("mouse_move");
  }
  await prepare(send(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", ...point }, target.sessionId));
  return {
    target,
    point,
    preparationSnapshotId,
    frameId: target.frameId,
    sessionId: target.sessionId || null,
  };
}

// Form preparation is direct native-field input, not a pointer workflow.
// In particular, no foreground, scroll, hover, agent cursor or permissive
// semantic reacquisition occurs before a form dispatch.
async function strictFormTarget(tabId: number, ref: string, guard: FormDispatchGuard) {
  const target = lookupRef(tabId, ref);
  guard.validate(target);
  const live = await inspectLiveRef(tabId, ref);
  guard.validate(target);
  if (!live.exists || !live.visible || !live.enabled) throw new Error("Observed form target is no longer visible and enabled");
  return { target, point: null, frameId: target.frameId, sessionId: target.sessionId || null,
    effectiveRef: ref, actionabilityRecovered: false, actionabilityReason: "exact_native_form_control",
    revalidationAttempted: false, revalidatedSnapshotId: null, revalidatedRef: null,
    revalidationStatus: "not_needed", retryableStale: false };
}

function actionErrorMessage(error: unknown): string {
  return String(error && typeof error === "object" && "message" in error ? error.message || error : error || "");
}

function isDetachedNodeError(error: unknown) {
  const message = actionErrorMessage(error);
  return /Node is detached from document|detached from document|node.*detached|not attached to the document/i.test(message);
}

function isTransientRefActionabilityError(error: unknown) {
  const message = actionErrorMessage(error);
  return isDetachedNodeError(error)
    || /Could not compute box model|box model|Element has no visible box|No node with given id|Could not find node|Node with given id|Cannot find context|object.*not found/i.test(message);
}

async function moveAgentCursorToRefWithRevalidation(tabId: number, ref: string, { pulse = false, agentName, dialogAfterSequence }: {
  pulse?: boolean; agentName?: string | null | undefined; dialogAfterSequence?: number;
} = {}) {
  const sourceState = refStates.get(tabId) || null;
  const sourceSnapshotId = sourceState?.snapshotId || null;
  const sourceSnapshot = sourceSnapshotId ? snapshotStateById(tabId, sourceSnapshotId) : null;
  const sourceElement = sourceSnapshot?.elements?.find((element) => element.ref === ref) || null;
  const currentGeneration = currentDocumentGeneration(tabId);
  if (sourceState && sourceState.documentGeneration !== currentGeneration) {
    const currentTab = await workerTabs().get(tabId).catch(() => null);
    const samePage = Boolean(sourceState.url && currentTab?.url === sourceState.url);
    return {
      target: null,
      point: null,
      frameId: null,
      sessionId: null,
      effectiveRef: null,
      actionabilityRecovered: false,
      actionabilityReason: samePage ? "same_page_generation_churn" : "stale_after_navigation",
      revalidationAttempted: false,
      revalidatedSnapshotId: null,
      revalidatedRef: null,
      revalidationStatus: samePage ? "generation_churn" : "navigation_boundary",
      retryableStale: samePage,
    };
  }
  const attempt = async (candidateRef = ref) => ({
    ...(await moveAgentCursorToRef(tabId, candidateRef, { pulse, agentName, ...(dialogAfterSequence != null ? { dialogAfterSequence } : {}) })),
    effectiveRef: candidateRef,
  });

  try {
    return {
      ...(await attempt()),
      actionabilityRecovered: false,
      actionabilityReason: "clickable",
      revalidationAttempted: false,
      revalidatedSnapshotId: null,
      revalidatedRef: null,
      revalidationStatus: "not_needed",
      retryableStale: false,
    };
  } catch (error) {
    if (!isTransientRefActionabilityError(error)) throw error;
  }

  await sleep(60);
  try {
    return {
      ...(await attempt()),
      actionabilityRecovered: true,
      actionabilityReason: "bounded_retry",
      revalidationAttempted: true,
      revalidatedSnapshotId: null,
      revalidatedRef: null,
      revalidationStatus: "same_ref_retry",
      retryableStale: false,
    };
  } catch (error) {
    if (!isTransientRefActionabilityError(error)) throw error;
  }

  let revalidatedSnapshotId = null;
  let revalidationStatus = "not_found";
  if (
    sourceSnapshot &&
    sourceSnapshot.documentGeneration === currentDocumentGeneration(tabId) &&
    !sourceSnapshot.filters?.rootRef
  ) {
    try {
      const currentTab = await workerTabs().get(tabId).catch(() => null);
      if (!currentTab || (sourceState?.url && currentTab.url !== sourceState.url)) {
        return {
          target: null,
          point: null,
          frameId: null,
          sessionId: null,
          effectiveRef: null,
          actionabilityRecovered: false,
          actionabilityReason: "stale_after_navigation",
          revalidationAttempted: false,
          revalidatedSnapshotId: null,
          revalidatedRef: null,
          revalidationStatus: "navigation_boundary",
          retryableStale: false,
        };
      }
      const refreshed = await browserSnapshot({
        tabId,
        ...snapshotArgsFromBase(sourceSnapshot),
        output: "both",
      });
      revalidatedSnapshotId = refreshed?.snapshot?.id || null;
      let candidateRef = refStates.get(tabId)?.refs?.has(ref) ? ref : null;
      if (!candidateRef && sourceElement && Array.isArray(refreshed?.elements)) {
        const candidates = refreshed.elements.filter((element) => element.ref && sameReacquireFingerprint(sourceElement, element));
        if (candidates.length === 1) {
          candidateRef = candidates[0]!.ref ?? null;
          revalidationStatus = "semantic_reacquired";
        } else {
          revalidationStatus = candidates.length > 1 ? "ambiguous" : "not_found";
        }
      } else if (candidateRef) {
        revalidationStatus = "stable_ref_retained";
      }
      if (candidateRef) {
        try {
          return {
            ...(await attempt(candidateRef)),
            actionabilityRecovered: true,
            actionabilityReason: candidateRef === ref ? "snapshot_revalidated" : "semantic_reacquired",
            revalidationAttempted: true,
            revalidatedSnapshotId,
            revalidatedRef: candidateRef === ref ? null : candidateRef,
            revalidationStatus,
            retryableStale: false,
          };
        } catch (error) {
          if (!isTransientRefActionabilityError(error)) throw error;
          revalidationStatus = "replacement_became_stale";
        }
      }
    } catch (error) {
      if (!isTransientRefActionabilityError(error)) {
        // A refresh can race with a highly dynamic surface. Keep recovery fail-closed instead of leaking raw CDP errors.
      }
    }
  }

  return {
    target: null,
    point: null,
    frameId: null,
    sessionId: null,
    effectiveRef: null,
    actionabilityRecovered: false,
    actionabilityReason: "stale_or_rerendered",
    revalidationAttempted: true,
    revalidatedSnapshotId,
    revalidatedRef: null,
    revalidationStatus,
    retryableStale: false,
  };
}

function normalizeActionAfter(after: unknown, tabId: number | undefined, actionName = "action") {
  if (after == null) return null;
  if (typeof after !== "object" || Array.isArray(after)) throw new Error(`${actionName} after must be an object`);
  const payload = after as Record<string, unknown>;
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) {
    throw new Error(`${actionName} requires a valid Chrome tab id`);
  }
  const waitFor = payload.waitFor == null ? null : String(payload.waitFor);
  const snapshot = payload.snapshot == null ? null : String(payload.snapshot);
  if (waitFor && !new Set(["dom_stable", "network_idle", "semantic_ready", "text"]).has(waitFor)) {
    throw new Error(`Unsupported ${actionName} after.waitFor: ${waitFor}`);
  }
  if (snapshot && !new Set(["delta", "full"]).has(snapshot)) {
    throw new Error(`Unsupported ${actionName} after.snapshot: ${snapshot}`);
  }
  if (!waitFor && !snapshot) throw new Error(`${actionName} after requires waitFor and/or snapshot`);
  const waitText = payload.waitText;
  const textAdmission = waitFor === "text" ? scopedObservationAdmissions.get(payload) : undefined;
  if (waitFor === "text") {
    if (typeof waitText !== "string" || !waitText.trim() || waitText.length > 1_000) throw new Error("after.text must be nonblank literal text of at most 1000 characters");
    if (!liveObservationAdmission(textAdmission)) throw new Error("Exact Browser connection unavailable before text-conditioned action");
  } else if (waitText != null) throw new Error("after.text requires wait_for=text");

  const quietMs = Math.max(100, Math.min(Number(payload.quietMs) || 500, 5_000));
  const timeoutMs = Math.max(100, Math.min(Number(payload.timeoutMs) || 10_000, 60_000));
  const baseSnapshotId = refStates.get(tabId)?.snapshotId || null;
  const baseSnapshot = baseSnapshotId ? snapshotStateById(tabId, baseSnapshotId) : null;
  if (snapshot === "delta" && !baseSnapshot) {
    throw new Error(`${actionName} after.snapshot=delta requires a current snapshot base`);
  }
  if (snapshot && baseSnapshot?.filters?.rootRef) {
    throw new Error(`${actionName} compound snapshot does not support a root_ref base; take an unscoped snapshot first`);
  }
  const projection: SnapshotProjectionOverrides = {};
  if (payload.snapshotMode != null) projection.mode = normalizeSnapshotMode(payload.snapshotMode, true);
  if (payload.snapshotScope != null) projection.scope = normalizeSnapshotScope(payload.snapshotScope);
  if (payload.snapshotMaxNodes != null) {
    const value = Number(payload.snapshotMaxNodes);
    if (!Number.isInteger(value) || value < 1 || value > MAX_SNAPSHOT_ELEMENTS) {
      throw new Error(`${actionName} after.snapshotMaxNodes must be an integer between 1 and ${MAX_SNAPSHOT_ELEMENTS}`);
    }
    projection.maxNodes = value;
  }
  if (payload.snapshotQuery != null) {
    const value = String(payload.snapshotQuery).trim();
    if (!value || value.length > 1_000) throw new Error(`${actionName} after.snapshotQuery must be 1-1000 characters`);
    projection.query = value;
  }
  if (payload.snapshotRoles != null) {
    const normalized = normalizeSnapshotRoles(payload.snapshotRoles);
    projection.roles = normalized ? [...normalized].sort() : [];
  }
  if (Object.keys(projection).length > 0 && !snapshot) {
    throw new Error(`${actionName} after snapshot projection requires after.snapshot`);
  }
  if (snapshot === "delta" && Object.keys(projection).length > 0) {
    const inherited = snapshotArgsFromBase(baseSnapshot);
    const effective = { ...inherited, ...projection };
    const baseFilters = baseSnapshot?.filters || {};
    const expected = {
      mode: baseFilters.mode || "balanced",
      scope: baseFilters.scope || "document",
      maxNodes: Number(baseFilters.maxNodes) || MAX_SNAPSHOT_ELEMENTS,
      roles: Array.isArray(baseFilters.roles) ? [...baseFilters.roles].sort() : null,
      query: baseFilters.query || null,
    };
    const actual = {
      mode: effective.mode || "balanced",
      scope: effective.scope || "document",
      maxNodes: Number(effective.maxNodes) || MAX_SNAPSHOT_ELEMENTS,
      roles: Array.isArray(effective.roles) && effective.roles.length ? [...effective.roles].sort() : null,
      query: effective.query ? String(effective.query).trim().toLowerCase() : null,
    };
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`${actionName} after.snapshot=delta projection must match the current snapshot projection exactly`);
    }
  }
  return { waitFor, waitText: typeof waitText === "string" ? waitText : null, textAdmission,
    textDocumentGeneration: waitFor === "text" ? currentDocumentGeneration(tabId) : null,
    snapshot, quietMs, timeoutMs, baseSnapshotId, baseSnapshot, projection };
}

type SnapshotProjectionOverrides = {
  mode?: string;
  scope?: string;
  maxNodes?: number;
  roles?: string[];
  query?: string;
};
function snapshotArgsFromBase(baseSnapshot: SnapshotHistoryEntry | null, { delta = false, projection = {} }: { delta?: boolean; projection?: SnapshotProjectionOverrides } = {}) {
  const filters = baseSnapshot?.filters || {};
  return {
    mode: projection.mode || filters.mode || "balanced",
    scope: projection.scope || filters.scope || "document",
    maxNodes: Number(projection.maxNodes ?? filters.maxNodes) || MAX_SNAPSHOT_ELEMENTS,
    output: "compact",
    ...(Object.hasOwn(projection, "roles")
      ? (projection.roles?.length ? { roles: projection.roles } : {})
      : (Array.isArray(filters.roles) && filters.roles.length ? { roles: filters.roles } : {})),
    ...(Object.hasOwn(projection, "query")
      ? (projection.query ? { query: projection.query } : {})
      : (typeof filters.query === "string" && filters.query ? { query: filters.query } : {})),
    ...(filters.mainFrameOnly ? { mainFrameOnly: true } : {}),
    ...(filters.excludeAuxiliaryFrames ? { excludeAuxiliaryFrames: true } : {}),
    ...(filters.activeLayerOnly ? { activeLayerOnly: true } : {}),
    ...(typeof filters.frameId === "string" && filters.frameId ? { frameId: filters.frameId } : {}),
    ...(filters.pruneUnnamedRefs ? { pruneUnnamedRefs: true } : {}),
    ...(filters.sensitiveText === "redact" ? { sensitiveText: "redact" } : {}),
    ...(delta && baseSnapshot?.id ? { sinceSnapshotId: baseSnapshot.id } : {}),
  };
}

type NormalizedActionAfter = NonNullable<ReturnType<typeof normalizeActionAfter>>;
async function runActionAfter(tabId: number | undefined, config: NormalizedActionAfter | null, scope?: ScopedDocumentObservation) {
  if (!config) return null;
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) {
    throw new Error("Compound action requires a valid Chrome tab id");
  }
  const result: { ok: boolean; wait: unknown | null; snapshot: SnapshotProjectionResponse | null } = { ok: true, wait: null, snapshot: null };
  try {
    if (scope) await checkScopedDocument(scope);
    if (config.waitFor === "text") {
      if (!config.waitText || !config.textDocumentGeneration || !liveObservationAdmission(config.textAdmission)) throw new Error("Exact text observation context unavailable");
      result.wait = await browserWait({ tabId, text: config.waitText, timeoutMs: config.timeoutMs,
        textDocument: true, expectedDocumentGeneration: config.textDocumentGeneration }, config.textAdmission, scope);
    } else if (config.waitFor === "dom_stable") {
      const waitRequest = {
        tabId,
        domStable: true,
        quietMs: config.quietMs,
        timeoutMs: config.timeoutMs,
      };
      result.wait = await browserWait(waitRequest, undefined, scope);
    } else if (config.waitFor === "network_idle") {
      const waitRequest = {
        tabId,
        networkIdle: true,
        quietMs: config.quietMs,
        timeoutMs: config.timeoutMs,
      };
      result.wait = await browserWait(waitRequest, undefined, scope);
    } else if (config.waitFor === "semantic_ready") {
      const semanticProjection = snapshotArgsFromBase(config.baseSnapshot, { projection: config.projection });
      const waitRequest = {
        tabId,
        semanticReady: {
          ...(semanticProjection.query ? { query: semanticProjection.query } : {}),
          ...(Array.isArray(semanticProjection.roles) && semanticProjection.roles.length
            ? { roles: semanticProjection.roles }
            : {}),
          minNodes: 1,
        },
        quietMs: config.quietMs,
        timeoutMs: config.timeoutMs,
      };
      result.wait = await browserWait(waitRequest, undefined, scope);
    }
    if (scope) await checkScopedDocument(scope);
    if (scope && result.wait) {
      if (cdpObject(result.wait)?.tabId !== scope.tabId) throw new Error("Scoped wait returned a different tab.");
      result.wait = { ...cdpObject(result.wait), sameDocument: true, documentGeneration: scope.generation };
    }
  } catch (error) {
    return {
      ...result,
      ...(scope ? { wait: null } : {}),
      ok: false,
      failedStage: "wait",
      error: error instanceof Error ? error.message : String(error),
    };
  }
  try {
    if (scope) await checkScopedDocument(scope);
    if (config.waitFor === "text" && config.snapshot &&
        (!liveObservationAdmission(config.textAdmission) || currentDocumentGeneration(tabId) !== config.textDocumentGeneration))
      throw new Error("Document or connection changed after the matched text");
    if (config.snapshot === "delta") {
      result.snapshot = await browserSnapshot({
        tabId,
        ...snapshotArgsFromBase(config.baseSnapshot, { delta: true, projection: config.projection }),
      });
    } else if (config.snapshot === "full") {
      result.snapshot = await browserSnapshot({
        tabId,
        ...snapshotArgsFromBase(config.baseSnapshot, { projection: config.projection }),
      });
    }
    if (config.waitFor === "text" && result.snapshot &&
        (!liveObservationAdmission(config.textAdmission) || result.snapshot.tab?.id !== tabId ||
          result.snapshot.restricted || result.snapshot.delta?.reset || result.snapshot.snapshot?.documentGeneration !== config.textDocumentGeneration ||
          currentDocumentGeneration(tabId) !== config.textDocumentGeneration)) {
      if (scope && refStates.get(scope.tabId)?.snapshotId === result.snapshot.snapshot?.id) refStates.delete(scope.tabId);
      result.snapshot = null;
      throw new Error("Exact document snapshot unavailable after matched text");
    }
    if (scope) await checkScopedDocument(scope);
    if (scope && result.snapshot &&
        (result.snapshot.tab?.id !== scope.tabId || result.snapshot.restricted || result.snapshot.delta?.reset ||
          result.snapshot.snapshot?.documentGeneration !== scope.generation))
      throw new Error("Exact document snapshot unavailable after view action.");
  } catch (error) {
    if (scope && result.snapshot) {
      if (refStates.get(scope.tabId)?.snapshotId === result.snapshot.snapshot?.id) refStates.delete(scope.tabId);
      result.snapshot = null;
    }
    return {
      ...result,
      ok: false,
      failedStage: "snapshot",
      error: error instanceof Error ? error.message : String(error),
    };
  }
  return result;
}

function normalizeMouseButton(button: unknown = "left") {
  const value = String(button || "left").toLowerCase();
  if (!new Set(["left", "right", "middle"]).has(value)) throw new Error(`Unsupported mouse button: ${value}`);
  return value;
}

function mouseButtonsMask(button: string) {
  if (button === "right") return 2;
  if (button === "middle") return 4;
  return 1;
}

function normalizeInputModifiers(modifiers: unknown = []) {
  const list = modifiers == null ? [] : modifiers;
  if (!Array.isArray(list)) throw new Error("modifiers must be an array");
  let mask = 0;
  const normalized: string[] = [];
  for (const raw of list) {
    const value = String(raw || "").toLowerCase();
    if (!value) continue;
    if (value === "alt" || value === "option") mask |= 1;
    else if (value === "ctrl" || value === "control") mask |= 2;
    else if (value === "meta" || value === "cmd" || value === "command") mask |= 4;
    else if (value === "shift") mask |= 8;
    else throw new Error(`Unsupported input modifier: ${raw}`);
    if (!normalized.includes(value)) normalized.push(value);
  }
  return { mask, values: normalized };
}

async function dispatchNormalizedSemanticClick(
  tabId: number | undefined,
  target: { sessionId: string | null },
  point: { x: number; y: number },
  { clickCount = 1, button = "left", modifiers = [], delayMs = 0 }: { clickCount?: number; button?: string; modifiers?: unknown; delayMs?: number } = {},
) {
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) {
    throw new Error("Semantic click requires a valid Chrome tab id");
  }
  const requestedClickCount = Number(clickCount);
  if (![1, 2].includes(requestedClickCount)) throw new Error("clickCount must be 1 or 2");
  const requestedButton = normalizeMouseButton(button);
  const modifierInfo = normalizeInputModifiers(modifiers);
  const boundedDelayMs = Math.max(0, Math.min(Math.floor(Number(delayMs) || 0), 1_000));
  const dialogSequenceBefore = dialogSequence;
  let dialog = null;
  for (let currentClick = 1; currentClick <= requestedClickCount && !dialog; currentClick += 1) {
    const pressPromise = send(tabId, "Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...point,
      button: requestedButton,
      buttons: mouseButtonsMask(requestedButton),
      modifiers: modifierInfo.mask,
      clickCount: currentClick,
    }, target.sessionId);
    dialog = await settleCommandOrDialog(tabId, pressPromise, dialogSequenceBefore);
    if (dialog) break;
    if (boundedDelayMs > 0) await sleep(boundedDelayMs);
    const releasePromise = send(tabId, "Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...point,
      button: requestedButton,
      buttons: 0,
      modifiers: modifierInfo.mask,
      clickCount: currentClick,
    }, target.sessionId);
    dialog = await settleCommandOrDialog(tabId, releasePromise, dialogSequenceBefore);
  }
  return {
    dialog,
    clickCount: requestedClickCount,
    button: requestedButton,
    modifiers: modifierInfo.values,
    delayMs: boundedDelayMs,
  };
}

type BrowserClickOptions = {
  tabId?: number;
  ref?: string;
  agentName?: string | null | undefined;
  after?: unknown;
  clickCount?: number;
  button?: string;
  modifiers?: unknown;
  delayMs?: number;
};
type KnownClickGuard = {
  validate: () => void;
  beforeEffect: (effect: Exclude<ViewEffect, "observe"> | "press") => Promise<void>;
  verifyName: () => Promise<void>;
  deferRelease: (objectId: string, sessionId: string | null) => void;
  markMoveAttempt: () => void;
  markPrimaryAttempt: () => void;
};
class KnownClickPreDispatchError extends Error {
  constructor(readonly reason: string) { super(reason); }
}
async function browserClick({
  tabId,
  ref,
  agentName,
  after,
  clickCount = 1,
  button = "left",
  modifiers = [],
  delayMs = 0,
}: BrowserClickOptions = {}, guard?: KnownClickGuard) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Click requires a valid Chrome tab id");
  }
  if (typeof ref !== "string" || !ref) throw new Error("Click requires a snapshot ref");
  const afterConfig = normalizeActionAfter(after, tab.id, "click");
  const sourceContext = captureRefContextSource(tab.id);
  const requestedClickCount = Number(clickCount);
  if (![1, 2].includes(requestedClickCount)) throw new Error("clickCount must be 1 or 2");
  const requestedButton = normalizeMouseButton(button);
  const modifierInfo = normalizeInputModifiers(modifiers);
  const boundedDelayMs = Math.max(0, Math.min(Math.floor(Number(delayMs) || 0), 1_000));
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const tabCreationSequenceBefore = tabCreationSequence;
  const downloadCreationSequenceBefore = downloadCreationSequence;
  const existingDialog = currentDialogRecord(tab.id);
  if (existingDialog) {
    return {
      clickVersion: CLICK_VERSION,
      tabId: tab.id,
      ref,
      actionDispatched: false,
      primaryActionSucceeded: false,
      blockedByDialog: true,
      dialogOpened: existingDialog.dialog,
      button: requestedButton,
      modifiers: modifierInfo.values,
      delayMs: boundedDelayMs,
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: "blocked_by_dialog" } : null,
      ...refOperationMetadata(tab.id, sourceContext, { validReason: "blocked_by_dialog" }),
      tabCreationSequenceBefore,
      tabCreationSequenceAfter: tabCreationSequence,
      openedTabs: [],
      downloadCreationSequenceBefore,
      downloadCreationSequenceAfter: downloadCreationSequence,
      downloadCreationsObserved: 0,
      downloadsStartedTruncated: false,
      downloadsStarted: [],
    };
  }
  const dialogSequenceBefore = dialogSequence;
  const preparationBlocked = async (dialog: NonNullable<ReturnType<typeof currentDialogRecord>>["dialog"] | null, preparationSnapshotId: string | null) => {
    // A hover/scroll preparation can have UI effects, but no mouse press
    // was sent. Invalidate only the exact preparation observation.
    if (preparationSnapshotId && refStates.get(tab.id!)?.snapshotId === preparationSnapshotId) refStates.delete(tab.id!);
    const [openedTabs, downloadsStarted] = await Promise.all([
      discoverNewTabs(tabCreationSequenceBefore, tab.id!),
      discoverNewDownloads(downloadCreationSequenceBefore),
    ]);
    scheduleDetach(tab.id);
    return {
      clickVersion: CLICK_VERSION, actionabilityVersion: ACTIONABILITY_VERSION, tabId: tab.id, ref,
      actionDispatched: false, primaryActionSucceeded: false, outcomeUncertain: false, blockedByDialog: Boolean(dialog),
      preparationDispatched: true, preparationOutcome: dialog ? "dialog_opened_before_click" : "target_changed_before_click", dialogOpened: dialog,
      retryableStale: false, next: "Inspect the current tab before choosing a new action; the primary click was not sent.",
      button: requestedButton, modifiers: modifierInfo.values, delayMs: boundedDelayMs,
      compoundActionVersion: COMPOUND_ACTION_VERSION, after: afterConfig ? { ok: false, skipped: true, reason: dialog ? "blocked_by_dialog" : "target_changed_before_click" } : null,
      ...refOperationMetadata(tab.id, sourceContext, { invalidReason: dialog ? "dialog_during_click_preparation" : "target_changed_during_click_preparation" }),
      freshSnapshotRequired: true, refContextValid: false, currentSnapshotId: null,
      tabCreationSequenceBefore, tabCreationSequenceAfter: tabCreationSequence, openedTabs,
      downloadCreationSequenceBefore, downloadCreationSequenceAfter: downloadCreationSequence,
      downloadCreationsObserved: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore),
      downloadsStartedTruncated: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore) > downloadsStarted.length,
      downloadsStarted,
    };
  };
  let moved: Awaited<ReturnType<typeof moveAgentCursorToRefWithRevalidation>>;
  try {
    if (guard) {
      guard.validate();
      // A known locator is a single exact native match, never a fuzzy
      // retry/reacquire after preparation. Local permits each UI effect.
      moved = { ...(await moveAgentCursorToRef(tab.id, ref, { pulse: true, agentName,
        beforeDispatch: guard.beforeEffect, dialogAfterSequence: dialogSequenceBefore, requireTopAncestry: true, knownGuard: guard })),
        effectiveRef: ref, actionabilityRecovered: false, actionabilityReason: "exact_known_locator",
        revalidationAttempted: false, revalidatedSnapshotId: null, revalidatedRef: null,
        revalidationStatus: "not_needed", retryableStale: false };
    } else moved = await moveAgentCursorToRefWithRevalidation(tab.id, ref, { pulse: true, agentName, dialogAfterSequence: dialogSequenceBefore });
  } catch (error) {
    if (error instanceof PreparationDialogError) return preparationBlocked(error.dialog, error.snapshotId);
    const record = currentDialogRecord(tab.id);
    if (record && record.sequence > dialogSequenceBefore) return preparationBlocked(record.dialog, sourceContext.sourceSnapshotId);
    throw error;
  }
  const beforePressDialog = currentDialogRecord(tab.id);
  if (beforePressDialog && beforePressDialog.sequence > dialogSequenceBefore)
    return preparationBlocked(beforePressDialog.dialog, moved.revalidatedSnapshotId || sourceContext.sourceSnapshotId);
  if (!moved.target || !moved.point) {
    scheduleDetach(tab.id);
    return {
      clickVersion: CLICK_VERSION,
      actionabilityVersion: ACTIONABILITY_VERSION,
      tabId: tab.id,
      ref,
      actionDispatched: false,
      primaryActionSucceeded: false,
      outcomeUncertain: false,
      actionabilityRecovered: false,
      actionabilityReason: moved.actionabilityReason,
      revalidationAttempted: moved.revalidationAttempted,
      revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null,
      revalidationStatus: moved.revalidationStatus || null,
      retryableStale: Boolean(moved.retryableStale),
      button: requestedButton,
      modifiers: modifierInfo.values,
      delayMs: boundedDelayMs,
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: "primary_action_not_dispatched" } : null,
      refLifecycleVersion: REF_LIFECYCLE_VERSION,
      sourceSnapshotId: sourceContext.sourceSnapshotId,
      sourceDocumentGeneration: sourceContext.sourceDocumentGeneration,
      currentSnapshotId: moved.revalidatedSnapshotId || null,
      refContextValid: false,
      freshSnapshotRequired: true,
      refContextReason: moved.actionabilityReason,
      currentDocumentGeneration: currentDocumentGeneration(tab.id),
      tabCreationSequenceBefore,
      tabCreationSequenceAfter: tabCreationSequence,
      openedTabs: [],
      downloadCreationSequenceBefore,
      downloadCreationSequenceAfter: downloadCreationSequence,
      downloadCreationsObserved: 0,
      downloadsStartedTruncated: false,
      downloadsStarted: [],
    };
  }
  const { target, point, preparationSnapshotId } = moved;
  // Preparation can navigate, replace a target or shift the actual hit
  // surface via hover. Never silently reacquire after it has dispatched UI.
  const exactPreparationCurrent = () => {
    const state = refStates.get(tab.id);
    return Boolean(preparationSnapshotId && state?.snapshotId === preparationSnapshotId &&
      snapshotRefLeaseCurrent(tab.id, state) && moved.effectiveRef &&
      state.refs.get(moved.effectiveRef) === target);
  };
  if (!exactPreparationCurrent()) return preparationBlocked(null, preparationSnapshotId);
  // Obtain the one short press grant FIRST. A delayed Local grant can let
  // the DOM shift or an overlay appear without a navigation event. The final
  // native AX identity and exact point proof must come *after* that grant.
  if (guard) await guard.beforeEffect("press");
  try {
    if (guard) {
      guard.validate();
      const nameCheck = guard.verifyName();
      const observedDialog = await settleCommandOrDialog(tab.id, nameCheck, dialogSequenceBefore);
      if (observedDialog) return preparationBlocked(observedDialog, preparationSnapshotId);
      await nameCheck;
      guard.validate();
    }
    const hit = verifiedClickablePoint(tab.id, target, [], ref, point, guard ? { requireTopAncestry: true, deferRelease: guard.deferRelease } : {});
    const prepDialog = await settleCommandOrDialog(tab.id, hit, dialogSequenceBefore);
    if (prepDialog) return preparationBlocked(prepDialog, preparationSnapshotId);
    const verified = await hit;
    if (verified.x !== point.x || verified.y !== point.y)
      return preparationBlocked(null, preparationSnapshotId);
  } catch {
    const record = currentDialogRecord(tab.id);
    return preparationBlocked(record && record.sequence > dialogSequenceBefore ? record.dialog : null, preparationSnapshotId);
  }
  const finalDialog = currentDialogRecord(tab.id);
  if (finalDialog && finalDialog.sequence > dialogSequenceBefore) return preparationBlocked(finalDialog.dialog, preparationSnapshotId);
  if (!exactPreparationCurrent()) return preparationBlocked(null, preparationSnapshotId);
  // No awaited Local grant or object-release RPC after the final point.
  // The short already-admitted press grant and exact live source are checked
  // synchronously by markPrimaryAttempt immediately before native dispatch.
  let dialog = null;
  let dispatchStarted = false;
  let dispatchFailure = null;
  guard?.markPrimaryAttempt();
  try {
    dispatchStarted = true;
    const dispatched = await dispatchNormalizedSemanticClick(tab.id, target, point, {
      clickCount: requestedClickCount,
      button: requestedButton,
      modifiers: modifierInfo.values,
      delayMs: boundedDelayMs,
    });
    dialog = dispatched.dialog;
  } catch (error) {
    dispatchFailure = error;
  }

  const [openedTabs, downloadsStarted] = await Promise.all([
    discoverNewTabs(tabCreationSequenceBefore, tab.id),
    discoverNewDownloads(downloadCreationSequenceBefore),
  ]);

  if (dispatchFailure) {
    refStates.delete(tab.id);
    scheduleDetach(tab.id);
    return {
      clickVersion: CLICK_VERSION,
      actionabilityVersion: ACTIONABILITY_VERSION,
      tabId: tab.id,
      ref,
      point,
      actionDispatched: dispatchStarted,
      primaryActionSucceeded: false,
      outcomeUncertain: dispatchStarted,
      actionabilityRecovered: moved.actionabilityRecovered,
      actionabilityReason: dispatchStarted ? "post_dispatch_outcome_uncertain" : "stale_or_rerendered",
      revalidationAttempted: moved.revalidationAttempted,
      revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null,
      revalidationStatus: moved.revalidationStatus || null,
      retryableStale: false,
      clickCount: requestedClickCount,
      button: requestedButton,
      modifiers: modifierInfo.values,
      delayMs: boundedDelayMs,
      frameId: target.frameId,
      sessionScope: target.sessionId ? "child" : "root",
      dialogOpened: dialog || null,
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: "primary_action_outcome_uncertain" } : null,
      refLifecycleVersion: REF_LIFECYCLE_VERSION,
      sourceSnapshotId: sourceContext.sourceSnapshotId,
      sourceDocumentGeneration: sourceContext.sourceDocumentGeneration,
      currentSnapshotId: null,
      refContextValid: false,
      freshSnapshotRequired: true,
      refContextReason: "post_dispatch_outcome_uncertain",
      currentDocumentGeneration: currentDocumentGeneration(tab.id),
      tabCreationSequenceBefore,
      tabCreationSequenceAfter: tabCreationSequence,
      openedTabs,
      downloadCreationSequenceBefore,
      downloadCreationSequenceAfter: downloadCreationSequence,
      downloadCreationsObserved: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore),
      downloadsStartedTruncated: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore) > downloadsStarted.length,
      downloadsStarted,
    };
  }

  refStates.delete(tab.id);
  const afterResult = dialog || !afterConfig
    ? (afterConfig ? { ok: false, skipped: true, reason: "dialog_opened" } : null)
    : await runActionAfter(tab.id, afterConfig);
  scheduleActionDetach(tab.id, { afterResult });
  const refContext = refOperationMetadata(tab.id, sourceContext, {
    validReason: "compound_snapshot_created",
    invalidReason: dialog ? "dialog_opened" : "action_invalidated_snapshot",
  });
  return {
    clickVersion: CLICK_VERSION,
    tabId: tab.id,
    ref,
    point,
    actionDispatched: true,
    primaryActionSucceeded: true,
    outcomeUncertain: false,
    actionabilityRecovered: moved.actionabilityRecovered,
    actionabilityReason: moved.actionabilityReason,
    revalidationAttempted: moved.revalidationAttempted,
    revalidatedSnapshotId: moved.revalidatedSnapshotId,
    revalidatedRef: moved.revalidatedRef || null,
    revalidationStatus: moved.revalidationStatus || null,
    retryableStale: Boolean(moved.retryableStale),
    actionabilityVersion: ACTIONABILITY_VERSION,
    clickCount: requestedClickCount,
    button: requestedButton,
    modifiers: modifierInfo.values,
    delayMs: boundedDelayMs,
    frameId: target.frameId,
    sessionScope: target.sessionId ? "child" : "root",
    dialogOpened: dialog || null,
    compoundActionVersion: COMPOUND_ACTION_VERSION,
    after: afterResult,
    ...refContext,
    tabCreationSequenceBefore,
    tabCreationSequenceAfter: tabCreationSequence,
    openedTabs,
    downloadCreationSequenceBefore,
    downloadCreationSequenceAfter: downloadCreationSequence,
    downloadCreationsObserved: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore),
    downloadsStartedTruncated: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore) > downloadsStarted.length,
    downloadsStarted,
  };
}

// The public Local tool obtains a fresh complete unique native match
// first. This private command accepts only that exact ref/snapshot and one
// fixed sequence of existing pointer effects, with single-use Local grants.
// No locator search, semantic reacquisition, submit chain or arbitrary
// command is available through this admitted route.
type KnownClickRequest = { tabId: number; ref: string; snapshotId: string; documentGeneration: number;
  role: string; name: string; frameId: string; admissionToken: string };
async function browserClickKnown(args: KnownClickRequest, admission: ScopedObservationAdmission) {
  const { tabId, ref, snapshotId, documentGeneration, role, name, frameId, admissionToken } = args;
  const identity = { knownClickVersion: KNOWN_CLICK_VERSION, tabId, ref, sourceSnapshotId: snapshotId,
    sourceDocumentGeneration: documentGeneration, matchedFrameId: frameId };
  let preparationAttempted = false, primaryAttempted = false, source: ReturnType<typeof refStates.get>;
  const tabSequence = tabCreationSequence, downloadSequence = downloadCreationSequence;
  let scope: ScopedDocumentObservation, target: ReturnType<typeof lookupRef>;
  const denied = async (reason: string) => {
    if (preparationAttempted && refStates.get(tabId)?.snapshotId === snapshotId) refStates.delete(tabId);
    const [openedTabs, downloadsStarted] = preparationAttempted || primaryAttempted
      ? await Promise.all([discoverNewTabs(tabSequence, tabId), discoverNewDownloads(downloadSequence)]) : [[], []];
    const dialog = currentDialogRecord(tabId)?.dialog || null;
    scheduleDetach(tabId);
    return { ...identity, actionDispatched: primaryAttempted, primaryActionSucceeded: false, outcomeUncertain: primaryAttempted,
      preparationDispatched: preparationAttempted, preparationOutcome: reason,
      blockedByDialog: Boolean(dialog && !primaryAttempted), dialogOpened: dialog, retryableStale: false,
      ...refOperationMetadata(tabId, { sourceSnapshotId: snapshotId, sourceDocumentGeneration: documentGeneration }, { invalidReason: reason }),
      currentSnapshotId: null, refContextValid: false, freshSnapshotRequired: true,
      tabCreationSequenceBefore: tabSequence, tabCreationSequenceAfter: tabCreationSequence, openedTabs,
      downloadCreationSequenceBefore: downloadSequence, downloadCreationSequenceAfter: downloadCreationSequence,
      downloadCreationsObserved: Math.max(0, downloadCreationSequence - downloadSequence),
      downloadsStartedTruncated: Math.max(0, downloadCreationSequence - downloadSequence) > downloadsStarted.length, downloadsStarted,
      next: primaryAttempted ? "Inspect the exact tab; do not replay the possibly dispatched click." :
        "Inspect the exact tab or dialog; the primary click was not sent." };
  };
  const validate = () => {
    if (!liveObservationAdmission(admission) || !source || attachedTabs.get(tabId) !== source.debuggerLease ||
        source.sessionRevision !== attachedTabs.get(tabId)?.sessionRevision ||
        currentDocumentGeneration(tabId) !== documentGeneration || refStates.get(tabId) !== source ||
        source.snapshotId !== snapshotId || source.refs.get(ref) !== target || lookupRef(tabId, ref) !== target)
      throw new Error("Exact known-click observation changed.");
  };
  const verifyName = async () => {
    validate();
    const result = await send(tabId, "Accessibility.queryAXTree", { backendNodeId: target.backendNodeId, accessibleName: name }, target.sessionId);
    validate();
    const native = result.nodes.filter(node => node.ignored === false && node.backendDOMNodeId === target.backendNodeId &&
      node.name?.value === name && typeof node.role?.value === "string" && node.role.value.toLowerCase() === role);
    if (native.length !== 1 || axProperty(native[0]!, "disabled") === true)
      throw new Error("Exact native accessibility identity changed.");
  };
  try {
    if (Object.keys(args).length !== 8 || !Number.isSafeInteger(tabId) || tabId < 1 ||
        !Number.isSafeInteger(documentGeneration) || documentGeneration < 1 ||
        typeof snapshotId !== "string" || snapshotId.length > 240 || !snapshotId.startsWith(`${tabId}:${documentGeneration}:`) ||
        typeof ref !== "string" || !/^@e\d+$/u.test(ref) ||
        typeof role !== "string" || !role || role.length > 100 || role !== role.trim().toLowerCase() ||
        typeof name !== "string" || !name.trim() || name.length > 500 ||
        typeof frameId !== "string" || !frameId || frameId.length > 200 ||
        typeof admissionToken !== "string" || !/^[a-f0-9-]{36}$/iu.test(admissionToken) ||
        !liveObservationAdmission(admission)) return denied("known_click_admission_invalid");
    const tab = await chooseTab(tabId);
    scope = scopedDocumentObservation(tab, admission);
    if (scope.generation !== documentGeneration || tab.id !== tabId) return denied("source_document_changed");
    source = refStates.get(tabId);
    target = lookupRef(tabId, ref);
    const proof = source?.knownLocatorProof;
    if (source?.snapshotId !== snapshotId || source.documentGeneration !== documentGeneration ||
        proof?.complete !== true || proof.nativeMatchCount !== 1 || proof.role !== role || proof.name !== name ||
        (proof.frameId != null && proof.frameId !== frameId) ||
        target.role.toLowerCase() !== role || target.name !== name || target.frameId !== frameId)
      return denied("source_snapshot_or_locator_changed");
    // The OOPIF session viewport cannot prove all ancestor compositor
    // hit surfaces in the root. Do not approximate the cross-origin hit.
    if (target.sessionId) return denied("cross_process_locator_hit_unavailable");
    await checkScopedDocument(scope);
    validate();
    // Native AX proof before any UI; fixed exact backend, not page eval.
    if (currentDialogRecord(tabId)) return denied("blocked_by_dialog");
    const initialDialogSequence = dialogSequence;
    const enableDom = send(tabId, "DOM.enable", {}, target.sessionId);
    if (await settleCommandOrDialog(tabId, enableDom, initialDialogSequence)) return denied("blocked_by_dialog");
    await enableDom;
    validate();
    const nameCheck = verifyName();
    if (await settleCommandOrDialog(tabId, nameCheck, initialDialogSequence)) return denied("blocked_by_dialog");
    await nameCheck;
  } catch {
    return denied("source_snapshot_or_locator_changed");
  }
  let effectIndex = 0;
  type PointGrant = { expiresAt: number; deadline: number };
  const pointGrants: Partial<Record<"mouse_move" | "press", PointGrant>> = {};
  const consumePointGrant = (effect: "mouse_move" | "press") => {
    validate();
    const grant = pointGrants[effect];
    if (!grant || Date.now() >= grant.expiresAt || performance.now() >= grant.deadline || currentDialogRecord(tabId))
      throw new KnownClickPreDispatchError(`known_click_${effect}_grant_expired_or_target_changed`);
    delete pointGrants[effect];
  };
  const deferredHitReleases: { objectId: string; sessionId: string | null }[] = [];
  let releaseStarted = false;
  const releaseHitObject = async (objectId: string, sessionId: string | null) => {
    if (source && attachedTabs.get(tabId) === source.debuggerLease && liveObservationAdmission(admission))
      await send(tabId, "Runtime.releaseObject", { objectId }, sessionId).catch(() => {});
  };
  const beforeEffect: KnownClickGuard["beforeEffect"] = async effect => {
    await checkScopedDocument(scope);
    validate();
    if (currentDialogRecord(tabId)) throw new Error("Dialog blocks known-click preparation.");
    const response = cdpObject(await requestLocalAction("view_action.admit_effect", {
      token: admissionToken, tabId, method: "click_known", ref, sourceSnapshotId: snapshotId,
      documentGeneration, effectIndex, effect,
    }, { timeoutMs: 2_000 }));
    if (response?.admitted !== true || response.effectIndex !== effectIndex || response.effect !== effect)
      throw new Error("Local known-click effect admission denied.");
    effectIndex++;
    // Revalidate synchronously after the one-time Local grant. In-flight
    // old connection/identity cannot inherit a new authorization.
    validate();
    if (currentDialogRecord(tabId)) throw new Error("Dialog blocks known-click preparation.");
    if (effect === "mouse_move" || effect === "press") {
      const now = Date.now();
      const expiry = response.validUntil;
      if (typeof expiry !== "number" || !Number.isSafeInteger(expiry) || expiry <= now || expiry > now + KNOWN_CLICK_EFFECT_GRANT_MS)
        throw new KnownClickPreDispatchError(`known_click_${effect}_grant_expired_or_invalid`);
      pointGrants[effect] = { expiresAt: expiry, deadline: performance.now() + (expiry - now) };
    } else preparationAttempted = true;
  };
  try {
    const result = await browserClick({ tabId, ref }, { validate, beforeEffect, verifyName,
      deferRelease: (objectId, sessionId) => {
        // A modal may settle the outer operation before the native read
        // itself returns. Release late objects on the same surviving lease.
        if (releaseStarted) void releaseHitObject(objectId, sessionId);
        else deferredHitReleases.push({objectId, sessionId});
      },
      markMoveAttempt: () => {
        consumePointGrant("mouse_move");
        preparationAttempted = true;
      },
      markPrimaryAttempt: () => {
        if (primaryAttempted) throw new KnownClickPreDispatchError("known_click_press_already_attempted");
        consumePointGrant("press");
        primaryAttempted = true;
      } });
    // Never overwrite a contradictory actual dispatch identity with the
    // requested one. The primary attempt is already an uncertain effect.
    if (result.actionDispatched !== primaryAttempted ||
        (primaryAttempted && (result.sourceSnapshotId !== snapshotId || result.sourceDocumentGeneration !== documentGeneration)))
      return denied("known_click_receipt_identity_changed");
    // browserClick's existing dialog receipt may not carry outcomeUncertain
    // when nothing was sent. This wrapper knows the primary attempt flag.
    return { ...result, ...identity,
      outcomeUncertain: "outcomeUncertain" in result ? result.outcomeUncertain : primaryAttempted,
      ...(preparationAttempted ? { preparationDispatched: true } : {}) };
  } catch (error) { return denied(error instanceof KnownClickPreDispatchError ? error.reason : "known_click_effect_or_target_changed"); }
  finally {
    // Temporary hit-test objects are best-effort cleanup on the same
    // surviving lease, not part of the action receipt. A hung CDP release
    // must not delay or turn a known outcome into a transport timeout.
    releaseStarted = true;
    for (const {objectId, sessionId} of deferredHitReleases)
      void releaseHitObject(objectId, sessionId);
  }
}

async function browserDoubleClick(args = {}) {
  const result = await browserClick({ ...args, clickCount: 2 });
  return {
    ...result,
    doubleClickVersion: DOUBLE_CLICK_VERSION,
  };
}

type BrowserDragPoint = { x: number; y: number };
type Html5DragRequest = {
  tab: WorkerTab;
  sourceRefValue: string;
  targetRefValue: string;
  sourceTarget: ReturnType<typeof lookupRef>;
  sourcePoint: BrowserDragPoint;
  targetPoint: BrowserDragPoint;
  stepCount: number;
  boundedDurationMs: number;
  dialogSequenceBefore: number;
  tabCreationSequenceBefore: number;
  downloadCreationSequenceBefore: number;
};
async function performHtml5Drag({
  tab,
  sourceRefValue,
  targetRefValue,
  sourceTarget,
  sourcePoint,
  targetPoint,
  stepCount,
  boundedDurationMs,
  dialogSequenceBefore,
  tabCreationSequenceBefore,
  downloadCreationSequenceBefore,
}: Html5DragRequest) {
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("HTML5 drag requires a valid Chrome tab id");
  }
  const interceptState = beginHtml5DragIntercept(tab.id);
  const stepDelay = Math.max(0, Math.floor(boundedDurationMs / stepCount));
  let interceptEnabled = false;
  let pointerDown = false;
  let actionDispatched = false;
  let dialog = null;
  let dragData = null;
  let dragDataSummary = null;
  let dropDispatched = false;
  try {
    await send(tab.id, "Input.setInterceptDrags", { enabled: true });
    interceptEnabled = true;
    interceptState.armed = true;
    const pressPromise = send(tab.id, "Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...sourcePoint,
      button: "left",
      buttons: 1,
      clickCount: 1,
    });
    dialog = await settleCommandOrDialog(tab.id, pressPromise, dialogSequenceBefore);
    if (!dialog) {
      pointerDown = true;
      actionDispatched = true;
      for (let index = 1; index <= stepCount && !interceptState.settled; index += 1) {
        const progress = index / stepCount;
        const point = {
          x: sourcePoint.x + (targetPoint.x - sourcePoint.x) * progress,
          y: sourcePoint.y + (targetPoint.y - sourcePoint.y) * progress,
        };
        const movePromise = send(tab.id, "Input.dispatchMouseEvent", {
          type: "mouseMoved",
          ...point,
          button: "left",
          buttons: 1,
        });
        dialog = await settleCommandOrDialog(tab.id, movePromise, dialogSequenceBefore);
        if (dialog) break;
        if (stepDelay > 0 && index < stepCount && !interceptState.settled) await sleep(stepDelay);
      }
      if (!dialog && !interceptState.settled) {
        const repeatMovePromise = send(tab.id, "Input.dispatchMouseEvent", {
          type: "mouseMoved",
          ...targetPoint,
          button: "left",
          buttons: 1,
        });
        dialog = await settleCommandOrDialog(tab.id, repeatMovePromise, dialogSequenceBefore);
      }
      if (!dialog) {
        const intercepted = normalizeHtml5DragData(await interceptState.promise);
        dragData = intercepted.data;
        dragDataSummary = intercepted.summary;
        await send(tab.id, "Input.dispatchDragEvent", { type: "dragEnter", ...targetPoint, data: dragData });
        await send(tab.id, "Input.dispatchDragEvent", { type: "dragOver", ...targetPoint, data: dragData });
        await send(tab.id, "Input.dispatchDragEvent", { type: "dragOver", ...targetPoint, data: dragData });
        await send(tab.id, "Input.dispatchDragEvent", { type: "drop", ...targetPoint, data: dragData });
        dropDispatched = true;
      }
    }
  } catch (error) {
    if (dragData && !dropDispatched) {
      await send(tab.id, "Input.dispatchDragEvent", {
        type: "dragCancel",
        ...targetPoint,
        data: dragData,
      }).catch(() => {});
    }
    await send(tab.id, "Input.cancelDragging", {}).catch(() => {});
    throw error;
  } finally {
    rejectPendingHtml5DragIntercept(tab.id, "HTML5 drag interception was cancelled before completion");
    if (pointerDown) {
      await send(tab.id, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        ...targetPoint,
        button: "left",
        buttons: 0,
        clickCount: 1,
      }).catch(() => {});
    }
    if (interceptEnabled) await send(tab.id, "Input.setInterceptDrags", { enabled: false }).catch(() => {});
    if (actionDispatched) refStates.delete(tab.id);
    scheduleDetach(tab.id, 250);
  }

  const [openedTabs, downloadsStarted] = await Promise.all([
    discoverNewTabs(tabCreationSequenceBefore, tab.id),
    discoverNewDownloads(downloadCreationSequenceBefore),
  ]);
  return {
    html5DragVersion: HTML5_DRAG_VERSION,
    mode: "html5",
    tabId: tab.id,
    sourceRef: sourceRefValue,
    targetRef: targetRefValue,
    sourcePoint,
    targetPoint,
    frameId: sourceTarget.frameId,
    sessionScope: "root",
    steps: stepCount,
    durationMs: boundedDurationMs,
    actionDispatched,
    dropDispatched,
    dragDataSummary,
    dialogOpened: dialog || null,
    tabCreationSequenceBefore,
    tabCreationSequenceAfter: tabCreationSequence,
    openedTabs,
    downloadCreationSequenceBefore,
    downloadCreationSequenceAfter: downloadCreationSequence,
    downloadCreationsObserved: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore),
    downloadsStartedTruncated: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore) > downloadsStarted.length,
    downloadsStarted,
  };
}

function pointInsideViewport(point: BrowserDragPoint | null, viewport: { x: number; y: number; width: number; height: number } | null): boolean {
  if (!point || !viewport) return false;
  return (
    point.x >= viewport.x &&
    point.y >= viewport.y &&
    point.x <= viewport.x + viewport.width &&
    point.y <= viewport.y + viewport.height
  );
}

type BrowserDragOptions = {
  tabId?: number;
  sourceRef?: string;
  targetRef?: string;
  mode?: string;
  steps?: number;
  durationMs?: number;
  agentName?: string | null | undefined;
  after?: unknown;
};
async function browserDrag({ tabId, sourceRef, targetRef, mode = "pointer", steps = 8, durationMs = 350, agentName, after }: BrowserDragOptions = {}) {
  const sourceRefValue = String(sourceRef || "");
  const targetRefValue = String(targetRef || "");
  const dragMode = String(mode || "pointer").toLowerCase();
  if (!/^@e\d+$/.test(sourceRefValue) || !/^@e\d+$/.test(targetRefValue)) {
    throw new Error("sourceRef and targetRef must be snapshot refs such as @e3");
  }
  if (!new Set(["pointer", "html5"]).has(dragMode)) throw new Error(`Unsupported drag mode: ${dragMode}`);
  if (sourceRefValue === targetRefValue) throw new Error("Semantic drag requires different sourceRef and targetRef values");

  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Semantic drag requires a valid Chrome tab id");
  }
  const afterConfig = normalizeActionAfter(after, tab.id, "drag");
  const sourceContext = captureRefContextSource(tab.id);
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const sourceTarget = lookupRef(tab.id, sourceRefValue);
  const destinationTarget = lookupRef(tab.id, targetRefValue);
  if (
    sourceTarget.frameId !== destinationTarget.frameId ||
    (sourceTarget.sessionId || null) !== (destinationTarget.sessionId || null)
  ) {
    throw new Error("Semantic drag is limited to source and target refs in the same frame");
  }
  if (sourceTarget.sessionId || destinationTarget.sessionId) {
    throw new Error("Semantic drag for OOPIF targets is not supported safely yet; use refs in the root session");
  }

  const existingDialog = currentDialogRecord(tab.id);
  if (existingDialog) {
    return {
      ...(dragMode === "html5" ? { html5DragVersion: HTML5_DRAG_VERSION } : { pointerDragVersion: POINTER_DRAG_VERSION }),
      mode: dragMode,
      tabId: tab.id,
      sourceRef: sourceRefValue,
      targetRef: targetRefValue,
      actionDispatched: false,
      blockedByDialog: true,
      dialogOpened: existingDialog.dialog,
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: "blocked_by_dialog" } : null,
      ...refOperationMetadata(tab.id, sourceContext, { validReason: "blocked_by_dialog" }),
    };
  }

  const stepCount = Math.max(2, Math.min(Math.floor(Number(steps) || 8), 32));
  const boundedDurationMs = Math.max(100, Math.min(Math.floor(Number(durationMs) || 350), 2_000));
  const tabCreationSequenceBefore = tabCreationSequence;
  const downloadCreationSequenceBefore = downloadCreationSequence;
  const dialogSequenceBefore = dialogSequence;
  const moved = await moveAgentCursorToRef(tab.id, sourceRefValue, { pulse: true, agentName });
  const targetPointInfo = await refPoint(tab.id, targetRefValue);
  const metrics = await send(tab.id, "Page.getLayoutMetrics");
  const rawViewport = metrics?.cssLayoutViewport;
  const viewport = rawViewport
    ? {
        x: 0,
        y: 0,
        width: Number(rawViewport.clientWidth || rawViewport.width || 0),
        height: Number(rawViewport.clientHeight || rawViewport.height || 0),
      }
    : null;
  if (!pointInsideViewport(targetPointInfo.point, viewport)) {
    throw new Error("Semantic drag target must be visible in the current viewport; scroll first and take a fresh snapshot");
  }

  const sourcePoint = moved.point;
  const targetPoint = targetPointInfo.point;
  if (dragMode === "html5") {
    const result = await performHtml5Drag({
      tab,
      sourceRefValue,
      targetRefValue,
      sourceTarget,
      sourcePoint,
      targetPoint,
      stepCount,
      boundedDurationMs,
      dialogSequenceBefore,
      tabCreationSequenceBefore,
      downloadCreationSequenceBefore,
    });
    const afterResult = result.dialogOpened || !afterConfig
      ? (afterConfig ? { ok: false, skipped: true, reason: "dialog_opened" } : null)
      : await runActionAfter(tab.id, afterConfig);
    scheduleActionDetach(tab.id, { afterResult });
    const refContext = refOperationMetadata(tab.id, sourceContext, {
      validReason: "compound_snapshot_created",
      invalidReason: result.dialogOpened ? "dialog_opened" : "action_invalidated_snapshot",
    });
    return {
      ...result,
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterResult,
      ...refContext,
    };
  }

  const stepDelay = Math.max(0, Math.floor(boundedDurationMs / stepCount));
  let dialog = null;
  let pointerDown = false;
  let actionDispatched = false;
  try {
    const pressPromise = send(tab.id, "Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...sourcePoint,
      button: "left",
      buttons: 1,
      clickCount: 1,
    });
    dialog = await settleCommandOrDialog(tab.id, pressPromise, dialogSequenceBefore);
    if (!dialog) {
      pointerDown = true;
      actionDispatched = true;
      for (let index = 1; index <= stepCount; index += 1) {
        const progress = index / stepCount;
        const point = {
          x: sourcePoint.x + (targetPoint.x - sourcePoint.x) * progress,
          y: sourcePoint.y + (targetPoint.y - sourcePoint.y) * progress,
        };
        const movePromise = send(tab.id, "Input.dispatchMouseEvent", {
          type: "mouseMoved",
          ...point,
          button: "left",
          buttons: 1,
        });
        dialog = await settleCommandOrDialog(tab.id, movePromise, dialogSequenceBefore);
        if (dialog) break;
        if (stepDelay > 0 && index < stepCount) await sleep(stepDelay);
      }
    }
    if (!dialog && pointerDown) {
      const releasePromise = send(tab.id, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        ...targetPoint,
        button: "left",
        buttons: 0,
        clickCount: 1,
      });
      dialog = await settleCommandOrDialog(tab.id, releasePromise, dialogSequenceBefore);
      pointerDown = false;
    }
  } finally {
    if (pointerDown) {
      await send(tab.id, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        ...targetPoint,
        button: "left",
        buttons: 0,
        clickCount: 1,
      }).catch(() => {});
    }
    if (actionDispatched) refStates.delete(tab.id);
    scheduleDetach(tab.id, 250);
  }

  const [openedTabs, downloadsStarted] = await Promise.all([
    discoverNewTabs(tabCreationSequenceBefore, tab.id),
    discoverNewDownloads(downloadCreationSequenceBefore),
  ]);
  const afterResult = dialog || !afterConfig
    ? (afterConfig ? { ok: false, skipped: true, reason: "dialog_opened" } : null)
    : await runActionAfter(tab.id, afterConfig);
  scheduleActionDetach(tab.id, { afterResult });
  const refContext = refOperationMetadata(tab.id, sourceContext, {
    validReason: "compound_snapshot_created",
    invalidReason: dialog ? "dialog_opened" : "action_invalidated_snapshot",
  });
  return {
    pointerDragVersion: POINTER_DRAG_VERSION,
    mode: "pointer",
    tabId: tab.id,
    sourceRef: sourceRefValue,
    targetRef: targetRefValue,
    sourcePoint,
    targetPoint,
    frameId: sourceTarget.frameId,
    sessionScope: "root",
    steps: stepCount,
    durationMs: boundedDurationMs,
    actionDispatched,
    dialogOpened: dialog || null,
    compoundActionVersion: COMPOUND_ACTION_VERSION,
    after: afterResult,
    ...refContext,
    tabCreationSequenceBefore,
    tabCreationSequenceAfter: tabCreationSequence,
    openedTabs,
    downloadCreationSequenceBefore,
    downloadCreationSequenceAfter: downloadCreationSequence,
    downloadCreationsObserved: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore),
    downloadsStartedTruncated: Math.max(0, downloadCreationSequence - downloadCreationSequenceBefore) > downloadsStarted.length,
    downloadsStarted,
  };
}

async function refPoint(tabId: number, ref: string) {
  const target = lookupRef(tabId, ref);
  const box = await send(tabId, "DOM.getBoxModel", { backendNodeId: target.backendNodeId }, target.sessionId);
  const quad = box?.model?.border || box?.model?.content;
  if (!Array.isArray(quad) || quad.length < 8 || !quad.slice(0, 8).every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))) {
    throw new Error(`Element has no visible box: ${ref}`);
  }
  return { point: await verifiedClickablePoint(tabId,target,quad,ref), sessionId: target.sessionId || null, frameId: target.frameId };
}

type BrowserRefActionOptions = { tabId?: number; ref: string; agentName?: string | null | undefined };
async function exactViewMove(tabId: number, ref: string, agentName: string | null | undefined, beforeDispatch: BeforeViewEffect) {
  return { ...await moveAgentCursorToRef(tabId, ref, { agentName, beforeDispatch }),
    actionabilityRecovered: false, actionabilityReason: "clickable", revalidationAttempted: false,
    revalidatedSnapshotId: null, revalidatedRef: null, revalidationStatus: "not_needed", retryableStale: false };
}
async function browserHover({ tabId, ref, agentName }: BrowserRefActionOptions, beforeDispatch?: BeforeViewEffect) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Hover requires a valid Chrome tab id");
  }
  if (typeof ref !== "string" || !ref) throw new Error("Hover requires a snapshot ref");
  const sourceContext = captureRefContextSource(tab.id);
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const moved = beforeDispatch ? await exactViewMove(tab.id, ref, agentName, beforeDispatch) :
    await moveAgentCursorToRefWithRevalidation(tab.id, ref, { agentName });
  if (!moved.target) {
    scheduleDetach(tab.id);
    return {
      actionabilityVersion: ACTIONABILITY_VERSION, tabId: tab.id, ref, hovered: false,
      actionabilityRecovered: false, actionabilityReason: moved.actionabilityReason,
      revalidationAttempted: moved.revalidationAttempted, revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null, revalidationStatus: moved.revalidationStatus || null,
      retryableStale: Boolean(moved.retryableStale), freshSnapshotRequired: true, refContextValid: false,
      refContextReason: moved.actionabilityReason, currentDocumentGeneration: currentDocumentGeneration(tab.id),
    };
  }
  refStates.delete(tab.id);
  scheduleDetach(tab.id);
  return {
    actionabilityVersion: ACTIONABILITY_VERSION,
    actionabilityRecovered: moved.actionabilityRecovered, actionabilityReason: moved.actionabilityReason,
    revalidationAttempted: moved.revalidationAttempted, revalidatedSnapshotId: moved.revalidatedSnapshotId,
    revalidatedRef: moved.revalidatedRef || null, revalidationStatus: moved.revalidationStatus || null,
    tabId: tab.id,
    ref,
    point: moved.point,
    frameId: moved.frameId,
    sessionScope: moved.sessionId ? "child" : "root",
    ...refOperationMetadata(tab.id, sourceContext, { invalidReason: "hover_invalidated_snapshot" }),
  };
}

async function browserScrollIntoView({ tabId, ref, agentName }: BrowserRefActionOptions, beforeDispatch?: BeforeViewEffect) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Scroll into view requires a valid Chrome tab id");
  }
  if (typeof ref !== "string" || !ref) throw new Error("Scroll into view requires a snapshot ref");
  const sourceContext = captureRefContextSource(tab.id);
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const moved = beforeDispatch ? await exactViewMove(tab.id, ref, agentName, beforeDispatch) :
    await moveAgentCursorToRefWithRevalidation(tab.id, ref, { agentName });
  if (!moved.target) {
    scheduleDetach(tab.id);
    return {
      actionabilityVersion: ACTIONABILITY_VERSION, tabId: tab.id, ref, scrolledIntoView: false,
      actionabilityRecovered: false, actionabilityReason: moved.actionabilityReason,
      revalidationAttempted: moved.revalidationAttempted, revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null, revalidationStatus: moved.revalidationStatus || null,
      retryableStale: Boolean(moved.retryableStale), freshSnapshotRequired: true, refContextValid: false,
      refContextReason: moved.actionabilityReason, currentDocumentGeneration: currentDocumentGeneration(tab.id),
    };
  }
  refStates.delete(tab.id);
  scheduleDetach(tab.id);
  return {
    actionabilityVersion: ACTIONABILITY_VERSION,
    actionabilityRecovered: moved.actionabilityRecovered, actionabilityReason: moved.actionabilityReason,
    revalidationAttempted: moved.revalidationAttempted, revalidatedSnapshotId: moved.revalidatedSnapshotId,
    revalidatedRef: moved.revalidatedRef || null, revalidationStatus: moved.revalidationStatus || null,
    tabId: tab.id,
    ref,
    scrolledIntoView: true,
    point: moved.point,
    frameId: moved.frameId,
    sessionScope: moved.sessionId ? "child" : "root",
    ...refOperationMetadata(tab.id, sourceContext, { invalidReason: "scroll_into_view_invalidated_snapshot" }),
  };
}

async function browserRefInfo({ tabId, ref }: { tabId?: number; ref: string }) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Ref inspection requires a valid Chrome tab id");
  }
  if (typeof ref !== "string" || !ref) throw new Error("Ref inspection requires a snapshot ref");
  const sourceContext = captureRefContextSource(tab.id);
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const target = lookupRef(tab.id, ref);
  const live = await inspectLiveRef(tab.id, ref);
  let box = null;
  let clickPoint = null;
  let clickable = false;
  let actionabilityReason = live.exists ? (live.visible ? (live.enabled ? "no_clickable_box" : "disabled") : "not_visible") : "missing";
  let state = {};
  if (live.exists) {
    const model = await send(tab.id, "DOM.getBoxModel", { backendNodeId: target.backendNodeId }, target.sessionId).catch(() => null);
    const quad = model?.model?.border || model?.model?.content;
    if (Array.isArray(quad) && quad.length >= 8 && quad.slice(0, 8).every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))) {
      const xs = [quad[0], quad[2], quad[4], quad[6]].map(Number);
      const ys = [quad[1], quad[3], quad[5], quad[7]].map(Number);
      box = {
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
      if (live.visible && live.enabled) {
        try {
          clickPoint = await verifiedClickablePoint(tab.id, target, quad, ref);
          clickable = true;
          actionabilityReason = "clickable";
        } catch (error) {
          actionabilityReason = /unobscured clickable point/i.test(errorMessage(error))
            ? "obscured_or_unhittable"
            : "hit_test_failed";
        }
      }
    }
    const resolved = await send(tab.id, "DOM.resolveNode", { backendNodeId: target.backendNodeId }, target.sessionId);
    const objectId = resolved?.object?.objectId;
    if (objectId) {
      const evaluated = await send(tab.id, "Runtime.callFunctionOn", {
        objectId,
        functionDeclaration: `function() {
          const value = ('value' in this ? this.value : (this.isContentEditable ? this.textContent : null));
          return {
            checked: 'checked' in this ? Boolean(this.checked) : (this.getAttribute?.('aria-checked') === 'true' ? true : this.getAttribute?.('aria-checked') === 'false' ? false : null),
            selected: 'selected' in this ? Boolean(this.selected) : (this.getAttribute?.('aria-selected') === 'true' ? true : this.getAttribute?.('aria-selected') === 'false' ? false : null),
            expanded: this.getAttribute?.('aria-expanded') === 'true' ? true : this.getAttribute?.('aria-expanded') === 'false' ? false : null,
            pressed: this.getAttribute?.('aria-pressed') === 'true' ? true : this.getAttribute?.('aria-pressed') === 'false' ? false : null,
            readOnly: Boolean(this.readOnly) || this.getAttribute?.('aria-readonly') === 'true',
            editable: Boolean(this.isContentEditable) || ['INPUT', 'TEXTAREA'].includes(String(this.tagName || '').toUpperCase()),
            tagName: String(this.tagName || '').toLowerCase() || null,
            value: value == null ? null : String(value).slice(0, 2000),
          };
        }`,
        returnByValue: true,
      }, target.sessionId);
      state = evaluated?.result?.value || {};
    }
  }
  scheduleDetach(tab.id);
  return {
    actionabilityVersion: ACTIONABILITY_VERSION,
    tabId: tab.id,
    ref,
    role: target.role || null,
    name: target.name || "",
    frameId: target.frameId,
    sessionScope: target.sessionId ? "child" : "root",
    ...live,
    clickable,
    clickPoint,
    actionabilityReason,
    ...state,
    box,
    ...refOperationMetadata(tab.id, sourceContext, { validReason: "ref_inspected" }),
  };
}

type BrowserScrollOptions = { tabId?: number; direction?: string; pixels?: number; ref?: string; agentName?: string | null | undefined };
async function browserScroll({ tabId, direction = "down", pixels = 600, ref, agentName }: BrowserScrollOptions, beforeDispatch?: BeforeViewEffect) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Scroll requires a valid Chrome tab id");
  }
  const sourceContext = ref ? captureRefContextSource(tab.id) : null;
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  // A ref move already brings the tab forward. Keep standalone behavior.
  if (!beforeDispatch || !ref) {
    if (beforeDispatch) await beforeDispatch("foreground");
    await send(tab.id, "Page.bringToFront");
  }
  const amount = Math.max(1, Math.min(Math.abs(Number(pixels) || 600), 20_000));
  let point: { x: number; y: number };
  let sessionId = null;
  if (ref) {
    const moved = await moveAgentCursorToRef(tab.id, ref, { agentName, ...(beforeDispatch ? { beforeDispatch } : {}) });
    if (!moved.point) throw new Error(`Scroll ref has no actionable point: ${ref}`);
    point = moved.point;
    sessionId = moved.sessionId;
  } else {
    const metrics = await send(tab.id, "Page.getLayoutMetrics");
    const viewport = metrics?.cssLayoutViewport;
    if (viewport && typeof viewport.clientWidth === "number" && typeof viewport.clientHeight === "number" &&
        Number.isFinite(viewport.clientWidth) && Number.isFinite(viewport.clientHeight) && viewport.clientWidth > 0 && viewport.clientHeight > 0)
      point = { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };
    else throw new Error("Exact CSS viewport geometry unavailable.");
    await showAgentCursor(tab.id, point, null, { agentName, ...(beforeDispatch ? { beforeDispatch } : {}) });
    if (beforeDispatch) await beforeDispatch("mouse_move");
    await send(tab.id, "Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  }
  const deltas = {
    up: { deltaX: 0, deltaY: -amount },
    down: { deltaX: 0, deltaY: amount },
    left: { deltaX: -amount, deltaY: 0 },
    right: { deltaX: amount, deltaY: 0 },
  };
  const delta: { deltaX: number; deltaY: number } | undefined = (deltas as Record<string, { deltaX: number; deltaY: number }>)[String(direction).toLowerCase()];
  if (!delta) throw new Error(`Unsupported scroll direction: ${direction}`);
  if (beforeDispatch) {
    // Mouse movement can itself reveal a menu or re-render a scroll target.
    // For ref-scoped wheel input, do not send to a newly obscured point.
    if (ref) {
      const target = lookupRef(tab.id, ref);
      const fresh = await send(tab.id, "DOM.getBoxModel", { backendNodeId: target.backendNodeId }, target.sessionId);
      const quad = fresh?.model?.border || fresh?.model?.content;
      if (!Array.isArray(quad) || quad.length < 8) throw new Error("Observed scroll target geometry changed.");
      const nextPoint = await verifiedClickablePoint(tab.id, target, quad, ref);
      if (Math.abs(nextPoint.x - point.x) > 1 || Math.abs(nextPoint.y - point.y) > 1)
        throw new Error("Observed scroll target moved before wheel input.");
    }
    await beforeDispatch("wheel");
  }
  await send(tab.id, "Input.dispatchMouseEvent", { type: "mouseWheel", ...point, ...delta }, sessionId);
  refStates.delete(tab.id);
  scheduleDetach(tab.id);
  return {
    tabId: tab.id,
    direction: String(direction).toLowerCase(),
    pixels: amount,
    point,
    ...(ref ? refOperationMetadata(tab.id, sourceContext, { invalidReason: "scroll_invalidated_snapshot" }) : {}),
  };
}

const VIEW_ACTION_METHODS = new Set(["hover", "scroll", "scroll_into_view"]);
type BrowserViewActionArgs = (BrowserRefActionOptions | BrowserScrollOptions) & { after?: unknown; admissionToken?: unknown };
async function browserViewAction(
  method: "hover" | "scroll" | "scroll_into_view", args: BrowserViewActionArgs,
  admission?: ScopedObservationAdmission,
) {
  const primary = (beforeDispatch?: BeforeViewEffect) => method === "hover" ? browserHover(args as BrowserRefActionOptions, beforeDispatch) :
    method === "scroll_into_view" ? browserScrollIntoView(args as BrowserRefActionOptions, beforeDispatch) : browserScroll(args, beforeDispatch);
  // Standalone worker methods and their historical receipts are unchanged.
  if (args.after == null) return primary();
  const tabId = args.tabId;
  const identity = { viewAfterVersion: VIEW_AFTER_VERSION, compoundActionVersion: COMPOUND_ACTION_VERSION,
    tabId, ...(args.ref ? { ref: args.ref } : {}) };
  const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
  let scope: ScopedDocumentObservation, config: NormalizedActionAfter | null;
  let source: ReturnType<typeof captureRefContextSource>;
  let original: ReturnType<typeof lookupRef> | null = null, dispatched = false;
  try {
    if (!Number.isSafeInteger(tabId) || typeof tabId !== "number" || tabId < 1 || !liveObservationAdmission(admission) ||
        typeof args.admissionToken !== "string" || !/^[a-f0-9-]{36}$/iu.test(args.admissionToken))
      throw new Error("View after requires the exact observed tab and live Local effect admission.");
    const tab = await chooseTab(tabId);
    if (tab.id !== tabId) throw new Error("View action tab identity changed.");
    scope = scopedDocumentObservation(tab, admission);
    config = normalizeActionAfter(args.after, tabId, method);
    source = captureRefContextSource(tabId);
    if (source.sourceDocumentGeneration !== scope.generation && (args.ref || config?.snapshot === "delta"))
      throw new Error("View action source document changed; take a fresh snapshot.");
    if (args.ref) {
      if (!source.sourceSnapshotId) throw new Error("View action requires a current observed reference.");
      original = lookupRef(tabId, args.ref);
    }
    if (!args.ref && config?.snapshot !== "delta" && source.sourceDocumentGeneration !== scope.generation)
      source = { sourceSnapshotId: null, sourceDocumentGeneration: scope.generation };
    await checkScopedDocument(scope);
  } catch (error) {
    return { ...identity, actionDispatched: false, primaryActionSucceeded: false, outcomeUncertain: false,
      freshSnapshotRequired: true, refContextValid: false,
      after: { ok: false, failedStage: "admission", error: errorText(error) } };
  }
  let effectIndex = 0;
  const validateTarget = () => {
    if (original && (!args.ref || refStates.get(scope.tabId)?.snapshotId !== source.sourceSnapshotId ||
        !sameFormTarget(original, lookupRef(scope.tabId, args.ref))))
      throw new Error("Observed view target changed; no further UI action taken.");
  };
  const admitEffect = async (effect: ViewEffect) => {
    await checkScopedDocument(scope);
    if (effect !== "observe") validateTarget();
    const response = cdpObject(await requestLocalAction("view_action.admit_effect", {
      token: args.admissionToken, tabId: scope.tabId, method, ref: args.ref ?? null,
      sourceSnapshotId: source.sourceSnapshotId, documentGeneration: scope.generation, effectIndex, effect,
    }, { timeoutMs: 2_000 }));
    if (response?.admitted !== true || response.effectIndex !== effectIndex || response.effect !== effect)
      throw new Error("Local Browser view effect admission was denied.");
    effectIndex++;
    await checkScopedDocument(scope);
    if (effect !== "observe") validateTarget();
  };
  const beforeDispatch: BeforeViewEffect = async (effect) => {
    // One exact, consumed Local grant per existing UI side effect. Stop,
    // restart, connection/target drift or loss of the request ends the
    // invocation. An effect already admitted can finish; no later effect
    // is granted in that old epoch.
    await admitEffect(effect);
    dispatched = true;
  };
  const invalidateSourceIfDispatched = () => {
    if (dispatched && source.sourceSnapshotId && refStates.get(scope.tabId)?.snapshotId === source.sourceSnapshotId)
      refStates.delete(scope.tabId);
  };
  let result: Awaited<ReturnType<typeof primary>>;
  try { result = await primary(beforeDispatch); }
  catch (error) {
    invalidateSourceIfDispatched();
    return { ...identity, ...source, actionDispatched: dispatched, primaryActionSucceeded: false, outcomeUncertain: dispatched,
      freshSnapshotRequired: true, refContextValid: false,
      after: { ok: false, failedStage: "primary", error: errorText(error) },
      next: dispatched ? "Inspect the exact tab; do not replay a possibly dispatched view action." :
        "Take a fresh observation before choosing the next action." };
  }
  // Failure to obtain an actionable point does not prove that earlier
  // scrolling or mouse movement had no effect. Do not replay or observe
  // another target on that ambiguous primary outcome.
  if (!dispatched || result.tabId !== tabId || ("hovered" in result && result.hovered === false) ||
      ("scrolledIntoView" in result && result.scrolledIntoView === false)) {
    invalidateSourceIfDispatched();
    return { ...result, ...identity, ...source, actionDispatched: dispatched, primaryActionSucceeded: false, outcomeUncertain: dispatched,
      freshSnapshotRequired: true, refContextValid: false,
      after: { ok: false, skipped: true, failedStage: "primary" },
      next: "Inspect the exact tab; do not replay a possibly dispatched view action." };
  }
  let afterResult: Awaited<ReturnType<typeof runActionAfter>>;
  try {
    await admitEffect("observe");
    afterResult = await runActionAfter(tabId, config, scope);
  } catch (error) {
    afterResult = { ok: false, wait: null, snapshot: null, failedStage: "admission", error: errorText(error) };
  }
  scheduleActionDetach(tabId!, { afterResult });
  return { ...result, ...identity, actionDispatched: true, primaryActionSucceeded: true, outcomeUncertain: false,
    after: afterResult,
    ...refOperationMetadata(tabId, source, { validReason: "compound_snapshot_created", invalidReason: "view_action_invalidated_snapshot" }),
    ...(afterResult?.ok === false ? { refContextValid: false, freshSnapshotRequired: true,
      currentSnapshotId: null, refContextReason: "view_after_unverified" } : {}) };
}
const browserHoverCommand = (args: BrowserRefActionOptions & { after?: unknown; admissionToken?: unknown }, admission?: ScopedObservationAdmission) => browserViewAction("hover", args, admission);
const browserScrollCommand = (args: BrowserScrollOptions & { after?: unknown; admissionToken?: unknown }, admission?: ScopedObservationAdmission) => browserViewAction("scroll", args, admission);
const browserScrollIntoViewCommand = (args: BrowserRefActionOptions & { after?: unknown; admissionToken?: unknown }, admission?: ScopedObservationAdmission) => browserViewAction("scroll_into_view", args, admission);

type BrowserSelectOptions = { tabId?: number; ref: string; option: unknown; agentName?: string | null | undefined; after?: unknown };
async function browserSelect({ tabId, ref, option, agentName, after }: BrowserSelectOptions, guard?: FormDispatchGuard) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Select requires a valid Chrome tab id");
  }
  if (typeof ref !== "string" || !ref) throw new Error("Select requires a snapshot ref");
  const afterConfig = normalizeActionAfter(after, tab.id, "select");
  const sourceContext = captureRefContextSource(tab.id);
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const { target, point, frameId, sessionId } = guard ? await strictFormTarget(tab.id, ref, guard) :
    await moveAgentCursorToRef(tab.id, ref, { pulse: true, agentName });
  if (!target || (!guard && !point)) throw new Error(`Select target is no longer actionable: ${ref}`);
  const resolved = await send(tab.id, "DOM.resolveNode", { backendNodeId: target.backendNodeId }, target.sessionId);
  const objectId = resolved?.object?.objectId;
  if (!objectId) throw new Error(`Unable to resolve element: ${ref}`);
  try {
  if (guard) { await guard.admit(target); guard.dispatch(target); }
  const result = await send(tab.id, "Runtime.callFunctionOn", {
    objectId,
    functionDeclaration: `function(wanted, strictForm) {
      if (strictForm && (!( ${STRICT_FORM_ACTIONABLE} )(this, false) || String(this.tagName).toUpperCase() !== 'SELECT')) throw new Error('Form select is no longer actionable');
      const options = Array.from(this.options || []);
      const byValue = options.filter((item) => item.value === wanted);
      const candidates = byValue.length ? byValue : options.filter((item) => (item.label || item.textContent || '').trim() === wanted);
      const match = candidates[0];
      if (!match) throw new Error('Option not found: ' + wanted);
      if (strictForm && (candidates.length !== 1 || match.disabled || match.parentElement?.disabled)) throw new Error('Form option is ambiguous or disabled');
      this.value = match.value;
      this.dispatchEvent(new Event('input', { bubbles: true }));
      this.dispatchEvent(new Event('change', { bubbles: true }));
      const selected = Array.from(this.selectedOptions || []).some((item) => item === match || item.value === match.value);
      return { value: this.value, label: (match.label || match.textContent || '').trim(), selected };
    }`,
    arguments: [{ value: String(option) }, { value: Boolean(guard) }],
    returnByValue: true,
  }, target.sessionId);
  if (result?.exceptionDetails) throw new Error(result.exceptionDetails?.text || `Unable to select option: ${option}`);
  const outcome = cdpObject(result?.result?.value) || {};
  if (outcome.selected !== true) throw new Error(`Select postcondition failed for ${ref}`);
  refStates.delete(tab.id);
  const afterResult = await runActionAfter(tab.id, afterConfig);
  scheduleActionDetach(tab.id, { afterResult });
  const refContext = refOperationMetadata(tab.id, sourceContext, {
    validReason: "compound_snapshot_created",
    invalidReason: "action_invalidated_snapshot",
  });
  return {
    tabId: tab.id,
    ref,
    point,
    frameId,
    sessionScope: sessionId ? "child" : "root",
    ...outcome,
    ...(afterConfig?.waitFor === "text" ? { actionDispatched: true, primaryActionSucceeded: true, outcomeUncertain: false } : {}),
    compoundActionVersion: COMPOUND_ACTION_VERSION,
    after: afterResult,
    ...refContext,
  };
  } finally { await send(tab.id,"Runtime.releaseObject",{objectId},target.sessionId).catch(()=>{}); }

}

type RangeRequest = { mode: "value"; requestedValue: number; requestedPercent: null } | { mode: "percent"; requestedValue: null; requestedPercent: number };
function normalizeRangeRequest(value: unknown, percent: unknown): RangeRequest {
  const hasValue = value != null;
  const hasPercent = percent != null;
  if (hasValue === hasPercent) throw new Error("range_set requires exactly one of value or percent");
  if (hasValue) {
    const requestedValue = Number(value);
    if (!Number.isFinite(requestedValue)) throw new Error("range_set value must be a finite number");
    return { mode: "value", requestedValue, requestedPercent: null };
  }
  const requestedPercent = Number(percent);
  if (!Number.isFinite(requestedPercent) || requestedPercent < 0 || requestedPercent > 1) {
    throw new Error("range_set percent must be between 0 and 1");
  }
  return { mode: "percent", requestedValue: null, requestedPercent };
}

async function readRangeState(tabId: number, target: ReturnType<typeof lookupRef>,retainObject=false) {
  const resolved = await send(tabId, "DOM.resolveNode", { backendNodeId: target.backendNodeId }, target.sessionId);
  const objectId = resolved?.object?.objectId;
  if (!objectId) throw new Error("Unable to resolve range control");
  let retained=false;
  try {
  const result = await send(tabId, "Runtime.callFunctionOn", {
    objectId,
    functionDeclaration: `function() {
      const __equinoxRangeState = true;
      const tag = String(this.tagName || '').toUpperCase();
      const type = String(this.type || '').toLowerCase();
      const role = String(this.getAttribute?.('role') || '').toLowerCase();
      const nativeRange = tag === 'INPUT' && type === 'range';
      const ariaSlider = role === 'slider';
      if (!nativeRange && !ariaSlider) return { supported: false, tag: tag.toLowerCase() || null, role: role || null };
      const numberOrNull = (raw) => {
        if (raw == null || raw === '') return null;
        const number = Number(raw);
        return Number.isFinite(number) ? number : null;
      };
      const min = nativeRange ? numberOrNull(this.min) ?? 0 : numberOrNull(this.getAttribute('aria-valuemin'));
      const max = nativeRange ? numberOrNull(this.max) ?? 100 : numberOrNull(this.getAttribute('aria-valuemax'));
      const current = nativeRange ? numberOrNull(this.value) : numberOrNull(this.getAttribute('aria-valuenow'));
      const step = nativeRange ? numberOrNull(this.step) : numberOrNull(this.getAttribute('aria-valuestep'));
      const orientation = String(this.getAttribute?.('aria-orientation') || 'horizontal').toLowerCase();
      return {
        supported: true,
        kind: nativeRange ? 'native' : 'aria',
        min,
        max,
        current,
        step,
        orientation: orientation === 'vertical' ? 'vertical' : 'horizontal',
      };
    }`,
    returnByValue: true,
  }, target.sessionId);
  if (result?.exceptionDetails) throw new Error(result.exceptionDetails?.text || "Unable to inspect range control");
  const observed: unknown = result?.result?.value;
  if (observed != null && (typeof observed !== "object" || Array.isArray(observed))) {
    throw new Error("Range control returned invalid state");
  }
  const state = observed as Record<string, unknown> | null | undefined;
  retained=retainObject;
  return {
    objectId,
    supported: state?.supported === true,
    kind: state?.kind === "native" || state?.kind === "aria" ? state.kind : null,
    min: state?.min,
    max: state?.max,
    current: state?.current,
    step: state?.step,
    orientation: state?.orientation === "vertical" ? "vertical" : "horizontal",
  };
  }finally{if(!retained)await send(tabId,"Runtime.releaseObject",{objectId},target.sessionId).catch(()=>{});}

}

type RangeObservedState = Awaited<ReturnType<typeof readRangeState>>;

function rangeTargetFromRequest(request: RangeRequest, state: RangeObservedState) {
  const min = Number(state?.min);
  const max = Number(state?.max);
  if (!state?.supported || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    throw new Error("Range control must expose a finite min/max interval");
  }
  const target = request.mode === "percent"
    ? min + (max - min) * request.requestedPercent
    : request.requestedValue;
  if (!Number.isFinite(target) || target < min || target > max) {
    throw new Error(`Requested range value must be between ${min} and ${max}`);
  }
  return { min, max, target, percent: (target - min) / (max - min) };
}

function rangeVerificationTolerance(state: RangeObservedState, min: number, max: number) {
  const step = Number(state?.step);
  if (Number.isFinite(step) && step > 0) return Math.max(step * 0.51, 1e-9);
  return Math.max((max - min) * 0.02, 1e-9);
}

type BrowserRangeSetOptions = { tabId?: number; ref?: string; value?: unknown; percent?: unknown; agentName?: string | null | undefined; after?: unknown };
async function browserRangeSet({ tabId, ref, value, percent, agentName, after }: BrowserRangeSetOptions = {}) {
  const request = normalizeRangeRequest(value, percent);
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Range set requires a valid Chrome tab id");
  if (typeof ref !== "string" || !ref) throw new Error("Range set requires a snapshot ref");
  const afterConfig = normalizeActionAfter(after, tab.id, "range_set");
  const sourceContext = captureRefContextSource(tab.id);
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const moved = await moveAgentCursorToRefWithRevalidation(tab.id, ref, { pulse: true, agentName });
  if (!moved.target) {
    scheduleDetach(tab.id);
    return {
      rangeVersion: RANGE_VERSION, actionabilityVersion: ACTIONABILITY_VERSION,
      tabId: tab.id, ref, actionDispatched: false, primaryActionSucceeded: false, outcomeUncertain: false,
      actionabilityRecovered: false, actionabilityReason: moved.actionabilityReason,
      revalidationAttempted: moved.revalidationAttempted, revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null, revalidationStatus: moved.revalidationStatus || null,
      retryableStale: Boolean(moved.retryableStale), freshSnapshotRequired: true, refContextValid: false,
      refContextReason: moved.actionabilityReason, currentDocumentGeneration: currentDocumentGeneration(tab.id),
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: "primary_action_not_dispatched" } : null,
    };
  }
  const target = moved.target;
  let state;
  try {
    state = await readRangeState(tab.id, target,true);
  } catch (error) {
    if (!isTransientRefActionabilityError(error)) throw error;
    scheduleDetach(tab.id);
    return {
      rangeVersion: RANGE_VERSION, actionabilityVersion: ACTIONABILITY_VERSION,
      tabId: tab.id, ref, actionDispatched: false, primaryActionSucceeded: false, outcomeUncertain: false,
      actionabilityRecovered: moved.actionabilityRecovered, actionabilityReason: "stale_or_rerendered",
      revalidationAttempted: true, revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null, revalidationStatus: "range_state_stale",
      retryableStale: false, freshSnapshotRequired: true, refContextValid: false,
      refContextReason: "stale_or_rerendered", currentDocumentGeneration: currentDocumentGeneration(tab.id),
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: "primary_action_not_dispatched" } : null,
    };
  }
  try {
  const normalized = rangeTargetFromRequest(request, state);
  let dispatchStarted = false;
  let dispatchFailure = null;
  try {
    if (state.kind === "native") {
      dispatchStarted = true;
      const result = await send(tab.id, "Runtime.callFunctionOn", {
        objectId: state.objectId,
        functionDeclaration: `function(wanted) {
          const __equinoxNativeRangeSet = true;
          const target = Number(wanted);
          if (!Number.isFinite(target) || String(this.tagName || '').toUpperCase() !== 'INPUT' || String(this.type || '').toLowerCase() !== 'range') {
            throw new Error('Target is not a native range input');
          }
          const prototype = Object.getPrototypeOf(this);
          const ownDescriptor = prototype ? Object.getOwnPropertyDescriptor(prototype, 'value') : null;
          const nativeDescriptor = typeof HTMLInputElement !== 'undefined'
            ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
            : null;
          const setter = ownDescriptor?.set || nativeDescriptor?.set;
          if (typeof setter !== 'function') throw new Error('Native range value setter is unavailable');
          setter.call(this, String(target));
          this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
          this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
          return { value: Number(this.value) };
        }`,
        arguments: [{ value: normalized.target }],
        returnByValue: true,
      }, target.sessionId);
      if (result?.exceptionDetails) throw new Error(result.exceptionDetails?.text || "Native range_set failed");
    } else if (state.kind === "aria") {
      const box = await send(tab.id, "DOM.getBoxModel", { backendNodeId: target.backendNodeId }, target.sessionId);
      const quad = box?.model?.border || box?.model?.content;
      if (!Array.isArray(quad) || quad.length < 8) throw new Error("ARIA slider has no visible box");
      const xs = [quad[0], quad[2], quad[4], quad[6]].map(Number);
      const ys = [quad[1], quad[3], quad[5], quad[7]].map(Number);
      const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
      if (!(right > left) || !(bottom > top)) throw new Error("ARIA slider has an invalid box");
      const point = state.orientation === "vertical"
        ? { x: (left + right) / 2, y: bottom - normalized.percent * (bottom - top) }
        : { x: left + normalized.percent * (right - left), y: (top + bottom) / 2 };
      // Custom ARIA sliders can derive the mutation from their latest hover/pointer
      // position rather than the coordinates carried only by mousePressed. Move the
      // real pointer to the semantic target first so center-point actionability
      // probing cannot leak into the range mutation.
      await showAgentCursor(tab.id, point, target.sessionId, { agentName });
      await send(tab.id, "Input.dispatchMouseEvent", { type: "mouseMoved", ...point }, target.sessionId);
      await sleep(32);
      dispatchStarted = true;
      await send(tab.id, "Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 }, target.sessionId);
      await send(tab.id, "Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 }, target.sessionId);
    } else {
      throw new Error("Target is not a supported range control");
    }
  } catch (error) {
    dispatchFailure = error;
  }
  if (dispatchFailure) {
    refStates.delete(tab.id);
    scheduleDetach(tab.id);
    return {
      rangeVersion: RANGE_VERSION, actionabilityVersion: ACTIONABILITY_VERSION,
      tabId: tab.id, ref, actionDispatched: dispatchStarted, primaryActionSucceeded: false,
      outcomeUncertain: dispatchStarted, actionabilityRecovered: moved.actionabilityRecovered,
      actionabilityReason: dispatchStarted ? "post_dispatch_outcome_uncertain" : "range_not_actionable",
      revalidationAttempted: moved.revalidationAttempted, revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null, revalidationStatus: moved.revalidationStatus || null,
      retryableStale: false, freshSnapshotRequired: true, refContextValid: false,
      refContextReason: dispatchStarted ? "post_dispatch_outcome_uncertain" : "range_not_actionable",
      currentDocumentGeneration: currentDocumentGeneration(tab.id), compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: dispatchStarted ? "primary_action_outcome_uncertain" : "primary_action_not_dispatched" } : null,
    };
  }
  const tolerance = rangeVerificationTolerance(state, normalized.min, normalized.max);
  let finalState = null;
  let actualValue = null;
  let verified = false;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (attempt > 0) await sleep(50);
    try {
      finalState = await readRangeState(tab.id, target);
      const candidateValue = Number(finalState?.current);
      actualValue = Number.isFinite(candidateValue) ? candidateValue : null;
      verified = actualValue != null && Math.abs(actualValue - normalized.target) <= tolerance;
      if (verified) break;
    } catch (error) {
      finalState = null;
      actualValue = null;
      if (isDetachedNodeError(error)) break;
    }
  }
  if (!verified) {
    const verificationUnavailable = actualValue == null;
    const failureReason = verificationUnavailable ? "range_postcondition_unavailable" : "range_postcondition_failed";
    refStates.delete(tab.id);
    scheduleDetach(tab.id);
    return {
      rangeVersion: RANGE_VERSION, actionabilityVersion: ACTIONABILITY_VERSION,
      tabId: tab.id, ref, actionDispatched: true, primaryActionSucceeded: false, outcomeUncertain: verificationUnavailable,
      actionabilityRecovered: moved.actionabilityRecovered, actionabilityReason: failureReason,
      requestedValue: normalized.target, actualValue,
      min: normalized.min, max: normalized.max, percent: normalized.percent, kind: state.kind,
      revalidationAttempted: moved.revalidationAttempted, revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null, revalidationStatus: moved.revalidationStatus || null,
      retryableStale: false, freshSnapshotRequired: true, refContextValid: false,
      refContextReason: failureReason, currentDocumentGeneration: currentDocumentGeneration(tab.id),
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: verificationUnavailable ? "primary_action_outcome_uncertain" : "primary_action_postcondition_failed" } : null,
    };
  }
  refStates.delete(tab.id);
  const afterResult = await runActionAfter(tab.id, afterConfig);
  scheduleActionDetach(tab.id, { afterResult });
  const refContext = refOperationMetadata(tab.id, sourceContext, {
    validReason: "compound_snapshot_created",
    invalidReason: "action_invalidated_snapshot",
  });
  return {
    rangeVersion: RANGE_VERSION, actionabilityVersion: ACTIONABILITY_VERSION,
    tabId: tab.id, ref, actionDispatched: true, primaryActionSucceeded: true, outcomeUncertain: false,
    actionabilityRecovered: moved.actionabilityRecovered, actionabilityReason: moved.actionabilityReason,
    revalidationAttempted: moved.revalidationAttempted, revalidatedSnapshotId: moved.revalidatedSnapshotId,
    revalidatedRef: moved.revalidatedRef || null, revalidationStatus: moved.revalidationStatus || null,
    retryableStale: false, requestedValue: normalized.target, actualValue,
    min: normalized.min, max: normalized.max, percent: normalized.percent, kind: state.kind,
    orientation: state.orientation, compoundActionVersion: COMPOUND_ACTION_VERSION, after: afterResult,
    ...refContext,
  };
  }finally{await send(tab.id,"Runtime.releaseObject",{objectId:state.objectId},target.sessionId).catch(()=>{});}

}

type BrowserCheckOptions = { tabId?: number; ref: string; checked?: boolean; agentName?: string | null | undefined; after?: unknown };
async function browserCheck({ tabId, ref, checked = true, agentName, after }: BrowserCheckOptions, guard?: FormDispatchGuard) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Check requires a valid Chrome tab id");
  }
  if (typeof ref !== "string" || !ref) throw new Error("Check requires a snapshot ref");
  const afterConfig = normalizeActionAfter(after, tab.id, "check");
  const sourceContext = captureRefContextSource(tab.id);
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const sourceTarget = refStates.get(tab.id)?.refs?.get(ref) || null;
  if (sourceTarget?.role === "radio" && checked === false) {
    throw new Error("Radio controls cannot be unchecked directly; select another radio option instead.");
  }

  const preDispatchFailure = (moved: Awaited<ReturnType<typeof moveAgentCursorToRefWithRevalidation>> | Awaited<ReturnType<typeof strictFormTarget>>) => {
    scheduleDetach(tab.id);
    return {
      actionabilityVersion: ACTIONABILITY_VERSION,
      tabId: tab.id,
      ref,
      checked: null,
      actionDispatched: false,
      primaryActionSucceeded: false,
      outcomeUncertain: false,
      actionabilityRecovered: false,
      actionabilityReason: moved.actionabilityReason,
      revalidationAttempted: moved.revalidationAttempted,
      revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null,
      revalidationStatus: moved.revalidationStatus || null,
      retryableStale: Boolean(moved.retryableStale),
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: "primary_action_not_dispatched" } : null,
      refLifecycleVersion: REF_LIFECYCLE_VERSION,
      sourceSnapshotId: sourceContext.sourceSnapshotId,
      sourceDocumentGeneration: sourceContext.sourceDocumentGeneration,
      currentSnapshotId: moved.revalidatedSnapshotId || null,
      refContextValid: false,
      freshSnapshotRequired: true,
      refContextReason: moved.actionabilityReason,
      currentDocumentGeneration: currentDocumentGeneration(tab.id),
    };
  };

  let moved = guard ? await strictFormTarget(tab.id, ref, guard) :
    await moveAgentCursorToRefWithRevalidation(tab.id, ref, { pulse: true, agentName });
  if (!moved.target) return preDispatchFailure(moved);

  let resolved;
  try {
    resolved = await send(tab.id, "DOM.resolveNode", { backendNodeId: moved.target.backendNodeId }, moved.target.sessionId);
  } catch (error) {
    if (guard || !isTransientRefActionabilityError(error)) throw error;
    moved = await moveAgentCursorToRefWithRevalidation(tab.id, moved.effectiveRef || ref, { pulse: true, agentName });
    if (!moved.target) return preDispatchFailure(moved);
    try {
      resolved = await send(tab.id, "DOM.resolveNode", { backendNodeId: moved.target.backendNodeId }, moved.target.sessionId);
    } catch (retryError) {
      if (!isTransientRefActionabilityError(retryError)) throw retryError;
      return preDispatchFailure({
        ...moved,
        target: null,
        actionabilityRecovered: false,
        actionabilityReason: "stale_or_rerendered",
        revalidationAttempted: true,
        revalidationStatus: "resolve_failed_after_revalidation",
        retryableStale: false,
      });
    }
  }
  const objectId = resolved?.object?.objectId;
  if (!objectId) {
    if (guard) throw new Error("Exact observed form control could not be resolved");
    return preDispatchFailure({
      ...moved,
      target: null,
      actionabilityRecovered: false,
      actionabilityReason: "stale_or_rerendered",
      revalidationAttempted: true,
      revalidationStatus: "resolve_missing_object",
      retryableStale: false,
    });
  }

  let result;
  try {
    if (guard) { await guard.admit(moved.target); guard.dispatch(moved.target); }
    result = await send(tab.id, "Runtime.callFunctionOn", {
      objectId,
      functionDeclaration: `function(wanted, strictForm) {
        if (strictForm && (!( ${STRICT_FORM_ACTIONABLE} )(this, false) || String(this.tagName).toUpperCase() !== 'INPUT' || !['checkbox', 'radio'].includes(String(this.type).toLowerCase()))) throw new Error('Form check requires a live native checkbox/radio');
        const desired = Boolean(wanted);
        if ('checked' in this) {
          if (Boolean(this.checked) !== desired) this.click();
          return { checked: Boolean(this.checked) };
        }
        const current = this.getAttribute('aria-checked') === 'true';
        if (current !== desired) this.click();
        return { checked: this.getAttribute('aria-checked') === 'true' };
      }`,
      arguments: [{ value: Boolean(checked) }, { value: Boolean(guard) }],
      returnByValue: true,
    }, moved.target.sessionId);
  } catch (error) {
    if (!isDetachedNodeError(error)) throw error;
    result = { exceptionDetails: { text: errorMessage(error) } };
  }finally{await send(tab.id,"Runtime.releaseObject",{objectId},moved.target.sessionId).catch(()=>{});}

  const dispatchErrorText = result?.exceptionDetails?.text || result?.exceptionDetails?.exception?.description || "";
  if (dispatchErrorText && isDetachedNodeError(dispatchErrorText)) {
    refStates.delete(tab.id);
    scheduleDetach(tab.id);
    return {
      actionabilityVersion: ACTIONABILITY_VERSION,
      tabId: tab.id,
      ref,
      checked: null,
      point: moved.point,
      actionDispatched: true,
      primaryActionSucceeded: false,
      outcomeUncertain: true,
      actionabilityRecovered: moved.actionabilityRecovered,
      actionabilityReason: "post_dispatch_outcome_uncertain",
      revalidationAttempted: moved.revalidationAttempted,
      revalidatedSnapshotId: moved.revalidatedSnapshotId,
      revalidatedRef: moved.revalidatedRef || null,
      revalidationStatus: moved.revalidationStatus || null,
      retryableStale: false,
      frameId: moved.frameId,
      sessionScope: moved.sessionId ? "child" : "root",
      compoundActionVersion: COMPOUND_ACTION_VERSION,
      after: afterConfig ? { ok: false, skipped: true, reason: "primary_action_outcome_uncertain" } : null,
      refLifecycleVersion: REF_LIFECYCLE_VERSION,
      sourceSnapshotId: sourceContext.sourceSnapshotId,
      sourceDocumentGeneration: sourceContext.sourceDocumentGeneration,
      currentSnapshotId: null,
      refContextValid: false,
      freshSnapshotRequired: true,
      refContextReason: "post_dispatch_outcome_uncertain",
      currentDocumentGeneration: currentDocumentGeneration(tab.id),
    };
  }
  if (result?.exceptionDetails) throw new Error(result.exceptionDetails?.text || `Unable to check element: ${ref}`);

  const actualChecked = cdpObject(result?.result?.value)?.checked;
  if (actualChecked !== Boolean(checked)) throw new Error(`Check postcondition failed for ${ref}`);
  refStates.delete(tab.id);
  const afterResult = await runActionAfter(tab.id, afterConfig);
  scheduleActionDetach(tab.id, { afterResult });
  const refContext = refOperationMetadata(tab.id, sourceContext, {
    validReason: "compound_snapshot_created",
    invalidReason: "action_invalidated_snapshot",
  });
  return {
    actionabilityVersion: ACTIONABILITY_VERSION,
    tabId: tab.id,
    ref,
    point: moved.point,
    actionDispatched: true,
    primaryActionSucceeded: true,
    outcomeUncertain: false,
    actionabilityRecovered: moved.actionabilityRecovered,
    actionabilityReason: moved.actionabilityReason,
    revalidationAttempted: moved.revalidationAttempted,
    revalidatedSnapshotId: moved.revalidatedSnapshotId,
    revalidatedRef: moved.revalidatedRef || null,
    revalidationStatus: moved.revalidationStatus || null,
    retryableStale: Boolean(moved.retryableStale),
    frameId: moved.frameId,
    sessionScope: moved.sessionId ? "child" : "root",
    checked: actualChecked,
    compoundActionVersion: COMPOUND_ACTION_VERSION,
    after: afterResult,
    ...refContext,
  };
}

type BrowserWaitOptions = {
  tabId?: number;
  milliseconds?: number;
  text?: string;
  textDocument?: boolean;
  semanticDocument?: boolean;
  expectedDocumentGeneration?: number;
  urlContains?: string;
  refVisible?: string;
  refHidden?: string;
  refExists?: string;
  refEnabled?: string;
  networkResponse?: NetworkFilterInput;
  networkIdle?: boolean;
  domStable?: boolean;
  semanticReady?: boolean | Parameters<typeof semanticProjectionState>[1];
  snapshotChanged?: string;
  quietMs?: number;
  timeoutMs?: number;
};
async function browserWait({
  tabId,
  milliseconds,
  text,
  textDocument = false,
  semanticDocument = false,
  expectedDocumentGeneration,
  urlContains,
  refVisible,
  refHidden,
  refExists,
  refEnabled,
  networkResponse,
  networkIdle = false,
  domStable = false,
  semanticReady,
  snapshotChanged,
  quietMs = 500,
  timeoutMs = 10_000,
}: BrowserWaitOptions = {}, admission?: ScopedObservationAdmission, scope?: ScopedDocumentObservation) {
  if (semanticDocument && (!semanticReady || textDocument || !Number.isSafeInteger(tabId) || !liveObservationAdmission(admission)))
    throw new Error("Document semantic wait requires exact tab, semantic condition and live admission.");
  if (textDocument && (typeof text !== "string" || !text.trim() || text.length > 1_000 ||
      !Number.isSafeInteger(tabId) || !liveObservationAdmission(admission)))
    throw new Error("Document text wait requires an exact tab, bounded nonblank text and live admission");
  if (expectedDocumentGeneration != null && (!textDocument || !Number.isSafeInteger(expectedDocumentGeneration) || expectedDocumentGeneration < 1))
    throw new Error("Invalid expected document generation for text wait");
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) {
    throw new Error("Wait requires a valid Chrome tab id");
  }
  if (semanticDocument) {
    if (tab.id !== tabId) throw new Error("Semantic wait returned a different exact tab.");
    scope = scopedDocumentObservation(tab, admission);
  }
  if (scope) assertScopedDocument(scope, tab);
  const textGeneration = textDocument ? expectedDocumentGeneration ?? currentDocumentGeneration(tab.id) : null;
  const assertTextDocument = (current: WorkerTab) => {
    if (!textDocument) return;
    if (!liveObservationAdmission(admission) || current.id !== tab.id || current.url !== tab.url ||
        currentDocumentGeneration(tab.id) !== textGeneration || !classifyBrowserPage(current).debuggerSupported ||
        current.status === "loading" || current.pendingUrl)
      throw new Error("Text wait stopped: exact document or connection changed");
  };
  assertTextDocument(tab);
  const requested = [
    milliseconds != null,
    Boolean(text),
    Boolean(urlContains),
    Boolean(refVisible),
    Boolean(refHidden),
    Boolean(refExists),
    Boolean(refEnabled),
    Boolean(networkResponse),
    networkIdle === true,
    domStable === true,
    Boolean(semanticReady),
    Boolean(snapshotChanged),
  ].filter(Boolean).length;
  if (requested !== 1) {
    throw new Error(
      "Exactly one wait condition is required: milliseconds, text, urlContains, refVisible, refHidden, refExists, refEnabled, networkResponse, networkIdle, domStable, semanticReady or snapshotChanged",
    );
  }
  const timeout = Math.max(100, Math.min(Number(timeoutMs) || 10_000, 60_000));
  const quiet = Math.max(100, Math.min(Number(quietMs) || 500, 5_000));
  if (milliseconds != null) {
    const delay = Math.max(0, Math.min(Number(milliseconds) || 0, 60_000));
    await sleep(delay);
    return { waitVersion: WAIT_VERSION, tabId: tab.id, waitedMs: delay };
  }

  const smartRef = refVisible || refHidden || refExists || refEnabled || null;
  const sourceContext = smartRef ? captureRefContextSource(tab.id) : null;
  const smartRequested = Boolean(smartRef || networkResponse || networkIdle || domStable || semanticReady || snapshotChanged);
  if (smartRequested || text) {
    await requireDebuggableTab(tab.id);
    await attachTab(tab.id);
  }

  let networkState: { inflight: Set<string>; lastActivityAt: number } | null = null;
  let networkResponseState: {
    filters: NormalizedNetworkFilters;
    requests: Map<string, unknown>;
    matched: Record<string, unknown> | null;
  } | null = null;
  let stableCounter = null;
  let stableGeneration = currentDocumentGeneration(tab.id);
  let stableSince = Date.now();
  let semanticState = null;
  let semanticSince = Date.now();
  let semanticGeneration = currentDocumentGeneration(tab.id);
  let baseSnapshot = null;
  try {
  if (scope) await checkScopedDocument(scope);
  if (networkIdle) {
    networkState = {
      inflight: new Set<string>(),
      lastActivityAt: Date.now(),
    };
    let waiters=networkWaitStates.get(tab.id);
    if(!waiters){waiters=new Set();networkWaitStates.set(tab.id,waiters);}
    waiters.add(networkState);
    await send(tab.id, "Network.enable");
  }
  if (networkResponse) {
    networkResponseState = {
      filters: normalizeNetworkFilters(networkResponse),
      requests: new Map<string, unknown>(),
      matched: null,
    };
    addNetworkResponseWaitState(tab.id, networkResponseState);
    await send(tab.id, "Network.enable");
  }
  if (domStable) {
    stableCounter = await domMutationCounter(tab.id);
    stableSince = Date.now();
  }
  if (semanticReady) {
    semanticState = await semanticProjectionState(tab.id, semanticReady === true ? {} : semanticReady);
    semanticSince = Date.now();
  }
  if (snapshotChanged) {
    baseSnapshot = snapshotStateById(tab.id, String(snapshotChanged));
    if (!baseSnapshot) {
      scheduleDetach(tab.id);
      throw new Error(`Snapshot id is unavailable or outside the bounded history: ${String(snapshotChanged)}`);
    }
  }

  const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const current = await workerTabs().get(tab.id);
      if (scope) assertScopedDocument(scope, current);
      if (urlContains && String(current.url || "").includes(String(urlContains))) {
        return { waitVersion: WAIT_VERSION, tabId: tab.id, matched: "url", url: redactTabUrl(current.url) };
      }
      if (text) {
        assertTextDocument(current);
        const evaluated = await send(tab.id, "Runtime.evaluate", {
          expression: `Boolean(document.body && document.body.innerText.includes(${JSON.stringify(String(text))}))`,
          returnByValue: true,
        });
        if (textDocument) assertTextDocument(await workerTabs().get(tab.id));
        if (evaluated?.result?.value === true) {
          return { waitVersion: WAIT_VERSION, tabId: tab.id, matched: "text",
            ...(textDocument ? { sameDocument: true, documentGeneration: textGeneration, textMatched: true } : { text: String(text) }) };
        }
      }
      if (smartRef) {
        const live = await inspectLiveRef(tab.id, smartRef);
        const matched = refVisible
          ? live.exists && live.visible
          : refHidden
            ? !live.exists || !live.visible
            : refExists
              ? live.exists
              : live.exists && live.enabled;
        if (matched) {
          return {
            waitVersion: WAIT_VERSION,
            tabId: tab.id,
            matched: refVisible
              ? "ref_visible"
              : refHidden
                ? "ref_hidden"
                : refExists
                  ? "ref_exists"
                  : "ref_enabled",
            ref: smartRef,
            ...live,
            ...refOperationMetadata(tab.id, sourceContext, { validReason: "wait_ref_matched" }),
          };
        }
      }
      if (networkResponseState?.matched) {
        return {
          waitVersion: WAIT_VERSION,
          observationVersion: OBSERVATION_VERSION,
          tabId: tab.id,
          matched: "network_response",
          response: networkResponseState.matched,
        };
      }
      if (networkIdle && networkState) {
        if (networkState.inflight.size === 0 && Date.now() - networkState.lastActivityAt >= quiet) {
          return {
            waitVersion: WAIT_VERSION,
            tabId: tab.id,
            matched: "network_idle",
            quietMs: quiet,
          };
        }
      }
      if (domStable) {
        const generation = currentDocumentGeneration(tab.id);
        const counter = await domMutationCounter(tab.id);
        if (generation !== stableGeneration || counter !== stableCounter) {
          stableGeneration = generation;
          stableCounter = counter;
          stableSince = Date.now();
        } else if (Date.now() - stableSince >= quiet) {
          return {
            waitVersion: WAIT_VERSION,
            tabId: tab.id,
            matched: "dom_stable",
            quietMs: quiet,
            mutationCounter: counter,
          };
        }
      }
      if (semanticReady) {
        const generation = currentDocumentGeneration(tab.id);
        const nextSemantic = await semanticProjectionState(tab.id, semanticReady === true ? {} : semanticReady);
        if (generation !== semanticGeneration || !semanticState || nextSemantic.signature !== semanticState.signature) {
          semanticGeneration = generation;
          semanticState = nextSemantic;
          semanticSince = Date.now();
        } else {
          semanticState = nextSemantic;
          if (semanticState.matched && current.status === "complete" && Date.now() - semanticSince >= quiet) {
            if (scope) await checkScopedDocument(scope);
            return {
              waitVersion: WAIT_VERSION,
              tabId: tab.id,
              matched: "semantic_ready",
              quietMs: quiet,
              nodeCount: semanticState.nodeCount,
              minNodes: semanticState.minNodes,
              documentGeneration: generation,
              ...(semanticDocument ? { sameDocument: true } : {}),
            };
          }
        }
      }
      if (baseSnapshot) {
        const generation = currentDocumentGeneration(tab.id);
        if (generation !== baseSnapshot.documentGeneration) {
          return {
            waitVersion: WAIT_VERSION,
            tabId: tab.id,
            matched: "snapshot_changed",
            snapshotId: baseSnapshot.id,
            reason: "document_generation",
            documentGeneration: generation,
          };
        }
        const counter = await domMutationCounter(tab.id);
        if (
          baseSnapshot.mutationCounter != null &&
          counter !== baseSnapshot.mutationCounter
        ) {
          return {
            waitVersion: WAIT_VERSION,
            tabId: tab.id,
            matched: "snapshot_changed",
            snapshotId: baseSnapshot.id,
            reason: "dom_mutation",
            mutationCounter: counter,
          };
        }
        if (String(current.url || "") !== String(baseSnapshot.url || "")) {
          return {
            waitVersion: WAIT_VERSION,
            tabId: tab.id,
            matched: "snapshot_changed",
            snapshotId: baseSnapshot.id,
            reason: "url",
            url: redactTabUrl(current.url),
          };
        }
      }
      await sleep(100);
    }
    throw new Error(`Timed out waiting in tab ${tab.id}`);
  } finally {
    if(networkState){
      const waiters=networkWaitStates.get(tab.id);
      waiters?.delete(networkState);
      if(waiters?.size===0)networkWaitStates.delete(tab.id);
    }
    if (networkResponseState) {
      removeNetworkResponseWaitState(tab.id, networkResponseState);
    }
    if (smartRequested || text) scheduleDetach(tab.id);
  }
}

type BrowserFillOptions = { tabId?: number; ref: string; value: unknown; submit?: unknown; agentName?: string | null | undefined; after?: unknown };
async function browserFill({ tabId, ref, value, submit, agentName, after }: BrowserFillOptions, guard?: FormDispatchGuard) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Fill requires a valid Chrome tab id");
  if (typeof ref !== "string" || !ref) throw new Error("Fill requires a snapshot ref");
  const afterConfig = normalizeActionAfter(after, tab.id, "fill");
  const submitKey = normalizeAtomicSubmit(submit, "fill");
  const sourceContext = captureRefContextSource(tab.id);
  const wanted = String(value ?? "");
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const { target, point, frameId, sessionId } = guard ? await strictFormTarget(tab.id, ref, guard) :
    await moveAgentCursorToRef(tab.id, ref, { pulse: true, agentName });
  if (!target || (!guard && !point)) throw new Error(`Fill target is no longer actionable: ${ref}`);
  const outcome = await setEditableTargetValue(tab.id, target, wanted, { label: ref, ...(guard ? { guard } : {}) });
  if (submitKey) {
    await dispatchKeyChord(tab.id, submitKey, target.sessionId || null);
    refStates.delete(tab.id);
  }
  const afterResult = await runActionAfter(tab.id, afterConfig);
  scheduleActionDetach(tab.id, { afterResult, preserveRefContext: true });
  const refContext = refOperationMetadata(tab.id, sourceContext, {
    validReason: afterResult?.snapshot ? "compound_snapshot_created" : "input_target_retained",
    invalidReason: submitKey ? "atomic_submit_invalidated_snapshot" : "no_active_snapshot",
  });
  return {
    inputVersion: INPUT_VERSION,
    ...(afterConfig?.waitFor === "text" ? { actionDispatched: true, primaryActionSucceeded: true, outcomeUncertain: false } : {}),
    tabId: tab.id,
    ref,
    point,
    frameId,
    sessionScope: sessionId ? "child" : "root",
    value: outcome.value,
    kind: outcome.kind || null,
    submit: submitKey ? { key: submitKey, dispatched: true } : null,
    compoundActionVersion: COMPOUND_ACTION_VERSION,
    after: afterResult,
    ...refContext,
  };
}

// One explicit, bounded form preparation command. No submit/click/key/eval
// steps and no semantic/fuzzy rebinding. A retained ref alone is insufficient:
// the backend node, frame, session, role and name must also stay identical.
type FormFillStep =
  | { action: "fill"; ref: string; value: string }
  | { action: "select"; ref: string; option: string }
  | { action: "check"; ref: string; checked: boolean };

function normalizeFormFillSteps(input: unknown): FormFillStep[] {
  if (!Array.isArray(input) || !input.length || input.length > 10) throw new Error("form_fill requires 1 to 10 explicit form steps");
  let totalChars = 0;
  const seen = new Set<string>();
  const steps = input.map((raw): FormFillStep => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid form_fill step");
    const { action, ref } = raw;
    if (typeof ref !== "string" || !/^@e\d+$/.test(ref) || seen.has(ref)) throw new Error("form_fill requires distinct observed @e refs");
    seen.add(ref);
    const key = action === "fill" ? "value" : action === "select" ? "option" : action === "check" ? "checked" : null;
    if (!key || Object.keys(raw).some((field) => !["action", "ref", key].includes(field))) throw new Error("Unknown or unsupported form_fill step/field");
    if (action === "check" && typeof raw.checked === "boolean") return { action, ref, checked: raw.checked };
    if (action === "fill" && typeof raw.value === "string" && raw.value.length <= 100_000) {
      totalChars += raw.value.length;
      return { action, ref, value: raw.value };
    }
    if (action === "select" && typeof raw.option === "string" && raw.option.length > 0 && raw.option.length <= 10_000) {
      totalChars += raw.option.length;
      return { action, ref, option: raw.option };
    }
    throw new Error("Invalid form_fill value");
  });
  if (totalChars > 100_000) throw new Error("form_fill total input exceeds 100,000 characters");
  return steps;
}

type FormTarget = { backendNodeId: number; frameId: string; sessionId?: string | null; targetId?: string | null; role: string; name: string; documentGeneration: number };
function sameFormTarget(original: FormTarget, current: FormTarget | undefined): boolean {
  return Boolean(current && current.backendNodeId === original.backendNodeId &&
    current.frameId === original.frameId && current.sessionId === original.sessionId &&
    current.targetId === original.targetId && current.documentGeneration === original.documentGeneration &&
    current.role === original.role && current.name === original.name);
}

// The immediate setter receipt is not proof that another field's change
// handler left its value intact. Verify exact targets after the last action
// with a fixed read that returns only a boolean (never the raw field value).
async function readFormValueMatch(tabId: number, target: FormTarget, step: FormFillStep, validate: () => void): Promise<boolean> {
  validate();
  const resolved = await send(tabId, "DOM.resolveNode", { backendNodeId: target.backendNodeId }, target.sessionId ?? null);
  const objectId = cdpResolvedObjectId(resolved);
  if (!objectId) throw new Error("Observed form control is unavailable for final verification");
  try {
    validate();
    const response = await send(tabId, "Runtime.callFunctionOn", {
      objectId,
      functionDeclaration: `function(action, expected) {
        if (!this.isConnected) return { verified: null };
        const tag = String(this.tagName || '').toUpperCase();
        const type = String(this.type || '').toLowerCase();
        if (action === 'fill') {
          const blocked = ['button','checkbox','color','file','hidden','image','radio','range','reset','submit'];
          if (this.isContentEditable) return { verified: String(this.textContent ?? '') === expected };
          if (tag !== 'TEXTAREA' && (tag !== 'INPUT' || blocked.includes(type))) return { verified: null };
          return { verified: String(this.value ?? '') === expected };
        }
        if (action === 'select' && tag === 'SELECT') {
          const options = Array.from(this.options || []);
          const byValue = options.filter(option => option.value === expected);
          const candidates = byValue.length ? byValue : options.filter(option => (option.label || option.textContent || '').trim() === expected);
          const match = candidates[0];
          return { verified: Boolean(candidates.length === 1 && match && Array.from(this.selectedOptions || []).includes(match)) };
        }
        if (action === 'check' && tag === 'INPUT' && ['checkbox','radio'].includes(type))
          return { verified: Boolean(this.checked) === expected };
        return { verified: null };
      }`,
      arguments: [{ value: step.action }, { value: step.action === "fill" ? step.value : step.action === "select" ? step.option : step.checked }],
      returnByValue: true,
    }, target.sessionId ?? null);
    validate();
    const match = cdpObject(response?.result?.value)?.verified;
    if (response?.exceptionDetails || typeof match !== "boolean") throw new Error("Final form value verification is unavailable");
    return match;
  } finally {
    await send(tabId, "Runtime.releaseObject", { objectId }, target.sessionId ?? null).catch(() => {});
  }
}

async function browserFormFill({ tabId, snapshotId, documentGeneration, steps: rawSteps, agentName, admissionToken }: {
  tabId: number; snapshotId: string; documentGeneration: number; steps: unknown; agentName?: string | null; admissionToken: string;
}, admission: { port: NativeMessagingPort | null; generation: number }) {
  const steps = normalizeFormFillSteps(rawSteps);
  if (!Number.isSafeInteger(tabId) || tabId < 1 || !Number.isSafeInteger(documentGeneration) || documentGeneration < 1 ||
      typeof snapshotId !== "string" || !snapshotId || snapshotId.length > 240 ||
      typeof admissionToken !== "string" || !/^[0-9a-f-]{36}$/u.test(admissionToken)) throw new Error("form_fill requires exact tab, snapshot, generation, and Local admission");
  const started = Date.now(), deadline = started + 45_000;
  const tab = await chooseTab(tabId);
  const base = snapshotStateById(tabId, snapshotId);
  const source = refStates.get(tabId);
  const result: { index: number; action: FormFillStep["action"]; ref: string; status: "completed" | "not_dispatched" | "uncertain" | "not_attempted"; reason?: string; finalValueMatch?: boolean | null }[] = [];
  let stoppedReason: string | null = null;
  let finalSnapshot: SnapshotProjectionResponse | null = null;
  let observationError: string | null = null;
  let totalCompleted = 0;
  let dispatchUncertain = false;
  const documentStillCurrent = () => Boolean(admission.port && nativePort === admission.port && localBridgeConnected && localBridgeGeneration === admission.generation) &&
    browserEnabled && hasCurrentBrowserControlConsent() &&
    currentDocumentGeneration(tabId) === documentGeneration && source &&
    attachedTabs.get(tabId) === source.debuggerLease && attachedTabs.get(tabId)?.sessionRevision === source.sessionRevision &&
    !dialogStates.get(tabId);
  const stop = (reason: string) => { stoppedReason ??= reason; };
  const observe = async () => {
    if (!documentStillCurrent()) throw new Error("Document, connection, consent, or dialog state changed");
    const currentTab = await workerTabs().get(tabId);
    if (currentTab?.url !== tab.url || !documentStillCurrent()) throw new Error("Tab URL or document changed");
    const fresh = await browserSnapshot({ tabId, ...snapshotArgsFromBase(base) });
    if (fresh.restricted || fresh.pageKind !== "web" || fresh.tab?.id !== tabId ||
        fresh.snapshot?.documentGeneration !== documentGeneration || !documentStillCurrent() ||
        refStates.get(tabId)?.snapshotId !== fresh.snapshot.id) throw new Error("Exact document observation is unavailable");
    finalSnapshot = fresh;
    return fresh;
  };
  const originalTargets = new Map<string, FormTarget>();
  const allowedRoles = { fill: ["textbox", "searchbox", "spinbutton"], select: ["combobox", "listbox"], check: ["checkbox", "radio", "switch"] };
  // Reject the whole request before mutation if any input was not in the
  // current grounded snapshot; never turn a guessed ref into a live target.
  if (tab.id !== tabId || !base || !source || source.snapshotId !== snapshotId ||
      source.documentGeneration !== documentGeneration || base.documentGeneration !== documentGeneration ||
      currentDocumentGeneration(tabId) !== documentGeneration || base.url !== tab.url || base.filters.rootRef ||
      !documentStillCurrent()) {
    stop("source_snapshot_not_current");
  } else {
    for (const step of steps) {
      const target = source.refs.get(step.ref);
      if (!target || !Number.isSafeInteger(target.backendNodeId) ||
          !allowedRoles[step.action].includes(target.role) ||
          (step.action === "check" && target.role === "radio" && !step.checked) ||
          !base.elements.some((element) => element.ref === step.ref)) {
        stop("unobserved_or_unsupported_form_target");
        break;
      }
      originalTargets.set(step.ref, { ...target });
    }
  }
  const sameFormTargets = () => [...originalTargets].every(([ref, original]) =>
    sameFormTarget(original, refStates.get(tabId)?.refs?.get(ref)));
  // Refresh inside the worker between mutations. This detects re-renders
  // even where Chrome reuses the public semantic ref for a different node.
  if (!stoppedReason) {
    for (const [index, step] of steps.entries()) {
      let dispatched = false, admissionDenied = false;
      const original = originalTargets.get(step.ref)!;
      try {
        if (Date.now() >= deadline) throw new Error("Form preparation time budget reached");
        const fresh = await observe();
        if (Date.now() >= deadline || !sameFormTargets()) {
          throw new Error("Observed form target changed; fresh review required");
        }
        const expectedSnapshot = fresh.snapshot!.id;
        const validate = (target: unknown) => {
          const current = refStates.get(tabId);
          if (Date.now() >= deadline || !documentStillCurrent() ||
              current?.snapshotId !== expectedSnapshot ||
              !sameFormTargets() ||
              !sameFormTarget(original, target as FormTarget | undefined)) {
            throw new Error("Observed form identity changed before dispatch");
          }
        };
        let stepAdmitted = false;
        const guard: FormDispatchGuard = {
          validate,
          admit: async (target) => {
            validate(target);
            // Each field is a separately admitted mutation on the existing
            // authenticated Local connection, not a 45-second blanket grant.
            try {
              const response = cdpObject(await requestLocalAction("form_fill.admit_step", {
                token: admissionToken, tabId, snapshotId, documentGeneration, stepIndex: index,
              }, { timeoutMs: 2_000 }));
              if (response?.admitted !== true || response.stepIndex !== index) throw new Error("Form step admission was denied");
              stepAdmitted = true;
            } catch (error) {
              admissionDenied = true;
              throw error;
            }
          },
          dispatch: (target) => {
            validate(target);
            if (!stepAdmitted) throw new Error("No active form step admission");
            stepAdmitted = false;
            dispatched = true;
            finalSnapshot = null;
          },
        };
        const args = { tabId, ref: step.ref, agentName };
        const receipt = cdpObject(await (step.action === "fill" ? browserFill({ ...args, value: step.value }, guard) :
          step.action === "select" ? browserSelect({ ...args, option: step.option }, guard) :
          browserCheck({ ...args, checked: step.checked }, guard)));
        const postcondition = step.action === "fill" ? receipt?.value === step.value :
          step.action === "select" ? receipt?.selected === true && (receipt?.value === step.option || receipt?.label === step.option) :
          receipt?.checked === step.checked;
        if (!dispatched || receipt?.tabId !== tabId || receipt?.ref !== step.ref || receipt?.sourceSnapshotId !== expectedSnapshot || receipt?.sourceDocumentGeneration !== documentGeneration ||
            receipt?.outcomeUncertain === true || receipt?.primaryActionSucceeded === false || !postcondition) {
          throw new Error("Form step outcome was not verified");
        }
        totalCompleted++;
        result.push({ index, action: step.action, ref: step.ref, status: "completed", finalValueMatch: null });
      } catch {
        dispatchUncertain = dispatched;
        result.push({ index, action: step.action, ref: step.ref, status: dispatched ? "uncertain" : "not_dispatched",
          reason: dispatched ? "post_dispatch_outcome_unverified" : admissionDenied ? "step_admission_denied" : "target_or_context_changed" });
        stop(dispatched ? "step_outcome_uncertain" : admissionDenied ? "step_admission_denied" : "step_not_dispatched");
        break;
      }
    }
  }
  // No replay, no alternative tab, no inspection on a changed document. A
  // successful mutation remains successful even if its final observation fails.
  if (result.some((step) => step.status === "completed" || step.status === "uncertain") && !finalSnapshot) {
    try { await observe(); }
    catch { observationError = "Final same-document observation unavailable; inspect the exact tab before continuing."; }
  }
  for (let index = result.length; index < steps.length; index++) {
    const step = steps[index]!;
    result.push({ index, action: step.action, ref: step.ref, status: "not_attempted" });
  }
  const complete = totalCompleted === steps.length;
  let finalVerified = 0, finalMismatched = 0;
  const expectedFinalSnapshotId = (finalSnapshot as SnapshotProjectionResponse | null)?.snapshot?.id;
  if (finalSnapshot && expectedFinalSnapshotId && totalCompleted) {
    for (const item of result) {
      if (item.status !== "completed") continue;
      const original = originalTargets.get(item.ref)!;
      const validate = () => {
        if (Date.now() >= deadline || !documentStillCurrent() ||
            refStates.get(tabId)?.snapshotId !== expectedFinalSnapshotId ||
            !sameFormTarget(original, lookupRef(tabId, item.ref))) {
          throw new Error("Exact form value target changed");
        }
      };
      try {
        item.finalValueMatch = await readFormValueMatch(tabId, original, steps[item.index]!, validate);
        if (item.finalValueMatch) finalVerified++;
        else finalMismatched++;
      } catch {
        item.finalValueMatch = null;
      }
    }
    if (!documentStillCurrent() || refStates.get(tabId)?.snapshotId !== expectedFinalSnapshotId) {
      // Do not offer stale refs/observations associated with another document,
      // replacement snapshot, or a no-longer-admitted transport.
      finalSnapshot = null;
      observationError = "Final exact-tab observation changed during verification.";
    }
  }
  const finalUnverified = totalCompleted - finalVerified - finalMismatched;
  if (finalMismatched > 0 || finalUnverified > 0) {
    stop(finalMismatched ? "final_form_value_mismatch" : "final_form_value_unverified");
    observationError ??= finalMismatched ?
      "A previously completed field no longer matches the requested value; review before continuing." :
      "One or more completed field values could not be verified on the exact original target.";
  }
  const allFinalValuesVerified = complete && finalVerified === steps.length;
  const observationOk = Boolean(finalSnapshot) && !observationError;
  return {
    formFillVersion: FORM_FILL_VERSION, tabId,
    requested: steps.length, completed: totalCompleted, finalVerified, finalMismatched, finalUnverified, steps: result, stoppedReason,
    actionDispatched: totalCompleted > 0 || dispatchUncertain,
    primaryActionSucceeded: allFinalValuesVerified && observationOk,
    outcomeUncertain: dispatchUncertain,
    after: { ok: observationOk, snapshot: finalSnapshot, ...(observationError ? { error: observationError } : {}) },
    ...refOperationMetadata(tabId, { sourceSnapshotId: snapshotId, sourceDocumentGeneration: documentGeneration }),
    ...(!documentStillCurrent() || !finalSnapshot ? { refContextValid: false, freshSnapshotRequired: true, currentSnapshotId: null } : {}),
    elapsedMs: Date.now() - started,
    next: allFinalValuesVerified && observationOk ? "Review the returned snapshot before a separate submit or other action." :
      "Inspect the exact tab and remaining fields; never replay the whole form batch.",
  };
}

type KeyEventFields = { code?: string; windowsVirtualKeyCode?: number; nativeVirtualKeyCode?: number; text?: string };
function keyEventMetadata(key: string, modifiers: number = 0) {
  const special: Record<string, KeyEventFields> = {
    Enter: { code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: "\r" },
    Tab: { code: "Tab", windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 },
    Escape: { code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
    Backspace: { code: "Backspace", windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 },
    Delete: { code: "Delete", windowsVirtualKeyCode: 46, nativeVirtualKeyCode: 46 },
    ArrowLeft: { code: "ArrowLeft", windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37 },
    ArrowUp: { code: "ArrowUp", windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 },
    ArrowRight: { code: "ArrowRight", windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 },
    ArrowDown: { code: "ArrowDown", windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 },
    " ": { code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: " " },
  };
  const metadata = special[key] || {};
  const text = modifiers === 0 && typeof metadata.text === "string" ? metadata.text : null;
  return {
    ...(metadata.code ? { code: metadata.code } : {}),
    ...(Number.isInteger(metadata.windowsVirtualKeyCode) ? { windowsVirtualKeyCode: metadata.windowsVirtualKeyCode } : {}),
    ...(Number.isInteger(metadata.nativeVirtualKeyCode) ? { nativeVirtualKeyCode: metadata.nativeVirtualKeyCode } : {}),
    ...(text != null ? { text, unmodifiedText: text } : {}),
  };
}

function parseKeyChord(chord: unknown): { key: string; modifiers: number } {
  const parts = String(chord || "").split("+").map((item) => item.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error("Key is required");
  let modifiers = 0;
  let key = parts.pop();
  if (!key) throw new Error("Key is required");
  for (const modifier of parts) {
    const normalized = modifier.toLowerCase();
    if (normalized === "alt" || normalized === "option") modifiers |= 1;
    else if (normalized === "ctrl" || normalized === "control") modifiers |= 2;
    else if (normalized === "meta" || normalized === "cmd" || normalized === "command") modifiers |= 4;
    else if (normalized === "shift") modifiers |= 8;
    else throw new Error(`Unsupported modifier: ${modifier}`);
  }
  const aliases: Record<string, string> = {
    esc: "Escape",
    return: "Enter",
    space: " ",
    arrowup: "ArrowUp",
    arrowdown: "ArrowDown",
    arrowleft: "ArrowLeft",
    arrowright: "ArrowRight",
  };
  key = aliases[key.toLowerCase()] || key;
  return { key, modifiers };
}

async function focusRefForInput(tabId: number, ref: string, { agentName, requireEditable = false }: { agentName?: string | null | undefined; requireEditable?: boolean } = {}) {
  const moved = await moveAgentCursorToRefWithRevalidation(tabId, ref, { pulse: true, agentName });
  if (!moved.target) throw new Error(`Semantic target became stale before keyboard dispatch: ${moved.actionabilityReason}`);
  const target = moved.target;
  const resolved = await send(tabId, "DOM.resolveNode", { backendNodeId: target.backendNodeId }, target.sessionId);
  const objectId = resolved?.object?.objectId;
  if (!objectId) throw new Error(`Unable to resolve element: ${ref}`);
  let retained=false;
  try {
  const focused = await send(tabId, "Runtime.callFunctionOn", {
    objectId,
    functionDeclaration: `function(requireEditable) {
      const tag = String(this.tagName || '').toUpperCase();
      const inputType = String(this.type || '').toLowerCase();
      const blockedInputTypes = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);
      const editable = Boolean(this.isContentEditable) || tag === 'TEXTAREA' || (tag === 'INPUT' && !blockedInputTypes.has(inputType));
      if (requireEditable && !editable) throw new Error('Target is not a supported editable control');
      if (typeof this.focus !== 'function') throw new Error('Target cannot receive keyboard focus');
      this.focus({ preventScroll: true });
      const active = this.ownerDocument?.activeElement;
      const hasFocus = active === this || Boolean(this.contains?.(active));
      return { focused: hasFocus, editable, tagName: tag.toLowerCase() || null };
    }`,
    arguments: [{ value: Boolean(requireEditable) }],
    returnByValue: true,
  }, target.sessionId);
  if (focused?.exceptionDetails) throw new Error(focused.exceptionDetails?.text || `Unable to focus element: ${ref}`);
  const state = cdpObject(focused?.result?.value) || {};
  if (state.focused !== true) throw new Error(`Keyboard focus postcondition failed for ${ref}`);
  retained=true;
  return { ...moved, objectId, editable: Boolean(state.editable), tagName: state.tagName || null };
  }finally{if(!retained)await send(tabId,"Runtime.releaseObject",{objectId},target.sessionId).catch(()=>{});}

}

async function readFocusedEditableValue(tabId: number, objectId: string | null, sessionId: string | null) {
  if (!objectId) return null;
  const result = await send(tabId, "Runtime.callFunctionOn", {
    objectId,
    functionDeclaration: `function() {
      if ('value' in this) return String(this.value ?? '').slice(0, 100000);
      if (this.isContentEditable) return String(this.textContent ?? '').slice(0, 100000);
      return null;
    }`,
    returnByValue: true,
  }, sessionId);
  return result?.result?.value ?? null;
}

async function dispatchKeyChord(tabId: number, key: unknown, sessionId: string | null = null) {
  const chord = parseKeyChord(key);
  const printable = chord.key.length === 1 && chord.modifiers === 0;
  const keyMetadata = keyEventMetadata(chord.key, chord.modifiers);
  await send(tabId, "Input.dispatchKeyEvent", {
    type: "keyDown",
    key: chord.key,
    modifiers: chord.modifiers,
    ...keyMetadata,
    ...(printable && !Object.hasOwn(keyMetadata, "text") ? { text: chord.key, unmodifiedText: chord.key } : {}),
  }, sessionId);
  await send(tabId, "Input.dispatchKeyEvent", {
    type: "keyUp",
    key: chord.key,
    modifiers: chord.modifiers,
    ...(keyMetadata.code ? { code: keyMetadata.code } : {}),
    ...(Number.isInteger(keyMetadata.windowsVirtualKeyCode) ? { windowsVirtualKeyCode: keyMetadata.windowsVirtualKeyCode } : {}),
    ...(Number.isInteger(keyMetadata.nativeVirtualKeyCode) ? { nativeVirtualKeyCode: keyMetadata.nativeVirtualKeyCode } : {}),
  }, sessionId);
  return chord;
}

function normalizeAtomicSubmit(submit: unknown, actionName: string) {
  if (submit == null) return null;
  const key = String(submit);
  if (key !== "Enter") throw new Error(`${actionName} submit currently supports only Enter`);
  return key;
}

type BrowserPressOptions = { tabId?: number; key: unknown; ref?: string; agentName?: string | null | undefined; after?: unknown };
async function browserPress({ tabId, key, ref, agentName, after }: BrowserPressOptions) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Press requires a valid Chrome tab id");
  if (ref != null && (typeof ref !== "string" || !ref)) throw new Error("Press requires a valid snapshot ref");
  const afterConfig = normalizeActionAfter(after, tab.id, "press");
  const sourceContext = ref ? captureRefContextSource(tab.id) : null;
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  await send(tab.id, "Page.bringToFront");
  const focused = ref ? await focusRefForInput(tab.id, ref, { agentName }) : null;
  if(focused)await send(tab.id,"Runtime.releaseObject",{objectId:focused.objectId},focused.sessionId).catch(()=>{});
  const sessionId = focused?.sessionId || null;
  const chord = await dispatchKeyChord(tab.id, key, sessionId);
  const afterResult = await runActionAfter(tab.id, afterConfig);
  scheduleActionDetach(tab.id, { afterResult, preserveRefContext: Boolean(ref) });
  const refContext = ref
    ? refOperationMetadata(tab.id, sourceContext, {
        validReason: afterResult?.snapshot ? "compound_snapshot_created" : "input_target_retained",
      })
    : refContextMetadata(tab.id, { validReason: afterResult?.snapshot ? "compound_snapshot_created" : "current_snapshot" });
  return {
    inputVersion: INPUT_VERSION,
    ...(afterConfig?.waitFor === "text" ? { actionDispatched: true, primaryActionSucceeded: true, outcomeUncertain: false } : {}),
    tabId: tab.id,
    key: chord.key,
    modifiers: chord.modifiers,
    ref: ref || null,
    frameId: focused?.frameId || null,
    sessionScope: sessionId ? "child" : "root",
    compoundActionVersion: COMPOUND_ACTION_VERSION,
    after: afterResult,
    ...refContext,
  };
}

type BrowserTypeTextOptions = { tabId?: number; ref: string; text: unknown; delayMs?: number; submit?: unknown; agentName?: string | null | undefined; after?: unknown };
async function browserTypeText({ tabId, ref, text, delayMs = 0, submit, agentName, after }: BrowserTypeTextOptions) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Type text requires a valid Chrome tab id");
  if (typeof ref !== "string" || !ref) throw new Error("Type text requires a snapshot ref");
  const afterConfig = normalizeActionAfter(after, tab.id, "type_text");
  const submitKey = normalizeAtomicSubmit(submit, "type_text");
  const sourceContext = captureRefContextSource(tab.id);
  const value = String(text ?? "");
  if (value.length > 100_000) throw new Error("type_text is limited to 100000 characters");
  const boundedDelayMs = Math.max(0, Math.min(Math.floor(Number(delayMs) || 0), 200));
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  await send(tab.id, "Page.bringToFront");
  const focused = await focusRefForInput(tab.id, ref, { agentName, requireEditable: true });
  const sessionId = focused.sessionId || null;
  try {
  const sequential = value.length <= 2_000 && /^[\x20-\x7E]*$/.test(value);
  if (sequential) {
    for (let index = 0; index < value.length; index += 1) {
      const character = value[index];
      await send(tab.id, "Input.dispatchKeyEvent", {
        type: "keyDown",
        key: character,
        text: character,
        modifiers: 0,
      }, sessionId);
      await send(tab.id, "Input.dispatchKeyEvent", {
        type: "keyUp",
        key: character,
        modifiers: 0,
      }, sessionId);
      if (boundedDelayMs > 0 && index < value.length - 1) await sleep(boundedDelayMs);
    }
  } else if (value) {
    await send(tab.id, "Input.insertText", { text: value }, sessionId);
  }
  const actualValue = await readFocusedEditableValue(tab.id, focused.objectId, sessionId);
  if (submitKey) {
    await dispatchKeyChord(tab.id, submitKey, sessionId);
    refStates.delete(tab.id);
  }
  const afterResult = await runActionAfter(tab.id, afterConfig);
  scheduleActionDetach(tab.id, { afterResult, preserveRefContext: true });
  const refContext = refOperationMetadata(tab.id, sourceContext, {
    validReason: afterResult?.snapshot ? "compound_snapshot_created" : "input_target_retained",
    invalidReason: submitKey ? "atomic_submit_invalidated_snapshot" : "no_active_snapshot",
  });
  return {
    inputVersion: INPUT_VERSION,
    ...(afterConfig?.waitFor === "text" ? { actionDispatched: true, primaryActionSucceeded: true, outcomeUncertain: false } : {}),
    tabId: tab.id,
    ref,
    mode: sequential ? "key_events" : "insert_text",
    characters: [...value].length,
    delayMs: boundedDelayMs,
    value: actualValue,
    submit: submitKey ? { key: submitKey, dispatched: true } : null,
    frameId: focused.frameId,
    sessionScope: sessionId ? "child" : "root",
    compoundActionVersion: COMPOUND_ACTION_VERSION,
    after: afterResult,
    ...refContext,
  };
  }finally{await send(tab.id,"Runtime.releaseObject",{objectId:focused.objectId},sessionId).catch(()=>{});}

}

async function browserEval({ tabId, expression }: { tabId?: number; expression: unknown }) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Eval requires a valid Chrome tab id");
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const evaluated = await send(tab.id, "Runtime.evaluate", {
    expression: String(expression || ""),
    awaitPromise: true,
    returnByValue: true,
  });
  scheduleDetach(tab.id);
  if (evaluated?.exceptionDetails) {
    throw new Error(evaluated.exceptionDetails?.text || "Runtime.evaluate failed");
  }
  return {
    tabId: tab.id,
    value: evaluated?.result?.value ?? null,
    type: evaluated?.result?.type ?? null,
  };
}

function recordTabCreation(tab: WorkerTab | null) {
  if (typeof tab?.id !== "number" || !Number.isInteger(tab.id)) return null;
  const event = {
    sequence: ++tabCreationSequence,
    createdAt: new Date().toISOString(),
    tabId: tab.id,
    windowId: tab.windowId ?? null,
    openerTabId: typeof tab.openerTabId === "number" && Number.isInteger(tab.openerTabId) ? tab.openerTabId : null,
  };
  tabCreationEvents.push(event);
  if (tabCreationEvents.length > MAX_TAB_CREATION_EVENTS) {
    tabCreationEvents.splice(0, tabCreationEvents.length - MAX_TAB_CREATION_EVENTS);
  }
  return event;
}

type WorkerWindowInfo = { id: number; type?: string };
type WorkerWindowsAccess = {
  getAll(options: { populate: boolean }): Promise<WorkerWindowInfo[]>;
  update?: (windowId: number, options: { focused: boolean }) => Promise<unknown>;
};
function workerWindows(): WorkerWindowsAccess | null {
  return (globalThis as typeof globalThis & { chrome?: { windows?: WorkerWindowsAccess } }).chrome?.windows ?? null;
}
async function browserWindowTypes(): Promise<Map<number, string | null>> {
  const windowsApi = workerWindows();
  if (!windowsApi?.getAll) return new Map();
  try {
    const windows = await windowsApi.getAll({ populate: false });
    return new Map(windows.map((window) => [window.id, window.type || null]));
  } catch {
    return new Map();
  }
}

function redactTabUrl(raw:string):string;
function redactTabUrl(raw:string|undefined):string|undefined;
function redactTabUrl(raw:string|undefined):string|undefined{
  if(raw===undefined)return raw;
  const secretKey=(key:string)=>/(?:token|secret|password|passwd|api[_-]?key|session[_-]?(?:id|key)|auth[_-]?(?:code|key)|^(?:code|session|key|auth|credential|signature|sig)$)/iu.test(key);
  try{
    const url=new URL(raw);
    let changed=Boolean(url.username||url.password);
    url.username="";url.password="";
    for(const key of [...new Set(url.searchParams.keys())]){
      if(secretKey(key)){url.searchParams.set(key,"[REDACTED]");changed=true;}
    }
    // OAuth fragments and hash-router query parameters both carry secrets.
    const fragment=url.hash.slice(1);
    const query=fragment.includes("?")?fragment.slice(fragment.indexOf("?")+1):fragment;
    const params=new URLSearchParams(query);
    if([...params.keys()].some(secretKey)){url.hash="[REDACTED]";changed=true;}
    return changed?url.toString():raw;
  }catch{return raw;}
}

function publicTab(tab: WorkerTab, { windowTypes = new Map<number, string | null>(), creation = null }: { windowTypes?: Map<number, string | null>; creation?: TabCreationEvent | null } = {}) {
  const policy = classifyBrowserPage(tab);
  return {
    id: tab.id,
    windowId: tab.windowId,
    windowType: typeof tab.windowId === "number" ? windowTypes.get(tab.windowId) || null : null,
    index: tab.index,
    active: tab.active,
    pinned: tab.pinned,
    title: tab.title,
    url: redactTabUrl(tab.url),
    pendingUrl: tab.pendingUrl ? redactTabUrl(tab.pendingUrl) : null,
    status: tab.status,
    pageKind: policy.kind,
    debuggerSupported: policy.debuggerSupported,
    openerTabId: typeof tab.openerTabId === "number" && Number.isInteger(tab.openerTabId) ? tab.openerTabId : null,
    createdSequence: creation?.sequence ?? null,
    createdAt: creation?.createdAt ?? null,
  };
}

function creationEventForTab(tabId: number): TabCreationEvent | null {
  for (let index = tabCreationEvents.length - 1; index >= 0; index -= 1) {
    const event=tabCreationEvents[index];
    if(event?.tabId===tabId)return event;
  }
  return null;
}

async function browserTabsList() {
  const [tabs, windowTypes] = await Promise.all([
    workerTabs().query({}),
    browserWindowTypes(),
  ]);
  return tabs.map((tab) => publicTab(tab, {
    windowTypes,
    creation: typeof tab.id === "number" ? creationEventForTab(tab.id) : null,
  }));
}

async function newTabsSince(sequence: number, { openerTabId = null }: { openerTabId?: number | null } = {}) {
  const events = tabCreationEvents.filter((event) => event.sequence > sequence);
  if (events.length === 0) return [];
  const windowTypes = await browserWindowTypes();
  const result: ReturnType<typeof publicTab>[] = [];
  const seen = new Set<number>();
  for (const event of events) {
    if (seen.has(event.tabId)) continue;
    seen.add(event.tabId);
    let tab;
    try {
      tab = await workerTabs().get(event.tabId);
    } catch {
      continue;
    }
    if (Number.isInteger(openerTabId) && tab.openerTabId !== openerTabId) continue;
    result.push(publicTab(tab, { windowTypes, creation: event }));
  }
  return result;
}

async function discoverNewTabs(sequence: number, openerTabId: number | null, graceMs: number = TAB_CREATION_DISCOVERY_GRACE_MS) {
  const deadline = Date.now() + Math.max(0, graceMs);
  do {
    const tabs = await newTabsSince(sequence, { openerTabId });
    if (tabs.length > 0) return tabs;
    if (Date.now() >= deadline) break;
    await sleep(25);
  } while (true);
  return [];
}

function downloadName(filename = "") {
  const normalized = String(filename || "").replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : null;
}

type WorkerDownloadItem = {
  id?: number; filename?: string; mime?: string; state?: string; danger?: string;
  paused?: boolean; canResume?: boolean; bytesReceived?: number; totalBytes?: number;
  fileSize?: number; exists?: boolean; error?: string; startTime?: string; endTime?: string;
};
type WorkerDownloadsAccess = {
  search(filters: { id: number }): Promise<WorkerDownloadItem[]>;
  onCreated?: { addListener(listener: (item: WorkerDownloadItem) => void): void };
};
function workerDownloads(): WorkerDownloadsAccess | null {
  return (globalThis as typeof globalThis & { chrome?: { downloads?: WorkerDownloadsAccess } }).chrome?.downloads ?? null;
}
function recordDownloadCreation(item: WorkerDownloadItem | null) {
  if (typeof item?.id !== "number" || !Number.isInteger(item.id)) return null;
  const event = {
    sequence: ++downloadCreationSequence,
    createdAt: new Date().toISOString(),
    downloadId: item.id,
  };
  downloadCreationEvents.push(event);
  if (downloadCreationEvents.length > MAX_DOWNLOAD_CREATION_EVENTS) {
    downloadCreationEvents.splice(0, downloadCreationEvents.length - MAX_DOWNLOAD_CREATION_EVENTS);
  }
  return event;
}

function creationEventForDownload(downloadId: number): DownloadCreationEvent | null {
  for (let index = downloadCreationEvents.length - 1; index >= 0; index -= 1) {
    const event=downloadCreationEvents[index];
    if(event?.downloadId===downloadId)return event;
  }
  return null;
}

function publicDownload(item: WorkerDownloadItem, { creation = null, includeFilename = false }: { creation?: DownloadCreationEvent | null; includeFilename?: boolean } = {}) {
  return {
    id: item.id,
    name: downloadName(item.filename),
    mimeType: item.mime || null,
    state: item.state || null,
    danger: item.danger || null,
    paused: Boolean(item.paused),
    canResume: Boolean(item.canResume),
    bytesReceived: Number.isFinite(item.bytesReceived) ? item.bytesReceived : null,
    totalBytes: Number.isFinite(item.totalBytes) ? item.totalBytes : null,
    fileSize: Number.isFinite(item.fileSize) ? item.fileSize : null,
    exists: item.exists !== false,
    error: item.error || null,
    startTime: item.startTime || null,
    endTime: item.endTime || null,
    createdSequence: creation?.sequence ?? null,
    createdAt: creation?.createdAt ?? null,
    ...(includeFilename ? { filename: item.filename || null } : {}),
  };
}

async function downloadById(downloadId: number, { includeFilename = false }: { includeFilename?: boolean } = {}) {
  const downloadsApi = workerDownloads();
  if (!downloadsApi?.search) return null;
  const items = await downloadsApi.search({ id: downloadId });
  const item = items?.[0];
  if (!item) return null;
  return publicDownload(item, {
    creation: creationEventForDownload(downloadId),
    includeFilename,
  });
}

async function newDownloadsSince(sequence: number) {
  if (!workerDownloads()?.search) return [];
  const events = downloadCreationEvents
    .filter((event) => event.sequence > sequence)
    .slice(0, MAX_DOWNLOADS_PER_ACTION);
  const downloads: NonNullable<Awaited<ReturnType<typeof downloadById>>>[] = [];
  for (const event of events) {
    const item = await downloadById(event.downloadId);
    if (item) downloads.push(item);
  }
  return downloads;
}

async function discoverNewDownloads(sequence: number, graceMs = DOWNLOAD_DISCOVERY_GRACE_MS) {
  if (!workerDownloads()?.search) return [];
  const deadline = Date.now() + Math.max(0, graceMs);
  do {
    const downloads = await newDownloadsSince(sequence);
    if (downloads.length > 0) return downloads;
    if (Date.now() >= deadline) break;
    await sleep(25);
  } while (true);
  return [];
}

type BrowserDownloadWaitOptions = { downloadId?: number; sinceSequence?: number; timeoutMs?: number };
async function browserDownloadWait({ downloadId, sinceSequence, timeoutMs = 60_000 }: BrowserDownloadWaitOptions = {}) {
  const hasDownloadId = typeof downloadId === "number" && Number.isInteger(downloadId) && downloadId >= 0;
  const hasSinceSequence = typeof sinceSequence === "number" && Number.isInteger(sinceSequence) && sinceSequence >= 0;
  if (hasDownloadId === hasSinceSequence) {
    throw new Error("Exactly one of downloadId or sinceSequence is required");
  }
  if (!workerDownloads()?.search) throw new Error("Chrome downloads API is unavailable");
  if (hasDownloadId && !creationEventForDownload(downloadId!)) throw new Error("Download was not created in this Browser session.");
  const timeout = Math.max(100, Math.min(Number(timeoutMs) || 60_000, 60_000));
  const deadline = Date.now() + timeout;
  let resolvedDownloadId: number | null = hasDownloadId && typeof downloadId === "number" ? downloadId : null;
  while (Date.now() < deadline) {
    if (resolvedDownloadId == null && typeof sinceSequence === "number") {
      const next = (await newDownloadsSince(sinceSequence))[0] || null;
      if (next?.id != null) resolvedDownloadId = next.id;
    }
    if (resolvedDownloadId != null) {
      const item = await downloadById(resolvedDownloadId, { includeFilename: true });
      if (item && typeof item.state === "string" && new Set(["complete", "interrupted"]).has(item.state)) {
        return { downloadLifecycleVersion: DOWNLOAD_LIFECYCLE_VERSION, download: item };
      }
    }
    await sleep(100);
  }
  throw new Error(hasDownloadId
    ? `Timed out waiting for download ${downloadId}`
    : `Timed out waiting for the next download after sequence ${sinceSequence}`);
}

async function browserCreateTab({ url = "chrome://newtab/", active = false }: { url?: string; active?: boolean } = {}) {
  const targetUrl = validateOpenUrl(url || "chrome://newtab/");
  const tabsApi = workerTabs();
  if (!tabsApi.create) throw new Error("Chrome tabs.create API is unavailable");
  const tab = await tabsApi.create({ url: targetUrl, active: Boolean(active) });
  if (typeof tab?.id !== "number" || !Number.isInteger(tab.id) || tab.id < 1) throw new Error("Chrome did not return a created tab id.");
  const updated = await waitForTab(
    tab.id,
    (candidate) => candidate.url === targetUrl || candidate.status === "complete",
  );
  const policy = classifyBrowserPage(updated);
  return {
    id: updated.id,
      documentGeneration: currentDocumentGeneration(updated.id),
    windowId: updated.windowId,
    title: updated.title,
    url: redactTabUrl(updated.url),
    active: updated.active,
    pageKind: policy.kind,
    debuggerSupported: policy.debuggerSupported,
  };
}

async function browserHistoryNavigateViaDebugger(tab: WorkerTab, normalizedDirection: "forward" | "back") {
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("History fallback requires a valid Chrome tab id");
  const policy = classifyBrowserPage(tab);
  if (!policy.debuggerSupported) throw restrictedPageError(policy);
  const persistent = observationStates.has(tab.id);
  await attachTab(tab.id, DEFAULT_ATTACH_IDLE_MS, { persistent });
  await send(tab.id, "Page.enable");
  const history = await send(tab.id, "Page.getNavigationHistory");
  const entries = Array.isArray(history?.entries) ? history.entries : [];
  const currentIndex = Number(history?.currentIndex);
  if (!Number.isInteger(currentIndex)) throw new Error("Chrome returned an invalid navigation history index");
  const targetIndex = currentIndex + (normalizedDirection === "forward" ? 1 : -1);
  const entry = entries[targetIndex];
  if (!entry || !Number.isInteger(entry.id)) {
    throw new Error(`Cannot find a ${normalizedDirection === "forward" ? "next" : "previous"} page in Chrome navigation history`);
  }
  const targetPolicy=classifyBrowserPage(String(entry.url||""));
  if(!targetPolicy.openSupported)throw restrictedPageError(targetPolicy);
  if(!targetPolicy.debuggerSupported&&persistent){
    // Native browser navigation remains available; never carry a persistent
    // debugger observer onto a restricted page.
    const state=attachedTabs.get(tab.id);
    if(state)state.persistent=false;
  }
  await send(tab.id, "Page.navigateToHistoryEntry", { entryId: entry.id });
  if(!targetPolicy.debuggerSupported)await detachTab(tab.id);
  else if (!persistent) scheduleDetach(tab.id);
  return entry;
}

async function browserHistoryNavigate({ tabId, direction }: { tabId?: number; direction?: string } = {}) {
  const normalizedDirection = direction === "forward" ? "forward" : "back";
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("History navigation requires a valid Chrome tab id");
  const initialGeneration = currentDocumentGeneration(tab.id);
  const tabsApi = workerTabs();
  const api = normalizedDirection === "forward" ? tabsApi.goForward : tabsApi.goBack;
  let navigationMethod = "tabs_api";
  let tabsApiError = null;
  if (typeof api === "function") {
    try {
      await api.call(tabsApi, tab.id);
    } catch (error) {
      tabsApiError = error instanceof Error ? error.message : String(error);
    }
  } else {
    tabsApiError = `Chrome tabs.go${normalizedDirection === "forward" ? "Forward" : "Back"} API is unavailable`;
  }
  if (tabsApiError) {
    try {
      await browserHistoryNavigateViaDebugger(tab, normalizedDirection);
      navigationMethod = "cdp_history_fallback";
    } catch (fallbackError) {
      const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
      throw new Error(`Chrome could not navigate ${normalizedDirection} in tab ${tab.id}: ${tabsApiError}; fallback failed: ${fallbackMessage}`);
    }
  }
  const navigation = await waitForHistoryNavigation(tab.id, tab, initialGeneration);
  const updated = navigation.tab;
  const policy = classifyBrowserPage(updated);
  return {
    navigationVersion: NAVIGATION_VERSION,
    navigationMethod,
    id: updated.id,
      documentGeneration: currentDocumentGeneration(updated.id),
    windowId: updated.windowId,
    title: updated.title,
    url: redactTabUrl(updated.url),
    active: updated.active,
    pageKind: policy.kind,
    debuggerSupported: policy.debuggerSupported,
    direction: normalizedDirection,
    navigationCommitted: navigation.navigationCommitted,
    navigationTimedOut: navigation.navigationTimedOut,
    metadataSettled: navigation.metadataSettled,
    navigationSignal: navigation.navigationSignal,
  };
}

async function browserReload({ tabId, ignoreCache = false }: { tabId?: number; ignoreCache?: boolean } = {}) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Reload requires a valid Chrome tab id");
  await requireDebuggableTab(tab.id);
  const persistent = observationStates.has(tab.id);
  await attachTab(tab.id, DEFAULT_ATTACH_IDLE_MS, { persistent });
  try {
    await send(tab.id, "Page.reload", { ignoreCache: Boolean(ignoreCache) });
    const updated = await waitForTab(tab.id, (candidate) => candidate.status === "complete");
    const policy = classifyBrowserPage(updated);
    return {
      navigationVersion: NAVIGATION_VERSION,
      id: updated.id,
      documentGeneration: currentDocumentGeneration(updated.id),
      windowId: updated.windowId,
      title: updated.title,
      url: redactTabUrl(updated.url),
      active: updated.active,
      pageKind: policy.kind,
      debuggerSupported: policy.debuggerSupported,
      reloaded: true,
      ignoreCache: Boolean(ignoreCache),
    };
  } finally {
    if (!persistent) scheduleDetach(tab.id);
  }
}

async function browserNavigate({ tabId, url, ignoreCache = false }: { tabId?: number; url: string; ignoreCache?: boolean }) {
  const targetUrl = validateOpenUrl(url);
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Navigate requires a valid Chrome tab id");
  await requireDebuggableTab(tab.id);
  const persistent = observationStates.has(tab.id);
  await attachTab(tab.id, DEFAULT_ATTACH_IDLE_MS, { persistent });
  if (ignoreCache) {
    await send(tab.id, "Network.enable");
    await send(tab.id, "Network.setCacheDisabled", { cacheDisabled: true });
  }
  try {
    await send(tab.id, "Page.navigate", { url: targetUrl });
    const updated = await waitForTab(
      tab.id,
      (candidate) => candidate.status === "complete" && String(candidate.url || "").startsWith(targetUrl),
    );
    const policy = classifyBrowserPage(updated);
    return {
      navigationVersion: NAVIGATION_VERSION,
      id: updated.id,
      documentGeneration: currentDocumentGeneration(updated.id),
      windowId: updated.windowId,
      title: updated.title,
      url: redactTabUrl(updated.url),
      active: updated.active,
      pageKind: policy.kind,
      debuggerSupported: policy.debuggerSupported,
    };
  } finally {
    if (ignoreCache) {
      await send(tab.id, "Network.setCacheDisabled", { cacheDisabled: false }).catch(() => {});
    }
    if (!persistent) scheduleDetach(tab.id);
  }
}

type BrowserEmulationOptions = { tabId?: number; width: unknown; height: unknown; deviceScaleFactor?: unknown; mobile?: boolean; touch?: boolean };
async function browserEmulate({
  tabId,
  width,
  height,
  deviceScaleFactor = 1,
  mobile = false,
  touch = false,
}: BrowserEmulationOptions) {
  const normalizedWidth = Number(width);
  const normalizedHeight = Number(height);
  const normalizedDpr = Number(deviceScaleFactor);
  if (!Number.isInteger(normalizedWidth) || normalizedWidth < 240 || normalizedWidth > 3840) {
    throw new Error("Emulation width must be an integer between 240 and 3840.");
  }
  if (!Number.isInteger(normalizedHeight) || normalizedHeight < 240 || normalizedHeight > 2400) {
    throw new Error("Emulation height must be an integer between 240 and 2400.");
  }
  if (!Number.isFinite(normalizedDpr) || normalizedDpr < 1 || normalizedDpr > 3) {
    throw new Error("Emulation deviceScaleFactor must be between 1 and 3.");
  }
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Emulation requires a valid Chrome tab id");
  await requireDebuggableTab(tab.id);
  const persistent = observationStates.has(tab.id);
  await attachTab(tab.id, DEFAULT_ATTACH_IDLE_MS, { persistent });
  await send(tab.id, "Emulation.setDeviceMetricsOverride", {
    width: normalizedWidth,
    height: normalizedHeight,
    deviceScaleFactor: normalizedDpr,
    mobile: Boolean(mobile),
    screenWidth: normalizedWidth,
    screenHeight: normalizedHeight,
  });
  await send(tab.id, "Emulation.setTouchEmulationEnabled", {
    enabled: Boolean(touch || mobile),
    maxTouchPoints: touch || mobile ? 5 : 1,
  });
  await send(tab.id, "Page.bringToFront");
  if (!persistent) scheduleDetach(tab.id);
  return {
    emulationVersion: EMULATION_VERSION,
    tabId: tab.id,
    width: normalizedWidth,
    height: normalizedHeight,
    deviceScaleFactor: normalizedDpr,
    mobile: Boolean(mobile),
    touch: Boolean(touch || mobile),
  };
}

type TouchPoint = { x: number; y: number };
async function touchViewport(tabId: number, sessionId: string | null = null) {
  const evaluated = await send(tabId, "Runtime.evaluate", {
    expression: "({ width: Math.max(1, Math.floor(window.innerWidth || 0)), height: Math.max(1, Math.floor(window.innerHeight || 0)) })",
    returnByValue: true,
    silent: true,
  }, sessionId);
  const width = Number(cdpObject(evaluated?.result?.value)?.width);
  const height = Number(cdpObject(evaluated?.result?.value)?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 2 || height < 2) {
    throw new Error("Unable to determine a usable viewport for touch gesture.");
  }
  return { width: Math.min(width, 10_000), height: Math.min(height, 10_000) };
}

function clampTouchCoordinate(value: number, maximum: number) {
  return Math.max(1, Math.min(Number(value) || 1, Math.max(1, maximum - 1)));
}

async function dispatchTouchTap(tabId: number, point: TouchPoint, sessionId: string | null = null) {
  const touchPoint = {
    x: point.x,
    y: point.y,
    radiusX: 1,
    radiusY: 1,
    force: 1,
    id: 0,
  };
  await send(tabId, "Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchPoint] }, sessionId);
  await sleep(40);
  await send(tabId, "Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, sessionId);
}

async function browserTap({ tabId, ref, agentName }: { tabId?: number; ref?: string; agentName?: string | null | undefined } = {}) {
  if (typeof ref !== "string" || !/^@e\d+$/.test(ref)) throw new Error("tap requires a current semantic ref.");
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Tap requires a valid Chrome tab id");
  const sourceContext = captureRefContextSource(tab.id);
  await requireDebuggableTab(tab.id);
  const persistent = observationStates.has(tab.id);
  await attachTab(tab.id, DEFAULT_ATTACH_IDLE_MS, { persistent });
  try {
    const moved = await moveAgentCursorToRef(tab.id, ref, { pulse: true, agentName });
    if (!moved.point) throw new Error(`Tap target has no actionable point: ${ref}`);
    await dispatchTouchTap(tab.id, moved.point, moved.sessionId);
    refStates.delete(tab.id);
    return {
      touchGestureVersion: TOUCH_GESTURE_VERSION,
      tabId: tab.id,
      ref,
      point: moved.point,
      frameId: moved.frameId,
      sessionScope: moved.sessionId ? "child" : "root",
      gesture: "tap",
      ...refOperationMetadata(tab.id, sourceContext, { invalidReason: "touch_gesture_invalidated_snapshot" }),
    };
  } finally {
    if (!persistent) scheduleDetach(tab.id);
  }
}

async function browserSwipe({ tabId, direction, distance = 400, ref, agentName }: { tabId?: number; direction?: string; distance?: number; ref?: string; agentName?: string | null | undefined } = {}) {
  const normalizedDirection = String(direction || "").toLowerCase();
  if (!new Set(["up", "down", "left", "right"]).has(normalizedDirection)) {
    throw new Error("Swipe direction must be up, down, left or right.");
  }
  const normalizedDistance = Number(distance);
  if (!Number.isInteger(normalizedDistance) || normalizedDistance < 40 || normalizedDistance > 1_200) {
    throw new Error("Swipe distance must be an integer between 40 and 1200 pixels.");
  }
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Swipe requires a valid Chrome tab id");
  const sourceContext = ref != null ? captureRefContextSource(tab.id) : null;
  await requireDebuggableTab(tab.id);
  const persistent = observationStates.has(tab.id);
  await attachTab(tab.id, DEFAULT_ATTACH_IDLE_MS, { persistent });
  try {
    let sessionId = null;
    let frameId = null;
    let start;
    if (ref != null) {
      if (!/^@e\d+$/.test(String(ref))) throw new Error("Swipe ref must be a current semantic ref.");
      const moved = await moveAgentCursorToRef(tab.id, ref, { pulse: false, agentName });
      if (!moved.point) throw new Error(`Swipe target has no actionable point: ${ref}`);
      sessionId = moved.sessionId;
      frameId = moved.frameId;
      start = moved.point;
    } else {
      await send(tab.id, "Page.bringToFront");
      const viewport = await touchViewport(tab.id);
      start = { x: viewport.width / 2, y: viewport.height / 2 };
    }
    const viewport = await touchViewport(tab.id, sessionId);
    const delta: TouchPoint | undefined = ({
      up: { x: 0, y: -normalizedDistance },
      down: { x: 0, y: normalizedDistance },
      left: { x: -normalizedDistance, y: 0 },
      right: { x: normalizedDistance, y: 0 },
    } as Record<string, TouchPoint>)[normalizedDirection];
    if (!delta) throw new Error("Swipe direction must be up, down, left or right.");
    const from = {
      x: clampTouchCoordinate(start.x, viewport.width),
      y: clampTouchCoordinate(start.y, viewport.height),
    };
    const to = {
      x: clampTouchCoordinate(from.x + delta.x, viewport.width),
      y: clampTouchCoordinate(from.y + delta.y, viewport.height),
    };
    const effectiveDistance = Math.hypot(to.x - from.x, to.y - from.y);
    if (effectiveDistance < 20) throw new Error("Swipe target is too close to the viewport edge for a meaningful bounded gesture.");
    const steps = 8;
    const pointFor = (index: number) => ({
      x: from.x + ((to.x - from.x) * index) / steps,
      y: from.y + ((to.y - from.y) * index) / steps,
      radiusX: 1,
      radiusY: 1,
      force: 1,
      id: 0,
    });
    await send(tab.id, "Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pointFor(0)] }, sessionId);
    for (let index = 1; index <= steps; index += 1) {
      await send(tab.id, "Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [pointFor(index)] }, sessionId);
      await sleep(16);
    }
    await send(tab.id, "Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, sessionId);
    refStates.delete(tab.id);
    return {
      touchGestureVersion: TOUCH_GESTURE_VERSION,
      tabId: tab.id,
      gesture: "swipe",
      direction: normalizedDirection,
      requestedDistance: normalizedDistance,
      effectiveDistance: Math.round(effectiveDistance),
      ref: ref || null,
      frameId,
      sessionScope: sessionId ? "child" : "root",
      ...(ref != null ? refOperationMetadata(tab.id, sourceContext, { invalidReason: "touch_gesture_invalidated_snapshot" }) : {}),
    };
  } finally {
    if (!persistent) scheduleDetach(tab.id);
  }
}

async function browserClearEmulation({ tabId }: { tabId?: number } = {}) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Clear emulation requires a valid Chrome tab id");
  await requireDebuggableTab(tab.id);
  const persistent = observationStates.has(tab.id);
  await attachTab(tab.id, DEFAULT_ATTACH_IDLE_MS, { persistent });
  await Promise.all([
    send(tab.id, "Emulation.clearDeviceMetricsOverride"),
    send(tab.id, "Emulation.setTouchEmulationEnabled", { enabled: false }),
  ]);
  if (!persistent) scheduleDetach(tab.id);
  return { emulationVersion: EMULATION_VERSION, tabId: tab.id, cleared: true };
}

async function browserOpen({ tabId, url }: { tabId?: number; url: string }) {
  const targetUrl = validateOpenUrl(url);
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Open requires a valid Chrome tab id");
  const debuggerCompatibleTarget = /^https?:/i.test(targetUrl);
  const persistent = observationStates.has(tab.id) && debuggerCompatibleTarget;
  const keepAttached = debuggerCompatibleTarget && attachedTabs.has(tab.id);
  if (!keepAttached) await detachTab(tab.id);
  else if (!persistent) scheduleDetach(tab.id);
  await workerTabs().update(tab.id, { url: targetUrl, active: true });
  const updated = await waitForTab(
    tab.id,
    (candidate) => candidate.url === targetUrl || (targetUrl.startsWith("http") && candidate.status === "complete"),
  );
  const policy = classifyBrowserPage(updated);
  return {
    navigationVersion: NAVIGATION_VERSION,
    id: updated.id,
      documentGeneration: currentDocumentGeneration(updated.id),
    windowId: updated.windowId,
    title: updated.title,
    url: redactTabUrl(updated.url),
    active: updated.active,
    pageKind: policy.kind,
    debuggerSupported: policy.debuggerSupported,
    unchangedTabId: updated.id === tab.id,
  };
}

async function browserActivate({ tabId }: { tabId: number }) {
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) throw new Error("tabId is required");
  const tab = await workerTabs().update(tabId, { active: true });
  let focusedWindow = false;
  const windowsApi = workerWindows();
  if (windowsApi?.update && typeof tab.windowId === "number" && Number.isInteger(tab.windowId)) {
    try {
      await windowsApi.update(tab.windowId, { focused: true });
      focusedWindow = true;
    } catch {
      focusedWindow = false;
    }
  }
  const windowTypes = await browserWindowTypes();
  return {
    ...publicTab(tab, { windowTypes, creation: typeof tab.id === "number" ? creationEventForTab(tab.id) : null }),
    focusedWindow,
  };
}

async function browserClose({ tabId }: { tabId?: number }) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Close requires a valid Chrome tab id");
  const tabsApi = workerTabs();
  const allTabs = await tabsApi.query({});
  await detachTab(tab.id);
  if (allTabs.length <= 1) {
    const reset = await tabsApi.update(tab.id, { url: "chrome://newtab/", active: true });
    return { id: reset.id, emulatedLastTabClose: true, url: redactTabUrl(reset.url), unchangedTabId: reset.id === tab.id };
  }
  await tabsApi.remove(tab.id);
  return { id: tab.id, closed: true, emulatedLastTabClose: false };
}

type BrowserUploadOptions = { tabId?: number; ref?: string; selector?: string; files?: unknown };
async function browserUpload({ tabId, ref, selector, files }: BrowserUploadOptions) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Upload requires a valid Chrome tab id");
  const sourceContext = ref ? captureRefContextSource(tab.id) : null;
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const fileList = Array.isArray(files) ? files.map(String) : [];
  if (fileList.length === 0) throw new Error("At least one file is required");
  let params;
  let sessionId = null;
  if (ref) {
    const target = lookupRef(tab.id, ref);
    sessionId = target.sessionId || null;
    params = { files: fileList, backendNodeId: target.backendNodeId };
  } else if (selector) {
    await send(tab.id, "DOM.enable");
    const documentResult = await send(tab.id, "DOM.getDocument", { depth: 1 });
    const rootNodeId = documentResult?.root?.nodeId;
    const query = await send(tab.id, "DOM.querySelector", { nodeId: rootNodeId, selector: String(selector) });
    if (!query?.nodeId) throw new Error(`File input selector not found: ${selector}`);
    params = { files: fileList, nodeId: query.nodeId };
  } else {
    throw new Error("ref or selector is required");
  }
  await send(tab.id, "DOM.setFileInputFiles", params, sessionId);
  refStates.delete(tab.id);
  scheduleDetach(tab.id);
  return {
    tabId: tab.id,
    uploaded: fileList.length,
    ref: ref || null,
    selector: selector || null,
    ...(ref ? refOperationMetadata(tab.id, sourceContext, { invalidReason: "upload_invalidated_snapshot" }) : {}),
  };
}

type BrowserObservationOptions = { tabId?: number };
async function browserObserveStart({ tabId }: BrowserObservationOptions = {}) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Observe start requires a valid Chrome tab id");
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id, DEFAULT_ATTACH_IDLE_MS, { persistent: true });
  await Promise.all([
    send(tab.id, "Runtime.enable"),
    send(tab.id, "Network.enable"),
    send(tab.id, "Page.enable"),
  ]);
  const startedAt = new Date().toISOString();
  const state = {
    startedAt: Date.now(),
    console: [],
    consoleCursor: 0,
    network: [],
    networkCursor: 0,
    networkRequests: new Map(),
    dialog: currentDialogRecord(tab.id)?.dialog || null,
  };
  observationStates.set(tab.id, state);
  return { observationVersion: OBSERVATION_VERSION, tabId: tab.id, observing: true, startedAt };
}

async function browserObserveStop({ tabId }: BrowserObservationOptions = {}) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Observe stop requires a valid Chrome tab id");
  const wasObserving = observationStates.has(tab.id);
  await detachTab(tab.id);
  return { tabId: tab.id, observing: false, wasObserving };
}

type BrowserConsoleReadOptions = { tabId?: number; limit?: unknown; clear?: boolean; afterCursor?: unknown; level?: unknown; query?: unknown };
async function browserConsoleRead({ tabId, limit = 100, clear = false, afterCursor = null, level = null, query = null }: BrowserConsoleReadOptions = {}) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Console read requires a valid Chrome tab id");
  await requireDebuggableTab(tab.id);
  const state = getObservation(tab.id);
  const normalizedLevel = normalizeConsoleLevelFilter(level);
  const normalizedQuery = query == null || query === "" ? null : String(query).slice(0, 1_000);
  const count = state.console.length;
  const read = observationRead(state, "console", {
    limit,
    clear,
    afterCursor,
    predicate: (event) => consoleEventMatches(event, { level: normalizedLevel, query: normalizedQuery }),
  });
  return { observationVersion: OBSERVATION_VERSION, tabId: tab.id, count, ...read };
}

type BrowserNetworkReadOptions = { tabId?: number; limit?: unknown; clear?: boolean; afterCursor?: unknown; urlContains?: unknown; method?: unknown; status?: unknown; resourceType?: unknown };
async function browserNetworkRead({
  tabId,
  limit = 100,
  clear = false,
  afterCursor = null,
  urlContains = null,
  method = null,
  status = null,
  resourceType = null,
}: BrowserNetworkReadOptions = {}) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Network read requires a valid Chrome tab id");
  await requireDebuggableTab(tab.id);
  const state = getObservation(tab.id);
  const filters = normalizeNetworkFilters({ urlContains, method, status, resourceType });
  const count = state.network.length;
  const read = observationRead(state, "network", {
    limit,
    clear,
    afterCursor,
    predicate: (event) => networkEventMatches(event, filters),
  });
  return { observationVersion: OBSERVATION_VERSION, tabId: tab.id, count, ...read };
}

type BrowserDialogOptions = { tabId?: number; action?: string; promptText?: unknown };
async function browserDialog({ tabId, action = "status", promptText }: BrowserDialogOptions = {}) {
  const tab = await chooseTab(tabId);
  if (typeof tab.id !== "number" || !Number.isSafeInteger(tab.id) || tab.id < 1) throw new Error("Dialog action requires a valid Chrome tab id");
  await requireDebuggableTab(tab.id);
  await attachTab(tab.id);
  const state = attachedTabs.get(tab.id);
  if (!state) throw new Error("Browser debugger detached before dialog inspection.");
  await ensureFrameRouting(tab.id, state);
  if (!currentDialogRecord(tab.id)) await sleep(40);
  const record = currentDialogRecord(tab.id);
  if (action === "status") {
    scheduleDetach(tab.id);
    return { tabId: tab.id, open: Boolean(record), dialog: record?.dialog || null };
  }
  if (!record) throw new Error("No JavaScript dialog is currently open for this tab.");
  if (!new Set(["accept", "dismiss"]).has(action)) throw new Error(`Unsupported dialog action: ${action}`);
  const handled = record.dialog;
  await send(tab.id, "Page.handleJavaScriptDialog", {
    accept: action === "accept",
    ...(promptText != null ? { promptText: String(promptText) } : {}),
  }, record.sessionId);
  if(currentDialogRecord(tab.id)?.sequence===record.sequence)clearDialogState(tab.id);
  scheduleDetach(tab.id);
  return { tabId: tab.id, action, handled };
}

type WorkerBookmarkNode = { id: string; parentId?: string | null; index?: number; title?: string; url?: string };
type WorkerBookmarkApi = {
  get(id: string): Promise<WorkerBookmarkNode[]>;
  getChildren(id: string): Promise<WorkerBookmarkNode[]>;
  search(query: string): Promise<WorkerBookmarkNode[]>;
  create(details: { title: string; parentId?: string; index?: number; url?: string }): Promise<WorkerBookmarkNode>;
  update(id: string, changes: { title?: string; url?: string }): Promise<WorkerBookmarkNode>;
  move(id: string, destination: { parentId?: string; index?: number }): Promise<WorkerBookmarkNode>;
  remove(id: string): Promise<void>;
  removeTree(id: string): Promise<void>;
};
type WorkerBookmarksCapability = {
  browserBookmarksList(args?: { parentId?: unknown; limit?: unknown }): Promise<unknown>;
  browserBookmarksSearch(args?: { query?: unknown; limit?: unknown }): Promise<unknown>;
  browserBookmarkAdd(args?: { title?: unknown; url?: unknown; parentId?: unknown; index?: unknown }): Promise<unknown>;
  browserBookmarkFolderCreate(args?: { title?: unknown; parentId?: unknown; index?: unknown }): Promise<unknown>;
  browserBookmarkUpdateMove(args?: { id?: unknown; title?: unknown; url?: unknown; parentId?: unknown; index?: unknown }): Promise<unknown>;
  browserBookmarkRemove(args?: { id?: unknown; recursive?: boolean }): Promise<unknown>;
};
function workerBookmarksChrome(): { bookmarks?: WorkerBookmarkApi } {
  return (globalThis as typeof globalThis & { chrome: { bookmarks?: WorkerBookmarkApi } }).chrome;
}
function workerBookmarksFactory(): {
  createBrowserBookmarksCapability(options: {
    chrome: { bookmarks?: WorkerBookmarkApi };
    getBrowserContext: () => string;
    ensureBrowserIdentityLoaded: () => Promise<unknown>;
    safeObservedUrl: (rawUrl: string) => string;
    bookmarksVersion: number;
  }): WorkerBookmarksCapability;
} {
  return (globalThis as typeof globalThis & { EquinoxBrowserBookmarks: {
    createBrowserBookmarksCapability(options: {
      chrome: { bookmarks?: WorkerBookmarkApi };
      getBrowserContext: () => string;
      ensureBrowserIdentityLoaded: () => Promise<unknown>;
      safeObservedUrl: (rawUrl: string) => string;
      bookmarksVersion: number;
    }): WorkerBookmarksCapability;
  } }).EquinoxBrowserBookmarks;
}
async function requireAgentBookmarkContext() {
  await ensureBrowserIdentityLoaded();
  if (browserContext !== "agent") {
    throw new Error("Bookmark automation is available only in Agent Browser; Your Browser bookmarks are intentionally unavailable.");
  }
  if (!workerBookmarksChrome().bookmarks) throw new Error("Chrome bookmarks API is unavailable in this extension context.");
}

const browserBookmarksCapability = workerBookmarksFactory().createBrowserBookmarksCapability({
  chrome: workerBookmarksChrome(),
  getBrowserContext: () => browserContext,
  ensureBrowserIdentityLoaded,
  safeObservedUrl,
  bookmarksVersion: BOOKMARKS_VERSION,
});

async function browserBookmarksList(args: { parentId?: unknown; limit?: unknown } = {}) {
  await requireAgentBookmarkContext();
  return browserBookmarksCapability.browserBookmarksList(args);
}

async function browserBookmarksSearch(args: { query?: unknown; limit?: unknown } = {}) {
  await requireAgentBookmarkContext();
  return browserBookmarksCapability.browserBookmarksSearch(args);
}

async function browserBookmarkAdd(args: { title?: unknown; url?: unknown; parentId?: unknown; index?: unknown } = {}) {
  await requireAgentBookmarkContext();
  return browserBookmarksCapability.browserBookmarkAdd(args);
}

async function browserBookmarkFolderCreate(args: { title?: unknown; parentId?: unknown; index?: unknown } = {}) {
  await requireAgentBookmarkContext();
  return browserBookmarksCapability.browserBookmarkFolderCreate(args);
}

async function browserBookmarkUpdateMove(args: { id?: unknown; title?: unknown; url?: unknown; parentId?: unknown; index?: unknown } = {}) {
  await requireAgentBookmarkContext();
  return browserBookmarksCapability.browserBookmarkUpdateMove(args);
}

async function browserBookmarkRemove(args: { id?: unknown; recursive?: boolean } = {}) {
  await requireAgentBookmarkContext();
  return browserBookmarksCapability.browserBookmarkRemove(args);
}

async function browserStatus() {
  await Promise.all([
    ensureBrowserControlConsentLoaded(),
    ensureBrowserEnabledLoaded(),
    ensureAgentCursorEnabledLoaded(),
    ensureAgentCursorNameLoaded(),
  ]);
  const consentAccepted = hasCurrentBrowserControlConsent();
  const mayInspectBrowser = browserEnabled && consentAccepted;
  const tabs = mayInspectBrowser ? await browserTabsList() : [];
  // Chrome exposes the installed extension's own provenance without a new
  // management permission. `development` means loaded unpacked, not Web Store.
  const management = (globalThis as typeof globalThis & {
    chrome?: { management?: { getSelf?: () => Promise<{ installType?: string }> } };
  }).chrome?.management;
  const extensionInstallType = await management?.getSelf?.()
    .then((self) => self.installType ?? null).catch(() => null) ?? null;
  return {
    extensionId: workerRuntime().id,
    extensionVersion: workerRuntime().getManifest().version,
    extensionInstallType,
    protocolVersion: BRIDGE_PROTOCOL_VERSION,
    controlEnabled: mayInspectBrowser,
    consentAccepted,
    consentVersion: browserControlConsentVersion,
    requiredConsentVersion: CURRENT_BROWSER_CONTROL_CONSENT_VERSION,
    agentCursorEnabled,
    agentCursorName,
    localBridgeConnected,
    attachedTabIds: mayInspectBrowser ? [...attachedTabs.keys()] : [],
    refTabIds: mayInspectBrowser ? [...refStates.keys()] : [],
    observingTabIds: mayInspectBrowser ? [...observationStates.keys()] : [],
    openDialogTabIds: mayInspectBrowser ? [...dialogStates.keys()] : [],
    tabCreationSequence: mayInspectBrowser ? tabCreationSequence : 0,
    downloadCreationSequence: mayInspectBrowser ? downloadCreationSequence : 0,
    tabCount: mayInspectBrowser ? tabs.length : null,
    capabilityVersions: browserCapabilityVersions(),
  };
}

async function browserDisconnect() {
  const ids = [...attachedTabs.keys()];
  await Promise.all(ids.map((tabId) => detachTab(tabId)));
  tabCreationEvents.length = 0;
  downloadCreationEvents.length = 0;
  tabCreationSequence = 0;
  downloadCreationSequence = 0;
  return { detachedTabIds: ids };
}

async function browserSelfReload() {
  return {
    scheduled: true,
    delayMs: SELF_RELOAD_DELAY_MS,
    extensionId: workerRuntime().id,
  };
}

const COMMANDS = {
  ping: async () => ({ pong: true, at: new Date().toISOString() }),
  status: browserStatus,
  "tabs.list": browserTabsList,
  "tabs.activate": browserActivate,
  "tabs.create": browserCreateTab,
  "history.back": (args: { tabId?: number } = {}) => browserHistoryNavigate({ ...args, direction: "back" }),
  "history.forward": (args: { tabId?: number } = {}) => browserHistoryNavigate({ ...args, direction: "forward" }),
  reload: browserReload,
  open: browserOpen,
  navigate: browserNavigate,
  emulate: browserEmulate,
  "emulation.clear": browserClearEmulation,
  snapshot: browserSnapshot,
  links: browserLinks,
  table_read: browserTableRead,
  "pdf.data": browserPdfData,
  screenshot: browserScreenshot,
  find: browserFind,
  reacquire: browserReacquire,
  click: browserClick,
  click_known: browserClickKnown,
  tap: browserTap,
  swipe: browserSwipe,
  double_click: browserDoubleClick,
  drag: browserDrag,
  hover: browserHoverCommand,
  scroll: browserScrollCommand,
  scroll_into_view: browserScrollIntoViewCommand,
  ref_info: browserRefInfo,
  select: browserSelect,
  check: browserCheck,
  range_set: browserRangeSet,
  wait: browserWait,
  fill: browserFill,
  form_fill: browserFormFill,
  press: browserPress,
  type_text: browserTypeText,
  eval: browserEval,
  "observe.start": browserObserveStart,
  "observe.stop": browserObserveStop,
  "console.read": browserConsoleRead,
  "network.read": browserNetworkRead,
  "bookmarks.list": browserBookmarksList,
  "bookmarks.search": browserBookmarksSearch,
  "bookmarks.add": browserBookmarkAdd,
  "bookmarks.folder_create": browserBookmarkFolderCreate,
  "bookmarks.update_move": browserBookmarkUpdateMove,
  "bookmarks.remove": browserBookmarkRemove,
  dialog: browserDialog,
  close: browserClose,
  upload: browserUpload,
  "downloads.wait": browserDownloadWait,
  disconnect: browserDisconnect,
  "self.reload": browserSelfReload,
  "continuation.target.resolve": resolveAutoContinueTarget,
  "continuation.inspect": ({ tabId }: { tabId: number }) => chatGptContinuationState(tabId),
  "turn_budget.identity.resolve": resolveTurnBudgetTarget,
  "continuation.deliver": deliverAutoContinuation,
  "chat_bridge.inspect": inspectChatBridgeState,
  "chat_bridge.deliver": deliverChatBridgeMessage,
  "chat_bridge.read_final": readChatBridgeFinalResponse,
  "chat_bridge.model": chatBridgeModelControl,
  "chat_bridge.stage_new": stageChatBridgeNewComposer,
  "chat_bridge.recent": readChatBridgeRecent,
  "chat_bridge.live": readChatBridgeLive,
  "resume.create": createFreshChatResume,
  "settings.status": popupStatus,
  "settings.update": updateBrowserSettings,
  "context.set": async ({ context }: { context?: unknown } = {}) => setBrowserContext(context),
};

// These handlers resolve the current tab when no explicit tab id is supplied.
const DEFAULT_TAB_LEASE_METHODS = new Set([
  "history.back","history.forward","reload","open","navigate","emulate","emulation.clear","snapshot","links","table_read",
  "pdf.data","screenshot","find","reacquire","click","click_known","tap","swipe","double_click","drag","hover","scroll",
  "scroll_into_view","ref_info","select","check","range_set","wait","fill","form_fill","press","type_text","eval",
  "observe.start","observe.stop","console.read","network.read","dialog","close","upload",
]);
const DISABLED_CONTROL_METHODS = new Set([
  "status", "settings.status", "settings.update", "context.set",
]);

async function handleCommand(message: NativeWorkerMessage, sourcePort: NativeMessagingPort | null = nativePort) {
  if (message?.type !== "command" || message.id == null) return;
  const admittedGeneration = localBridgeGeneration;
  const admittedConnected = localBridgeConnected;
  const scopedText = cdpObject(message.args?.after)?.waitFor === "text" || (message.method === "wait" && message.args?.textDocument === true);
  const scopedSemantic = message.method === "wait" && message.args?.semanticDocument === true;
  const scopedView = VIEW_ACTION_METHODS.has(message.method || "") && message.args?.after != null;
  const scopedLinks = message.method === "links" || message.method === "table_read";
  const scopedKnownClick = message.method === "click_known";
  await ensureBrowserEnabledLoaded();
  if ((message.method === "form_fill" || scopedText || scopedSemantic || scopedView || scopedLinks || scopedKnownClick) && (!sourcePort || sourcePort !== nativePort || !admittedConnected ||
      !localBridgeConnected || admittedGeneration !== localBridgeGeneration)) {
    postNativeResponseForPort(sourcePort, { type: "response", id: message.id, ok: false,
      error: { message: "The admitted Browser connection is no longer available; no action was taken." } });
    return;
  }
  const consentAccepted = hasCurrentBrowserControlConsent();
  if ((!browserEnabled || !consentAccepted) && !DISABLED_CONTROL_METHODS.has(message.method || "")) {
    postNativeResponseForPort(sourcePort, {
      type: "response",
      id: message.id,
      ok: false,
      error: {
        message: consentAccepted
          ? "Equinox Browser is turned off from the extension popup."
          : "Equinox Browser requires user consent in the extension popup before browser automation can run.",
      },
    });
    return;
  }
  const handler = typeof message.method === "string" && Object.prototype.hasOwnProperty.call(COMMANDS, message.method)
    ? COMMANDS[message.method as keyof typeof COMMANDS]
    : null;
  if (!handler) {
    postNativeResponseForPort(sourcePort, {
      type: "response",
      id: message.id,
      ok: false,
      error: { message: `Unknown Equinox Browser command: ${message.method}` },
    });
    return;
  }
  let leasedTabId:number|null=null;
  try {
    let args=message.args||{};
    let tabId=args.tabId;
    const method=message.method||"";
    if((method==="form_fill" || scopedText || scopedSemantic || scopedView || scopedLinks || scopedKnownClick) && (typeof tabId!=="number" || !Number.isSafeInteger(tabId) || tabId<1))
      throw new Error("This operation requires the exact observed tab ID");
    const admission = { port: sourcePort, generation: admittedGeneration };
    if (scopedText && args.after && typeof args.after === "object" && !Array.isArray(args.after))
      scopedObservationAdmissions.set(args.after, admission);
    const defaultLease=DEFAULT_TAB_LEASE_METHODS.has(method)&&!(method==="wait"&&args.milliseconds!=null);
    const needsLease=defaultLease||["continuation.deliver","chat_bridge.deliver","chat_bridge.read_final",
      "chat_bridge.model","chat_bridge.stage_new","chat_bridge.recent","chat_bridge.live"].includes(method);
    if(tabId===undefined&&defaultLease){
      tabId=(await chooseTab()).id;
      args={...args,tabId};
    }
    if(needsLease&&typeof tabId==="number"&&Number.isSafeInteger(tabId)&&tabId>0){
      leasedTabId=tabId;
      beginTabOperation(tabId);
    }
    const result: unknown = await Reflect.apply(handler, undefined, method === "form_fill" || scopedLinks || scopedView || scopedKnownClick || (method === "wait" && (scopedText || scopedSemantic)) ? [args, admission] : [args]);
    postSuccessfulResponse(message.id, result, sourcePort);
    if (message.method === "self.reload") {
      setTimeout(() => workerRuntime().reload(), SELF_RELOAD_DELAY_MS);
    }
  } catch (error) {
    postNativeResponseForPort(sourcePort, {
      type: "response",
      id: message.id,
      ok: false,
      error: { message: errorMessage(error), stack: error instanceof Error ? error.stack || null : null },
    });
  } finally {
    if(leasedTabId!==null)endTabOperation(leasedTabId);
  }
}

function scheduleReconnect() {
  if (!reconnectTimer) {
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectNativeHost();
    }, reconnectDelayMs);
  }
  workerAlarms().create(NATIVE_RECONNECT_ALARM, { when: Date.now() + Math.max(1_000, reconnectDelayMs) });
  reconnectDelayMs = Math.min(reconnectDelayMs * 2, 10_000);
}

// Chrome 140+ decodes into typed bytes natively. Keep atob for the existing
// Chrome 125–139 compatibility floor; both paths retain exact byte counts.
function copyNativeFragment(data: string, target: Uint8Array, offset: number, expected: number) {
  const bytesConstructor = Uint8Array as typeof Uint8Array & { fromBase64?: (data: string) => Uint8Array };
  if (typeof bytesConstructor.fromBase64 === "function") {
    // Decode all input, not just enough to fill the destination: a truncated
    // or malformed fragment must never be accepted as a valid transfer.
    const part = bytesConstructor.fromBase64(data);
    if (part.byteLength !== expected) throw new Error("Native fragment size mismatch.");
    target.set(part, offset);
  } else {
    const binary = atob(data);
    if (binary.length !== expected) throw new Error("Native fragment size mismatch.");
    for (let index = 0; index < binary.length; index++) target[offset + index] = binary.charCodeAt(index);
  }
}

function connectNativeHost() {
  if (nativePort) return;
  let port;
  try {
    port = workerRuntime().connectNative(HOST_NAME);
    nativePort = port;
    setLocalBridgeConnected(false);
  } catch {
    nativePort = null;
    setLocalBridgeConnected(false);
    scheduleReconnect();
    return;
  }

  // Host fragments are ordered on this exact native port. Retain only one
  // logical message at a time, bounded by the existing 64 MiB limit.
  let incoming: {transfer:string;total:number;bytes:number;next:number;offset:number;buffer:Uint8Array}|null=null;
  // Calling disconnect() does not dispatch onDisconnect on this endpoint.
  const rejectProtocol = () => {
    incoming = null;
    if (nativePort !== port) return;
    nativePort = null;
    setLocalBridgeConnected(false);
    lastNativeDisconnectError = "Invalid Native Messaging fragment";
    rejectPendingLocalRequests("Equinox Local Native Messaging bağlantısı kesildi.");
    try { port.disconnect(); } finally { scheduleReconnect(); }
  };
  port.onMessage.addListener((message) => {
    if (nativePort !== port) return;
    if(message?.type==="host.chunk"){
      try{
        const part=message as NativeWorkerMessage & {transfer?:unknown;index?:unknown;total?:unknown;bytes?:unknown;data?:unknown};
        const {transfer,index,total,bytes,data}=part;
        const size=700*1024, max=64*1024*1024;
        if(typeof transfer!=="string"||transfer.length>32||!Number.isSafeInteger(index)||!Number.isSafeInteger(total)||!Number.isSafeInteger(bytes)||
           typeof bytes!=="number"||bytes<=1024*1024||bytes>max||total!==Math.ceil(bytes/size)||
           typeof index!=="number"||index<0||index>=Number(total)||typeof data!=="string"||data.length>Math.ceil(size/3)*4)
          throw new Error("Invalid native message fragment.");
        if(!incoming){
          if(index!==0)throw new Error("Unexpected native fragment sequence.");
          incoming={transfer,total:Number(total),bytes,next:0,offset:0,buffer:new Uint8Array(bytes)};
        }
        if(incoming.transfer!==transfer||incoming.total!==total||incoming.bytes!==bytes||incoming.next!==index)
          throw new Error("Native fragment identity changed.");
        const expected=Math.min(size,bytes-incoming.offset);
        copyNativeFragment(data,incoming.buffer,incoming.offset,expected);
        incoming.offset+=expected;incoming.next++;
        if(incoming.next<incoming.total)return;
        const complete=incoming.buffer;incoming=null;
        message=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(complete)) as NativeWorkerMessage;
        if(message?.type!=="command"&&message?.type!=="extension.response")throw new Error("Unexpected fragmented message type.");
      }catch{
        rejectProtocol();
        return;
      }
    }else if(incoming){
      rejectProtocol();return;
    }
    immediateReconnectUsed = false;
    reconnectDelayMs = 500;
    void workerAlarms().clear(NATIVE_RECONNECT_ALARM);
    if (message?.type === "host.status") {
      setLocalBridgeConnected(message.localConnected === true);
      return;
    }
    if (handleLocalResponse(message)) return;
    void handleCommand(message, port);
  });
  port.onDisconnect.addListener(() => {
    incoming=null;
    if (nativePort !== port) {
      intentionallyDisconnectedPorts.delete(port);
      return;
    }
    const intentional = intentionallyDisconnectedPorts.has(port);
    intentionallyDisconnectedPorts.delete(port);
    if (nativePort === port) nativePort = null;
    setLocalBridgeConnected(false);
    rejectPendingLocalRequests("Equinox Local Native Messaging bağlantısı kesildi.");
    if (intentional) {
      lastNativeDisconnectError = null;
      return;
    }
    lastNativeDisconnectError = workerRuntime().lastError?.message || "Native messaging port disconnected";
    if (!immediateReconnectUsed) {
      immediateReconnectUsed = true;
      connectNativeHost();
      return;
    }
    scheduleReconnect();
  });
  reconnectDelayMs = 500;
  void workerAlarms().clear(NATIVE_RECONNECT_ALARM);
  const postExtensionHello = () => {
    if (nativePort !== port) return;
    port.postMessage({
      type: "extension.hello",
      nativeChunks: 1,
      extensionId: workerRuntime().id,
      extensionVersion: workerRuntime().getManifest().version,
      protocolVersion: BRIDGE_PROTOCOL_VERSION,
      capabilities: Object.keys(COMMANDS),
      capabilityVersions: browserCapabilityVersions(),
      instanceId: browserInstanceId,
      browserContext,
      lastNativeDisconnectError,
    });
  };
  if (browserIdentityLoaded) postExtensionHello();
  else void ensureBrowserIdentityLoaded().then(postExtensionHello).catch(() => scheduleReconnect());
}

type WorkerDebuggerEventParams = {
  sessionId?: string;
  data?: unknown;
  targetInfo?: { type?: string; targetId?: string; url?: string };
  requestId?: string;
  request?: { method?: string; url?: string };
  response?: { url?: string; status?: number; statusText?: string; mimeType?: string; fromDiskCache?: boolean; fromServiceWorker?: boolean };
  documentURL?: string;
  type?: string;
  args?: unknown[];
  exceptionDetails?: { exception?: { description?: string }; text?: string; lineNumber?: number; columnNumber?: number; url?: string };
  encodedDataLength?: number;
  errorText?: string;
  canceled?: boolean;
  blockedReason?: string;
};
type WorkerDebuggerEventSource = { tabId?: number; sessionId?: string };
type WorkerDebuggerEvents = {
  onEvent: { addListener(listener: (source: WorkerDebuggerEventSource, method: string, params: WorkerDebuggerEventParams) => void): void };
  onDetach: { addListener(listener: (source: WorkerDebuggerEventSource) => void): void };
};
function workerDebuggerEvents(): WorkerDebuggerEvents {
  return (globalThis as typeof globalThis & { chrome: { debugger: WorkerDebuggerEvents } }).chrome.debugger;
}
workerDebuggerEvents().onEvent.addListener((source, method, params = {}) => {
  if (!browserEnabled || !hasCurrentBrowserControlConsent()) return;
  const tabId = source?.tabId;
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) return;

  if (method === "Target.attachedToTarget") {
    if (typeof params.sessionId !== "string" || !params.sessionId) return;
    const session = registerChildSession(tabId, params.sessionId, params.targetInfo || {});
    const state = attachedTabs.get(tabId);
    if (session && state) {
      void ensureFramePageEnabled(tabId, state, session).catch(() => {});
      if (observationStates.has(tabId)) {
        void Promise.all([
          send(tabId, "Runtime.enable", {}, params.sessionId),
          send(tabId, "Network.enable", {}, params.sessionId),
        ]).catch(() => {});
      }
    }
    return;
  }
  if (method === "Target.detachedFromTarget") {
    if (typeof params.sessionId === "string" && params.sessionId) unregisterChildSession(tabId, params.sessionId);
    return;
  }
  if (new Set(["Page.frameAttached", "Page.frameDetached", "Page.frameNavigated", "Page.navigatedWithinDocument"]).has(method)) {
    invalidateRefs(tabId, { bumpGeneration: true });
    return;
  }
  if (method === "Page.javascriptDialogOpening") {
    recordDialogState(tabId, source, params);
    return;
  }
  if (method === "Page.javascriptDialogClosed") {
    clearDialogState(tabId);
    scheduleDetach(tabId);
    return;
  }

  if (method === "Input.dragIntercepted") {
    resolveHtml5DragIntercept(tabId, source, params);
    return;
  }
  const responseWaiters = networkResponseWaitStates.get(tabId);
  if (responseWaiters?.size) {
    if (method === "Network.requestWillBeSent") {
      for (const waiter of responseWaiters) {
        if (params.requestId) {
          rememberNetworkRequest({ networkRequests: waiter.requests }, params.requestId, {
            requestId: params.requestId,
            method: params.request?.method || null,
            url: safeObservedUrl(params.request?.url || params.documentURL || ""),
            type: params.type || null,
          });
        }
      }
    } else if (method === "Network.responseReceived") {
      for (const waiter of responseWaiters) {
        const request = params.requestId ? waiter.requests.get(params.requestId) || null : null;
        const response = {
          requestId: params.requestId || null,
          method: request?.method || null,
          url: safeObservedUrl(params.response?.url || request?.url || ""),
          status: params.response?.status ?? null,
          statusText: params.response?.statusText || null,
          mimeType: params.response?.mimeType || null,
          type: params.type || request?.type || null,
          fromDiskCache: Boolean(params.response?.fromDiskCache),
          fromServiceWorker: Boolean(params.response?.fromServiceWorker),
        };
        if (!waiter.matched && networkEventMatches(response, waiter.filters)) waiter.matched = response;
      }
    } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
      for (const waiter of responseWaiters) {
        if (params.requestId) waiter.requests.delete(params.requestId);
      }
    }
  }
  for(const networkWaitState of networkWaitStates.get(tabId)??[]) {
    if (method === "Network.requestWillBeSent") {
      if (!NETWORK_IDLE_IGNORED_TYPES.has(String(params.type || ""))) {
        if (params.requestId) networkWaitState.inflight.add(params.requestId);
        networkWaitState.lastActivityAt = Date.now();
      }
    } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
      if (params.requestId && networkWaitState.inflight.delete(params.requestId)) {
        networkWaitState.lastActivityAt = Date.now();
      }
    }
  }

  const state = observationStates.get(tabId);
  if (!state) return;
  const at = new Date().toISOString();

  if (method === "Runtime.consoleAPICalled") {
    pushObservationEvent(state, "console", {
      at,
      kind: "console",
      level: params.type || "log",
      args: (params.args || []).slice(0, 20).map(remoteValue),
    });
    return;
  }
  if (method === "Runtime.exceptionThrown") {
    pushObservationEvent(state, "console", {
      at,
      kind: "exception",
      level: "error",
      text: params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || "Uncaught exception",
      lineNumber: params.exceptionDetails?.lineNumber ?? null,
      columnNumber: params.exceptionDetails?.columnNumber ?? null,
      url: safeObservedUrl(params.exceptionDetails?.url || ""),
    });
    return;
  }
  if (method === "Network.requestWillBeSent") {
    const request = {
      requestId: params.requestId || null,
      method: params.request?.method || null,
      url: safeObservedUrl(params.request?.url || params.documentURL || ""),
      type: params.type || null,
    };
    rememberNetworkRequest(state, params.requestId, request);
    pushObservationEvent(state, "network", {
      at,
      phase: "request",
      ...request,
    });
    return;
  }
  if (method === "Network.responseReceived") {
    const previous = networkRequestMetadata(state, params.requestId);
    const response = {
      requestId: params.requestId || null,
      method: previous?.method || null,
      url: safeObservedUrl(params.response?.url || previous?.url || ""),
      status: params.response?.status ?? null,
      statusText: params.response?.statusText || null,
      mimeType: params.response?.mimeType || null,
      type: params.type || previous?.type || null,
      fromDiskCache: Boolean(params.response?.fromDiskCache),
      fromServiceWorker: Boolean(params.response?.fromServiceWorker),
    };
    rememberNetworkRequest(state, params.requestId, response);
    pushObservationEvent(state, "network", {
      at,
      phase: "response",
      ...response,
    });
    return;
  }
  if (method === "Network.loadingFinished") {
    const previous = networkRequestMetadata(state, params.requestId);
    pushObservationEvent(state, "network", {
      at,
      phase: "finished",
      requestId: params.requestId || null,
      method: previous?.method || null,
      url: previous?.url || null,
      status: previous?.status ?? null,
      mimeType: previous?.mimeType || null,
      type: previous?.type || null,
      encodedDataLength: params.encodedDataLength ?? null,
    });
    forgetNetworkRequest(state, params.requestId);
    return;
  }
  if (method === "Network.loadingFailed") {
    const previous = networkRequestMetadata(state, params.requestId);
    pushObservationEvent(state, "network", {
      at,
      phase: "failed",
      requestId: params.requestId || null,
      method: previous?.method || null,
      url: previous?.url || null,
      status: previous?.status ?? null,
      mimeType: previous?.mimeType || null,
      type: params.type || previous?.type || null,
      errorText: params.errorText || null,
      canceled: Boolean(params.canceled),
      blockedReason: params.blockedReason || null,
    });
    forgetNetworkRequest(state, params.requestId);
    return;
  }
});

workerDebuggerEvents().onDetach.addListener((source) => {
  const tabId = source?.tabId;
  if (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 1) return;
  const state = attachedTabs.get(tabId);
  if (state?.timer) clearTimeout(state.timer);
  attachedTabs.delete(tabId);
  if (state) invalidateRefs(tabId, { bumpGeneration: true });
  refStates.delete(tabId);
  networkWaitStates.delete(tabId);
  networkResponseWaitStates.delete(tabId);
  observationStates.delete(tabId);
  dialogStates.delete(tabId);
  rejectPendingHtml5DragIntercept(tabId, "Debugger detached while waiting for HTML5 drag interception");
});

workerTabs().onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo?.url || changeInfo?.status === "loading") {
    chatGptContinuationStateCache.delete(tabId);
  }
  if (!browserEnabled || !hasCurrentBrowserControlConsent()) return;
  if (changeInfo?.url || changeInfo?.status === "loading") {
    invalidateRefs(tabId, { bumpGeneration: true });
  }
  if(changeInfo?.url&&!classifyBrowserPage(changeInfo.url).debuggerSupported&&attachedTabs.has(tabId)){
    void detachTab(tabId).catch(()=>{});
  }
});

workerTabs().onCreated?.addListener((tab) => {
  if (!browserEnabled || !hasCurrentBrowserControlConsent()) return;
  recordTabCreation(tab);
});

workerDownloads()?.onCreated?.addListener((item) => {
  if (!browserEnabled || !hasCurrentBrowserControlConsent()) return;
  recordDownloadCreation(item);
});

workerTabs().onRemoved.addListener((tabId) => {
  const state = attachedTabs.get(tabId);
  if (state?.timer) clearTimeout(state.timer);
  attachedTabs.delete(tabId);
  refStates.delete(tabId);
  refRegistries.delete(tabId);
  snapshotHistories.delete(tabId);
  networkWaitStates.delete(tabId);
  networkResponseWaitStates.delete(tabId);
  observationStates.delete(tabId);
  dialogStates.delete(tabId);
  rejectPendingHtml5DragIntercept(tabId, "Tab closed while waiting for HTML5 drag interception");
  documentGenerations.delete(tabId);
  chatGptContinuationStateCache.delete(tabId);
});

workerAlarms().onAlarm.addListener((alarm) => {
  if (alarm?.name !== NATIVE_RECONNECT_ALARM || nativePort) return;
  connectNativeHost();
});

type WorkerPopupMessage = {
  type?: unknown;
  state?: unknown;
  enabled?: unknown;
  name?: unknown;
  mode?: unknown;
  tabId?: unknown;
};
function isWorkerPopupMessage(value: unknown): value is WorkerPopupMessage {
  return value != null && typeof value === "object" && !Array.isArray(value);
}
function isTrustedPopupSender(sender: { id?: string; tab?: WorkerTab; url?: string; frameId?: number } | null | undefined): boolean {
  const extensionId = workerRuntime().id;
  return typeof extensionId === "string" && extensionId.length > 0
    && sender?.id === extensionId
    && sender.tab == null
    && sender.url === `chrome-extension://${extensionId}/popup.html`;
}
workerRuntime().onMessage?.addListener((message, sender, sendResponse) => {
  if (!isWorkerPopupMessage(message)) return false;
  if (message?.type === CHATGPT_CONTINUATION_STATE_PUSH) {
    const tabId = sender?.tab?.id;
    const tabUrl = sender?.tab?.url;
    const tabIdentity = chatGptConversationIdentity(sender?.tab);
    const frameIdentity = typeof sender?.url === "string" ? chatGptConversationIdentity(sender.url) : null;
    if (sender?.id === workerRuntime().id
        && typeof tabId === "number" && Number.isSafeInteger(tabId) && tabId > 0
        && typeof tabUrl === "string" && tabIdentity
        // A content script must not repopulate stale observer state after
        // Chrome has started leaving the committed conversation.
        && !(typeof sender.tab?.pendingUrl === "string" && sender.tab.pendingUrl.length > 0)
        && sender.frameId === 0 && typeof sender.url === "string" && frameIdentity?.canonicalUrl === tabIdentity.canonicalUrl) {
      rememberChatGptContinuationState(tabId, tabUrl, message.state);
    }
    sendResponse?.({ ok: true });
    return false;
  }
  if (typeof message.type !== "string" || !new Set([
    "equinox.popup.status",
    "equinox.popup.setEnabled",
    "equinox.popup.acceptBrowserControlConsent",
    "equinox.popup.setAgentCursorEnabled",
    "equinox.popup.setAgentCursorName",
    "equinox.popup.openAgentBrowser",
    "equinox.popup.setAutoContinueTarget",
  ]).has(message.type) || !isTrustedPopupSender(sender)) return false;
  const task = message.type === "equinox.popup.setEnabled"
    ? setBrowserEnabled(message.enabled)
    : message.type === "equinox.popup.acceptBrowserControlConsent"
      ? acceptBrowserControlConsent()
      : message.type === "equinox.popup.setAgentCursorEnabled"
        ? setAgentCursorEnabled(message.enabled)
        : message.type === "equinox.popup.setAgentCursorName"
          ? setAgentCursorName(message.name)
          : message.type === "equinox.popup.openAgentBrowser"
            ? openAgentBrowserFromPopup()
            : message.type === "equinox.popup.setAutoContinueTarget"
              ? setAutoContinueTarget({ mode: message.mode, tabId: message.tabId }).then(() => popupStatus())
              : popupStatus();
  Promise.resolve(task).then(
    (result) => sendResponse({ ok: true, result }),
    (error) => sendResponse({ ok: false, error: { message: errorMessage(error) } }),
  );
  return true;
});

workerRuntime().onStartup.addListener(() => connectNativeHost());

workerRuntime().onInstalled.addListener(() => connectNativeHost());

void ensureBrowserEnabledLoaded().then(() => connectNativeHost());
