import {allowedUiOperation,controlPresentationView} from "../src/equinox-local-control-routes.mjs";
import net from "node:net";
import {execFile as execFileCallback} from "node:child_process";
import {promisify} from "node:util";
import type {Stats} from "node:fs";
import fs from "node:fs/promises";
import { constants } from "node:fs";
import os from "node:os";
import path from "node:path";
const execFile=promisify(execFileCallback);
let admittedAclHelper:string|null=null;
let developmentAclVerifier:((file:string)=>Promise<boolean>)|null=null;
let aclAdmission:{identity:string;until:number;promise:Promise<void>}|null=null;
// Set only by the signed installed-runtime admission in Electron main.
export function configurePrivateControlAclHelper(helper:string|undefined){
  if(process.platform!=="win32")return;
  if(!helper||!path.isAbsolute(helper)||path.basename(helper).toLowerCase()!=="equinox-local-job-object-helper.exe")throw new Error("Admitted Windows IPC ACL verifier is unavailable.");
  if(admittedAclHelper!==helper){admittedAclHelper=helper;aclAdmission=null;}
}
export function configureDevelopmentControlAclVerifier(verify:(file:string)=>Promise<boolean>){
  if(process.platform!=="win32")return;
  if(admittedAclHelper)throw new Error("Cannot replace signed IPC ACL admission with a development verifier.");
  developmentAclVerifier=verify;
  aclAdmission=null;
}
function descriptorIdentity(stat:Stats){return JSON.stringify([stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs,stat.nlink]);}
async function verifyDescriptorAcl(file:string,stat:Stats){
  if(!admittedAclHelper&&!developmentAclVerifier)throw new Error("EQUINOX_IPC_STARTING: Windows IPC ACL admission is not ready.");
  const identity=descriptorIdentity(stat);
  if(aclAdmission?.identity===identity&&Date.now()<aclAdmission.until)return aclAdmission.promise;
  const helper=admittedAclHelper;
  const entry={identity,until:Date.now()+30_000,promise:Promise.resolve()};
  entry.promise=(async()=>{
    const safe=helper
      ? JSON.parse((await execFile(helper,["--verify-private-state",file,"file"],{windowsHide:true,timeout:5000,maxBuffer:4096})).stdout)?.safe===true
      : await developmentAclVerifier!(file);
    if(!safe)throw new Error("Desktop control IPC descriptor ACL is not private.");
    if(descriptorIdentity(await fs.lstat(file))!==identity)throw new Error("Desktop control IPC descriptor changed during ACL admission.");
  })();
  aclAdmission=entry;
  try{await entry.promise;}catch(error){if(aclAdmission===entry)aclAdmission=null;throw error;}
}
const MAX_REQUEST_BYTES = 256 * 1024;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const MUTATION_PATHS = new Set([
  "/api/v1/agent/pause", "/api/v1/agent/resume",
  "/api/v1/runtime/restart", "/api/v1/browser/agent/open",
]);

/** Native menu operations use the same authenticated private socket as the UI. */
export async function readControlJson(route: string, developmentCompatibility = false): Promise<Record<string, any>> {
  if (route !== "/api/v1/status" && route !== "/api/v1/presentation" && route !== "/api/v1/plugins") throw new Error("Unsupported Control Center shell read.");
  const result = await callControlPresentation({ method: "GET", path: route, backgroundRefresh: true }, developmentCompatibility, false);
  if (result.status !== 200 || result.body.ok !== true) throw new Error("Control Center native status unavailable.");
  return result.body;
}

/** All coherent view projections carry the same authoritative native status. */
export function isNativeStatusRoute(route:unknown):boolean {
  return route === "/api/v1/status" || controlPresentationView(route) !== null;
}

/** Never retry an uncertain native mutation. */
export async function mutateControl(route: string, expectedOwner?: string): Promise<void> {
  if (!MUTATION_PATHS.has(route)) throw new Error("Unsupported Control Center shell mutation.");
  const result = await callOwnerCheckedControl({method: "POST", path: route, body: "{}", backgroundRefresh: false}, expectedOwner);
  if (![200, 202].includes(result.status) || result.body.ok !== true) {
    throw new Error("Control Center native operation could not be confirmed.");
  }
}

