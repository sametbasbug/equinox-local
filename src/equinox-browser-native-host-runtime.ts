import net from "node:net";
import {browserPipeNonce,browserPipeProof,matchesBrowserPipeProof,isBrowserPipeNonce,readBrowserPipeSession,type BrowserPipeSession} from "./equinox-browser-ipc-auth.js";

type BridgeEndpoint = {
  kind: "unix" | "named-pipe" | string;
  endpoint: string;
  implemented: boolean;
};
type NativeHostFatal = {
  code: number;
  reason: string;
  [detail: string]: unknown;
};
type NativeHostOptions = {
  bridgeEndpoint?: BridgeEndpoint | null;
  socketPath?: string | null;
  origin?: string | null;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  errorOutput?: NodeJS.WritableStream;
  reconnectDelayMs?: number;
  createConnection?: (target: string) => net.Socket;
  onFatal?: (reason: NativeHostFatal) => void;
  maxBridgeLineBytes?: number;
  maxOutboundQueueMessages?: number;
  maxOutboundQueueBytes?: number;
  maxNativeOutputQueueBytes?: number;
};
type QueuedLine = {line: string; bytes: number};
type RuntimeSnapshot = {
  started: boolean;
  connected: boolean;
  closing: boolean;
  queuedMessages: number;
  queuedBytes: number;
  nativeOutputQueuedBytes: number;
  cachedExtensionHello: boolean;
  reconnectScheduled: boolean;
};
type NativeHostRuntime = {
  start: () => RuntimeSnapshot;
  close: () => void;
  snapshot: () => RuntimeSnapshot;
};

export const MAX_NATIVE_MESSAGE_BYTES = 64 * 1024 * 1024;
export const MAX_BRIDGE_LINE_BYTES = 72 * 1024 * 1024;
export const MAX_OUTBOUND_QUEUE_MESSAGES = 256;
export const MAX_OUTBOUND_QUEUE_BYTES = 72 * 1024 * 1024;
// Chrome permits at most 1 MiB per host-to-extension frame. The logical
// message budget remains unchanged; base64 fragments need 4/3 wire overhead.
const MAX_NATIVE_OUTPUT_FRAME_BYTES = 1024 * 1024;
const NATIVE_CHUNK_BYTES = 700 * 1024;
export const MAX_NATIVE_OUTPUT_QUEUE_BYTES = 90 * 1024 * 1024;

