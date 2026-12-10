import fs from "node:fs/promises";
import {readBoundedNormalFile, SAFE_FILE_ERROR_CODES} from "./equinox-local-safe-file.js";
import {resolveGitCommonDirectory} from "./equinox-local-mutation-lock.js";
import path from "node:path";

// This reserved namespace is shared by the desktop gateway and Janitor.
export const DESKTOP_CAPTURE_DIRECTORY_PATTERN=/^capture-\d{13}-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
export const DESKTOP_CAPTURE_MARKER=".equinox-desktop-capture";
export const DESKTOP_CAPTURE_MARKER_CONTENT="equinox-local-desktop-capture-v1\n";

export async function assertDesktopScreenshotRoot(root:string):Promise<void>{
  const stat=await fs.lstat(root);
  if(!stat.isDirectory()||stat.isSymbolicLink()||path.relative(root,await fs.realpath(root))!==""){
    throw new Error("Desktop screenshot root must be its canonical, non-symlink Workspace directory.");
  }
}

export async function isOwnedDesktopCapture(directory:string):Promise<boolean>{
  if(!DESKTOP_CAPTURE_DIRECTORY_PATTERN.test(path.basename(directory)))return false;
  const marker=path.join(directory,DESKTOP_CAPTURE_MARKER);
  try{
    const parent=await fs.lstat(directory);
    if(!parent.isDirectory()||parent.isSymbolicLink())return false;
    const expected=Buffer.from(DESKTOP_CAPTURE_MARKER_CONTENT);
    const {data,stat}=await readBoundedNormalFile(marker,{minBytes:expected.length,maxBytes:expected.length,requireSingleLink:true});
    const current=await fs.lstat(marker);
    return current.isFile()&&!current.isSymbolicLink()&&current.dev===stat.dev&&current.ino===stat.ino&&current.mtimeMs===stat.mtimeMs&&data.equals(expected);
  }catch(error){
    if(["ENOENT","ELOOP",...Object.values(SAFE_FILE_ERROR_CODES)].includes((error as NodeJS.ErrnoException).code??""))return false;
    throw error;
  }
}

type WorkspaceRootKey =
  | "worktreeRoot"
  | "visualRoot"
  | "browserScreenshotRoot"
  | "desktopScreenshotRoot"
  | "workflowRoot"
  | "taskRoot"
  | "releaseGateRoot"
  | "observabilityRoot"
  | "repairRoot"
  | "recoveryPolicyRoot"
  | "janitorRoot";

type WorkspaceDirectoryDescriptor = Readonly<{
  key: WorkspaceRootKey;
  directory: string;
  mode: number;
  enforceMode?: boolean;
}>;

type WorkspaceContext = {rootRealPath: string};
type WorkspaceRuntimePaths = Readonly<{
  workspace: WorkspaceContext;
} & Record<WorkspaceRootKey, string>>;

type WorkspaceRuntimeOptions = {
  workspaceProjectId?: string;
  resolveProjectContext: (projectId: string | undefined) => Promise<WorkspaceContext>;
  fsImpl?: Pick<typeof fs, "readFile" | "mkdir" | "appendFile" | "chmod">;
  pathImpl?: Pick<typeof path, "join" | "dirname">;
};

const WORKSPACE_DIRECTORY_DESCRIPTORS: readonly WorkspaceDirectoryDescriptor[] = Object.freeze([
  Object.freeze({ key: "worktreeRoot", directory: "worktrees", mode: 0o755 }),
  Object.freeze({ key: "visualRoot", directory: "visual-regression", mode: 0o755 }),
  Object.freeze({
    key: "browserScreenshotRoot",
    directory: "browser-screenshots",
    mode: 0o700,
    enforceMode: true,
  }),
  Object.freeze({ key: "desktopScreenshotRoot", directory: "desktop-screenshots", mode: 0o700, enforceMode: true }),
  Object.freeze({ key: "workflowRoot", directory: "workflows", mode: 0o700, enforceMode: true }),
  Object.freeze({ key: "taskRoot", directory: "tasks", mode: 0o700, enforceMode: true }),
  Object.freeze({ key: "releaseGateRoot", directory: "release-gates", mode: 0o700, enforceMode: true }),
  Object.freeze({ key: "observabilityRoot", directory: "observability", mode: 0o700, enforceMode: true }),
  Object.freeze({ key: "repairRoot", directory: "repairs", mode: 0o700, enforceMode: true }),
  Object.freeze({ key: "recoveryPolicyRoot", directory: "recovery-policies", mode: 0o700, enforceMode: true }),
  Object.freeze({ key: "janitorRoot", directory: "janitor", mode: 0o700, enforceMode: true }),
]);

