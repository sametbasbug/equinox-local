import { randomUUID } from "node:crypto";
import type { AssistantAttachmentAdmission,AssistantAttachmentFile,AssistantAttachmentHandoffReceipt } from "./assistant-attachment-handoff.js";
import type { AssistantProviderReceipt } from "./assistant-provider-adapter.js";

export type AssistantAttachmentPresentation={
  token:string;route:string;state:"pending"|"ready"|"uncertain"|"sent"|"removed";files:AssistantAttachmentFile[];
};
export type AssistantAttachmentReceipt={
  outcome:"confirmed"|"cancelled"|"refused"|"uncertain";reason?:string;attachment?:AssistantAttachmentPresentation;menuClosed?:true;
};
type Compatible=()=>boolean;
type Adapter={
  prepareAttachment(tabId:string,route:string,menuToken:string,id:string,stillSelected:Compatible):Promise<AssistantAttachmentAdmission|null>;
  checkAttachmentAdmission(expected:AssistantAttachmentAdmission,stillSelected:Compatible):Promise<boolean>;
  confirmAttachment(expected:AssistantAttachmentAdmission,files:readonly AssistantAttachmentFile[],stillSelected:Compatible):Promise<boolean>;
  cancelAttachment(expected:AssistantAttachmentAdmission,stillSelected:Compatible):boolean;
  removeOwnedAttachment(expected:AssistantAttachmentAdmission,name:string,stillSelected:Compatible):Promise<AssistantProviderReceipt>;
  sendOwnedAttachment(expected:AssistantAttachmentAdmission,text:string,stillSelected:Compatible):Promise<AssistantProviderReceipt>;
};
type Transport={
  pick(expected:AssistantAttachmentAdmission):Promise<AssistantAttachmentHandoffReceipt>;
  releaseAfterProviderSettled(lease:string):Promise<boolean>;
  dispose():void;
};
type Record={presentation:AssistantAttachmentPresentation;admission:AssistantAttachmentAdmission;transport:Transport;lease?:string;cleanupPending?:boolean};
const refuse=(reason:string):AssistantAttachmentReceipt=>({outcome:"refused",reason});

