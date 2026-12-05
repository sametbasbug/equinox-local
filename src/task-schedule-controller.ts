import type {createTaskCapsuleStore} from "./task-capsule-store.js";
import {scheduledArmCanRun,schedulePending} from "./task-schedule.js";
type Store=ReturnType<typeof createTaskCapsuleStore>;
type Task=Awaited<ReturnType<Store["read"]>>;
type Options={
  store:Store;
  isPaused:()=>boolean;
  withTaskLock:<T>(taskId:string,action:()=>Promise<T>)=>Promise<T>;
  arm:(taskId:string,revision:number,occurrenceId:string)=>Promise<unknown>;
  pollMs?:number;
  now?:()=>number;
};
export function createTaskScheduleController({store,isPaused,withTaskLock,arm,pollMs=10000,now=Date.now}:Options){
  let stopped=true,timer:ReturnType<typeof setInterval>|undefined;
  let running:Promise<void>|undefined;
  let cursor=0;
  async function advance(taskId:string){
    await withTaskLock(taskId,async()=>{
      if(stopped)return;
      let task:Task=await store.read(taskId);
      let s=task.schedule;
      if(!s?.enabled||isPaused()||task.status!=="active")return;
      if(!schedulePending(s)){
        if(s.paused||!s.nextDueAt||Date.parse(s.nextDueAt)>now())return;
        const result=await store.queueScheduledOccurrence({taskId,expectedRevision:task.checkpointRevision,expectedScheduleRevision:s.revision});
        task=result.task;s=task.schedule;
      }
      // Only the store may release an arm with proof that no send started.
      if(stopped||isPaused()||!s||!scheduledArmCanRun(s)||s.last?.status!=="queued"||s.last.armId||task.humanInput||task.humanStep?.status==="open"||task.admission?.status==="sleeping"||task.continuation?.status==="armed"||task.continuation?.status==="delivering")return;
      await arm(taskId,task.checkpointRevision,s.last.id);
    }).catch(()=>{/* Busy, missing exact browser, paused or stale. Reevaluate durable state next tick. */});
  }
  async function sweep(){
    const tasks=await store.scheduledTasks();
    if(!tasks.length)return;
    const count=Math.min(tasks.length,8);
    for(let i=0;i<count&&!stopped;i++)await advance(tasks[(cursor+i)%tasks.length]!.taskId);
    cursor=(cursor+count)%tasks.length;
  }
  function tick(){
    if(stopped||running)return running??Promise.resolve();
    running=sweep().catch(()=>{}).finally(()=>{running=undefined;});
    return running;
  }
  function start(){
    if(!stopped)return;
    stopped=false;timer=setInterval(()=>void tick(),pollMs);timer.unref?.();
    void tick();
  }
  async function shutdown(){
    stopped=true;if(timer)clearInterval(timer);timer=undefined;await running;
  }
  return Object.freeze({start,shutdown,tick});
}