// The renderer can request only these existing, versioned Control Center
// operations. No raw URL, headers, shell command or native IPC channel crosses
// the preload bridge. The renderer connects to the existing current-user authenticated IPC socket
// through Electron main, without a browser-accessible management route.


// Only dedicated native handlers can request the single-use launch URL.
// Keep these paths outside the renderer's generic operation allowlist.
export async function requestBrainWeb(action:"open"|"stop") {
  const result=await callAuthenticatedControlSocket({method:"POST",path:action==="open"?"/api/v1/plugins/brain/web/open":"/api/v1/plugins/brain/web/stop",body:"{}",backgroundRefresh:false});
  if(result.status!==200||result.body.ok!==true)throw new Error("Brain web view could not be confirmed.");
  return result.body;
}
type UiControlRequest = { path?: unknown; method?: unknown; body?: unknown; backgroundRefresh?: unknown };
export async function requestUiControlJson(value: UiControlRequest, developmentCompatibility = false, expectedOwner?: string): Promise<{ status: number; body: Record<string, any> }> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !["path", "method", "body", "backgroundRefresh"].includes(key))) {
    throw new Error("Invalid desktop control request.");
  }
  const { path: route, method = "GET", body, backgroundRefresh = false } = value;
  if (typeof route !== "string" || route.length > 180 || typeof method !== "string" ||
      !allowedUiOperation(method, route) || typeof backgroundRefresh !== "boolean" ||
      (backgroundRefresh && method !== "GET") ||
      (method === "GET" && body !== undefined) ||
      (method !== "GET" && (typeof body !== "string" || Buffer.byteLength(body, "utf8") > MAX_REQUEST_BYTES))) {
    throw new Error("Unsupported desktop control operation.");
  }
  const request = { method, path: route, ...(method === "GET" ? {} : { body: body as string }), backgroundRefresh };
  if (isAgentControlMutation(request)) return callOwnerCheckedControl(request, expectedOwner);
  return await callControlPresentation(request, developmentCompatibility, true);
}

/** The runtime owner refuses a second backend even after the HTTP listener is retired. */
export async function assertNoOtherLocalRuntime(): Promise<void> {
  let descriptor: Awaited<ReturnType<typeof readPrivateControlDescriptor>>;
  try { descriptor = await readPrivateControlDescriptor({ownershipProbe:true}); }
  catch (error) {
    // A missing descriptor/socket means a previous instance is not listening.
    // A malformed or foreign-owned descriptor must fail closed.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  await new Promise<void>((resolve, reject) => {
    const socket = net.createConnection(descriptor.endpoint);
    let finished = false;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.on("error",()=>{});
      socket.destroy();
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => finish(new Error("Cannot establish private runtime ownership.")), 1_500);
    socket.once("connect", () => finish(new Error("Another local runtime owns the private IPC socket; refusing a second backend.")));
    socket.once("error", (error: NodeJS.ErrnoException) => {
      finish(error.code === "ENOENT" || error.code === "ECONNREFUSED"
        ? undefined : new Error("Private runtime socket ownership is unavailable."));
    });
  });
}

