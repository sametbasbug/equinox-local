import {createHash} from "node:crypto";
import type {SteeringState} from "./task-steering.js";

export type ScheduleRepeat="once"|"daily"|"weekly";
export type MissedPolicy="skip"|"run-once";
type OccurrenceStatus="queued"|"reserved"|"sent"|"cancelled"|"ambiguous"|"skipped";
export type ScheduleOccurrence={id:string;dueAt:string;createdAt:string;status:OccurrenceStatus;steeringId?:string;armId?:string;settledAt?:string;noticeAt?:string};
export type TaskSchedule={id:string;revision:number;bindingHash:string;localStart:string;timeZone:string;repeat:ScheduleRepeat;missed:MissedPolicy;text:string;notifyTelegram?:boolean;enabled:boolean;nextDueAt:string|null;last?:ScheduleOccurrence};
export type ScheduleInput={localStart:string;timeZone:string;repeat:ScheduleRepeat;missed:MissedPolicy;text:string;notifyTelegram?:boolean};
const VALID_DATE=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u;
const isTime=(value:unknown):value is string=>typeof value==="string"&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const scheduleError=(message:string)=>new Error(message);
const digest=(value:string)=>createHash("sha256").update(value).digest("hex");
const day=86400000;
const validText=(value:unknown):value is string=>typeof value==="string"&&!!value.trim()&&value.length<=1200&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
function parseWall(value:string):number {
  if(!VALID_DATE.test(value))throw scheduleError("Choose a valid local date and time.");
  const ms=Date.parse(value+":00.000Z");
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,16)!==value||ms<Date.UTC(2020,0,1)||ms>Date.UTC(2100,0,1))throw scheduleError("Choose a local date between 2020 and 2099.");
  return ms;
}
function formatter(zone:string){
  if(typeof zone!=="string"||zone.length>100||!zone||!(/^[A-Za-z0-9_+/-]+$/u.test(zone)))throw scheduleError("Choose a valid IANA time zone.");
  try{return new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});}
  catch{throw scheduleError("Choose a valid IANA time zone.");}
}
function wallAt(ms:number,format:Intl.DateTimeFormat):number{
  const parts=Object.fromEntries(format.formatToParts(new Date(ms)).map(part=>[part.type,part.value]));
  return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute),Number(parts.second));
}
// Calendar recurrence is evaluated in the chosen zone, not a fixed 24-hour
// duration. Choose the earlier fold once; skip nonexistent local times.
function resolveWall(wall:number,format:Intl.DateTimeFormat):number|null{
  const offsets=new Set<number>();
  for(const hours of [-36,-12,0,12,36]){
    const candidate=wall+hours*3600000;
    offsets.add(wallAt(candidate,format)-candidate);
  }
  const matches=[...offsets].map(offset=>wall-offset).filter(candidate=>wallAt(candidate,format)===wall).sort((a,b)=>a-b);
  return matches[0]??null;
}
function firstAndFormat(input:ScheduleInput){
  if(!["once","daily","weekly"].includes(input.repeat)||!["skip","run-once"].includes(input.missed)||!validText(input.text)||(input.notifyTelegram!==undefined&&typeof input.notifyTelegram!=="boolean"))throw scheduleError("Invalid schedule recurrence or instruction.");
  const wall=parseWall(input.localStart),format=formatter(input.timeZone),first=resolveWall(wall,format);
  if(first===null)throw scheduleError("This local time does not exist in the selected time zone.");
  return {wall,format,first};
}
export function nextScheduledTime(input:ScheduleInput,after:number):string|null{
  const {wall,format,first}=firstAndFormat(input);
  if(first>after)return new Date(first).toISOString();
  if(input.repeat==="once")return null;
  const step=input.repeat==="daily"?day:7*day;
  const localNow=wallAt(Math.floor(after/1000)*1000,format);
  let n=Math.max(1,Math.floor((localNow-wall)/step));
  for(let i=0;i<8;i++,n++){
    const next=wall+n*step;
    if(next>Date.UTC(2100,0,1))return null;
    const utc=resolveWall(next,format);
    if(utc!==null&&utc>after)return new Date(utc).toISOString();
  }
  throw scheduleError("Could not resolve the next calendar occurrence.");
}
export function scheduleBindingHash(binding:unknown):string{
  if(!binding||typeof binding!=="object")return "";
  const b=binding as Record<string,unknown>;
  return digest(JSON.stringify([b.browserContext,b.browserInstanceId,b.tabId,b.conversationId,b.canonicalUrl]));
}
export function createTaskSchedule(input:ScheduleInput,id:string,bindingHash:string,revision:number):TaskSchedule{
  const {first}=firstAndFormat(input);
  return normalizeTaskSchedule({id,revision,bindingHash,localStart:input.localStart,timeZone:input.timeZone,repeat:input.repeat,missed:input.missed,text:input.text.trim(),notifyTelegram:input.notifyTelegram===true,enabled:true,nextDueAt:new Date(first).toISOString()})!;
}
export function normalizeTaskSchedule(value:unknown):TaskSchedule|undefined{
  if(value===undefined)return undefined;
  if(!value||typeof value!=="object"||Array.isArray(value))throw scheduleError("Stored schedule is invalid.");
  const s=value as TaskSchedule;
  if(typeof s.id!=="string"||!/^schedule-[a-f0-9-]{36}$/u.test(s.id)||!Number.isSafeInteger(s.revision)||s.revision<1||typeof s.bindingHash!=="string"||! /^[a-f0-9]{64}$/u.test(s.bindingHash)||typeof s.enabled!=="boolean"||(s.nextDueAt!==null&&!isTime(s.nextDueAt)))throw scheduleError("Stored schedule identity is invalid.");
  firstAndFormat(s);
  if(!s.enabled&&s.nextDueAt!==null)throw scheduleError("Disabled schedule cannot have a next occurrence.");
  if(s.last){
    const last=s.last;
    if(last.armId!==undefined&&!/^cont-[a-z0-9-]{6,80}$/u.test(last.armId)||last.noticeAt!==undefined&&(!isTime(last.noticeAt)||!last.settledAt))throw scheduleError("Stored occurrence receipt is invalid.");
    if(!/^[a-f0-9]{64}$/u.test(last.id)||!isTime(last.dueAt)||!isTime(last.createdAt)||!["queued","reserved","sent","cancelled","ambiguous","skipped"].includes(last.status)||
      (last.status==="skipped"?last.steeringId!==undefined:last.steeringId!=="steer-sched-"+last.id.slice(0,40))||
      (["queued","reserved"].includes(last.status)?last.settledAt!==undefined:!isTime(last.settledAt)))throw scheduleError("Stored occurrence is invalid.");
  }
  return {id:s.id,revision:s.revision,bindingHash:s.bindingHash,localStart:s.localStart,timeZone:s.timeZone,repeat:s.repeat,missed:s.missed,text:s.text,notifyTelegram:s.notifyTelegram===true,enabled:s.enabled,nextDueAt:s.nextDueAt,...(s.last?{last:{...s.last}}:{})};
}
export function schedulePending(s:TaskSchedule|undefined):boolean{return Boolean(s?.last&&["queued","reserved"].includes(s.last.status));}
export function disableSchedule(s:TaskSchedule):TaskSchedule{
  return s.enabled||s.nextDueAt!==null?{...s,enabled:false,nextDueAt:null,revision:s.revision+1}:s;
}
export function reconcileSchedule(s:TaskSchedule,steering:SteeringState|undefined,now:number):TaskSchedule{
  if(!schedulePending(s))return s;
  const last=s.last!,item=steering?.items.find(row=>row.id===last.steeringId);
  const status=item?.status??"ambiguous";
  if(status===last.status)return s;
  const terminal=!["queued","reserved"].includes(status);
  const stopped=status==="ambiguous"||status==="cancelled"||terminal&&(s.repeat==="once"||s.nextDueAt===null);
  return {...s,revision:s.revision+1,...(stopped?{enabled:false,nextDueAt:null}:{}),last:{...last,status,...(terminal?{settledAt:item?.settledAt??new Date(now).toISOString()}: {})}};
}
export function prepareScheduleOccurrence(s:TaskSchedule,now:number,runNow=false):TaskSchedule|null{
  if(!s.enabled||schedulePending(s)||!runNow&&(!s.nextDueAt||Date.parse(s.nextDueAt)>now))return null;
  const dueAt=runNow?new Date(now).toISOString():s.nextDueAt!;
  const at=new Date(now).toISOString(),id=digest(JSON.stringify([s.id,dueAt,runNow?"manual":"scheduled",runNow?s.revision:0]));
  const skip=!runNow&&s.missed==="skip"&&now-Date.parse(dueAt)>5*60000;
  const next=s.repeat==="once"?null:runNow&&s.nextDueAt&&Date.parse(s.nextDueAt)>now?s.nextDueAt:nextScheduledTime(s,now);
  return {...s,revision:s.revision+1,nextDueAt:next,enabled:skip&&next===null?false:true,last:skip?{id,dueAt,createdAt:at,status:"skipped",settledAt:at}:{id,dueAt,createdAt:at,status:"queued",steeringId:"steer-sched-"+id.slice(0,40)}};
}
