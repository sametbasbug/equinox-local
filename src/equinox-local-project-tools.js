import { prepareReadOnlyGit } from "./workspace-review.js";
export function registerProjectDiscoveryTools({ registerTextTool, projectIds, projectDefinitions, fileRootIds, fileRootDefinitions, fullFileAccess, defaultProject, resolveProjectContext, resolveFileRootContext, execFileImpl, fsImpl, gitEnv, gitPath, textResult } = {}) {
    registerTextTool("list_projects", {
        description: "Equinox Local için yapılandırılmış proje/kök kısayollarını ve etkin Agent Access dosya modunu listeler. Full modda home veya erişilebilir mutlak klasör yolu ayrıca doğrudan kullanılabilir.",
        inputSchema: {},
        annotations: {
            title: "Proje ve erişim köklerini listele",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async () => {
        const sections = [];
        const executable = await gitPath();
        for (const projectId of projectIds) {
            const definition = projectDefinitions[projectId];
            try {
                const context = await resolveProjectContext(projectId);
                if (!executable)
                    throw new Error("Git inspection is unavailable on this installation.");
                const run = await prepareReadOnlyGit({ git: executable, root: context.rootRealPath, projectId, runtimeEnv: gitEnv, exec: execFileImpl, timeout: 15000, defaultMaxBuffer: 1024 * 1024 });
                const runGit = async (args, maxBuffer = 1024 * 1024) => ({ stdout: await run(args, maxBuffer) });
                const gitResult = await runGit(["rev-parse", "--show-toplevel"]);
                const gitRoot = await fsImpl.realpath(gitResult.stdout.trim());
                if (gitRoot !== context.rootRealPath) {
                    throw new Error("İzinli yol bağımsız Git repo kökü değil.");
                }
                const [branchResult, statusResult, originResult] = await Promise.all([
                    runGit(["symbolic-ref", "--quiet", "--short", "HEAD"]).catch(() => ({ stdout: "DETACHED" })),
                    runGit(["status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=all"], 2 * 1024 * 1024),
                    runGit(["remote", "get-url", "origin"]).catch(() => ({ stdout: "" })),
                ]);
                const changeCount = statusResult.stdout
                    .split("\n")
                    .filter(Boolean)
                    .length;
                const origin = String(originResult.stdout ?? "")
                    .replace(/https?:\/\/[^@\s/]+@/gi, "https://[REDACTED]@")
                    .trim();
                sections.push([
                    `${projectId} — ${definition.name}`,
                    `Kök: ${context.rootRealPath}`,
                    `Branch: ${String(branchResult.stdout ?? "").trim() || "DETACHED"}`,
                    `Çalışma ağacı: ${changeCount === 0 ? "Temiz" : `${changeCount} değişiklik`}`,
                    `Origin: ${origin || "Yok"}`,
                ].join("\n"));
            }
            catch (error) {
                sections.push([
                    `${projectId} — ${definition.name}`,
                    `Kök: ${definition.root}`,
                    "Durum: Kullanılamıyor",
                    `Neden: ${error instanceof Error ? error.message : String(error)}`,
                ].join("\n"));
            }
        }
        for (const rootId of fileRootIds) {
            if (projectDefinitions[rootId])
                continue;
            const definition = fileRootDefinitions[rootId];
            try {
                const context = await resolveFileRootContext(rootId);
                sections.push([
                    `${rootId} — ${definition.name}`,
                    `Kök: ${context.rootRealPath}`,
                    "Tür: Yapılandırılmış dosya kökü",
                    "Genel dosya CRUD/arama wrapperları Terminal-first akışına taşındı; özel capability’ler kendi kök kurallarını uygular.",
                ].join("\n"));
            }
            catch (error) {
                sections.push([
                    `${rootId} — ${definition.name}`,
                    `Kök: ${definition.root}`,
                    "Durum: Kullanılamıyor",
                    `Neden: ${error instanceof Error ? error.message : String(error)}`,
                ].join("\n"));
            }
        }
        return textResult([
            `Dosya erişim modu: ${fullFileAccess ? "FULL" : "SELECTED"}`,
            `Varsayılan proje: ${defaultProject}`,
            fullFileAccess
                ? "Yapılandırılmış kimliklerin yanında project alanında home veya erişilebilir mutlak klasör yolu kullanılabilir. Git araçları seçilen kökün Git repo olmasını ayrıca doğrular."
                : "Git araçlarında project; dosya araçlarında project alanı yalnız yapılandırılmış kökü seçer.",
            ...sections,
        ].join("\n\n"));
    }, {
        projectAware: false,
    });
}