// Electron main is the only reader of the credential-bearing, mode-bounded
// discovery descriptor. Reuse these checks for both IPC requests and the
// single-owner startup guard; no endpoint or token reaches the renderer.
type PrivateControlDescriptor = {endpoint: string; token: string; generation: string; pid: number};
async function readPrivateControlDescriptor({ownershipProbe=false}={}): Promise<PrivateControlDescriptor> {
  const stateRoot = process.platform === "darwin"
    ? path.join(os.homedir(), "Library", "Application Support", "Equinox Local")
    : process.platform === "win32" && typeof process.env.LOCALAPPDATA === "string"
      ? path.join(process.env.LOCALAPPDATA, "Equinox Local", "state") : null;
  if (!stateRoot) throw new Error("Desktop control IPC is unsupported on this host.");
  const file = path.join(stateRoot, "cli-ipc.json");
  // Open first without following links or blocking on a FIFO on POSIX.
  // Admission and all bounded reads are bound to this one open handle;
  // Windows ACL verification is performed before any descriptor bytes are read.
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK??0));
  let descriptor: { version?: unknown; endpoint?: unknown; token?: unknown; pid?: unknown };
  let identity = "";
  try {
    const stat = await handle.stat();
    identity = descriptorIdentity(stat);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > 8192 ||
        (stat.dev===0&&stat.ino===0) ||
        (process.platform === "darwin" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0))) {
      throw new Error("Desktop control IPC descriptor is not private.");
    }
    const assertNamedIdentity=async()=>{
      const named=await fs.lstat(file);
      if(!named.isFile()||named.isSymbolicLink()||descriptorIdentity(named)!==descriptorIdentity(stat)||descriptorIdentity(await handle.stat())!==descriptorIdentity(stat))throw new Error("Desktop control IPC descriptor changed during read.");
    };
    await assertNamedIdentity();
    if(process.platform==="win32"&&!ownershipProbe)await verifyDescriptorAcl(file,stat);
    await assertNamedIdentity();
    const bytes=Buffer.alloc(8193);
    let offset=0;
    while(offset<bytes.length){const read=await handle.read(bytes,offset,bytes.length-offset,offset);if(!read.bytesRead)break;offset+=read.bytesRead;}
    if(offset<1||offset>8192)throw new Error("Desktop control IPC descriptor exceeds its size limit.");
    await assertNamedIdentity();
    descriptor=JSON.parse(bytes.subarray(0,offset).toString("utf8"));
  } finally { await handle.close(); }
  if (!descriptor || descriptor.version !== 1 || typeof descriptor.token !== "string" ||
      !/^[a-f0-9]{64}$/u.test(descriptor.token) || typeof descriptor.endpoint !== "string" ||
      !Number.isSafeInteger(descriptor.pid) || Number(descriptor.pid) < 1) {
    throw new Error("Desktop control IPC descriptor is invalid.");
  }
  const endpoint = descriptor.endpoint;
  if (process.platform === "darwin") {
    const uid = process.getuid?.();
    const directory = path.dirname(endpoint);
    if (typeof uid !== "number" || !new RegExp(`^/tmp/equinox-local-${uid}(?:-[a-z0-9][a-z0-9-]{0,31})?$`, "u").test(directory) ||
        path.basename(endpoint) !== "cli.sock") throw new Error("Desktop control IPC endpoint is untrusted.");
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 0o077) !== 0) {
      throw new Error("Desktop control IPC socket directory is untrusted.");
    }
  } else if (!/^\\\\\.\\pipe\\equinox-local-cli-[a-f0-9]{32}$/u.test(endpoint)) {
    throw new Error("Desktop control IPC endpoint is untrusted.");
  }
  return { endpoint, token: descriptor.token, generation: JSON.stringify([identity, descriptor.pid, endpoint]), pid:Number(descriptor.pid) };
}

// Reuse the already-running, private current-user CLI bridge. Main alone reads
// its credential-bearing descriptor. No token, endpoint, arbitrary path or
// generic socket API is exposed to the sandboxed renderer.
export async function exchangeNativeChat(exchange: {instanceId: string; viewVisible: boolean; state: unknown; reply?: unknown; requestEvidence?:unknown[]; worker?:boolean; reviewer?:boolean; quota?:unknown}): Promise<Record<string, any>> {
  const result = await callAuthenticatedControlSocket({nativeExchange: exchange});
  if (result.status !== 200 || result.body.ok !== true) throw new Error("Native Chat exchange unavailable.");
  return result.body;
}

export async function exchangeNativeWorker(exchange:{controllerId:string;reply?:unknown;ownedTasks?:string[]}):Promise<Record<string,any>>{
  const result=await callAuthenticatedControlSocket({nativeWorkerExchange:exchange});
  if(result.status!==200||result.body.ok!==true)throw new Error("Native worker exchange unavailable.");
  return result.body;
}

