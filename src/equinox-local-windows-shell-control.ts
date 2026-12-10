import net from "node:net";

export const EQUINOX_LOCAL_WINDOWS_SHELL_PIPE = String.raw`\\.\pipe\EquinoxLocal.WindowsShell.Reopen`;
const DEFAULT_TIMEOUT_MS = 3_000;
const DEFAULT_ACK_TIMEOUT_MS = 140_000;
type ShellConnect = (options: {path:string}) => net.Socket;
type ShellOptions = Readonly<{
  platform?:string;
  connectImpl?:ShellConnect;
  timeoutMs?:number;
}>;
type OneWayRequest<R> = Readonly<{
  platform:string;
  connectImpl:ShellConnect;
  timeoutMs:number;
  command:string;
  platformError:string;
  timeoutBoundsError:string;
  timeoutError:string;
  connectionError:string;
  result:()=>R;
}>;
type AckRequest<R> = Readonly<{
  connectImpl:ShellConnect;
  timeoutMs:number;
  command:string;
  timeoutError:string;
  connectionError:string;
  replyBoundError:string;
  refusalPrefix:string;
  invalidReplyError:string;
  result:()=>R;
}>;


function requestOneWayShellCommand<R>({
  platform,
  connectImpl,
  timeoutMs,
  command,
  platformError,
  timeoutBoundsError,
  timeoutError,
  connectionError,
  result,
}:OneWayRequest<R>):Promise<R> {
  if (platform !== "win32") throw new Error(platformError);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 250 || timeoutMs > 15_000) {
    throw new Error(timeoutBoundsError);
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const socket = connectImpl({ path: EQUINOX_LOCAL_WINDOWS_SHELL_PIPE });
    const finish = (error?:Error):void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeAllListeners("error");
      socket.removeAllListeners("connect");
      if (error) reject(error);
      else resolve(result());
    };
    const timer = setTimeout(() => {
      socket.destroy();
      finish(new Error(timeoutError));
    }, timeoutMs);
    socket.once("error", (error) => finish(new Error(`${connectionError}${error.message}`)));
    socket.once("connect", () => {
      socket.end(command, () => finish());
    });
  });
}

function requestAcknowledgedShellCommand<R>({
  connectImpl,
  timeoutMs,
  command,
  timeoutError,
  connectionError,
  replyBoundError,
  refusalPrefix,
  invalidReplyError,
  result,
}:AckRequest<R>):Promise<R> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let response = "";
    let receiptSent = false;
    let replyError: Error | undefined;
    const socket = connectImpl({ path: EQUINOX_LOCAL_WINDOWS_SHELL_PIPE });
    const finish = (error?:Error):void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.on("error", () => {});
      socket.destroy?.();
      if (error) reject(error);
      else resolve(result());
    };
    const timer = setTimeout(() => finish(new Error(timeoutError)), timeoutMs);
    socket.setEncoding?.("utf8");
    socket.once("error", (error) => finish(new Error(`${connectionError}${error.message}`)));
    socket.on("data", (chunk) => {
      response += String(chunk);
      if (response.length > 512) { finish(new Error(replyBoundError)); return; }
      let newline: number;
      while ((newline = response.indexOf("\n")) >= 0) {
        const line = response.slice(0, newline).trim();
        response = response.slice(newline + 1);
        if (receiptSent) {
          finish(line === "confirmed" ? replyError : new Error(invalidReplyError));
          return;
        }
        if (line.startsWith("error:")) replyError = new Error(`${refusalPrefix}${line.slice(6, 306)}`);
        else if (line !== "ok") { finish(new Error(invalidReplyError)); return; }
        receiptSent = true;
        socket.write("received\n", error => { if (error) finish(error); });
      }
    });
    socket.once("end", () => finish(new Error(invalidReplyError)));
    socket.once("close", () => finish(new Error(invalidReplyError)));
    socket.once("connect", () => socket.write(command));
  });
}

export async function requestWindowsShellRuntimeRestart({
  platform = process.platform,
  connectImpl = net.createConnection,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}:ShellOptions = {}) {
  return await requestOneWayShellCommand({
    platform,
    connectImpl,
    timeoutMs,
    command: "restart-runtime\n",
    platformError: "Windows shell runtime restart is available only on Windows.",
    timeoutBoundsError: "Windows shell restart timeout is out of bounds.",
    timeoutError: "Equinox Local Windows shell did not accept the runtime restart request in time.",
    connectionError: "Equinox Local Windows shell restart request failed: ",
    result: () => Object.freeze({ requested: true }),
  });
}

export async function requestWindowsShellUpdateShutdown({
  platform = process.platform,
  connectImpl = net.createConnection,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}:ShellOptions = {}) {
  return await requestOneWayShellCommand({
    platform,
    connectImpl,
    timeoutMs,
    command: "shutdown-for-update\n",
    platformError: "Windows shell update shutdown is available only on Windows.",
    timeoutBoundsError: "Windows shell update shutdown timeout is out of bounds.",
    timeoutError: "Equinox Local Windows shell did not accept the update shutdown request in time.",
    connectionError: "Equinox Local Windows update shutdown request failed: ",
    result: () => Object.freeze({ requested: true }),
  });
}

export async function requestWindowsShellManagedUninstall(removeUserData:unknown, {
  platform = process.platform,
  connectImpl = net.createConnection,
  timeoutMs = DEFAULT_ACK_TIMEOUT_MS,
}:ShellOptions = {}) {
  if (platform !== "win32") throw new Error("Windows managed uninstall handoff is available only on Windows.");
  if (typeof removeUserData !== "boolean") throw new Error("Windows managed uninstall requires an explicit data policy.");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 250 || timeoutMs > 145_000) throw new Error("Windows managed uninstall handoff timeout is out of bounds.");
  const mode = removeUserData ? "remove-user-data" : "preserve-user-data";
  return await requestAcknowledgedShellCommand({
    connectImpl,
    timeoutMs,
    command: `uninstall:${mode}\n`,
    timeoutError: "Equinox Local Windows shell did not acknowledge the managed uninstall handoff in time.",
    connectionError: "Equinox Local Windows uninstall handoff failed: ",
    replyBoundError: "Equinox Local Windows uninstall handoff reply exceeded the bound.",
    refusalPrefix: "Equinox Local Windows uninstall handoff was refused: ",
    invalidReplyError: "Equinox Local Windows uninstall handoff returned an invalid reply.",
    result: () => Object.freeze({ requested: true, removeUserData }),
  });
}
