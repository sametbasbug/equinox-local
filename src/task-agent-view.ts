// Agent presentation is separate from durable task state and native/control
// callers. Every receipt retains operation identity, revisions, current
// control state and pending human evidence; it does not echo submitted work.
import type {createTaskCapsuleStore} from "./task-capsule-store.js";
type PublicTask=Awaited<ReturnType<ReturnType<typeof createTaskCapsuleStore>["read"]>>;
export type AgentTaskView="receipt"|"context"|"full";
const TASK_VIEW_MAX_CHARS=95_000;
const isTask=(value:unknown):value is PublicTask=>{
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const task=value as Partial<PublicTask>;
  return typeof task.taskId==="string"&&typeof task.checkpointRevision==="number"&&
    Array.isArray(task.completed)&&Array.isArray(task.next)&&Array.isArray(task.references);
};
const countFields=(task:PublicTask)=>({
  completedCount:task.completed.length,
  nextCount:task.next.length,
  referencesCount:task.references.length,
});
const omit=(task:PublicTask)=>{
  if(task.status==="completed"||task.status==="cancelled"){
    return {taskId:task.taskId,title:task.title,status:task.status,checkpointRevision:task.checkpointRevision,
      updatedAt:task.updatedAt,completedAt:task.completedAt,continuation:task.continuation,freshResume:task.freshResume,
      ...(task.admission?{admission:task.admission}:{}),
      ...(task.steering?{steering:{revision:task.steering.revision,items:task.steering.items.filter(item=>item.status==="ambiguous")}}:{}),
      ...(task.humanInput?{humanInput:task.humanInput}:{}),...countFields(task),view:"receipt",
      detailsAvailable:"task_read(view=full)"};
  }
  const state=withoutKeys(task,["objective","context","contextCoveredCompleted","completed","next","references"]);
  // Do not duplicate the written plan, schedule instruction, worker brief or
  // goal objective on every unrelated control receipt. Preserve every ID,
  // revision, status and unsettled outcome. Human input is NEVER abridged.
  const {plan,goal,worker,schedule,steering,humanStep,...control}=state;
  return {
    ...control,
    ...(plan?{plan:{revision:plan.revision,updatedAt:plan.updatedAt,
      steps:plan.steps.map(({id,title,status})=>({id,title,status}))}}:{}),
    ...(goal?{goal:withoutKeys(goal,["objective"])}:{}),
    ...(worker?{worker:withoutKeys(worker,["brief"])}:{}),
    ...(schedule?{schedule:withoutKeys(schedule,["text"])}:{}),
    ...(steering?{steering:{revision:steering.revision,items:steering.items.map(item=>
      item.status==="queued"||item.status==="reserved"||item.status==="ambiguous"?item:withoutKeys(item,["text"]))}}:{}),
    ...(humanStep?{humanStep:humanStep.status==="open"?humanStep:withoutKeys(humanStep,["instructions","command"])}:{}),
    ...countFields(task),nextStep:task.next[0]??null,...(worker?{admissionRevision:task.admission?.revision??0}:{}),
    view:"receipt",detailsAvailable:"task_read(view=context or full)",
  };
};
// Known, explicitly selected fields only. No normalization of the stored
// record, and no content-dependent inference of a missing control status.
function withoutKeys<T extends object,K extends keyof T>(value:T,keys:readonly K[]):Omit<T,K>{
  const copy={...value};
  for(const key of keys)delete copy[key];
  return copy;
}
const splitSections=["completed","references","next"] as const;
export type TaskSection=typeof splitSections[number];
export function projectTaskForAgent(value:unknown,view:AgentTaskView="receipt"):unknown {
  if(!isTask(value))return value;
  if(view==="receipt")return omit(value);

  const task=value;
  // Explicitly record the window of completed history. A maintained summary
  // covers only its saved prefix: uncovered work is never silently discarded.
  const total=task.completed.length,coverage=task.context?.trim()?task.contextCoveredCompleted??0:0;
  let completedOffset=view==="context"?Math.max(0,Math.min(coverage,total-5)):0;
  const projected:Record<string,unknown>={...task,view,completed:task.completed.slice(completedOffset),
    ...countFields(task),completedOffset};
  if(view==="full"&&JSON.stringify(task).length<=TASK_VIEW_MAX_CHARS)return task;
  const omittedSections:TaskSection[]=[];
  // Retain objective, summary, control evidence, immediate next work and
  // reference identity before long completed history. Section pagination is
  // lossless and explicitly described in the result; no middle clipping.
  while(JSON.stringify(projected).length>TASK_VIEW_MAX_CHARS&&completedOffset<total){
    const remove=Math.max(1,Math.ceil((total-completedOffset)/2));
    completedOffset=Math.min(total,completedOffset+remove);
    projected.completed=task.completed.slice(completedOffset);
    projected.completedOffset=completedOffset;
  }
  for(const section of ["references","next"] as const){
    if(JSON.stringify(projected).length<=TASK_VIEW_MAX_CHARS)break;
    if(task[section].length){
      projected[section]=[];
      omittedSections.push(section);
    }
  }
  if(completedOffset!==0||omittedSections.length){
    projected.omittedCompletedCount=completedOffset;
    projected.omittedSections=omittedSections;
    if(omittedSections.includes("next"))projected.nextStep=task.next[0]??null;
    projected.historyHint="Read task_read(section=completed/next/references,offset,limit) for omitted details at this checkpointRevision.";
  }
  return projected;
}
export function projectTaskSection(value:unknown,section:TaskSection,offset:number,limit:number){
  if(!isTask(value))throw new Error("Task details are unavailable.");
  const items=value[section],start=Math.min(offset,items.length),selected=items.slice(start,start+limit);
  return {taskId:value.taskId,checkpointRevision:value.checkpointRevision,section,offset:start,totalCount:items.length,items:selected,
    nextOffset:start+selected.length<items.length?start+selected.length:null};
}
export function projectWorkerControlForAgent(value:unknown,view:AgentTaskView){
  if(!value||typeof value!=="object"||Array.isArray(value)||!isTask((value as {task?:unknown}).task))return value;
  const {task,...result}=value as {task:PublicTask}&Record<string,unknown>;
  return {...result,task:projectTaskForAgent(task,view)};
}
export function projectWorkerSummary(value:unknown):unknown{
  if(!isTask(value)||!value.worker)return value;
  return {taskId:value.taskId,title:value.title,status:value.status,checkpointRevision:value.checkpointRevision,
    worker:withoutKeys(value.worker,["brief"]),admission:value.admission??null,admissionRevision:value.admission?.revision??0,
    chatBound:Boolean(value.chatBinding),hasHumanInput:Boolean(value.humanInput),
    continuationStatus:value.continuation?.status??null,humanStepStatus:value.humanStep?.status??null};
}

export function projectPlanReceipt(value:unknown,view:AgentTaskView):unknown{
  if(view!=="receipt"||!value||typeof value!=="object"||Array.isArray(value))return value;
  const row=value as {taskId?:unknown;checkpointRevision?:unknown;plan?:PublicTask["plan"]};
  if(typeof row.taskId!=="string"||typeof row.checkpointRevision!=="number"||!row.plan||!Array.isArray(row.plan.steps))return value;
  return {taskId:row.taskId,checkpointRevision:row.checkpointRevision,
    plan:{revision:row.plan.revision,updatedAt:row.plan.updatedAt,
      steps:row.plan.steps.map(({id,title,status})=>({id,title,status}))},
    stepCount:row.plan.steps.length,view:"receipt",detailsAvailable:"task_read(view=context or full)"};
}
