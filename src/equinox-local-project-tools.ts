import { buildGenericExecutionEnvironment } from "./equinox-local-generic-execution.js";

type RootDefinition = {name: string; root: string};
type RootContext = {rootRealPath: string};
type ExecOptions = {
  cwd: string;
  timeout: number;
  maxBuffer: number;
  env: NodeJS.ProcessEnv;
  windowsHide: boolean;
};
type ExecResult = {stdout: string};
type ExecFile = (binary: string, args: string[], options: ExecOptions) => Promise<ExecResult>;
type FileSystem = {realpath: (file: string) => Promise<string>};
type ToolDefinition = {
  description: string;
  inputSchema: Record<string, never>;
  annotations: {
    title: string;
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
};
type RegisterTextTool = (
  name: "list_projects",
  definition: ToolDefinition,
  handler: () => Promise<unknown>,
  options: {projectAware: false},
) => unknown;
type RegistrationOptions = {
  registerTextTool: RegisterTextTool;
  projectIds: readonly string[];
  projectDefinitions: Record<string, RootDefinition>;
  fileRootIds: readonly string[];
  fileRootDefinitions: Record<string, RootDefinition>;
  fullFileAccess: boolean;
  defaultProject: string;
  resolveProjectContext: (id: string) => Promise<RootContext>;
  resolveFileRootContext: (id: string) => Promise<RootContext>;
  execFileImpl: ExecFile;
  fsImpl: FileSystem;
  gitEnv: NodeJS.ProcessEnv;
  gitPath: string;
  textResult: (value: string) => unknown;
};

export function registerProjectDiscoveryTools({ registerTextTool, projectIds, projectDefinitions, fileRootIds, fileRootDefinitions, fullFileAccess, defaultProject, resolveProjectContext, resolveFileRootContext, execFileImpl, fsImpl, gitEnv, gitPath, textResult }: RegistrationOptions = {} as RegistrationOptions) {
  registerTextTool(
    "list_projects",
    {
      description:
        "Equinox Local için yapılandırılmış proje/kök kısayollarını ve etkin Agent Access dosya modunu listeler. Full modda home veya erişilebilir mutlak klasör yolu ayrıca doğrudan kullanılabilir.",
      inputSchema: {},
      annotations: {
        title: "Proje ve erişim köklerini listele",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const sections = [];

      for (const projectId of projectIds) {
        const definition = projectDefinitions[projectId]!;

        try {
          const context = await resolveProjectContext(projectId);
          const env=buildGenericExecutionEnvironment({runtimeEnv:gitEnv,projectId,projectRoot:context.rootRealPath});
          for(const key of Object.keys(env))if(/^GIT_/iu.test(key))delete env[key];
          Object.assign(env,{GIT_OPTIONAL_LOCKS:"0",GIT_TERMINAL_PROMPT:"0",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:process.platform==="win32"?"NUL":"/dev/null",LC_ALL:"C"});
          const runGit=(args:string[],maxBuffer=1024*1024)=>execFileImpl(gitPath,
            ["--no-optional-locks","-c","core.fsmonitor=false","-c","core.untrackedCache=false","-c","submodule.recurse=false",...args],
            {cwd:context.rootRealPath,timeout:15000,maxBuffer,windowsHide:true,env});
          const gitResult = await runGit(["rev-parse","--show-toplevel"]);
          const gitRoot = await fsImpl.realpath(gitResult.stdout.trim());

          if (gitRoot !== context.rootRealPath) {
            throw new Error("İzinli yol bağımsız Git repo kökü değil.");
          }

          const [branchResult, statusResult, originResult] = await Promise.all([
            runGit(["symbolic-ref","--quiet","--short","HEAD"]).catch(()=>({stdout:"DETACHED"})),
            runGit(["status","--porcelain=v1","--untracked-files=all"],2*1024*1024),
            runGit(["remote","get-url","origin"]).catch(()=>({stdout:""})),
          ]);

          const changeCount = statusResult.stdout
            .split("\n")
            .filter(Boolean)
            .length;
          const origin = String(originResult.stdout ?? "")
            .replace(/https?:\/\/[^@\s/]+@/gi, "https://[REDACTED]@")
            .trim();

          sections.push(
            [
              `${projectId} — ${definition.name}`,
              `Kök: ${context.rootRealPath}`,
              `Branch: ${String(branchResult.stdout ?? "").trim() || "DETACHED"}`,
              `Çalışma ağacı: ${changeCount === 0 ? "Temiz" : `${changeCount} değişiklik`}`,
              `Origin: ${origin || "Yok"}`,
            ].join("\n"),
          );
        } catch (error) {
          sections.push(
            [
              `${projectId} — ${definition.name}`,
              `Kök: ${definition.root}`,
              "Durum: Kullanılamıyor",
              `Neden: ${error instanceof Error ? error.message : String(error)}`,
            ].join("\n"),
          );
        }
      }

      for (const rootId of fileRootIds) {
        if (projectDefinitions[rootId]) continue;

        const definition = fileRootDefinitions[rootId]!;
        try {
          const context = await resolveFileRootContext(rootId);
          sections.push(
            [
              `${rootId} — ${definition.name}`,
              `Kök: ${context.rootRealPath}`,
              "Tür: Yapılandırılmış dosya kökü",
              "Genel dosya CRUD/arama wrapperları Terminal-first akışına taşındı; özel capability’ler kendi kök kurallarını uygular.",
            ].join("\n"),
          );
        } catch (error) {
          sections.push(
            [
              `${rootId} — ${definition.name}`,
              `Kök: ${definition.root}`,
              "Durum: Kullanılamıyor",
              `Neden: ${error instanceof Error ? error.message : String(error)}`,
            ].join("\n"),
          );
        }
      }

      return textResult(
        [
          `Dosya erişim modu: ${fullFileAccess ? "FULL" : "SELECTED"}`,
          `Varsayılan proje: ${defaultProject}`,
          fullFileAccess
            ? "Yapılandırılmış kimliklerin yanında project alanında home veya erişilebilir mutlak klasör yolu kullanılabilir. Git araçları seçilen kökün Git repo olmasını ayrıca doğrular."
            : "Git araçlarında project; dosya araçlarında project alanı yalnız yapılandırılmış kökü seçer.",
          ...sections,
        ].join("\n\n"),
      );
    },
    {
      projectAware: false,
    },
  );

}
