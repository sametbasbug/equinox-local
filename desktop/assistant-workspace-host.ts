import { BrowserWindow, type Session, type WebContents } from "electron";
import {readScheduledWorkspace,type AssistantWorkspaceKind,type AssistantWorkspaceReceipt} from "./assistant-scheduled-workspace.js";
import {readPluginsWorkspace} from "./assistant-plugins-workspace.js";
import {readSpaceWorkspace} from "./assistant-space-workspace.js";
import {readImagesWorkspace,imagesWorkspaceUrl} from "./assistant-images-workspace.js";

const routes:Readonly<Record<AssistantWorkspaceKind,string>>={
  scheduled:"https://chatgpt.com/scheduled",plugins:"https://chatgpt.com/plugins",
  space:"https://chatgpt.com/space",images:imagesWorkspaceUrl
};
const validReason=(reason:unknown)=>typeof reason==="string"&&/^(?:workspace|plugins-workspace|images-workspace)-[a-z0-9-]{1,64}$/u.test(reason)?reason:"workspace-unverified";
const clamp=(value:unknown,max:number)=>typeof value==="number"&&Number.isFinite(value)?Math.max(0,Math.min(max,Math.round(value))):0;

// Structural counters only, never document text, URL, identifiers or pixels.
// The catalogue reader remains the sole authority for visible item evidence.
function layoutState(expires:number){
  if(Date.now()>=expires)return null;
  const count=(selector:string)=>Math.min(999,document.querySelectorAll(selector).length);
  const mains=[...document.querySelectorAll('main[data-app-shell-main-surface]')];
  const visible=mains.filter(n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return r.width>0&&r.height>0&&s.display!=="none"&&s.visibility==="visible"&&Number(s.opacity)>0;}).length;
  return {width:innerWidth,height:innerHeight,mains:mains.length,visible,headings:count('main h1'),rows:count('main [role="row"]'),tiles:count('main [role="gridcell"]')};
}
async function diagnostic(contents:WebContents,paints:number,reason:string,still:()=>boolean){
  const prefix="workspace-stage="+validReason(reason)+" paints="+clamp(paints,999);
  if(!still())return prefix;
  const expires=Date.now()+750;let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const value=await Promise.race([contents.executeJavaScriptInIsolatedWorld(1015,[{code:`(${layoutState.toString()})(${expires})`}]),new Promise<null>(r=>{timer=setTimeout(()=>r(null),750);})]);
    if(!still()||!value||typeof value!=="object")return prefix;
    return prefix+" viewport="+clamp(value.width,9999)+"/"+clamp(value.height,9999)+" main="+clamp(value.mains,999)+"/"+clamp(value.visible,999)+" headings="+clamp(value.headings,999)+" rows="+clamp(value.rows,999)+" tiles="+clamp(value.tiles,999);
  }catch{return prefix;}finally{if(timer)clearTimeout(timer);}
}

/** A one-shot compositor-backed, hidden catalogue. No view is attached to
 * the human conversation or presented to the user. Unlike a detached,
 * invisible WebContentsView, offscreen painting produces an independent
 * render surface for the unchanged catalogue visibility/ownership guards. */
export async function readWorkspaceCatalogue(session:Session,kind:AssistantWorkspaceKind,owner:()=>boolean):Promise<AssistantWorkspaceReceipt>{
  const target=routes[kind],refuse=(reason:string,detail?:string):AssistantWorkspaceReceipt=>({outcome:"refused",reason,...(detail?{diagnostic:detail}:{})});
  if(!target||!owner())return refuse("workspace-stale");
  const window=new BrowserWindow({show:false,width:1280,height:800,skipTaskbar:true,focusable:false,webPreferences:{
    session,offscreen:true,backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true
  }});
  const contents=window.webContents;
  let paints=0;const painted=()=>{paints=Math.min(999,paints+1);};
  contents.on("paint",painted);
  contents.setFrameRate(10);contents.startPainting();
  contents.setWindowOpenHandler(()=>({action:"deny"}));
  const guard=(event:{url:string;preventDefault:()=>void})=>{if(event.url!==target)event.preventDefault();};
  contents.on("will-navigate",guard);contents.on("will-redirect",guard);
  const current=()=>owner()&&!window.isDestroyed()&&!contents.isDestroyed()&&contents.getURL()===target;
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const loaded=await Promise.race([contents.loadURL(target).then(()=>true).catch(()=>false),new Promise<false>(resolve=>{timer=setTimeout(()=>resolve(false),12000);})]);
    if(timer){clearTimeout(timer);timer=undefined;}
    // A subresource or same-document load cancellation can reject the
    // navigation promise after the exact guarded main document committed
    // and produced a frame. In that case read only through the independent
    // route, ready-state and stable structural catalogue proof below.
    if(!current()||!loaded&&paints===0)return refuse("workspace-load-unverified","workspace-stage=workspace-load-unverified paints="+paints);
    const result=await Promise.race([
      kind==="scheduled"?readScheduledWorkspace(contents,current):kind==="plugins"?readPluginsWorkspace(contents,current):kind==="space"?readSpaceWorkspace(contents,current):readImagesWorkspace(contents,current),
      new Promise<AssistantWorkspaceReceipt>(resolve=>{timer=setTimeout(()=>resolve(refuse("workspace-catalogue-timeout")),8000);})
    ]);
    if(timer){clearTimeout(timer);timer=undefined;}
    if(!current())return refuse("workspace-owner-changed","workspace-stage=workspace-owner-changed paints="+paints);
    if(result.outcome==="confirmed")return result;
    const detail=await diagnostic(contents,paints,validReason(result.reason),current);
    return current()?{...result,diagnostic:detail}:refuse("workspace-owner-changed");
  }catch{return refuse("workspace-isolated-context","workspace-stage=workspace-isolated-context paints="+paints);}
  finally{
    if(timer)clearTimeout(timer);
    if(!contents.isDestroyed()){contents.removeListener("paint",painted);contents.stopPainting();}
    if(!window.isDestroyed())window.destroy();
  }
}
