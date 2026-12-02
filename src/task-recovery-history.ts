// A read-only projection over retained runtime events, not another task state
// machine. Never expose arbitrary event messages, browser identities or details.
type RecoveryEvent = {
  component: string; type: string; timestamp: string; timestampMs: number;
  details: unknown;
};
type QueryRecovery = (query: {
  sinceMs: number; untilMs: number; limit: number; taskId: string;
  types: readonly string[];
}) => Promise<RecoveryEvent[]>;
type State = {status: string; reason?: string|null; armedAt?: string; preparedAt?: string;
  deliveryStartedAt?: string|null; mutationStartedAt?: string|null; deliveryCompletedAt?: string|null; completedAt?: string|null;
  expiresAt?: string; hop?: number; checkpointRevision?: number};
type Task = {taskId: string; status: string; continuation?: State|null; freshResume?: State|null};

const sources: Readonly<Record<string,string>> = Object.freeze({
  "continuation.armed":"task-capsule",
  "continuation.cancelled":"task-capsule",
  "continuation.expired":"task-capsule",
  "continuation.delivery_reserved":"task-capsule",
  "continuation.delivered":"task-capsule",
  "continuation.delivery_failed":"task-capsule",
  "continuation.identity_missing":"auto-continue",
  "continuation.identity_restored":"auto-continue",
  "continuation.identity_changed":"auto-continue",
  "continuation.inspect_retry":"auto-continue",
  "continuation.inspect_recovered":"auto-continue",
  "continuation.browser_reconnecting":"auto-continue",
  "continuation.browser_reconnected":"auto-continue",
  "continuation.guard_failed":"auto-continue",
  "fresh_resume.prepared":"task-capsule",
  "fresh_resume.mutation_reserved":"task-capsule",
  "fresh_resume.confirmed":"task-capsule",
  "fresh_resume.cancelled":"task-capsule",
  "fresh_resume.ambiguous":"task-capsule",
  "fresh_resume.browser_started":"fresh-chat-resume",
  "fresh_resume.browser_failed":"fresh-chat-resume",
  "fresh_resume.guard_failed":"fresh-chat-resume",
});
// These event producers report the error separately. Use their matching saved
// reason codes, including for events already retained before this projection.
const eventReasons: Readonly<Record<string,string>> = Object.freeze({
  "continuation.guard_failed":"delivery_guard_failed",
  "fresh_resume.browser_failed":"browser_transition_ambiguous_error",
  "fresh_resume.guard_failed":"resume_guard_failed",
});
const reasons = new Set([
  "composer_not_empty","human_interruption","turn_identity_unavailable","conversation_changed",
  "assistant_turn_changed","browser_target_unavailable","missing_browser_target","agent_paused",
  "checkpoint_changed","browser_delivery_ambiguous_error","browser_delivery_unconfirmed",
  "duplicate_delivery_prevented","delivery_guard_failed","ttl_expired","runtime_restart_ambiguous_delivery",
  "runtime_restart_ambiguous_resume","emergency_stop","emergency_stop_during_creating",
  "agent_cancelled","agent_abandoned","task_completed","task_cancelled","chat_rebound","human_input_received","human_step_requested","steering_cancelled","steering_binding_changed","task_sleeping",
  "resume_guard_failed","browser_source_unavailable","browser_transition_ambiguous_error",
  "browser_transition_unconfirmed","duplicate_transition_prevented","human_cancelled","chat_capacity_waiting","assistant_turn_active",
]);
function reasonCode(value:unknown):string|null {
  if (typeof value!=="string"||!value) return null;
  return reasons.has(value)?value:"other_reason";
}
function timestamp(value:unknown):string|null {
  return typeof value==="string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}
function stateSummary(value:State|null|undefined,now:number){
  if(!value)return null;
  const startedAt=timestamp(value.armedAt??value.preparedAt);
  const mutationAt=timestamp(value.deliveryStartedAt??value.mutationStartedAt);
  const settledAt=timestamp(value.deliveryCompletedAt??value.completedAt);
  const pending=["armed","prepared","delivering","creating"].includes(value.status);
  return {status:value.status,reason:reasonCode(value.reason),startedAt,mutationAt,settledAt,
    expiresAt:timestamp(value.expiresAt),elapsedMs:startedAt&&(settledAt||pending)?Math.max(0,(settledAt?Date.parse(settledAt):now)-Date.parse(startedAt)):null,
    ...(Number.isInteger(value.hop)?{hop:value.hop}:{}),checkpointRevision:value.checkpointRevision??null};
}
export async function taskRecoveryHistory(task:Task,query:QueryRecovery,now=Date.now(),limit=40){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw new Error("Recovery history limit must be 1–100.");
  const sinceMs=Math.max(0,now-7*24*60*60*1000);
  // Query exact task before limiting; a busy unrelated chat must not hide a
  // task's own lifecycle. Include a lookahead for explicit bounded history.
  const rows=await query({sinceMs,untilMs:now,taskId:task.taskId,types:Object.keys(sources),limit:limit+1});
  const admitted=rows.filter(e=>sources[e.type]===e.component);
  const events=admitted.slice(0,limit).map(e=>{
    const d=e.details&&typeof e.details==="object"?e.details as Record<string,unknown>:{};
    return {type:e.type,at:timestamp(e.timestamp),reason:reasonCode(d.reason??eventReasons[e.type]),
      checkpointRevision:Number.isInteger(d.checkpointRevision)?d.checkpointRevision as number:null,
      hop:Number.isInteger(d.hop)?d.hop as number:null};
  });
  return {taskId:task.taskId,from:new Date(sinceMs).toISOString(),asOf:new Date(now).toISOString(),lastEventAt:events[0]?.at??null,
    continuation:stateSummary(task.continuation,now),freshResume:stateSummary(task.freshResume,now),
    events,limit,more:rows.length>limit,retentionLimited:true,
    observedReadRetries:events.filter(e=>e.type==="continuation.inspect_retry").length,
    reservationCount:events.filter(e=>e.type==="continuation.delivery_reserved"||e.type==="fresh_resume.mutation_reserved").length,
    note:"Retained observations only; reservation count is not a retry count. Current saved task state remains authoritative."};
}
