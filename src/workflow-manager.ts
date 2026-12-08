import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { protectWindowsPrivateStatePath } from "./equinox-local-private-state.js";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";

type WorkflowStatus="queued"|"running"|"paused"|"completed"|"failed"|"cancelled";
type StepStatus="pending"|"running"|"completed"|"failed"|"cancelled";
type Step={id:string;kind:string;label:string;status:StepStatus;attempts:number;startedAt:string|null;completedAt:string|null;error:string|null;result:unknown;[key:string]:unknown};
type Workflow={schemaVersion:number;workflowId:string;recipeId:string;recipeLabel:string;label:string;projectId:string;projectName:string;projectRoot:string;status:WorkflowStatus;currentStepIndex:number;createdAt:string;startedAt:string|null;updatedAt:string;completedAt:string|null;interruptionCount:number;error:string|null;logTruncated:boolean;options:Record<string,unknown>;steps:Step[]};
type ArchiveEvent={component:string;type:string;severity:string;status:string;projectId:string;correlationId:string;message:string|null;details:Record<string,unknown>};
type ArchiveOptions={rootDir:string;now?:()=>number;maxLogBytes?:number;maxStateBytes?:number;onEvent?:(event:ArchiveEvent)=>unknown};
type LogOptions={workflowId:string;cursor?:number;maxBytes?:number;waitMs?:number};
type FilterOptions={state?:string;projectId?:string};
type CodedError={code?:string};

const WORKFLOW_SCHEMA_VERSION = 1;
const DEFAULT_MAX_LOG_BYTES = 16 * 1024 * 1024;
const DEFAULT_MAX_STATE_BYTES = 1024 * 1024;

const ACTIVE_STATES = new Set(["queued", "running"]);
const TERMINAL_STATES = new Set(["completed", "failed", "cancelled"]);
const VALID_STATES = new Set([
  "queued",
  "running",
  "paused",
  "completed",
  "failed",
  "cancelled",
]);
const VALID_STEP_STATES = new Set([
  "pending",
  "running",
  "completed",
  "failed",
  "cancelled",
]);

function iso(now:number):string {
  return new Date(now).toISOString();
}

function cleanError(error:unknown):string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > 4000 ? `${message.slice(0, 4000)}…` : message;
}

function cloneStep(step:Step) {
  return {
    id: step.id,
    kind: step.kind,
    label: step.label,
    status: step.status,
    attempts: step.attempts,
    startedAt: step.startedAt,
    completedAt: step.completedAt,
    error: step.error,
    result: step.result ?? null,
  };
}

function publicWorkflow(record:Workflow) {
  return {
    workflowId: record.workflowId,
    schemaVersion: record.schemaVersion,
    recipeId: record.recipeId,
    recipeLabel: record.recipeLabel,
    label: record.label,
    projectId: record.projectId,
    projectName: record.projectName,
    projectRoot: record.projectRoot,
    status: record.status,
    resumable: false,
    currentStepIndex: record.currentStepIndex,
    createdAt: record.createdAt,
    startedAt: record.startedAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
    interruptionCount: record.interruptionCount,
    error: record.error,
    options: { ...record.options },
    steps: record.steps.map(cloneStep),
  };
}

function validateStoredRecord(record:unknown):Workflow {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new Error("Workflow state bir JSON nesnesi olmalı.");
  }

  const typedRecord=record as Workflow;
  if (typedRecord.schemaVersion !== WORKFLOW_SCHEMA_VERSION) {
    throw new Error(`Desteklenmeyen workflow state sürümü: ${typedRecord.schemaVersion}`);
  }

  if (
    typeof typedRecord.workflowId !== "string" ||
    !/^wf-[a-z0-9-]{6,80}$/u.test(typedRecord.workflowId)
  ) {
    throw new Error("Workflow kimliği geçersiz.");
  }

  if (!VALID_STATES.has(typedRecord.status)) {
    throw new Error(`Workflow durumu geçersiz: ${typedRecord.status}`);
  }

  if (!Array.isArray(typedRecord.steps) || typedRecord.steps.length < 1 || typedRecord.steps.length > 64) {
    throw new Error("Workflow adım listesi geçersiz.");
  }

  for (const step of typedRecord.steps) {
    if (
      !step ||
      typeof step !== "object" ||
      typeof step.id !== "string" ||
      typeof step.kind !== "string" ||
      !VALID_STEP_STATES.has(step.status)
    ) {
      throw new Error("Workflow adım state kaydı geçersiz.");
    }
  }

  return typedRecord;
}

/** Historical workflow archive. No executor, queue, runner or resume path.
 * Keep exact old record identities for diagnosis, owned-child cleanup and
 * explicit terminal-record retention. Existing paused records stay intact. */
