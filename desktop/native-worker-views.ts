import type { createEmbeddedChat } from "./embedded-chat.js";
import { randomUUID } from "node:crypto";
import { exchangeNativeWorker } from "./control-client.js";
import { readNativeModelSelection, selectNativeWorkerModel } from "./native-worker-model.js";

type Binding={browserContext:string;browserInstanceId:string;tabId:number;conversationId:string;canonicalUrl:string};
type Command={id:string;taskId:string;method:"start"|"send"|"sleep"|"read";expiresAt:number;text?:string;binding?:Binding;modelChoice?:string;effortLevel?:number;title?:string;reviewer?:boolean};
type Receipt={id:string;outcome:"confirmed"|"not_started"|"ambiguous";binding?:Binding;result?:unknown;reason?:string};
const TASK=/^task-[a-z0-9-]{6,80}$/u;
const INSTANCE=/^native-[a-f0-9-]{36}$/u;
const ORIGIN="https://chatgpt.com";
const wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
async function within<T,U>(operation:Promise<T>,ms:number,fallback:U):Promise<T|U>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([operation,new Promise<U>(resolve=>{timer=setTimeout(()=>resolve(fallback),Math.max(0,ms));})]);}
  finally{if(timer)clearTimeout(timer);}
}
const validBinding=(value:Binding|undefined):value is Binding=>{
  if(!value||value.browserContext!=="native"||!INSTANCE.test(value.browserInstanceId)||!Number.isSafeInteger(value.tabId)||value.tabId<1||
    !/^[A-Za-z0-9-]{8,160}$/u.test(value.conversationId))return false;
  return value.canonicalUrl===ORIGIN+"/c/"+value.conversationId;
};
const equal=(a:Binding|null,b:Binding|undefined)=>Boolean(a&&b&&a.browserContext===b.browserContext&&a.browserInstanceId===b.browserInstanceId&&a.tabId===b.tabId&&a.conversationId===b.conversationId&&a.canonicalUrl===b.canonicalUrl);

