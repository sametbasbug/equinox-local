import type * as Zod from "zod/v4";

// The process owner and PTY manager remain whole JavaScript modules. These
// contracts describe only calls made by this registration adapter.
type ManagedProcess = {
  processId: string;
  running: boolean;
  purpose?: string;
  projectId?: string;
  cwd?: string;
  command?: string;
  args?: string[];
  exitCode?: number | null;
  signal?: string | null;
  spawnError?: string | null;
};
type ProcessSnapshot = {
  process: ManagedProcess;
  nextCursor?: number;
  outputHash?:string;
  stdout?: string; stderr?: string; combinedOutput?: string;
  stdoutTruncated?: boolean;stderrTruncated?: boolean;combinedOutputTruncated?: boolean;
  stdoutDroppedChars?: number;stderrDroppedChars?: number;combinedOutputDroppedChars?: number;
};
type ProcessOwner = {
  list: () => ManagedProcess[];
  start: (options: {
    projectId: string;projectName: string;cwd: string;command: string;args: string[];
    purpose: string;env: Record<string, string>;label: string;expectedPorts: number[];
  }) => Promise<ManagedProcess>;
  waitForExit: (options: {processId: string;waitMs: number}) => Promise<unknown>;
  snapshotOutput: (options: {processId: string;maxChars: number;stripAnsiCodes: boolean;preview?:"head_tail"|"head"|"tail"}) => ProcessSnapshot;
  stop: (options: {processId: string;remove: boolean}) => Promise<unknown>;
  retainCompletedOutput: (processId:string) => unknown;
  compareOutput?:(options:{processId:string;baselineProcessId:string;maxChars:number})=>{available:boolean;reason?:string;[key:string]:unknown};
};
type TerminalSession = {sessionId:string;cursor:number;[key:string]:unknown};
type TerminalRead = {session:TerminalSession;requestedCursor:number;effectiveCursor:number;cursorWasDropped:boolean;cursorWasClamped?:boolean;nextCursor:number;hasMore:boolean;output:string};
type TerminalAfterRead = {cursor?:number;max_chars:number;strip_ansi:boolean;wait_ms:number;settle_ms?:number};
type TerminalInitialInput = {data:string;key?:string;clean_shell?:true;ready_wait_ms?:number};
type TerminalInputReceipt={
  session:TerminalSession|null;beforeCursor:number;status:"sent"|"not_sent"|"partial"|"uncertain";
  dataAccepted:boolean;keyAccepted:boolean;error?:string;uncertainPart?:"data"|"key";
};
type TerminalManager = {
  start: (options: {
    projectId: string;projectName: string;cwd: string;shell: string;shellArgs: string[];
    env: Record<string, string>;cols: number;rows: number;label?: string | undefined;
    initialInputToken?:string;promptReadyMarker?:string;
  }) => Promise<TerminalSession>;
  list: () => unknown[];
  getCursor: (sessionId:string) => number;
  read: (options: {sessionId: string;cursor?: number | undefined;maxChars: number;stripAnsiCodes: boolean;waitMs: number}) => Promise<TerminalRead>;
  writeChecked: (options:{sessionId:string;data:string;key?:string | undefined;assertAllowed:()=>void})=>TerminalInputReceipt;
  writeInitial: (options:{sessionId:string;token:string;data:string;key?:string | undefined;assertAllowed:()=>void;readyWaitMs:number})=>Promise<TerminalInputReceipt>;
  resize: (options: {sessionId: string;cols: number;rows: number}) => unknown;
  stop: (options: {sessionId: string;force: boolean;remove: boolean}) => Promise<unknown>;
};
type TerminalToolArguments = {
  command: string;
  shell: string;
  cwd: string;
  wait_ms: number;
  max_output_chars: number;
  retain_output: boolean;
  output_mode?:"head_tail"|"head"|"tail";
  if_output_hash?:string;
  compare_to_process_id?:string;
  detail?: "compact" | "full" | "minimal";
  after?: TerminalAfterRead;
  initial_input?: TerminalInitialInput;
  session_id: string;
  cursor?: number | undefined;
  max_chars: number;
  strip_ansi: boolean;
  data: string;
  key?: string | undefined;
  cols: number;
  rows: number;
  label?: string | undefined;
  force: boolean;
  remove: boolean;
};
type ToolHandler = (args: TerminalToolArguments) => Promise<unknown>;
type RegisterTextTool = (name: string, definition: {
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, unknown>;
}, handler: ToolHandler, options?: {projectAware?: boolean;mutationScopes?: string[]}) => unknown;
type RecordTerminalEvent = {
  component: string;type: string;severity: string;status: string;projectId: string;
  message: string;details: Record<string, unknown>;
};
type TerminalToolOptions = {
  platform?: string;
  arch?: string;
  registerTextTool: RegisterTextTool;
  z: typeof Zod;
  terminalManager: TerminalManager;
  processManager: ProcessOwner;
  agentAccess: {terminal: boolean};
  assertStartAllowed?:()=>void;
  assertInputAllowed?:()=>void;
  safeResolve: (path: string) => Promise<string>;
  fsImpl?: Pick<typeof fs, "stat">;
  getActiveProjectId: () => string;
  getActiveProjectName: () => string;
  getActiveProjectRoot: () => string;
  runtimeEnv?: NodeJS.ProcessEnv;
  powerShell7StatFile?: typeof lstatSync;
  buildGenericExecutionEnvironmentImpl?: typeof buildGenericExecutionEnvironment;
  now?: () => number;
  recordEvent?: ((event: RecordTerminalEvent) => Promise<unknown> | unknown) | null;
  onPromoted?: (processId:string)=>void;
  textResult: (content: string) => unknown;
  errorResult: (error: unknown) => unknown;
};

