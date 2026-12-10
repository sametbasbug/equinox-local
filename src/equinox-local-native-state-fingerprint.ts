import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { constants, type Stats } from "node:fs";
import path from "node:path";

type NativeTreeFs = Pick<typeof fs, "open" | "lstat" | "readdir">;
export type NativeStateFingerprint = Readonly<{
  schemaVersion: 1;
  sha256: string;
  entries: number;
  bytes: number;
}>;
type FingerprintRow = Readonly<
  { type: "dir"; relative: string; mode: number } |
  { type: "file"; relative: string; mode: number; bytes: number; sha256: string }
>;


const MAX_ENTRIES = 20_000;
const MAX_BYTES = 2 * 1024 * 1024 * 1024;
const DOMAIN = "equinox-local-native-state-v1\0";

// At most four files are open concurrently; read each through a bounded
// buffer without allocating a per-file ReadStream and async iterator.
const FILE_BATCH = 4;
const METADATA_BATCH = 16;
const HASH_BUFFER_BYTES = 1024 * 1024;
function sameEntry(a: Stats, b: Stats): boolean {
  return !b.isSymbolicLink() && a.dev === b.dev && a.ino === b.ino &&
    a.mode === b.mode && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}
async function hashFile(filePath: string, admitted: Stats, fsImpl: NativeTreeFs): Promise<string> {
  const expectedBytes = admitted.size;
  const digest = createHash("sha256");
  const flags = constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK);
  const current = await fsImpl.lstat(filePath);
  if (!sameEntry(admitted, current)) throw new Error("Native state file changed before opening.");
  const handle = await fsImpl.open(filePath, flags);
  try {
    const before = await handle.stat();
    if (!before.isFile() || !sameEntry(admitted, before)) throw new Error("Native state file changed before hashing.");
    const buffer = Buffer.allocUnsafe(Math.max(1, Math.min(expectedBytes, HASH_BUFFER_BYTES)));
    let offset = 0;
    while (offset < expectedBytes) {
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, expectedBytes - offset), offset);
      if (bytesRead === 0) throw new Error("Native state file ended during hashing.");
      digest.update(buffer.subarray(0, bytesRead));
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (!sameEntry(before, after) || !sameEntry(after, await fsImpl.lstat(filePath)))
      throw new Error("Native state file changed during hashing.");
  } finally {
    await handle.close();
  }
  return digest.digest("hex");
}

export async function fingerprintEquinoxLocalNativeState(root: unknown, { fsImpl = fs }: { fsImpl?: NativeTreeFs } = {}): Promise<NativeStateFingerprint> {
  if (typeof root !== "string" || !path.isAbsolute(root)) throw new Error("Native state fingerprint root must be absolute.");
  const rootStat = await fsImpl.lstat(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error("Native state fingerprint root must be a normal directory.");
  const rows: FingerprintRow[] = [];
  const files: { absolute: string; relative: string; mode: number; bytes: number; stat: Stats; row: number }[] = [];
  const stack: { absolute: string; relative: string; stat: Stats }[] = [{ absolute: root, relative: "", stat: rootStat }];
  let entries = 0;
  let bytes = 0;
  while (stack.length) {
    const current = stack.pop();
    if (!current) break;
    if (!sameEntry(current.stat, await fsImpl.lstat(current.absolute))) throw new Error("Native state directory changed before traversal.");
    const children = await fsImpl.readdir(current.absolute, { withFileTypes: true });
    children.sort((a, b) => a.name.localeCompare(b.name, "en"));
    // Preserve the original deterministic traversal/order while overlapping
    // bounded filesystem operations. Never descend before lstat admission.
    children.reverse();
    for (let index = 0; index < children.length; index += METADATA_BATCH) {
      const batch = children.slice(index, index + METADATA_BATCH);
      entries += batch.length;
      if (entries > MAX_ENTRIES) throw new Error("Native state fingerprint contains too many entries.");
      const inspected = await Promise.all(batch.map(async child => {
        const absolute = path.join(current.absolute, child.name);
        const relative = current.relative ? `${current.relative}/${child.name}` : child.name;
        return { absolute, relative, stat: await fsImpl.lstat(absolute) };
      }));
      for (const { stat } of inspected) {
        if (stat.isSymbolicLink()) throw new Error("Native state fingerprint may not contain symbolic links or junctions.");
        if (!stat.isDirectory() && !stat.isFile()) throw new Error("Native state fingerprint contains an unsupported filesystem entry.");
        if (stat.isFile()) {
          bytes += stat.size;
          if (bytes > MAX_BYTES) throw new Error("Native state fingerprint exceeds the size limit.");
        }
      }
      // Record slots in precisely the previous traversal order, then hash
      // the admitted files across directory boundaries. Tiny directories no
      // longer force a complete worker barrier for each group of files.
      for (const { absolute, relative, stat } of inspected) {
        const mode = stat.mode & 0o777;
        if (stat.isDirectory()) {
          rows.push(Object.freeze({ type: "dir", relative, mode }));
          stack.push({ absolute, relative, stat });
        } else {
          files.push({ absolute, relative, mode, bytes: stat.size, stat, row: rows.length });
          rows.push(Object.freeze({ type: "file", relative, mode, bytes: stat.size, sha256: "" }));
        }
      }
    }
  }
  let cursor = 0;
  let failed = false;
  const workers = Array.from({ length: Math.min(FILE_BATCH, files.length) }, async () => {
    try {
      while (!failed && cursor < files.length) {
        const item = files[cursor++]!;
        const sha256 = await hashFile(item.absolute, item.stat, fsImpl);
        rows[item.row] = Object.freeze({ type: "file", relative: item.relative, mode: item.mode, bytes: item.bytes, sha256 });
      }
    } catch (error) {
      failed = true;
      throw error;
    }
  });
  const results = await Promise.allSettled(workers);
  for (const result of results) if (result.status === "rejected") throw result.reason;
  rows.sort((a, b) => a.relative.localeCompare(b.relative, "en"));
  const digest = createHash("sha256");
  digest.update(DOMAIN);
  for (const row of rows) {
    digest.update(`${row.type}\0${row.relative}\0${row.mode}\0`);
    if (row.type === "file") digest.update(`${row.bytes}\0${row.sha256}\0`);
  }
  return Object.freeze({ schemaVersion: 1, sha256: digest.digest("hex"), entries, bytes });
}
