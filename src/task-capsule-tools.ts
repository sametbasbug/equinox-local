import {goalExhausted,type GoalState} from "./task-goal.js";
import type * as zod from "zod/v4";

type TaskId = string;
type TaskStatus = "active" | "completed" | "cancelled";
type ReferenceType = "project" | "branch" | "commit" | "file" | "url" | "note";
type TaskReference = Readonly<{ type: ReferenceType; label: string; value: string }>;
type TaskSnapshot = {
  task_id?: string | undefined;
  chat_context?: "agent" | "user" | "native" | undefined;
  title?: string;
  objective?: string;
  context?: string;
  completed?: string[];
  next?: string[];
  references?: TaskReference[];
  mode?: "snapshot" | "delta";
  expected_revision?: number;
};
type TaskCheckpoint = TaskSnapshot & { taskId: string | undefined };
type TaskIdentity = { taskId: string };
type TaskListing = { status?: TaskStatus; limit: number };
type ArmInput = { task_id: TaskId; ttl_minutes: number; chat_context?: "agent" | "user" | "native" | undefined };
type CancelInput = { task_id: TaskId };
type TaskView = "full" | "context";
type ReceiptTaskView = TaskView | "receipt";
type TerminalTaskView = ReceiptTaskView;
type ToolInputs = {
  task_checkpoint: TaskSnapshot & {auto_continue?: boolean;view?:ReceiptTaskView};
  task_read: CancelInput & {view?:ReceiptTaskView;section?:"completed"|"next"|"references";offset:number;limit:number};
  task_list: TaskListing & {view:"full"|"summary"};
  task_goal_report:{task_id:TaskId;expected_revision:number;expected_goal_revision:number;decision:"continue"|"met"|"blocked"|"uncertain";next:string};
  task_worker_request:{parent_task_id:TaskId;expected_revision:number;request_id:string;title:string;brief:string;model_choice?:string|undefined;effort_level?:number|undefined};
  task_workers:{parent_task_id:TaskId;offset:number;limit:number};
  task_worker_control:{task_id:TaskId;expected_revision:number;expected_admission_revision:number;expected_worker_revision:number;action:"start"|"send"|"sleep";text?:string|undefined};
  task_worker_result:{task_id:TaskId;expected_revision:number;expected_worker_revision:number};
  task_human_step_request: HumanStepInput;
  task_plan_update: {task_id:TaskId;expected_revision:number;expected_plan_revision:number;steps:{id:string;title:string;status:"pending"|"in_progress"|"done"|"blocked";detail?:string}[]};
  task_finish: CancelInput & {view?:TerminalTaskView};
  task_cancel: CancelInput & {view?:TerminalTaskView};
  task_rebind_chat: {task_id: TaskId; chat_context?: "agent" | "user" | "native" | undefined};
  continuation_arm: ArmInput;
  continuation_cancel: CancelInput;
  task_resume_fresh: CancelInput;
  task_resume_cancel: CancelInput;
  task_resume_abandon: CancelInput;
};
type ToolName = keyof ToolInputs;
type ToolResult = {content: {type:"text";text:string}[]};
type ToolDefinition = {
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {title: string;readOnlyHint: boolean;destructiveHint: boolean;idempotentHint: boolean;openWorldHint: boolean};
};
type RegisterRawTool = <Name extends ToolName>(
  name: Name,
  definition: ToolDefinition,
  handler: (input: ToolInputs[Name]) => Promise<ToolResult>,
  options: {capabilityDomain:"runtime"},
) => unknown;
type Store = {
  checkpoint: (input: TaskCheckpoint) => Promise<TaskIdentity>;
  updatePlan: (input:{taskId:string;expectedRevision:number;expectedPlanRevision:number;steps:unknown})=>Promise<unknown>;
  read: (taskId: TaskId) => Promise<unknown>;
  list: (query: TaskListing) => Promise<unknown>;
  reportGoal:(input:{taskId:string;expectedRevision:number;expectedGoalRevision:number;decision:"continue"|"met"|"blocked"|"uncertain";next:unknown})=>Promise<unknown>;
  requestWorker:(input:{parentTaskId:string;expectedRevision:number;requestId:string;title:string;brief:string;modelChoice?:string|undefined;effortLevel?:number|undefined})=>Promise<unknown>;
  listWorkers:(parentTaskId:string)=>Promise<unknown>;
  finish: (taskId: TaskId) => Promise<unknown>;
  cancel: (taskId: TaskId) => Promise<unknown>;
};
type AutoContinueController = {
  captureBinding: (taskId: TaskId, preferredContext?: "agent" | "user" | "native") => Promise<unknown>;
  armBound: (input: {taskId: TaskId;ttlMinutes: number;preferredContext?: "agent" | "user" | "native" | undefined;expectedRevision?:number;goalDirected?:boolean}) => Promise<unknown>;
  rebindCurrent: (taskId: TaskId, preferredContext?: "agent" | "user" | "native") => Promise<unknown>;
  cancel: (taskId: TaskId, reason: "agent_cancelled") => Promise<unknown>;
};
type FreshChatResumeController = {
  prepare: (input: {taskId: TaskId}) => Promise<unknown>;
  cancel: (taskId: TaskId, reason: "agent_cancelled") => Promise<unknown>;
  abandon: (taskId: TaskId, reason: "agent_abandoned") => Promise<unknown>;
};
type HumanStepInput={task_id:string;expected_revision:number;purpose:string;instructions:string;command?:string|undefined;project?:string|undefined;cwd?:string|undefined};
type RegistrationOptions = {
  requestHumanStep: (input:HumanStepInput)=>Promise<unknown>;
  controlWorker: (input:ToolInputs["task_worker_control"])=>Promise<unknown>;
  readWorkerResult:(input:ToolInputs["task_worker_result"])=>Promise<unknown>;
  recoverySummary?:(task:unknown)=>Promise<unknown>;
  getGoalTurnLimit?:()=>number;
  registerRawTool?: RegisterRawTool | undefined;
  z?: typeof zod | undefined;
  store?: Store | undefined;
  autoContinueController?: AutoContinueController | undefined;
  freshChatResumeController?: FreshChatResumeController | undefined;
};

