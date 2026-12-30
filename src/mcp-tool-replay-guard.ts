import { createHash } from "node:crypto";
import { providerRequestIdFromExtra } from "./native-request-correlation.js";

type ReplaySignal = Readonly<{aborted?:boolean}>;
type ReplayExtra = Readonly<{
  requestId?:unknown;
  sessionId?:unknown;
  signal?:ReplaySignal|null;
  requestInfo?: {headers?:Record<string,unknown>};
}>;
type ReplayEvent = Readonly<{
  toolName:string;
  mode:"request_id";
  ageMs:number;
  settled:boolean;
}>;
type ReplayConfig = Readonly<{
  now?:()=>number;
  settledTtlMs?:number;
  maxRecords?:number;
  onReplay?:((event:ReplayEvent)=>unknown)|null;
}>;
type ReplayRecord = {
  fingerprint:string;
  requestKeys:Set<string>;
  signal:ReplaySignal|null;
  createdAt:number;
  settledAt:number|null;
  promise:Promise<unknown>|null;
};
type Invocation<T> = Readonly<{
  toolName:string;
  input:unknown;
  extra?:ReplayExtra|null;
  readOnly?:boolean;
  invoke:()=>T|Promise<T>;
}>;

const DEFAULT_SETTLED_TTL_MS = 10 * 60 * 1000;
const DEFAULT_MAX_RECORDS = 256;

function canonicalize(value:unknown):unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  // Preserve every own JSON key, including "__proto__". A normal object's
  // inherited setter would silently drop that key from the fingerprint.
  const output:Record<string,unknown> = Object.create(null);
  const obj=value as Record<string,unknown>;
  for (const key of Object.keys(obj).sort()) {
    if (obj[key] !== undefined) output[key] = canonicalize(obj[key]);
  }
  return output;
}

function fingerprint(toolName:string,input:unknown):string {
  const canonical = JSON.stringify(canonicalize(input ?? null));
  return createHash("sha256").update(toolName).update("\0").update(canonical).digest("hex");
}

function normalizeRequestId(value:unknown):string|null {
  if (typeof value === "string") return `s:${value}`;
  if (typeof value === "number" && Number.isFinite(value)) return `n:${value}`;
  return null;
}

function requestKey(toolName:string,extra:ReplayExtra|null|undefined):string|null {
  const requestId = normalizeRequestId(extra?.requestId);
  if (!requestId) return null;
  const sessionId = typeof extra?.sessionId === "string" ? extra.sessionId : "";
  return `${toolName}\0${sessionId}\0${providerRequestIdFromExtra(extra)??""}\0${requestId}`;
}

export function createMcpToolReplayGuard({
  now = () => Date.now(),
  settledTtlMs = DEFAULT_SETTLED_TTL_MS,
  maxRecords = DEFAULT_MAX_RECORDS,
  onReplay = null,
}:ReplayConfig = {}) {
  const records = new Set<ReplayRecord>();
  const byRequest = new Map<string,ReplayRecord>();

  const removeRecord = (record:ReplayRecord) => {
    records.delete(record);
    for (const key of record.requestKeys) {
      if (byRequest.get(key) === record) byRequest.delete(key);
    }
  };

  const cleanup = () => {
    const timestamp = now();
    for (const record of [...records]) {
      if (record.settledAt !== null && timestamp - record.settledAt > settledTtlMs) {
        removeRecord(record);
      }
    }

    if (records.size <= maxRecords) return;
    const settled = [...records]
      .filter((record) => record.settledAt !== null)
      .sort((a, b) => a.settledAt! - b.settledAt!);
    while (records.size > maxRecords && settled.length > 0) {
      removeRecord(settled.shift()!);
    }
  };

  const noteReplay = (record:ReplayRecord,toolName:string,mode:ReplayEvent["mode"]) => {
    if (typeof onReplay !== "function") return;
    try {
      void Promise.resolve(onReplay({
        toolName,
        mode,
        ageMs: Math.max(0, now() - record.createdAt),
        settled: record.settledAt !== null,
      })).catch(() => {});
    } catch {
      // Replay telemetry must never break the owned invocation/result boundary.
    }
  };

  const run = <T>({toolName,input,extra,readOnly=false,invoke}:Invocation<T>):T|Promise<T> => {
    if (typeof invoke !== "function") throw new Error("MCP replay guard invoke callback is required.");
    const key = requestKey(toolName, extra);
    // Stateless HTTP has no SDK session identity. When the authenticated
    // tunnel did not supply a usable provider workflow ID, unrelated calls
    // must not collide on JSON-RPC IDs or identical arguments.
    if (!key || (extra?.requestInfo && !providerRequestIdFromExtra(extra) && !extra.sessionId)) return invoke();

    cleanup();
    // Identical calls in unrelated HTTP workflows must never share a
    // result (or a mutation) merely because their arguments match.
    const scope=providerRequestIdFromExtra(extra)??(typeof extra?.sessionId==="string"?extra.sessionId:"");
    const inputFingerprint = fingerprint(toolName+"\0"+scope, input);
    const exact = byRequest.get(key);
    const sameFingerprint = exact?.fingerprint === inputFingerprint;
    const sameSignal = Boolean(
      exact &&
      exact.signal &&
      extra?.signal &&
      exact.signal === extra.signal
    );
    const exactStillInFlight = exact?.settledAt === null;
    // Polling clients can reuse a JSON-RPC ID inside one provider workflow.
    // A settled read with a new SDK signal must observe current state. Keep
    // exact/in-flight replay and all uncertain mutation receipts unchanged.
    if (sameFingerprint && (sameSignal || exactStillInFlight || (!readOnly && scope !== ""))) {
      noteReplay(exact, toolName, "request_id");
      return exact.promise as Promise<T>;
    }

    // Distinct request IDs are distinct invocations even when their
    // arguments match. Only exact owned delivery replay is suppressed.
    const record:ReplayRecord = {
      fingerprint: inputFingerprint,
      requestKeys: new Set([key]),
      signal: extra?.signal ?? null,
      createdAt: now(),
      settledAt: null,
      promise: null,
    };
    if (exact) {
      exact.requestKeys.delete(key);
      if (exact.settledAt !== null) removeRecord(exact);
    }
    records.add(record);
    byRequest.set(key, record);

    record.promise = Promise.resolve().then(invoke);
    const settled = () => {
      record.settledAt = now();
      if (record.requestKeys.size === 0) removeRecord(record);
      cleanup();
    };
    record.promise.then(settled, settled);
    return record.promise as Promise<T>;
  };

  return Object.freeze({
    run,
    snapshot: () => ({
      records: records.size,
      requestKeys: byRequest.size,
    }),
  });
}
