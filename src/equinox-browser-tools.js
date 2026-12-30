import "./equinox-browser-agent-presentation.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { constants as fileConstants, createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { isCanonicalNormalPath, sameStableFile } from "./equinox-local-safe-file.js";
import { augmentSnapshotWithPdfText, decodeBrowserPdfData, decodeScreenshotPng, isInside, MAX_SCREENSHOT_PNG_BYTES, pruneScreenshotStorage, resolveScreenshotPath, SCREENSHOT_MAX_CAPTURE_DIRS, SCREENSHOT_MAX_TOTAL_BYTES, SCREENSHOT_NAME_PATTERN, SCREENSHOT_RETENTION_MS, screenshotTarget, validateScreenshotName, writeScreenshotAtomic, } from "./equinox-browser-artifacts.js";
import { extractBrowserPdfText, MAX_BROWSER_PDF_TEXT_CHARS, MAX_BROWSER_PDF_TEXT_PAGES, } from "./browser-pdf-text.js";
// The only caller of this gate is the authenticated Native Messaging peer for
// a live Local-owned form invocation. It carries no values or general actions.
export function createBrowserFormAdmission({ assertAllowed, pauseCount, connectionIdFor }) {
    const active = new Map();
    const begin = (binding) => {
        assertAllowed();
        if (connectionIdFor(binding.context) !== binding.connectionId)
            throw new Error("Browser connection changed before form admission.");
        const token = randomUUID();
        active.set(token, { ...binding, next: 0, expiresAt: Date.now() + 60_000, pauseCount: pauseCount() });
        return { token, revoke: () => active.delete(token) };
    };
    const admit = ({ context, connectionId, args }) => {
        const token = args.token;
        const record = typeof token === "string" ? active.get(token) : null;
        if (Object.keys(args).length !== 5 || !record || Date.now() >= record.expiresAt ||
            !connectionId || record.context !== context || record.connectionId !== connectionId ||
            connectionIdFor(context) !== connectionId || record.tabId !== args.tabId ||
            record.snapshotId !== args.snapshotId || record.documentGeneration !== args.documentGeneration ||
            args.stepIndex !== record.next || record.next >= record.stepCount) {
            throw new Error("No matching active form step admission.");
        }
        assertAllowed();
        if (pauseCount() !== record.pauseCount)
            throw new Error("Emergency Stop interrupted this form invocation; start only from a fresh observation.");
        return { admitted: true, stepIndex: record.next++ };
    };
    return { begin, admit };
}
const VIEW_EFFECTS = { foreground: "foreground", scrollTarget: "scroll_target", cursor: "cursor_overlay",
    move: "mouse_move", wheel: "wheel", observe: "observe", press: "press" };