export function createEquinoxBrowserNativeHostRuntime({
  bridgeEndpoint = null,
  socketPath = null,
  origin = null,
  input = process.stdin,
  output = process.stdout,
  errorOutput = process.stderr,
  reconnectDelayMs = 750,
  createConnection = (target) => net.createConnection(target),
  onFatal = () => {},
  maxBridgeLineBytes = MAX_BRIDGE_LINE_BYTES,
  maxOutboundQueueMessages = MAX_OUTBOUND_QUEUE_MESSAGES,
  maxOutboundQueueBytes = MAX_OUTBOUND_QUEUE_BYTES,
  maxNativeOutputQueueBytes = MAX_NATIVE_OUTPUT_QUEUE_BYTES,
}: NativeHostOptions = {}): NativeHostRuntime {
  const endpoint = bridgeEndpoint ?? (socketPath
    ? Object.freeze({ kind: "unix", endpoint: socketPath, implemented: true })
    : null);
  if (!endpoint || typeof endpoint.endpoint !== "string" || !endpoint.endpoint) throw new Error("bridgeEndpoint is required");
  if (!new Set(["unix", "named-pipe"]).has(endpoint.kind)) throw new Error("bridgeEndpoint kind is unsupported");
  if (endpoint.implemented !== true) throw new Error(`Bridge IPC endpoint ${endpoint.kind} is not implemented.`);

  let socket: net.Socket | null = null;
  let socketLineChunks: Buffer[] = [];
  let socketLineBytes = 0;
  const nativeHeader = Buffer.alloc(4);
  let nativeHeaderBytes = 0;
  let nativePayload: Buffer | null = null;
  let nativePayloadBytes = 0;
  let connected = false;
  let connecting=false;
  let authTimer:ReturnType<typeof setTimeout>|null=null;
  let pipeSession:BrowserPipeSession|null=null;
  let clientNonce:string|null=null;
  let helloProven=false;
  let closing = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let started = false;
  const outboundQueue: QueuedLine[] = [];
  let outboundQueueBytes = 0;
  let socketBackpressured = false;
  const nativeOutputQueue: Buffer[] = [];
  let nativeOutputQueueBytes = 0;
  let nativeOutputBackpressured = false;
  let lastExtensionHello: Record<string, unknown> | null = null;
  let nativeTransferId = 0;
  let reportedConnection: boolean | null = null;

  function log(message: string): void {
    errorOutput.write(`[Equinox Browser Host] ${message}\n`);
  }

  function failClosed(reason: string, details: Record<string, unknown> = {}): void {
    if (closing) return;
    log(reason);
    try {
      onFatal({ code: 2, reason, ...details });
    } catch {
      // Fatal reporting must not prevent fail-closed shutdown.
    }
    input.pause?.();
    close();
  }

  function enqueueNativeFrame(frame: Buffer): boolean {
    if (nativeOutputQueueBytes + frame.length > maxNativeOutputQueueBytes) {
      failClosed("native-output-overflow", {
        queuedBytes: nativeOutputQueueBytes,
        frameBytes: frame.length,
      });
      return false;
    }
    nativeOutputQueue.push(frame);
    nativeOutputQueueBytes += frame.length;
    return true;
  }

  function flushNativeOutputQueue(): void {
    if (closing || nativeOutputBackpressured) return;
    while (nativeOutputQueue.length > 0) {
      const frame = nativeOutputQueue.shift()!;
      nativeOutputQueueBytes -= frame.length;
      if (!output.write(frame)) {
        nativeOutputBackpressured = true;
        break;
      }
    }
  }

  function writeFrame(payload: Buffer): boolean {
    if (closing) return false;
    if (payload.length > MAX_NATIVE_OUTPUT_FRAME_BYTES) {
      failClosed("native-output-frame-too-large", { length: payload.length });
      return false;
    }
    const header = Buffer.allocUnsafe(4);
    header.writeUInt32LE(payload.length, 0);
    const frame = Buffer.concat([header, payload]);
    if (nativeOutputBackpressured || nativeOutputQueue.length > 0) return enqueueNativeFrame(frame);
    if (!output.write(frame)) nativeOutputBackpressured = true;
    return true;
  }

  function writeNative(message: unknown): void {
    if (closing) return;
    const payload = Buffer.from(JSON.stringify(message), "utf8");
    if (payload.length <= MAX_NATIVE_OUTPUT_FRAME_BYTES) {
      writeFrame(payload);
      return;
    }
    const envelope = message as {type?:unknown;id?:unknown};
    if (payload.length > MAX_NATIVE_MESSAGE_BYTES || lastExtensionHello?.nativeChunks !== 1) {
      const reason = payload.length > MAX_NATIVE_MESSAGE_BYTES
        ? "Native Messaging logical message exceeds its existing limit."
        : "Update Equinox Browser to transfer this large message.";
      // Older extensions must never receive an oversized Chrome frame. Return
      // a definitive failure to the original caller without replaying its work.
      if (typeof envelope.id === "string" || typeof envelope.id === "number") {
        if (envelope.type === "command") {
          sendSocket({type:"extension.message",message:{type:"response",id:envelope.id,ok:false,error:{message:reason}}});
          return;
        }
        if (envelope.type === "extension.response") {
          writeNative({type:"extension.response",id:envelope.id,ok:false,error:{message:reason}});
          return;
        }
      }
      failClosed("unsupported-large-native-message", { length: payload.length });
      return;
    }
    const transfer = String(++nativeTransferId);
    const total = Math.ceil(payload.length / NATIVE_CHUNK_BYTES);
    for (let index=0; index<total; index++) {
      const data=payload.subarray(index*NATIVE_CHUNK_BYTES,(index+1)*NATIVE_CHUNK_BYTES).toString("base64");
      if(!writeFrame(Buffer.from(JSON.stringify({type:"host.chunk",transfer,index,total,bytes:payload.length,data}),"utf8")))return;
    }
  }

  function publishConnection(value:boolean,force=false):void {
    if(!force&&reportedConnection===value)return;
    reportedConnection=value;
    writeNative({type:"host.status",localConnected:value});
  }

  function queueSocketLine(line: string, { front = false }: {front?: boolean} = {}): boolean {
    const bytes = Buffer.byteLength(line, "utf8");
    if (bytes > maxBridgeLineBytes) {
      failClosed("bridge-message-too-large", { length: bytes });
      return false;
    }
    if (outboundQueue.length >= maxOutboundQueueMessages || outboundQueueBytes + bytes > maxOutboundQueueBytes) {
      // Never discard an earlier frame: partial responses cannot be recovered
      // by the receiving bridge. Close explicitly on bounded queue overflow.
      failClosed("bridge-queue-overflow", { queuedBytes: outboundQueueBytes, lineBytes: bytes });
      return false;
    }
    if (front) outboundQueue.unshift({ line, bytes });
    else outboundQueue.push({ line, bytes });
    outboundQueueBytes += bytes;
    return true;
  }

  function writeSocketLineDirect(line: string): boolean {
    const bytes = Buffer.byteLength(line, "utf8");
    if (bytes > maxBridgeLineBytes) {
      failClosed("bridge-message-too-large", { length: bytes });
      return false;
    }
    if (!connected || !socket || socket.destroyed || socketBackpressured) return false;
    if (!socket.write(line)) { socketBackpressured = true; input.pause?.(); }
    return true;
  }

  function sendSocket(message: unknown): void {
    const line = `${JSON.stringify(message)}\n`;
    if (outboundQueue.length === 0 && writeSocketLineDirect(line)) return;
    queueSocketLine(line);
  }

  function flushQueue(): void {
    if (!connected || !socket || socket.destroyed || socketBackpressured) return;
    while (outboundQueue.length > 0) {
      const queued = outboundQueue.shift()!;
      outboundQueueBytes -= queued.bytes;
      if (!socket.write(queued.line)) {
        socketBackpressured = true;
        input.pause?.();
        break;
      }
    }
  }

  function handleSocketLine(line: string): void {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch (error) {
      log(`Invalid bridge JSON: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if(pipeSession&&!connected){
      if(message?.type==="host.challenge.reply"&&!helloProven&&clientNonce&&message.client===clientNonce&&isBrowserPipeNonce(message.server)&&matchesBrowserPipeProof(message.proof,browserPipeProof(pipeSession.secret,"server",clientNonce,message.server))){
        helloProven=true;
        socket?.write(JSON.stringify({type:"host.hello",origin,pid:process.pid,version:1,proof:browserPipeProof(pipeSession.secret,"client",clientNonce,message.server)})+"\n");return;
      }
      if(message?.type==="host.authenticated"&&helloProven){finishConnection();return;}
      socket?.destroy();return;
    }
    if (connected&&message?.type === "host.send" && message.message) writeNative(message.message);
  }

  function handleSocketChunk(chunk: Buffer, nextSocket: net.Socket): void {
    let offset = 0;
    while (offset < chunk.length && !closing && socket === nextSocket && !nextSocket.destroyed) {
      const newline = chunk.indexOf(0x0a, offset);
      const end = newline < 0 ? chunk.length : newline;
      const piece = chunk.subarray(offset, end);
      if (socketLineBytes + piece.length > (pipeSession&&!connected?2048:maxBridgeLineBytes)) {
        log(`Bridge line exceeded ${maxBridgeLineBytes} bytes; reconnecting.`);
        nextSocket.destroy();
        return;
      }
      if (piece.length > 0) {
        socketLineChunks.push(piece);
        socketLineBytes += piece.length;
      }
      if (newline < 0) return;
      const line = socketLineChunks.length === 0
        ? ""
        : Buffer.concat(socketLineChunks, socketLineBytes).toString("utf8");
      socketLineChunks = [];
      socketLineBytes = 0;
      handleSocketLine(line);
      offset = newline + 1;
    }
  }

  function scheduleBridgeReconnect(): void {
    if (closing || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectBridge();
    }, reconnectDelayMs);
  }

  function finishConnection(){
    if(authTimer)clearTimeout(authTimer);authTimer=null;
    connected=true;socketBackpressured=false;
    publishConnection(true);
    if(!pipeSession)writeSocketLineDirect(JSON.stringify({type:"host.hello",origin,pid:process.pid,version:1})+"\n");
    if(lastExtensionHello){const line=JSON.stringify({type:"extension.message",message:lastExtensionHello})+"\n";if(!writeSocketLineDirect(line))queueSocketLine(line,{front:true});}
    flushQueue();
    if (!closing && !socketBackpressured) input.resume?.();
  }
  async function connectBridge():Promise<void>{
    if(closing||connecting||connected||(socket&&!socket.destroyed))return;
    connecting=true;
    try{pipeSession=endpoint!.kind==="named-pipe"?await readBrowserPipeSession(endpoint!.endpoint):null;}
    catch{connecting=false;scheduleBridgeReconnect();return;}
    connecting=false;if(closing)return;
    let nextSocket:net.Socket;
    try{nextSocket=createConnection(pipeSession?.endpoint??endpoint!.endpoint);}catch{scheduleBridgeReconnect();return;}
    socket=nextSocket;
    nextSocket.on("connect",()=>{
      if(!pipeSession){finishConnection();return;}
      clientNonce=browserPipeNonce();helloProven=false;
      authTimer=setTimeout(()=>nextSocket.destroy(),5000);authTimer.unref?.();
      nextSocket.write(JSON.stringify({type:"host.challenge",client:clientNonce})+"\n");
    });

    nextSocket.on("data", (chunk) => handleSocketChunk(Buffer.from(chunk), nextSocket));

    nextSocket.on("drain", () => {
      if (socket !== nextSocket) return;
      socketBackpressured = false;
      flushQueue();
      if (!closing && !socketBackpressured) input.resume?.();
    });

    nextSocket.on("error", (error: Error) => {
      if (!closing) log(`Bridge socket error: ${error.message}`);
    });

    nextSocket.on("close", () => {
      if (socket === nextSocket) {
        if(authTimer)clearTimeout(authTimer);authTimer=null;pipeSession=null;clientNonce=null;helloProven=false;
        connected = false;
        socket = null;
        socketBackpressured = false;
        socketLineChunks = [];
        socketLineBytes = 0;
        publishConnection(false);
        if (!closing) input.resume?.();
      }
      scheduleBridgeReconnect();
    });
  }

  function handleNativePayload(payload: Buffer): void {
    let message;
    try {
      message = JSON.parse(payload.toString("utf8"));
    } catch (error) {
      log(`Invalid extension JSON: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if (message?.type === "extension.hello") {
      lastExtensionHello = message;
      publishConnection(connected,true);
      if (connected) sendSocket({ type: "extension.message", message });
      return;
    }
    sendSocket({ type: "extension.message", message });
  }

  function onInputData(chunk: Buffer | string): void {
    const inputChunk = Buffer.from(chunk);
    let offset = 0;
    while (offset < inputChunk.length && !closing) {
      if (nativePayload === null) {
        const neededHeader = 4 - nativeHeaderBytes;
        const copiedHeader = Math.min(neededHeader, inputChunk.length - offset);
        inputChunk.copy(nativeHeader, nativeHeaderBytes, offset, offset + copiedHeader);
        nativeHeaderBytes += copiedHeader;
        offset += copiedHeader;
        if (nativeHeaderBytes < 4) continue;
        const length = nativeHeader.readUInt32LE(0);
        nativeHeaderBytes = 0;
        if (length > MAX_NATIVE_MESSAGE_BYTES) {
          failClosed("message-too-large", { length });
          return;
        }
        nativePayload = Buffer.allocUnsafe(length);
        nativePayloadBytes = 0;
        if (length === 0) {
          handleNativePayload(nativePayload);
          nativePayload = null;
          continue;
        }
      }

      const neededPayload = nativePayload.length - nativePayloadBytes;
      const copiedPayload = Math.min(neededPayload, inputChunk.length - offset);
      inputChunk.copy(nativePayload, nativePayloadBytes, offset, offset + copiedPayload);
      nativePayloadBytes += copiedPayload;
      offset += copiedPayload;
      if (nativePayloadBytes === nativePayload.length) {
        const payload = nativePayload;
        nativePayload = null;
        nativePayloadBytes = 0;
        handleNativePayload(payload);
      }
    }
  }

  function start(): RuntimeSnapshot {
    if (started) return snapshot();
    started = true;
    // Keep stream errors handled even after teardown: a pending write can
    // report EPIPE after a disconnect.
    input.on("error",()=>failClosed("native-input-error"));
    output.on("error",()=>failClosed("native-output-error"));
    errorOutput.on("error",()=>{});
    input.on("data", onInputData);
    input.on("end", close);
    output.on?.("drain", () => {
      nativeOutputBackpressured = false;
      flushNativeOutputQueue();
    });
    publishConnection(false);
    connectBridge();
    return snapshot();
  }

  function close(): void {
    if (closing) return;
    closing = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if(authTimer)clearTimeout(authTimer);authTimer=null;pipeSession=null;
    reconnectTimer = null;
    input.off?.("data", onInputData);
    input.off?.("end", close);
    input.pause?.();
    nativePayload=null;
    nativePayloadBytes=0;
    nativeHeaderBytes=0;
    nativeOutputQueue.length=0;
    nativeOutputQueueBytes=0;
    outboundQueue.length=0;
    outboundQueueBytes=0;
    socketLineChunks=[];
    socketLineBytes=0;
    socket?.destroy();
    socket = null;
    connected = false;
  }

  function snapshot(): RuntimeSnapshot {
    return {
      started,
      connected,
      closing,
      queuedMessages: outboundQueue.length,
      queuedBytes: outboundQueueBytes,
      nativeOutputQueuedBytes: nativeOutputQueueBytes,
      cachedExtensionHello: Boolean(lastExtensionHello),
      reconnectScheduled: Boolean(reconnectTimer),
    };
  }

  return { start, close, snapshot };
}
