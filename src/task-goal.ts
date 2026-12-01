// Durable policy for goal-directed continuation. The Capsule store remains
// responsible for atomic persistence and the existing browser delivery owner.
export type GoalDecision="continue"|"met"|"blocked"|"uncertain";
export type GoalState={
  revision:number;status:"running"|"paused"|"reached"|"stopped"|"exhausted";
  objective:string;maxTurns:number;maxAttempts:number;minutes:number;
  startedAt:string;deadline:string;turns:number;attempts:number;
  report?:{checkpointRevision:number;decision:GoalDecision;next:string;savedAt:string;consumed?:boolean};
  pendingDelivery?:string;
  lastAttemptCheckpointRevision?:number;
  pauseAfterDelivery?:boolean;
};
const date=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v));
const integer=(v:unknown,min:number,max:number):v is number=>Number.isSafeInteger(v)&&Number(v)>=min&&Number(v)<=max;
function text(v:unknown,max:number,label:string,empty=false):string{
  if(typeof v!=="string"||(!empty&&!v.trim())||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v))
    throw new Error(label+" is invalid or too long.");
  return v.replace(/\r\n?/gu,"\n").trim();
}
export function normalizeGoal(value:unknown):GoalState|undefined{
  if(value===undefined)return undefined;
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Stored goal is invalid.");
  const g=value as Omit<GoalState,"status">&{status:GoalState["status"]|"review"|"accepted"};
  const status=g.status==="accepted"?"reached":g.status==="review"?"paused":g.status;
  if(!integer(g.revision,1,Number.MAX_SAFE_INTEGER)||!["running","paused","reached","stopped","exhausted"].includes(status)||
     !integer(g.maxTurns,1,20)||!integer(g.maxAttempts,1,40)||g.maxAttempts<g.maxTurns||!integer(g.minutes,5,240)||
     !integer(g.turns,0,g.maxTurns)||!integer(g.attempts,g.turns,g.maxAttempts)||!date(g.startedAt)||!date(g.deadline)||
     Date.parse(g.deadline)-Date.parse(g.startedAt)!==g.minutes*60_000)
    throw new Error("Stored goal limits are invalid.");
  const objective=text(g.objective,1600,"Goal objective");
  const r=g.report;
  let report:GoalState["report"];
  if(r!==undefined){
    if(!r||!integer(r.checkpointRevision,1,Number.MAX_SAFE_INTEGER)||!["continue","met","blocked","uncertain"].includes(r.decision)||
       !date(r.savedAt)||(r.consumed!==undefined&&typeof r.consumed!=="boolean"))
      throw new Error("Goal report is invalid.");
    const next=text(r.next,800,"Goal next work",r.decision!=="continue");
    report={...r,next};
  }
  if(g.pendingDelivery!==undefined&&(!/^cont-[a-z0-9-]{6,80}$/u.test(g.pendingDelivery)||!report?.consumed||g.status!=="running"||g.attempts<=g.turns))
    throw new Error("Goal delivery reservation is invalid.");
  if(g.lastAttemptCheckpointRevision!==undefined&&!integer(g.lastAttemptCheckpointRevision,1,Number.MAX_SAFE_INTEGER))throw new Error("Invalid goal attempt checkpoint.");
  if(g.pauseAfterDelivery!==undefined&&(!g.pendingDelivery||g.pauseAfterDelivery!==true))throw new Error("Invalid goal pause reservation.");
  if(status==="reached"&&report?.decision!=="met")throw new Error("Reached goal lacks a met report.");
  return {...g,revision:g.revision,status,objective,maxTurns:g.maxTurns,maxAttempts:g.maxAttempts,minutes:g.minutes,
    startedAt:g.startedAt,deadline:g.deadline,turns:g.turns,attempts:g.attempts,...(report?{report}:{}),...(g.pendingDelivery?{pendingDelivery:g.pendingDelivery}:{}),...(g.lastAttemptCheckpointRevision?{lastAttemptCheckpointRevision:g.lastAttemptCheckpointRevision}:{}),...(g.pauseAfterDelivery?{pauseAfterDelivery:true}:{})};
}
const bump=(g:GoalState)=>{
  if(g.revision>=Number.MAX_SAFE_INTEGER)throw new Error("Goal revision limit reached.");
  return g.revision+1;
};
export function createGoal(input:{objective:unknown;maxTurns:number;maxAttempts:number;minutes:number},now:number,revision=1):GoalState{
  return normalizeGoal({...input,revision,status:"running",startedAt:new Date(now).toISOString(),deadline:new Date(now+input.minutes*60_000).toISOString(),turns:0,attempts:0})!;
}
export function goalExhausted(g:GoalState,now:number){
  return now>=Date.parse(g.deadline)||g.turns>=g.maxTurns||g.attempts>=g.maxAttempts;
}
export function recordGoalReport(g:GoalState,checkpointRevision:number,input:{decision:GoalDecision;next:unknown},now:number):GoalState{
  if(g.pendingDelivery||!["running","paused","exhausted"].includes(g.status))throw new Error("Goal cannot accept a report in its current state.");
  const status=input.decision==="continue"?(goalExhausted(g,now)?"exhausted":g.status==="running"?"running":"paused"):input.decision==="met"?"reached":"paused";
  return normalizeGoal({...g,revision:bump(g),status,report:{checkpointRevision,...input,savedAt:new Date(now).toISOString()}})!;
}
export function goalAction(g:GoalState,action:"pause"|"resume"|"stop",now:number):GoalState{
  if(g.pendingDelivery)throw new Error("Review the pending delivery before changing the goal.");
  if(["reached","stopped"].includes(g.status))throw new Error("Goal is terminal.");
  let status:GoalState["status"];
  if(action==="stop")status="stopped";
  else if(action==="pause")status="paused";
  else if(action==="resume"){
    if(goalExhausted(g,now))throw new Error("Goal budget is exhausted.");
    status="running";
  }else throw new Error("Invalid goal action.");
  return normalizeGoal({...g,revision:bump(g),status})!;
}
export function assertGoalContinuation(g:GoalState,checkpointRevision:number,now:number){
  if(g.status!=="running"||goalExhausted(g,now)||g.pendingDelivery||g.report?.checkpointRevision!==checkpointRevision||
     g.report.decision!=="continue"||g.report.consumed||(g.lastAttemptCheckpointRevision??0)>=checkpointRevision)
    throw new Error("Goal continuation requires remaining budget and a fresh next step.");
}
export function reserveGoalContinuation(g:GoalState,checkpointRevision:number,continuationId:string,now:number):GoalState{
  assertGoalContinuation(g,checkpointRevision,now);
  return normalizeGoal({...g,revision:bump(g),attempts:g.attempts+1,lastAttemptCheckpointRevision:checkpointRevision,pendingDelivery:continuationId,report:{...g.report!,consumed:true}})!;
}
export function settleGoalContinuation(g:GoalState,continuationId:string,confirmed:boolean,now:number):GoalState{
  if(g.pendingDelivery!==continuationId)throw new Error("Goal delivery reservation changed.");
  const {pendingDelivery,pauseAfterDelivery,...rest}=g;
  const next={...rest,revision:bump(g),turns:g.turns+(confirmed?1:0)};
  return normalizeGoal({...next,status:confirmed?(goalExhausted(next,now)?"exhausted":pauseAfterDelivery?"paused":"running"):"paused"})!;
}

export function pauseGoalForStop(g:GoalState):GoalState{
  if(g.status!=="running")return g;
  return normalizeGoal({...g,revision:bump(g),...(g.pendingDelivery?{pauseAfterDelivery:true}:{status:"paused"})})!;
}
