// Human-owned instructions share the existing guarded continuation delivery.
// No additional browser sender, automatic replay, or model-callable writer.
export type SteeringStatus="queued"|"reserved"|"sent"|"cancelled"|"ambiguous";
export type SteeringItem={id:string;text:string;status:SteeringStatus;queuedAt:string;reservationId?:string;settledAt?:string;acknowledgedAt?:string};
export type SteeringState={revision:number;items:SteeringItem[]};
const STATUSES=new Set(["queued","reserved","sent","cancelled","ambiguous"]);
const MAX_PENDING_CHARS=1400;
const MAX_ITEMS=16;
export function steeringPending(value:SteeringState|undefined):boolean {
  return Boolean(value?.items.some(item=>item.status==="queued"));
}
export function steeringUncertain(value:SteeringState|undefined):boolean {
  return Boolean(value?.items.some(item=>item.status==="ambiguous"&&!item.acknowledgedAt));
}
export function steeringBlocked(value:SteeringState|undefined):boolean {
  return Boolean(value?.items.some(item=>item.status==="queued"||item.status==="reserved"||(item.status==="ambiguous"&&!item.acknowledgedAt)));
}
export function cloneSteering(value:SteeringState):SteeringState{
  return {revision:value.revision,items:value.items.map(item=>({...item}))};
}
function validTime(value:unknown):value is string{return typeof value==="string"&&Number.isFinite(Date.parse(value));}
function validText(value:unknown):value is string{return typeof value==="string"&&value.trim().length>0&&value.length<=1200&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);}
function pendingChars(items:SteeringItem[]){return items.filter(i=>i.status==="queued"||i.status==="reserved").reduce((n,i)=>n+i.text.length,0);}
export function normalizeSteering(value:unknown,continuation?:{status:string;continuationId:string}|null):SteeringState|undefined {
  if(value===undefined)return undefined;
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Stored steering queue is invalid.");
  const state=value as SteeringState;
  if(!Number.isSafeInteger(state.revision)||state.revision<1||!Array.isArray(state.items)||state.items.length>MAX_ITEMS)throw new Error("Stored steering revision or size is invalid.");
  const ids=new Set<string>();
  const items=state.items.map(item=>{
    if(!item||typeof item!=="object"||!/^steer-[a-z0-9-]{6,80}$/u.test(item.id)||ids.has(item.id)||
       !validText(item.text)||!STATUSES.has(item.status)||!validTime(item.queuedAt))throw new Error("Stored steering item is invalid.");
    ids.add(item.id);
    if(item.reservationId!==undefined&&!/^cont-[a-z0-9-]{6,80}$/u.test(item.reservationId))throw new Error("Stored steering reservation is invalid.");
    if(item.status==="reserved"&&(continuation?.status!=="delivering"||item.reservationId!==continuation.continuationId))throw new Error("Stored steering reservation has no matching delivery.");
    if(["sent","ambiguous"].includes(item.status)&&!item.reservationId)throw new Error("Stored steering delivery identity is missing.");
    if(["sent","ambiguous","cancelled"].includes(item.status)?!validTime(item.settledAt):item.settledAt!==undefined)throw new Error("Stored steering settlement is invalid.");
    if(item.acknowledgedAt!==undefined&&(item.status!=="ambiguous"||!validTime(item.acknowledgedAt)))throw new Error("Stored steering acknowledgement is invalid.");
    if(item.status==="queued"&&item.reservationId!==undefined)throw new Error("Queued steering cannot have a reservation.");
    return {id:item.id,text:item.text,status:item.status,queuedAt:item.queuedAt,
      ...(item.reservationId?{reservationId:item.reservationId}:{}),...(item.settledAt?{settledAt:item.settledAt}:{}),
      ...(item.acknowledgedAt?{acknowledgedAt:item.acknowledgedAt}:{})};
  });
  if(pendingChars(items)>MAX_PENDING_CHARS)throw new Error("Stored steering queue exceeds its text budget.");
  return {revision:state.revision,items};
}
function updated(value:SteeringState|undefined,items:SteeringItem[]):SteeringState{
  const revision=(value?.revision??0)+1;
  if(!Number.isSafeInteger(revision))throw new Error("Steering revision limit reached.");
  return {revision,items};
}
export function enqueueSteering(value:SteeringState|undefined,text:unknown,id:string,at:string):SteeringState{
  if(!validText(text))throw new Error("Steering text must contain 1–1200 characters.");
  const items=value?.items.map(item=>({...item}))??[];
  if(items.filter(i=>i.status==="queued").length>=8||pendingChars(items)+text.length>MAX_PENDING_CHARS)throw new Error("The steering queue is full. Deliver or cancel pending instructions first.");
  // Retain only a small history; never evict unresolved or uncertain items.
  while(items.length>=MAX_ITEMS){
    const index=items.findIndex(i=>i.status==="sent"||i.status==="cancelled"||(i.status==="ambiguous"&&i.acknowledgedAt));
    if(index<0)throw new Error("Resolve the uncertain steering history first.");
    items.splice(index,1);
  }
  items.push({id,text,status:"queued",queuedAt:at});
  return updated(value,items);
}
export function decideSteering(value:SteeringState|undefined,id:string,action:"cancel"|"acknowledge",at:string):SteeringState{
  if(!value)throw new Error("No steering queue exists.");
  const item=value.items.find(i=>i.id===id);
  if(!item||(action==="cancel"?item.status!=="queued":item.status!=="ambiguous"||item.acknowledgedAt))throw new Error("The steering item changed; refresh before responding.");
  return updated(value,value.items.map(i=>i.id!==id?{...i}:action==="cancel"?{...i,status:"cancelled",settledAt:at}:{...i,acknowledgedAt:at}));
}
export function reserveSteering(value:SteeringState|undefined,id:string):SteeringState|undefined{
  if(!value||!steeringPending(value))return value;
  return updated(value,value.items.map(i=>i.status==="queued"?{...i,status:"reserved",reservationId:id}:{...i}));
}
export function settleSteering(value:SteeringState|undefined,id:string,status:"sent"|"ambiguous",at:string):SteeringState|undefined{
  if(!value||!value.items.some(i=>i.status==="reserved"&&i.reservationId===id))return value;
  return updated(value,value.items.map(i=>i.status==="reserved"&&i.reservationId===id?{...i,status,settledAt:at}:{...i}));
}
export function cancelQueuedSteering(value:SteeringState|undefined,at:string):SteeringState|undefined{
  if(!value||!steeringPending(value))return value;
  return updated(value,value.items.map(i=>i.status==="queued"?{...i,status:"cancelled",settledAt:at}:{...i}));
}
