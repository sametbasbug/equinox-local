import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
export async function hashStream(stream) {
    const digest = createHash("sha256");
    let bytes = 0;
    for await (const chunk of stream) {
        bytes += chunk.length;
        digest.update(chunk);
    }
    return Object.freeze({ bytes, sha256: digest.digest("hex") });
}
export async function hashFile(filePath, { suppressCloseErrors = false } = {}) {
    const handle = await fs.open(filePath, "r");
    let result;
    try {
        result = await hashStream(handle.createReadStream({ autoClose: false, highWaterMark: 1024 * 1024 }));
    }
    finally {
        const closing = handle.close();
        if (suppressCloseErrors)
            await closing.catch(() => { });
        else
            await closing;
    }
    return result;
}
/** Stage an immutable pinned archive with bounded memory and no unverified
 * destination. Coalesce small network chunks into 1 MiB writes: archive
 * verification remains byte-for-byte and no partial transfer is retried. */
export async function writeVerifiedArchive(stream, destination, { expectedSha256, maximumBytes, expectedBytes, label = "Pinned dependency archive", }) {
    if (!/^[a-f0-9]{64}$/u.test(expectedSha256) || !Number.isSafeInteger(maximumBytes) || maximumBytes < 1 ||
        (expectedBytes !== undefined && (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > maximumBytes))) {
        throw new Error(`${label} verification contract is invalid.`);
    }
    const temporary = `${destination}.part-${randomBytes(8).toString("hex")}`;
    const handle = await fs.open(temporary, "wx", 0o600);
    const digest = createHash("sha256");
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let used = 0;
    let bytes = 0;
    try {
        try {
            for await (const value of stream) {
                bytes += value.byteLength;
                if (bytes > (expectedBytes ?? maximumBytes))
                    throw new Error(`${label} exceeded the size limit.`);
                digest.update(value);
                let offset = 0;
                while (offset < value.byteLength) {
                    const count = Math.min(buffer.length - used, value.byteLength - offset);
                    buffer.set(value.subarray(offset, offset + count), used);
                    offset += count;
                    used += count;
                    if (used === buffer.length) {
                        await handle.writeFile(buffer);
                        used = 0;
                    }
                }
            }
            if (used)
                await handle.writeFile(buffer.subarray(0, used));
            if (expectedBytes !== undefined && bytes !== expectedBytes)
                throw new Error(`${label} byte count verification failed.`);
            if (digest.digest("hex") !== expectedSha256)
                throw new Error(`${label} SHA-256 verification failed.`);
            await handle.sync();
        }
        finally {
            await handle.close();
        }
        await fs.rename(temporary, destination);
        return Object.freeze({ bytes, sha256: expectedSha256 });
    }
    catch (error) {
        await fs.rm(temporary, { force: true });
        throw error;
    }
}
