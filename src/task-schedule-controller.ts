import type {createTaskCapsuleStore} from "./task-capsule-store.js";
type Store=ReturnType<typeof createTaskCapsuleStore>;
type Task=Awaited<ReturnType<Store["read"]>>;
type Notice=NonNullable<Awaited<ReturnType<Store["claimScheduleNotice"]>>>;
type Options={
  store:Store;
  isPaused:()=>boolean;
  withTaskLock:<T>(taskId:string,action:()=>Promise<T>)=>Promise<T>;
  arm:(taskId:string,revision:number,occurrenceId:string)=>Promise<unknown>;
  notify:(notice:Notice)=>Promise<unknown>;
  pollMs?:number;
  now?:()=>number;
};
export function createTaskScheduleController({store,isPaused,withTaskLock,arm,notify,pollMs=10000,now=Date.now}:Options){
  let stopped=true,timer:ReturnType<typeof setInterval>|undefined;
  let running:Promise<void>|undefined;
  let cursor=0;
  async function advance(taskId:string){
    let notice:Notice|null=null;
    await withTaskLock(taskId,async()=>{
      if(stopped)return;
      let task:Task=await store.read(taskId);
      let s=task.schedule;
      if(!s)return;
      if(s.last?.settledAt&&!s.last.noticeAt){
        notice=await store.claimScheduleNotice(taskId,s.last.id);
        task=await store.read(taskId);s=task.schedule;
      }
      if(!s?.enabled||isPaused()||task.status!=="active")return;
      if(!s.last||!["queued","reserved"].includes(s.last.status)){
        if(!s.nextDueAt||Date.parse(s.nextDueAt)>now())return;
        const result=await store.queueScheduledOccurrence({taskId,expectedRevision:task.checkpointRevision,expectedScheduleRevision:s.revision});
        task=result.task;s=task.schedule;
      }
      // A previously armed occurrence is owned exclusively by its existing
      // continuation. Never arm again, even after timeout or runtime restart.
      if(stopped||isPaused()||!s?.enabled||s.last?.status!=="queued"||s.last.armId||task.humanInput||task.humanStep?.status==="open"||task.reviewer?.status==="running"||task.admission?.status==="sleeping"||task.continuation?.status==="armed"||task.continuation?.status==="delivering")return;
      await arm(taskId,task.checkpointRevision,s.last.id);
    }).catch(()=>{/* Busy, missing exact browser, paused or stale. Reevaluate durable state next tick. */});
    // Claim before emitting. A crash may omit a notification but cannot replay
    // it or the model delivery. Neither notification includes instruction text.
    if(notice)await notify(notice).catch(()=>{});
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
