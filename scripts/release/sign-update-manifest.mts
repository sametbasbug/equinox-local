// Key loading for the maintained signed Main publication tools. The historical
// numbered Stable manifest writer is no longer an active release operation.
import { createPrivateKey } from "node:crypto";
import { fstatSync, readSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { readBoundedNormalFile } from "../../src/equinox-local-safe-file.js";
const MAX_PRIVATE_KEY_BYTES = 16 * 1024;
type KeyReadOptions = {repositoryRoot?:string;fsImpl?:typeof fs;uid?:number|null|undefined};
type KeyDescriptorReadOptions = {uid?:number|null|undefined;fstatImpl?:typeof fstatSync;readImpl?:typeof readSync};

function inside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function readPrivateUpdateSigningKeyFromFd(fd: number, {
  uid = typeof process.getuid === "function" ? process.getuid() : null,
  fstatImpl = fstatSync,
  readImpl = readSync,
}: KeyDescriptorReadOptions = {}) {
  if (!Number.isInteger(fd) || fd < 3 || fd > 1024) throw new Error("Update signing key file descriptor is invalid.");
  const stat = fstatImpl(fd);
  if (!stat.isFile()) throw new Error("Update signing private key descriptor must reference a normal file.");
  if (!Number.isSafeInteger(stat.size) || stat.size < 1 || stat.size > MAX_PRIVATE_KEY_BYTES) {
    throw new Error("Update signing private key size is outside the allowed range.");
  }
  if ((stat.mode & 0o777) !== 0o600) throw new Error("Update signing private key permissions must be 0600.");
  if (Number.isInteger(uid) && Number.isInteger(stat.uid) && stat.uid !== uid) {
    throw new Error("Update signing private key must be owned by the current user.");
  }
  const buffer = Buffer.allocUnsafe(MAX_PRIVATE_KEY_BYTES + 1);
  let total = 0;
  while (total < buffer.length) {
    const bytesRead = readImpl(fd, buffer, total, buffer.length - total, total);
    if (bytesRead === 0) break;
    total += bytesRead;
  }
  if (total < 1 || total > MAX_PRIVATE_KEY_BYTES) throw new Error("Update signing private key size changed while being read.");
  const privateKey = createPrivateKey(buffer.subarray(0, total));
  if (privateKey.asymmetricKeyType !== "ed25519") throw new Error("Update signing key must be an Ed25519 private key.");
  return privateKey;
}

export async function readPrivateUpdateSigningKey(privateKeyPath: string, {
  repositoryRoot,
  fsImpl = fs,
  uid = typeof process.getuid === "function" ? process.getuid() : null,
}: KeyReadOptions = {}) {
  if (typeof privateKeyPath !== "string" || !path.isAbsolute(privateKeyPath)) {
    throw new Error("Update signing key path must be absolute.");
  }
  const resolved = path.resolve(privateKeyPath);
  if (repositoryRoot && inside(path.resolve(repositoryRoot), resolved)) {
    throw new Error("Update signing private key must live outside the repository.");
  }
  const { data: pem, stat } = await readBoundedNormalFile(resolved, {
    fsImpl,
    minBytes: 1,
    maxBytes: MAX_PRIVATE_KEY_BYTES,
    encoding: "utf8",
    label: "Update signing private key",
  });
  if ((stat.mode & 0o777) !== 0o600) {
    throw new Error("Update signing private key permissions must be 0600.");
  }
  if (Number.isInteger(uid) && Number.isInteger(stat.uid) && stat.uid !== uid) {
    throw new Error("Update signing private key must be owned by the current user.");
  }
  const privateKey = createPrivateKey(pem);
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new Error("Update signing key must be an Ed25519 private key.");
  }
  return privateKey;
}