export async function returnToTaskConversation(taskId:string,checkpointRevision:number):Promise<Record<string,any>>{
  const result=await callAuthenticatedControlSocket({taskReturn:{taskId,checkpointRevision}});
  if(result.status!==200||result.body.ok!==true)throw new Error("The saved conversation could not be opened.");
  return result.body;
}

type ControlRequest = {method:string;path:string;body?:string;backgroundRefresh:boolean};
type ControlReply = {status:number;body:Record<string,any>};
// Exact descriptor generation remains main-process-only and is never placed
// in the structured-clone reply returned to the renderer or native UI.
const observedOwners = new WeakMap<object,string>();
function recordOwner(reply: ControlReply, descriptor: PrivateControlDescriptor): ControlReply {
  if (reply.status === 200 && reply.body.ok === true && reply.body.status && typeof reply.body.status === "object" && reply.body.status.server?.pid === descriptor.pid) {
    observedOwners.set(reply, descriptor.generation);
    observedOwners.set(reply.body.status, descriptor.generation);
  }
  return reply;
}
export function observedControlOwner(status: object): string | null { return observedOwners.get(status) ?? null; }
function isAgentControlMutation(request:ControlRequest):boolean {
  return request.method === "POST" && ["/api/v1/agent/pause", "/api/v1/agent/resume"].includes(request.path);
}
async function callOwnerCheckedControl(request:ControlRequest, expectedOwner?:string): Promise<ControlReply> {
  if (!isAgentControlMutation(request)) return callAuthenticatedControlSocket(request);
  if (!expectedOwner) throw new Error("No confirmed runtime owner. Refresh Control Center before changing agent access.");
  const descriptor = await readPrivateControlDescriptor();
  if (descriptor.generation !== expectedOwner) throw new Error("The runtime owner changed. Refresh Control Center before changing agent access.");
  // Authenticate against the exact admitted descriptor, not a freshly looked
  // up replacement between the check and the mutating request.
  return callAuthenticatedControlSocket(request, descriptor);
}

type DevProjectionAdmission = {generation:string;legacy?:boolean;pending?:Promise<void>};
let devProjectionAdmission: DevProjectionAdmission | null = null;

/** A development shell can attach to an older resident installation. The
 * installed Source/managed owner never falls back to a different contract.
 * Memoize only an explicit missing-projection result for this authenticated
 * descriptor generation, never ambiguous transport errors or any mutation. */
async function callControlPresentation(request:ControlRequest, developmentCompatibility:boolean, controlCenter:boolean):Promise<ControlReply> {
  const view = request.method === "GET" ? controlPresentationView(request.path) : null;
  if (!developmentCompatibility || !view) return callAuthenticatedControlSocket(request);
  const descriptor = await readPrivateControlDescriptor();
  if (devProjectionAdmission?.generation !== descriptor.generation) devProjectionAdmission = {generation:descriptor.generation};
  const state = devProjectionAdmission;
  if (state.legacy === undefined) {
    if (state.pending) await state.pending;
    else {
      let first: ControlReply | undefined;
      const attempt = (async () => {
        try {
          first = await callAuthenticatedControlSocket(request, descriptor);
          state.legacy = first.status === 503 && first.body.error === "Presentation projection unavailable.";
        } catch (error) {
          if (!(error instanceof Error) || error.message !== "Invalid desktop operation arguments.") throw error;
          state.legacy = true;
        }
      })();
      state.pending = attempt;
      try { await attempt; } finally { if (state.pending === attempt) delete state.pending; }
      if (!state.legacy && first) return first;
    }
  }
  if (!state.legacy) return callAuthenticatedControlSocket(request, descriptor);
  const get = (path:string) => callAuthenticatedControlSocket({method:"GET",path,backgroundRefresh:request.backgroundRefresh}, descriptor);
  const [status, health, extra] = await Promise.all([
    get("/api/v1/status"), controlCenter ? get("/api/v1/health") : null,
    view === "tasks" ? get("/api/v1/tasks").catch(() => null) : view === "activity" ? get("/api/v1/activity").catch(() => null) : null,
  ]);
  if(status.status !== 200 || status.body.ok !== true) return status;
  if(controlCenter && (!health || health.status !== 200 || health.body.ok !== true)) throw new Error("Older runtime control status unavailable.");
  return recordOwner({status:200, body:{...status.body, ...(health ? {controlCenter:health.body.controlCenter} : {}),
    ...(extra?.status === 200 && extra.body.ok === true ? view === "tasks" ? {tasks:extra.body.tasks} : {activity:extra.body.events} : {}),
    compatibility:"legacy-development-runtime"}}, descriptor);
}