// An invocation captured before its mutation lock cannot acquire a new
// authorization epoch when the user stops/resumes or a restart is attempted.
// The worker receives a single-use, ordered grant for only its existing
// bounded view effects; the token cannot initiate any action on its own.
export function createBrowserViewAdmission({ assertAllowed, pauseCount, restartGeneration, connectionIdFor }) {
    const active = new Map();
    const assertCurrent = (binding) => {
        assertAllowed(binding.method);
        if (pauseCount() !== binding.pauseCount || restartGeneration() !== binding.restartGeneration)
            throw new Error("Emergency Stop or runtime restart interrupted this view invocation; start from a fresh observation.");
        if (connectionIdFor(binding.context) !== binding.connectionId)
            throw new Error("Browser connection changed during view invocation; start from a fresh observation.");
    };
    const capture = ({ context, tabId, method, ref }) => {
        assertAllowed(method);
        const connectionId = connectionIdFor(context);
        if (!connectionId || !Number.isSafeInteger(tabId) || tabId < 1 ||
            !["hover", "scroll", "scroll_into_view", "click_known"].includes(method) ||
            (ref != null && !/^@e\d+$/u.test(ref)) ||
            (method === "click_known" ? ref !== null : method !== "scroll" && ref == null))
            throw new Error("View after requires an exact observed tab/ref and live Browser connection; no action taken.");
        return Object.freeze({ context, connectionId, tabId, method, ref, pauseCount: pauseCount(), restartGeneration: restartGeneration() });
    };
    const begin = (binding, observed) => {
        assertCurrent(binding);
        const knownClick = binding.method === "click_known";
        if (knownClick ? (!observed || binding.ref !== null || !/^@e\d+$/u.test(observed.ref) ||
            !Number.isSafeInteger(observed.documentGeneration) || observed.documentGeneration < 1 ||
            typeof observed.snapshotId !== "string" || observed.snapshotId.length > 240 ||
            !observed.snapshotId.startsWith(`${binding.tabId}:${observed.documentGeneration}:`)) : observed !== undefined)
            throw new Error("No exact fresh locator observation for action admission.");
        const targetRef = observed?.ref ?? binding.ref;
        const effects = [VIEW_EFFECTS.foreground, ...(targetRef ? [VIEW_EFFECTS.scrollTarget] : []), VIEW_EFFECTS.cursor,
            VIEW_EFFECTS.move, ...(binding.method === "scroll" ? [VIEW_EFFECTS.wheel] : []),
            knownClick ? VIEW_EFFECTS.press : VIEW_EFFECTS.observe];
        const token = randomUUID();
        active.set(token, { ...binding, ref: targetRef, effects, nextIndex: 0, nextEffect: 0, expiresAt: Date.now() + 80_000,
            ...(observed ? { sourceSnapshotId: observed.snapshotId, documentGeneration: observed.documentGeneration } : {}) });
        return { token, revoke: () => active.delete(token) };
    };
    const admit = ({ context, connectionId, args }) => {
        const token = args.token, record = typeof token === "string" ? active.get(token) : null;
        const sourceSnapshotId = args.sourceSnapshotId, generation = args.documentGeneration, effect = args.effect;
        if (Object.keys(args).length !== 8 || !record || Date.now() >= record.expiresAt ||
            !connectionId || record.context !== context || record.connectionId !== connectionId ||
            record.tabId !== args.tabId || record.method !== args.method || record.ref !== args.ref ||
            args.effectIndex !== record.nextIndex || typeof generation !== "number" || !Number.isSafeInteger(generation) || generation < 1 ||
            (sourceSnapshotId !== null && (typeof sourceSnapshotId !== "string" || sourceSnapshotId.length > 240 ||
                !sourceSnapshotId.startsWith(`${record.tabId}:${generation}:`))) ||
            (record.ref != null && sourceSnapshotId == null) ||
            (record.documentGeneration != null && (record.documentGeneration !== generation || record.sourceSnapshotId !== sourceSnapshotId)))
            throw new Error("No matching active Browser view effect admission.");
        let nextEffect = record.nextEffect;
        // Cursor overlay is optional only when the existing user setting omits
        // it. Every other effect must appear once in this fixed action order.
        if (record.effects[nextEffect] === VIEW_EFFECTS.cursor && effect === VIEW_EFFECTS.move)
            nextEffect++;
        if (typeof effect !== "string" || record.effects[nextEffect] !== effect)
            throw new Error("Unexpected Browser view effect order.");
        assertCurrent(record);
        record.sourceSnapshotId = sourceSnapshotId;
        record.documentGeneration = generation;
        record.nextEffect = nextEffect + 1;
        return { admitted: true, effectIndex: record.nextIndex++, effect,
            ...(record.method === "click_known" && (effect === VIEW_EFFECTS.move || effect === VIEW_EFFECTS.press) ? { validUntil: Date.now() + 750 } : {}) };
    };
    return { capture, assertCurrent, begin, admit };
}
const MAX_BROWSER_DOWNLOAD_BYTES = 256 * 1024 * 1024;
const SAFE_DOWNLOAD_DANGERS = new Set(["safe", "deep_scanned_safe"]);
const EXPECTED_BROWSER_BRIDGE_PROTOCOL_VERSION = "1";
// Keep in-band image transport smaller than the on-disk artifact budget.
const MAX_INLINE_SCREENSHOT_BYTES = 2 * 1024 * 1024;
const MAX_INLINE_SCREENSHOT_PIXELS = 12_000_000;
const MAX_INLINE_EDITABLE_VALUE_CHARS = 512;
// Preserve the compact snapshot's JSON contract and all reference/lifecycle
// metadata. Only remove a redundant *main-frame* suffix from rendered rows;
// child-frame markers remain explicit, and full/structured modes stay intact.
function compactSnapshotRows(value) {
    if (value?.outputMode !== "compact" || typeof value.text !== "string" ||
        value.pageKind === "chrome-pdf-viewer" || value.pdfContent ||
        typeof value.snapshot?.mainFrameId !== "string" || !value.snapshot.mainFrameId)
        return value;
    const suffix = ` [frame=${value.snapshot.mainFrameId}]`;
    const compact = value.text.split("\n").map((line) => line.endsWith(suffix) ? line.slice(0, -suffix.length) : line).join("\n");
    return compact === value.text ? value : { ...value, text: compact, mainFrameImplicit: true };
}
function compactBrowserReceipt(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return value;
    const projected = compactSnapshotRows(value);
    const snapshot = value.after?.snapshot;
    if (!snapshot)
        return projected;
    const compact = compactSnapshotRows(snapshot);
    return compact === snapshot ? projected : { ...projected, after: { ...value.after, snapshot: compact } };
}
function compactEditableReceipt(result, mode, expectedFill) {
    if (mode === "full" || typeof result?.value !== "string" || result.value.length <= MAX_INLINE_EDITABLE_VALUE_CHARS)
        return result;
    const { value, ...rest } = result;
    const matches = expectedFill === undefined ? undefined : value === expectedFill;
    // Fill already verifies the exact value in the browser. Repeat only a
    // bounded preview if the value differs or this was append-style input.
    return {
        ...rest,
        valueOmitted: true,
        valueLength: value.length,
        ...(matches !== undefined ? { valueMatchesInput: matches } : {}),
        ...(matches !== true ? { valuePreview: { head: value.slice(0, 160), tail: value.slice(-160) } } : {}),
        ...(expectedFill === undefined && value.length >= 100_000 ? { valueMayBeClipped: true } : {}),
    };
}
async function sha256File(absolutePath) {
    const hash = createHash("sha256");
    await new Promise((resolve, reject) => {
        const stream = createReadStream(absolutePath);
        stream.on("data", (chunk) => hash.update(chunk));
        stream.once("error", reject);
        stream.once("end", resolve);
    });
    return hash.digest("hex");
}
export async function inspectBrowserDownloadFile({ downloadsRoot, absolutePath, expectedSize, maxBytes = MAX_BROWSER_DOWNLOAD_BYTES, } = {}) {
    if (typeof downloadsRoot !== "string" || !path.isAbsolute(downloadsRoot)) {
        throw new Error("Downloads güvenli kökü geçersiz.");
    }
    if (typeof absolutePath !== "string" || !path.isAbsolute(absolutePath)) {
        throw new Error("Chrome download dosya yolu geçersiz.");
    }
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
        throw new Error("Invalid download byte limit.");
    const limit = Math.min(maxBytes, MAX_BROWSER_DOWNLOAD_BYTES);
    if (expectedSize != null && (!Number.isSafeInteger(expectedSize) || expectedSize < 0))
        throw new Error("Invalid Chrome download byte count.");
    const rootPath = path.resolve(downloadsRoot);
    const candidate = path.resolve(absolutePath);
    if (!isInside(rootPath, candidate))
        throw new Error("Chrome download dosyası izinli Downloads kökünün dışında.");
    const changed = () => new Error("Download file identity, root or size changed during verification.");
    const validFileIdentity = (stat) => stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 &&
        Number.isFinite(stat.dev) && Number.isFinite(stat.ino) && (stat.dev !== 0 || stat.ino !== 0);
    const readError = () => new Error("Download file is unavailable for safe verification.");
    // Bind the lexical Downloads root to its real directory and the requested
    // path to a normal contained file. No reopened-path hashing or hardlinks.
    const rootRealPath = await fs.realpath(rootPath).catch(() => { throw readError(); });
    const rootStat = await fs.lstat(rootRealPath).catch(() => { throw readError(); });
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink() || (rootStat.dev === 0 && rootStat.ino === 0))
        throw new Error("Downloads root is not a verified normal directory.");
    const namedBefore = await fs.lstat(candidate).catch(() => { throw readError(); });
    if (!validFileIdentity(namedBefore))
        throw new Error("Download must be a single-link normal non-symlink file.");
    const realCandidate = await fs.realpath(candidate).catch(() => { throw readError(); });
    const expectedCanonical = path.resolve(rootRealPath, path.relative(rootPath, candidate));
    if (!isInside(rootRealPath, realCandidate) ||
        !await isCanonicalNormalPath(expectedCanonical, realCandidate).catch(() => false))
        throw new Error("Download path is outside the canonical Downloads root or uses an unverified link.");
    if (process.platform !== "win32" && !Number.isInteger(fileConstants.O_NOFOLLOW))
        throw new Error("Safe non-following file open is unavailable.");
    const flags = fileConstants.O_RDONLY | (process.platform === "win32" ? 0 : fileConstants.O_NOFOLLOW | (fileConstants.O_NONBLOCK ?? 0));
    const handle = await fs.open(realCandidate, flags).catch(() => { throw readError(); });
    try {
        const opened = await handle.stat();
        if (!validFileIdentity(opened) || !sameStableFile(namedBefore, opened))
            throw changed();
        if (!Number.isSafeInteger(opened.size) || opened.size < 0 || opened.size > limit)
            throw new Error("Download exceeds the allowed byte limit.");
        if (expectedSize != null && opened.size !== expectedSize)
            throw new Error("Chrome download tamamlanma boyutu ile diskteki dosya boyutu uyuşmuyor.");
        const verifyPath = async (stat) => {
            const currentRoot = await fs.realpath(rootPath).catch(() => { throw changed(); });
            const currentRootStat = await fs.lstat(currentRoot).catch(() => { throw changed(); });
            const currentReal = await fs.realpath(candidate).catch(() => { throw changed(); });
            const named = await fs.lstat(candidate).catch(() => { throw changed(); });
            const canonical = await fs.lstat(realCandidate).catch(() => { throw changed(); });
            if (currentRoot !== rootRealPath || !currentRootStat.isDirectory() || currentRootStat.isSymbolicLink() ||
                rootStat.dev !== currentRootStat.dev || rootStat.ino !== currentRootStat.ino ||
                currentReal !== realCandidate || !isInside(rootRealPath, currentReal) ||
                !validFileIdentity(named) || !validFileIdentity(canonical) ||
                !sameStableFile(opened, stat) || !sameStableFile(stat, named) || !sameStableFile(stat, canonical) ||
                !await isCanonicalNormalPath(expectedCanonical, currentReal).catch(() => false))
                throw changed();
        };
        await verifyPath(opened);
        // Read only from the admitted descriptor; stream a bounded hash in
        // fixed memory, and detect growth/shrink/replacement before exposing it.
        const hash = createHash("sha256");
        const buffer = Buffer.allocUnsafe(Math.max(1, Math.min(64 * 1024, opened.size)));
        let position = 0;
        while (position < opened.size) {
            const length = Math.min(buffer.length, opened.size - position);
            const read = await handle.read(buffer, 0, length, position);
            if (read.bytesRead < 1 || read.bytesRead > length)
                throw changed();
            hash.update(buffer.subarray(0, read.bytesRead));
            position += read.bytesRead;
        }
        const extra = await handle.read(buffer, 0, 1, position);
        if (extra.bytesRead !== 0)
            throw changed();
        await verifyPath(await handle.stat());
        return {
            absolutePath: realCandidate,
            name: path.basename(realCandidate),
            relativePath: path.relative(rootRealPath, realCandidate),
            bytes: position,
            sha256: hash.digest("hex"),
        };
    }
    finally {
        await handle.close().catch(() => { });
    }
}
export async function registerEquinoxBrowserTools({ registerTextTool, registerRawTool, z, fileRootSchema, resolveUploadFile, downloadsRoot, screenshotRoot, screenshotProjectId, bridge: rawBridge, isBrowserAccessEnabled = () => true, formAdmission, viewAdmission, ensureAgentBrowserReady = null, shutdownAgentBrowser = null, getAgentBrowserStatus = null, withMutationLocks, textResult, errorResult, extractPdfText = extractBrowserPdfText, } = {}) {
    if (typeof registerTextTool !== "function" ||
        typeof registerRawTool !== "function" ||
        !z || !fileRootSchema || !rawBridge ||
        typeof resolveUploadFile !== "function" ||
        typeof downloadsRoot !== "string" ||
        !path.isAbsolute(downloadsRoot) ||
        typeof screenshotRoot !== "string" ||
        !path.isAbsolute(screenshotRoot) ||
        typeof screenshotProjectId !== "string" ||
        !screenshotProjectId.trim() ||
        typeof isBrowserAccessEnabled !== "function" ||
        (ensureAgentBrowserReady !== null && typeof ensureAgentBrowserReady !== "function") ||
        (shutdownAgentBrowser !== null && typeof shutdownAgentBrowser !== "function") ||
        (getAgentBrowserStatus !== null && typeof getAgentBrowserStatus !== "function") ||
        typeof withMutationLocks !== "function" ||
        typeof textResult !== "function" ||
        typeof errorResult !== "function" ||
        typeof extractPdfText !== "function") {
        throw new Error("Equinox Browser tool registration bağımlılıkları eksik.");
    }
    const assertBrowserAccess = () => {
        if (!isBrowserAccessEnabled()) {
            throw new Error("Browser automation access is disabled in Control Center.");
        }
    };
    const browserContextStorage = new AsyncLocalStorage();
    const browserTargetSchema = () => z.enum(["agent", "user"])
        .default("agent")
        .describe("Tarayıcı hedefi. Varsayılan agent: ajanın izole Agent Browser profili. user yalnız kullanıcının kişisel Chrome profilini özellikle kullanmak gerektiğinde seçilmelidir.");
    const browserLockKey = () => `browser:${browserContextStorage.getStore() ?? "agent"}`;
    const requireAgentBrowserContext = (operation = "Bu işlem") => {
        const context = browserContextStorage.getStore() ?? "agent";
        if (context !== "agent") {
            throw new Error(`${operation} yalnız Agent Browser'da kullanılabilir; Your Browser için bu işlem ürün API'sinde bilinçli olarak kapalıdır.`);
        }
    };
    const baseWithMutationLocks = withMutationLocks;
    withMutationLocks = (locks, callback) => baseWithMutationLocks(locks.map((lock) => lock === "browser:user" ? browserLockKey() : lock).sort(), callback);
    const nonTargetedTools = new Set([
        "equinox_browser_status",
        "equinox_browser_screenshot_delete",
    ]);
    const baseRegisterTextTool = registerTextTool;
    const baseRegisterRawTool = registerRawTool;
    const wrapBrowserRegistration = (register, name, definition, handler, options) => {
        if (nonTargetedTools.has(name))
            return register(name, definition, handler, { ...options, mutationScopes: [] });
        const inputSchema = {
            target: browserTargetSchema(),
            ...(definition.inputSchema ?? {}),
        };
        return register(name, { ...definition, inputSchema }, async (args = {}, ...rest) => {
            const target = args?.target === "user" ? "user" : "agent";
            const { target: _target, ...forwarded } = args ?? {};
            return await browserContextStorage.run(target, async () => {
                // These operations have no internal lock; retain context-level
                // synchronization without serializing unrelated machine work.
                if (["equinox_browser_eval", "equinox_browser_observe_start", "equinox_browser_observe_stop", "equinox_browser_disconnect"].includes(name))
                    return baseWithMutationLocks([browserLockKey()], async () => handler(forwarded, ...rest));
                return handler(forwarded, ...rest);
            });
        }, { ...options, mutationScopes: [] });
    };
    registerTextTool = (name, definition, handler, options) => wrapBrowserRegistration(baseRegisterTextTool, name, definition, handler, options);
    registerRawTool = (name, definition, handler, options) => wrapBrowserRegistration(baseRegisterRawTool, name, definition, handler, options);
    const ensureBrowserContextReady = async (context = browserContextStorage.getStore() ?? "agent") => {
        assertBrowserAccess();
        if (context === "agent" &&
            typeof ensureAgentBrowserReady === "function" &&
            typeof rawBridge.readyFor === "function" &&
            !rawBridge.readyFor("agent")) {
            await ensureAgentBrowserReady();
        }
    };
    const bridge = new Proxy(rawBridge, {
        get(target, property, receiver) {
            if (property === "call") {
                return async (method, args = {}, options = {}) => {
                    const context = browserContextStorage.getStore() ?? "agent";
                    if (options.expectedConnectionId !== undefined)
                        assertBrowserAccess();
                    else
                        await ensureBrowserContextReady(context);
                    return target.call(method, args, {
                        ...options,
                        context,
                    });
                };
            }
            const value = Reflect.get(target, property, receiver);
            return typeof value === "function" ? value.bind(target) : value;
        },
    });
    const optionalTabId = () => z.number().int().positive().optional()
        .describe("İsteğe bağlı Chrome tab kimliği; verilmezse aktif sekme kullanılır");
    const jsonText = (value) => textResult(JSON.stringify(compactBrowserReceipt(value) ?? null, null, value?.snapshotVersion && value.outputMode && value.outputMode !== "compact" ? 2 : undefined));
    const canonicalTabMetadata = (value) => {
        if (!value || typeof value !== "object" || Array.isArray(value))
            return value;
        const { id, ...rest } = value;
        if (Number.isInteger(rest.tabId))
            return rest;
        if (!Number.isInteger(id))
            return value;
        return {
            tabId: id,
            ...rest,
        };
    };
    const boundedAfterSchema = () => z.object({
        wait_for: z.enum(["dom_stable", "network_idle", "semantic_ready", "text"]).optional().describe("Bounded settling or literal text match on the exact document."),
        text: z.string().min(1).max(1_000).optional().describe("Required only with wait_for=text; literal rendered body text, not a selector or regex."),
        snapshot: z.enum(["delta", "full"]).optional(),
        mode: z.enum(["interactive", "readable", "balanced"]).optional(),
        scope: z.enum(["viewport", "document"]).optional(),
        max_nodes: z.number().int().min(1).max(250).optional(),
        query: z.string().min(1).max(1_000).optional(),
        roles: z.array(z.string().min(1).max(100)).max(50).optional(),
        quiet_ms: z.number().int().min(100).max(5_000).default(500),
        timeout_ms: z.number().int().min(100).max(60_000).default(10_000),
    }).optional().describe("Tek bounded post-action wait ve/veya projection-aware snapshot; macro değildir");
    const mapBoundedAfter = (after, tabId, requiresExplicitTab = false) => {
        if (!after)
            return null;
        if (after.wait_for === "text") {
            if (typeof after.text !== "string" || !after.text.trim() || after.text.length > 1_000)
                throw new Error("after.wait_for=text requires nonblank literal after.text (max 1000 chars); no action taken.");
            if (requiresExplicitTab && (!Number.isSafeInteger(tabId) || tabId < 1))
                throw new Error("Text-conditioned action requires the exact observed tab_id; no action taken.");
        }
        else if (after.text != null)
            throw new Error("after.text requires wait_for=text; no action taken.");
        const mapped = {
            ...(after.wait_for ? { waitFor: after.wait_for } : {}),
            ...(after.wait_for === "text" ? { waitText: after.text } : {}),
            ...(after.snapshot ? { snapshot: after.snapshot } : {}),
            ...(after.mode ? { snapshotMode: after.mode } : {}),
            ...(after.scope ? { snapshotScope: after.scope } : {}),
            ...(after.max_nodes != null ? { snapshotMaxNodes: after.max_nodes } : {}),
            ...(after.query ? { snapshotQuery: after.query } : {}),
            ...(after.roles ? { snapshotRoles: after.roles } : {}),
            quietMs: after.quiet_ms ?? 500,
            timeoutMs: after.timeout_ms ?? 10_000,
        };
        if (!mapped.waitFor && !mapped.snapshot) {
            throw new Error("after alanında wait_for ve/veya snapshot verilmelidir.");
        }
        return mapped;
    };
    // Navigation changes the document, so a fresh observation must be full.
    // These fields are consumed locally; no extension protocol change is needed.
    const navigationAfterSchema = () => z.object({
        wait_for: z.enum(["dom_stable", "network_idle", "semantic_ready", "text"]).optional().describe("Bounded settling or literal text match on the exact document."),
        text: z.string().min(1).max(1_000).optional().describe("Required only with wait_for=text; literal rendered body text, not a selector or regex."),
        snapshot: z.literal("full").optional(),
        mode: z.enum(["interactive", "readable", "balanced"]).optional(),
        scope: z.enum(["viewport", "document"]).optional(),
        max_nodes: z.number().int().min(1).max(250).optional(),
        query: z.string().min(1).max(1_000).optional(),
        roles: z.array(z.string().min(1).max(100)).max(16).optional(),
        sensitive_text: z.enum(["allow", "redact"]).optional().describe("Optional privacy projection for the full snapshot, matching standalone snapshot."),
        quiet_ms: z.number().int().min(100).max(5_000).default(500),
        timeout_ms: z.number().int().min(100).max(30_000).default(10_000),
    }).optional().describe("One optional bounded wait and/or full snapshot of the exact returned tab; no additional navigation or mutation.");
    const mapNavigationAfter = (after) => {
        const mapped = mapBoundedAfter(after);
        if (mapped && mapped.snapshot !== "full") {
            if (mapped.snapshotMode || mapped.snapshotScope || mapped.snapshotMaxNodes != null || after?.sensitive_text != null) {
                throw new Error("Navigation mode, scope, max_nodes and sensitive_text require after.snapshot=full.");
            }
            if ((mapped.snapshotQuery || mapped.snapshotRoles?.length) && mapped.waitFor !== "semantic_ready") {
                throw new Error("Navigation query/roles require after.snapshot=full or wait_for=semantic_ready.");
            }
        }
        return mapped ? { ...mapped, ...(after.sensitive_text === "redact" ? { snapshotSensitiveText: "redact" } : {}) } : null;
    };
    const minimumBrowserCapabilityVersions = Object.freeze({
        snapshot: 9,
        deltaSnapshot: 2,
        screenshot: 4,
        reacquire: 2,
        compoundAction: 4,
        doubleClick: 1,
        pointerDrag: 1,
        html5Drag: 1,
        wait: 3,
        navigation: 2,
        emulation: 1,
        input: 3,
        actionability: 7,
        refLifecycle: 1,
        click: 2,
        observation: 2,
        touchGesture: 1,
        bookmarks: 2,
        pdfContent: 1,
        downloadLifecycle: 1,
        rangeSet: 2,
    });
    const classifyBrowserCompatibility = (extension) => {
        if (!extension || typeof extension !== "object")
            return null;
        const reported = extension.capabilityVersions && typeof extension.capabilityVersions === "object"
            ? extension.capabilityVersions
            : {};
        const outdatedCapabilities = Object.entries(minimumBrowserCapabilityVersions)
            .map(([name, minimum]) => ({ name, minimum, actual: Number(reported[name]) || 0 }))
            .filter((item) => item.actual < item.minimum);
        const protocolVersion = extension.protocolVersion == null ? null : String(extension.protocolVersion);
        const incompatibleProtocol = protocolVersion != null && protocolVersion !== EXPECTED_BROWSER_BRIDGE_PROTOCOL_VERSION;
        return {
            compatibility: incompatibleProtocol
                ? "incompatible"
                : outdatedCapabilities.length > 0
                    ? "outdated_worker"
                    : "current",
            ...(incompatibleProtocol ? { expectedProtocolVersion: EXPECTED_BROWSER_BRIDGE_PROTOCOL_VERSION, protocolVersion } : {}),
            outdatedCapabilities,
        };
    };
    const requireFeatureVersion = (result, field, minimum, message) => {
        const version = Number(result?.[field]);
        if (!Number.isFinite(version) || version < minimum)
            throw new Error(message);
        return version;
    };
    const requireCapabilityVersion = async (field, minimum, message) => {
        const context = browserContextStorage.getStore() ?? "agent";
        await ensureBrowserContextReady(context);
        const snapshot = typeof rawBridge.snapshot === "function" ? rawBridge.snapshot() : null;
        const extension = snapshot?.contexts?.[context]?.extension
            ?? (context === "user" ? snapshot?.extension : null);
        return requireFeatureVersion(extension?.capabilityVersions, field, minimum, message);
    };
    const projectSnapshotToolOutput = (value, output = "compact") => {
        if (!value || typeof value !== "object" || Array.isArray(value))
            return value;
        if (value.outputMode === output)
            return value;
        if (output === "both")
            return { ...value, outputMode: output, outputProjectedLocally: true };
        const lifecycle = {
            ...(Number.isInteger(value.refLifecycleVersion) ? { refLifecycleVersion: value.refLifecycleVersion } : {}),
            ...(value.sourceSnapshotId != null ? { sourceSnapshotId: value.sourceSnapshotId } : {}),
            ...(Number.isInteger(value.sourceDocumentGeneration) ? { sourceDocumentGeneration: value.sourceDocumentGeneration } : {}),
            ...(value.currentSnapshotId != null ? { currentSnapshotId: value.currentSnapshotId } : {}),
            ...(typeof value.refContextValid === "boolean" ? { refContextValid: value.refContextValid } : {}),
            ...(typeof value.freshSnapshotRequired === "boolean" ? { freshSnapshotRequired: value.freshSnapshotRequired } : {}),
            ...(value.refContextReason ? { refContextReason: value.refContextReason } : {}),
            ...(Number.isInteger(value.currentDocumentGeneration) ? { currentDocumentGeneration: value.currentDocumentGeneration } : {}),
        };
        const common = {
            tab: value.tab,
            snapshotVersion: value.snapshotVersion,
            deltaVersion: value.deltaVersion,
            restricted: value.restricted,
            pageKind: value.pageKind,
            debuggerSupported: value.debuggerSupported,
            ...(value.reason ? { reason: value.reason } : {}),
            ...(value.snapshot ? { snapshot: value.snapshot } : {}),
            ...(Number.isInteger(value.refCount) ? { refCount: value.refCount } : {}),
            ...(Number.isInteger(value.containerRefCount) ? { containerRefCount: value.containerRefCount } : {}),
            ...(value.privacy ? { privacy: value.privacy } : {}),
            ...(value.pdfContent ? { pdfContent: value.pdfContent } : {}),
            ...(Number.isInteger(value.elementCount) ? { elementCount: value.elementCount } : {}),
            ...(Number.isInteger(value.returnedElementCount) ? { returnedElementCount: value.returnedElementCount } : {}),
            ...(typeof value.truncated === "boolean" ? { truncated: value.truncated } : {}),
            ...(value.unavailableFrames ? { unavailableFrames: value.unavailableFrames } : {}),
            ...(typeof value.deltaOnly === "boolean" ? { deltaOnly: value.deltaOnly } : {}),
            ...lifecycle,
            outputMode: output,
            outputProjectedLocally: true,
        };
        if (output === "compact") {
            if (value.deltaOnly && value.delta)
                return { ...common, delta: value.delta };
            return { ...common, text: value.text || "" };
        }
        if (output === "text") {
            return {
                tab: value.tab,
                snapshotVersion: value.snapshotVersion,
                restricted: value.restricted,
                pageKind: value.pageKind,
                debuggerSupported: value.debuggerSupported,
                ...(value.reason ? { reason: value.reason } : {}),
                ...(value.snapshot ? { snapshot: value.snapshot } : {}),
                ...(value.pdfContent ? { pdfContent: value.pdfContent } : {}),
                ...(value.privacy ? { privacy: value.privacy } : {}),
                ...(value.unavailableFrames ? { unavailableFrames: value.unavailableFrames, truncated: true } : {}),
                ...lifecycle,
                outputMode: output,
                outputProjectedLocally: true,
                text: value.text || "",
            };
        }
        return { ...common, frames: value.frames || [], delta: value.delta ?? null, elements: value.elements || [] };
    };
    const captureSnapshot = async (snapshotArgs, pdfReadableRequested, maxNodes, callOptions = {}) => {
        let result = await bridge.call("snapshot", snapshotArgs, callOptions);
        requireFeatureVersion(result, "snapshotVersion", 9, "Opt-in privacy destekli frame-aware stateful snapshot output için Equinox Browser Snapshot v9 desteği gerekiyor.");
        if (snapshotArgs.tabId != null && result?.tab?.id !== snapshotArgs.tabId) {
            throw new Error("Snapshot returned a different tab identity.");
        }
        if (pdfReadableRequested && result?.pageKind === "chrome-pdf-viewer" && !result?.deltaOnly) {
            const message = "Readable PDF content için Equinox Browser pdfContent v1 desteği gerekiyor.";
            if (callOptions.expectedConnectionId !== undefined) {
                const context = browserContextStorage.getStore() ?? "agent";
                if (rawBridge.settingsConnectionId?.(context) !== callOptions.expectedConnectionId) {
                    throw new Error("Browser connection changed before PDF observation.");
                }
                const extension = rawBridge.snapshot().contexts?.[context]?.extension;
                requireFeatureVersion(extension?.capabilityVersions, "pdfContent", 1, message);
            }
            else
                await requireCapabilityVersion("pdfContent", 1, message);
            const pdfPayload = await bridge.call("pdf.data", { tabId: result?.tab?.id ?? snapshotArgs.tabId }, { ...callOptions, timeoutMs: 45_000 });
            requireFeatureVersion(pdfPayload, "pdfContentVersion", 1, "Readable PDF content için Equinox Browser pdfContent v1 desteği gerekiyor.");
            const pdfBuffer = decodeBrowserPdfData(pdfPayload);
            const remainingNodes = Math.max(1, maxNodes - (Number(result?.elementCount) || 0));
            const parsedPdf = await extractPdfText(pdfBuffer, {
                maxPages: Math.min(MAX_BROWSER_PDF_TEXT_PAGES, remainingNodes),
                maxChars: MAX_BROWSER_PDF_TEXT_CHARS,
            });
            result = augmentSnapshotWithPdfText(result, parsedPdf, maxNodes);
        }
        return result;
    };
    const navigationError = (error, expectedTab) => {
        // The extension emits this exact error after an admitted navigation/new
        // tab action while waiting for the tab to settle. Never treat it as a
        // pre-dispatch failure, retry the mutation, or guess an active tab.
        const message = error instanceof Error ? error.message : String(error);
        const match = /^Timed out waiting for tab (\d+):/u.exec(message);
        const tabId = match ? Number(match[1]) : null;
        if (tabId == null || !Number.isSafeInteger(tabId) || tabId < 1 || (expectedTab != null && expectedTab !== tabId))
            return errorResult(error);
        return jsonText({ tabId, actionDispatched: true, primaryActionSucceeded: false, outcomeUncertain: true,
            reason: "navigation_settle_timeout", next: "Inspect this exact tab with tabs or snapshot; do not repeat the navigation." });
    };
    const navigationCallOptions = async (after) => {
        if (!after)
            return {};
        const context = browserContextStorage.getStore() ?? "agent";
        await ensureBrowserContextReady(context);
        const connectionId = rawBridge.settingsConnectionId?.(context);
        if (typeof connectionId !== "string" || !connectionId) {
            throw new Error("Navigation after requires a verified live Browser connection.");
        }
        if (after.waitFor === "text") {
            const extension = rawBridge.snapshot().contexts?.[context]?.extension;
            requireFeatureVersion(extension?.capabilityVersions, "wait", 4, "Document-scoped text wait requires Equinox Browser wait v4; no action taken.");
        }
        return { expectedConnectionId: connectionId };
    };
    const followNavigation = async (result, after, callOptions, expectedTab) => {
        if (!after)
            return result;
        const tabId = result?.tabId ?? result?.id;
        const outcomeUncertain = result?.navigationCommitted === false || result?.navigationTimedOut === true || result?.metadataSettled === false;
        const receipt = { ...result, tabId, actionDispatched: true, primaryActionSucceeded: !outcomeUncertain, outcomeUncertain };
        const observed = { ok: true, wait: null, snapshot: null };
        if (!Number.isSafeInteger(tabId) || tabId < 1 || (expectedTab != null && expectedTab !== tabId)) {
            return { ...result, actionDispatched: true, primaryActionSucceeded: false, outcomeUncertain: true,
                after: { ok: false, skipped: true, reason: "exact_navigation_tab_unavailable" } };
        }
        // A restricted result is still observable as restricted snapshot metadata;
        // do not attempt debugger-backed waiting on browser-owned pages.
        if (after.waitFor && result?.debuggerSupported !== false) {
            try {
                if (after.waitFor === "text" && (!Number.isSafeInteger(result?.documentGeneration) || result.documentGeneration < 1))
                    throw new Error("Exact post-navigation document generation unavailable");
                const waitArgs = { tabId, quietMs: after.quietMs, timeoutMs: after.timeoutMs,
                    ...(after.waitFor === "text" ? { text: after.waitText, textDocument: true, expectedDocumentGeneration: result.documentGeneration } : {}),
                    ...(after.waitFor === "dom_stable" ? { domStable: true } : {}),
                    ...(after.waitFor === "network_idle" ? { networkIdle: true } : {}),
                    ...(after.waitFor === "semantic_ready" ? { semanticReady: {
                            ...(after.snapshotQuery ? { query: after.snapshotQuery } : {}),
                            ...(after.snapshotRoles?.length ? { roles: after.snapshotRoles } : {}),
                            minNodes: 1,
                        } } : {}),
                };
                const wait = await bridge.call("wait", waitArgs, { ...callOptions, timeoutMs: after.timeoutMs + 5_000 });
                requireFeatureVersion(wait, "waitVersion", after.waitFor === "text" ? 4 : after.waitFor === "semantic_ready" ? 3 : 2, "This bounded wait requires a current Equinox Browser extension.");
                if (wait?.tabId !== tabId || (after.waitFor === "text" &&
                    (wait?.matched !== "text" || wait?.sameDocument !== true || wait?.documentGeneration !== result.documentGeneration)))
                    throw new Error("Navigation wait returned a different tab or document identity.");
                observed.wait = wait;
            }
            catch (error) {
                return { ...receipt, after: { ...observed, ok: false, failedStage: "wait", error: error instanceof Error ? error.message : String(error) } };
            }
        }
        else if (after.waitFor) {
            observed.wait = { skipped: true, reason: "restricted_page" };
            observed.ok = false;
        }
        if (after.snapshot === "full") {
            try {
                const snapshotArgs = { tabId, output: "compact", includeReadable: true,
                    ...(after.snapshotMode ? { mode: after.snapshotMode } : {}),
                    ...(after.snapshotScope ? { scope: after.snapshotScope } : {}),
                    ...(after.snapshotMaxNodes != null ? { maxNodes: after.snapshotMaxNodes } : {}),
                    ...(after.snapshotQuery ? { query: after.snapshotQuery } : {}),
                    ...(after.snapshotRoles?.length ? { roles: after.snapshotRoles } : {}),
                    ...(after.snapshotSensitiveText === "redact" ? { sensitiveText: "redact" } : {}),
                };
                const pdfReadable = after.snapshotMode !== "interactive" && after.snapshotScope !== "viewport" && !after.snapshotQuery && !after.snapshotRoles?.length;
                const snapshot = await captureSnapshot(snapshotArgs, pdfReadable, after.snapshotMaxNodes ?? 250, callOptions);
                if (snapshot?.tab?.id !== tabId || (after.waitFor === "text" &&
                    (snapshot?.restricted || snapshot?.snapshot?.documentGeneration !== result.documentGeneration)))
                    throw new Error("Navigation observation returned a different tab or document identity.");
                observed.snapshot = projectSnapshotToolOutput(snapshot, "compact");
            }
            catch (error) {
                return { ...receipt, after: { ...observed, ok: false, failedStage: "snapshot", error: error instanceof Error ? error.message : String(error) } };
            }
        }
        return { ...receipt, after: observed };
    };
    const compoundAfterVersion = (after) => after?.waitFor === "text" ? 5 : 4;
    const compoundCallOptions = async (after) => {
        if (!after)
            return {};
        if (after.waitFor !== "text")
            return { timeoutMs: after.timeoutMs + 15_000 };
        const context = browserContextStorage.getStore() ?? "agent";
        await ensureBrowserContextReady(context);
        const connectionId = rawBridge.settingsConnectionId?.(context);
        const extension = rawBridge.snapshot().contexts?.[context]?.extension;
        if (typeof connectionId !== "string" || !connectionId)
            throw new Error("Exact Browser connection required; no action taken.");
        requireFeatureVersion(extension?.capabilityVersions, "compoundAction", 5, "Text-conditioned action requires Equinox Browser compoundAction v5; no action taken.");
        requireFeatureVersion(extension?.capabilityVersions, "wait", 4, "Text-conditioned action requires Equinox Browser wait v4; no action taken.");
        return { expectedConnectionId: connectionId, timeoutMs: after.timeoutMs + 15_000 };
    };
    const verifyCompoundAfter = (result, after, tabId) => {
        if (after?.waitFor !== "text") {
            requireFeatureVersion(result, "compoundActionVersion", 4, "Projection-aware after requires Browser compoundAction v4.");
            return result;
        }
        const reported = Number(result?.compoundActionVersion);
        const wait = result?.after?.wait;
        const final = result?.after?.snapshot;
        if (!Number.isFinite(reported) || reported < 5 || result?.tabId !== tabId || typeof result?.after?.ok !== "boolean" ||
            (result?.after?.ok === true && (wait?.matched !== "text" || wait?.sameDocument !== true || !(Number(wait?.waitVersion) >= 4) ||
                wait?.tabId !== tabId || !Number.isSafeInteger(wait?.documentGeneration) || wait.documentGeneration < 1 ||
                (result?.sourceDocumentGeneration != null && (!Number.isSafeInteger(result.sourceDocumentGeneration) ||
                    wait.documentGeneration !== result.sourceDocumentGeneration)) ||
                (after.snapshot && (!final || final.tab?.id !== tabId || final.restricted || final.snapshot?.documentGeneration !== wait.documentGeneration))))) {
            return { tabId, actionDispatched: true, primaryActionSucceeded: false, outcomeUncertain: true,
                after: { ok: false, failedStage: "receipt", reason: "text_condition_receipt_unverified" },
                next: "Inspect the exact tab and outcome; do not replay the action." };
        }
        return result;
    };
    // One existing view action plus one bounded same-document observation.
    // Unlike a generic macro, this never replays the action or retargets a tab.
    const captureViewAdmission = (method, tabId, ref) => {
        assertBrowserAccess();
        if (!viewAdmission)
            throw new Error("Browser view admission unavailable; no action taken.");
        if (!Number.isSafeInteger(tabId) || typeof tabId !== "number" || tabId < 1)
            throw new Error("View after requires the exact observed tab_id; no action taken.");
        return viewAdmission.capture({ context: browserContextStorage.getStore() ?? "agent", tabId, method, ref: ref ?? null });
    };
    const invokeViewAfter = async (method, args, after, queued) => {
        if (!after)
            return bridge.call(method, args);
        const tabId = args.tabId;
        if (!Number.isSafeInteger(tabId) || tabId < 1)
            throw new Error("View after requires the exact observed tab_id; no action taken.");
        const context = browserContextStorage.getStore() ?? "agent";
        if (!viewAdmission || !queued || queued.context !== context || queued.tabId !== tabId ||
            queued.method !== method || queued.ref !== (args.ref ?? null))
            throw new Error("Browser view invocation admission missing; no action taken.");
        // Captured before the mutation lock. A resumed or restarted runtime
        // cannot silently renew an invocation which waited in that queue.
        viewAdmission.assertCurrent(queued);
        await ensureBrowserContextReady(context);
        viewAdmission.assertCurrent(queued);
        const connectionId = queued.connectionId;
        const extension = rawBridge.snapshot().contexts?.[context]?.extension;
        if (typeof connectionId !== "string" || !connectionId)
            throw new Error("View after requires an exact Browser connection; no action taken.");
        requireFeatureVersion(extension?.capabilityVersions, "viewAfter", 2, "View after requires Browser viewAfter v2; use the ordinary action and snapshot separately until updated.");
        if (method !== "scroll")
            requireFeatureVersion(extension?.capabilityVersions, "actionability", 7, "View after requires Browser actionability v7; no action taken.");
        if (after.waitFor === "text") {
            requireFeatureVersion(extension?.capabilityVersions, "wait", 4, "View text after requires Browser wait v4; no action taken.");
        }
        if (!after.snapshot && (after.snapshotMode || after.snapshotScope || after.snapshotMaxNodes != null ||
            after.snapshotQuery || after.snapshotRoles?.length))
            throw new Error("View projection requires after.snapshot; no action taken.");
        const identity = { tabId, ...(args.ref ? { ref: args.ref } : {}) };
        const uncertain = (reason) => ({ ...identity, actionDispatched: true, primaryActionSucceeded: false, outcomeUncertain: true,
            after: { ok: false, failedStage: "receipt", reason },
            next: "Inspect the exact tab and outcome; do not replay the view action." });
        // The last synchronous gate precedes the one admitted native command.
        // Each actual UI effect inside it also requires its own authenticated,
        // exact, ordered Local grant. Revoke on every terminal/throw path.
        const admission = viewAdmission.begin(queued);
        let result;
        try {
            result = await bridge.call(method, { ...args, after, admissionToken: admission.token }, { expectedConnectionId: connectionId, timeoutMs: after.timeoutMs + 15_000 });
        }
        catch {
            return uncertain("view_action_receipt_unavailable");
        }
        finally {
            admission.revoke();
        }
        // Old or malformed workers cannot be treated as if they observed the
        // requested result, even when the one primary action may have happened.
        if (!(Number(result?.viewAfterVersion) >= 2) || !(Number(result?.compoundActionVersion) >= 4) ||
            result?.tabId !== tabId || (args.ref && result?.ref !== args.ref) ||
            typeof result.actionDispatched !== "boolean" || typeof result.primaryActionSucceeded !== "boolean" ||
            typeof result.outcomeUncertain !== "boolean" || typeof result?.after?.ok !== "boolean")
            return uncertain("view_action_receipt_unverified");
        if (!result.primaryActionSucceeded) {
            if (result.after.ok || result.after.snapshot != null || result.after.wait != null ||
                result.actionDispatched && !result.outcomeUncertain)
                return uncertain("view_primary_outcome_unverified");
            return result;
        }
        if (!result.actionDispatched || result.outcomeUncertain || !Number.isSafeInteger(result.sourceDocumentGeneration) ||
            result.sourceDocumentGeneration < 1)
            return uncertain("view_primary_outcome_unverified");
        const partial = (reason) => ({ ...result, currentSnapshotId: null, refContextValid: false, freshSnapshotRequired: true,
            refContextReason: "view_after_unverified",
            after: { ok: false, failedStage: "receipt", reason },
            next: "The primary action completed; observe the exact tab without replaying it." });
        try {
            assertBrowserAccess();
            viewAdmission.assertCurrent(queued);
        }
        catch {
            return partial("view_after_admission_revoked");
        }
        if (result.after.ok) {
            const generation = result.sourceDocumentGeneration;
            const wait = result.after.wait, snapshot = result.after.snapshot;
            if (result.currentDocumentGeneration !== generation ||
                (after.waitFor && (wait?.tabId !== tabId || wait.matched !== after.waitFor || wait.sameDocument !== true ||
                    wait.documentGeneration !== generation)) ||
                (after.snapshot && (!snapshot || snapshot.tab?.id !== tabId || snapshot.restricted || snapshot.delta?.reset ||
                    snapshot.snapshot?.documentGeneration !== generation || snapshot.snapshot?.id !== result.currentSnapshotId ||
                    result.refContextValid !== true)))
                return partial("view_after_identity_unverified");
        }
        else if (result.after.snapshot != null)
            return partial("view_after_snapshot_unverified");
        return result;
    };
    const validateDownloadBasename = (name) => {
        if (typeof name !== "string" || !name.trim() || name.length > 255 || name === "." || name === ".." ||
            /[\/\\\u0000-\u001f\u007f]/u.test(name) || path.posix.basename(name) !== name || path.win32.basename(name) !== name)
            throw new Error("after_download.expected_name must be the exact filename, not a path; no action taken.");
        return name;
    };
    const assertDownloadConnection = (connectionId) => {
        assertBrowserAccess();
        if (browserContextStorage.getStore() !== "agent" || rawBridge.settingsConnectionId?.("agent") !== connectionId)
            throw new Error("The admitted isolated Browser connection changed.");
    };
    // Share the same filesystem and Chrome safety checks with the existing
    // explicit download_wait. Only the compound caller adds exact filename,
    // event identity and stricter complete-size verification.
    const verifiedDownload = async (download, expectedName) => {
        if (download.state === "interrupted")
            throw new Error(`Chrome download kesildi${download.error ? ` (${download.error})` : ""}.`);
        if (download.state !== "complete")
            throw new Error(`Chrome download terminal durumda değil: ${download.state || "unknown"}.`);
        if (!SAFE_DOWNLOAD_DANGERS.has(String(download.danger || "")))
            throw new Error(`Chrome download güvenli kabul edilmedi (danger=${download.danger || "unknown"}).`);
        if (download.exists === false)
            throw new Error("Chrome download tamamlandı ancak dosya artık diskte bulunmuyor.");
        const expectedSize = Number.isFinite(download.fileSize) && download.fileSize >= 0 ? download.fileSize : undefined;
        if (expectedName !== undefined && (download.exists !== true || !Number.isSafeInteger(expectedSize) ||
            download.name !== expectedName || typeof download.filename !== "string" || path.basename(download.filename) !== expectedName))
            throw new Error("The observed download's completed filename or byte count does not match the requested file.");
        const inspected = await inspectBrowserDownloadFile({ downloadsRoot, absolutePath: download.filename, ...(expectedSize != null ? { expectedSize } : {}) });
        if (expectedName !== undefined && inspected.name !== expectedName)
            throw new Error("The verified file identity does not match the requested download name.");
        return {
            downloadId: download.id,
            name: inspected.name,
            mimeType: download.mimeType || null,
            bytes: inspected.bytes,
            sha256: inspected.sha256,
            state: download.state,
            danger: download.danger,
            startTime: download.startTime || null,
            endTime: download.endTime || null,
            sourceRoot: "downloads",
        };
    };
    // Click already returned the actual creation records. Never infer an ID
    // from the next global sequence event, or repeat the gesture to find one.
    const followClickDownload = async (receipt, expectedName, timeoutMs, connectionId) => {
        const after = (ok, fields = {}) => ({ ...receipt, after: { kind: "download", ok, ...fields } });
        const partial = (reason, downloadId) => after(false, { reason,
            ...(downloadId != null ? { downloadId } : {}),
            next: "Inspect the recorded download or exact tab; do not repeat the click." });
        if (receipt?.actionDispatched !== true || receipt?.primaryActionSucceeded !== true ||
            receipt?.outcomeUncertain !== false || receipt?.dialogOpened)
            return partial("primary_click_not_verified");
        if (receipt.revalidatedRef && receipt.revalidatedRef !== receipt.ref)
            return partial("click_target_reacquired_review_required");
        const downloads = receipt.downloadsStarted;
        const before = receipt.downloadCreationSequenceBefore, last = receipt.downloadCreationSequenceAfter;
        if (!Array.isArray(downloads) || downloads.length !== 1 || receipt.downloadsStartedTruncated !== false ||
            receipt.downloadCreationsObserved !== 1 || !Number.isSafeInteger(before) || before < 0 ||
            !Number.isSafeInteger(last) || last !== before + 1)
            return partial("no_unambiguous_observed_download");
        const observed = downloads[0];
        const id = observed?.id;
        if (!Number.isSafeInteger(id) || id < 0 || observed?.createdSequence !== last ||
            typeof observed.createdAt !== "string" || !Number.isFinite(Date.parse(observed.createdAt)))
            return partial("invalid_observed_download_identity");
        // A known complete mismatch/unsafe item never needs filesystem access.
        if (observed.state === "interrupted")
            return partial("download_interrupted", id);
        if (observed.state === "complete" && (observed.name !== expectedName ||
            !SAFE_DOWNLOAD_DANGERS.has(String(observed.danger ?? ""))))
            return partial("unexpected_or_unsafe_download", id);
        let stage = "connection_changed";
        try {
            assertDownloadConnection(connectionId);
            stage = "download_wait_failed";
            const terminal = await bridge.call("downloads.wait", { downloadId: id, timeoutMs }, { expectedConnectionId: connectionId, timeoutMs: Math.min(timeoutMs + 5_000, 65_000) });
            stage = "connection_changed";
            assertDownloadConnection(connectionId);
            stage = "download_identity_unverified";
            requireFeatureVersion(terminal, "downloadLifecycleVersion", 1, "Download receipt version unavailable.");
            const download = terminal?.download;
            if (!download || download.id !== id || download.createdSequence !== observed.createdSequence ||
                download.createdAt !== observed.createdAt)
                throw new Error("Exact observed download identity changed.");
            // Refuse mismatched name/danger/size before inspecting any path.
            stage = "download_file_unverified";
            const verified = await verifiedDownload(download, expectedName);
            stage = "connection_changed";
            assertDownloadConnection(connectionId);
            return after(true, { association: "sole_observed_after_click", download: verified });
        }
        catch {
            // An unrelated error/path must never leak through this partial receipt.
            // Primary click outcome remains intact and no fallback/retry is made.
            return partial(stage, id);
        }
    };
    const agentBrowserAvailability = ({ accessEnabled, local }) => {
        const lifecycle = typeof getAgentBrowserStatus === "function" ? getAgentBrowserStatus() : null;
        const localAgent = local?.contexts?.agent ?? null;
        const ready = Boolean(localAgent?.ready);
        const compatibility = classifyBrowserCompatibility(localAgent?.extension);
        const supported = lifecycle?.supported ?? null;
        const pairing = Boolean(lifecycle?.pairing);
        const lastLaunchError = lifecycle?.lastLaunchError ?? null;
        const launchable = Boolean(accessEnabled && supported !== false && typeof ensureAgentBrowserReady === "function");
        const state = ready
            ? (compatibility?.compatibility === "current" || !compatibility ? "ready" : compatibility.compatibility)
            : lastLaunchError
                ? "error"
                : pairing
                    ? "setup_required"
                    : "idle";
        return {
            state,
            ready,
            launchable,
            autoLaunchOnUse: launchable,
            supported,
            pairing,
            lastLaunchError,
            ...(compatibility || {}),
        };
    };
    registerTextTool("equinox_browser_status", {
        description: "Equinox Browser'ın iki ayrı context'ini salt okunur gösterir: varsayılan izole Agent Browser ve kullanıcının kişisel User Browser profili. Context'ler arasında sessiz fallback yapılmaz.",
        inputSchema: {},
        annotations: {
            title: "Equinox Browser durumu",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async () => {
        try {
            const accessEnabled = Boolean(isBrowserAccessEnabled());
            const local = rawBridge.snapshot();
            const remoteByContext = { agent: null, user: null };
            if (accessEnabled) {
                for (const context of ["agent", "user"]) {
                    if (!local.contexts?.[context]?.ready)
                        continue;
                    try {
                        remoteByContext[context] = await rawBridge.call("status", {}, {
                            timeoutMs: 5_000,
                            context,
                        });
                    }
                    catch {
                        // A context may disconnect between the local snapshot and the bounded status call.
                    }
                }
            }
            return jsonText({
                accessEnabled,
                defaultTarget: "agent",
                agentBrowser: agentBrowserAvailability({ accessEnabled, local }),
                local,
                remote: remoteByContext.user,
                contexts: {
                    agent: {
                        local: local.contexts?.agent ?? null,
                        remote: remoteByContext.agent,
                        ...(classifyBrowserCompatibility(local.contexts?.agent?.extension) || {}),
                    },
                    user: {
                        local: local.contexts?.user ?? null,
                        remote: remoteByContext.user,
                        ...(classifyBrowserCompatibility(local.contexts?.user?.extension) || {}),
                    },
                },
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_reload_extension", {
        description: "Development/diagnostics: request self-reload of the selected Equinox Browser extension worker, intended for an unpacked development install. Call status with {} (both contexts) and verify contexts.<agent|user>.remote.extensionInstallType=development for the intended context; this is not ordinary page reload or a Chrome Web Store package update. It schedules a reload; verify status after reconnect instead of repeating an uncertain request.",
        inputSchema: {},
        annotations: {
            title: "Equinox Browser extension reload",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
        },
    }, async () => {
        try {
            return await withMutationLocks(["browser:user"], async () => jsonText(await bridge.call("self.reload", {}, { timeoutMs: 5_000 })));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_tabs", {
        description: "Chrome'daki mevcut sekmeleri Equinox Browser extension üzerinden listeler. Yeni sekme oluşturmaz ve debugger attach etmez; her sekmede pageKind ve debuggerSupported ön sınıflandırmasını da döndürür.",
        inputSchema: {},
        annotations: {
            title: "Equinox Browser sekmeleri",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async () => {
        try {
            return jsonText(await bridge.call("tabs.list", {}, { timeoutMs: 5000, retryRead: true }));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_activate", {
        description: "Belirtilen mevcut Chrome sekmesini aktif hale getirir; yeni sekme yaratmaz.",
        inputSchema: {
            tab_id: z.number().int().positive().describe("Aktif hale getirilecek Chrome tab kimliği"),
        },
        annotations: {
            title: "Equinox Browser sekme etkinleştir",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ tab_id }) => {
        try {
            return await withMutationLocks(["browser:user"], async () => jsonText(await bridge.call("tabs.activate", { tabId: tab_id })));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_open", {
        description: "Core navigation: aktif veya seçilen mevcut Chrome sekmesini tab-level basit navigation ile aynı tab kimliğini koruyarak HTTP(S) URL'sine ya da Chrome New Tab'a götürür. Observation continuity veya ignore_cache gerekiyorsa navigate kullan; yeni sekme yaratmaz ve hassas chrome:// / file:// hedefleri reddeder. Use after:{snapshot:\"full\"} (optionally wait_for:semantic_ready) to inspect the exact returned tab without another tool call. Observation failures never replay navigation.",
        inputSchema: {
            url: z.string().min(1).max(4_000).describe("Açılacak http(s) URL veya chrome://newtab/"),
            tab_id: optionalTabId(),
            after: navigationAfterSchema(),
        },
        annotations: {
            title: "Equinox Browser URL aç",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ url, tab_id, after }) => {
        try {
            const afterArgs = mapNavigationAfter(after);
            return await withMutationLocks(["browser:user"], async () => {
                const callOptions = await navigationCallOptions(afterArgs);
                return jsonText(await followNavigation(await bridge.call("open", { tabId: tab_id, url }, callOptions), afterArgs, callOptions, tab_id));
            });
        }
        catch (error) {
            return navigationError(error, tab_id);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_navigate", {
        description: "Core navigation: desteklenen web sekmesini CDP Page.navigate ile HTTP(S) URL'sine götürür. open'dan farklı olarak aktif observation session'ını koruyan navigation semantiği ve yalnız bu navigation süresince geçerli ignore_cache seçeneği sunar; Chrome New Tab için open kullan. Use after:{snapshot:\"full\"} (optionally wait_for:semantic_ready) to inspect the exact returned tab without another tool call. Observation failures never replay navigation.",
        inputSchema: {
            url: z.string().min(1).max(4_000).describe("Açılacak http(s) URL"),
            ignore_cache: z.boolean().default(false),
            tab_id: optionalTabId(),
            after: navigationAfterSchema(),
        },
        annotations: { title: "Equinox Browser navigate", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ url, ignore_cache = false, tab_id, after }) => {
        try {
            const afterArgs = mapNavigationAfter(after);
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("navigation", 1, "Observation-preserving navigate için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const callOptions = await navigationCallOptions(afterArgs);
                const result = await bridge.call("navigate", { tabId: tab_id, url, ignoreCache: ignore_cache }, callOptions);
                const version = Number(result?.navigationVersion);
                if (!Number.isFinite(version) || version < 1) {
                    throw new Error("Observation-preserving navigate için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                }
                return jsonText(await followNavigation(canonicalTabMetadata(result), afterArgs, callOptions, tab_id));
            });
        }
        catch (error) {
            return navigationError(error, tab_id);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_reload", {
        description: "Aktif veya seçilen desteklenen web sekmesini CDP Page.reload ile yeniler. İsteğe bağlı ignore_cache cache'i bu reload için atlar ve aktif observation session'ını korur. Use after:{snapshot:\"full\"} (optionally wait_for:semantic_ready) to inspect the exact returned tab without another tool call. Observation failures never replay navigation.",
        inputSchema: {
            ignore_cache: z.boolean().default(false),
            tab_id: optionalTabId(),
            after: navigationAfterSchema(),
        },
        annotations: { title: "Equinox Browser yenile", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ ignore_cache = false, tab_id, after }) => {
        try {
            const afterArgs = mapNavigationAfter(after);
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("navigation", 1, "Browser reload için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const callOptions = await navigationCallOptions(afterArgs);
                const result = await bridge.call("reload", { tabId: tab_id, ignoreCache: ignore_cache }, callOptions);
                const version = Number(result?.navigationVersion);
                if (!Number.isFinite(version) || version < 1) {
                    throw new Error("Browser reload için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                }
                return jsonText(await followNavigation(canonicalTabMetadata(result), afterArgs, callOptions, tab_id));
            });
        }
        catch (error) {
            return navigationError(error, tab_id);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_emulate", {
        description: "Seçilen desteklenen web sekmesinde bounded device/mobile emulation uygular. Width/height/DPR/mobile/touch değerleri Chrome Emulation domain'ine güvenli sınırlarla iletilir; raw CDP veya koordinat kaçış yüzeyi açmaz.",
        inputSchema: {
            width: z.number().int().min(240).max(3840),
            height: z.number().int().min(240).max(2400),
            device_scale_factor: z.number().min(1).max(3).default(1),
            mobile: z.boolean().default(false),
            touch: z.boolean().default(false),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser cihaz emülasyonu",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ width, height, device_scale_factor = 1, mobile = false, touch = false, tab_id }) => {
        try {
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("emulation", 1, "Device/mobile emulation için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const result = await bridge.call("emulate", {
                    tabId: tab_id,
                    width,
                    height,
                    deviceScaleFactor: device_scale_factor,
                    mobile,
                    touch,
                });
                requireFeatureVersion(result, "emulationVersion", 1, "Device/mobile emulation için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_clear_emulation", {
        description: "Seçilen desteklenen web sekmesindeki device metrics ve touch emulation override'larını temizler.",
        inputSchema: { tab_id: optionalTabId() },
        annotations: { title: "Equinox Browser emülasyonu temizle", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async ({ tab_id }) => {
        try {
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("emulation", 1, "Emulation temizleme için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const result = await bridge.call("emulation.clear", { tabId: tab_id });
                requireFeatureVersion(result, "emulationVersion", 1, "Emulation temizleme için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_new_tab", {
        description: "Equinox Browser context'inde yeni Chrome sekmesi oluşturur. URL verilmezse Chrome New Tab açılır. Sonuç yeni tabId/windowId bilgisini döndürür; mevcut sekmeyi yeniden kullanmaz. Use after:{snapshot:\"full\"} (optionally wait_for:semantic_ready) to inspect the exact returned tab without another tool call. Observation failures never replay navigation.",
        inputSchema: {
            url: z.string().min(1).max(4_000).optional()
                .describe("İsteğe bağlı http(s) URL; verilmezse chrome://newtab/"),
            active: z.boolean().default(true).describe("Yeni sekmeyi aktif hale getir"),
            after: navigationAfterSchema(),
        },
        annotations: {
            title: "Equinox Browser yeni sekme",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ url, active = true, after }) => {
        try {
            const afterArgs = mapNavigationAfter(after);
            return await withMutationLocks(["browser:user"], async () => {
                const callOptions = await navigationCallOptions(afterArgs);
                const result = await bridge.call("tabs.create", {
                    url: url || "chrome://newtab/",
                    active,
                }, callOptions);
                return jsonText(await followNavigation(canonicalTabMetadata(result), afterArgs, callOptions));
            });
        }
        catch (error) {
            return navigationError(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_back", {
        description: "Aktif veya seçilen Chrome sekmesini kendi geçmişinde bir adım geri götürür. Navigation v2 commit/URL/document-generation değişimini bounded şekilde bekler ve settle olmuş final tab metadata'sını döndürür; doğrulama timeout olursa navigationCommitted/navigationTimedOut/metadataSettled alanları bunu açıkça belirtir. Context'ler arasında fallback yapmaz. Use after:{snapshot:\"full\"} (optionally wait_for:semantic_ready) to inspect the exact returned tab without another tool call. Observation failures never replay navigation.",
        inputSchema: {
            tab_id: optionalTabId(),
            after: navigationAfterSchema(),
        },
        annotations: {
            title: "Equinox Browser geri",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ tab_id, after }) => {
        try {
            const afterArgs = mapNavigationAfter(after);
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("navigation", 2, "Committed history metadata için Equinox Browser uzantısının navigation v2 desteği gerekiyor.");
                const callOptions = await navigationCallOptions(afterArgs);
                const result = await bridge.call("history.back", { tabId: tab_id }, callOptions);
                requireFeatureVersion(result, "navigationVersion", 2, "Committed history metadata için Equinox Browser uzantısının navigation v2 desteği gerekiyor.");
                return jsonText(await followNavigation(canonicalTabMetadata(result), afterArgs, callOptions, tab_id));
            });
        }
        catch (error) {
            return navigationError(error, tab_id);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_forward", {
        description: "Aktif veya seçilen Chrome sekmesini kendi geçmişinde bir adım ileri götürür. Navigation v2 commit/URL/document-generation değişimini bounded şekilde bekler ve settle olmuş final tab metadata'sını döndürür; doğrulama timeout olursa navigationCommitted/navigationTimedOut/metadataSettled alanları bunu açıkça belirtir. Context'ler arasında fallback yapmaz. Use after:{snapshot:\"full\"} (optionally wait_for:semantic_ready) to inspect the exact returned tab without another tool call. Observation failures never replay navigation.",
        inputSchema: {
            tab_id: optionalTabId(),
            after: navigationAfterSchema(),
        },
        annotations: {
            title: "Equinox Browser ileri",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ tab_id, after }) => {
        try {
            const afterArgs = mapNavigationAfter(after);
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("navigation", 2, "Committed history metadata için Equinox Browser uzantısının navigation v2 desteği gerekiyor.");
                const callOptions = await navigationCallOptions(afterArgs);
                const result = await bridge.call("history.forward", { tabId: tab_id }, callOptions);
                requireFeatureVersion(result, "navigationVersion", 2, "Committed history metadata için Equinox Browser uzantısının navigation v2 desteği gerekiyor.");
                return jsonText(await followNavigation(canonicalTabMetadata(result), afterArgs, callOptions, tab_id));
            });
        }
        catch (error) {
            return navigationError(error, tab_id);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_snapshot", {
        description: "Web sayfasının Accessibility ağacından ajan dostu snapshot ve @eN etkileşim referansları üretir. Web içeriği varsayılan olarak sansürlenmez; sensitive_text=redact yalnız ajan açıkça istediğinde OTP/recovery/token benzeri metinleri ve broad mail özetlemesini uygular. İçerik modu, document/viewport kapsamı, node sınırı, rol/query filtresi ve önceki bir root ref alt ağacı desteklenir. since_snapshot_id verilirse aynı filtre projeksiyonundaki bounded önceki snapshot'a göre yalnız delta döner ve aynı document içindeki korunmuş ref'leri bildirir. Chrome New Tab, Web Store ve browser-owned interstitial/internal sayfalarda structured restricted metadata döner; Chrome PDF Viewer OOPIF üzerinden desteklenir.",
        inputSchema: {
            tab_id: optionalTabId(),
            include_readable: z.boolean().default(true)
                .describe("Geriye uyumluluk alanı. mode verilmezse true=balanced, false=interactive davranışı seçilir."),
            mode: z.enum(["interactive", "readable", "balanced"]).optional()
                .describe("Snapshot içeriği: yalnız etkileşimli, yalnız okunabilir veya dengeli birleşim"),
            scope: z.enum(["document", "viewport"]).default("document")
                .describe("Tüm document veya yalnız görünür viewport ile kesişen öğeler"),
            max_nodes: z.number().int().min(1).max(250).default(250)
                .describe("Snapshot'a eklenecek en fazla öğe sayısı"),
            root_ref: z.string().regex(/^@[ec]\d+$/).optional()
                .describe("Önceki geçerli snapshot'taki @eN veya @cN ref alt ağacına daralt; main_frame_only=true, active_layer_only=true veya frame_id ile birlikte kullanılamaz"),
            roles: z.array(z.string().min(1).max(100)).max(50).optional()
                .describe("İsteğe bağlı exact accessibility role filtresi"),
            query: z.string().min(1).max(1_000).optional()
                .describe("Role, accessible name veya value içinde büyük/küçük harf duyarsız metin filtresi"),
            main_frame_only: z.boolean().default(false).describe("Yalnız ana frame'in semantik içeriğini döndür"),
            exclude_auxiliary_frames: z.boolean().default(false).describe("Reklam/analytics gibi düşük alakalı auxiliary frame'leri snapshot dışında bırak"),
            active_layer_only: z.boolean().default(false).describe("En alakalı aktif semantik frame/layer ile sınırla; PDF Viewer'da içerik OOPIF'i öne geçebilir"),
            frame_id: z.string().min(1).max(200).optional().describe("Yalnız exact Chrome frame id için snapshot al"),
            prune_unnamed_refs: z.boolean().default(false).describe("aria-label/title/alt/nearby-text fallback sonrası hâlâ isimsiz interactive ref'leri çıkar"),
            sensitive_text: z.enum(["allow", "redact"]).default("allow")
                .describe("Web sayfası içeriği privacy modu. Varsayılan allow ham web içeriğini korur; redact OTP/recovery/token benzeri hassas metni ve broad mail özetlemesini opt-in olarak uygular."),
            since_snapshot_id: z.string().min(1).max(240).optional()
                .describe("Aynı sekmedeki bounded snapshot geçmişinden base id; aynı filtrelerle delta snapshot üretir"),
            output: z.enum(["compact", "structured", "text", "both"]).default("compact")
                .describe("Model çıktısı biçimi. compact varsayılanı duplicate structured veriyi taşımadan @ref metnini ve gerekli metadata'yı döndürür; mainFrameImplicit=true ise etiketsiz satırlar snapshot.mainFrameId içindedir. Child-frame etiketleri korunur."),
        },
        annotations: {
            title: "Equinox Browser snapshot",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ tab_id, include_readable = true, mode, scope = "document", max_nodes = 250, root_ref, roles, query, main_frame_only = false, exclude_auxiliary_frames = false, active_layer_only = false, frame_id, prune_unnamed_refs = false, sensitive_text = "allow", since_snapshot_id, output = "compact", }) => {
        try {
            const advancedRequested = Boolean(mode || scope !== "document" || max_nodes !== 250 || root_ref || roles?.length || query ||
                main_frame_only || exclude_auxiliary_frames || active_layer_only || frame_id || prune_unnamed_refs || since_snapshot_id);
            const snapshotArgs = {
                tabId: tab_id,
                includeReadable: include_readable,
                ...(mode ? { mode } : {}),
                ...(scope !== "document" ? { scope } : {}),
                ...(max_nodes !== 250 ? { maxNodes: max_nodes } : {}),
                ...(root_ref ? { rootRef: root_ref } : {}),
                ...(roles?.length ? { roles } : {}),
                ...(query ? { query } : {}),
                ...(main_frame_only ? { mainFrameOnly: true } : {}),
                ...(exclude_auxiliary_frames ? { excludeAuxiliaryFrames: true } : {}),
                ...(active_layer_only ? { activeLayerOnly: true } : {}),
                ...(frame_id ? { frameId: frame_id } : {}),
                ...(prune_unnamed_refs ? { pruneUnnamedRefs: true } : {}),
                ...(sensitive_text === "redact" ? { sensitiveText: "redact" } : {}),
                ...(since_snapshot_id ? { sinceSnapshotId: since_snapshot_id } : {}),
                output,
            };
            const effectiveMode = mode || (include_readable === false ? "interactive" : "balanced");
            const pdfReadableRequested = (effectiveMode !== "interactive" && scope === "document" && !root_ref && !roles?.length && !query &&
                !main_frame_only && !frame_id && !since_snapshot_id);
            const result = await captureSnapshot(snapshotArgs, pdfReadableRequested, max_nodes);
            const snapshotVersion = Number(result?.snapshotVersion);
            if (advancedRequested && (!Number.isFinite(snapshotVersion) || snapshotVersion < 2)) {
                throw new Error("Bu Snapshot v2 filtresi için Equinox Browser uzantısının güncel sürümü gerekiyor. Uzantı güncellendikten sonra tekrar deneyin.");
            }
            const snapshotV5Requested = Boolean(root_ref?.startsWith("@c") || main_frame_only || exclude_auxiliary_frames || active_layer_only || frame_id || prune_unnamed_refs);
            if (snapshotV5Requested && (!Number.isFinite(snapshotVersion) || snapshotVersion < 5)) {
                throw new Error("Container scope, frame relevance veya unnamed-ref pruning için Equinox Browser Snapshot v5 gerekiyor.");
            }
            if (since_snapshot_id) {
                const deltaVersion = Number(result?.deltaVersion);
                if (!Number.isFinite(deltaVersion) || deltaVersion < 1 || result?.deltaOnly !== true) {
                    throw new Error("Delta snapshot için Equinox Browser uzantısının güncel sürümü gerekiyor. Uzantı güncellendikten sonra tekrar deneyin.");
                }
            }
            return jsonText(projectSnapshotToolOutput(result, output));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_screenshot", {
        description: "Seçilen web sekmesinin PNG screenshot'ını first-party Equinox Browser ile CSS-pixel 1x ölçekte alır ve workspace altındaki runtime-owned ephemeral storage'a kaydeder. Varsayılan viewport, full_page, geçerli snapshot ref'i veya page-coordinate clip seçilebilir. Artifact'lar 1 saat retention ve 256 MB / 24 capture hard quota ile otomatik temizlenir. Pass inline:true to see the screenshot directly as a bounded MCP image in the same call; named or unnamed metadata-only captures remain available.",
        inputSchema: {
            name: z.string().regex(SCREENSHOT_NAME_PATTERN).default("screenshot").describe("İsteğe bağlı çıktı dosya adı; .png eklenir"),
            inline: z.boolean().default(false).describe("Return the validated PNG as MCP image content in the same call when within the inline budget. The normal bounded artifact receipt is always preserved."),
            collection: z.string().regex(SCREENSHOT_NAME_PATTERN).default("captures"),
            full_page: z.boolean().default(false),
            ref: z.string().regex(/^@[ec]\d+$/).optional()
                .describe("Son geçerli snapshot'taki interactive @eN veya container @cN scope'u kırp; OOPIF ref'leri frame-owner zinciri üzerinden root page koordinatına güvenli biçimde eşlenir"),
            clip: z.object({
                x: z.number().min(0).max(32_000),
                y: z.number().min(0).max(32_000),
                width: z.number().positive().max(32_000),
                height: z.number().positive().max(32_000),
            }).optional().describe("CSS page koordinatlarında bounded screenshot bölgesi"),
            annotate_refs: z.boolean().default(false)
                .describe("Son geçerli snapshot'taki görünür interactive @eN ref'lerini PNG üzerine bounded biçimde etiketle; root ve güvenle eşlenebilen OOPIF ref'leri desteklenir, en fazla 50 etiket kullanılır ve yoğun bölgelerde overlap kaçınılır"),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser screenshot",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ name = "screenshot", collection = "captures", inline = false, full_page = false, ref, clip, annotate_refs = false, tab_id }) => {
        try {
            validateScreenshotName(name, "Screenshot adı");
            validateScreenshotName(collection, "Screenshot koleksiyonu");
            const scopeCount = [full_page === true, Boolean(ref), Boolean(clip)].filter(Boolean).length;
            if (scopeCount > 1) {
                throw new Error("full_page, ref ve clip alanlarından en fazla biri verilmelidir.");
            }
            return await withMutationLocks(["browser:screenshot-storage", "browser:user"].sort(), async () => {
                const cleanupBefore = await pruneScreenshotStorage(screenshotRoot);
                const captured = await bridge.call("screenshot", {
                    tabId: tab_id,
                    fullPage: full_page,
                    ...(ref ? { ref } : {}),
                    ...(clip ? { clip } : {}),
                    ...(annotate_refs ? { annotateRefs: true } : {}),
                }, { timeoutMs: full_page ? 120_000 : 45_000 });
                const screenshotVersion = Number(captured?.screenshotVersion);
                if (ref && (!Number.isFinite(screenshotVersion) || screenshotVersion < 4)) {
                    throw new Error("OOPIF-safe ref screenshot için Equinox Browser uzantısının screenshot v4 desteği gerekiyor.");
                }
                if (clip && (!Number.isFinite(screenshotVersion) || screenshotVersion < 2)) {
                    throw new Error("Clip screenshot için Equinox Browser uzantısının güncel sürümü gerekiyor. Uzantı güncellendikten sonra tekrar deneyin.");
                }
                if (annotate_refs && (!Number.isFinite(screenshotVersion) || screenshotVersion < 4)) {
                    throw new Error("OOPIF-aware annotate_refs için Equinox Browser uzantısının screenshot v4 desteği gerekiyor.");
                }
                const { data, ...captureMetadata } = captured || {};
                const { buffer, png } = decodeScreenshotPng(data);
                const captureId = `capture-${Date.now()}-${randomUUID()}`;
                const destination = screenshotTarget(screenshotRoot, { captureId, collection, name });
                await writeScreenshotAtomic({ absolutePath: destination.absolutePath, buffer });
                const createdAtMs = Date.now();
                const sha256 = createHash("sha256").update(buffer).digest("hex");
                const cleanupAfter = await pruneScreenshotStorage(screenshotRoot, createdAtMs);
                const inlineIncluded = inline && buffer.length <= MAX_INLINE_SCREENSHOT_BYTES && png.width * png.height <= MAX_INLINE_SCREENSHOT_PIXELS;
                const receipt = jsonText({
                    ...captureMetadata,
                    project: screenshotProjectId,
                    storage: "ephemeral",
                    path: destination.relativePath,
                    bytes: buffer.length,
                    sha256,
                    width: png.width,
                    height: png.height,
                    retentionMinutes: SCREENSHOT_RETENTION_MS / 60_000,
                    expiresAt: new Date(createdAtMs + SCREENSHOT_RETENTION_MS).toISOString(),
                    ...(inline ? { inlineImage: inlineIncluded ? { included: true } : { included: false,
                            reason: "inline_image_budget_exceeded", maxBytes: MAX_INLINE_SCREENSHOT_BYTES, maxPixels: MAX_INLINE_SCREENSHOT_PIXELS,
                            next: "Use the saved artifact or request a smaller clip/viewport capture." } } : {}),
                    storageQuota: {
                        maxBytes: SCREENSHOT_MAX_TOTAL_BYTES,
                        maxCaptures: SCREENSHOT_MAX_CAPTURE_DIRS,
                    },
                    cleanup: {
                        removedCaptures: cleanupBefore.removedCaptures + cleanupAfter.removedCaptures,
                        reclaimedBytes: cleanupBefore.reclaimedBytes + cleanupAfter.reclaimedBytes,
                        unmeasuredRemovedCaptures: cleanupBefore.unmeasuredRemovedCaptures + cleanupAfter.unmeasuredRemovedCaptures,
                    },
                });
                if (!inlineIncluded)
                    return receipt;
                return { ...receipt, content: [...receipt.content, { type: "image", data: buffer.toString("base64"), mimeType: "image/png" }] };
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_screenshot_delete", {
        description: "Equinox Browser'ın runtime-owned ephemeral screenshot artifact'ını, capture sonucundaki SHA-256 ile doğrulayıp güvenli biçimde siler. Kaldırılan generic dosya wrapperlarını kullanmaz ve yalnız browser-screenshots runtime köküne erişebilir.",
        inputSchema: {
            path: z.string().min(1).max(300),
            expected_sha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
        },
        annotations: {
            title: "Equinox Browser screenshot sil",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: false,
        },
    }, async ({ path: relativePath, expected_sha256 }) => {
        try {
            return await withMutationLocks(["browser:screenshot-storage"], async () => {
                const resolved = resolveScreenshotPath(screenshotRoot, relativePath);
                const stat = await fs.lstat(resolved.absolutePath).catch((error) => {
                    if (error?.code === "ENOENT")
                        throw new Error("Screenshot artifact bulunamadı.");
                    throw error;
                });
                if (stat.isSymbolicLink() || !stat.isFile())
                    throw new Error("Screenshot artifact normal bir dosya değil.");
                if (stat.size > MAX_SCREENSHOT_PNG_BYTES)
                    throw new Error("Screenshot artifact beklenen 32 MB sınırını aşıyor.");
                const actualSha256 = await sha256File(resolved.absolutePath);
                if (actualSha256.toLowerCase() !== expected_sha256.toLowerCase()) {
                    throw new Error("Screenshot SHA-256 doğrulaması başarısız; dosya silinmedi.");
                }
                await fs.unlink(resolved.absolutePath);
                await fs.rmdir(resolved.collectionDir).catch((error) => {
                    if (!new Set(["ENOENT", "ENOTEMPTY"]).has(error?.code))
                        throw error;
                });
                await fs.rmdir(resolved.captureDir).catch((error) => {
                    if (!new Set(["ENOENT", "ENOTEMPTY"]).has(error?.code))
                        throw error;
                });
                return jsonText({
                    removed: relativePath,
                    bytes: stat.size,
                    sha256: actualSha256,
                });
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_find", {
        description: "Advanced discovery: takes a fresh capped native AX snapshot (optional role projection), then matches name/value text or exact equality. Returns current refs, snapshot identity and truncation. Prefer snapshot(query,roles) for targeted fresh discovery before acting; find is not a search of the prior snapshot.",
        inputSchema: {
            query: z.string().min(1).max(10_000),
            role: z.string().min(1).max(100).optional(),
            exact: z.boolean().default(false),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser semantik bul", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ query, role, exact, tab_id }) => {
        try {
            return jsonText(await bridge.call("find", { tabId: tab_id, query, role, exact }));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_reacquire", {
        description: "Eski bir @eN ref'i için aynı document generation içinde güvenli semantik yeniden edinme yapar. Araç fresh interactive snapshot alır; yalnız tek exact role/name/value/frame eşleşmesinde yeni ref döndürür. Cross-document/stale durumda action yapmadan status=stale_document, refContextValid=false ve freshSnapshotRequired=true döndürür; ambiguous/not_found sonuçlarında newRef null kalır.",
        inputSchema: {
            old_ref: z.string().regex(/^@e\d+$/).describe("Yeniden edinilecek eski snapshot ref'i"),
            from_snapshot_id: z.string().min(1).max(240).optional()
                .describe("İsteğe bağlı kaynak snapshot id; verilmezse bounded geçmişte aynı document içindeki en yeni eşleşme kullanılır"),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser ref yeniden edin",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ old_ref, from_snapshot_id, tab_id }) => {
        try {
            await requireCapabilityVersion("reacquire", 2, "Safe ref reacquire + stale-context kontratı için Equinox Browser uzantısının reacquire v2 desteği gerekiyor.");
            const result = await bridge.call("reacquire", {
                tabId: tab_id,
                oldRef: old_ref,
                ...(from_snapshot_id ? { fromSnapshotId: from_snapshot_id } : {}),
            });
            const reacquireVersion = Number(result?.reacquireVersion);
            if (!Number.isFinite(reacquireVersion) || reacquireVersion < 2) {
                throw new Error("Safe ref reacquire + stale-context kontratı için Equinox Browser uzantısının reacquire v2 desteği gerekiyor. Uzantı güncellendikten sonra tekrar deneyin.");
            }
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_links", {
        description: "Read up to 50 exact observed web link labels and destinations in one call, using a fresh link-only snapshot on the exact tab. Optional semantic query/scope. HTTP(S) destinations only; query, fragment and sensitive URL parts yield safe previews, not exact destinations. Use the observed ref for those. Requires Browser links v1.",
        inputSchema: {
            tab_id: z.number().int().positive().describe("Exact observed tab ID"),
            query: z.string().min(1).max(1_000).optional().describe("Filter link accessibility labels/values, not CSS or regex."),
            scope: z.enum(["document", "viewport"]).default("document"),
            max_links: z.number().int().min(1).max(50).default(20),
        },
        annotations: { title: "Equinox Browser observed links", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ tab_id, query, scope = "document", max_links = 20 }) => {
        try {
            if (query != null && !query.trim())
                throw new Error("links query must be nonblank.");
            const context = browserContextStorage.getStore() ?? "agent";
            await ensureBrowserContextReady(context);
            const connectionId = rawBridge.settingsConnectionId?.(context);
            const extension = rawBridge.snapshot().contexts?.[context]?.extension;
            if (typeof connectionId !== "string" || !connectionId)
                throw new Error("Links requires a verified live Browser connection.");
            requireFeatureVersion(extension?.capabilityVersions, "links", 1, "Observed links requires Browser links v1; use ordinary snapshot until updated.");
            const result = await bridge.call("links", { tabId: tab_id, ...(query ? { query } : {}), scope, maxLinks: max_links }, { expectedConnectionId: connectionId, timeoutMs: 30_000 });
            requireFeatureVersion(result, "linksVersion", 1, "Invalid observed-link receipt version.");
            if (result?.tabId !== tab_id || !Array.isArray(result?.links) || result.links.length > max_links ||
                (!result.restricted && (typeof result.sourceSnapshotId !== "string" || !Number.isSafeInteger(result.documentGeneration) || result.documentGeneration < 1)))
                throw new Error("Invalid exact-tab link receipt.");
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_table_read", {
        description: "Read bounded main-frame native accessibility tables/grids in one call: observed rows/cells in hierarchy order, header roles and native spans/indices when present. Query matches table accessibility name; no arbitrary selectors, hidden-page extraction, JavaScript, auto-scroll or invented cells. Data is at-time, virtualized tables only expose currently available rows. Requires Browser tables v2.",
        inputSchema: {
            tab_id: z.number().int().positive().describe("Exact observed tab ID"),
            query: z.string().min(1).max(1_000).optional().describe("Case-insensitive table accessibility name substring, not cell text or CSS."),
            max_tables: z.number().int().min(1).max(3).default(2),
            max_rows: z.number().int().min(1).max(50).default(30),
            max_columns: z.number().int().min(1).max(16).default(12),
        },
        annotations: { title: "Equinox Browser table read", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ tab_id, query, max_tables = 2, max_rows = 30, max_columns = 12 }) => {
        try {
            if (query != null && !query.trim())
                throw new Error("table_read query must be nonblank.");
            const context = browserContextStorage.getStore() ?? "agent";
            await ensureBrowserContextReady(context);
            const connectionId = rawBridge.settingsConnectionId?.(context);
            const extension = rawBridge.snapshot().contexts?.[context]?.extension;
            if (typeof connectionId !== "string" || !connectionId)
                throw new Error("Table read requires a verified live Browser connection.");
            requireFeatureVersion(extension?.capabilityVersions, "tables", 2, "Native table read requires Browser tables v2; use ordinary snapshot until updated.");
            const result = await bridge.call("table_read", { tabId: tab_id, ...(query ? { query } : {}),
                maxTables: max_tables, maxRows: max_rows, maxColumns: max_columns }, { expectedConnectionId: connectionId, timeoutMs: 25_000 });
            requireFeatureVersion(result, "tablesVersion", 2, "Invalid table read receipt version.");
            if (result?.tabId !== tab_id || result.source !== "main_frame_native_accessibility" || !Array.isArray(result?.tables) || result.tables.length > max_tables ||
                !Number.isSafeInteger(result.documentGeneration) || result.documentGeneration < 1 ||
                result?.atTime !== true || result?.freshSnapshotRequiredForActions !== true ||
                typeof result.frameId !== "string" || !result.frameId ||
                result.tables.some((table) => typeof table?.name !== "string" || table.name.length > 300 ||
                    !Array.isArray(table.rows) || table.rows.length > max_rows ||
                    table.rows.some((row) => !Array.isArray(row?.cells) || row.cells.length > max_columns ||
                        row.cells.some((cell) => typeof cell !== "string" || cell.length > 500) ||
                        (row.metadata != null && (!Array.isArray(row.metadata) || row.metadata.length > max_columns)))))
                throw new Error("Invalid exact-table receipt.");
            if (result.tables.reduce((sum, table) => sum + table.rows.reduce((n, row) => n + row.cells.length, 0), 0) > 300)
                throw new Error("Native table receipt exceeded the cell budget.");
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_click_known", {
        description: "Click one exact known accessibility role/name on an exact tab, then inspect that tab (default full snapshot). Fresh complete native search must find exactly one actionable target; no click for absent, ambiguous, limited or changed identities. No fuzzy text, JS, CSS, retries or arbitrary sequence. Use only a target whose exact role/name you already know. Requires knownClick:3.",
        inputSchema: {
            tab_id: z.number().int().positive().describe("Exact known Chrome tab ID; no active-tab fallback"),
            role: z.string().min(1).max(100).refine((v) => Boolean(v.trim())).describe("Exact observed accessibility role, case-insensitive"),
            name: z.string().min(1).max(500).refine((v) => Boolean(v.trim())).describe("Exact known accessibility name, case-sensitive, not a substring/value"),
            frame_id: z.string().min(1).max(200).optional().describe("Optional exact observed native frame identity"),
            after_snapshot: z.enum(["full", "none"]).default("full").describe("Read the exact tab after the click; none for a receipt alone"),
            max_nodes: z.number().int().min(1).max(250).default(250).describe("Post-click snapshot node budget"),
            sensitive_text: z.enum(["allow", "redact"]).default("redact").describe("Post-click snapshot privacy; locator matching itself is exact and returns no unrelated values"),
        },
        annotations: { title: "Equinox Browser exact locator click", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    }, async ({ tab_id, role, name, frame_id, after_snapshot = "full", max_nodes = 250, sensitive_text = "redact" }) => {
        const context = browserContextStorage.getStore() ?? "agent";
        const exactRole = role.trim().toLowerCase();
        const locator = { role: exactRole, name, ...(frame_id ? { frameId: frame_id } : {}) };
        const identity = { tabId: tab_id, locator };
        const denied = (reason, extra = {}) => ({
            ...identity, ...extra, actionDispatched: false, primaryActionSucceeded: false, outcomeUncertain: false, reason,
            refContextValid: false, freshSnapshotRequired: true,
            next: "Inspect the exact tab before choosing a new action. No click was dispatched.",
        });
        try {
            assertBrowserAccess();
            if (!viewAdmission)
                return jsonText(denied("action_admission_unavailable"));
            // An observed tab has an existing connection. Do not auto-launch,
            // switch context or replace an authorization epoch while queued.
            const queued = viewAdmission.capture({ context, tabId: tab_id, method: "click_known", ref: null });
            return await withMutationLocks(["browser:user"], async () => {
                viewAdmission.assertCurrent(queued);
                const extension = rawBridge.snapshot().contexts?.[context]?.extension;
                requireFeatureVersion(extension?.capabilityVersions, "knownClick", 3, "click_known requires Browser knownClick v3; no action taken.");
                requireFeatureVersion(extension?.capabilityVersions, "snapshot", 10, "click_known requires complete native frame observations from Snapshot v10; no action taken.");
                const callOptions = { expectedConnectionId: queued.connectionId };
                let selection;
                try {
                    selection = await captureSnapshot({ tabId: tab_id, mode: "interactive", scope: "document", maxNodes: 250,
                        roles: [exactRole], query: name, ...(frame_id ? { frameId: frame_id } : {}),
                        sensitiveText: "allow", output: "both", knownLocator: { role: exactRole, name } }, false, 250, callOptions);
                    viewAdmission.assertCurrent(queued);
                }
                catch {
                    return jsonText(denied("exact_locator_observation_unavailable"));
                }
                const base = selection?.snapshot;
                const sourceIdentity = { sourceSnapshotId: base?.id ?? null, sourceDocumentGeneration: base?.documentGeneration ?? null };
                const expectedProjection = base?.filters;
                if (selection?.tab?.id !== tab_id || selection.restricted || selection.pageKind !== "web" || selection.debuggerSupported !== true ||
                    selection.truncated !== false || selection.unavailableFrames || selection.deltaOnly !== false ||
                    selection.refContextValid !== true || selection.freshSnapshotRequired !== false || !Array.isArray(selection.elements) ||
                    !Number.isSafeInteger(base?.documentGeneration) || base.documentGeneration < 1 ||
                    typeof base?.id !== "string" || !base.id.startsWith(`${tab_id}:${base.documentGeneration}:`) ||
                    base.id !== selection.currentSnapshotId || selection.currentDocumentGeneration !== base.documentGeneration ||
                    expectedProjection?.mode !== "interactive" || expectedProjection?.scope !== "document" ||
                    expectedProjection?.query !== name.trim().toLowerCase() ||
                    !Array.isArray(expectedProjection?.roles) || expectedProjection.roles.length !== 1 || expectedProjection.roles[0] !== exactRole ||
                    (expectedProjection?.frameId ?? null) !== (frame_id ?? null) ||
                    expectedProjection?.rootRef || expectedProjection?.mainFrameOnly || expectedProjection?.activeLayerOnly || expectedProjection?.excludeAuxiliaryFrames ||
                    selection.elements.length !== selection.returnedElementCount || selection.elements.length !== selection.elementCount)
                    return jsonText(denied("incomplete_locator_observation", { ...sourceIdentity, ...(selection?.unavailableFrames ? { unavailableFrames: selection.unavailableFrames } : {}) }));
                const proof = selection.knownLocatorProof;
                if (proof?.complete !== true || proof.role !== exactRole || proof.name !== name || (proof.frameId ?? null) !== (frame_id ?? null) ||
                    !Number.isSafeInteger(proof.nativeMatchCount) || proof.nativeMatchCount < 0)
                    return jsonText(denied("native_locator_proof_unavailable", sourceIdentity));
                if (proof.nativeMatchCount !== 1)
                    return jsonText(denied(proof.nativeMatchCount ? "ambiguous_locator" : "locator_not_found", { ...sourceIdentity, matchCount: proof.nativeMatchCount }));
                const matches = selection.elements.filter((element) => typeof element?.role === "string" && element.role.toLowerCase() === exactRole && element.name === name &&
                    (!frame_id || element.frameId === frame_id));
                // Multiple matches include disabled/nonactionable duplicates; do
                // not select the first enabled occurrence of an ambiguous label.
                if (matches.length !== 1)
                    return jsonText(denied("native_locator_not_uniquely_addressable", { ...sourceIdentity, matchCount: proof.nativeMatchCount }));
                const match = matches[0];
                if (typeof match.ref !== "string" || !/^@e\d+$/u.test(match.ref) || typeof match.frameId !== "string" || !match.frameId ||
                    match.disabled === true || match.scopeRef || match.nameSource)
                    return jsonText(denied("locator_not_exact_native_actionable", { ...sourceIdentity, matchCount: 1 }));
                if (match.frameProcess !== "same-process")
                    return jsonText(denied("cross_process_locator_hit_unavailable", { ...sourceIdentity, matchCount: 1, matchedFrameId: match.frameId }));
                const exact = { ...identity, ref: match.ref, ...sourceIdentity, matchedFrameId: match.frameId, matchCount: 1 };
                const uncertain = (reason) => ({ ...exact, actionDispatched: true, primaryActionSucceeded: false, outcomeUncertain: true,
                    reason, refContextValid: false, freshSnapshotRequired: true,
                    next: "Inspect the exact tab and outcome; do not replay the click." });
                let admission;
                try {
                    admission = viewAdmission.begin(queued, { ref: match.ref, snapshotId: base.id, documentGeneration: base.documentGeneration });
                }
                catch {
                    return jsonText(denied("locator_action_admission_revoked", sourceIdentity));
                }
                let receipt;
                try {
                    receipt = await bridge.call("click_known", { tabId: tab_id, ref: match.ref, snapshotId: base.id, documentGeneration: base.documentGeneration,
                        role: exactRole, name, frameId: match.frameId, admissionToken: admission.token }, { ...callOptions, timeoutMs: 30_000 });
                }
                catch {
                    return jsonText(uncertain("click_receipt_unavailable"));
                }
                finally {
                    admission.revoke();
                }
                if (receipt?.knownClickVersion !== 3 || receipt.tabId !== tab_id || receipt.ref !== match.ref ||
                    receipt.sourceSnapshotId !== base.id || receipt.sourceDocumentGeneration !== base.documentGeneration ||
                    receipt.matchedFrameId !== match.frameId || typeof receipt.actionDispatched !== "boolean" ||
                    typeof receipt.primaryActionSucceeded !== "boolean" || typeof receipt.outcomeUncertain !== "boolean" ||
                    (receipt.primaryActionSucceeded && (!receipt.actionDispatched || receipt.outcomeUncertain)))
                    return jsonText(uncertain("click_receipt_unverified"));
                const primary = { ...receipt, locator, matchCount: 1 };
                if (!primary.primaryActionSucceeded || after_snapshot === "none")
                    return jsonText(primary);
                const partial = (reason) => jsonText({ ...primary, after: { ok: false, failedStage: "snapshot", reason },
                    currentSnapshotId: null, refContextValid: false, freshSnapshotRequired: true,
                    next: "The primary click completed; observe the exact tab without repeating the action." });
                if (primary.dialogOpened)
                    return partial("dialog_opened");
                try {
                    viewAdmission.assertCurrent(queued);
                    const fresh = await captureSnapshot({ tabId: tab_id, output: "compact", includeReadable: true,
                        maxNodes: max_nodes, sensitiveText: sensitive_text }, true, max_nodes, callOptions);
                    viewAdmission.assertCurrent(queued);
                    if (fresh?.tab?.id !== tab_id)
                        return partial("exact_tab_observation_unavailable");
                    return jsonText({ ...primary, after: { ok: true, snapshot: projectSnapshotToolOutput(fresh, "compact") },
                        currentSnapshotId: fresh.currentSnapshotId ?? null, currentDocumentGeneration: fresh.currentDocumentGeneration,
                        refContextValid: fresh.refContextValid === true, freshSnapshotRequired: fresh.freshSnapshotRequired !== false,
                        refContextReason: fresh.refContextReason });
                }
                catch {
                    return partial("post_click_observation_unavailable");
                }
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_click", {
        description: "Son Equinox Browser snapshot'ındaki @eN referansına Chrome Input domainiyle gerçek mouse click gönderir. left/right/middle button, bounded modifier ve press-release delay semantiğini destekler. İsteğe bağlı bounded after yalnız tek wait ve full/delta snapshot zinciri kurabilir; uzun macro çalıştırmaz. Returns bounded opened-tab/download metadata. For an expected single download in isolated Agent Browser, after_download waits for the exact observed ID and verifies its expected filename and file SHA-256; no replay or sequence guessing.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/).describe("Snapshot referansı; örneğin @e3"),
            button: z.enum(["left", "right", "middle"]).default("left"),
            modifiers: z.array(z.enum(["shift", "ctrl", "meta", "alt"])).max(4).default([]),
            delay_ms: z.number().int().min(0).max(1_000).default(0)
                .describe("Mouse press ile release arasındaki bounded gecikme"),
            after: boundedAfterSchema(),
            after_download: z.object({
                expected_name: z.string().min(1).max(255).describe("Exact expected download basename, not a path."),
                timeout_ms: z.number().int().min(100).max(60_000).default(30_000),
            }).strict().optional().describe("Isolated Agent Browser only; exact observed tab, one ordinary left click, no ordinary after. Wait for one unambiguous observed ID and verify the expected complete file."),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser tıkla",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ ref, button = "left", modifiers = [], delay_ms = 0, after, after_download, tab_id }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            const richRequested = button !== "left" || modifiers.length > 0 || delay_ms > 0;
            const downloadName = after_download ? validateDownloadBasename(after_download.expected_name) : undefined;
            if (after_download && ((browserContextStorage.getStore() ?? "agent") !== "agent" || !Number.isSafeInteger(tab_id) ||
                tab_id < 1 || richRequested || afterArgs))
                throw new Error("after_download requires isolated Agent Browser, exact tab_id, one ordinary left click and no other after; no action taken.");
            let downloadConnectionId;
            const resultOutsideLock = await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("actionability", 7, "Phase-aware click stale recovery için Equinox Browser actionability v7 desteği gerekiyor.");
                if (richRequested) {
                    await requireCapabilityVersion("click", 2, "Gelişmiş click button/modifier/delay semantiği için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                }
                if (afterArgs) {
                    await requireCapabilityVersion("compoundAction", compoundAfterVersion(afterArgs), "Compound after requires Browser compoundAction v4; text requires v5. No action taken.");
                }
                let callOptions = await compoundCallOptions(afterArgs);
                if (after_download) {
                    const connectionId = rawBridge.settingsConnectionId?.("agent");
                    const extension = rawBridge.snapshot().contexts?.agent?.extension;
                    if (typeof connectionId !== "string" || !connectionId)
                        throw new Error("A live isolated Browser connection is required; no action taken.");
                    requireFeatureVersion(extension?.capabilityVersions, "click", 2, "after_download requires Browser click v2; no action taken.");
                    requireFeatureVersion(extension?.capabilityVersions, "actionability", 7, "after_download requires Browser actionability v7; no action taken.");
                    requireFeatureVersion(extension?.capabilityVersions, "downloadLifecycle", 1, "after_download requires Browser downloadLifecycle v1; no action taken.");
                    downloadConnectionId = connectionId;
                    callOptions = { expectedConnectionId: connectionId };
                }
                let result;
                try {
                    result = await bridge.call("click", {
                        tabId: tab_id,
                        ref,
                        ...(richRequested ? { button, modifiers, delayMs: delay_ms } : {}),
                        ...(afterArgs ? { after: afterArgs } : {}),
                    }, callOptions);
                }
                catch (error) {
                    if (!after_download)
                        throw error;
                    // Any transport rejection after attempting the click may have
                    // occurred after dispatch. Preserve this uncertainty rather
                    // than encouraging replay, including on stream/host loss.
                    return { tabId: tab_id, ref, actionDispatched: true, primaryActionSucceeded: false, outcomeUncertain: true,
                        after: { kind: "download", ok: false, reason: "click_receipt_unavailable" },
                        next: "Inspect the exact tab and existing downloads; do not replay the click." };
                }
                if (after_download) {
                    if (result?.tabId !== tab_id || result?.ref !== ref || !(Number(result?.clickVersion) >= 2) ||
                        !(Number(result?.actionabilityVersion) >= 7) || typeof result?.actionDispatched !== "boolean" ||
                        typeof result?.primaryActionSucceeded !== "boolean" || typeof result?.outcomeUncertain !== "boolean")
                        return { tabId: tab_id, ref, actionDispatched: true, primaryActionSucceeded: false, outcomeUncertain: true,
                            after: { kind: "download", ok: false, reason: "click_receipt_unverified" },
                            next: "Inspect the exact tab and existing downloads; do not replay the click." };
                    return result;
                }
                requireFeatureVersion(result, "actionabilityVersion", 7, "Phase-aware click stale recovery için Equinox Browser actionability v7 desteği gerekiyor.");
                if (richRequested) {
                    requireFeatureVersion(result, "clickVersion", 2, "Gelişmiş click button/modifier/delay semantiği için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                }
                if (afterArgs) {
                    result = verifyCompoundAfter(result, afterArgs, tab_id);
                }
                return result;
            });
            if (after_download && downloadConnectionId && downloadName && resultOutsideLock?.primaryActionSucceeded === true) {
                return jsonText(await followClickDownload(resultOutsideLock, downloadName, after_download.timeout_ms ?? 30_000, downloadConnectionId));
            }
            if (after_download && !resultOutsideLock?.after)
                return jsonText({ ...resultOutsideLock, after: { kind: "download", ok: false, reason: "primary_click_not_verified" } });
            return jsonText(resultOutsideLock);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_tap", {
        description: "Son Equinox Browser snapshot'ındaki semantic @ref'e gerçek CDP touch tap gönderir. Hedef görünür/actionable olmalı; ham koordinat kabul etmez ve stale ref'lerde fail-closed kalır.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser dokun",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ ref, tab_id }) => {
        try {
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("touchGesture", 1, "Touch tap için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const result = await bridge.call("tap", { tabId: tab_id, ref });
                requireFeatureVersion(result, "touchGestureVersion", 1, "Touch tap için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_swipe", {
        description: "Viewport merkezinden veya isteğe bağlı semantic @ref merkezinden gerçek bounded touch swipe gönderir. Yalnız yön ve mesafe kabul eder; ham x/y koordinat kaçış yüzeyi yoktur. direction parmağın hareket yönüdür.",
        inputSchema: {
            direction: z.enum(["up", "down", "left", "right"]),
            distance_px: z.number().int().min(40).max(1_200).default(400),
            ref: z.string().regex(/^@e\d+$/).optional(),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser kaydır",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ direction, distance_px = 400, ref, tab_id }) => {
        try {
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("touchGesture", 1, "Touch swipe için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const result = await bridge.call("swipe", {
                    tabId: tab_id,
                    direction,
                    distance: distance_px,
                    ...(ref ? { ref } : {}),
                });
                requireFeatureVersion(result, "touchGestureVersion", 1, "Touch swipe için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_double_click", {
        description: "Son Equinox Browser snapshot'ındaki @eN referansına gerçek iki tıklık Chrome mouse dizisi gönderir. Tek tıkla ayrı davranan grid, editör, canvas ve dosya benzeri arayüzlerde gerçek double-click semantiği sağlar. İsteğe bağlı bounded after alanı click ile aynı wait/snapshot zincirini destekler.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/).describe("Snapshot referansı; örneğin @e3"),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser çift tıkla",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ ref, after, tab_id }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            return await withMutationLocks(["browser:user"], async () => {
                if (afterArgs) {
                    await requireCapabilityVersion("compoundAction", compoundAfterVersion(afterArgs), "Compound after requires Browser compoundAction v4; text requires v5. No action taken.");
                }
                let result = await bridge.call("double_click", {
                    tabId: tab_id,
                    ref,
                    ...(afterArgs ? { after: afterArgs } : {}),
                }, await compoundCallOptions(afterArgs));
                const version = Number(result?.doubleClickVersion);
                if (!Number.isFinite(version) || version < 1) {
                    throw new Error("Double click için Equinox Browser uzantısının güncel sürümü gerekiyor. Uzantı güncellendikten sonra tekrar deneyin.");
                }
                if (afterArgs) {
                    result = verifyCompoundAfter(result, afterArgs, tab_id);
                }
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_drag", {
        description: "Aynı güncel snapshot'taki source_ref öğesinden target_ref öğesine bounded semantic drag uygular. pointer modu gerçek mouse press/move/release dizisiyle Kanban, slider ve canvas gibi arayüzleri; html5 modu Chrome'un intercept ettiği gerçek DragData payload'ını dragEnter/dragOver/drop ile taşıyarak HTML5 dropzone'ları hedefler. Koordinat, cross-frame/OOPIF veya stale-ref fallback yapmaz.",
        inputSchema: {
            source_ref: z.string().regex(/^@e\d+$/).describe("Sürüklemenin başlayacağı güncel snapshot ref'i"),
            target_ref: z.string().regex(/^@e\d+$/).describe("Sürüklemenin biteceği güncel snapshot ref'i"),
            mode: z.enum(["pointer", "html5"]).default("pointer")
                .describe("pointer=mouse drag; html5=Chrome DragData interception + native drag/drop events"),
            steps: z.number().int().min(2).max(32).default(8)
                .describe("Kaynak ile hedef arasında gönderilecek bounded mouse move adımı"),
            duration_ms: z.number().int().min(100).max(2_000).default(350)
                .describe("Drag başlangıcındaki mouse hareketinin yaklaşık toplam süresi"),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser sürükle",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ source_ref, target_ref, mode = "pointer", steps = 8, duration_ms = 350, after, tab_id }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion(mode === "html5" ? "html5Drag" : "pointerDrag", 1, mode === "html5"
                    ? "Semantic HTML5 drag/drop için Equinox Browser uzantısının güncel sürümü gerekiyor."
                    : "Semantic pointer drag için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                if (afterArgs) {
                    await requireCapabilityVersion("compoundAction", compoundAfterVersion(afterArgs), "Compound after requires Browser compoundAction v4; text requires v5. No action taken.");
                }
                let result = await bridge.call("drag", {
                    tabId: tab_id,
                    sourceRef: source_ref,
                    targetRef: target_ref,
                    mode,
                    steps,
                    durationMs: duration_ms,
                    ...(afterArgs ? { after: afterArgs } : {}),
                }, await compoundCallOptions(afterArgs));
                if (mode === "html5") {
                    requireFeatureVersion(result, "html5DragVersion", 1, "Semantic HTML5 drag/drop için Equinox Browser uzantısının güncel sürümü gerekiyor. Uzantı güncellendikten sonra tekrar deneyin.");
                }
                else {
                    requireFeatureVersion(result, "pointerDragVersion", 1, "Semantic pointer drag için Equinox Browser uzantısının güncel sürümü gerekiyor. Uzantı güncellendikten sonra tekrar deneyin.");
                }
                if (afterArgs) {
                    result = verifyCompoundAfter(result, afterArgs, tab_id);
                }
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_hover", {
        description: "Advanced interaction: son snapshot'taki @eN referansının üzerine Chrome Input domainiyle mouse taşır; standalone mode supports bounded stale revalidation. Use after:{snapshot:\"delta\"} or after:{snapshot:\"full\",wait_for:\"semantic_ready\"} with exact tab_id to observe the revealed menu without another call. Compound mode requires the current exact ref, never semantically rebinds a stale ref.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/).describe("Snapshot referansı"),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser hover", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ ref, tab_id, after }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            const queued = afterArgs ? captureViewAdmission("hover", tab_id, ref) : undefined;
            return await withMutationLocks(["browser:user"], async () => {
                if (afterArgs)
                    return jsonText(await invokeViewAfter("hover", { tabId: tab_id, ref }, afterArgs, queued));
                await requireCapabilityVersion("actionability", 7, "Bounded stale-revalidation hover için Equinox Browser actionability v7 desteği gerekiyor.");
                const result = await bridge.call("hover", { tabId: tab_id, ref });
                requireFeatureVersion(result, "actionabilityVersion", 7, "Bounded stale-revalidation hover için Equinox Browser actionability v7 desteği gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_scroll_into_view", {
        description: "Advanced interaction/diagnostics: güncel snapshot @ref'ini semantic olarak viewport içine getirir ve gerçek hit-test ile etkileşilebilir bir nokta doğrular. Normal click/check bunu gerektiğinde kendi actionability hattında yapar; koordinat fallback yapmaz. Optional after returns a same-document observation using exact tab_id/current ref; no stale rebinding.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser görünür alana getir", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ ref, tab_id, after }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            const queued = afterArgs ? captureViewAdmission("scroll_into_view", tab_id, ref) : undefined;
            return await withMutationLocks(["browser:user"], async () => {
                if (afterArgs)
                    return jsonText(await invokeViewAfter("scroll_into_view", { tabId: tab_id, ref }, afterArgs, queued));
                await requireCapabilityVersion("actionability", 7, "Bounded stale-revalidation scroll_into_view için Equinox Browser actionability v7 desteği gerekiyor.");
                const result = await bridge.call("scroll_into_view", { tabId: tab_id, ref });
                requireFeatureVersion(result, "actionabilityVersion", 7, "Bounded stale-revalidation scroll_into_view için Equinox Browser actionability v7 desteği gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_ref_info", {
        description: "Güncel semantic @ref için bounded canlı actionability/state metadata döndürür: exists/visible/enabled yanında click ile aynı hit-test'ten clickable/clickPoint/actionabilityReason, role/name, frame/session, box ve uygun kontrollerde state/value. ARIA toggle kontrollerinde pressed state dahil edilir. Generic DOM dump değildir.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser ref bilgisi", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ ref, tab_id }) => {
        try {
            const result = await bridge.call("ref_info", { tabId: tab_id, ref });
            requireFeatureVersion(result, "actionabilityVersion", 5, "Semantic ref_info hit-test/state uyumu için Equinox Browser uzantısının actionability v5 desteği gerekiyor.");
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_scroll", {
        description: "Web sekmesini Chrome Input mouseWheel ile kaydırır. İsteğe bağlı @ref verilirse kaydırma o öğe üzerinde yapılır. Use after:{snapshot:\"full\",scope:\"viewport\"} or matching delta with exact tab_id to inspect newly visible content without another call.",
        inputSchema: {
            direction: z.enum(["up", "down", "left", "right"]).default("down"),
            pixels: z.number().int().positive().max(20_000).default(600),
            ref: z.string().regex(/^@e\d+$/).optional(),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser kaydır", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ direction, pixels, ref, tab_id, after }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            const queued = afterArgs ? captureViewAdmission("scroll", tab_id, ref) : undefined;
            return await withMutationLocks(["browser:user"], async () => jsonText(await invokeViewAfter("scroll", { tabId: tab_id, direction, pixels, ref }, afterArgs, queued)));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_select", {
        description: "Select a native select/combobox using {ref,option:\"visible label or option value\",tab_id}; option is the field name (not label).",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/),
            option: z.string().min(1).max(10_000).describe("Option value or exact visible label; use this option field, not label"),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser seçenek seç", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    }, async ({ ref, option, after, tab_id }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            return await withMutationLocks(["browser:user"], async () => {
                if (afterArgs) {
                    await requireCapabilityVersion("compoundAction", compoundAfterVersion(afterArgs), "Compound after requires Browser compoundAction v4; text requires v5. No action taken.");
                }
                let result = await bridge.call("select", {
                    tabId: tab_id,
                    ref,
                    option,
                    ...(afterArgs ? { after: afterArgs } : {}),
                }, await compoundCallOptions(afterArgs));
                if (afterArgs) {
                    result = verifyCompoundAfter(result, afterArgs, tab_id);
                }
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_check", {
        description: "Checkbox/switch/radio benzeri son snapshot @ref'ini istenen checked durumuna getirir.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/),
            checked: z.boolean().default(true),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser işaretle", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    }, async ({ ref, checked, after, tab_id }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("actionability", 7, "Phase-aware detached-node recovery için Equinox Browser actionability v7 desteği gerekiyor.");
                if (afterArgs) {
                    await requireCapabilityVersion("compoundAction", compoundAfterVersion(afterArgs), "Compound after requires Browser compoundAction v4; text requires v5. No action taken.");
                }
                let result = await bridge.call("check", {
                    tabId: tab_id,
                    ref,
                    checked,
                    ...(afterArgs ? { after: afterArgs } : {}),
                }, await compoundCallOptions(afterArgs));
                requireFeatureVersion(result, "actionabilityVersion", 7, "Phase-aware detached-node recovery için Equinox Browser actionability v7 desteği gerekiyor.");
                if (afterArgs) {
                    result = verifyCompoundAfter(result, afterArgs, tab_id);
                }
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_range_set", {
        description: "Core semantic range action: native input[type=range] veya güvenli ARIA slider @ref'ini absolute value ya da 0..1 percent ile ayarlar. Raw x/y kabul etmez; min/max doğrular, custom slider'da yalnız semantic range + box mapping güvenliyse pointer fallback kullanır ve final değeri doğrulamadan başarı saymaz.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/).describe("Snapshot'taki range/slider ref'i"),
            value: z.number().finite().optional().describe("Min/max aralığındaki absolute hedef değer; percent ile birlikte verilemez"),
            percent: z.number().min(0).max(1).optional().describe("0=min, 1=max olacak şekilde normalize hedef; value ile birlikte verilemez"),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser range ayarla", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    }, async ({ ref, value, percent, after, tab_id }) => {
        try {
            if ((value == null) === (percent == null))
                throw new Error("range_set için value veya percent alanlarından tam biri verilmelidir.");
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("rangeSet", 2, "Semantic range_set için Equinox Browser rangeSet v2 desteği gerekiyor.");
                await requireCapabilityVersion("actionability", 7, "Semantic range_set stale recovery için Equinox Browser actionability v7 desteği gerekiyor.");
                if (afterArgs)
                    await requireCapabilityVersion("compoundAction", compoundAfterVersion(afterArgs), "Compound after requires Browser compoundAction v4; text requires v5. No action taken.");
                let result = await bridge.call("range_set", {
                    tabId: tab_id,
                    ref,
                    ...(value != null ? { value } : { percent }),
                    ...(afterArgs ? { after: afterArgs } : {}),
                }, await compoundCallOptions(afterArgs));
                requireFeatureVersion(result, "rangeVersion", 2, "Semantic range_set için Equinox Browser rangeSet v2 desteği gerekiyor.");
                requireFeatureVersion(result, "actionabilityVersion", 7, "Semantic range_set stale recovery için Equinox Browser actionability v7 desteği gerekiyor.");
                if (afterArgs)
                    result = verifyCompoundAfter(result, afterArgs, tab_id);
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_wait", {
        description: "Sekmede tek bir bounded koşulu bekler: süre, body metni, URL, canlı snapshot ref durumu, filtrelenmiş network response, DOM kararlılığı, ilgili ağ trafiğinin sakinleşmesi, AX/snapshot semantic readiness veya bilinen snapshot'tan sonra sayfa değişimi. Stale ref'ler navigasyon sonrası fail-closed kalır.",
        inputSchema: {
            milliseconds: z.number().int().min(0).max(60_000).optional(),
            text: z.string().min(1).max(10_000).optional(),
            url_contains: z.string().min(1).max(4_000).optional(),
            ref_visible: z.string().regex(/^@e\d+$/).optional(),
            ref_hidden: z.string().regex(/^@e\d+$/).optional(),
            ref_exists: z.string().regex(/^@e\d+$/).optional(),
            ref_enabled: z.string().regex(/^@e\d+$/).optional(),
            network_response: z.object({
                url_contains: z.string().min(1).max(4_000).optional(),
                method: z.string().regex(/^[A-Za-z]{1,16}$/).optional(),
                status: z.number().int().min(100).max(599).optional(),
                resource_type: z.enum(["document", "stylesheet", "image", "media", "font", "script", "texttrack", "xhr", "fetch", "prefetch", "eventsource", "websocket", "manifest", "signedexchange", "ping", "cspviolationreport", "preflight", "fedcm", "other"]).optional(),
            }).optional().describe("Bir sonraki eşleşen response metadata eventini bekler; body/header/cookie döndürmez."),
            network_idle: z.literal(true).optional()
                .describe("İlgili kısa ömürlü ağ istekleri quiet_ms boyunca yoksa tamamlanır; WebSocket/EventSource/Media beklemeyi sonsuza dek açık tutmaz."),
            dom_stable: z.literal(true).optional()
                .describe("Anlamlı DOM mutation sayacı quiet_ms boyunca değişmezse tamamlanır."),
            semantic_ready: z.object({
                query: z.string().min(1).max(1_000).optional(),
                roles: z.array(z.string().min(1).max(80)).max(16).optional(),
                min_nodes: z.number().int().min(1).max(250).default(1),
            }).optional().describe("AX/snapshot semantiği quiet_ms boyunca stabil ve hedef query/role/min_nodes koşulunu karşılıyorsa tamamlanır."),
            snapshot_changed: z.string().min(1).max(240).optional()
                .describe("Daha önce bu sekmeden alınmış bounded snapshot id; document generation, URL veya anlamlı DOM mutation değişince tamamlanır."),
            quiet_ms: z.number().int().min(100).max(5_000).default(500)
                .describe("dom_stable, network_idle ve semantic_ready için sessizlik penceresi"),
            snapshot: z.literal("full").optional().describe("For literal text (wait v4) or semantic_ready (wait v5) + exact tab_id: return a fresh same-document snapshot after the match."),
            sensitive_text: z.enum(["allow", "redact"]).optional().describe("Privacy projection for wait.snapshot; defaults to redact."),
            timeout_ms: z.number().int().min(100).max(60_000).default(10_000),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser bekle", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ milliseconds, text, url_contains, ref_visible, ref_hidden, ref_exists, ref_enabled, network_response, network_idle, dom_stable, semantic_ready, snapshot_changed, quiet_ms = 500, timeout_ms = 10_000, tab_id, snapshot, sensitive_text, }) => {
        try {
            const conditionCount = [
                milliseconds != null,
                Boolean(text),
                Boolean(url_contains),
                Boolean(ref_visible),
                Boolean(ref_hidden),
                Boolean(ref_exists),
                Boolean(ref_enabled),
                Boolean(network_response),
                network_idle === true,
                dom_stable === true,
                Boolean(semantic_ready),
                Boolean(snapshot_changed),
            ].filter(Boolean).length;
            if (conditionCount !== 1) {
                throw new Error("milliseconds, text, url_contains, ref_visible, ref_hidden, ref_exists, ref_enabled, network_response, network_idle, dom_stable, semantic_ready veya snapshot_changed alanlarından tam olarak biri verilmelidir.");
            }
            if (!snapshot && sensitive_text != null)
                throw new Error("wait.sensitive_text requires snapshot=full.");
            if (snapshot && ((!semantic_ready && (typeof text !== "string" || !text.trim() || text.length > 1_000)) || !Number.isSafeInteger(tab_id) || tab_id < 1))
                throw new Error("wait.snapshot=full requires literal text (max 1000 chars) or semantic_ready and exact tab_id.");
            const pinned = snapshot ? await navigationCallOptions({ waitFor: text ? "text" : "semantic_ready" }) : {};
            if (snapshot && semantic_ready) {
                const context = browserContextStorage.getStore() ?? "agent";
                requireFeatureVersion(rawBridge.snapshot().contexts?.[context]?.extension?.capabilityVersions, "wait", 5, "Document-scoped semantic wait requires Browser wait v5.");
            }
            const smartRequested = Boolean(ref_visible || ref_hidden || ref_exists || ref_enabled || network_response || network_idle || dom_stable || semantic_ready || snapshot_changed);
            if (network_response)
                await requireCapabilityVersion("observation", 2, "Network response wait için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            if (semantic_ready)
                await requireCapabilityVersion("wait", 3, "Semantic ready wait için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            const waitArgs = {
                tabId: tab_id,
                milliseconds,
                text,
                urlContains: url_contains,
                timeoutMs: timeout_ms,
                ...(snapshot ? (text ? { textDocument: true } : { semanticDocument: true }) : {}),
                ...(ref_visible ? { refVisible: ref_visible } : {}),
                ...(ref_hidden ? { refHidden: ref_hidden } : {}),
                ...(ref_exists ? { refExists: ref_exists } : {}),
                ...(ref_enabled ? { refEnabled: ref_enabled } : {}),
                ...(network_response ? { networkResponse: {
                        ...(network_response.url_contains ? { urlContains: network_response.url_contains } : {}),
                        ...(network_response.method ? { method: network_response.method } : {}),
                        ...(network_response.status != null ? { status: network_response.status } : {}),
                        ...(network_response.resource_type ? { resourceType: network_response.resource_type } : {}),
                    } } : {}),
                ...(network_idle === true ? { networkIdle: true, quietMs: quiet_ms } : {}),
                ...(dom_stable === true ? { domStable: true, quietMs: quiet_ms } : {}),
                ...(semantic_ready ? { semanticReady: {
                        ...(semantic_ready.query ? { query: semantic_ready.query } : {}),
                        ...(semantic_ready.roles?.length ? { roles: semantic_ready.roles } : {}),
                        minNodes: semantic_ready.min_nodes ?? 1,
                    }, quietMs: quiet_ms } : {}),
                ...(snapshot_changed ? { snapshotChanged: snapshot_changed } : {}),
            };
            const result = await bridge.call("wait", waitArgs, { ...pinned, timeoutMs: Math.min(65_000, Math.max(timeout_ms, milliseconds ?? 0) + 5_000) });
            const waitVersion = Number(result?.waitVersion);
            if (smartRequested && (!Number.isFinite(waitVersion) || waitVersion < 2)) {
                throw new Error("Bu Smart Wait koşulu için Equinox Browser uzantısının güncel sürümü gerekiyor. Uzantı güncellendikten sonra tekrar deneyin.");
            }
            if (network_response) {
                requireFeatureVersion(result, "observationVersion", 2, "Network response wait için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            }
            if (semantic_ready) {
                requireFeatureVersion(result, "waitVersion", 3, "Semantic ready wait için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            }
            if (snapshot) {
                requireFeatureVersion(result, "waitVersion", text ? 4 : 5, "Document-scoped text/semantic wait requires a current Browser worker.");
                if (result?.tabId !== tab_id || result?.matched !== (text ? "text" : "semantic_ready") || result?.sameDocument !== true ||
                    !Number.isSafeInteger(result?.documentGeneration) || result.documentGeneration < 1)
                    throw new Error("Exact document match unavailable.");
                try {
                    const fresh = await captureSnapshot({ tabId: tab_id, output: "compact", includeReadable: true, sensitiveText: sensitive_text ?? "redact" }, false, 250, pinned);
                    assertBrowserAccess();
                    const context = browserContextStorage.getStore() ?? "agent";
                    if (rawBridge.settingsConnectionId?.(context) !== pinned.expectedConnectionId ||
                        fresh?.tab?.id !== tab_id || fresh?.restricted || fresh?.snapshot?.documentGeneration !== result.documentGeneration)
                        throw new Error("Exact tab, document or Browser connection changed after match.");
                    return jsonText({ ...result, after: { ok: true, snapshot: projectSnapshotToolOutput(fresh, "compact") } });
                }
                catch (error) {
                    return jsonText({ ...result, after: { ok: false, failedStage: "snapshot", error: error instanceof Error ? error.message : String(error) } });
                }
            }
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_fill", {
        description: "Son snapshot'taki textbox/searchbox benzeri @eN referansını doldurur ve input/change olaylarını dispatch eder.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/).describe("Snapshot referansı"),
            value: z.string().max(100_000).describe("Yazılacak değer"),
            submit: z.enum(["Enter"]).optional().describe("Doldurma ile aynı focused session içinde atomik Enter submit"),
            value_output: z.enum(["compact", "full"]).default("compact").describe("Long editable values are summarized in compact receipts; full restores the original returned value. The browser input is unchanged."),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser alan doldur",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ ref, value, submit, value_output = "compact", after, tab_id }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            return await withMutationLocks(["browser:user"], async () => {
                if (submit) {
                    await requireCapabilityVersion("input", 3, "Atomik fill+submit için Equinox Browser uzantısının input v3 desteği gerekiyor.");
                }
                if (afterArgs) {
                    await requireCapabilityVersion("compoundAction", compoundAfterVersion(afterArgs), "Compound after requires Browser compoundAction v4; text requires v5. No action taken.");
                }
                let result = await bridge.call("fill", {
                    tabId: tab_id,
                    ref,
                    value,
                    ...(submit ? { submit } : {}),
                    ...(afterArgs ? { after: afterArgs } : {}),
                }, await compoundCallOptions(afterArgs));
                if (afterArgs) {
                    result = verifyCompoundAfter(result, afterArgs, tab_id);
                }
                return jsonText(compactEditableReceipt(result, value_output, value));
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_form_fill", {
        description: "Prepare 1–10 already observed form fields on one exact current snapshot: fill, select (option value/label) or native checkbox/radio check. No submit/click/key/JS. Verify the final snapshot; stop on target changes or uncertain outcomes, never replay the batch. Requires Equinox Browser formFill v2 (per-field Local admission).",
        inputSchema: {
            tab_id: z.number().int().positive().describe("Exact observed tab ID"),
            snapshot_id: z.string().min(1).max(240).describe("Current snapshot.id (do not use an older snapshot)"),
            document_generation: z.number().int().positive().describe("Current snapshot.documentGeneration"),
            steps: z.array(z.discriminatedUnion("action", [
                z.object({ action: z.literal("fill"), ref: z.string().regex(/^@e\d+$/), value: z.string().max(100_000) }).strict(),
                z.object({ action: z.literal("select"), ref: z.string().regex(/^@e\d+$/), option: z.string().min(1).max(10_000) }).strict(),
                z.object({ action: z.literal("check"), ref: z.string().regex(/^@e\d+$/), checked: z.boolean() }).strict(),
            ])).min(1).max(10).describe("Distinct exact refs in the same current snapshot; total input ≤100,000 characters"),
        },
        annotations: { title: "Equinox Browser form fill", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    }, async ({ tab_id, snapshot_id, document_generation, steps }) => {
        try {
            if (new Set(steps.map((step) => step.ref)).size !== steps.length ||
                steps.reduce((sum, step) => sum + (step.value?.length ?? step.option?.length ?? 0), 0) > 100_000) {
                throw new Error("form_fill requires distinct observed refs and at most 100,000 total input characters; no action taken.");
            }
            return await withMutationLocks(["browser:user"], async () => {
                const context = browserContextStorage.getStore() ?? "agent";
                await ensureBrowserContextReady(context);
                const connectionId = rawBridge.settingsConnectionId?.(context);
                const extension = rawBridge.snapshot().contexts?.[context]?.extension;
                if (typeof connectionId !== "string" || !connectionId)
                    throw new Error("form_fill requires a verified live Browser connection; no action taken.");
                requireFeatureVersion(extension?.capabilityVersions, "formFill", 2, "form_fill requires Equinox Browser formFill v2 (per-field Local admission). No action taken. Use individual fill/select/check with current refs until the extension updates.");
                if (!formAdmission)
                    throw new Error("Form step admission is unavailable; no action taken.");
                const admission = formAdmission.begin({ context, connectionId, tabId: tab_id, snapshotId: snapshot_id,
                    documentGeneration: document_generation, stepCount: steps.length });
                try {
                    const result = await bridge.call("form_fill", {
                        tabId: tab_id, snapshotId: snapshot_id, documentGeneration: document_generation, steps, admissionToken: admission.token,
                    }, { expectedConnectionId: connectionId, timeoutMs: 60_000 });
                    requireFeatureVersion(result, "formFillVersion", 2, "Unexpected form_fill receipt version.");
                    if (result?.tabId !== tab_id || result?.sourceSnapshotId !== snapshot_id || result?.sourceDocumentGeneration !== document_generation ||
                        result?.requested !== steps.length || !Array.isArray(result?.steps) || result.steps.length !== steps.length ||
                        (result.after?.snapshot && result.after.snapshot?.tab?.id !== tab_id))
                        throw new Error("Invalid exact-tab form_fill receipt.");
                    return jsonText(result);
                }
                catch {
                    // Transport or malformed receipt cannot establish whether any
                    // steps were dispatched. Never retry as a batch or switch contexts.
                    return jsonText({ tabId: tab_id, sourceSnapshotId: snapshot_id, sourceDocumentGeneration: document_generation,
                        requested: steps.length, actionDispatched: true, primaryActionSucceeded: false, outcomeUncertain: true,
                        next: "The form batch receipt is unavailable. Inspect the exact tab and each field; do not replay the whole batch." });
                }
                finally {
                    admission.revoke();
                }
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_press", {
        description: "Aktif veya seçilen web sekmesine Chrome Input domainiyle klavye tuşu/chord gönderir; ör. Enter, Escape, cmd+a, shift+Tab. İsteğe bağlı semantic ref verilirse önce o öğeyi scroll/hit-test/focus ile doğrular ve aynı frame/OOPIF session'ına tuşu yollar.",
        inputSchema: {
            key: z.string().min(1).max(80).describe("Tuş veya chord; ör. Enter, cmd+a"),
            ref: z.string().regex(/^@e\d+$/).optional(),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser tuş gönder",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ key, ref, after, tab_id }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            return await withMutationLocks(["browser:user"], async () => {
                if (ref) {
                    await requireCapabilityVersion("input", 1, "Ref-targeted keyboard input için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                    await requireCapabilityVersion("actionability", 7, "Ref-targeted keyboard stale recovery için Equinox Browser actionability v7 desteği gerekiyor.");
                }
                if (afterArgs) {
                    await requireCapabilityVersion("compoundAction", compoundAfterVersion(afterArgs), "Compound after requires Browser compoundAction v4; text requires v5. No action taken.");
                }
                let result = await bridge.call("press", {
                    tabId: tab_id,
                    key,
                    ...(ref ? { ref } : {}),
                    ...(afterArgs ? { after: afterArgs } : {}),
                }, await compoundCallOptions(afterArgs));
                if (ref) {
                    requireFeatureVersion(result, "inputVersion", 1, "Ref-targeted keyboard input için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                }
                if (afterArgs) {
                    result = verifyCompoundAfter(result, afterArgs, tab_id);
                }
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_type_text", {
        description: "Güncel editable semantic @ref'e gerçek sequential Chrome key event'leriyle metin yazar; emoji/IME/karmaşık veya büyük metinde aynı focused frame session'ında Input.insertText kullanır. Mevcut içeriği temizlemez; replace için fill kullanın.",
        inputSchema: {
            ref: z.string().regex(/^@e\d+$/),
            text: z.string().max(100_000),
            delay_ms: z.number().int().min(0).max(200).default(0)
                .describe("Sequential key event'ler arasındaki bounded gecikme"),
            submit: z.enum(["Enter"]).optional().describe("Yazma ile aynı focused session içinde atomik Enter submit"),
            value_output: z.enum(["compact", "full"]).default("compact").describe("Long editable values are summarized in compact receipts; full restores the original returned value. The browser input is unchanged."),
            after: boundedAfterSchema(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser metin yaz", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    }, async ({ ref, text, delay_ms = 0, submit, value_output = "compact", after, tab_id }) => {
        try {
            const afterArgs = mapBoundedAfter(after, tab_id, true);
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("input", submit ? 3 : 1, submit
                    ? "Atomik type_text+submit için Equinox Browser uzantısının input v3 desteği gerekiyor."
                    : "Gerçek type_text input için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                if (afterArgs) {
                    await requireCapabilityVersion("compoundAction", compoundAfterVersion(afterArgs), "Compound after requires Browser compoundAction v4; text requires v5. No action taken.");
                }
                let result = await bridge.call("type_text", {
                    tabId: tab_id,
                    ref,
                    text,
                    delayMs: delay_ms,
                    ...(submit ? { submit } : {}),
                    ...(afterArgs ? { after: afterArgs } : {}),
                }, await compoundCallOptions(afterArgs));
                requireFeatureVersion(result, "inputVersion", 1, "Gerçek type_text input için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                if (afterArgs) {
                    result = verifyCompoundAfter(result, afterArgs, tab_id);
                }
                return jsonText(compactEditableReceipt(result, value_output));
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerRawTool("equinox_browser_eval", {
        description: "Development/diagnostics escape hatch: seçilen web sekmesinde JavaScript ifadesini Runtime.evaluate ile çalıştırır. Normal otomasyonda semantic snapshot/ref araçları tercih edilmelidir; Chrome internal sayfalarında çalışmaz.",
        inputSchema: {
            expression: z.string().min(1).max(200_000).describe("Çalıştırılacak JavaScript ifadesi"),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser JavaScript değerlendir",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ expression, tab_id }) => {
        try {
            return jsonText(await bridge.call("eval", { tabId: tab_id, expression }));
        }
        catch (error) {
            return errorResult(error);
        }
    });
    registerTextTool("equinox_browser_observe_start", {
        description: "Seçilen web sekmesinde console, network ve JavaScript dialog eventlerini yakalamak için cursor destekli kalıcı bounded observation session başlatır.",
        inputSchema: { tab_id: optionalTabId() },
        annotations: { title: "Equinox Browser gözlemi başlat", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    }, async ({ tab_id }) => {
        try {
            await requireCapabilityVersion("observation", 2, "Observation v2 için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            const result = await bridge.call("observe.start", { tabId: tab_id });
            requireFeatureVersion(result, "observationVersion", 2, "Observation v2 için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_observe_stop", {
        description: "Seçilen sekmenin observation session'ını ve debugger attachment'ını kapatır; Chrome açık kalır.",
        inputSchema: { tab_id: optionalTabId() },
        annotations: { title: "Equinox Browser gözlemi durdur", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async ({ tab_id }) => {
        try {
            return jsonText(await bridge.call("observe.stop", { tabId: tab_id }));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_console", {
        description: "Aktif observation session'daki bounded console/exception eventlerini stable cursor ve isteğe bağlı level/query filtreleriyle okur.",
        inputSchema: {
            limit: z.number().int().min(1).max(500).default(100),
            clear: z.boolean().default(false),
            after_cursor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
            level: z.enum(["log", "debug", "info", "error", "warning", "dir", "dirxml", "table", "trace", "clear", "startgroup", "startgroupcollapsed", "endgroup", "assert", "profile", "profileend", "count", "timeend"]).optional(),
            query: z.string().min(1).max(1_000).optional(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser console", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ limit, clear, after_cursor, level, query, tab_id }) => {
        try {
            if (clear && after_cursor != null)
                throw new Error("clear ile after_cursor birlikte kullanılamaz; cursor ilerletmeyi kullanın.");
            await requireCapabilityVersion("observation", 2, "Console observation v2 için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            const result = await bridge.call("console.read", {
                tabId: tab_id,
                limit,
                clear,
                ...(after_cursor != null ? { afterCursor: after_cursor } : {}),
                ...(level ? { level } : {}),
                ...(query ? { query } : {}),
            });
            requireFeatureVersion(result, "observationVersion", 2, "Console observation v2 için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_network", {
        description: "Aktif observation session'daki bounded request/response/failure eventlerini stable cursor ve URL/method/status/resource-type filtreleriyle, body/header taşımadan okur; hassas query parametreleri redakte edilir.",
        inputSchema: {
            limit: z.number().int().min(1).max(500).default(100),
            clear: z.boolean().default(false),
            after_cursor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
            url_contains: z.string().min(1).max(4_000).optional(),
            method: z.string().regex(/^[A-Za-z]{1,16}$/).optional(),
            status: z.number().int().min(100).max(599).optional(),
            resource_type: z.enum(["document", "stylesheet", "image", "media", "font", "script", "texttrack", "xhr", "fetch", "prefetch", "eventsource", "websocket", "manifest", "signedexchange", "ping", "cspviolationreport", "preflight", "fedcm", "other"]).optional(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser network", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async ({ limit, clear, after_cursor, url_contains, method, status, resource_type, tab_id }) => {
        try {
            if (clear && after_cursor != null)
                throw new Error("clear ile after_cursor birlikte kullanılamaz; cursor ilerletmeyi kullanın.");
            await requireCapabilityVersion("observation", 2, "Network observation v2 için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            const result = await bridge.call("network.read", {
                tabId: tab_id,
                limit,
                clear,
                ...(after_cursor != null ? { afterCursor: after_cursor } : {}),
                ...(url_contains ? { urlContains: url_contains } : {}),
                ...(method ? { method } : {}),
                ...(status != null ? { status } : {}),
                ...(resource_type ? { resourceType: resource_type } : {}),
            });
            requireFeatureVersion(result, "observationVersion", 2, "Network observation v2 için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_bookmarks_list", {
        description: "Yalnız izole Agent Browser profilindeki tek bookmark klasörünün doğrudan çocuklarını bounded biçimde listeler. Root çağrısı klasörleri gösterir; bir klasörün içini görmek için dönen folder id ile tekrar çağır. Sonuçlar okunabilir bookmark path bilgisi taşır. Tüm tree'yi dökmez; target=user açıkça reddedilir.",
        inputSchema: {
            parent_id: z.string().min(1).max(128).default("0"),
            limit: z.number().int().min(1).max(100).default(50),
        },
        annotations: { title: "Agent Browser bookmark klasörü", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async ({ parent_id = "0", limit = 50 }) => {
        try {
            requireAgentBrowserContext("Bookmark listeleme");
            await requireCapabilityVersion("bookmarks", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            const result = await bridge.call("bookmarks.list", { parentId: parent_id, limit });
            requireFeatureVersion(result, "bookmarksVersion", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_bookmarks_search", {
        description: "Agent Browser bookmark ağacının tamamında bookmark/folder adı ve URL için bounded global arama yapar. Önceden kaydedilmiş veya tekrar ziyaret edilen bir site söz konusuysa web'de sıfırdan aramadan önce bunu kullan. Sonuçlar hangi klasörde olduklarını okunabilir path ile gösterir; en fazla 100 kayıttır ve hassas URL query değerleri redakte edilir.",
        inputSchema: {
            query: z.string().min(1).max(500),
            limit: z.number().int().min(1).max(100).default(50),
        },
        annotations: { title: "Agent Browser bookmark ara", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async ({ query, limit = 50 }) => {
        try {
            requireAgentBrowserContext("Bookmark arama");
            await requireCapabilityVersion("bookmarks", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            const result = await bridge.call("bookmarks.search", { query, limit });
            requireFeatureVersion(result, "bookmarksVersion", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
            return jsonText(result);
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_bookmark_add", {
        description: "Yalnız Agent Browser profilinde HTTP(S) bookmark oluşturur. Sık kullanılan veya sonraki görevlerde tekrar ziyaret edilmesi beklenen siteleri Agent Browser'ın kalıcı navigasyon hafızasına kaydetmek için kullan. Ham javascript/file URL kabul etmez; target=user fail-closed kalır.",
        inputSchema: {
            title: z.string().min(1).max(500),
            url: z.string().min(1).max(4_000),
            parent_id: z.string().min(1).max(128).optional(),
            index: z.number().int().min(0).max(100_000).optional(),
        },
        annotations: { title: "Agent Browser bookmark ekle", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, async ({ title, url, parent_id, index }) => {
        try {
            requireAgentBrowserContext("Bookmark ekleme");
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("bookmarks", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const result = await bridge.call("bookmarks.add", {
                    title,
                    url,
                    ...(parent_id ? { parentId: parent_id } : {}),
                    ...(index != null ? { index } : {}),
                });
                requireFeatureVersion(result, "bookmarksVersion", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_bookmark_folder_create", {
        description: "Yalnız Agent Browser profilinde bounded adlı bookmark klasörü oluşturur; target=user ürün API'sinde kapalıdır.",
        inputSchema: {
            title: z.string().min(1).max(500),
            parent_id: z.string().min(1).max(128).optional(),
            index: z.number().int().min(0).max(100_000).optional(),
        },
        annotations: { title: "Agent Browser bookmark klasörü oluştur", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, async ({ title, parent_id, index }) => {
        try {
            requireAgentBrowserContext("Bookmark klasörü oluşturma");
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("bookmarks", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const result = await bridge.call("bookmarks.folder_create", {
                    title,
                    ...(parent_id ? { parentId: parent_id } : {}),
                    ...(index != null ? { index } : {}),
                });
                requireFeatureVersion(result, "bookmarksVersion", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_bookmark_update_move", {
        description: "Yalnız Agent Browser profilindeki tek bookmark/folder'ı yeniden adlandırır, bookmark URL'sini HTTP(S) olarak günceller ve/veya başka bookmark klasörüne taşır. En az bir değişiklik zorunludur.",
        inputSchema: {
            id: z.string().min(1).max(128),
            title: z.string().max(500).optional(),
            url: z.string().min(1).max(4_000).optional(),
            parent_id: z.string().min(1).max(128).optional(),
            index: z.number().int().min(0).max(100_000).optional(),
        },
        annotations: { title: "Agent Browser bookmark güncelle/taşı", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    }, async ({ id, title, url, parent_id, index }) => {
        try {
            requireAgentBrowserContext("Bookmark güncelleme/taşıma");
            if (title == null && url == null && parent_id == null && index == null)
                throw new Error("En az bir bookmark değişikliği verilmelidir.");
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("bookmarks", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const result = await bridge.call("bookmarks.update_move", {
                    id,
                    ...(title != null ? { title } : {}),
                    ...(url != null ? { url } : {}),
                    ...(parent_id != null ? { parentId: parent_id } : {}),
                    ...(index != null ? { index } : {}),
                });
                requireFeatureVersion(result, "bookmarksVersion", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_bookmark_remove", {
        description: "Yalnız Agent Browser profilindeki tek bookmark veya klasörü kaldırır. Dolu klasör için recursive açıkça true verilmedikçe Chrome işlemi reddeder.",
        inputSchema: {
            id: z.string().min(1).max(128),
            recursive: z.boolean().default(false),
        },
        annotations: { title: "Agent Browser bookmark kaldır", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    }, async ({ id, recursive = false }) => {
        try {
            requireAgentBrowserContext("Bookmark silme");
            return await withMutationLocks(["browser:user"], async () => {
                await requireCapabilityVersion("bookmarks", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                const result = await bridge.call("bookmarks.remove", { id, recursive });
                requireFeatureVersion(result, "bookmarksVersion", 2, "Agent Browser bookmark yönetimi için Equinox Browser uzantısının güncel sürümü gerekiyor.");
                return jsonText(result);
            });
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_dialog", {
        description: "Seçilen web sekmesindeki JavaScript alert/confirm/prompt durumunu observation gerektirmeden okur veya açık dialogu accept/dismiss eder. Equinox Browser dialog açılışlarını debugger attach süresince first-class state olarak izler.",
        inputSchema: {
            action: z.enum(["status", "accept", "dismiss"]).default("status"),
            prompt_text: z.string().max(20_000).optional(),
            tab_id: optionalTabId(),
        },
        annotations: { title: "Equinox Browser dialog", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    }, async ({ action, prompt_text, tab_id }) => {
        try {
            return await withMutationLocks(["browser:user"], async () => jsonText(await bridge.call("dialog", { tabId: tab_id, action, promptText: prompt_text })));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_shutdown", {
        description: "Yalnız izole Agent Browser Chrome instance'ını güvenli biçimde kapatır. User Browser hedefi fail-closed reddedilir. Profil/veri silinmez; sonraki Agent Browser çağrısı lazy-start ile yeniden açabilir.",
        inputSchema: {},
        annotations: {
            title: "Equinox Agent Browser kapat",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async () => {
        try {
            assertBrowserAccess();
            requireAgentBrowserContext("Agent Browser shutdown");
            if (typeof shutdownAgentBrowser !== "function") {
                throw new Error("Agent Browser shutdown bu runtime'da kullanılamıyor.");
            }
            return await withMutationLocks(["browser:user"], async () => jsonText(await shutdownAgentBrowser()));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_close", {
        description: "Seçilen Chrome sekmesini kapatır. Chrome genelindeki gerçekten son sekmeyse Chrome'u kapatmak yerine aynı sekmeyi New Tab'a sıfırlar; başka Chrome sekmesi varken popup penceresinin tek sekmesi normal biçimde kapanır.",
        inputSchema: {
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser sekme kapat",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: false,
        },
    }, async ({ tab_id }) => {
        try {
            return await withMutationLocks(["browser:user"], async () => jsonText(await bridge.call("close", { tabId: tab_id })));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerRawTool("equinox_browser_upload_file", {
        description: "İzinli Equinox Local dosya kökünden normal dosyayı first-party Equinox Browser ile file input'a yükler. Ham mutlak yol kabul etmez.",
        inputSchema: {
            source_root: fileRootSchema.describe("Yüklenecek dosyanın izinli Equinox Local kökü"),
            path: z.string().min(1).max(300).describe("İzinli köke göre göreli dosya yolu"),
            ref: z.string().regex(/^@e\d+$/).optional().describe("Snapshot'taki file input @ref"),
            selector: z.string().min(1).max(300).optional().describe("Alternatif CSS file-input selector"),
            tab_id: optionalTabId(),
        },
        annotations: {
            title: "Equinox Browser güvenli dosya yükle",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async ({ source_root, path, ref, selector, tab_id }) => {
        try {
            if (!ref && !selector)
                throw new Error("ref veya selector zorunludur.");
            const source = await resolveUploadFile(source_root, path);
            return await withMutationLocks(["browser:user"], async () => jsonText(await bridge.call("upload", {
                tabId: tab_id,
                ref,
                selector,
                files: [source.absolutePath],
            })));
        }
        catch (error) {
            return errorResult(error);
        }
    });
    registerTextTool("equinox_browser_download_wait", {
        description: "Chrome'da page/user action ile başlamış tek bir download'ın tamamlanmasını bounded biçimde bekler; download_id bilinmiyorsa click sonucundaki downloadCreationSequenceBefore değeri since_sequence olarak verilerek sonraki download beklenebilir. Yalnız güvenli Downloads kökündeki normal dosyayı doğrulayıp ad, MIME, boyut ve SHA-256 döndürür. Absolute dosya yolu model çıktısına çıkarılmaz.",
        inputSchema: {
            download_id: z.number().int().nonnegative().optional().describe("equinox_browser_click downloadsStarted sonucundaki Chrome download kimliği"),
            since_sequence: z.number().int().nonnegative().optional().describe("Download ID kaçırıldıysa click.downloadCreationSequenceBefore değerinden sonraki ilk Chrome download'ını bekle"),
            timeout_ms: z.number().int().min(100).max(60_000).default(60_000),
        },
        annotations: {
            title: "Equinox Browser download doğrula",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
    }, async ({ download_id, since_sequence, timeout_ms }) => {
        try {
            const hasDownloadId = download_id != null;
            const hasSinceSequence = since_sequence != null;
            if (hasDownloadId === hasSinceSequence) {
                throw new Error("download_id veya since_sequence alanlarından tam biri verilmelidir.");
            }
            await requireCapabilityVersion("downloadLifecycle", 1, "Equinox Browser worker download lifecycle v1 desteklemiyor. Extension worker'ını reload edin.");
            const terminal = await bridge.call("downloads.wait", {
                ...(hasDownloadId ? { downloadId: download_id } : { sinceSequence: since_sequence }),
                timeoutMs: timeout_ms,
            }, { timeoutMs: Math.min(timeout_ms + 5_000, 65_000) });
            const download = terminal?.download;
            if (!download || (hasDownloadId && download.id !== download_id)) {
                throw new Error("Chrome download kaydı doğrulanamadı.");
            }
            if (!hasDownloadId && !(Number.isInteger(download.createdSequence) && download.createdSequence > since_sequence)) {
                throw new Error("Chrome download sequence kaydı doğrulanamadı.");
            }
            return jsonText(await verifiedDownload(download));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
    registerTextTool("equinox_browser_disconnect", {
        description: "Development/diagnostics: Equinox Browser'ın web sekmelerindeki debugger attachment'larını bilinçli olarak kapatır. Normal otomasyon adımı değildir; debugger conflict/lifecycle testi için kullanılır. Chrome ve extension açık kalır; Native Messaging köprüsünü sökmez.",
        inputSchema: {},
        annotations: {
            title: "Equinox Browser debugger bağlantılarını bırak",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async () => {
        try {
            return jsonText(await bridge.call("disconnect"));
        }
        catch (error) {
            return errorResult(error);
        }
    }, { projectAware: false });
}
