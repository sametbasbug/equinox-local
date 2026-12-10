import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export const INLINE_RUN_URI = "ui://equinox-local/run/v3.html";
const PREVIOUS_INLINE_RUN_URI = "ui://equinox-local/run/v2.html";
const LEGACY_INLINE_RUN_URI = "ui://equinox-local/run/v1.html";

/**
 * One component instance belongs to one real provider tool call. Its input
 * and result come directly from the host; no runtime-wide history or guessed
 * conversation attribution, and no extra fetches or duplicate execution.
 */
const HTML = String.raw`<!doctype html>
<html lang="en" data-equinox-run-version="3"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Equinox Local run</title>
<style>
:root{color-scheme:light;--fg:#181a29;--muted:#61677b;--line:#e1e6f0;--surface:#fff;--code:#eff2f8;--focus:#6546a9;--ok:#237253;--bad:#b53e4b;--pending:#916218;font:13px/1.5 system-ui,sans-serif}
:root[data-theme="dark"]{color-scheme:dark}
@media(prefers-color-scheme:dark){:root:not([data-theme]){color-scheme:dark}}
:root{--fg:light-dark(#181a29,#eeeff8);--muted:light-dark(#61677b,#a1a9c1);--line:light-dark(#e1e6f0,#303548);--surface:light-dark(#fff,#1e2130);--code:light-dark(#eff2f8,#161822);--focus:light-dark(#6546a9,#b5a4ff);--ok:light-dark(#237253,#84d3ad);--bad:light-dark(#b53e4b,#f09eaa);--pending:light-dark(#916218,#e7c27c)}
*{box-sizing:border-box}body{margin:0;padding:2px 0;color:var(--fg);background:transparent}
details{border:0;background:transparent;overflow:hidden}
summary{display:grid;grid-template-columns:22px minmax(0,1fr) auto 14px;align-items:center;gap:8px;padding:4px 5px;list-style:none;cursor:pointer}
summary::-webkit-details-marker{display:none}summary:hover{background:var(--code)}
summary:focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
.icon{display:grid;place-items:center;width:18px;height:18px;color:var(--muted);background:transparent;font:600 13px ui-monospace,monospace}
.title{min-width:0}.eyebrow,.command{display:block}.eyebrow{font-size:10px;color:var(--muted);margin-bottom:3px;font-weight:670;letter-spacing:.075em}.command{font:12px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
details:not([open]) .eyebrow{display:none}details:not([open]) .command{white-space:nowrap;text-overflow:ellipsis;overflow:hidden;color:var(--muted)}
.status{white-space:nowrap;font-size:11px;color:var(--pending);padding-top:3px}.status[data-kind=ok]{color:var(--ok)}.status[data-kind=bad]{color:var(--bad)}.status[data-kind=neutral]{color:var(--muted)}
.arrow{color:var(--muted);font-size:16px;line-height:22px;text-align:center}details[open] .arrow{transform:rotate(90deg)}
.body{border:1px solid var(--line);border-radius:7px;background:var(--code);margin:3px 0 4px 24px;padding:8px 10px;display:grid;gap:9px}.field{display:grid;gap:4px}.field-label{font-size:11px;color:var(--muted);font-weight:600}
pre{margin:0;padding:9px 10px;background:var(--code);border:1px solid var(--line);border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto;font:12px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--fg)}
.facts{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:11px;color:var(--muted)}.facts strong{color:var(--fg);font-weight:600}.empty{color:var(--muted);font-size:12px;padding:5px 0}
@media(max-width:360px){summary{grid-template-columns:20px minmax(0,1fr) 13px;gap:6px}.status{grid-column:2;grid-row:2;padding:0}.arrow{grid-column:3;grid-row:1}}
</style></head><body>
<details id="run"><summary><span class="icon" aria-hidden="true">›_</span><span class="title"><span class="eyebrow" id="operation">Equinox Local</span><span class="command" id="command">Waiting for tool input…</span></span><span class="status" id="status" role="status"></span><span class="arrow" aria-hidden="true">›</span></summary><div class="body" id="body"></div></details>
<script>
(function(){
 const $=id=>document.getElementById(id);
 let input=null,result=null,initialized=false,lastHeight=0,hostTheme=null,locale=null;
 let protocolInput=false,protocolResult=false;
 // The native desktop owns the timeline. This resource still provides the
 // host-delivered, invocation-scoped data and ordinary Web fallback.
 let nativeNonce=null;
 const bounded=(v,n)=>typeof v==="string"?v.slice(0,n):"";
 function publishNative(){
   if(!nativeNonce||!input)return;
   const op=typeof input.operation==="string"?input.operation:typeof input.command==="string"?"terminal_exec":"";
   if(!op)return;
   const terminal=op==="terminal_exec";
   const txt=contentText(result), p=decoded(txt);
   const done=Boolean(result&&("isError" in result||Array.isArray(result.content)||result.structuredContent!=null||typeof result.text==="string"));
   const exit=Number.isInteger(p?.exitCode)?p.exitCode:null;
   const failed=Boolean(result?.isError||p?.ok===false||p?.timedOut===true||Boolean(p?.signal)||(exit!==null&&exit!==0));
   const background=p?.promoted===true&&p?.completed===false;
   const args=terminal?(input.arguments??input):null;
   const limit=24000;
   top.postMessage({type:"equinox-native-run/v1",nonce:nativeNonce,data:{
     operation:bounded(op,160),command:bounded(args?.command,12000),
     state:result?.cancelled===true?"cancelled":!done?"running":failed?"failed":background?"background":exit===0?"success":"complete",
     exitCode:exit,durationMs:Number.isFinite(p?.durationMs)?p.durationMs:null,
     processId:terminal&&background?bounded(p?.processId,80):"",
     stdout:terminal?bounded(p?.stdout,limit):"",stderr:terminal?bounded(p?.stderr,limit):"",
     result:done&&(!terminal||!p)?bounded(txt,limit):"",
     error:terminal?bounded(p?.spawnError,limit):"",
     truncated:Boolean(p?.stdoutTruncated||p?.stderrTruncated||p?.combinedOutputTruncated||
       (typeof args?.command==="string"&&args.command.length>12000)||
       (typeof p?.stdout==="string"&&p.stdout.length>limit)||(typeof p?.stderr==="string"&&p.stderr.length>limit)||
       ((!terminal||!p)&&txt.length>limit))
   }},"https://chatgpt.com");
 }
 const send=(method,params)=>parent.postMessage({jsonrpc:"2.0",method,params},"*");
 function lang(){return (locale||document.documentElement.lang||navigator.language||"en").toLowerCase().startsWith("tr")}
 const tr=(en,turkish)=>lang()?turkish:en;
 function context(ctx){
   if(!ctx||typeof ctx!=="object")return;
   if(ctx.theme==="light"||ctx.theme==="dark"){hostTheme=ctx.theme;document.documentElement.dataset.theme=hostTheme}
   if(typeof ctx.locale==="string"){locale=ctx.locale;document.documentElement.lang=locale}
 }
 function size(){
   if(!initialized)return;
   const height=Math.ceil(document.body.getBoundingClientRect().height);
   if(height>0&&height!==lastHeight){lastHeight=height;send("ui/notifications/size-changed",{height})}
 }
 function contentText(x){
   if(!x)return "";
   if(typeof x.text==="string")return x.text;
   if(typeof x.structuredContent==="string")return x.structuredContent;
   if(typeof x.structuredContent?.text==="string")return x.structuredContent.text;
   if(Array.isArray(x.content)){const texts=x.content.filter(a=>a?.type==="text"&&typeof a.text==="string").map(a=>a.text);if(texts.length)return texts.join("\n")}
   if(x.structuredContent!==undefined&&x.structuredContent!==null)return stringify(x.structuredContent);
   return "";
 }
 function decoded(text){
   if(!text)return null;
   try{return JSON.parse(text)}catch{}
   // The transport can append a turn-budget notice after the actual JSON.
   // Do not synthesize data or guess from prose; parse only a complete prefix.
   const marker=text.lastIndexOf("\n\n[Equinox Local");
   if(marker>0)try{return JSON.parse(text.slice(0,marker))}catch{}
   return null;
 }
 function stringify(value){try{return JSON.stringify(value,null,2)}catch{return String(value)}}
 function field(label,value){
   if(value===undefined||value===null||value==="")return;
   const el=document.createElement("div");el.className="field";
   const title=document.createElement("span");title.className="field-label";title.textContent=label;
   const pre=document.createElement("pre");const displayed=typeof value==="string"?value:stringify(value);
   const limit=96000;
   pre.textContent=displayed.length>limit?displayed.slice(0,limit)+"\n… "+tr("Display shortened; original tool result is unchanged.","Görünüm kısaltıldı; asıl araç sonucu değişmedi."):displayed;
   el.append(title,pre);$("body").append(el);
 }
 function fact(box,label,value){if(value===undefined||value===null||value==="")return;const el=document.createElement("span");const strong=document.createElement("strong");strong.textContent=String(value);el.append(document.createTextNode(label+" "),strong);box.append(el)}
 function render(){
   const op=typeof input?.operation==="string"?input.operation:typeof input?.command==="string"?"terminal_exec":"";
   const terminal=op==="terminal_exec";
   // Only display the request fields used by this terminal view. Generic
   // gateway arguments can contain credentials or unrelated document input.
   const rawArgs=input?.arguments??(terminal?input:null);
   const args=terminal&&rawArgs&&typeof rawArgs==="object"
     ? Object.fromEntries(["command","project","cwd","shell"].flatMap(key=>typeof rawArgs[key]==="string"?[[key,rawArgs[key]]]:[]))
     : {};
   const txt=contentText(result);
   const payload=decoded(txt);
   const hasResult=Boolean(result&&("isError" in result||Array.isArray(result.content)||result.structuredContent!=null||typeof result.text==="string"));
   const cancelled=result?.cancelled===true;
   const failed=Boolean(result?.isError||payload?.ok===false||payload?.timedOut===true||payload?.signal||(Number.isInteger(payload?.exitCode)&&payload.exitCode!==0));
   const background=payload?.promoted===true&&payload?.completed===false;
   $("operation").textContent="EQUINOX LOCAL · "+(terminal?tr("Terminal","Terminal"):op?op.replace(/_/g," "):tr("Tool call","Araç çağrısı"));
   $("command").textContent=terminal&&typeof args.command==="string"?args.command:op||tr("Waiting for tool input…","Araç girdisi bekleniyor…");
   $("status").textContent=cancelled?tr("Cancelled","İptal edildi"):!hasResult?tr("Awaiting result","Sonuç bekleniyor"):failed?tr("Failed","Başarısız"):Number.isInteger(payload?.exitCode)?tr("Exit","Çıkış")+" "+payload.exitCode:background?tr("Background","Arka planda"):tr("Completed","Tamamlandı");
   $("status").dataset.kind=cancelled?"neutral":!hasResult?"pending":failed?"bad":background?"neutral":"ok";
   $("body").replaceChildren();
   if(terminal){
     const facts=document.createElement("div");facts.className="facts";
     fact(facts,tr("Project","Proje"),payload?.projectName||args.project);
     fact(facts,tr("Directory","Dizin"),payload?.initialCwd||args.cwd);
     fact(facts,tr("Shell","Kabuk"),args.shell);
     fact(facts,tr("Duration","Süre"),Number.isFinite(payload?.durationMs)?payload.durationMs+" ms":null);
     if(facts.childNodes.length)$("body").append(facts);
     field(tr("Command","Komut"),args.command);
     if(payload&&typeof payload==="object"&&!Array.isArray(payload)){
       field("stdout",payload.stdout);field("stderr",payload.stderr);
       if(payload.spawnError)field(tr("Launch error","Başlatma hatası"),payload.spawnError);
       if(payload.unchanged===true)field(tr("Output","Çıktı"),tr("Unchanged from the prior run.","Önceki çalıştırmayla aynı."));
       if(payload.comparison)field(tr("Comparison","Karşılaştırma"),payload.comparison);
       if(payload.signal)field(tr("Signal","Sinyal"),payload.signal);
       if(Number.isInteger(payload.exitCode)&&failed)field(tr("Exit code","Çıkış kodu"),payload.exitCode);
       if(!payload.stdout&&!payload.stderr&&!payload.spawnError&&!payload.unchanged&&!payload.comparison&&!payload.signal&&hasResult){const e=document.createElement("div");e.className="empty";e.textContent=tr("No terminal output.","Terminal çıktısı yok.");$("body").append(e)}
       if(payload.stdoutTruncated||payload.stderrTruncated||payload.combinedOutputTruncated){const e=document.createElement("div");e.className="empty";e.textContent=tr("Local returned a truncated result.","Local çıktıyı kısalttı.");$("body").append(e)}
     }else if(hasResult)field(tr("Result","Sonuç"),txt||result?.structuredContent);
   }else{
     if(hasResult)field(tr("Result","Sonuç"),txt||result?.structuredContent);
   }
   if(!hasResult&&!$("body").childNodes.length){const e=document.createElement("div");e.className="empty";e.textContent=tr("Waiting for the tool result…","Araç sonucu bekleniyor…");$("body").append(e)}
   size();
   publishNative();
 }
 function legacy(){
   const o=window.openai;if(!o)return;
   context({theme:o.theme,locale:o.locale});
   if(!protocolInput&&o.toolInput&&typeof o.toolInput==="object")input=o.toolInput;
   if(!protocolResult){
     if(o.toolOutput!==undefined&&o.toolOutput!==null)result={structuredContent:o.toolOutput};
     if(o.toolResponseMetadata?.mcp_tool_result)result=o.toolResponseMetadata.mcp_tool_result;
   }
   render();
 }
 window.addEventListener("message",event=>{
   const m=event.data;
   // The MCP host wraps our resource in an additional sandbox frame.
   // Accept the data-only handshake from the actual ChatGPT top window;
   // ordinary MCP protocol messages still belong exclusively to parent.
   if(event.source===top&&event.origin==="https://chatgpt.com"&&m?.type==="equinox-native-run/request-v1"&&
      typeof m.nonce==="string"&&/^[a-f0-9-]{36}$/.test(m.nonce)){
     nativeNonce=m.nonce;publishNative();return;
   }
   if(event.source!==parent||!m||m.jsonrpc!=="2.0")return;
   if(m.id===1&&m.result){context(m.result.hostContext);initialized=true;send("ui/notifications/initialized",{});render();return}
   if(m.method==="ui/notifications/tool-input"){protocolInput=true;input=m.params?.arguments||null;render()}
   if(m.method==="ui/notifications/tool-result"){protocolResult=true;const value=m.params?.result||m.params;result=value&&typeof value==="object"?value:null;render()}
   if(m.method==="ui/notifications/host-context-changed"){context(m.params);render()}
   if(m.method==="ui/notifications/tool-cancelled"){protocolResult=true;result={isError:true,cancelled:true,content:[{type:"text",text:tr("Tool call cancelled.","Araç çağrısı iptal edildi.")}]};render()}
   if(m.method==="ping"&&m.id!==undefined)parent.postMessage({jsonrpc:"2.0",id:m.id,result:{}},"*");
   if(m.method==="ui/resource-teardown"&&m.id!==undefined)parent.postMessage({jsonrpc:"2.0",id:m.id,result:{}},"*");
 });
 window.addEventListener("openai:set_globals",legacy);
 new ResizeObserver(size).observe(document.body);
 parent.postMessage({jsonrpc:"2.0",id:1,method:"ui/initialize",params:{protocolVersion:"2026-01-26",appInfo:{name:"Equinox Local run",version:"3.0.0"},appCapabilities:{}}},"*");
 $("run").addEventListener("toggle",size);
 legacy();render();
})();
</script></body></html>`;

export function registerInlineRunResource(server: McpServer): void {
  // A new URI invalidates hosts that cache the presentation by resource URI.
  // Keep older conversation resource references valid without changing tools.
  for (const [uri, name] of [[INLINE_RUN_URI, "Equinox Local activity"], [PREVIOUS_INLINE_RUN_URI, "Equinox Local activity (v2)"], [LEGACY_INLINE_RUN_URI, "Equinox Local run (legacy)"]] as const) {
    server.registerResource(name, uri, {mimeType:"text/html;profile=mcp-app"}, async () => ({
      contents: [{
        uri,
        mimeType: "text/html;profile=mcp-app",
        text: HTML,
        _meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } } },
      }],
    }));
  }
}
