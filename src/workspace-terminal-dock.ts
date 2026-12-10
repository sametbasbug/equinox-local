import {sanitizeWorkflowOutput} from "./workflow-security.js";
import type {createProcessManager} from "./process-manager.js";
import type {createTerminalManager} from "./terminal-manager.js";

type ProcessManager=ReturnType<typeof createProcessManager>;
type TerminalManager=ReturnType<typeof createTerminalManager>;
type Kind="process"|"terminal";
type Selection={kind:Kind;id:string;createdAt:string};
type Row={
  kind:Kind;id:string;label:string;projectId:string;projectName:string;createdAt:string|null;startedAt:string|null;
  exitedAt:string|null;running:boolean;exitCode:number|null;baseCursor:number;cursor:number;droppedChars:number;cleanupVerified:boolean|null;
};
const OUTPUT_CHARS=12000;
function plain(value:string):string{
  return sanitizeWorkflowOutput(value)
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gu,"[REDACTED_PRIVATE_KEY]")
    .replace(/\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/gu,"[REDACTED_API_KEY]")
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}/gu,"[REDACTED_TELEGRAM_TOKEN]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,"");
}
const label=(value:unknown)=>plain(String(value??"")).replace(/\s+/gu," ").trim().slice(0,160);
export function createWorkspaceTerminalDock({processManager,terminalManager}:{processManager:ProcessManager;terminalManager:TerminalManager}){
  const rows=():Row[]=>[
    ...processManager.list().map(p=>({kind:"process" as const,id:p.processId,label:label(p.label),projectId:p.projectId,projectName:label(p.projectName),
      createdAt:p.createdAt,startedAt:p.startedAt,exitedAt:p.exitedAt,running:p.running,exitCode:p.exitCode,baseCursor:p.baseCursor,cursor:p.cursor,droppedChars:p.droppedChars,cleanupVerified:null})),
    ...terminalManager.list().map(p=>({kind:"terminal" as const,id:p.sessionId,label:label(p.label),projectId:p.projectId,projectName:label(p.projectName),
      createdAt:p.createdAt,startedAt:p.createdAt,exitedAt:p.exitedAt,running:p.running,exitCode:p.exitCode,baseCursor:p.baseCursor,cursor:p.cursor,droppedChars:p.droppedChars,cleanupVerified:p.cleanupVerified})),
  ].sort((a,b)=>Number(b.running)-Number(a.running)||String(b.createdAt??"").localeCompare(String(a.createdAt??"")));
  function get(input:Selection){
    const row=rows().find(row=>row.kind===input.kind&&row.id===input.id&&row.createdAt===input.createdAt);
    if(!row)throw new Error("The managed session is no longer available. Refresh the dock.");
    return row;
  }
  function list(){
    const all=rows();
    return {scope:"global",observedAt:new Date().toISOString(),sessions:all.slice(0,64),omitted:Math.max(0,all.length-64)};
  }
  async function read(input:Selection&{cursor?:number;fromStart?:boolean}){
    const before=get(input);
    const requested=input.cursor??(input.fromStart?before.baseCursor:Math.max(before.baseCursor,before.cursor-OUTPUT_CHARS));
    if(!Number.isSafeInteger(requested)||requested<0||requested>before.cursor)throw new Error("Managed output cursor is stale. Refresh the dock.");
    const initialSkipped=input.cursor===undefined?Math.max(0,requested-before.baseCursor):0;
    const result=input.kind==="process"
      ?await processManager.readLogs({processId:input.id,cursor:requested,maxChars:OUTPUT_CHARS,stripAnsiCodes:true,waitMs:0})
      :await terminalManager.read({sessionId:input.id,cursor:requested,maxChars:OUTPUT_CHARS,stripAnsiCodes:true,waitMs:0});
    const row=get(input);
    return {session:row,initialSkipped,requestedCursor:result.requestedCursor,effectiveCursor:result.effectiveCursor,cursorWasDropped:result.cursorWasDropped,nextCursor:result.nextCursor,hasMore:result.hasMore,output:plain(result.output)};
  }
  async function stop(input:Selection){
    const before=get(input);
    if(!before.running)return {session:before,confirmed:before.kind!=="terminal"||before.cleanupVerified===true};
    // Existing managers retain ownership, graceful-stop/escalation and
    // cleanup verification. No PID, arbitrary shell or input route.
    if(input.kind==="process")await processManager.stop({processId:input.id,force:false,remove:false});
    else await terminalManager.stop({sessionId:input.id,force:false,remove:false});
    const after=get(input);
    return {session:after,confirmed:!after.running&&(after.kind!=="terminal"||after.cleanupVerified===true)};
  }
  return Object.freeze({list,read,stop});
}