export function registerTaskCapsuleTools({ registerRawTool, z, store, autoContinueController, freshChatResumeController, requestHumanStep, controlWorker, readWorkerResult,recoverySummary,getGoalTurnLimit=()=>Infinity }:RegistrationOptions = {} as RegistrationOptions):void {
  if (typeof registerRawTool !== "function" || !z || !store || !autoContinueController || !freshChatResumeController) throw new Error("Task Capsule tool registration dependencies are missing.");
  const referenceSchema = z.object({
    type: z.enum(["project", "branch", "commit", "file", "url", "note"]),
    label: z.string().min(1).max(120),
    value: z.string().min(1).max(2048),
  }).strict();
  const taskIdSchema = z.string().regex(/^task-[a-z0-9-]{6,80}$/u);
  const snapshotSchema = {
    title: z.string().min(1).max(160).optional().describe("Required for a new task or full snapshot; omitted delta preserves title."),
    objective: z.string().min(1).max(12 * 1024).optional().describe("Required for a new task or full snapshot; omitted delta preserves objective."),
    context: z.string().max(8192).optional().describe("Maintain a concise working summary of critical decisions, constraints, blockers and older evidence. Replace explicitly; omitted preserves it."),
    completed: z.array(z.string().min(1).max(1024)).max(128).optional().describe("Full snapshot replaces the list; delta appends only newly completed items."),
    next: z.array(z.string().min(1).max(1024)).max(64).optional().describe("Replace remaining steps; omitted delta preserves. Required when arming continuation."),
    references: z.array(referenceSchema).max(32).optional().describe("Full snapshot replaces references; delta appends distinct references."),
    mode: z.enum(["snapshot","delta"]).default("snapshot").describe("Prefer delta for an existing task; snapshot creates or explicitly replaces the full task."),
    expected_revision: z.number().int().min(1).optional().describe("Required for delta: checkpointRevision from the current task read. Rejects stale edits."),
  };
  const jsonResult = (value:unknown):ToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
  const viewSchema = z.enum(["full","context","receipt"]).default("full").describe("Receipt is status/control state for a known task, not resume context. Context includes maintained summary, at least five recent completed items and all uncovered work. Full requests every detail; section pages oversized history.");
  const projectView = (value:unknown,view:TaskView="full"):unknown => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const task = value as Record<string,unknown>;
    if(!Array.isArray(task.completed))return value;
    const total=task.completed.length;
    const coverage=typeof task.contextCoveredCompleted==="number"?task.contextCoveredCompleted:0;
    // If a summary was not refreshed, retain all work since its last coverage,
    // even when that exceeds five recent entries. Never auto-summarize data.
    const omitted=view==="context"&&typeof task.context==="string"&&task.context.trim()
      ?Math.max(0,Math.min(coverage,total-5)):0;
    const projected:Record<string,unknown>=omitted?{...task,completed:task.completed.slice(omitted),completedCount:total,
      omittedCompletedCount:omitted,view:"context",historyHint:"Read view=full or section=completed for all stored details; update context when older work can be compacted."}:{...task};
    if(JSON.stringify(projected).length<=100_000)return projected;
    // The existing transport has a hard 120k-character ceiling. On unusually
    // large capsules provide explicit section pagination instead of broken JSON.
    const omittedSections:string[]=[];
    for(const section of ["completed","references","next"]){
      if(JSON.stringify(projected).length<=100_000)break;
      const items=task[section];
      if(!Array.isArray(items)||items.length===0)continue;
      projected[section]=[];
      projected[section+"Count"]=items.length;
      omittedSections.push(section);
    }
    return {...projected,view:"bounded",omittedSections,historyHint:"Response exceeded transport budget. Read task_read(section=completed/next/references,offset=0,limit=16) to retrieve each omitted section; stored data is unchanged."};
  };
  const checkpointViewSchema=z.enum(["receipt","context","full"]).default("full")
    .describe("Receipt avoids echoing just-saved history; context/full retrieve stored detail.");
  const checkpointView=(value:unknown,view:ReceiptTaskView="full"):unknown=>{
    if(view!=="receipt")return projectView(value,view);
    if(!value||typeof value!=="object"||Array.isArray(value))return value;
    const task=value as Record<string,unknown>;
    // Only omit the submitted work/history fields. In particular, keep
    // revisions, exact continuation/binding/resume states, goal/plan state,
    // and new humanInput/steering evidence. Storage and delivery are unchanged.
    const {objective:_,context:__,completed,next,references,...receipt}=task;
    return {...receipt,
      completedCount:Array.isArray(completed)?completed.length:0,
      nextCount:Array.isArray(next)?next.length:0,
      referencesCount:Array.isArray(references)?references.length:0,
      view:"receipt",historyHint:"Use task_read(view=context) to resume; view=full for stored history."};
  };
  // Keep continuation identity before potentially large task history so
  // the caller can verify the new revision even when a client clips text.
  const continuationFirst=(value:unknown):unknown=>{
    if(!value||typeof value!=="object"||Array.isArray(value))return value;
    const task=value as Record<string,unknown>;
    return {taskId:task.taskId,checkpointRevision:task.checkpointRevision,continuation:task.continuation,...task};
  };
  const terminalViewSchema=z.enum(["receipt","context","full"]).default("receipt").describe("Compact terminal receipt by default; context/full or task_read retrieve the preserved details.");
  const terminalView=(value:unknown,view:TerminalTaskView="receipt"):unknown=>{
    if(view!=="receipt")return projectView(value,view);
    if(!value||typeof value!=="object"||Array.isArray(value))return value;
    const task=value as Record<string,unknown>;
    if(task.status!=="completed"&&task.status!=="cancelled")return projectView(task,"context");
    const state=(entry:unknown)=>{
      if(!entry||typeof entry!=="object"||Array.isArray(entry))return null;
      const item=entry as Record<string,unknown>;
      return {status:item.status,reason:item.reason??null};
    };
    return {taskId:task.taskId,title:task.title,status:task.status,checkpointRevision:task.checkpointRevision,
      updatedAt:task.updatedAt,completedAt:task.completedAt,continuation:state(task.continuation),freshResume:state(task.freshResume),
      completedCount:Array.isArray(task.completed)?task.completed.length:0,nextCount:Array.isArray(task.next)?task.next.length:0,
      referencesCount:Array.isArray(task.references)?task.references.length:0,view:"receipt",
      historyHint:"Full stored details remain available via task_read(view=full)."};
  };
  const sectionView=(value:unknown,section:"completed"|"next"|"references",offset:number,limit:number)=>{
    const task=value as Record<string,unknown>;
    const items=Array.isArray(task[section])?task[section]:[];
    const start=Math.min(offset,items.length);
    const selected=items.slice(start,start+limit);
    return {taskId:task.taskId,checkpointRevision:task.checkpointRevision,section,offset:start,totalCount:items.length,items:selected,
      nextOffset:start+selected.length<items.length?start+selected.length:null};
  };


  registerRawTool("task_checkpoint", {
    description: "Save durable work. Existing task: mode=delta, task_id, expected_revision, updated context/next and newly completed items only. Set auto_continue=true if ending the turn with work remaining, then normal final. Active Goal Mode automatically queues remaining work; blocked/uncertain: no next steps. Updating invalidates older pending continuations. Verify continuation.status=armed for returned checkpointRevision; saved work survives arm failure. On check_saved_state, inspect the error and task_read; after manual resume in a different same-context conversation, explicitly task_rebind_chat while it is generating before arming again.",
    inputSchema: { task_id: taskIdSchema.optional(), chat_context: z.enum(["agent", "user", "native"]).optional().describe("Use native inside Equinox Local Assistant, user in Your Browser, agent in Agent Browser; checkpointing never transfers an existing task to another context."), ...snapshotSchema, view:checkpointViewSchema, auto_continue: z.boolean().default(false).describe("Arm one bounded Auto Continue hop after saving this checkpoint; use only when work remains at turn end.") },
    annotations: { title: "Save task checkpoint", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (input) => {
    const {auto_continue,view, ...snapshot} = input;
    const effectiveNext=snapshot.next??(snapshot.mode==="delta"&&snapshot.task_id?(await store.read(snapshot.task_id) as {next?:string[]}).next:undefined);
    if (auto_continue && !effectiveNext?.length) throw new Error("Auto Continue requires remaining work in next.");
    const task = await store.checkpoint({ ...snapshot, taskId: snapshot.task_id });
    const bound = await autoContinueController.captureBinding(task.taskId, snapshot.chat_context);
    const goalTask=bound as {goal?:GoalState;checkpointRevision:number;next?:string[]};
    const goalDirected=Boolean(goalTask.goal?.status==="running"&&!goalExhausted(goalTask.goal,Date.now(),getGoalTurnLimit())&&goalTask.next?.length);
    if(!auto_continue&&!goalDirected)return jsonResult(checkpointView(bound,view));
    try {
      return jsonResult(continuationFirst(checkpointView(await autoContinueController.armBound({taskId:task.taskId,ttlMinutes:15,...(goalDirected?{goalDirected,expectedRevision:goalTask.checkpointRevision}:{}),...(snapshot.chat_context ? {preferredContext:snapshot.chat_context} : {})}),view)));
    } catch (error) {
      return jsonResult({autoContinue:{status:"check_saved_state",error:(error instanceof Error ? error.message : String(error)).slice(0,500)},checkpoint:continuationFirst(checkpointView(await store.read(task.taskId),view))});
    }
  }, { capabilityDomain: "runtime" });

  registerRawTool("task_read", {
    description: "Read a durable Task Capsule. Use context when resuming (working summary, next steps, human input, references, recent completed work and bounded active-task recovery evidence). Use receipt only to poll a known task's status, revisions, and control state without history or recovery scans. Full requests all stored details.",
    inputSchema: { task_id: taskIdSchema, view:viewSchema, section:z.enum(["completed","next","references"]).optional().describe("Page one exact stored section, including older history."),offset:z.number().int().min(0).max(128).default(0),limit:z.number().int().min(1).max(16).default(16) },
    annotations: { title: "Read task checkpoint", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id,view,section,offset,limit }) => {
    const value=await store.read(task_id);
    if(section)return jsonResult(sectionView(value,section,offset,limit));
    // Reuse the saved checkpoint receipt projection for status polling;
    // it retains current continuation, plan, goal, steering and human
    // evidence without implying that the omitted working context is known.
    if(view==="receipt")return jsonResult(checkpointView(value,"receipt"));
    const projected=projectView(value,view);
    if(view==="context"&&value&&typeof value==="object"&&(value as {status?:unknown}).status==="active"&&recoverySummary){
      try{
        const recovery=await recoverySummary(value);
        if(recovery&&projected&&typeof projected==="object"&&JSON.stringify(projected).length<90_000)
          return jsonResult({...projected,recovery});
      }catch{/* saved checkpoint remains readable if observations are unavailable */}
    }
    return jsonResult(projected);
  }, { capabilityDomain: "runtime" });

  registerRawTool("task_plan_update",{
    description:"Set the explicit live plan for an existing active Task Capsule. Use stable unique step IDs, at most one in-progress step and concise details. Send the complete ordered plan, with expected_revision and expected_plan_revision from task_read (0 if absent). Empty steps clears the plan without resetting its revision. This only changes display progress; it does not execute, advance or arm work, consume human input or replace the checkpoint.",
    inputSchema:{task_id:taskIdSchema,expected_revision:z.number().int().min(1),expected_plan_revision:z.number().int().min(0),
      steps:z.array(z.object({id:z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/u),title:z.string().min(1).max(120),status:z.enum(["pending","in_progress","done","blocked"]),detail:z.string().max(240).optional()}).strict()).max(16)},
    annotations:{title:"Update live task plan",readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
  },async({task_id,expected_revision,expected_plan_revision,steps})=>jsonResult(await store.updatePlan({taskId:task_id,expectedRevision:expected_revision,expectedPlanRevision:expected_plan_revision,steps})),{capabilityDomain:"runtime"});

  registerRawTool("task_human_step_request",{
    description:"Ask the human to perform a legitimate manual action for an active exact Task Capsule. Explain why it is necessary; optionally include a human-readable command with explicit accessible project and relative cwd. No execution occurs. Never use this to route a refused action, evade a security restriction, request secrets or bypass user consent. Continue any independent work while the request is open. Read task_read to see the human's resolution.",
    inputSchema:{task_id:taskIdSchema,expected_revision:z.number().int().min(1),purpose:z.string().min(1).max(160),instructions:z.string().min(1).max(2048),
      command:z.string().min(1).max(4096).optional(),project:z.string().min(1).max(100).optional(),cwd:z.string().min(1).max(1024).optional()},
    annotations:{title:"Request a human step",readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
  },async input=>jsonResult(projectView(await requestHumanStep(input),"context")),{capabilityDomain:"runtime"});


  registerRawTool("task_goal_report",{
    description:"Optionally record a goal outcome using the current task and goal revisions. Met ends goal automation. Blocked or uncertain pauses it.",
    inputSchema:{task_id:taskIdSchema,expected_revision:z.number().int().min(1),expected_goal_revision:z.number().int().min(1),decision:z.enum(["continue","met","blocked","uncertain"]),next:z.string().max(800).default("")},
    annotations:{title:"Report goal progress",readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
  },async input=>jsonResult(projectView(await store.reportGoal({taskId:input.task_id,expectedRevision:input.expected_revision,expectedGoalRevision:input.expected_goal_revision,decision:input.decision,next:input.next}),"context")),{capabilityDomain:"runtime"});

  registerRawTool("task_worker_request",{
    description:"Propose an independent advisory worker for an active bound root task. Does not launch or grant authority. Start it from Tasks or, when the caller owns its exact native root conversation, via runtime_call operation task_worker_control. Reuse request_id for a repeated proposal. Never use another worker to evade a refusal, provider limit, or perform concurrent local writes.",
    inputSchema:{parent_task_id:taskIdSchema,expected_revision:z.number().int().min(1),request_id:z.string().regex(/^[a-z0-9-]{8,64}$/u),title:z.string().min(1).max(160),brief:z.string().min(1).max(2400),model_choice:z.string().min(1).max(80).optional(),effort_level:z.number().int().min(0).max(12).optional()},
    annotations:{title:"Propose a worker",readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
  },async input=>jsonResult(projectView(await store.requestWorker({parentTaskId:input.parent_task_id,expectedRevision:input.expected_revision,requestId:input.request_id,title:input.title,brief:input.brief,modelChoice:input.model_choice,effortLevel:input.effort_level}),"context")),{capabilityDomain:"runtime"});
  registerRawTool("task_worker_control",{
    description:"Start, message or sleep a saved native worker belonging to the calling root task. Requires exact provider request-to-native-conversation ownership; a task ID alone is not authorization. Use runtime_call operation task_workers for current revisions; a newly proposed worker has admission revision 0 if absent. Send only when the worker is idle; never repeat an ambiguous send.",
    inputSchema:{task_id:taskIdSchema,expected_revision:z.number().int().min(1),expected_admission_revision:z.number().int().min(0),expected_worker_revision:z.number().int().min(1),action:z.enum(["start","send","sleep"]),text:z.string().min(1).max(4000).optional()},
    annotations:{title:"Control native worker",readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
  },async input=>jsonResult(await controlWorker(input)),{capabilityDomain:"runtime"});
  registerRawTool("task_worker_result",{
    description:"Read the latest completed reply from the exact native worker in the calling root task family. Returns waiting until its latest turn is complete; never reads other chats or sends a message.",
    inputSchema:{task_id:taskIdSchema,expected_revision:z.number().int().min(1),expected_worker_revision:z.number().int().min(1)},
    annotations:{title:"Read native worker result",readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  },async input=>jsonResult(await readWorkerResult(input)),{capabilityDomain:"runtime"});
  registerRawTool("task_workers",{
    description:"Read retained worker proposals, and status for a specified root task. A task ID is not proof of caller identity or permission to execute a worker.",
    inputSchema:{parent_task_id:taskIdSchema,offset:z.number().int().min(0).max(100).default(0),limit:z.number().int().min(1).max(8).default(8)},
    annotations:{title:"Read worker status",readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  },async({parent_task_id,offset,limit})=>{
    const workers=await store.listWorkers(parent_task_id);
    const rows=Array.isArray(workers)?workers:[];
    return jsonResult({totalCount:rows.length,nextOffset:offset+limit<rows.length?offset+limit:null,workers:rows.slice(offset,offset+limit).map(w=>({taskId:w.taskId,title:w.title,status:w.status,checkpointRevision:w.checkpointRevision,worker:w.worker,admission:w.admission??null,chatBound:Boolean(w.chatBinding)}))});
  },{capabilityDomain:"runtime"});

  const taskListSummary=(value:Record<string,unknown>)=>{
    const object=(key:string)=>value[key]&&typeof value[key]==="object"&&!Array.isArray(value[key])?value[key] as Record<string,unknown>:null;
    const status=(key:string)=>object(key)?.status??null;
    const worker=object("worker"),admission=object("admission"),schedule=object("schedule");
    return {taskId:value.taskId,title:value.title,status:value.status,checkpointRevision:value.checkpointRevision,updatedAt:value.updatedAt,
      ...(worker?{worker:{parentTaskId:worker.parentTaskId,revision:worker.revision}}:{}),chatBound:Boolean(value.chatBinding),
      continuationStatus:status("continuation"),freshResumeStatus:status("freshResume"),goalStatus:status("goal"),
      admissionStatus:status("admission"),...(admission?{admissionRevision:admission.revision,
        bridgeStatus:(admission.bridge as {status?:unknown}|undefined)?.status??null,
        lastUncertainBridgeStatus:(admission.lastUncertainBridge as {status?:unknown}|undefined)?.status??null}:{}),
      ...(schedule?{schedule:{enabled:schedule.enabled,paused:schedule.paused===true,nextDueAt:schedule.nextDueAt,
        lastOccurrenceStatus:(schedule.last as {status?:unknown}|undefined)?.status??null}}:{}),
      humanStepStatus:status("humanStep"),hasHumanInput:Boolean(value.humanInput)};
  };
  registerRawTool("task_list", {
    description: "List recent local Task Capsules, newest first. Prefer view:summary for task ID, title, status, revisions and control-state indicators without every checkpoint's objective, history, plan, human input or worker brief. Select the exact task_id and call task_read(view:context) to resume, receipt to inspect full control state. Full preserves the legacy list of complete tasks. This is not the shared Brain task inventory.",
    inputSchema: { status: z.enum(["active", "completed", "cancelled"]).optional(), limit: z.number().int().min(1).max(100).default(50),
      view:z.enum(["full","summary"]).default("full").describe("Summary is a bounded identity/status directory, not resume or admission evidence. Full retains the original array of task objects.") },
    annotations: { title: "List local Task Capsules", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({status,limit,view}) => {
    const tasks=await store.list({...(status?{status}:{}),limit});
    if(view!=="summary")return jsonResult(tasks);
    if(!Array.isArray(tasks))throw new Error("Task list unavailable.");
    return jsonResult({view:"summary",count:tasks.length,limit,limitReached:tasks.length===limit,
      ...(status?{status}:{}),tasks:tasks.map(taskListSummary),
      note:"Newest first; a reached limit may omit older tasks. Read the exact task_id before resuming or changing control state. Summary does not establish ownership or permission."});
  }, { capabilityDomain: "runtime" });

  registerRawTool("task_finish", {
    description: "Mark a Task Capsule completed and cancel any pending Auto Continue arm. Returns a compact terminal receipt; use view=full or task_read for preserved history.",
    inputSchema: { task_id: taskIdSchema, view:terminalViewSchema },
    annotations: { title: "Finish task", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id,view }) => jsonResult(terminalView(await store.finish(task_id),view)), { capabilityDomain: "runtime" });

  registerRawTool("task_cancel", {
    description: "Cancel an active Task Capsule and cancel any pending Auto Continue arm. Returns a compact terminal receipt; full history is preserved.",
    inputSchema: { task_id: taskIdSchema, view:terminalViewSchema },
    annotations: { title: "Cancel task", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id,view }) => jsonResult(terminalView(await store.cancel(task_id),view)), { capabilityDomain: "runtime" });

  registerRawTool("task_rebind_chat", {
    description: "Explicitly rebind an active task to the current verified generating ChatGPT conversation in its original context. If the human opened the SAME conversation in native Assistant or Your Browser, explicitly pass chat_context to transfer between those two contexts. Agent Browser remains isolated. Does not silently transfer task_checkpoint bindings, select arbitrary tab URLs or send a message. Cancels any pending Auto Continue arm, increments the checkpoint revision and refuses in-flight delivery or Fresh Chat Resume. Then use continuation_arm normally.",
    inputSchema: {task_id: taskIdSchema, chat_context: z.enum(["agent", "user", "native"]).optional().describe("Explicit destination context; a native/Your Browser transfer requires the identical verified conversation.")},
    annotations: { title: "Rebind task to current chat", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({task_id,chat_context}) => jsonResult(await autoContinueController.rebindCurrent(task_id,chat_context)), { capabilityDomain: "runtime" });

  registerRawTool("continuation_arm", {
    description: "Arm one bounded next-turn Auto Continue for an active Task Capsule. Use chat_context native when working inside Equinox Local Assistant, user for personal Chrome, agent for Agent Browser. A saved binding must match; if the human moved the same conversation, explicitly rebind first. Without a saved binding or explicit context, resolve the existing pinned/current generating target. Every automatic hop must be armed again.",
    inputSchema: { task_id: taskIdSchema, ttl_minutes: z.number().int().min(1).max(60).default(15), chat_context: z.enum(["agent","user","native"]).optional().describe("Explicit conversation context; does not silently transfer an existing task binding.") },
    annotations: { title: "Arm Auto Continue", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ task_id, ttl_minutes, chat_context }) => jsonResult(continuationFirst(await autoContinueController.armBound({ taskId: task_id, ttlMinutes: ttl_minutes, ...(chat_context ? {preferredContext:chat_context} : {}) }))), { capabilityDomain: "runtime" });

  registerRawTool("continuation_cancel", {
    description: "Cancel the pending Auto Continue arm for a Task Capsule without cancelling the task.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Cancel Auto Continue", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await autoContinueController.cancel(task_id, "agent_cancelled")), { capabilityDomain: "runtime" });


  registerRawTool("task_resume_fresh", {
    description: "Prepare one guarded Fresh Chat Resume for an active Task Capsule. The current ChatGPT task conversation is resolved with the same current/pinned target semantics as Auto Continue; after the current assistant turn finishes, Equinox opens one fresh chat in the same ChatGPT project scope when present and submits a deterministic Task Capsule handoff.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Resume task in fresh chat", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await freshChatResumeController.prepare({ taskId: task_id })), { capabilityDomain: "runtime" });

  registerRawTool("task_resume_cancel", {
    description: "Cancel a prepared Fresh Chat Resume before browser mutation. If mutation has already been reserved, the transition becomes ambiguous instead of being retried.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Cancel fresh chat resume", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await freshChatResumeController.cancel(task_id, "agent_cancelled")), { capabilityDomain: "runtime" });

  registerRawTool("task_resume_abandon", {
    description: "Explicitly abandon a cancelled or ambiguous Fresh Chat Resume recovery state so the Task Capsule can move forward. This never retries browser mutation and cannot abandon a confirmed or actively creating transition.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Abandon fresh chat recovery", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await freshChatResumeController.abandon(task_id, "agent_abandoned")), { capabilityDomain: "runtime" });
}