type ChatView=ReturnType<typeof createEmbeddedChat>;
type TabHost={
  create:(taskId:string,binding?:Binding,title?:string,reviewer?:boolean)=>ChatView|null;
  remove:(taskId:string)=>void;
  select:(taskId:string)=>boolean;
};
/** Worker commands use the same Assistant tab host as ordinary chats. */
export function createNativeWorkerViews(host:TabHost){
  const controllerId="native-"+randomUUID();
  const views=new Map<string,{view:ChatView;continuity:ChatView["workerContinuity"];dispose:()=>void;loaded:Promise<boolean>;reviewer:boolean}>();
  const busy=new Set<string>(),receipts:Receipt[]=[];
  const closeAfterReceipt=new Map<string,string>();
  let stopped=false,timer:ReturnType<typeof setTimeout>|undefined;
  function create(taskId:string,binding?:Binding,title?:string,reviewer=false){
    if(stopped||views.size>=24||views.has(taskId))return null;
    const view=host.create(taskId,binding,title,reviewer);
    if(!view)return null;
    const contents=view.contents;
    const loaded=new Promise<boolean>(resolve=>{
      let providerReady=false;
      try{providerReady=new URL(contents.getURL()).origin===ORIGIN;}catch{}
      if(!contents.isLoadingMainFrame()&&providerReady){resolve(true);return;}
      // A provider DOM can be usable before every subresource finishes.
      // Keep the same one-shot owner and overall command deadline.
      const cleanup=()=>{contents.removeListener("dom-ready",done);contents.removeListener("did-finish-load",done);contents.removeListener("destroyed",gone);};
      const done=()=>{
        if(contents.isDestroyed())return gone();
        try{if(new URL(contents.getURL()).origin!==ORIGIN)return;}catch{return;}
        cleanup();resolve(true);
      };
      const gone=()=>{cleanup();resolve(false);};
      contents.on("dom-ready",done);contents.on("did-finish-load",done);contents.once("destroyed",gone);
    });
    const entry={view,continuity:view.workerContinuity,dispose:()=>{views.delete(taskId);host.remove(taskId);},loaded,reviewer};
    views.set(taskId,entry);
    return entry;
  }
  async function get(taskId:string,binding:Binding,expiresAt:number,reviewer=false){
    const existing=views.get(taskId);
    const entry=existing??create(taskId,binding,reviewer?"Reviewer":undefined,reviewer);
    if(entry&&entry.reviewer!==reviewer)return null;
    if(!entry)return null;
    while(Date.now()<expiresAt&&!stopped&&!entry.view.contents.isDestroyed()){
      if(equal(entry.continuity.currentTaskIdentity(),binding))return entry;
      await wait(200);
    }
    if(!existing)entry.dispose();
    return null;
  }
  async function run(command:Command):Promise<Receipt>{
    const refused={id:command.id,outcome:"not_started" as const},ambiguous={id:command.id,outcome:"ambiguous" as const};
    if(stopped||!TASK.test(command.taskId)||!Number.isSafeInteger(command.expiresAt)||Date.now()>=command.expiresAt||
      command.expiresAt>Date.now()+60_000||busy.has(command.taskId))return refused;
    busy.add(command.taskId);
    let entry:ReturnType<typeof create>|undefined|null,attempted=false;
    const hadView=views.has(command.taskId);
    try{
      if(command.method==="start"){
        if(views.has(command.taskId)||typeof command.text!=="string"||!command.text.trim()||command.text.length>4000)return refused;
        if(command.modelChoice!==undefined&&(typeof command.modelChoice!=="string"||!command.modelChoice.trim()||command.modelChoice.length>80)||
          command.effortLevel!==undefined&&(!command.modelChoice||!Number.isInteger(command.effortLevel)||command.effortLevel<0||command.effortLevel>12))return refused;
        entry=create(command.taskId,undefined,typeof command.title==="string"?command.title.slice(0,160):undefined,command.reviewer===true);
        if(!entry)return {...refused,reason:"view_unavailable"};
        // Use one command deadline, not an independent load timeout plus a
        // second short picker timeout. Keep time for the send and receipt.
        const pickerDeadline=command.expiresAt-20_000;
        const loadDeadline=pickerDeadline-(command.modelChoice?5000:0);
        if(!await within(entry.loaded,loadDeadline-Date.now(),false))
          return {...refused,reason:"view_load_timeout"};
        let verifyBeforeSubmit:(()=>Promise<boolean>)|undefined;
        if(command.modelChoice){
          if(pickerDeadline<=Date.now())return {...refused,reason:"model_not_confirmed:deadline"};
          const contents=entry.view.contents;
          // WebContents.executeJavaScript waits for the whole page to stop
          // loading. The provider DOM is already ready; evaluate the same
          // picker in its exact main frame instead. No debugger attachment,
          // new permissions, or provider API call is needed.
          const frame=contents.mainFrame;
          if(frame.isDestroyed()||frame.url!==ORIGIN+"/")return {...refused,reason:"model_not_confirmed:route"};
          // Leave time for the inner selector to close its own popup and return
          // the actual failure phase before the outer evaluation deadline.
          const selectionDeadline=pickerDeadline-1500;
          if(selectionDeadline<=Date.now())return {...refused,reason:"model_not_confirmed:deadline"};
          const ok=await within(frame.executeJavaScript("("+selectNativeWorkerModel.toString()+")("+JSON.stringify(command.modelChoice)+","+JSON.stringify(command.effortLevel??null)+","+selectionDeadline+",false,("+readNativeModelSelection.toString()+"))").catch(()=>"evaluation-failed"),pickerDeadline-Date.now(),"evaluation-timeout");
          if(ok!=="confirmed"||frame.isDestroyed()||frame.url!==ORIGIN+"/")return {...refused,reason:typeof ok==="string"&&["context","route","deadline","composer-not-ready","composer-not-empty","evaluation-failed","evaluation-timeout","picker","picker-trigger","picker-trigger-absent","picker-trigger-layout","picker-trigger-excluded","picker-trigger-ambiguous","picker-trigger-unproven","picker-trigger-changed","picker-context","picker-unmounted","picker-closed","catalog","choice","selection","effort","close"].includes(ok)?"model_not_confirmed:"+ok:"model_not_confirmed"};
          verifyBeforeSubmit=async()=>{
            const until=Math.min(command.expiresAt-4000,Date.now()+1500);
            if(until<=Date.now()||frame.isDestroyed()||frame.url!==ORIGIN+"/")return false;
            const proof=await within(frame.executeJavaScript("("+selectNativeWorkerModel.toString()+")("+JSON.stringify(command.modelChoice)+","+JSON.stringify(command.effortLevel??null)+","+until+",true,("+readNativeModelSelection.toString()+"))").catch(()=>null),until-Date.now(),null);
            return proof==="confirmed"&&!frame.isDestroyed()&&frame.url===ORIGIN+"/";
          };
        }
        attempted=true;
        const result=await entry.continuity.sendWorkerText(command.text,command.expiresAt,true,undefined,verifyBeforeSubmit);
        if(result.outcome==="not_started")attempted=false;
        // An ambiguous send is never repeated or silently discarded. The
        // owned view remains available to the human for inspection.
        if(result.outcome==="confirmed"&&result.binding)entry.view.pinWorkerConversation(result.binding.canonicalUrl);
        return {id:command.id,...result};
      }
      if(!validBinding(command.binding)||!["send","sleep","read"].includes(command.method))return refused;
      entry=await get(command.taskId,command.binding,Math.min(Date.now()+15_000,command.expiresAt-5_000),command.reviewer===true);
      if(!entry)return {...refused,reason:"binding_unavailable"};
      if(command.method==="read"){
        const result=await entry.continuity.readWorkerResult(command.binding.canonicalUrl,command.expiresAt);
        if(!result)return refused;
        return {id:command.id,outcome:"confirmed",binding:command.binding,result};
      }
      if(command.method==="sleep"){
        if(!await entry.continuity.workerIdle())return refused;
        entry.dispose();return {id:command.id,outcome:"confirmed"};
      }
      if(typeof command.text!=="string"||!command.text.trim()||command.text.length>4000)return refused;
      attempted=true;
      return {id:command.id,...await entry.continuity.sendWorkerText(command.text,command.expiresAt,false,command.binding.canonicalUrl)};
    }catch{return attempted?ambiguous:refused;}
    finally{
      busy.delete(command.taskId);
      if(command.method==="start"&&!attempted)entry?.dispose();
      if(command.method==="read"&&!hadView&&entry)closeAfterReceipt.set(command.id,command.taskId);
    }
  }
  function acknowledgeReceipt(receipt:Receipt){
    if(receipts[0]!==receipt)return;
    receipts.shift();
    const taskId=closeAfterReceipt.get(receipt.id);
    closeAfterReceipt.delete(receipt.id);
    if(taskId&&!busy.has(taskId))views.get(taskId)?.dispose();
  }
  async function tick(){
    if(stopped)return;
    const receipt=receipts[0];
    try{
      const result=await exchangeNativeWorker({controllerId,ownedTasks:[...views.keys()],...(receipt?{reply:receipt}:{})});
      if(receipt)acknowledgeReceipt(receipt);
      if(Array.isArray(result.retired))for(const id of result.retired)
        if(typeof id==="string"&&!busy.has(id))views.get(id)?.dispose();
      if(!stopped&&result.request){
        const command=result.request as Command;
        if(typeof command.id==="string"&&/^[a-f0-9-]{36}$/u.test(command.id)){
          void run(command).then(reply=>{if(!stopped)receipts.push(reply);});
        }
      }
    }catch(error){
      // Explicit permanent schema rejection is not a transport outage. The
      // server has refused the malformed receipt; later receipts must proceed.
      if(receipt&&(error as {code?:string})?.code==="WORKER_RECEIPT_INVALID"){
        console.warn("Equinox worker receipt permanently rejected; later receipts will continue.");
        acknowledgeReceipt(receipt);
      }
      // Transient/uncertain transport failures retain the receipt, never the command.
    }
    finally{if(!stopped)timer=setTimeout(()=>void tick(),650);}
  }
  void tick();
  return {
    close(taskId:string){if(busy.has(taskId))return false;const entry=views.get(taskId);if(!entry)return false;entry.dispose();return true;},
    async show(taskId:string,binding:Binding,reviewer=false){
      if(stopped||busy.has(taskId)||!TASK.test(taskId)||!validBinding(binding))return false;
      const entry=await get(taskId,binding,Date.now()+15_000,reviewer);
      if(!entry)return false;
      return host.select(taskId);
    },
    dispose(){stopped=true;clearTimeout(timer);for(const entry of views.values())entry.dispose();receipts.length=0;closeAfterReceipt.clear();},
  };
}