import fs from "node:fs/promises";
import {randomUUID} from "node:crypto";

import { TERMINAL_KEYS } from "./terminal-manager.js";
import { buildGenericExecutionEnvironment } from "./equinox-local-generic-execution.js";
import { equinoxLocalFiniteShell, equinoxLocalInteractiveShells } from "./equinox-local-platform.js";
import { lstatSync } from "node:fs";

export function registerTerminalTools({
  platform = process.platform,
  arch = process.arch,
  registerTextTool,
  z,
  terminalManager,
  processManager,
  agentAccess,
  assertStartAllowed=()=>{},
  assertInputAllowed=()=>{},
  safeResolve,
  fsImpl = fs,
  getActiveProjectId,
  getActiveProjectName,
  getActiveProjectRoot,
  runtimeEnv = process.env,
  powerShell7StatFile = lstatSync,
  buildGenericExecutionEnvironmentImpl = buildGenericExecutionEnvironment,
  now = () => Date.now(),
  recordEvent = null,
  onPromoted = () => {},
  textResult,
  errorResult,
}: TerminalToolOptions = {} as TerminalToolOptions): void {
  const finiteShell = equinoxLocalFiniteShell({ platform, arch, env: runtimeEnv });
  const finiteShellNames = platform === "win32" ? ["powershell", "pwsh", "cmd"] : ["zsh"];
  const finiteDefaultShell = platform === "win32" ? "powershell" : "zsh";
  const windowsShellGuide = platform === "win32"
    ? " Windows: PowerShell 5.1 (default), optional installed PowerShell 7 (pwsh), or cmd (CMD syntax only). If a native EXE fails in PS5 (including '&'), inspect the error and use cmd or process_start; do not repeat the same failing command or launch visible console windows."
    : "";
  const interactiveShells = equinoxLocalInteractiveShells({ platform, arch, env: runtimeEnv, statFile: powerShell7StatFile });
  const interactiveShellNames = Object.keys(interactiveShells.shells);
  if (interactiveShellNames.length === 0) throw new Error("No interactive shell is configured for this platform.");
  const terminalJsonResult = (value: unknown): unknown => textResult(JSON.stringify(value));
  // A compact successful receipt keeps the actual stdout/stderr, recovery ID
  // and cursor, but omits the redundant interleaved copy and empty flags.
  // Full stream diagnostics remain available explicitly; compact failures retain stderr, exit and error evidence without duplicate combined text.
  const execJsonResult=(value:Record<string,unknown>,detail:"compact"|"full"|"minimal",minimalEligible=false)=>{
    if(detail==="full")return terminalJsonResult(value);
    if(detail==="minimal"&&minimalEligible){
      // The caller explicitly opted out of routine identity/hash metadata
      // for a confirmed complete exit-0 result with all streams intact.
      return terminalJsonResult({ok:true,completed:true,exitCode:0,durationMs:value.durationMs,
        stdout:value.stdout,...(value.stderr?{stderr:value.stderr}:{})});
    }
    const compact={...value};
    // Known running/completed states and numeric exits already convey the
    // routine prose message; uncertain outcomes and non-numeric exits retain
    // their explicit error evidence. Keep timing, hashes and UI facts.
    if(compact.ok===true||compact.completed===true&&typeof compact.exitCode==="number")delete compact.message;
    delete compact.combinedOutput;
    if(compact.combinedOutputTruncated!==true)delete compact.combinedOutputTruncated;
    if(compact.combinedOutputDroppedChars===0)delete compact.combinedOutputDroppedChars;
    for(const key of ["stdoutTruncated","stderrTruncated","stdoutDroppedChars","stderrDroppedChars","signal","spawnError","stderr"])
      if(compact[key]===false||compact[key]===0||compact[key]===null||compact[key]==="")delete compact[key];
    if(compact.process&&typeof compact.process==="object"){
      const row=compact.process as Record<string,unknown>;
      const keys=["processId","projectId","pid","running","exitCode","cursor","baseCursor","droppedChars","outputRetainedUntil"];
      for(const key of ["signal","spawnError"])if(row[key]!==null&&row[key]!==undefined&&row[key]!=="")keys.push(key);
      compact.process=Object.fromEntries(keys.filter(key=>row[key]!==undefined).map(key=>[key,row[key]]));
    }
    return terminalJsonResult(compact);
  };
  const afterReadSchema=z.object({
    cursor:z.number().int().min(0).optional().describe("Raw nextCursor from the last read; omit to start at the cursor immediately before writing (or zero for a new session)."),
    max_chars:z.number().int().min(1).max(120_000).default(8000),
    strip_ansi:z.boolean().default(true),
    wait_ms:z.number().int().min(0).max(5000).default(1000).describe("Total observation wait budget."),
    settle_ms:z.number().int().min(0).max(1000).default(120).describe("After first output, allow this much of the remaining wait budget for closely spaced PTY chunks. Zero returns the first available page."),
  }).strict().optional().describe("Read the same PTY after the action in one call. Omit to return only the action receipt.");
  const observeTerminalAfter=async(session:TerminalSession,after:TerminalAfterRead,defaultCursor:number,freshCursor?:number,recoveryNext?:string)=>{
    let lastObservation:TerminalRead|undefined;
    try {
      const started=Date.now();
      const options={sessionId:session.sessionId,cursor:after.cursor??defaultCursor,maxChars:after.max_chars,stripAnsiCodes:after.strip_ansi};
      // Start+input may already have a visible startup prompt at cursor 0.
      // Wait locally for fresh post-input output, while returning the same
      // requested raw window (prompt plus new output) and total wait budget.
      if(freshCursor!==undefined&&after.wait_ms>0&&session.running&&session.cursor<=freshCursor){
        await terminalManager.read({...options,cursor:freshCursor,maxChars:1,waitMs:after.wait_ms});
      }
      let observation=await terminalManager.read({...options,waitMs:Math.max(0,after.wait_ms-(Date.now()-started))});
      lastObservation=observation;
      // PTY echo and real output often arrive as separate chunks. Allow a
      // small bounded settle interval, then read the same raw cursor window
      // once (never concatenate stripped chunks or replay the action).
      const remaining=Math.max(0,after.wait_ms-(Date.now()-started));
      const settle=Math.min(after.settle_ms??120,remaining);
      if(settle>0&&observation.session.running&&!observation.hasMore&&observation.nextCursor>observation.effectiveCursor){
        await new Promise(resolve=>setTimeout(resolve,settle));
        const prior=observation;
        observation=await terminalManager.read({...options,cursor:prior.cursorWasClamped?prior.effectiveCursor:options.cursor,waitMs:0});
        if(prior.cursorWasClamped) {
          observation.requestedCursor=prior.requestedCursor;
          observation.cursorWasClamped=true;
          observation.cursorWasDropped ||= prior.cursorWasDropped;
        }
      }
      const {session:observed,...output}=observation;
      return {session:observed,after:{ok:true,...output}};
    }catch(error){
      // A subsequent settling read can fail even though its first page was
      // observed. Retain that page and its cursor instead of losing it.
      const {session:observed,...output}=lastObservation??{session};
      return {session:observed,after:{ok:false,...output,...(lastObservation?{partial:true}:{}),
        error:error instanceof Error?error.message:String(error),
        next:recoveryNext??"Read the existing session with terminal_read. The preceding action already returned successfully; do not repeat it to recover a failed read."}};
    }
  };

  // Fit the actual escaped JSON before the generic transport can clip it.
  // Snapshot truncation metadata then describes the real returned preview.
  const transportSnapshot = (processId:string,maxChars:number,preview:"head_tail"|"head"|"tail",detail:"compact"|"full"|"minimal"):ProcessSnapshot=>{
    let cap=maxChars;
    for(;;){
      const result=processManager.snapshotOutput({processId,maxChars:cap,stripAnsiCodes:true,preview});
      const sized={...result};
      if(detail!=="full")delete sized.combinedOutput;
      if(JSON.stringify(sized).length<=950_000||cap<=1)return result;
      cap=Math.max(1,Math.floor(cap*0.8));
    }
  };
  const recordTerminalExecEvent = async (projectId: string, state: "running" | "completed", snapshot: ProcessSnapshot, durationMs: number): Promise<void> => {
    if (typeof recordEvent !== "function") return;
    // Presentation/telemetry must not replace the receipt of a command the
    // process owner already admitted, including synchronous hook failures.
    try{await recordEvent({
      component: "terminal",
      type: state === "running"
        ? "terminal.exec_promoted"
        : "terminal.exec_completed",
      severity: "info",
      status: state === "running" ? "running" : "completed",
      projectId,
      message: state === "running"
        ? "Terminal command continues as a managed process."
        : "Terminal command completed.",
      details: {
        durationMs,
        exitCode: snapshot.process.exitCode,
        signal: snapshot.process.signal,
        promoted: state === "running",
        stdoutTruncated: snapshot.stdoutTruncated,
        stderrTruncated: snapshot.stderrTruncated,
        combinedOutputTruncated: snapshot.combinedOutputTruncated,
      },
    });}catch{/* terminal outcome is independent of event recording */}
  };

  registerTextTool(
    "terminal_exec",
    {
      description:
        `Seçilen proje içinde sonlu komutu managed process olarak çalıştırır. Varsayılan: ${finiteShell.command}. Kabuklar: ${finiteShellNames.join(", ")}. ${windowsShellGuide} Use this for general local file and document work with installed commands/libraries; project and cwd identify directories, not a document. Etkileşimli TTY için terminal_start kullan. Independent commands may run concurrently; sequence commands that touch the same mutable files or Git state. Use process_wait/process_logs rather than repeating an uncertain delivery. Truncated or explicitly retained completed output is available through process_logs using outputRef.processId; use a literal query to find relevant lines without rerunning the command.`,
      inputSchema: {
        command: z.string().min(1).max(20_000),
        shell: z.enum(finiteShellNames).default(finiteDefaultShell).describe(platform === "win32" ? "Windows: powershell (5.1, default), optional pwsh (PowerShell 7), or cmd (native CMD syntax; finite only)." : "macOS: zsh (default)."),
        cwd: z.string().default(".").describe("Proje köküne göre göreli başlangıç klasörü"),
        wait_ms: z.number().int().min(0).max(120_000).default(30_000)
          .describe("Bu çağrıda tamamlanma için beklenecek süre. Süre dolarsa komut öldürülmez; managed process olarak devam eder."),
        max_output_chars: z.number().int().min(1_000).max(500_000).default(8000).describe("Requested preview characters per stream; the escaped receipt has a separate 950k character transport ceiling."),
        retain_output: z.boolean().default(false).describe("Retain completed output by process ID even if the preview fits. Truncated output is retained automatically."),
        output_mode:z.enum(["head_tail","head","tail"]).default("head_tail").describe("Preview both ends by default, or request only the beginning or end. Use process_logs to recover omitted output."),
        compare_to_process_id:z.string().min(1).max(80).optional().describe("Execute normally and return changed contiguous spans against a completed retained baseline. If the baseline or complete streams are unavailable, return the normal preview instead."),
        if_output_hash:z.string().regex(/^[a-f0-9]{64}$/u).optional().describe("Execute normally; if the completed successful output and exit status match a previous outputHash, return only an unchanged receipt. Never skip command execution."),
        detail:z.enum(["compact","full","minimal"]).default("compact").describe("Compact is unchanged; full includes interleaved and separate previews. Minimal is explicit: only confirmed complete exit-0 output without retention, truncation, hash/compare, or lifecycle uncertainty omits routine project/hash metadata; other results fall back to compact with recovery evidence."),
      },
      annotations: {
        title: "Terminal komutu çalıştır",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ command, shell = finiteDefaultShell, cwd, wait_ms, max_output_chars, retain_output,output_mode="head_tail",if_output_hash,compare_to_process_id,detail="compact" }) => {
      try {
        if (!agentAccess.terminal) {
          throw new Error("Terminal erişimi Control Center'da kapalı.");
        }

        const resolvedCwd = await safeResolve(cwd);
        const stats = await fsImpl.stat(resolvedCwd).catch((error:unknown)=>{
          if((error as NodeJS.ErrnoException)?.code==="ENOENT")throw new Error("Terminal starting directory does not exist. Set project to an accessible directory or configured project and cwd to an existing directory relative to it. No command was started.");
          throw error;
        });
        if (!stats.isDirectory()) {
          throw new Error("Terminal starting path must be a directory, not a document/file. Set cwd to its containing directory and reference the file in command. No command was started.");
        }

        const projectId = getActiveProjectId();
        const projectName = getActiveProjectName();
        const selectedFiniteShell = equinoxLocalFiniteShell({ platform, arch, env: runtimeEnv, shell, statFile: powerShell7StatFile });
        const processArgs = selectedFiniteShell.argsFor(command);
        const executionEnv = {
          ...buildGenericExecutionEnvironmentImpl({
            runtimeEnv,
            projectId,
            projectRoot: getActiveProjectRoot(),
            platform,
            arch,
          }),
          PAGER: "cat",
          GIT_PAGER: "cat",
          GIT_TERMINAL_PROMPT: "0",
          NO_COLOR: "1",
        };
        const startedAt = now();
        assertStartAllowed();
        const processInfo = await processManager.start({
          projectId,
          projectName,
          cwd: resolvedCwd,
          command: selectedFiniteShell.command,
          args: processArgs,
          purpose: "terminal_exec",
          env: executionEnv,
          label: `${projectId}:terminal-exec`,
          expectedPorts: [],
        });

        let snapshot:ProcessSnapshot;
        try {
          await processManager.waitForExit({processId:processInfo.processId,waitMs:wait_ms});
          snapshot=transportSnapshot(processInfo.processId,max_output_chars,output_mode,detail);
        }catch(error){
          // The process is already admitted. An observation failure is not
          // evidence that the command never ran. Keep the exact recovery ID.
          return execJsonResult({ok:false,status:"uncertain",projectId,projectName,initialCwd:resolvedCwd,
            durationMs:Math.max(0,now()-startedAt),processId:processInfo.processId,
            observationError:error instanceof Error?error.message:String(error),
            next:"Inspect the existing processId with process_wait/process_logs and verify command effects before deciding whether another command is needed. Do not replay the command just because observation failed.",
          },detail);
        }
        const running = snapshot.process.running;
        const durationMs = Math.max(0, now() - startedAt);
        await recordTerminalExecEvent(
          projectId,
          running ? "running" : "completed",
          snapshot,
          durationMs,
        );

        if (running) {
          // Presentation metadata only; cannot fail the admitted terminal run.
          try{onPromoted(snapshot.process.processId);}catch{/* exact ownership may be unavailable */}
          return execJsonResult({
            ok: true,
            completed: false,
            promoted: true,
            message: "Terminal komutu hâlâ çalışıyor; aynı managed process öldürülmeden devam ediyor.",
            projectId,
            projectName,
            initialCwd: resolvedCwd,
            processId: snapshot.process.processId,
            process: snapshot.process,
            nextCursor: snapshot.nextCursor,
            stdout: snapshot.stdout,
            stderr: snapshot.stderr,
            combinedOutput: snapshot.combinedOutput,
            stdoutTruncated: snapshot.stdoutTruncated,
            stderrTruncated: snapshot.stderrTruncated,
            combinedOutputTruncated: snapshot.combinedOutputTruncated,
            stdoutDroppedChars: snapshot.stdoutDroppedChars,
            stderrDroppedChars: snapshot.stderrDroppedChars,
            combinedOutputDroppedChars: snapshot.combinedOutputDroppedChars,
            next: snapshot.stdoutTruncated||snapshot.stderrTruncated||snapshot.combinedOutputTruncated
              ? "Use process_wait for completion, or process_logs from cursor 0 to recover omitted preview output. nextCursor skips the preview's omitted region; use it only for later output."
              : "Use process_wait to wait for completion or process_logs with nextCursor for later output.",
          },detail);
        }

        const unchanged=Boolean(if_output_hash&&snapshot.outputHash===if_output_hash&&!snapshot.process.spawnError&&snapshot.process.exitCode===0);
        let comparison:ReturnType<NonNullable<ProcessOwner["compareOutput"]>>|undefined;
        if(compare_to_process_id&&!unchanged&&snapshot.process.exitCode===0&&processManager.compareOutput){
          try{
            let cap=max_output_chars;
            for(;;){
              comparison=processManager.compareOutput({processId:snapshot.process.processId,baselineProcessId:compare_to_process_id,maxChars:cap});
              if(JSON.stringify(comparison).length<=900_000||cap<=1)break;
              cap=Math.max(1,Math.floor(cap*0.8));
            }
          }catch(error){comparison={available:false,reason:error instanceof Error?error.message:String(error)};}
        }
        const shouldRetain = retain_output || Boolean(comparison?.available) || snapshot.stdoutTruncated || snapshot.stderrTruncated || snapshot.combinedOutputTruncated;
        let outputRef:unknown=null;
        let outputLifecycleError:string|undefined;
        try{
          if(shouldRetain)outputRef=processManager.retainCompletedOutput(snapshot.process.processId);
          else await processManager.stop({processId:snapshot.process.processId,remove:true});
        }catch(error){
          // If retention or record removal fails after observing exit, still
          // return the known command outcome. Never turn success into a
          // generic execution failure that could prompt a duplicate command.
          outputLifecycleError=(error instanceof Error?error.message:String(error))||"Could not verify completed output retention or removal.";
        }
        const minimalEligible=detail==="minimal"&&!retain_output&&!if_output_hash&&!compare_to_process_id&&
          !shouldRetain&&!outputRef&&!outputLifecycleError&&!unchanged&&!comparison&&
          snapshot.process.running===false&&snapshot.process.exitCode===0&&!snapshot.process.signal&&!snapshot.process.spawnError&&
          snapshot.stdoutTruncated===false&&snapshot.stderrTruncated===false&&snapshot.combinedOutputTruncated===false&&
          snapshot.stdoutDroppedChars===0&&snapshot.stderrDroppedChars===0&&snapshot.combinedOutputDroppedChars===0&&
          typeof snapshot.stdout==="string"&&typeof snapshot.stderr==="string";
        return execJsonResult({
          ok: !snapshot.process.spawnError && snapshot.process.exitCode === 0,
          completed: true,
          promoted: false,
          message: snapshot.process.exitCode === 0
            ? "Terminal komutu tamamlandı."
            : "Terminal komutu " + (snapshot.process.exitCode ?? "bilinmeyen") + " çıkış koduyla tamamlandı.",
          projectId,
          projectName,
          initialCwd: resolvedCwd,
          durationMs,
          outputHash:snapshot.outputHash,
          ...(unchanged?{unchanged:true}:{}),
          ...(comparison?{comparison}:{}),
          ...(outputRef ? {outputRef,outputHint:"Use process_logs with outputRef.processId, cursor and optional literal query. Retention is bounded; already dropped output cannot be recovered."} : {}),
          ...(outputLifecycleError?{processId:snapshot.process.processId,outputLifecycleError,outputRetention:"unconfirmed"}:{}),
          exitCode: snapshot.process.exitCode,
          signal: snapshot.process.signal,
          spawnError: snapshot.process.spawnError,
          ...(!unchanged&&!comparison?.available?{
          stdout: snapshot.stdout,
          stderr: snapshot.stderr,
          combinedOutput: snapshot.combinedOutput,
          stdoutTruncated: snapshot.stdoutTruncated,
          stderrTruncated: snapshot.stderrTruncated,
          combinedOutputTruncated: snapshot.combinedOutputTruncated,
          stdoutDroppedChars: snapshot.stdoutDroppedChars,
          stderrDroppedChars: snapshot.stderrDroppedChars,
          combinedOutputDroppedChars: snapshot.combinedOutputDroppedChars,
          }:{}),
        },detail,minimalEligible);
      } catch (error) {
        return errorResult(error);
      }
    },
    { mutationScopes: [] },
  );

  const initialInputSchema=z.object({
    data:z.string().max(100_000).default("").describe("Exact PTY input. No newline or Enter is appended."),
    key:z.enum(TERMINAL_KEYS).optional().describe("Send this one explicit key after data; omit for text only."),
    ...(platform==="darwin"?{
      clean_shell:z.literal(true).describe("Required opt-in: use a clean interactive shell without user startup files so its prompt readiness can be verified."),
      ready_wait_ms:z.number().int().min(0).max(5000).default(2000).describe("Bound clean-shell prompt readiness wait; no input is sent if readiness is not observed."),
    }:{}),
  }).strict().refine(value=>Boolean(value.data||value.key),"Initial input requires text or an explicit key.").optional().describe(
    "Optionally send literal input once to the exact new owned session after readiness. On macOS this requires clean_shell:true; the normal login shell remains unchanged when omitted. Windows uses the existing controlled PowerShell gate. No implicit Enter.");
  function cleanMacPrompt(shell:string){
    const marker="__EL_PTY_READY_"+randomUUID().replaceAll("-","")+"__";
    const cut=Math.floor(marker.length/2);
    // Split the marker across two env values; neither argv nor a literal
    // environment dump contains the complete prompt signal. Prompt expansion
    // (not an injected shell command) produces the exact signal.
    const ref="$"+"{EQUINOX_LOCAL_PTY_PROMPT_A}"+"$"+"{EQUINOX_LOCAL_PTY_PROMPT_B}";
    return {marker,
      args:shell==="zsh"?["-f","-i","-o","PROMPT_SUBST"]:["--noprofile","--norc","-i"],
      env:{EQUINOX_LOCAL_PTY_PROMPT_A:marker.slice(0,cut),EQUINOX_LOCAL_PTY_PROMPT_B:marker.slice(cut),
        PS1:shell==="zsh"?"%{"+ref+"%}%# ":"\\["+ref+"\\]\\$ ",
        HISTFILE:"/dev/null",HISTSIZE:"0",HISTFILESIZE:"0",BASH_SILENCE_DEPRECATION_WARNING:"1"},
    };
  }
  const inputRecovery="Read the exact existing PTY session with terminal_read; never repeat start or replay uncertain input to recover the observation.";
  function inputNext(receipt:TerminalInputReceipt,started:boolean){
    const sameSession=started?"The PTY was started. Do not start another session to recover initial input. ":"";
    if(receipt.status==="not_sent")return sameSession+"No requested input was sent; inspect the exact session and current readiness/Stop state before deciding whether to write.";
    return sameSession+"Inspect the exact session; some input may already have been accepted. Do not repeat the entire input blindly.";
  }
  registerTextTool(
    "terminal_start",
    {
      description:
        `Seçilen proje içinde kalıcı bir gerçek PTY terminal oturumu başlatır. Etkileşimli/ön-plan TTY işleri içindir; uzun yaşayan arka plan servisleri process_start kullanır. Bu platformda kullanılabilir kabuklar: ${interactiveShellNames.join(", ")}. Sonraki çağrılar terminal_write, terminal_read, terminal_resize ve terminal_stop ile yapılır. Optional initial_input sends literal text/key once after verified readiness; Mac requires explicit clean_shell:true. Omit it for the unchanged normal login shell. Optional after:{} returns the prompt/new output in the same call.`,
      inputSchema: {
        cwd: z.string().default(".").describe("Proje köküne göre göreli başlangıç klasörü"),
        shell: z.enum(interactiveShellNames).default(interactiveShells.defaultShell),
        cols: z.number().int().min(20).max(400).default(120),
        rows: z.number().int().min(5).max(200).default(30),
        label: z.string().min(1).max(80).optional(),
        after: afterReadSchema,
        initial_input: initialInputSchema,
      },
      annotations: {
        title: "PTY terminali başlat",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ cwd, shell, cols, rows, label, after, initial_input }) => {
      try {
        if (!agentAccess.terminal) {
          throw new Error("Terminal erişimi Control Center'da kapalı.");
        }

        const resolvedCwd = await safeResolve(cwd);
        const stats = await fsImpl.stat(resolvedCwd);
        if (!stats.isDirectory()) {
          throw new Error("Terminal başlangıç yolu bir klasör değil.");
        }

        const projectId = getActiveProjectId();
        const shellConfig = (equinoxLocalInteractiveShells({ platform, arch, env: runtimeEnv, statFile: powerShell7StatFile }).shells as Record<string, {command: string; args: readonly string[]} | undefined>)[shell];
        if (!shellConfig) throw new Error(`Desteklenmeyen terminal kabuğu: ${shell}`);
        if (!shellConfig.command) throw new Error("PowerShell 7 (pwsh) is not installed; install it separately or choose powershell (5.1).");
        // Validate the initial-input contract before creating a session.
        if(initial_input&&(!initial_input.data&&!initial_input.key))throw new Error("Initial input requires text or an explicit key.");
        if(initial_input&&platform==="darwin"&&initial_input.clean_shell!==true)throw new Error("On macOS initial_input requires explicit clean_shell:true for verifiable prompt readiness.");
        const token=initial_input?randomUUID():undefined;
        const clean=initial_input&&platform==="darwin"?cleanMacPrompt(shell):null;
        const shellEnv=buildGenericExecutionEnvironmentImpl({
          runtimeEnv,projectId,projectRoot:getActiveProjectRoot(),platform,arch,
        });
        if(clean){
          // An explicitly clean shell must not run inherited startup/prompt
          // hooks or record commands in the user's history file.
          for(const name of Object.keys(shellEnv)){
            if(["PROMPT_COMMAND","BASH_ENV","ENV","BASHOPTS","SHELLOPTS","ZDOTDIR"].includes(name)||name.startsWith("BASH_FUNC_"))delete shellEnv[name];
          }
          Object.assign(shellEnv,clean.env);
        }
        assertStartAllowed();
        const session = await terminalManager.start({
          projectId,
          projectName: getActiveProjectName(),
          cwd: resolvedCwd,
          shell: shellConfig.command,
          shellArgs: clean?clean.args:[...shellConfig.args],
          env:shellEnv,
          cols,
          rows,
          label,
          ...(token?{initialInputToken:token}:{}),
          ...(clean?{promptReadyMarker:clean.marker}:{}),
        });

        if(initial_input&&token){
          let receipt:TerminalInputReceipt;
          try{
            receipt=await terminalManager.writeInitial({sessionId:session.sessionId,token,data:initial_input.data,key:initial_input.key,
              assertAllowed:assertInputAllowed,readyWaitMs:initial_input.ready_wait_ms??2000});
          }catch(error){
            // A manager failure after admission cannot erase the exact new
            // session or prove that an initial transport write did not happen.
            receipt={session,beforeCursor:session.cursor,status:"uncertain",dataAccepted:false,keyAccepted:false,
              error:error instanceof Error?error.message:String(error)};
          }
          const {session:updated,...input}=receipt;
          const knownSession=updated??session;
          const sent=receipt.status==="sent";
          const observation=after?await observeTerminalAfter(knownSession,after,0,
            sent?receipt.beforeCursor:undefined,inputRecovery):{};
          return terminalJsonResult({
            ok:sent,startSucceeded:true,writeSucceeded:sent,
            ...(sent?{}:{status:receipt.status==="uncertain"?"uncertain":"partial",next:inputNext(receipt,true)}),
            session:knownSession,initialInput:input,...observation,
          });
        }
        return terminalJsonResult({
          ok: true,
          message: "PTY terminal oturumu başlatıldı.",
          session,
          ...(after?{startSucceeded:true,...await observeTerminalAfter(session,after,0)}:{}),
          next: "Use terminal_write to send input or terminal_read to read the same session.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
    { mutationScopes: [] },
  );

  registerTextTool(
    "terminal_list",
    {
      description:
        "Equinox Local içindeki çalışan ve yakın zamanda kapanmış PTY terminal oturumlarını listeler.",
      inputSchema: {},
      annotations: {
        title: "PTY terminallerini listele",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      if (!agentAccess.terminal) return errorResult(new Error("Terminal erişimi Control Center’da kapalı."));
      return terminalJsonResult({ sessions: terminalManager.list() });
    },
    { projectAware: false },
  );

  registerTextTool(
    "terminal_read",
    {
      description:
        "Read output from an existing PTY using a raw cursor; optionally wait briefly or strip ANSI codes. Use nextCursor for subsequent reads. cursorWasDropped indicates lost output; cursorWasClamped indicates the provided cursor was ahead of the actual end.",
      inputSchema: {
        session_id: z.string().min(1).max(80),
        cursor: z.number().int().min(0).optional(),
        max_chars: z.number().int().min(1).max(120_000).default(30_000),
        strip_ansi: z.boolean().default(true),
        wait_ms: z.number().int().min(0).max(5_000).default(0),
      },
      annotations: {
        title: "PTY terminal çıktısını oku",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ session_id, cursor, max_chars, strip_ansi, wait_ms }) => {
      try {
        if (!agentAccess.terminal) throw new Error("Terminal erişimi Control Center’da kapalı.");
        return terminalJsonResult(
          await terminalManager.read({
            sessionId: session_id,
            cursor,
            maxChars: max_chars,
            stripAnsiCodes: strip_ansi,
            waitMs: wait_ms,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false },
  );

  registerTextTool(
    "terminal_write",
    {
      description:
        "Write text and/or one special key to the existing PTY. Supports Enter, Ctrl+C, Ctrl+D, Tab, Escape and arrows. Optional after:{cursor,wait_ms,max_chars} returns fresh output from the same session with a bounded settle interval; a failed read or uncertain/partial input receipt does not justify repeating the input.",
      inputSchema: {
        session_id: z.string().min(1).max(80),
        data: z.string().max(100_000).default(""),
        key: z.enum(TERMINAL_KEYS).optional(),
        after: afterReadSchema,
      },
      annotations: {
        title: "PTY terminaline yaz",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ session_id, data, key, after }) => {
      try {
        if (!agentAccess.terminal) {
          throw new Error("Terminal erişimi Control Center'da kapalı.");
        }
        const receipt=terminalManager.writeChecked({sessionId:session_id,data,key,assertAllowed:assertInputAllowed});
        const {session,...input}=receipt;
        if(!session)throw new Error(receipt.error??"PTY session is unavailable.");
        if(receipt.status==="sent"){
          return terminalJsonResult({ok:true,session,
            ...(after?{writeSucceeded:true,...await observeTerminalAfter(session,after,receipt.beforeCursor)}:{})});
        }
        return terminalJsonResult({ok:false,writeSucceeded:false,status:receipt.status,
          session,input,next:inputNext(receipt,false),
          ...(after?await observeTerminalAfter(session,after,receipt.beforeCursor,undefined,inputRecovery):{})});
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false, mutationScopes: ["terminal-session"] },
  );

  registerTextTool(
    "terminal_resize",
    {
      description: "Çalışan PTY terminalinin sütun ve satır ölçüsünü değiştirir.",
      inputSchema: {
        session_id: z.string().min(1).max(80),
        cols: z.number().int().min(20).max(400),
        rows: z.number().int().min(5).max(200),
      },
      annotations: {
        title: "PTY terminalini yeniden boyutlandır",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ session_id, cols, rows }) => {
      try {
        if (!agentAccess.terminal) throw new Error("Terminal erişimi Control Center’da kapalı.");
        return terminalJsonResult({
          ok: true,
          session: terminalManager.resize({ sessionId: session_id, cols, rows }),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false, mutationScopes: ["terminal-session"] },
  );

  registerTextTool(
    "terminal_stop",
    {
      description:
        "Bir PTY terminal oturumunu ve izlenen controlling-TTY joblarını durdurur. Normalde SIGHUP, gerekirse SIGKILL kullanır ve macOS'ta owned-job drain doğrulanır; kapanan kayıt isteğe bağlı silinebilir.",
      inputSchema: {
        session_id: z.string().min(1).max(80),
        force: z.boolean().default(false),
        remove: z.boolean().default(false),
      },
      annotations: {
        title: "PTY terminalini durdur",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ session_id, force, remove }) => {
      try {
        if (!agentAccess.terminal) throw new Error("Terminal erişimi Control Center’da kapalı.");
        return terminalJsonResult({
          ok: true,
          session: await terminalManager.stop({ sessionId: session_id, force, remove }),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false, mutationScopes: ["terminal-session"] },
  );
}
