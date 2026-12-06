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
type TerminalExecSpec = {projectId: string;cwd: string;command: string;args: string[]};
type ProcessSnapshot = {
  process: ManagedProcess;
  nextCursor?: number;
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
  snapshotOutput: (options: {processId: string;maxChars: number;stripAnsiCodes: boolean}) => ProcessSnapshot;
  stop: (options: {processId: string;remove: boolean}) => Promise<unknown>;
  retainCompletedOutput: (processId:string) => unknown;
};
type TerminalManager = {
  start: (options: {
    projectId: string;projectName: string;cwd: string;shell: string;shellArgs: string[];
    env: Record<string, string>;cols: number;rows: number;label?: string | undefined;
  }) => Promise<unknown>;
  list: () => unknown[];
  read: (options: {sessionId: string;cursor?: number | undefined;maxChars: number;stripAnsiCodes: boolean;waitMs: number}) => Promise<unknown>;
  write: (options: {sessionId: string;data: string;key?: string | undefined}) => unknown;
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
  detail?: "compact" | "full";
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

import { createHash } from "node:crypto";
import fs from "node:fs/promises";

import { TERMINAL_KEYS } from "./terminal-manager.js";
import { buildGenericExecutionEnvironment } from "./equinox-local-generic-execution.js";
import { equinoxLocalFiniteShell, equinoxLocalInteractiveShells } from "./equinox-local-platform.js";
import { lstatSync } from "node:fs";

const TERMINAL_EXEC_REPLAY_WINDOW_MS = 5 * 60 * 1000;
const TERMINAL_EXEC_REPLAY_MAX_LEASES = 64;

function terminalExecFingerprint({ projectId, cwd, command, args }: TerminalExecSpec): string {
  return createHash("sha256")
    .update(JSON.stringify([projectId, cwd, command, args]))
    .digest("hex");
}

function sameStringArray(left: unknown, right: unknown): boolean {
  return Array.isArray(left) && Array.isArray(right) &&
    left.length === right.length && left.every((value, index) => value === right[index]);
}

function processMatchesTerminalExec(process: ManagedProcess | null | undefined, spec: TerminalExecSpec): boolean {
  return Boolean(
    process &&
    process.running === true &&
    process.purpose === "terminal_exec" &&
    process.projectId === spec.projectId &&
    process.cwd === spec.cwd &&
    process.command === spec.command &&
    sameStringArray(process.args, spec.args)
  );
}

export function registerTerminalTools({
  platform = process.platform,
  arch = process.arch,
  registerTextTool,
  z,
  terminalManager,
  processManager,
  agentAccess,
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
    ? " Windows powershell = varsayılan 5.1, pwsh = isteğe bağlı kurulu PowerShell 7, cmd = sonlu native/CMD komutları için doğrudan CMD yolu (PowerShell sözdizimi kabul etmez). Windows PowerShell 5.1 altında native EXE komutu çalışmazsa aynı hatalı çağrıyı tekrar etme; native CMD sözdiziminde shell: cmd seç veya bağımsız EXE için process_start + process_wait + process_logs kullan. PS5 içindeki '&' çağrısı henüz düzeltilmedi; kullanıcı masaüstünde görünür konsol penceresi açılmamalıdır."
    : "";
  const interactiveShells = equinoxLocalInteractiveShells({ platform, arch, env: runtimeEnv, statFile: powerShell7StatFile });
  const interactiveShellNames = Object.keys(interactiveShells.shells);
  if (interactiveShellNames.length === 0) throw new Error("No interactive shell is configured for this platform.");
  const terminalJsonResult = (value: unknown): unknown => textResult(JSON.stringify(value));
  // A compact successful receipt keeps the actual stdout/stderr, recovery ID
  // and cursor, but omits the redundant interleaved copy and empty flags.
  // Full diagnostics remain available explicitly and on failed executions.
  const execJsonResult=(value:Record<string,unknown>,detail:"compact"|"full")=>{
    if(detail==="full"||value.ok!==true)return terminalJsonResult(value);
    const compact={...value};
    delete compact.combinedOutput;
    if(compact.combinedOutputTruncated!==true)delete compact.combinedOutputTruncated;
    if(compact.combinedOutputDroppedChars===0)delete compact.combinedOutputDroppedChars;
    for(const key of ["stdoutTruncated","stderrTruncated","stdoutDroppedChars","stderrDroppedChars","signal","spawnError","stderr"])
      if(compact[key]===false||compact[key]===0||compact[key]===null||compact[key]==="")delete compact[key];
    if(compact.process&&typeof compact.process==="object"){
      const row=compact.process as Record<string,unknown>;
      compact.process=Object.fromEntries(["processId","pid","running","exitCode","cursor","baseCursor","droppedChars","outputRetainedUntil"].filter(key=>row[key]!==undefined).map(key=>[key,row[key]]));
    }
    return terminalJsonResult(compact);
  };
  // Fit the actual escaped JSON before the generic transport can clip it.
  // Snapshot truncation metadata then describes the real returned preview.
  const transportSnapshot = (processId:string,maxChars:number):ProcessSnapshot=>{
    let cap=maxChars;
    let result=processManager.snapshotOutput({processId,maxChars:cap,stripAnsiCodes:true});
    while(JSON.stringify(result).length>95_000&&cap>1){
      cap=Math.max(1,Math.floor(cap/2));
      result=processManager.snapshotOutput({processId,maxChars:cap,stripAnsiCodes:true});
    }
    return result;
  };
  const promotedExecReplayLeases = new Map<string, {processId: string; promotedAt: number}>();

  const rememberPromotedExec = (fingerprint: string, processId: string): void => {
    promotedExecReplayLeases.delete(fingerprint);
    promotedExecReplayLeases.set(fingerprint, { processId, promotedAt: now() });
    while (promotedExecReplayLeases.size > TERMINAL_EXEC_REPLAY_MAX_LEASES) {
      promotedExecReplayLeases.delete(promotedExecReplayLeases.keys().next().value!);
    }
  };

  const findPromotedExecReplay = (fingerprint: string, spec: TerminalExecSpec): ManagedProcess | null => {
    const lease = promotedExecReplayLeases.get(fingerprint);
    if (!lease) return null;
    if (Math.max(0, now() - lease.promotedAt) > TERMINAL_EXEC_REPLAY_WINDOW_MS) {
      promotedExecReplayLeases.delete(fingerprint);
      return null;
    }
    const process = processManager.list().find((candidate) => candidate.processId === lease.processId);
    if (!processMatchesTerminalExec(process, spec)) {
      promotedExecReplayLeases.delete(fingerprint);
      return null;
    }
    return process!;
  };
  const recordTerminalExecEvent = async (projectId: string, state: "running" | "completed", snapshot: ProcessSnapshot, durationMs: number): Promise<void> => {
    if (typeof recordEvent !== "function") return;
    await Promise.resolve(recordEvent({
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
    })).catch(() => {});
  };

  registerTextTool(
    "terminal_exec",
    {
      description:
        `Seçilen proje içinde sonlu komutu managed process olarak çalıştırır. Varsayılan: ${finiteShell.command}. Kabuklar: ${finiteShellNames.join(", ")}. ${windowsShellGuide} Etkileşimli TTY için terminal_start kullan. Truncated or explicitly retained completed output is available through process_logs using outputRef.processId; use a literal query to find relevant lines without rerunning the command.`,
      inputSchema: {
        command: z.string().min(1).max(20_000),
        shell: z.enum(finiteShellNames).default(finiteDefaultShell).describe(platform === "win32" ? "Windows: powershell (5.1, default), optional pwsh (PowerShell 7), or cmd (native CMD syntax; finite only)." : "macOS: zsh (default)."),
        cwd: z.string().default(".").describe("Proje köküne göre göreli başlangıç klasörü"),
        wait_ms: z.number().int().min(0).max(120_000).default(30_000)
          .describe("Bu çağrıda tamamlanma için beklenecek süre. Süre dolarsa komut öldürülmez; managed process olarak devam eder."),
        max_output_chars: z.number().int().min(1_000).max(200_000).default(40_000),
        retain_output: z.boolean().default(false).describe("Keep completed output in the bounded process buffer even if not truncated; truncated output is retained automatically."),
        detail:z.enum(["compact","full"]).default("compact").describe("Compact success receipts omit duplicate stream output and routine metadata; full keeps the original diagnostic receipt."),
      },
      annotations: {
        title: "Terminal komutu çalıştır",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ command, shell = finiteDefaultShell, cwd, wait_ms, max_output_chars, retain_output,detail="compact" }) => {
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
        const projectName = getActiveProjectName();
        const selectedFiniteShell = equinoxLocalFiniteShell({ platform, arch, env: runtimeEnv, shell, statFile: powerShell7StatFile });
        const processArgs = selectedFiniteShell.argsFor(command);
        const execSpec = {
          projectId,
          cwd: resolvedCwd,
          command: selectedFiniteShell.command,
          args: processArgs,
        };
        const execFingerprint = terminalExecFingerprint(execSpec);
        const replayProcess = findPromotedExecReplay(execFingerprint, execSpec);
        if (replayProcess) {
          const replaySnapshot = transportSnapshot(replayProcess.processId,max_output_chars);
          if (replaySnapshot.process.running) {
            return execJsonResult({
              ok: true,
              completed: false,
              promoted: true,
              replayRecovered: true,
              message: "Önceki terminal_exec teslimi yeniden geldi; yeni süreç başlatılmadan aynı managed process kullanılmaya devam ediyor.",
              projectId,
              projectName,
              initialCwd: resolvedCwd,
              processId: replaySnapshot.process.processId,
              process: replaySnapshot.process,
              nextCursor: replaySnapshot.nextCursor,
              stdout: replaySnapshot.stdout,
              stderr: replaySnapshot.stderr,
              combinedOutput: replaySnapshot.combinedOutput,
              stdoutTruncated: replaySnapshot.stdoutTruncated,
              stderrTruncated: replaySnapshot.stderrTruncated,
              combinedOutputTruncated: replaySnapshot.combinedOutputTruncated,
              stdoutDroppedChars: replaySnapshot.stdoutDroppedChars,
              stderrDroppedChars: replaySnapshot.stderrDroppedChars,
              combinedOutputDroppedChars: replaySnapshot.combinedOutputDroppedChars,
              next: "Sonlu iş için process_wait ile tamamlanmayı bekle; akış çıktısı için process_logs kullan, gerekirse process_stop ile durdur.",
            },detail);
          }
          promotedExecReplayLeases.delete(execFingerprint);
        }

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

        await processManager.waitForExit({
          processId: processInfo.processId,
          waitMs: wait_ms,
        });
        const snapshot = transportSnapshot(processInfo.processId,max_output_chars);
        const running = snapshot.process.running;
        const durationMs = Math.max(0, now() - startedAt);
        await recordTerminalExecEvent(
          projectId,
          running ? "running" : "completed",
          snapshot,
          durationMs,
        );

        if (running) {
          rememberPromotedExec(execFingerprint, snapshot.process.processId);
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
            next: "Sonlu iş için process_wait ile tamamlanmayı bekle; akış çıktısı için process_logs kullan, gerekirse process_stop ile durdur.",
          },detail);
        }

        const shouldRetain = retain_output || snapshot.stdoutTruncated || snapshot.stderrTruncated || snapshot.combinedOutputTruncated;
        const outputRef = shouldRetain ? processManager.retainCompletedOutput(snapshot.process.processId) : null;
        if (!shouldRetain) await processManager.stop({
          processId: snapshot.process.processId,
          remove: true,
        });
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
          ...(outputRef ? {outputRef,outputHint:"Use process_logs with outputRef.processId, cursor and optional literal query. Retention is bounded; already dropped output cannot be recovered."} : {}),
          exitCode: snapshot.process.exitCode,
          signal: snapshot.process.signal,
          spawnError: snapshot.process.spawnError,
          stdout: snapshot.stdout,
          stderr: snapshot.stderr,
          combinedOutput: snapshot.combinedOutput,
          stdoutTruncated: snapshot.stdoutTruncated,
          stderrTruncated: snapshot.stderrTruncated,
          combinedOutputTruncated: snapshot.combinedOutputTruncated,
          stdoutDroppedChars: snapshot.stdoutDroppedChars,
          stderrDroppedChars: snapshot.stderrDroppedChars,
          combinedOutputDroppedChars: snapshot.combinedOutputDroppedChars,
        },detail);
      } catch (error) {
        return errorResult(error);
      }
    },
    { mutationScopes: ["global"] },
  );

  registerTextTool(
    "terminal_start",
    {
      description:
        `Seçilen proje içinde kalıcı bir gerçek PTY terminal oturumu başlatır. Etkileşimli/ön-plan TTY işleri içindir; uzun yaşayan arka plan servisleri process_start kullanır. Bu platformda kullanılabilir kabuklar: ${interactiveShellNames.join(", ")}. Sonraki çağrılar terminal_write, terminal_read, terminal_resize ve terminal_stop ile yapılır.`,
      inputSchema: {
        cwd: z.string().default(".").describe("Proje köküne göre göreli başlangıç klasörü"),
        shell: z.enum(interactiveShellNames).default(interactiveShells.defaultShell),
        cols: z.number().int().min(20).max(400).default(120),
        rows: z.number().int().min(5).max(200).default(30),
        label: z.string().min(1).max(80).optional(),
      },
      annotations: {
        title: "PTY terminali başlat",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ cwd, shell, cols, rows, label }) => {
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
        const session = await terminalManager.start({
          projectId,
          projectName: getActiveProjectName(),
          cwd: resolvedCwd,
          shell: shellConfig.command,
          shellArgs: [...shellConfig.args],
          env: buildGenericExecutionEnvironmentImpl({
            runtimeEnv,
            projectId,
            projectRoot: getActiveProjectRoot(),
            platform,
            arch,
          }),
          cols,
          rows,
          label,
        });

        return terminalJsonResult({
          ok: true,
          message: "PTY terminal oturumu başlatıldı.",
          session,
          next: "Çıktıyı terminal_read ile oku; komut göndermek için terminal_write kullan.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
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
    async () => terminalJsonResult({ sessions: terminalManager.list() }),
    { projectAware: false },
  );

  registerTextTool(
    "terminal_read",
    {
      description:
        "Bir PTY terminal oturumunun yeni çıktısını kararlı cursor değeriyle okur. İsteğe bağlı olarak kısa süre yeni çıktı bekler ve ANSI kontrol kodlarını temizler.",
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
        "Çalışan PTY terminaline metin ve isteğe bağlı özel tuş gönderir. Enter, Ctrl+C, Ctrl+D, Tab, Escape ve ok tuşlarını destekler.",
      inputSchema: {
        session_id: z.string().min(1).max(80),
        data: z.string().max(100_000).default(""),
        key: z.enum(TERMINAL_KEYS).optional(),
      },
      annotations: {
        title: "PTY terminaline yaz",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ session_id, data, key }) => {
      try {
        if (!agentAccess.terminal) {
          throw new Error("Terminal erişimi Control Center'da kapalı.");
        }
        return terminalJsonResult({
          ok: true,
          session: terminalManager.write({ sessionId: session_id, data, key }),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false, mutationScopes: ["global"] },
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
        return terminalJsonResult({
          ok: true,
          session: terminalManager.resize({ sessionId: session_id, cols, rows }),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false, mutationScopes: ["global"] },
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
        return terminalJsonResult({
          ok: true,
          session: await terminalManager.stop({ sessionId: session_id, force, remove }),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
    { projectAware: false, mutationScopes: ["global"] },
  );
}
