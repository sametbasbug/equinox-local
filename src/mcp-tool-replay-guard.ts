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
  mode:"request_id"|"invocation_key";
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
  // Digest only for equality diagnostics; never retain the raw header or
  // infer a new authorization/delivery identity from its suffix.
  deliveryHeaderDigest:string|null;
  createdAt:number;
  settledAt:number|null;
  promise:Promise<unknown>|null;
};
type Invocation<T> = Readonly<{
  toolName:string;
  input:unknown;
  extra?:ReplayExtra|null;
  readOnly?:boolean;
  invocationKey?:string;
  onSuppressed?:(mode:ReplayEvent["mode"])=>void;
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

function deliveryHeaderEvidence(extra:ReplayExtra|null|undefined,providerId:string|null):{kind:"missing"|"prefix"|"suffix";digest:string|null} {
  const header=extra?.requestInfo?.headers?.["x-request-id"];
  if(!providerId||typeof header!=="string"||header.length>256||!/^[\x21-\x7e]+$/u.test(header))
    return {kind:"missing",digest:null};
  return {kind:header===providerId?"prefix":"suffix",digest:createHash("sha256").update(header).digest("hex")};
}

export class McpInvocationKeyConflict extends Error {
  constructor(message="This invocation_key already belongs to different arguments in the current tool/workflow. No action was taken. Use a new key only for an intentional new operation."){super(message);}
}

export function createMcpToolReplayGuard({
  now = () => Date.now(),
  settledTtlMs = DEFAULT_SETTLED_TTL_MS,
  maxRecords = DEFAULT_MAX_RECORDS,
  onReplay = null,
}:ReplayConfig = {}) {
  const records = new Set<ReplayRecord>();
  const byRequest = new Map<string,ReplayRecord>();
  type IdentitySample={at:number;header:"missing"|"prefix"|"suffix";match:"none"|"same"|"different"|"unavailable";explicit:boolean;suppressed:boolean};
  const identitySamples:Array<IdentitySample|undefined>=new Array(256);
  let identityCursor=0;
  function recordIdentity(sample:Omit<IdentitySample,"at">){
    identitySamples[identityCursor]={at:now(),...sample};identityCursor=(identityCursor+1)%identitySamples.length;
  }
  function identitySummary(windowMs:number){
    const end=now(),start=end-windowMs;
    const samples=identitySamples.filter((sample):sample is IdentitySample=>Boolean(sample&&sample.at>=start&&sample.at<=end));
    return {
      samples:samples.length,
      headers:{missing:samples.filter(x=>x.header==="missing").length,prefixOnly:samples.filter(x=>x.header==="prefix").length,suffixPresent:samples.filter(x=>x.header==="suffix").length},
      suppressed:{total:samples.filter(x=>x.suppressed).length,sameHeader:samples.filter(x=>x.suppressed&&x.match==="same").length,differentHeader:samples.filter(x=>x.suppressed&&x.match==="different").length,unavailable:samples.filter(x=>x.suppressed&&x.match==="unavailable").length,explicitKey:samples.filter(x=>x.suppressed&&x.explicit).length},
      scope:"Runtime-local recent 256 decisions; header presence/equality only, never header values. Differing original HTTP request headers do not by themselves establish different logical invocations.",
    };
  }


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

  const run = <T>({toolName,input,extra,readOnly=false,invocationKey,onSuppressed,invoke}:Invocation<T>):T|Promise<T> => {
    if (typeof invoke !== "function") throw new Error("MCP replay guard invoke callback is required.");
    const requestId=normalizeRequestId(extra?.requestId);
    const providerId=providerRequestIdFromExtra(extra);
    const sessionId=typeof extra?.sessionId==="string"?extra.sessionId:"";
    const {kind:headerKind,digest:headerDigest}=deliveryHeaderEvidence(extra,providerId);
    // Verified scope is required on stateless HTTP. A caller-chosen key
    // distinguishes intended invocations within that scope; it grants no
    // authorization and is never a substitute for authenticated identity.
    if(!requestId||(extra?.requestInfo&&!providerId&&!sessionId)){
      recordIdentity({header:headerKind,match:"none",explicit:Boolean(invocationKey),suppressed:false});
      if(invocationKey)throw new McpInvocationKeyConflict("An authenticated invocation scope is unavailable for invocation_key. No action was taken; inspect any prior outcome before retrying.");
      return invoke();
    }
    const explicit=typeof invocationKey==="string"&&invocationKey.length>0;
    const scope=providerId??sessionId;
    // Same explicit key means the same logical invocation within this
    // authenticated workflow (or single stdio session), even if JSON-RPC
    // IDs change. Preserve conservative legacy delivery matching otherwise.
    const key=JSON.stringify([toolName,sessionId,scope,explicit?"invocation_key":"request_id",explicit?invocationKey:requestId]);

    cleanup();
    // Identical calls in unrelated HTTP workflows must never share a
    // result (or a mutation) merely because their arguments match.
    const inputFingerprint = fingerprint(toolName+"\0"+scope, input);
    const exact = byRequest.get(key);
    const sameFingerprint = exact?.fingerprint === inputFingerprint;
    if(explicit&&exact&&!sameFingerprint){
      recordIdentity({header:headerKind,match:"none",explicit:true,suppressed:false});
      throw new McpInvocationKeyConflict();
    }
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
    if (sameFingerprint && (explicit || sameSignal || exactStillInFlight || (!readOnly && scope !== ""))) {
      const mode=explicit?"invocation_key":"request_id";
      recordIdentity({header:headerKind,match:headerDigest&&exact.deliveryHeaderDigest?(headerDigest===exact.deliveryHeaderDigest?"same":"different"):"unavailable",explicit,suppressed:true});
      try{onSuppressed?.(mode);}catch{/* Presentation must not change replay. */}
      noteReplay(exact, toolName, mode);
      return exact.promise as Promise<T>;
    }
    recordIdentity({header:headerKind,match:"none",explicit,suppressed:false});

    // Distinct request IDs are distinct invocations even when their
    // arguments match. Only exact owned delivery replay is suppressed.
    const record:ReplayRecord = {
      fingerprint: inputFingerprint,
      requestKeys: new Set([key]),
      signal: extra?.signal ?? null,
      deliveryHeaderDigest:headerDigest,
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
    identitySummary,
    snapshot: () => ({
      records: records.size,
      requestKeys: byRequest.size,
    }),
  });
}
