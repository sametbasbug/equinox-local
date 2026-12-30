import * as z from "zod/v4";
import { prepareReadOnlyGit } from "./workspace-review.js";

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
  inputSchema: Record<string, z.ZodType>;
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
  handler: (input: {detail?: "compact" | "full"}) => Promise<unknown>,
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
  gitPath: () => Promise<string | null>;
  textResult: (value: string) => unknown;
};

export function registerProjectDiscoveryTools({ registerTextTool, projectIds, projectDefinitions, fileRootIds, fileRootDefinitions, fullFileAccess, defaultProject, resolveProjectContext, resolveFileRootContext, execFileImpl, fsImpl, gitEnv, gitPath, textResult }: RegistrationOptions = {} as RegistrationOptions) {
  registerTextTool(
    "list_projects",
    {
      description:
        "List configured project and file-root shortcuts and the current Agent Access file mode. Compact validates each root and returns IDs/paths without Git subprocesses. Full also checks Git branch, changes and remote; use project_context for one project's current context. Full Agent Access also allows home and accessible absolute directory paths.",
      inputSchema: {
        detail: z.enum(["compact","full"]).default("full").describe("Compact root inventory; full additionally inspects repository Git status."),
      },
      annotations: {
        title: "Proje ve erişim köklerini listele",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({detail="full"}={}) => {
      const compact=detail==="compact";
      const sections = [];
      const executable = compact?null:await gitPath().catch(()=>null);

      for (const projectId of projectIds) {
        const definition = projectDefinitions[projectId]!;

        let context:RootContext;
        try {
          context=await resolveProjectContext(projectId);
        }catch(error){
          sections.push([
            `${projectId} — ${definition.name}`,
            `Kök: ${definition.root}`,
            "Durum: Kullanılamıyor",
            `Neden: ${error instanceof Error?error.message:String(error)}`,
          ].join("\n"));
          continue;
        }
        if(compact){
          sections.push(`${projectId} — ${definition.name} | ${context.rootRealPath}`);
          continue;
        }
        try {
          if (!executable) throw new Error("Git inspection is unavailable on this installation.");
          const run=await prepareReadOnlyGit({git:executable,root:context.rootRealPath,projectId,runtimeEnv:gitEnv,exec:execFileImpl,timeout:15000,defaultMaxBuffer:1024*1024});
          const runGit=async(args:string[],maxBuffer=1024*1024)=>({stdout:await run(args,maxBuffer)});
          const gitResult = await runGit(["rev-parse","--show-toplevel"]);
          const gitRoot = await fsImpl.realpath(gitResult.stdout.trim());

          if (gitRoot !== context.rootRealPath) {
            throw new Error("İzinli yol bağımsız Git repo kökü değil.");
          }

          const [branchResult, statusResult, originResult] = await Promise.all([
            runGit(["symbolic-ref","--quiet","--short","HEAD"]).catch(()=>({stdout:"DETACHED"})),
            runGit(["status","--porcelain=v1","--untracked-files=all","--ignore-submodules=all"],2*1024*1024),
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
              `Kök: ${context.rootRealPath}`,
              "Durum: Kök doğrulandı; Git durumu kullanılamıyor",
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
          if(compact){
            sections.push(`${rootId} — ${definition.name} | ${context.rootRealPath} (dosya kökü)`);
            continue;
          }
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

      if(compact){
        return textResult([
          `Dosya erişim modu: ${fullFileAccess?"FULL":"SELECTED"} | Varsayılan proje: ${defaultProject}`,
          fullFileAccess?"Yapılandırılmış kimlik, home veya erişilebilir mutlak klasör yolu kullanılabilir.":"Yalnız yapılandırılmış kök kimlikleri kullanılabilir.",
          "Kullanılabilir kökler doğrulandı; Git durumuna bakılmadı. project_context ile tek projeyi incele veya detail:full kullan.",
          ...sections,
        ].join("\n"));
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
