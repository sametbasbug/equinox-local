// Persist worker sleep, automatic capacity waits and in-flight chat receipts.
type BridgeReservation={id:string;kind:"start"|"send";status:"reserved"|"ambiguous";reservedAt:string;waking?:true};
export type TaskAdmission={status:"idle"|"queued"|"sleeping";queueReason?:"continuation"|"fresh_resume";revision:number;requestedAt:string;updatedAt:string;bridge?:BridgeReservation;lastUncertainBridge?:BridgeReservation};
const validDate=(value:unknown):value is string=>typeof value==="string"&&Number.isFinite(Date.parse(value));
function normalizeBridge(bridge:BridgeReservation):BridgeReservation {
  if(!bridge||typeof bridge!=="object"||!/^chatop-[a-z0-9-]{6,80}$/u.test(bridge.id)||
      !["start","send"].includes(bridge.kind)||!["reserved","ambiguous"].includes(bridge.status)||!validDate(bridge.reservedAt)||(bridge.waking!==undefined&&(bridge.waking!==true||bridge.kind!=="send")))
    throw new Error("Stored managed chat reservation is invalid.");
  return {id:bridge.id,kind:bridge.kind,status:bridge.status,reservedAt:bridge.reservedAt,...(bridge.waking?{waking:true}:{})};
}
export function admissionError(message:string,code:string){return Object.assign(new Error(message),{code});}
export function normalizeAdmission(value:unknown):TaskAdmission|undefined{
  if(value===undefined)return undefined;
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Stored task admission is invalid.");
  const item=value as Omit<TaskAdmission,"status"|"queueReason">&{status:TaskAdmission["status"]|"admitted";queueReason?:TaskAdmission["queueReason"]|"manual"};
  if(!["idle","queued","admitted","sleeping"].includes(item.status)||!Number.isSafeInteger(item.revision)||item.revision<1||
      !validDate(item.requestedAt)||!validDate(item.updatedAt))throw new Error("Stored task admission fields are invalid.");
  if(item.status==="queued"?!["manual","continuation","fresh_resume"].includes(item.queueReason??""):item.queueReason!==undefined)throw new Error("Stored admission queue reason is invalid.");
  const bridge=item.bridge===undefined?undefined:normalizeBridge(item.bridge);
  // Older records stored the unconfirmed receipt in the active reservation field.
  const lastUncertainBridge=item.lastUncertainBridge===undefined?undefined:normalizeBridge(item.lastUncertainBridge);
  if((bridge&&item.status!=="admitted"&&item.status!=="idle")||(lastUncertainBridge&&lastUncertainBridge.status!=="ambiguous"))
    throw new Error("Stored managed chat reservation is invalid.");
  const receipt=bridge?.status==="ambiguous"?bridge:lastUncertainBridge;
  const status=item.status==="admitted"||item.queueReason==="manual"?"idle":item.status;
  return {status,revision:item.revision,requestedAt:item.requestedAt,updatedAt:item.updatedAt,
    ...(item.queueReason&&item.queueReason!=="manual"?{queueReason:item.queueReason}:{}),
    ...(bridge?.status==="reserved"?{bridge}:{}),...(receipt?{lastUncertainBridge:receipt}:{})};
}