export function createWorkflowArchive({rootDir,now=Date.now,maxLogBytes=DEFAULT_MAX_LOG_BYTES,maxStateBytes=DEFAULT_MAX_STATE_BYTES,onEvent}:ArchiveOptions){
  if(typeof rootDir!=="string"||!path.isAbsolute(rootDir))throw new Error("Workflow archive root must be absolute.");
  const records=new Map<string,Workflow>();
  const loadErrors:Array<{file:string;error:string}>=[];
  let initialized=false;
  let loading:Promise<void>|null=null;
  const statePath=(id:string)=>path.join(rootDir,id+".json");
  const logPath=(id:string)=>path.join(rootDir,id+".log");
  const requireRecord=(id:string)=>{
    const record=records.get(id);
    if(!record)throw new Error(`Workflow bulunamadı: ${id}`);
    return record;
  };
  async function persistInterrupted(record:Workflow){
    const target=statePath(record.workflowId),temp=path.join(rootDir,`.workflow-${randomUUID()}.tmp`);
    const serialized=JSON.stringify(record,null,2)+"\n";
    if(Buffer.byteLength(serialized)>maxStateBytes)throw new Error("Workflow state exceeds its size limit.");
    try{
      const handle=await fs.open(temp,"wx",0o600);
      try{if(process.platform==="win32")await protectWindowsPrivateStatePath({target:temp,type:"file"});await handle.writeFile(serialized);await handle.sync();}finally{await handle.close();}
      await fs.rename(temp,target);
    }finally{await fs.rm(temp,{force:true}).catch(()=>{});}
  }
  async function load(){
    await fs.mkdir(rootDir,{recursive:true,mode:0o700});
    const folder=await fs.lstat(rootDir);
    if(!folder.isDirectory()||folder.isSymbolicLink())throw new Error("Workflow archive must be a normal directory.");
    for(const entry of await fs.readdir(rootDir,{withFileTypes:true})){
      if(!entry.isFile()||!/^wf-[a-z0-9-]{6,80}\.json$/u.test(entry.name))continue;
      try{
        const {data}=await readBoundedNormalFile(path.join(rootDir,entry.name),{maxBytes:maxStateBytes,encoding:"utf8",requireSingleLink:true,label:"Workflow state file"});
        const record=validateStoredRecord(JSON.parse(data));
        if(entry.name!==record.workflowId+".json")throw new Error("Workflow record identity does not match its filename.");
        if(ACTIVE_STATES.has(record.status)){
          record.status="paused";record.interruptionCount=Number(record.interruptionCount??0)+1;
          record.error="Historical workflow was interrupted; project workflow execution is retired.";
          record.completedAt=null;record.updatedAt=iso(now());
          for(const step of record.steps)if(step.status==="running"){
            step.status="pending";step.completedAt=null;step.error="Interrupted; historical execution is retired.";
          }
          await persistInterrupted(record);
          if(onEvent)void Promise.resolve(onEvent({component:"workflow",type:"workflow.interrupted",severity:"warn",status:"paused",projectId:record.projectId,correlationId:record.workflowId,message:record.error,details:{workflowId:record.workflowId,recipeId:record.recipeId,interruptionCount:record.interruptionCount}})).catch(()=>{});
        }
        records.set(record.workflowId,record);
      }catch(error){loadErrors.push({file:entry.name,error:cleanError(error)});}
    }
    initialized=true;
  }
  const initialize=()=>initialized?Promise.resolve():loading??=(load().finally(()=>{loading=null;}));
  const list=({state="all",projectId}:FilterOptions={})=>[...records.values()]
    .filter(record=>(!projectId||record.projectId===projectId)&&(state==="all"||record.status===state))
    .sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).map(publicWorkflow);
  async function readLogs({workflowId,cursor=0,maxBytes=80_000}:LogOptions){
    const record=requireRecord(workflowId);
    if(!Number.isSafeInteger(cursor)||cursor<0)throw new Error("Workflow log cursor is invalid.");
    if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>320_000)throw new Error("Workflow log read must be between 1 and 320000 bytes.");
    const {data}=await readBoundedNormalFile(logPath(workflowId),{maxBytes:maxLogBytes,minBytes:0,requireSingleLink:true,label:"Workflow log"})
      .catch(error=>((error as CodedError)?.code==="ENOENT"?{data:Buffer.alloc(0)}:Promise.reject(error)));
    const effectiveCursor=Math.min(cursor,data.length),nextCursor=Math.min(data.length,effectiveCursor+maxBytes);
    return {workflow:publicWorkflow(record),requestedCursor:cursor,effectiveCursor,nextCursor,hasMore:nextCursor<data.length,output:new TextDecoder("utf-8").decode(data.subarray(effectiveCursor,nextCursor))};
  }
  async function removeTerminalRecord(workflowId:string){
    const record=requireRecord(workflowId);
    if(!TERMINAL_STATES.has(record.status))throw new Error("Only terminal historical workflow records can be removed.");
    await fs.rm(logPath(workflowId),{force:true});
    await fs.rm(statePath(workflowId),{force:true});
    records.delete(workflowId);
    return publicWorkflow(record);
  }
  const summary=()=>({rootDir,initialized,total:records.size,active:0,paused:[...records.values()].filter(record=>record.status==="paused").length,loadErrors:[...loadErrors]});
  return Object.freeze({initialize,list,status:(id:string)=>publicWorkflow(requireRecord(id)),readLogs,removeTerminalRecord,summary});
}
