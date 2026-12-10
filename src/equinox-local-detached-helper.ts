import type { spawn as spawnChild, ChildProcess } from "node:child_process";

type SpawnImpl = typeof spawnChild;
type SpawnOptions = Parameters<SpawnImpl>[2];
type LaunchOptions = {
  spawnImpl?: SpawnImpl;
  command?: unknown;
  args?: unknown;
  options?: SpawnOptions;
  label?: string;
  spawnTimeoutMs?: number;
};

export async function launchDetachedHelper({
  spawnImpl,
  command,
  args = [],
  options = {},
  label = "Detached helper",
  spawnTimeoutMs = 1000,
}: LaunchOptions = {}): Promise<ChildProcess> {
  if (typeof spawnImpl !== "function") throw new Error(`${label} spawn function is unavailable.`);
  if (typeof command !== "string" || !command) throw new Error(`${label} command is required.`);
  if (!Array.isArray(args) || args.some((item) => typeof item !== "string")) {
    throw new Error(`${label} arguments must be text.`);
  }
  if (!Number.isInteger(spawnTimeoutMs) || spawnTimeoutMs < 1 || spawnTimeoutMs > 10_000) {
    throw new Error(`${label} spawn timeout is invalid.`);
  }

  let child: ChildProcess;
  try {
    // Detached helpers always execute an explicit program with argv, never a shell.
    child = spawnImpl(command, args, { ...options, shell: false });
  } catch (error) {
    throw new Error(`${label} failed to start: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (
    !child ||
    typeof child.on !== "function" ||
    typeof child.once !== "function" ||
    typeof child.unref !== "function"
  ) {
    throw new Error(`${label} failed to start.`);
  }

  // Keep late process errors handled after the acknowledgement listeners are
  // retired. A timed-out spawn is ambiguous; never replay it automatically.
  child.on("error", () => {});
  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = <T>(fn: (value: T) => void, value: T) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.off("error", onError);
        child.off("spawn", onSpawn);
        fn(value);
      };
      const onError = (error: Error) => finish(reject,
        new Error(`${label} failed to start: ${error instanceof Error ? error.message : String(error)}`));
      const onSpawn = () => finish(resolve, undefined);
      const timer = setTimeout(() => {
        finish(reject, new Error(`${label} spawn acknowledgement timed out; outcome is unknown.`));
      }, spawnTimeoutMs);
      child.once("error", onError);
      child.once("spawn", onSpawn);
    });
  } finally {
    child.unref();
  }
  return child;
}