async function callAuthenticatedControlSocket(request: ControlRequest | {nativeExchange: unknown} | {nativeWorkerExchange:unknown} | {taskReturn:{taskId:string;checkpointRevision:number}}, admitted?:PrivateControlDescriptor): Promise<ControlReply> {
  const descriptor = admitted ?? await readPrivateControlDescriptor();
  const { endpoint } = descriptor;
  const message = JSON.stringify("nativeExchange" in request ? {token: descriptor.token, action: "native-chat.exchange", exchange: request.nativeExchange}
    : "nativeWorkerExchange" in request ? {token:descriptor.token,action:"native-worker.exchange",exchange:request.nativeWorkerExchange}
    : "taskReturn" in request ? {token:descriptor.token,action:"task.return",...request.taskReturn}
    : { token: descriptor.token, action: "control.request", ...request });
  // Serialized JSON bodies are escaped again by the socket envelope. Bound
  // the encoded representation separately from the decoded 256 KiB body.
  if (Buffer.byteLength(message, "utf8") > MAX_REQUEST_BYTES * 2 + 4096) {
    throw new Error("Desktop control request is too large.");
  }
  return await new Promise((resolve, reject) => {
    const socket = net.createConnection(endpoint);
    socket.setEncoding("utf8");
    let settled = false;
    const received: string[] = [];
    let receivedBytes = 0;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(error);
    };
    socket.setTimeout("nativeExchange" in request || "nativeWorkerExchange" in request ? 2_500 : "taskReturn" in request ? 45_000 : 150_000, () => fail(new Error("Desktop control IPC timed out; mutation outcome may be ambiguous.")));
    socket.once("connect", () => socket.write(`${message}\n`));
    socket.on("data", (chunk: string) => {
      if (settled) return;
      // Count each decoded UTF-8 chunk once instead of repeatedly traversing
      // the entire growing response. Preserve the total reply byte bound.
      receivedBytes += Buffer.byteLength(chunk, "utf8");
      if (receivedBytes > MAX_RESPONSE_BYTES) {
        fail(new Error("Desktop control IPC reply is too large.")); return;
      }
      const newline = chunk.indexOf("\n");
      received.push(newline < 0 ? chunk : chunk.slice(0, newline));
      if (newline < 0) return;
      try {
        const envelope: unknown = JSON.parse(received.join(""));
        if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) throw new Error("Invalid desktop control IPC reply.");
        const response = envelope as Record<string, any>;
        if(response.ok!==true)throw Object.assign(new Error(typeof response.error?.message==="string"?response.error.message:"Desktop control IPC request failed."),{code:typeof response.error?.code==="string"?response.error.code:undefined});
        const result = response.result;
        if (!result || typeof result !== "object" || !Number.isInteger(result.status) ||
            !result.body || typeof result.body !== "object" || Array.isArray(result.body)) {
          throw new Error("Invalid desktop control result.");
        }
        settled = true;
        socket.end();
        const reply = { status: result.status, body: result.body };
        resolve("path" in request && request.method === "GET" && isNativeStatusRoute(request.path) ? recordOwner(reply, descriptor) : reply);
      } catch (error) { fail(error instanceof Error ? error : new Error("Invalid desktop control reply.")); }
    });
    socket.once("error", (error) => fail(error));
    const incomplete = () => fail(new Error("Desktop control IPC closed without a result; check before retrying."));
    socket.once("end", incomplete);
    socket.once("close", incomplete);
  });
}
