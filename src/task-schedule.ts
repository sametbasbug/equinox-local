import {createHash} from "node:crypto";
import type {SteeringState} from "./task-steering.js";

export type ScheduleRepeat="once"|"hours"|"daily"|"weekdays"|"weekly";
export type MissedPolicy="skip"|"run-once";
type OccurrenceStatus="queued"|"reserved"|"sent"|"cancelled"|"ambiguous"|"skipped";
export type ScheduleOccurrence={id:string;dueAt:string;createdAt:string;status:OccurrenceStatus;steeringId?:string;armId?:string;settledAt?:string;manual?:true};
export type TaskSchedule={id:string;revision:number;bindingHash:string;localStart:string;timeZone:string;repeat:ScheduleRepeat;intervalHours?:number;missed:MissedPolicy;text:string;enabled:boolean;paused?:true;nextDueAt:string|null;last?:ScheduleOccurrence};
export type ScheduleInput=Pick<TaskSchedule,"localStart"|"repeat"|"intervalHours"|"missed"|"text">&Partial<Pick<TaskSchedule,"timeZone">>;
type ZonedScheduleInput=ScheduleInput&Pick<TaskSchedule,"timeZone">;
type ScheduleBinding={browserContext:string;browserInstanceId:string;tabId:number;conversationId:string;canonicalUrl:string};
const VALID_DATE=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u;
const isTime=(value:unknown):value is string=>typeof value==="string"&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const scheduleError=(message:string)=>new Error(message);
const digest=(value:string)=>createHash("sha256").update(value).digest("hex");
const day=86400000;
const hour=3600000;
const lastWall=Date.UTC(2100,0,1);
const onTimeMs=2*60000;
const validText=(value:unknown):value is string=>typeof value==="string"&&!!value.trim()&&value.length<=1200&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
function parseWall(value:string):number {
  if(!VALID_DATE.test(value))throw Object.assign(scheduleError("Choose a valid local date and time."),{statusCode:400});
  const ms=Date.parse(value+":00.000Z");
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,16)!==value||ms<Date.UTC(2020,0,1)||ms>lastWall)throw Object.assign(scheduleError("Choose a local date between 2020 and 2099."),{statusCode:400});
  return ms;
}
function formatter(zone:string){
  if(typeof zone!=="string"||zone.length>100||!(/^[A-Za-z][A-Za-z0-9_+/-]*$/u.test(zone)))throw Object.assign(scheduleError("Choose a valid IANA time zone."),{statusCode:400});
  try{return new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});}
  catch{throw Object.assign(scheduleError("Choose a valid IANA time zone."),{statusCode:400});}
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
function firstAndFormat(input:ZonedScheduleInput){
  if(!["once","hours","daily","weekdays","weekly"].includes(input.repeat)||!["skip","run-once"].includes(input.missed)||!validText(input.text))throw Object.assign(scheduleError("Invalid schedule recurrence or instruction."),{statusCode:400});
  if(input.repeat==="hours"&&(!Number.isInteger(input.intervalHours)||input.intervalHours!<1||input.intervalHours!>24))throw Object.assign(scheduleError("Choose an hourly interval between 1 and 24."),{statusCode:400});
  if(input.repeat!=="hours"&&input.intervalHours!==undefined)throw Object.assign(scheduleError("Only hourly schedules use an hourly interval."),{statusCode:400});
  const wall=parseWall(input.localStart),format=formatter(input.timeZone),first=resolveWall(wall,format);
  if(first===null)throw Object.assign(scheduleError("This local time does not exist in the selected time zone."),{statusCode:400});
  return {wall,format,first};
}
function calendarOccurrence(input:ZonedScheduleInput,at:number,direction:1|-1):number|null{
  const {wall,format,first}=firstAndFormat(input);
  const matches=(due:number)=>direction===1?due>at:due<=at;
  if(input.repeat==="once")return matches(first)?first:null;
  if(input.repeat==="hours"){
    const step=input.intervalHours!*hour;
    const index=Math.floor((at-first)/step)+(direction===1?1:0);
    return direction===1?first+Math.max(0,index)*step:index<0?null:first+index*step;
  }
  const step=input.repeat==="weekly"?7*day:day;
  const localNow=wallAt(Math.floor(at/1000)*1000,format);
  let index=Math.floor((Math.min(localNow,lastWall-1)-wall)/step);
  // During a clock fold, wall time may precede an already elapsed occurrence.
  index-=direction;
  if(direction===1)index=Math.max(0,index);
  else if(wall+index*step>lastWall)index--;
  for(let i=0;i<8;i++,index+=direction){
    const candidate=wall+index*step;
    if(index<0||candidate>lastWall)return null;
    const weekday=new Date(candidate).getUTCDay();
    if(input.repeat==="weekdays"&&(weekday===0||weekday===6))continue;
    const due=resolveWall(candidate,format);
    if(due!==null&&matches(due))return due;
  }
  throw scheduleError("Could not resolve the next calendar occurrence.");
}
export function nextScheduledTime(input:ZonedScheduleInput,after:number):string|null{
  const due=calendarOccurrence(input,after,1);
  return due===null?null:new Date(due).toISOString();
}
export function scheduleBindingHash(binding:ScheduleBinding|null):string{
  if(!binding)return "";
  // Browser instances are the existing exact profile boundary. A reconnect
  // with a different instance has no account proof in the current adapter.
  return digest(JSON.stringify([binding.browserContext,binding.browserInstanceId,binding.conversationId,binding.canonicalUrl.replace(/\/$/u,"")]));
}
export function migrateScheduleBinding(schedule:TaskSchedule,binding:ScheduleBinding|null):TaskSchedule{
  if(!binding)return schedule;
  const legacy=digest(JSON.stringify([binding.browserContext,binding.browserInstanceId,binding.tabId,binding.conversationId,binding.canonicalUrl]));
  return schedule.bindingHash===legacy?{...schedule,bindingHash:scheduleBindingHash(binding)}:schedule;
}
export function createTaskSchedule(input:ScheduleInput,id:string,bindingHash:string,revision:number):TaskSchedule{
  const timeZone=input.timeZone===undefined?Intl.DateTimeFormat().resolvedOptions().timeZone:input.timeZone;
  const {first}=firstAndFormat({...input,timeZone});
  return normalizeTaskSchedule({...input,id,revision,bindingHash,timeZone,text:input.text.trim(),enabled:true,nextDueAt:nextScheduledTime({...input,timeZone},first-1)})!;
}
export function normalizeTaskSchedule(value:unknown):TaskSchedule|undefined{
  if(value===undefined)return undefined;
  if(!value||typeof value!=="object"||Array.isArray(value))throw scheduleError("Stored schedule is invalid.");
  const s=value as TaskSchedule;
  if(typeof s.id!=="string"||!/^schedule-[a-f0-9-]{36}$/u.test(s.id)||!Number.isSafeInteger(s.revision)||s.revision<1||typeof s.bindingHash!=="string"||! /^[a-f0-9]{64}$/u.test(s.bindingHash)||typeof s.enabled!=="boolean"||(s.nextDueAt!==null&&!isTime(s.nextDueAt)))throw scheduleError("Stored schedule identity is invalid.");
  firstAndFormat(s);
  if((s.paused!==undefined&&(s.paused!==true||!s.enabled))||((!s.enabled||s.paused)&&s.nextDueAt!==null))throw scheduleError("Stored schedule pause state is invalid.");
  if(s.last){
    const last=s.last;
    if((last.armId!==undefined&&!/^cont-[a-z0-9-]{6,80}$/u.test(last.armId))||(last.manual!==undefined&&last.manual!==true))throw scheduleError("Stored occurrence receipt is invalid.");
    if(!/^[a-f0-9]{64}$/u.test(last.id)||!isTime(last.dueAt)||!isTime(last.createdAt)||!["queued","reserved","sent","cancelled","ambiguous","skipped"].includes(last.status)||
      (last.status==="skipped"?last.steeringId!==undefined:last.steeringId!=="steer-sched-"+last.id.slice(0,40))||
      (["queued","reserved"].includes(last.status)?last.settledAt!==undefined:!isTime(last.settledAt)))throw scheduleError("Stored occurrence is invalid.");
  }
  return {id:s.id,revision:s.revision,bindingHash:s.bindingHash,localStart:s.localStart,timeZone:s.timeZone,repeat:s.repeat,...(s.intervalHours===undefined?{}:{intervalHours:s.intervalHours}),missed:s.missed,text:s.text,enabled:s.enabled,...(s.paused?{paused:true}:{}),nextDueAt:s.nextDueAt,...(s.last?{last:{...s.last}}:{})};
}
export function schedulePending(s:TaskSchedule|undefined):boolean{return Boolean(s?.last&&["queued","reserved"].includes(s.last.status));}
export function scheduledArmCanRun(s:TaskSchedule):boolean{return s.enabled&&(!s.paused||s.last?.manual===true);}
export function disableSchedule(s:TaskSchedule):TaskSchedule{
  const {paused: _paused,...rest}=s;
  return s.enabled?{...rest,enabled:false,nextDueAt:null,revision:s.revision+1}:s;
}
export function setSchedulePaused(s:TaskSchedule,paused:boolean,now:number):TaskSchedule{
  if(!s.enabled||Boolean(s.paused)===paused)return s;
  if(paused)return {...s,paused:true,nextDueAt:null,revision:s.revision+1};
  const {paused: _paused,...rest}=s;
  const consumedOnce=s.repeat==="once"&&s.last&&!s.last.manual;
  const nextDueAt=consumedOnce?null:nextScheduledTime(s,now);
  return {...rest,enabled:nextDueAt!==null,nextDueAt,revision:s.revision+1};
}
export function reconcileSchedule(s:TaskSchedule,steering:SteeringState|undefined,now:number):TaskSchedule{
  if(!schedulePending(s))return s;
  const last=s.last!,item=steering?.items.find(row=>row.id===last.steeringId);
  const status=item?.status??"ambiguous";
  if(status===last.status)return s;
  const terminal=!["queued","reserved"].includes(status);
  const settled={...s,revision:s.revision+1,last:{...last,status,...(terminal?{settledAt:item?.settledAt??new Date(now).toISOString()}: {})}};
  return terminal&&!last.manual&&!s.paused&&s.nextDueAt===null?disableSchedule(settled):settled;
}
export function prepareScheduleOccurrence(s:TaskSchedule,now:number,runNow=false):TaskSchedule|null{
  if(!s.enabled||schedulePending(s)||!runNow&&(s.paused||!s.nextDueAt||Date.parse(s.nextDueAt)>now))return null;
  const due=runNow?now:Math.max(Date.parse(s.nextDueAt!),calendarOccurrence(s,now,-1)??-Infinity);
  const dueAt=new Date(due).toISOString();
  const at=new Date(now).toISOString(),id=digest(JSON.stringify([s.id,dueAt,runNow?"manual":"scheduled",runNow?s.revision:0]));
  const skip=!runNow&&s.missed==="skip"&&now-due>onTimeMs;
  const next=runNow?s.nextDueAt:nextScheduledTime(s,now);
  return {...s,revision:s.revision+1,nextDueAt:next,enabled:!skip||next!==null,last:skip?{id,dueAt,createdAt:at,status:"skipped",settledAt:at}:{id,dueAt,createdAt:at,status:"queued",steeringId:"steer-sched-"+id.slice(0,40),...(runNow?{manual:true}:{})}};
}
