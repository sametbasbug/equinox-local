import {sanitizeWorkflowOutput} from "./workflow-security.js";
// A reviewer is an isolated inference request over an explicitly reviewed
// text packet. It is not a ChatGPT browser session or an MCP tool caller.
export type ReviewFinding={severity:"high"|"medium"|"low"|"info";title:string;evidence:string;recommendation:string};
export type ReviewerUsage={inputTokens:number;outputTokens:number;totalTokens:number};
export type ReviewResult={summary:string;findings:ReviewFinding[];limitations:string;reportedModel:string;usage?:ReviewerUsage};
export type ReviewStatus="pending"|"running"|"completed"|"unavailable"|"timeout"|"interrupted"|"dismissed";
export type ReviewDisposition={note:string;decisions:{decision:"addressed"|"deferred"|"not_applicable";note:string}[];checkpointRevision:number;savedAt:string};
export type TaskReviewer={
  reviewerId:string;revision:number;requestId:string;requestIds:string[];checkpointRevision:number;
  purpose:string;evidence:string;status:ReviewStatus;proposedAt:string;
  previousProvider?:{profileId:string;model:string};
  profileId?:string;model?:string;startedAt?:string;finishedAt?:string;result?:ReviewResult;disposition?:ReviewDisposition;
};
const date=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v));
const positive=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>0;
const requestId=(v:unknown):v is string=>typeof v==="string"&&/^[a-z0-9-]{8,64}$/u.test(v);
export function reviewText(value:unknown,max:number,label:string):string{
  if(typeof value!=="string"||!value.trim()||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))
    throw new Error(label+" is invalid or too long.");
  return value.replace(/\r\n?/gu,"\n").trim();
}
// A best-effort guard, not a substitute for reviewing the packet before sending.
export function assertReviewPacketSafe(purpose:string,evidence:string):void{
  const packet=purpose+"\n"+evidence;
  if(sanitizeWorkflowOutput(packet)!==packet||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/u.test(packet))
    throw new Error("Review packet may contain credentials. Remove them before submitting.");
}
export function normalizeReviewerUsage(value:unknown):ReviewerUsage|undefined{
  if(!value||typeof value!=="object"||Array.isArray(value))return undefined;
  const u=value as ReviewerUsage;
  if(![u.inputTokens,u.outputTokens,u.totalTokens].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100_000_000)||u.totalTokens!==u.inputTokens+u.outputTokens)return undefined;
  return {inputTokens:u.inputTokens,outputTokens:u.outputTokens,totalTokens:u.totalTokens};
}
export function normalizeReviewResult(value:unknown):ReviewResult{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Reviewer result is invalid.");
  const r=value as ReviewResult;
  if(!Array.isArray(r.findings)||r.findings.length>6)throw new Error("Reviewer findings are invalid.");
  const usage=normalizeReviewerUsage(r.usage);
  return {...(usage?{usage}:{}),summary:reviewText(r.summary,1000,"Review summary"),limitations:reviewText(r.limitations,800,"Review limitations"),reportedModel:reviewText(r.reportedModel,120,"Reported model"),
    findings:r.findings.map(f=>{
      if(!f||!["high","medium","low","info"].includes(f.severity))throw new Error("Review finding severity is invalid.");
      return {severity:f.severity,title:reviewText(f.title,160,"Finding title"),evidence:reviewText(f.evidence,500,"Finding evidence"),recommendation:reviewText(f.recommendation,500,"Finding recommendation")};
    })};
}
export function normalizeReviewDisposition(value:unknown,findings:number):ReviewDisposition{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Review disposition is invalid.");
  const d=value as ReviewDisposition;
  if(!positive(d.checkpointRevision)||!date(d.savedAt)||!Array.isArray(d.decisions)||d.decisions.length!==findings)throw new Error("Review disposition needs one decision per finding.");
  return {note:reviewText(d.note,800,"Review disposition note"),checkpointRevision:d.checkpointRevision,savedAt:d.savedAt,
    decisions:d.decisions.map(item=>{
      if(!item||!["addressed","deferred","not_applicable"].includes(item.decision))throw new Error("Review decision is invalid.");
      return {decision:item.decision,note:reviewText(item.note,400,"Review decision note")};
    })};
}
export function normalizeReviewer(value:unknown):TaskReviewer|undefined{
  if(value===undefined)return undefined;
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Stored reviewer is invalid.");
  const r=value as TaskReviewer;
  if(typeof r.reviewerId!=="string"||!/^reviewer-[a-z0-9-]{6,80}$/u.test(r.reviewerId)||!positive(r.revision)||!positive(r.checkpointRevision)||!requestId(r.requestId)||
     !Array.isArray(r.requestIds)||r.requestIds.length<1||r.requestIds.length>32||!r.requestIds.every(requestId)||new Set(r.requestIds).size!==r.requestIds.length||r.requestIds.at(-1)!==r.requestId||
     !["pending","running","completed","unavailable","timeout","interrupted","dismissed"].includes(r.status)||!date(r.proposedAt))throw new Error("Stored reviewer identity is invalid.");
  const started=r.status!=="pending"&&r.status!=="dismissed";
  const finished=started&&r.status!=="running";
  if(started?(!date(r.startedAt)||typeof r.profileId!=="string"||!/^[a-z][a-z0-9._-]{0,63}$/u.test(r.profileId)||typeof r.model!=="string"||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/u.test(r.model)):
     r.startedAt!==undefined||r.profileId!==undefined||r.model!==undefined)throw new Error("Stored reviewer provider is invalid.");
  if(finished||r.status==="dismissed"?!date(r.finishedAt):r.finishedAt!==undefined)throw new Error("Stored reviewer receipt is invalid.");
  if((r.status==="completed")!==(r.result!==undefined)||r.disposition!==undefined&&!finished)throw new Error("Stored reviewer outcome is invalid.");
  const result=r.result?normalizeReviewResult(r.result):undefined;
  const disposition=r.disposition?normalizeReviewDisposition(r.disposition,result?.findings.length??0):undefined;
  const previousProvider=r.previousProvider;
  if(previousProvider!==undefined&&(!previousProvider||typeof previousProvider.profileId!=="string"||!/^[a-z][a-z0-9._-]{0,63}$/u.test(previousProvider.profileId)||
    typeof previousProvider.model!=="string"||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/u.test(previousProvider.model)))throw new Error("Previous reviewer provider is invalid.");
  const evidence=reviewText(r.evidence,16000,"Review evidence");
  if(Buffer.byteLength(evidence,"utf8")>32000)throw new Error("Review evidence exceeds its byte limit.");
  return {reviewerId:r.reviewerId,revision:r.revision,requestId:r.requestId,requestIds:[...r.requestIds],checkpointRevision:r.checkpointRevision,purpose:reviewText(r.purpose,800,"Review purpose"),evidence,status:r.status,proposedAt:r.proposedAt,
    ...(previousProvider?{previousProvider:{...previousProvider}}:{}),...(started?{profileId:r.profileId!,model:r.model!,startedAt:r.startedAt!}:{}),...(r.finishedAt?{finishedAt:r.finishedAt}:{}),...(result?{result}:{}),...(disposition?{disposition}:{})};
}
export function reviewerNeedsDisposition(r:TaskReviewer|undefined):boolean{
  return Boolean(r&&r.status!=="dismissed"&&!r.disposition);
}