const GIT_EXCLUDE_ENTRIES = Object.freeze([
  "/worktrees/",
  "/visual-regression/",
  "/desktop-screenshots/",
  "/browser-screenshots/",
  "/workflows/",
  "/tasks/",
  "/release-gates/",
  "/observability/",
  "/repairs/",
  "/recovery-policies/",
  "/janitor/",
  "/V4.0_OBSERVABILITY_SELF_HEALING_PLAN.md",
]);

export function createEquinoxLocalWorkspaceRuntime({
  workspaceProjectId,
  resolveProjectContext,
  fsImpl = fs,
  pathImpl = path,
}: WorkspaceRuntimeOptions) {
  const resolveWorkspaceRuntimePaths = async (): Promise<WorkspaceRuntimePaths> => {
    const workspace = await resolveProjectContext(workspaceProjectId);
    return Object.freeze({
      workspace,
      ...Object.fromEntries(WORKSPACE_DIRECTORY_DESCRIPTORS.map(({ key, directory }) => [
        key,
        pathImpl.join(workspace.rootRealPath, directory),
      ])) as Record<WorkspaceRootKey, string>,
    });
  };

  const ensureWorkspaceRuntimeDirectories = async () => {
    const runtimePaths = await resolveWorkspaceRuntimePaths();
    const { workspace } = runtimePaths;
    // A plain folder must not acquire a fake .git directory. Linked worktrees
    // share the real common Git directory for local excludes.
    const commonDir = await resolveGitCommonDirectory(workspace.rootRealPath).catch(error => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    });
    if (commonDir) {
      const gitExcludePath = pathImpl.join(commonDir, "info", "exclude");

      let existing = "";
      try {
        existing = await fsImpl.readFile(gitExcludePath, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException | null | undefined)?.code !== "ENOENT") {
          throw error;
        }
      }

      const existingLines = new Set(
        existing
          .split(/\r?\n/u)
          .map((line) => line.trim()),
      );
      const missing = GIT_EXCLUDE_ENTRIES.filter((entry) => !existingLines.has(entry));

      if (missing.length > 0) {
        await fsImpl.mkdir(pathImpl.dirname(gitExcludePath), {
          recursive: true,
          mode: 0o755,
        });
        const prefix = existing && !existing.endsWith("\n") ? "\n" : "";
        await fsImpl.appendFile(
          gitExcludePath,
          `${prefix}${missing.join("\n")}\n`,
          { mode: 0o644 },
        );
      }
    }

    await Promise.all(WORKSPACE_DIRECTORY_DESCRIPTORS.map(({ key, mode }) =>
      fsImpl.mkdir(runtimePaths[key], {
        recursive: true,
        mode,
      }),
    ));
    for (const { key, enforceMode } of WORKSPACE_DIRECTORY_DESCRIPTORS) {
      if (enforceMode) {
        await fsImpl.chmod(runtimePaths[key], 0o700).catch(() => {});
      }
    }

    return {
      workspace,
      ...Object.fromEntries(WORKSPACE_DIRECTORY_DESCRIPTORS.map(({ key }) => [key, runtimePaths[key]])),
    };
  };

  return Object.freeze({
    resolveWorkspaceRuntimePaths,
    ensureWorkspaceRuntimeDirectories,
  });
}
