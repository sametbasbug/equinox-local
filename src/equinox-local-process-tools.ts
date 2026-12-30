import path from "node:path";
import type * as zod from "zod/v4";

type ToolInput = {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
  label?: string;
  expected_ports: number[];
  startup_wait_ms: number;
  state: "all" | "running" | "exited";
  project_id?: string;
  process_id: string;
  cursor?: number;
  until?: "exit" | "change";
  detail?: "compact" | "full";
  output_mode?:"head_tail"|"head"|"tail";
  max_chars: number;
  strip_ansi: boolean;
  query?: string;
  max_matches: number;
  wait_ms: number;
  force: boolean;
  remove: boolean;
  port: number;
  host: "127.0.0.1" | "localhost" | "::1";
  timeout_ms: number;
};
type ToolSchema = {
  inputSchema: Record<string, unknown>;
  annotations: {
    title: string;
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
  description: string;
};
type RegisterTool = (
  name: string,
  config: ToolSchema,
  handler: (input: ToolInput) => Promise<unknown>,
  options?: { projectAware?: boolean; mutationScopes?: string[] },
) => unknown;
type ManagedProcess = { processId: string; running: boolean; [key: string]: unknown };
type ProcessManager = {
  findByPort: (port: number) => unknown[];
  start: (input: Record<string, unknown>) => Promise<{processId: string}>;
  readLogs: (input: {
    processId: string;
    cursor?: number | undefined;
    maxChars: number;
    stripAnsiCodes: boolean;
    waitMs: number;
  }) => Promise<{process: unknown; output: string; nextCursor: number;
    requestedCursor?:number;effectiveCursor?:number;cursorWasDropped?:boolean;cursorWasClamped?:boolean;hasMore?:boolean}>;
  searchLogs: (input: {processId:string;cursor?:number|undefined;maxChars:number;stripAnsiCodes:boolean;waitMs:number;query:string;maxMatches:number}) => Promise<unknown>;
  list: () => ManagedProcess[];
  waitForExit: (input: {processId: string; waitMs: number}) => Promise<unknown>;
  snapshotOutput: (input: {processId: string; maxChars: number; stripAnsiCodes: boolean;preview?:"head_tail"|"head"|"tail"}) => {
    process: ManagedProcess;
    nextCursor: number;
    combinedOutput: string;
    combinedOutputTruncated: boolean;
    combinedOutputDroppedChars: number;
  };
  stop: (input: {processId: string; force: boolean; remove: boolean}) => Promise<unknown>;
};
type PortProbe = (input: {host: string; port: number; timeoutMs: number}) => Promise<unknown>;
type LocalPortInspection = {
  probe: unknown;
  listeners: unknown[];
  lsofError: string | null;
  managedProcesses: unknown[];
  suggestedUrl: string;
};
type PortInspectorOptions = {
  processManager: Pick<ProcessManager, "findByPort">;
  platform?: string;
  probeTcpPortImpl?: PortProbe;
  execFileImpl?: (file: string, args: string[], options: {
    timeout: number;
    maxBuffer: number;
    windowsHide?: boolean;
    env: Record<string, string>;
  }) => Promise<{stdout?: string}>;
};
type ProcessToolsOptions = {
  registerTextTool: RegisterTool;
  z: typeof zod;
  processManager: ProcessManager;
  inspectLocalPort: (input: {port: number; host: string; timeoutMs: number}) => Promise<LocalPortInspection>;
  agentAccess: {terminal: boolean};
  assertStartAllowed?:()=>void;
  safeResolve: (cwd: string) => Promise<string>;
  fsImpl?: Pick<typeof fs, "stat">;
  getActiveProjectId: () => string | null;
  getActiveProjectName: () => string;
  getActiveProjectRoot: () => string | null;
  runtimeEnv?: NodeJS.ProcessEnv;
  buildGenericExecutionEnvironmentImpl?: (input: {
    runtimeEnv: NodeJS.ProcessEnv;
    extraEnv: Record<string, string> | undefined;
    projectId: string | null;
    projectRoot: string | null;
  }) => ReturnType<typeof buildGenericExecutionEnvironment>;
  textResult: (text: string) => unknown;
  errorResult: (error: unknown) => unknown;
};

import fs from "node:fs/promises";

import { buildGenericExecutionEnvironment } from "./equinox-local-generic-execution.js";
import { parseLsofFieldOutput, probeTcpPort } from "./process-manager.js";

export function createLocalPortInspector({
  processManager,
  platform = process.platform,
  probeTcpPortImpl = probeTcpPort,
  execFileImpl,
}: PortInspectorOptions = {} as PortInspectorOptions) {
  return async function inspectLocalPort({
    port,
    host = "127.0.0.1",
    timeoutMs = 1000,
  }: {port: number; host?: string; timeoutMs?: number} = {} as {port:number}) : Promise<LocalPortInspection> {
    const probe = await probeTcpPortImpl({ host, port, timeoutMs });
    let listeners: unknown[] = [];
    let lsofError: string | null = null;

    if (platform !== "win32") {
      try {
        if (typeof execFileImpl !== "function") {
          throw new Error("Local port listener inspection requires execFileImpl on this platform.");
        }
        const { stdout = "" } = await execFileImpl(
          "/usr/sbin/lsof",
          ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpcn"],
          {
            timeout: 5000,
            maxBuffer: 1024 * 1024,
            env: { PATH: "/usr/sbin:/usr/bin:/bin", LC_ALL: "C" },
          },
        );
        listeners = parseLsofFieldOutput(stdout);
      } catch (error) {
        if ((error as {code?: string | number})?.code !== 1) {
          lsofError = error instanceof Error ? error.message : String(error);
        }
      }
    }else{
      try{
        if(typeof execFileImpl!=="function")throw new Error("Local port listener inspection requires execFileImpl.");
        const root=process.env.SystemRoot??process.env.WINDIR;
        if(!root||!path.win32.isAbsolute(root))throw new Error("Windows system directory unavailable.");
        if(!Number.isInteger(port)||port<1||port>65535)throw new Error("Invalid TCP port.");
        const system32=path.win32.join(root,"System32");
        const options={timeout:5000,maxBuffer:1024*1024,windowsHide:true,env:{SystemRoot:root,WINDIR:root,PATH:system32}};
        // Numeric netstat is much faster than a cold NetTCPIP CIM query.
        // Match the listener's unspecified remote endpoint, not a localized state label.
        const {stdout=""}=await execFileImpl(path.win32.join(system32,"netstat.exe"),["-ano"],options);
        const rows:{pid:number;command:string;endpoint:string}[]=[];
        for(const line of stdout.split(/\r?\n/u)){
          const match=line.match(/^\s*TCP\s+(\S+)\s+(?:0\.0\.0\.0:0|\[::\]:0)\s+(.+?)\s+(\d+)\s*$/iu);
          if(match&&match[1]!.endsWith(`:${port}`)&&!/^BOUND$/iu.test(match[2]!.trim())){
            rows.push({pid:Number(match[3]),command:"",endpoint:match[1]!});
          }
        }
        listeners=rows;
        // Only resolve process names if the requested port actually has listeners.
        // Preserve the PID/endpoint evidence if a process exits or name lookup fails.
        if(rows.length){
          const ids=[...new Set(rows.map(row=>row.pid))];
          const script="[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $ErrorActionPreference='Stop'; Get-Process -Id "+ids.join(",")+" -ErrorAction SilentlyContinue | Select-Object Id,ProcessName | ConvertTo-Json -Compress";
          const {stdout:names=""}=await execFileImpl(path.win32.join(system32,"WindowsPowerShell","v1.0","powershell.exe"),["-NoLogo","-NoProfile","-NonInteractive","-Command",script],{...options,timeout:8000});
          const parsed=names.trim()?JSON.parse(names):[];
          const byPid=new Map<number,string>((Array.isArray(parsed)?parsed:[parsed]).map((row:{Id:number;ProcessName:string})=>[row.Id,row.ProcessName]));
          for(const row of rows)row.command=byPid.get(row.pid)??"";
        }
      }catch(error){lsofError=error instanceof Error?error.message:String(error);}
    }

    return {
      probe,
      listeners,
      lsofError,
      managedProcesses: processManager.findByPort(port),
      suggestedUrl: `http://${host === "::1" ? "[::1]" : host}:${port}/`,
    };
  };
}

export function registerProcessTools({
  registerTextTool,
  z,
  processManager,
  inspectLocalPort,
  agentAccess,
  assertStartAllowed=()=>{},
  safeResolve,
  fsImpl = fs,
  getActiveProjectId,
  getActiveProjectName,
  getActiveProjectRoot,
  runtimeEnv = process.env,
  buildGenericExecutionEnvironmentImpl = buildGenericExecutionEnvironment as NonNullable<ProcessToolsOptions["buildGenericExecutionEnvironmentImpl"]>,
  textResult,
  errorResult,
}: ProcessToolsOptions = {} as ProcessToolsOptions) {
  const processJsonResult = (value: unknown) => textResult(JSON.stringify(value));
  // Preserve recovery/ownership-relevant identity and all outcome evidence,
  // including abnormal exit, without repeating a potentially very long argv
  // or immutable timestamps on every cursor poll. Full callers can still ask
  // for the complete original process record.
  const compactProcess=(process:unknown,detail:"compact"|"full",inventory=false)=>{
    if(detail==="full"||!process||typeof process!=="object")return process;
    const row=process as Record<string,unknown>;
    const keys=["processId","projectId","pid","running","exitCode","cursor","baseCursor","droppedChars","outputRetainedUntil"];
    if(inventory)keys.push("label","purpose","cwd","expectedPorts");
    for(const key of ["signal","spawnError"])if(row[key]!==null&&row[key]!==undefined&&row[key]!=="")keys.push(key);
    return Object.fromEntries(keys.filter(key=>row[key]!==undefined).map(key=>[key,row[key]]));
  };
  const compactRead=(result:unknown,detail:"compact"|"full")=>{
    if(detail==="full"||!result||typeof result!=="object"||Array.isArray(result))return result;
    const row=result as Record<string,unknown>;
    return {...row,process:compactProcess(row.process,detail)};
  };
  const fitProcessRead=async(maxChars:number,read:(cap:number,first:boolean,retryCursor?:number)=>Promise<unknown>)=>{
    let cap=maxChars;
    let originalCursor:number|undefined;
    let retryCursor:number|undefined;
    let cursorWasClamped=false;
    let cursorWasDropped=false;
    for(let first=true;;first=false){
      let result=await read(cap,first,retryCursor);
      if(result&&typeof result==="object"&&!Array.isArray(result)){
        const value=result as Record<string,unknown>;
        if(typeof value.requestedCursor==="number"&&Number.isSafeInteger(value.requestedCursor)&&
          typeof value.effectiveCursor==="number"&&Number.isSafeInteger(value.effectiveCursor)){
          originalCursor??=value.requestedCursor;
          // The first read may have clamped an ahead-of-output cursor and
          // waited for new data. A cap retry must reread that actual window,
          // not clamp the original future cursor against a newer end and
          // silently skip the output. Preserve original correction evidence.
          retryCursor=value.effectiveCursor;
          cursorWasClamped ||= value.cursorWasClamped===true;
          cursorWasDropped ||= value.cursorWasDropped===true;
          if(!first)result={...value,requestedCursor:originalCursor,cursorWasDropped,
            ...(cursorWasClamped?{cursorWasClamped:true}:{})};
        }
      }
      if(JSON.stringify(result).length<=950_000)return result;
      if(result&&typeof result==="object"&&!Array.isArray(result)){
        const value=result as Record<string,unknown>;
        if(value.process&&typeof value.process==="object"&&!Array.isArray(value.process)){
          const {command:_command,args:_args,...process}=value.process as Record<string,unknown>;
          const compact={...value,process,processCommandOmitted:true};
          if(JSON.stringify(compact).length<=950_000)return compact;
        }
      }
      if(cap<=1)throw new Error("Process result metadata exceeds transport budget.");
      cap=Math.max(1,Math.floor(cap/2));
    }
  };

  registerTextTool(
    "process_start",
    {
      description:
        "Start one managed non-PTY background process (e.g. dev server or watcher). Returns initial output and a raw nextCursor; hasMore means additional output is already available. Use max_chars to bound the initial page, detail:compact to avoid repeating command metadata, and process_logs to continue. A failed initial observation does not mean the process failed to start; inspect its existing processId instead of starting again.",
      inputSchema: {
        command: z.string().min(1).max(500),
        args: z.array(z.string().max(2000)).max(100).default([]),
        cwd: z.string().default(".").describe("Proje köküne göre göreli başlangıç klasörü"),
        env: z.record(
          z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/u),
          z.string().max(10_000),
        ).optional(),
        label: z.string().min(1).max(100).optional(),
        expected_ports: z.array(z.number().int().min(1).max(65535)).max(16).default([]),
        startup_wait_ms: z.number().int().min(0).max(5000).default(500),
        max_chars: z.number().int().min(1).max(500_000).default(20_000).describe("Initial raw output page limit; use process_logs for more."),
        detail: z.enum(["compact","full"]).default("full").describe("Compact preserves process identity, status and recovery cursors; full retains the complete process record."),
      },
      annotations: {
        title: "Arka plan süreci başlat",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ command, args, cwd, env, label, expected_ports, startup_wait_ms, max_chars=20_000, detail="full" }) => {
      try {
        if (!agentAccess.terminal) {
          throw new Error("Terminal ve süreç erişimi Control Center'da kapalı.");
        }

        const resolvedCwd = await safeResolve(cwd);
        const stats = await fsImpl.stat(resolvedCwd).catch((error:unknown)=>{
          if((error as NodeJS.ErrnoException)?.code==="ENOENT")throw new Error("Process starting directory does not exist. Select an accessible project and an existing relative cwd; no process was started.");
          throw error;
        });
        if (!stats.isDirectory()) {
          throw new Error("Process starting path must be a directory. Set cwd to its containing directory; no process was started.");
        }

        const projectId = getActiveProjectId();
        assertStartAllowed();
        const processInfo = await processManager.start({
          projectId,
          projectName: getActiveProjectName(),
          cwd: resolvedCwd,
          command,
          args,
          env: buildGenericExecutionEnvironmentImpl({
            runtimeEnv,
            extraEnv: env,
            projectId,
            projectRoot: getActiveProjectRoot(),
          }),
          label,
          expectedPorts: expected_ports,
        });

        // After the owner admits a process, failures while reading its first
        // page must not look like a failed launch. Preserve the process ID and
        // make it explicit that only the observation can be retried.
        try {
          const receipt=await fitProcessRead(max_chars,async(cap,first,retryCursor)=>{
            const initialLogs=await processManager.readLogs({
              processId:processInfo.processId,cursor:retryCursor??0,maxChars:cap,stripAnsiCodes:true,
              waitMs:first?startup_wait_ms:0,
            });
            const current=initialLogs.process as ManagedProcess;
            const launchFailed=Boolean(current.spawnError);
            return {
              ok:!launchFailed,
              completed:current.running===false,
              message:launchFailed?"Process launch failed; see spawnError and the existing receipt."
                :current.running===false?"Process started and already exited.":"Arka plan süreci başlatıldı.",
              process:compactProcess(initialLogs.process,detail,true),
              initialOutput:initialLogs.output,
              nextCursor:initialLogs.nextCursor,
              requestedCursor:initialLogs.requestedCursor,
              effectiveCursor:initialLogs.effectiveCursor,
              cursorWasDropped:initialLogs.cursorWasDropped,
              ...(initialLogs.cursorWasClamped?{cursorWasClamped:true}:{}),
              hasMore:initialLogs.hasMore,
              next:"Use process_logs with nextCursor for additional output.",
            };
          });
          return processJsonResult(receipt);
        } catch(error) {
          return processJsonResult({ok:true,status:"uncertain",
            processId:processInfo.processId,process:compactProcess(processInfo,detail,true),
            initialReadError:error instanceof Error?error.message:String(error),
            next:"Process was started; inspect the same processId with process_wait/process_logs. Do not start it again because the initial read failed.",
          });
        }
      } catch (error) {
        return errorResult(error);
      }
    },
    {mutationScopes:[]},
  );

  registerTextTool(
    "process_list",
    {
      description:
        "List managed background and retained completed processes. Filter by state or exact project_id. Use detail:compact for identity, purpose, cwd, status and recovery cursors without long command metadata.",
      inputSchema: {
        state: z.enum(["all", "running", "exited"]).default("all"),
        project_id: z.string().min(1).max(1024).optional().describe("Optional exact process project ID."),
        detail: z.enum(["compact","full"]).default("full"),
      },
      annotations: {
        title: "Arka plan süreçlerini listele",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ state, project_id, detail="full" }) => {
      if (!agentAccess.terminal) return errorResult(new Error("Terminal ve süreç erişimi Control Center’da kapalı."));
      const processes = processManager.list().filter(
        (item) => (project_id===undefined||item.projectId===project_id)&&
          (state === "all" || (state === "running" ? item.running : !item.running)),
      );
      return processJsonResult({ state, count: processes.length, processes:processes.map(item=>compactProcess(item,detail,true)) });
    },
    { projectAware: false },
  );

  registerTextTool(
    "process_logs",
    {
      description:
        "Read retained chronological stdout/stderr using a raw cursor, including truncated completed terminal_exec results. Optional literal query returns matching line previews with raw cursor ranges and explicit truncation; no regex. Use nextCursor to page; cursorWasDropped means lost output, cursorWasClamped means the supplied cursor was ahead of this process. Compact detail preserves identity, cursors and exit/error evidence; full returns the complete process record.",
      inputSchema: {
        process_id: z.string().min(1).max(80),
        cursor: z.number().int().min(0).optional(),
        max_chars: z.number().int().min(1).max(500_000).default(8000),
        strip_ansi: z.boolean().default(true),
        wait_ms: z.number().int().min(0).max(10_000).default(0),
        query: z.string().min(1).max(256).regex(/^[^\r\n\u0000]+$/u).optional().describe("Case-sensitive literal line search within retained memory and temporary disk output."),
        max_matches: z.number().int().min(1).max(100).default(20).describe("Maximum matching lines when query is supplied."),
        detail: z.enum(["compact","full"]).default("full"),
      },
      annotations: {
        title: "Arka plan süreci loglarını oku",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ process_id, cursor, max_chars, strip_ansi, wait_ms, query, max_matches, detail="full" }) => {
      try {
        if (!agentAccess.terminal) throw new Error("Terminal ve süreç erişimi Control Center'da kapalı.");
        return processJsonResult(await fitProcessRead(max_chars,async(cap,first,retryCursor)=>{
          const options={processId:process_id,cursor:retryCursor??cursor,maxChars:cap,stripAnsiCodes:strip_ansi,waitMs:first?wait_ms:0};
          const result=await (query===undefined?processManager.readLogs(options):processManager.searchLogs({...options,query,maxMatches:max_matches}));
          return compactRead(result,detail);
        }));
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false },
  );

  registerTextTool(
    "process_wait",
    {
      description:
        "Yönetilen sonlu bir sürecin tamamlanmasını bounded süre bekler. Bekleme süresi dolarsa süreci öldürmez veya yeniden başlatmaz; aynı process kimliğiyle çalışan durumu ve bounded çıktı snapshot'ını döndürür. Optional cursor returns only unread output; until:change waits for new output or exit. Use nextCursor for successive reads, detail:full for routine process metadata.",
      inputSchema: {
        process_id: z.string().min(1).max(80),
        wait_ms: z.number().int().min(0).max(120_000).default(30_000),
        max_chars: z.number().int().min(1).max(500_000).default(8000),
        strip_ansi: z.boolean().default(true),
        cursor:z.number().int().min(0).optional().describe("Only return output after this raw cursor."),
        until:z.enum(["exit","change"]).default("exit").describe("Wait for exit or for new output/exit; change requires cursor."),
        detail:z.enum(["compact","full"]).default("compact"),
        output_mode:z.enum(["head_tail","head","tail"]).default("head_tail").describe("Snapshot preview mode when no cursor is supplied."),
      },
      annotations: {
        title: "Yönetilen sürecin tamamlanmasını bekle",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ process_id, wait_ms, max_chars, strip_ansi,cursor,until="exit",detail="compact",output_mode="head_tail" }) => {
      try {
        if (!agentAccess.terminal) throw new Error("Terminal ve süreç erişimi Control Center'da kapalı.");
        if(until==="change"&&cursor===undefined)throw new Error("process_wait until:change requires a raw cursor.");
        if(until==="exit")await processManager.waitForExit({processId:process_id,waitMs:wait_ms});
        if(cursor!==undefined){
          return processJsonResult(await fitProcessRead(max_chars,async(cap,first,retryCursor)=>{
            const readCursor=retryCursor??cursor;
            const delta=await processManager.readLogs({processId:process_id,cursor:readCursor,maxChars:cap,stripAnsiCodes:strip_ansi,
              waitMs:first&&until==="change"?wait_ms:0});
            const row=delta.process as ManagedProcess;
            const completed=row.running===false;
            return {...delta,ok:true,completed,waitExpired:!completed&&wait_ms>0&&(until==="exit"||delta.nextCursor===readCursor||delta.cursorWasClamped===true&&delta.nextCursor===delta.effectiveCursor),
              process:compactProcess(row,detail)};
          }));
        }
        return processJsonResult(await fitProcessRead(max_chars,async(cap)=>{
          const snapshot=processManager.snapshotOutput({processId:process_id,maxChars:cap,stripAnsiCodes:strip_ansi,preview:output_mode});
          const completed=snapshot.process.running===false;
          return {ok:true,completed,waitExpired:!completed&&wait_ms>0,process:compactProcess(snapshot.process,detail),
            nextCursor:snapshot.nextCursor,combinedOutput:snapshot.combinedOutput,
            combinedOutputTruncated:snapshot.combinedOutputTruncated,combinedOutputDroppedChars:snapshot.combinedOutputDroppedChars};
        }));
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false },
  );

  registerTextTool(
    "process_stop",
    {
      description:
        "Equinox Local tarafından başlatılmış arka plan sürecini ve onun süreç grubunu durdurur. Önce SIGTERM, gerekirse SIGKILL kullanır; kapanan kayıt isteğe bağlı silinebilir.",
      inputSchema: {
        process_id: z.string().min(1).max(80),
        force: z.boolean().default(false),
        remove: z.boolean().default(false),
      },
      annotations: {
        title: "Arka plan sürecini durdur",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ process_id, force, remove }) => {
      try {
        if (!agentAccess.terminal) throw new Error("Terminal ve süreç erişimi Control Center’da kapalı.");
        return processJsonResult({
          ok: true,
          process: await processManager.stop({
            processId: process_id,
            force,
            remove,
          }),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false, mutationScopes: ["process-session"] },
  );

  registerTextTool(
    "port_status",
    {
      description:
        "Yerel loopback üzerindeki tek bir TCP portunun dinlenip dinlenmediğini ölçer; işletim sistemi dinleyici kanıtını ve Equinox Local tarafından o porta bağlanmış yönetilen süreçleri gösterir.",
      inputSchema: {
        port: z.number().int().min(1).max(65535),
        host: z.enum(["127.0.0.1", "localhost", "::1"]).default("127.0.0.1"),
        timeout_ms: z.number().int().min(100).max(5000).default(1000),
      },
      annotations: {
        title: "Yerel TCP portunu denetle",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ port, host, timeout_ms }) => {
      try {
        return processJsonResult({
          ok: true,
          ...(await inspectLocalPort({ port, host, timeoutMs: timeout_ms })),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false },
  );


}