// Tab-local main-process coordinator. Never exposes the file-system lease,
// provider document nonce, native path or physical control identity to UI.
export function createAssistantAttachmentSession(options:{
  tabId:string;adapter:Adapter;currentRoute:()=>string|null;
  createTransport:(check:(expected:AssistantAttachmentAdmission)=>Promise<boolean>)=>Transport;
}){
  const {tabId,adapter,currentRoute,createTransport}=options;
  let record:Record|null=null,busy=false,disposed=false,cleanupBlocked=false;
  let acknowledged:{route:string;token:string}|null=null;
  const presentation=()=>record?{...record.presentation,files:record.presentation.files.map(file=>({...file}))}:undefined;
  const result=(outcome:AssistantAttachmentReceipt["outcome"],reason?:string):AssistantAttachmentReceipt=>{
    const attachment=presentation();return{outcome,...(reason?{reason}:{}),...(attachment?{attachment}:{})};
  };
  const compatible=(stillSelected:Compatible)=>!disposed&&stillSelected();
  function uncertain(reason:string):AssistantAttachmentReceipt{
    if(record)record.presentation.state="uncertain";
    return result("uncertain",reason);
  }
  async function finish(current:Record,state:"sent"|"removed"){
    current.presentation.state=state;current.presentation.files=[];
    current.presentation.route=currentRoute()??current.presentation.route;
    let clean=false;
    try{clean=Boolean(current.lease&&await current.transport.releaseAfterProviderSettled(current.lease));}catch{/* Retain exact private copy for destruction/recovery. */}
    if(!clean){cleanupBlocked=true;current.cleanupPending=true;}
    return result("confirmed",clean?undefined:"attachment-cleanup-pending");
  }
  async function pick(route:string,token:string,id:string,stillSelected:Compatible):Promise<AssistantAttachmentReceipt>{
    if(record||busy||cleanupBlocked||!compatible(stillSelected)||currentRoute()!==route)return refuse("attachment-unavailable");
    busy=true;let menuClosed=false;acknowledged=null;
    const pickedResult=(receipt:AssistantAttachmentReceipt):AssistantAttachmentReceipt=>({...receipt,...(menuClosed?{menuClosed:true as const}:{})});
    try{
      const admission=await adapter.prepareAttachment(tabId,route,token,id,()=>compatible(stillSelected));
      if(!admission)return refuse("attachment-admission");
      menuClosed=true;
      if(!compatible(stillSelected)||currentRoute()!==route){
        adapter.cancelAttachment(admission,stillSelected);return pickedResult(refuse("attachment-stale"));
      }
      let transport:Transport;
      try{transport=createTransport(expected=>adapter.checkAttachmentAdmission(expected,()=>compatible(stillSelected)));}
      catch{adapter.cancelAttachment(admission,stillSelected);return pickedResult(refuse("attachment-unavailable"));}
      const current:Record={admission,transport,presentation:{token:randomUUID(),route,state:"pending",files:[]}};
      record=current;
      let picked:AssistantAttachmentHandoffReceipt;
      try{picked=await transport.pick(admission);}catch{return pickedResult(uncertain("attachment-handoff-unknown"));}
      if(picked.outcome==="cancelled"||picked.outcome==="refused"){
        adapter.cancelAttachment(admission,stillSelected);transport.dispose();record=null;
        return pickedResult(picked.outcome==="cancelled"?{outcome:"cancelled"}:refuse(picked.reason));
      }
      current.lease=picked.lease;current.presentation.files=picked.files.map(file=>({...file}));
      if(!compatible(stillSelected)||currentRoute()!==route)return pickedResult(uncertain("attachment-stale"));
      // An uncertain transport may in fact have dispatched once. Resolve by
      // exact provider card proof only, never a second file-input mutation.
      const confirmed=await adapter.confirmAttachment(admission,picked.files,()=>compatible(stillSelected)).catch(()=>false);
      if(!confirmed||!compatible(stillSelected)||currentRoute()!==route)return pickedResult(uncertain("attachment-card-unconfirmed"));
      current.presentation.state="ready";
      return pickedResult(result("confirmed"));
    }catch{return pickedResult(record?uncertain("attachment-handoff-unknown"):refuse("attachment-admission"));}
    finally{busy=false;}
  }
  async function mutate(operation:"remove"|"send",route:string,token:string,value:string,stillSelected:Compatible):Promise<AssistantAttachmentReceipt>{
    const current=record;
    if(!current||busy||!compatible(stillSelected)||currentRoute()!==route||current.presentation.route!==route||
      current.presentation.token!==token||current.presentation.state!=="ready"||
      operation==="remove"&&!current.presentation.files.some(file=>file.name===value))return refuse("attachment-stale");
    busy=true;current.presentation.state="pending";
    try{
      const proof=operation==="remove"?
        await adapter.removeOwnedAttachment(current.admission,value,()=>compatible(stillSelected)):
        await adapter.sendOwnedAttachment(current.admission,value,()=>compatible(stillSelected));
      if(proof.outcome!=="confirmed")return uncertain(proof.reason??"attachment-action-unconfirmed");
      if(operation==="send")return await finish(current,"sent");
      current.presentation.files=current.presentation.files.filter(file=>file.name!==value);
      if(!current.presentation.files.length)return await finish(current,"removed");
      if(!compatible(stillSelected)||currentRoute()!==route)return uncertain("attachment-stale");
      current.presentation.token=randomUUID();current.presentation.state="ready";return result("confirmed");
    }catch{return uncertain("attachment-action-unconfirmed");}
    finally{busy=false;}
  }
  return{
    canPick:()=>!record&&!busy&&!disposed&&!cleanupBlocked,
    hasState:()=>Boolean(record)||busy,
    documentChanged(){if(record?.presentation.state==="ready")record.presentation.state="uncertain";},
    observe(){
      if(record?.presentation.state==="ready"&&currentRoute()!==record.presentation.route)record.presentation.state="uncertain";
      return presentation();
    },
    pick,
    remove:(route:string,token:string,name:string,stillSelected:Compatible)=>mutate("remove",route,token,name,stillSelected),
    send:(route:string,token:string,text:string,stillSelected:Compatible)=>mutate("send",route,token,text,stillSelected),
    acknowledge(route:string,token:string,stillSelected:Compatible):AssistantAttachmentReceipt{
      if(!record&&!busy&&compatible(stillSelected)&&currentRoute()===route&&acknowledged?.route===route&&acknowledged.token===token)return {outcome:"confirmed"};
      if(!record||busy||!compatible(stillSelected)||currentRoute()!==route||record.presentation.route!==route||
        record.presentation.token!==token||!["sent","removed"].includes(record.presentation.state))return refuse("attachment-stale");
      record.transport.dispose();record=null;acknowledged={route,token};return {outcome:"confirmed"};
    },
    dispose(){disposed=true;record?.transport.dispose();}
  };
}
export type AssistantAttachmentSession=ReturnType<typeof createAssistantAttachmentSession>;
