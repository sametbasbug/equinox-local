import fs from "node:fs/promises";
import { constants as fileConstants } from "node:fs";
import path from "node:path";
import { createInflate } from "node:zlib";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
// @ts-expect-error: pngjs v7 has no bundled declarations; use the existing runtime dependency.
import { PNG } from "pngjs";
import { createProtectedAgentPathChecker, hasUnsafeWindowsPathSegment, isSensitiveAgentName, isInsideConfiguredAgentRoots, } from "./equinox-local-agent-path-policy.js";
import { assertDesktopScreenshotRoot, isOwnedDesktopCapture, DESKTOP_CAPTURE_DIRECTORY_PATTERN, DESKTOP_CAPTURE_MARKER } from "./equinox-local-workspace-runtime.js";
export const MAX_IMAGE_VIEW_BYTES = 12 * 1024 * 1024;
export const MAX_IMAGE_VIEW_DIMENSION = 20_000;
export const MAX_IMAGE_VIEW_PIXELS = 100_000_000;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const JPEG_SOF_MARKERS = new Set([
    0xc0, 0xc1, 0xc2, 0xc3,
    0xc5, 0xc6, 0xc7,
    0xc9, 0xca, 0xcb,
    0xcd, 0xce, 0xcf,
]);
function assertSafePathParts(absolutePath) {
    if (hasUnsafeWindowsPathSegment(absolutePath))
        throw new Error("Image path contains an unsafe Windows path segment.");
    const parts = absolutePath.slice(path.parse(absolutePath).root.length).split(path.sep).filter(Boolean);
    for (const part of parts) {
        if (part.toLowerCase() === ".git")
            throw new Error("Image path cannot traverse a .git directory.");
        if (isSensitiveAgentName(part)) {
            throw new Error(`Image path contains a protected sensitive name: ${part}`);
        }
    }
}
function inspectPng(buffer) {
    if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE))
        return null;
    if (buffer.length < 33 || buffer.readUInt32BE(8) !== 13 || buffer.subarray(12, 16).toString("ascii") !== "IHDR" || buffer[28] > 1) {
        throw new Error("PNG image is missing a valid IHDR header.");
    }
    return {
        mimeType: "image/png",
        width: buffer.readUInt32BE(16),
        height: buffer.readUInt32BE(20),
    };
}
// pngjs bounds ordinary scanline inflation but not Adam7. Validate the
// same IDAT stream against its maximum raw scanline size before decoding.
// Keep valid interlaced PNGs supported without holding an extra raw bitmap.
async function validatePngDecode(buffer, width, height) {
    const parts = [];
    let ended = false;
    for (let offset = 8; offset + 12 <= buffer.length;) {
        const size = buffer.readUInt32BE(offset), end = offset + 12 + size;
        if (end > buffer.length)
            throw new Error("PNG chunk exceeds the image file.");
        const kind = buffer.toString("ascii", offset + 4, offset + 8);
        if (kind === "IHDR" && offset !== 8)
            throw new Error("PNG contains a repeated IHDR.");
        if (kind === "IDAT" && buffer[28] === 1)
            parts.push(buffer.subarray(offset + 8, end - 4));
        if (kind === "IEND") {
            ended = true;
            break;
        }
        offset = end;
    }
    if (!ended)
        throw new Error("PNG is missing IEND.");
    if (buffer[28] !== 1)
        return;
    // At most eight bytes per pixel (16-bit RGBA), plus filter/packing
    // overhead for seven passes. Dimensions are already pixel-budget checked.
    const maximum = width * height * 8 + height * 14;
    let received = 0;
    await pipeline(Readable.from(parts), createInflate(), new Writable({
        write(chunk, _encoding, callback) {
            received += chunk.length;
            callback(received > maximum ? new Error("PNG exceeds the bounded interlaced decode size.") : undefined);
        },
    }));
}
function inspectJpeg(buffer) {
    if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8)
        return null;
    let offset = 2;
    while (offset + 3 < buffer.length) {
        if (buffer[offset] !== 0xff) {
            offset += 1;
            continue;
        }
        while (offset < buffer.length && buffer[offset] === 0xff)
            offset += 1;
        if (offset >= buffer.length)
            break;
        const marker = buffer[offset];
        offset += 1;
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7))
            continue;
        if (offset + 2 > buffer.length)
            break;
        const segmentLength = buffer.readUInt16BE(offset);
        if (segmentLength < 2 || offset + segmentLength > buffer.length)
            break;
        if (JPEG_SOF_MARKERS.has(marker)) {
            if (segmentLength < 7)
                break;
            return {
                mimeType: "image/jpeg",
                height: buffer.readUInt16BE(offset + 3),
                width: buffer.readUInt16BE(offset + 5),
            };
        }
        if (marker === 0xda)
            break;
        offset += segmentLength;
    }
    throw new Error("JPEG image dimensions could not be validated.");
}
function readUInt24LE(buffer, offset) {
    return buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16);
}
function inspectWebp(buffer) {
    if (buffer.length < 20 ||
        buffer.subarray(0, 4).toString("ascii") !== "RIFF" ||
        buffer.subarray(8, 12).toString("ascii") !== "WEBP")
        return null;
    let offset = 12;
    while (offset + 8 <= buffer.length) {
        const chunk = buffer.subarray(offset, offset + 4).toString("ascii");
        const chunkLength = buffer.readUInt32LE(offset + 4);
        const dataOffset = offset + 8;
        if (dataOffset + chunkLength > buffer.length)
            break;
        if (chunk === "VP8X" && chunkLength >= 10) {
            return {
                mimeType: "image/webp",
                width: 1 + readUInt24LE(buffer, dataOffset + 4),
                height: 1 + readUInt24LE(buffer, dataOffset + 7),
            };
        }
        if (chunk === "VP8L" && chunkLength >= 5 && buffer[dataOffset] === 0x2f) {
            const b1 = buffer[dataOffset + 1];
            const b2 = buffer[dataOffset + 2];
            const b3 = buffer[dataOffset + 3];
            const b4 = buffer[dataOffset + 4];
            return {
                mimeType: "image/webp",
                width: 1 + b1 + ((b2 & 0x3f) << 8),
                height: 1 + (b2 >> 6) + (b3 << 2) + ((b4 & 0x0f) << 10),
            };
        }
        if (chunk === "VP8 " && chunkLength >= 10 &&
            buffer[dataOffset + 3] === 0x9d &&
            buffer[dataOffset + 4] === 0x01 &&
            buffer[dataOffset + 5] === 0x2a) {
            return {
                mimeType: "image/webp",
                width: buffer.readUInt16LE(dataOffset + 6) & 0x3fff,
                height: buffer.readUInt16LE(dataOffset + 8) & 0x3fff,
            };
        }
        offset = dataOffset + chunkLength + (chunkLength % 2);
    }
    throw new Error("WebP image dimensions could not be validated.");
}
export function inspectImageBuffer(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error("Image file is empty.");
    }
    const metadata = inspectPng(buffer) ?? inspectJpeg(buffer) ?? inspectWebp(buffer);
    if (!metadata) {
        throw new Error("Unsupported image format. image_view supports PNG, JPEG and WebP.");
    }
    const { width, height } = metadata;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new Error("Image dimensions are invalid.");
    }
    if (width > MAX_IMAGE_VIEW_DIMENSION || height > MAX_IMAGE_VIEW_DIMENSION) {
        throw new Error(`Image dimensions exceed the ${MAX_IMAGE_VIEW_DIMENSION}px safety limit.`);
    }
    if (width * height > MAX_IMAGE_VIEW_PIXELS) {
        throw new Error(`Image exceeds the ${MAX_IMAGE_VIEW_PIXELS} pixel safety budget.`);
    }
    return Object.freeze(metadata);
}
const PNG_REGION_WORKER_TIMEOUT_MS = 30_000;
const MAX_PENDING_LARGE_PNG_REGIONS = 4;
// A large decode can occupy the event loop for hundreds of milliseconds. Keep
// only one large CPU-heavy crop active at a time, not unrelated MCP calls.
let largeRegionTail = Promise.resolve();
let pendingLargeRegions = 0;
async function renderPngRegion(buffer, { sourceWidth, sourceHeight, region, zoom }) {
    const { x, y, width, height } = region;
    const outWidth = width * zoom, outHeight = height * zoom;
    await validatePngDecode(buffer, sourceWidth, sourceHeight);
    const source = PNG.sync.read(buffer, { checkCRC: true });
    if (source.width !== sourceWidth || source.height !== sourceHeight)
        throw new Error("PNG dimensions changed during decoding.");
    const output = new PNG({ width: outWidth, height: outHeight });
    for (let row = 0; row < height; row++) {
        const srcStart = ((y + row) * source.width + x) * 4;
        const dstStart = row * zoom * outWidth * 4;
        if (zoom === 1)
            source.data.copy(output.data, dstStart, srcStart, srcStart + width * 4);
        else {
            for (let col = 0; col < width; col++) {
                const src = srcStart + col * 4;
                for (let repeat = 0; repeat < zoom; repeat++) {
                    const dst = dstStart + (col * zoom + repeat) * 4;
                    output.data[dst] = source.data[src];
                    output.data[dst + 1] = source.data[src + 1];
                    output.data[dst + 2] = source.data[src + 2];
                    output.data[dst + 3] = source.data[src + 3];
                }
            }
            for (let repeat = 1; repeat < zoom; repeat++)
                output.data.copy(output.data, dstStart + repeat * outWidth * 4, dstStart, dstStart + outWidth * 4);
        }
    }
    const encoded = PNG.sync.write(output);
    if (encoded.length > MAX_IMAGE_VIEW_BYTES)
        throw new Error("Encoded region exceeds image output budget.");
    return encoded;
}
function runLargePngRegion(buffer, request) {
    // Each source is already limited to 12 MiB. Cap retained queued inputs at
    // 48 MiB and include queue time in the processing deadline.
    if (pendingLargeRegions >= MAX_PENDING_LARGE_PNG_REGIONS)
        return Promise.reject(new Error("PNG region processing is busy; wait for an existing crop to finish."));
    pendingLargeRegions++;
    const deadline = performance.now() + PNG_REGION_WORKER_TIMEOUT_MS;
    const run = () => new Promise((resolve, reject) => {
        const remaining = Math.ceil(deadline - performance.now());
        if (remaining <= 0) {
            reject(new Error("PNG region processing exceeded its time budget."));
            return;
        }
        // Copy the known bounded source once, then transfer ownership of the copy;
        // neither a local path nor a new file read is sent to the worker.
        const bytes = new Uint8Array(buffer);
        const worker = new Worker(new URL(import.meta.url), {
            workerData: { kind: "equinox-png-region", bytes, request },
            transferList: [bytes.buffer], execArgv: [],
            resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 },
        });
        let settled = false;
        const finish = (error, result) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            // Release the CPU slot only after the worker has exited, including on
            // timeout/failure. Do not retry a decode on the MCP event loop.
            void worker.terminate().catch(() => { }).then(() => {
                if (error)
                    reject(error);
                else
                    resolve(result);
            });
        };
        const timer = setTimeout(() => finish(new Error("PNG region processing exceeded its time budget.")), remaining);
        worker.once("message", (message) => {
            const output = message?.bytes;
            if (message?.ok && output instanceof Uint8Array && output.byteLength > 0 && output.byteLength <= MAX_IMAGE_VIEW_BYTES) {
                finish(null, Buffer.from(output.buffer, output.byteOffset, output.byteLength));
            }
            else
                finish(new Error(message?.error || "PNG region processing failed."));
        });
        worker.once("error", error => finish(error instanceof Error ? error : new Error(String(error))));
        worker.once("exit", code => finish(new Error(`PNG region worker exited before returning a result (${code}).`)));
    });
    const result = largeRegionTail.then(run).finally(() => { pendingLargeRegions--; });
    largeRegionTail = result.then(() => { }, () => { });
    return result;
}
if (!isMainThread && workerData?.kind === "equinox-png-region") {
    const source = workerData.bytes;
    void renderPngRegion(Buffer.from(source.buffer, source.byteOffset, source.byteLength), workerData.request).then(encoded => {
        const bytes = new Uint8Array(encoded);
        parentPort?.postMessage({ ok: true, bytes }, [bytes.buffer]);
    }, error => parentPort?.postMessage({ ok: false, error: error instanceof Error ? error.message.slice(0, 1000) : "PNG region processing failed." }));
}
// The desktop gateway writes its own temporary screenshots inside the
// Workspace, which public installations put under protected app data.
// Admit only known image artifacts in a canonical owned capture directory.
// Do not expose the remainder of Workspace, application data or credentials.
async function isManagedDesktopImage(candidate, root, fsImpl) {
    if (!root)
        return false;
    const parts = path.relative(root, candidate).split(path.sep);
    if (!DESKTOP_CAPTURE_DIRECTORY_PATTERN.test(parts[0] ?? ""))
        return false;
    if (!((parts.length === 2 && parts[1] === "screenshot.png") ||
        (parts.length === 3 && parts[1] === "frames" && /^(?:keep-\d{4}|contact|window)\.png$/u.test(parts[2] ?? ""))))
        return false;
    await assertDesktopScreenshotRoot(root);
    const capture = path.join(root, parts[0]);
    const directories = parts.length === 3 ? [capture, path.join(capture, "frames")] : [capture];
    for (const directory of directories) {
        const stat = await fsImpl.lstat(directory);
        if (!stat.isDirectory() || stat.isSymbolicLink() || path.relative(directory, await fsImpl.realpath(directory)) !== "")
            return false;
    }
    const marker = await fsImpl.lstat(path.join(capture, DESKTOP_CAPTURE_MARKER));
    if (!marker.isFile() || marker.isSymbolicLink() || marker.nlink !== 1 ||
        path.relative(path.join(capture, DESKTOP_CAPTURE_MARKER), await fsImpl.realpath(path.join(capture, DESKTOP_CAPTURE_MARKER))) !== "")
        return false;
    return isOwnedDesktopCapture(capture);
}
export async function resolveImageViewPath({ filePath, fullFileAccess, fileRootIds, resolveFileRootContext, homeDir, fsImpl = fs, desktopScreenshotRoot, }) {
    if (typeof filePath !== "string" || !path.isAbsolute(filePath)) {
        throw new Error("image_view requires an absolute local image path.");
    }
    if (hasUnsafeWindowsPathSegment(filePath))
        throw new Error("Image path contains an unsafe Windows path segment.");
    const candidate = path.normalize(filePath);
    assertSafePathParts(candidate);
    const isProtectedPath = createProtectedAgentPathChecker(homeDir);
    const managed = await isManagedDesktopImage(candidate, desktopScreenshotRoot, fsImpl);
    if (isProtectedPath(candidate) && !managed) {
        throw new Error("Image path is inside a protected credential or application-data area.");
    }
    const stats = await fsImpl.lstat(candidate);
    if (!stats.isFile() || stats.isSymbolicLink() || stats.nlink !== 1) {
        throw new Error("image_view requires an exclusive normal file, not a symbolic or hard-link alias.");
    }
    if (stats.size < 1 || stats.size > MAX_IMAGE_VIEW_BYTES) {
        throw new Error(`Image file must be between 1 byte and ${MAX_IMAGE_VIEW_BYTES / 1024 / 1024} MB.`);
    }
    const realCandidate = await fsImpl.realpath(candidate);
    assertSafePathParts(realCandidate);
    if (managed && path.relative(candidate, realCandidate) !== "")
        throw new Error("Managed image path changed or traverses a link.");
    if (isProtectedPath(realCandidate) && !managed) {
        throw new Error("Image resolves into a protected credential or application-data area.");
    }
    if (!fullFileAccess && !managed && !await isInsideConfiguredAgentRoots(realCandidate, fileRootIds, resolveFileRootContext)) {
        throw new Error("Image path is outside the configured Selected Agent Access roots.");
    }
    return Object.freeze({ absolutePath: realCandidate, bytes: stats.size, dev: stats.dev, ino: stats.ino, managed });
}
export function registerImageViewTools({ registerRawTool, z, fullFileAccess, fileRootIds, resolveFileRootContext, homeDir, fsImpl = fs, resolveDesktopScreenshotRoot, }) {
    registerRawTool("image_view", {
        description: "Preferred first choice for visually inspecting a PNG, JPEG or WebP that already exists on this computer. Reads the local path directly as real MCP image content so the model can see it without file_export, ChatGPT attachment upload, or a container-copy workflow. Use file_export only when the user actually wants the file transferred into ChatGPT. For an existing PNG screenshot, use optional region and zoom to inspect an exact pixel crop without recapturing or writing files. This is a bounded read-only visual primitive, not a generic file reader. Selected Agent Access stays inside configured roots; verified managed desktop PNG artifacts are also available. Full mode still blocks other protected credential/application-data paths and symbolic or hard-link aliases.",
        inputSchema: {
            path: z.string().min(1).max(4096).describe("Absolute local path to a PNG, JPEG or WebP image"),
            region: z.object({
                x: z.number().int().min(0).max(MAX_IMAGE_VIEW_DIMENSION),
                y: z.number().int().min(0).max(MAX_IMAGE_VIEW_DIMENSION),
                width: z.number().int().min(1).max(MAX_IMAGE_VIEW_DIMENSION),
                height: z.number().int().min(1).max(MAX_IMAGE_VIEW_DIMENSION),
            }).strict().optional().describe("Crop an existing PNG in image pixels, without a new screenshot or file write."),
            zoom: z.number().int().min(1).max(4).default(1).optional().describe("Nearest-neighbor magnification of a PNG region, 1–4x."),
        },
        annotations: {
            title: "Inspect local image directly",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ path: filePath, region, zoom = 1 }) => {
        const resolved = await resolveImageViewPath({
            filePath,
            fullFileAccess,
            fileRootIds,
            resolveFileRootContext,
            homeDir,
            fsImpl,
            desktopScreenshotRoot: await resolveDesktopScreenshotRoot?.(),
        });
        // Keep validation and bytes tied to one no-follow descriptor, not a reopened path.
        const handle = await fsImpl.open(resolved.absolutePath, fileConstants.O_RDONLY | (process.platform === "win32" ? 0 : fileConstants.O_NOFOLLOW) | (fileConstants.O_NONBLOCK ?? 0));
        let buffer;
        try {
            const opened = await handle.stat();
            if (!opened.isFile() || opened.size !== resolved.bytes || opened.size > MAX_IMAGE_VIEW_BYTES ||
                opened.dev !== resolved.dev || opened.ino !== resolved.ino || opened.nlink !== 1) {
                throw new Error("Image file changed while it was being read; retry with a stable file.");
            }
            const bytes = Buffer.alloc(opened.size + 1);
            let offset = 0;
            while (offset < bytes.length) {
                const result = await handle.read(bytes, offset, bytes.length - offset, offset);
                if (!result.bytesRead)
                    break;
                offset += result.bytesRead;
            }
            const after = await handle.stat();
            if (offset !== opened.size || after.size !== opened.size || after.nlink !== 1 || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs)
                throw new Error("Image file changed while it was being read; retry with a stable file.");
            buffer = bytes.subarray(0, offset);
        }
        finally {
            await handle.close();
        }
        if (buffer.length !== resolved.bytes) {
            throw new Error("Image file changed while it was being read; retry with a stable file.");
        }
        const metadata = inspectImageBuffer(buffer);
        if (resolved.managed && metadata.mimeType !== "image/png")
            throw new Error("Managed desktop images must be PNG.");
        if (region || zoom !== 1) {
            if (!region)
                throw new Error("PNG zoom requires an explicit region.");
            if (metadata.mimeType !== "image/png")
                throw new Error("Region inspection currently supports PNG screenshots.");
            const { x, y, width, height } = region;
            if (x + width > metadata.width || y + height > metadata.height)
                throw new Error("Region extends outside the image.");
            const outWidth = width * zoom, outHeight = height * zoom;
            // Bound decoded source and enlarged output separately, before allocating.
            if (metadata.width * metadata.height > 32_000_000 || outWidth * outHeight > 8_000_000 || outWidth > 8192 || outHeight > 8192)
                throw new Error("PNG region exceeds the decode or output pixel budget; select a smaller region.");
            const request = { sourceWidth: metadata.width, sourceHeight: metadata.height, region, zoom };
            // Small crops stay on the direct fast path; source decode size, not just
            // output dimensions, determines whether a crop can stall the runtime.
            const encoded = metadata.width * metadata.height >= 4_000_000 || outWidth * outHeight >= 2_000_000
                ? await runLargePngRegion(buffer, request)
                : await renderPngRegion(buffer, request);
            return { content: [
                    { type: "text", text: `PNG region: x=${x}, y=${y}, ${width}x${height}; ${zoom}x; source ${metadata.width}x${metadata.height}; output ${outWidth}x${outHeight}. Original file unchanged.` },
                    { type: "image", data: encoded.toString("base64"), mimeType: "image/png" },
                ] };
        }
        const text = [
            `Local image: ${path.basename(resolved.absolutePath)}`,
            `MIME: ${metadata.mimeType}`,
            `Dimensions: ${metadata.width}x${metadata.height}`,
            `Bytes: ${buffer.length}`,
        ].join("\n");
        return {
            content: [
                { type: "text", text },
                { type: "image", data: buffer.toString("base64"), mimeType: metadata.mimeType },
            ],
        };
    }, {
        capabilityDomain: "files",
        mcpExposed: false,
    });
}
