// Durable policy for goal-directed continuation. The Capsule store remains
// responsible for atomic persistence and the existing browser delivery owner.
export type GoalDecision="continue"|"met"|"blocked"|"uncertain";
export type GoalReview={
  checkpointRevision:number;turnKey:string;startedAt:string;
  status:"queued"|"reserved"|"waiting"|"ready"|"unavailable"|"skipped";
  workerTaskId?:string;userEpoch?:string;findings?:string;
};
export type GoalState={
  revision:number;status:"running"|"paused"|"reached"|"stopped"|"exhausted";
  objective:string;maxTurns?:number;minutes?:number;
  startedAt:string;deadline?:string;turns:number;
  report?:{checkpointRevision:number;decision:GoalDecision;next:string;savedAt:string;consumed?:boolean};
  pendingDelivery?:string;
  pauseAfterDelivery?:boolean;
  reviewer?:true;
  reviewerModel?:string;
  review?:GoalReview;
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
     (g.maxTurns!==undefined&&!integer(g.maxTurns,1,20))||!integer(g.turns,0,Number.MAX_SAFE_INTEGER)||!date(g.startedAt)||
     (g.minutes===undefined?g.deadline!==undefined:!integer(g.minutes,5,240)||!date(g.deadline)||
       Date.parse(g.deadline)-Date.parse(g.startedAt)!==g.minutes*60_000))
    throw new Error("Stored goal limits are invalid.");
  const objective=text(g.objective,1600,"Goal objective");
  if(g.reviewer!==undefined&&g.reviewer!==true&&g.reviewer!==false)throw new Error("Invalid goal reviewer setting.");
  const reviewerModel=g.reviewerModel===undefined?undefined:text(g.reviewerModel,80,"Reviewer model");
  if(reviewerModel&&g.reviewer!==true)throw new Error("Reviewer model requires an enabled reviewer.");
  let review:GoalReview|undefined;
  if(g.review!==undefined){
    const r=g.review;
    if(g.reviewer!==true||!r||!integer(r.checkpointRevision,1,Number.MAX_SAFE_INTEGER)||!date(r.startedAt)||
      !["queued","reserved","waiting","ready","unavailable","skipped"].includes(r.status)||typeof r.turnKey!=="string"||!r.turnKey||r.turnKey.length>200||
      r.workerTaskId!==undefined&&!/^task-[a-z0-9-]{6,80}$/u.test(r.workerTaskId)||
      r.userEpoch!==undefined&&(typeof r.userEpoch!=="string"||!r.userEpoch||r.userEpoch.length>200)||
      r.status==="waiting"&&(!r.workerTaskId||!r.userEpoch))throw new Error("Invalid goal review.");
    review={checkpointRevision:r.checkpointRevision,turnKey:r.turnKey,startedAt:r.startedAt,status:r.status,
      ...(r.workerTaskId?{workerTaskId:r.workerTaskId}:{}),...(r.userEpoch?{userEpoch:r.userEpoch}:{}),
      ...(r.findings!==undefined?{findings:text(r.findings,1000,"Goal review findings",true)}:{})};
  }
  const r=g.report;
  let report:GoalState["report"];
  if(r!==undefined){
    if(!r||!integer(r.checkpointRevision,1,Number.MAX_SAFE_INTEGER)||!["continue","met","blocked","uncertain"].includes(r.decision)||
       !date(r.savedAt)||(r.consumed!==undefined&&typeof r.consumed!=="boolean"))
      throw new Error("Goal report is invalid.");
    const next=text(r.next,800,"Goal next work",r.decision!=="continue");
    report={checkpointRevision:r.checkpointRevision,decision:r.decision,next,savedAt:r.savedAt,...(r.consumed!==undefined?{consumed:r.consumed}:{})};
  }
  if(g.pendingDelivery!==undefined&&(!/^cont-[a-z0-9-]{6,80}$/u.test(g.pendingDelivery)||status!=="running"))
    throw new Error("Goal delivery reservation is invalid.");
  if(g.pauseAfterDelivery!==undefined&&(!g.pendingDelivery||g.pauseAfterDelivery!==true))throw new Error("Invalid goal pause reservation.");
  if(status==="reached"&&report?.decision!=="met")throw new Error("Reached goal lacks a met report.");
  return {revision:g.revision,status,objective,startedAt:g.startedAt,turns:g.turns,
    ...(g.maxTurns!==undefined?{maxTurns:g.maxTurns}:{}),
    ...(g.minutes!==undefined&&g.deadline?{minutes:g.minutes,deadline:g.deadline}:{}),
    ...(report?{report}:{}),...(g.reviewer===true?{reviewer:true as const}:{}),...(reviewerModel?{reviewerModel}:{}),...(review?{review}:{}),...(g.pendingDelivery?{pendingDelivery:g.pendingDelivery}:{}),
    ...(g.pauseAfterDelivery?{pauseAfterDelivery:true}:{})};
}
const bump=(g:GoalState)=>{
  if(g.revision>=Number.MAX_SAFE_INTEGER)throw new Error("Goal revision limit reached.");
  return g.revision+1;
};
export function createGoal(input:{objective:unknown;reviewer?:boolean;reviewerModel?:string},now:number,revision=1):GoalState{
  return normalizeGoal({...input,revision,status:"running",startedAt:new Date(now).toISOString(),turns:0})!;
}
export function goalExhausted(g:GoalState,now:number,turnLimit=Infinity){
  return (g.deadline!==undefined&&now>=Date.parse(g.deadline))||g.turns>=Math.min(g.maxTurns??Infinity,turnLimit);
}
export function recordGoalReport(g:GoalState,checkpointRevision:number,input:{decision:GoalDecision;next:unknown},now:number,turnLimit=Infinity):GoalState{
  if(g.pendingDelivery||!["running","paused","exhausted"].includes(g.status))throw Object.assign(new Error("Goal cannot accept a report in its current state."),{statusCode:409});
  const status=input.decision==="continue"?(goalExhausted(g,now,turnLimit)?"exhausted":g.status==="running"?"running":"paused"):input.decision==="met"?"reached":"paused";
  return normalizeGoal({...g,revision:bump(g),status,report:{checkpointRevision,...input,savedAt:new Date(now).toISOString()}})!;
}
export function goalAction(g:GoalState,action:"pause"|"resume"|"stop",now:number,turnLimit=Infinity):GoalState{
  if(g.pendingDelivery)throw Object.assign(new Error("A goal delivery is still in progress."),{statusCode:409});
  if(["reached","stopped"].includes(g.status))throw Object.assign(new Error("Goal is terminal."),{statusCode:409});
  let status:GoalState["status"];
  if(action==="stop")status="stopped";
  else if(action==="pause")status="paused";
  else if(action==="resume"){
    if(goalExhausted(g,now,turnLimit))throw Object.assign(new Error("Goal budget is exhausted."),{statusCode:409});
    status="running";
  }else throw new Error("Invalid goal action.");
  return normalizeGoal({...g,revision:bump(g),status})!;
}
export function assertGoalContinuation(g:GoalState|undefined,now:number,turnLimit:number){
  if(!g||g.status!=="running"||goalExhausted(g,now,turnLimit)||g.pendingDelivery)
    throw Object.assign(new Error("Goal continuation is paused, stopped or out of budget."),{statusCode:409});
}
export function reserveGoalContinuation(g:GoalState,continuationId:string,now:number,turnLimit:number):GoalState{
  assertGoalContinuation(g,now,turnLimit);
  return normalizeGoal({...g,revision:bump(g),pendingDelivery:continuationId})!;
}
export function settleGoalContinuation(g:GoalState,continuationId:string,confirmed:boolean,now:number,turnLimit:number):GoalState{
  if(g.pendingDelivery!==continuationId)throw new Error("Goal delivery reservation changed.");
  const {pendingDelivery,pauseAfterDelivery,...rest}=g;
  const next={...rest,revision:bump(g),turns:g.turns+(confirmed?1:0)};
  return normalizeGoal({...next,status:confirmed?(goalExhausted(next,now,turnLimit)?"exhausted":pauseAfterDelivery?"paused":"running"):"paused"})!;
}

export function pauseGoalForStop(g:GoalState):GoalState{
  if(g.status!=="running")return g;
  return normalizeGoal({...g,revision:bump(g),...(g.pendingDelivery?{pauseAfterDelivery:true}:{status:"paused"})})!;
}
