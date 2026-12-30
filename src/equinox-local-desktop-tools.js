import fs from "node:fs/promises";
import { AsyncLocalStorage } from "node:async_hooks";
import { constants as fileConstants } from "node:fs";
import { suggestCapabilityNames } from "./capability-discovery.js";
import { boundSemanticLines, projectWindowsSemanticText } from "./equinox-local-desktop-presentation.js";
import { activeAgentExecution } from "./agent-presentation.js";
import { inspectImageBuffer } from "./equinox-local-image-tools.js";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { hasUnsafeWindowsPathSegment, isSensitiveAgentName } from "./equinox-local-agent-path-policy.js";
import { createHash, randomUUID } from "node:crypto";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
const execFile = promisify(execFileCallback);
import { assertDesktopScreenshotRoot, DESKTOP_CAPTURE_MARKER, DESKTOP_CAPTURE_MARKER_CONTENT } from "./equinox-local-workspace-runtime.js";
function formatDesktopStatus(status) {
    if (status?.engine === "winapp") {
        return [
            `Microsoft winapp: ${status.version}`,
            `Binary: ${status.binary}`,
            `Windows desktop engine: ${status.active ? "AKTİF" : "pasif"}`,
            `Equinox Local allowlist: ${status.allowedToolCount} araç`,
            `Araçlar: ${status.allowedTools.join(", ")}`,
            status.compatibility?.warnings?.length ? `Not: ${status.compatibility.warnings.join(" | ")}` : null,
        ].filter(Boolean).join("\n\n");
    }
    return [
        `Peekaboo: ${status.version}`,
        `Binary: ${status.binary}`,
        `Peekaboo MCP köprüsü: ${status.active ? "AKTİF" : "pasif"}`,
        `Equinox Local allowlist: ${status.allowedToolCount} araç`,
        `Araçlar: ${status.allowedTools.join(", ")}`,
        status.compatibility
            ? `Uyumluluk: ${status.compatibility.ok ? "OK" : "HATA"} | minimum=${status.compatibility.minimumVersion.major}.${status.compatibility.minimumVersion.minor}.${status.compatibility.minimumVersion.patch}${status.compatibility.warnings.length > 0 ? ` | uyarı=${status.compatibility.warnings.join(" | ")}` : ""}`
            : `Uyumluluk: doğrulanamadı${status.error ? ` | ${status.error}` : ""}`,
        `MCP yeniden bağlantı: ${status.reconnectCount} | son=${status.lastReconnectAt ? new Date(status.lastReconnectAt).toISOString() : "yok"} | beklenmeyen kapanma=${status.unexpectedCloseCount} | son kapanma=${status.lastUnexpectedCloseAt ? new Date(status.lastUnexpectedCloseAt).toISOString() : "yok"}${status.lastTransportError ? ` | son transport hatası=${status.lastTransportError}` : ""}`,
        status.permissions
            ? `İzinler:\n${status.permissions}`
            : `İzin durumu alınamadı: ${status.error ?? "bilinmeyen hata"}`,
    ].filter(Boolean).join("\n\n");
}
const DESKTOP_BRIDGE_OPERATIONS = Object.freeze({
    status: Object.freeze({
        name: "status",
        title: "Desktop engine status",
        description: "Show the platform desktop engine version, compatibility and Equinox Local allowlist without performing UI actions.",
        readOnly: true,
        destructive: false,
        idempotent: true,
        openWorld: false,
        inputSchema: Object.freeze({ type: "object", properties: {}, additionalProperties: false }),
    }),
    refresh: Object.freeze({
        name: "refresh",
        title: "Refresh desktop tool catalog",
        description: "Reload the bounded platform desktop tool catalog without changing foreground UI.",
        readOnly: false,
        destructive: false,
        idempotent: true,
        openWorld: false,
        inputSchema: Object.freeze({ type: "object", properties: {}, additionalProperties: false }),
    }),
    restart: Object.freeze({
        name: "restart",
        title: "Restart desktop bridge",
        description: "Restart or refresh only the platform desktop engine and reload its bounded tool catalog. Does not restart Equinox Local or applications.",
        readOnly: false,
        destructive: false,
        idempotent: false,
        openWorld: false,
        inputSchema: Object.freeze({ type: "object", properties: {}, additionalProperties: false }),
    }),
});
function publicDesktopTool(tool) {
    return {
        name: tool.name,
        title: tool.name,
        description: tool.description ?? "",
        readOnly: false,
        destructive: false,
        idempotent: false,
        openWorld: false,
        inputSchema: tool.inputSchema ?? { type: "object", additionalProperties: false },
    };
}
function boundedObservationText(text, limit) {
    if (text.length <= limit)
        return text;
    // Keep both ends (including trailing native diagnostics), with an explicit
    // count. A shortened tree is never proof that a control is absent.
    const head = Math.floor(limit * 0.75), tail = limit - head;
    return text.slice(0, head) + "\n[Observation truncated: " + (text.length - limit) + " characters omitted; use a narrower tree/selector.]\n" + text.slice(-tail);
}
// Open the admitted file first, then validate its descriptor and pathname.
// Both stream previews and stills are bounded and reject replacement/growth.
async function readManagedCapturePng(file, maxBytes) {
    const handle = await fs.open(file, fileConstants.O_RDONLY | (process.platform === "win32" ? 0 : fileConstants.O_NOFOLLOW) | (fileConstants.O_NONBLOCK ?? 0));
    try {
        const stat = await handle.stat();
        const same = (other) => other.isFile() && !other.isSymbolicLink() && other.nlink === 1 &&
            stat.dev === other.dev && stat.ino === other.ino && stat.size === other.size && stat.mtimeMs === other.mtimeMs && stat.ctimeMs === other.ctimeMs;
        if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > maxBytes)
            throw new Error("Capture PNG exceeds its admitted byte budget.");
        const validatePath = async () => {
            if (!same(await fs.lstat(file)) || path.relative(file, await fs.realpath(file)) !== "")
                throw new Error("Capture PNG pathname changed.");
        };
        await validatePath();
        const data = Buffer.alloc(stat.size + 1);
        let bytes = 0;
        while (bytes < data.length) {
            const part = await handle.read(data, bytes, data.length - bytes, bytes);
            if (!part.bytesRead)
                break;
            bytes += part.bytesRead;
        }
        if (bytes !== stat.size || !same(await handle.stat()))
            throw new Error("Capture PNG changed during reading.");
        await validatePath();
        const png = data.subarray(0, bytes), info = inspectImageBuffer(png);
        if (info.mimeType !== "image/png" || info.width * info.height > 4_000_000)
            throw new Error("Capture PNG geometry is invalid.");
        return { png, width: info.width, height: info.height };
    }
    finally {
        await handle.close();
    }
}
export function registerDesktopGatewayTools({ registerRawTool, z, agentAccess, desktopBridge = null, peekabooBridge = null, desktopLabel = null, desktopScreenshotRoot, authorizeFilePath, withMutationLocks, normalizeChromeToolResult, extractTextContent, textResult, errorResult, assertMutationAllowed = () => { }, pauseCount = () => 0, turnBudgetController = null, }) {
    const bridge = (desktopBridge ?? peekabooBridge);
    if (!bridge)
        throw new Error("Desktop bridge is required.");
    const resolvedDesktopLabel = desktopLabel ?? bridge.label ?? "Desktop";
    const isPeekaboo = resolvedDesktopLabel === "macOS desktop";
    // Stop can be followed by Resume while a desktop request is queued.
    // Keep its admission epoch per async invocation, not in a shared global.
    const admissionEpoch = new AsyncLocalStorage();
    // WindowServer can retain a hidden window while macOS exposes no AX window.
    // In the pinned engine the list may still report ON-SCREEN. Activation alone
    // does not reopen a close-to-tray window; do not retry an impossible focus.
    const unavailableWindowGuidance = "If the window is hidden or closed to tray, reopen the exact application/window using its normal reopen action (for an installed macOS app, open -a with its verified bundle path), then refresh the window inventory. App focus alone may not reopen it. Do not restart the bridge or retry a mutation merely because AX evidence is missing.";
    // Keep the wrapper's target rules separate from native argument schemas.
    // Background type/press are already pinned by their snapshot; supplying a
    // redundant process target changes the native dispatch contract.
    const followupOperations = new Set(["click", "type", "press", "scroll", "action", "set_value", "drag", "paste"]);
    const snapshotOnlyActions = new Set(["action", "set_value", "drag"]);
    const snapshotTargets = new Map();
    const snapshotPattern = /^ps1_[0-9a-f]{32}$/u;
    function snapshotTarget(value) {
        if (typeof value !== "string" || !snapshotPattern.test(value))
            return;
        const target = snapshotTargets.get(value);
        if (target && target.expiresAt > Date.now())
            return target;
        snapshotTargets.delete(value);
    }
    function rememberSnapshot(result, args) {
        if (result.isError === true || typeof args.app_target !== "string" || !/^PID:[1-9]\d{0,9}$/u.test(args.app_target) ||
            !Number.isSafeInteger(args.window_id) || Number(args.window_id) < 1 || Number(args.window_id) > 4294967295)
            return false;
        const pid = Number(args.app_target.slice(4));
        if (pid > 2147483647)
            return false;
        const match = extractTextContent(result).slice(0, 240).match(/^(?:UI Text Inspection|📸 UI State Captured)\nSnapshot ID: (ps1_[0-9a-f]{32})\s*$/mu);
        if (!match)
            return false;
        snapshotTargets.set(match[1], { pid, window_id: Number(args.window_id), expiresAt: Date.now() + 120_000 });
        while (snapshotTargets.size > 64)
            snapshotTargets.delete(snapshotTargets.keys().next().value);
        return true;
    }
    const windowsFollowupOperations = new Set(["click", "invoke", "set_value", "paste", "send_keys", "scroll", "scroll_into_view", "drag", "hover", "focus"]);
    const windowsCompactObservations = new Set(["inspect_ui", "search", "list_windows", "get_property"]);
    const exactWindowsHandle = (value) => typeof value === "string" && /^(?:0x[0-9a-f]{1,16}|[1-9][0-9]{0,18})$/iu.test(value);
    const exactWindowsTarget = (args) => exactWindowsHandle(args.window) && args.app === undefined && args.pid === undefined;
    const windowsAcquireSchema = z.object({
        target_title: z.string().min(1).max(300).refine(value => Boolean(value.trim()) && !/\p{Cc}/u.test(value)).optional(),
        window: z.string().refine(exactWindowsHandle, "Provide the exact observed HWND.").optional(),
        depth: z.number().int().min(1).max(50).optional(),
        interactive: z.boolean().optional(),
        hide_disabled: z.boolean().optional(),
        hide_offscreen: z.boolean().optional(),
        max_chars: z.number().int().min(1000).max(100_000).optional(),
    }).strict().refine(value => !(value.target_title !== undefined && value.window !== undefined), "Choose either the exact title or HWND, not both.");
    // Pinned winapp v0.9.0 emits HWND as JSON long, not a string. Never
    // silently round an unsafe native number into a different target.
    const nativeHwnd = (value) => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? String(value) : null;
    const exactHwndNumber = (value) => { try {
        const n = BigInt(value);
        return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? n.toString() : null;
    }
    catch {
        return null;
    } };
    const exactMacTarget = (args) => Number.isSafeInteger(args.pid) && Number(args.pid) >= 1 && Number(args.pid) <= 2147483647 &&
        Number.isSafeInteger(args.window_id) && Number(args.window_id) >= 1 && Number(args.window_id) <= 4294967295 &&
        args.app === undefined && args.window_title === undefined && args.window_index === undefined ?
        { pid: Number(args.pid), window_id: Number(args.window_id) } : undefined;
    const windowsAfterSchema = z.object({
        observation: z.enum(["tree", "value", "screenshot", "both"]).default("tree"),
        selector: z.string().min(1).max(1000).optional(),
        expected_value: z.string().max(1000).optional(),
        depth: z.number().int().min(1).max(50).optional(),
        interactive: z.boolean().optional(),
        hide_disabled: z.boolean().optional(),
        hide_offscreen: z.boolean().optional(),
        max_chars: z.number().int().min(1000).max(100_000).optional(),
    }).strict().superRefine((value, ctx) => {
        if (value.observation === "value" && !value.selector)
            ctx.addIssue({ code: "custom", message: "Value observation requires an exact UIA selector." });
        if (value.observation !== "value" && (value.selector || value.expected_value !== undefined))
            ctx.addIssue({ code: "custom", message: "Selector and expected_value are only valid for value observation." });
        if (value.observation !== "tree" && value.observation !== "both" &&
            (value.depth !== undefined || value.interactive !== undefined || value.hide_disabled !== undefined || value.hide_offscreen !== undefined))
            ctx.addIssue({ code: "custom", message: "Tree filters are only valid for tree or both observations." });
        if (value.observation === "screenshot" && value.max_chars !== undefined)
            ctx.addIssue({ code: "custom", message: "max_chars is only valid for a text observation." });
    });
    const outputField = (operation) => operation === "capture" ? "output_dir" : isPeekaboo ? (operation === "see" ? "path" : null) : operation === "screenshot" ? "output" : null;
    const isWithin = (root, target) => {
        const relative = path.relative(root, target);
        return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep));
    };
    // Resolve existing ancestors too: a user-chosen symlink alias must not
    // accidentally place a durable export in the managed ephemeral namespace.
    async function resolveOutputLocation(target) {
        try {
            return await fs.realpath(target);
        }
        catch (error) {
            if (error.code !== "ENOENT")
                throw error;
            const existing = await fs.lstat(target).catch((failure) => { if (failure.code === "ENOENT")
                return null; throw failure; });
            if (existing?.isSymbolicLink())
                throw new Error("Screenshot output cannot use a dangling symbolic link.");
            const parent = path.dirname(target);
            if (parent === target)
                throw error;
            return path.join(await resolveOutputLocation(parent), path.basename(target));
        }
    }
    async function authorizeExplicitPath(target, { output = false } = {}) {
        if (!target.trim() || target.includes("\0") || hasUnsafeWindowsPathSegment(target))
            throw new Error("Invalid desktop file path.");
        const expanded = target === "~" ? os.homedir() : target.startsWith("~/") || target.startsWith("~\\") ? path.join(os.homedir(), target.slice(2)) : target;
        const resolved = path.resolve(expanded);
        if (!isPeekaboo && path.win32.parse(resolved).root.startsWith("\\\\"))
            throw new Error("Remote Windows share paths are not supported by desktop dispatch.");
        // Check lexical authority before probing an untrusted filesystem path.
        await authorizeFilePath(resolved, resolved);
        const canonical = await resolveOutputLocation(resolved);
        if (output && (isWithin(desktopScreenshotRoot, resolved) || isWithin(desktopScreenshotRoot, canonical))) {
            throw new Error("desktop-screenshots is reserved for automatic temporary captures. Omit the output path, or choose a durable location outside this directory.");
        }
        if (canonical !== resolved)
            await authorizeFilePath(resolved, canonical);
        return canonical;
    }
    async function assertExplicitOutput(target) {
        if (target === undefined || target === "")
            return undefined;
        if (typeof target !== "string" || !target.trim())
            throw new Error("Invalid desktop output path.");
        return authorizeExplicitPath(target, { output: true });
    }
    async function authorizeDesktopFileArguments(operation, args) {
        if (isPeekaboo && operation === "app" && Object.hasOwn(args, "openTargets")) {
            if (!["launch", "open"].includes(String(args.action)) || !Array.isArray(args.openTargets))
                throw new Error("Desktop app openTargets requires launch/open and an array of explicit URLs or file paths.");
            const targets = [];
            for (const value of args.openTargets) {
                if (typeof value !== "string" || !value.trim() || value.includes("\0"))
                    throw new Error("Desktop open target must be a nonempty URL or file path.");
                const target = value.trim();
                if (/^file:/iu.test(target))
                    targets.push(await authorizeExplicitPath(fileURLToPath(target)));
                else if (/^[a-z][a-z0-9+.-]*:/iu.test(target)) {
                    // Only keep a URL the gateway can also parse as a URL; otherwise
                    // the native engine might interpret it as a filesystem path.
                    try {
                        targets.push(new URL(target).href);
                    }
                    catch {
                        throw new Error("Invalid desktop open URL. Use an explicit authorized file path or valid URL.");
                    }
                }
                else {
                    // Peekaboo interprets every non-URL open target as a local path.
                    // Avoid ambiguous named-user tilde expansion in the native engine.
                    if (target.startsWith("~") && target !== "~" && !target.startsWith("~/"))
                        throw new Error("Use an explicit file path instead of a named-user tilde path.");
                    targets.push(await authorizeExplicitPath(target));
                }
            }
            args.openTargets = targets;
        }
        if (isPeekaboo && operation === "clipboard" && typeof args.file_path === "string") {
            args.file_path = await authorizeExplicitPath(args.file_path, { output: args.action === "save" });
        }
        // Native paste accepts these two file-source aliases, not clipboard's
        // file_path spelling. Both read local bytes; apply the same file policy
        // before the engine receives either path.
        if (isPeekaboo && operation === "paste") {
            for (const field of ["filePath", "imagePath"]) {
                if (typeof args[field] === "string") {
                    const canonical = await authorizeExplicitPath(args[field]);
                    if (!(await fs.lstat(canonical)).isFile())
                        throw new Error("Desktop paste source must be an existing regular file.");
                    args[field] = canonical;
                }
            }
        }
        if (isPeekaboo && operation === "dialog" && args.action === "file") {
            if (typeof args.name === "string" && (!args.name || args.name === "." || args.name === ".." || args.name.includes("\0") ||
                /[\\/]/u.test(args.name) || isSensitiveAgentName(args.name) || args.name.toLowerCase() === ".git"))
                throw new Error("Dialog file name must be an ordinary file name.");
            if (typeof args.path === "string") {
                const canonical = await authorizeExplicitPath(args.path);
                if (typeof args.name === "string")
                    await authorizeExplicitPath(path.join(canonical, args.name));
                args.path = canonical;
            }
            else if (typeof args.name === "string") {
                throw new Error("Provide the target directory when setting a file dialog name.");
            }
        }
        if (!isPeekaboo && operation === "app" && typeof args.name === "string" && ["open", "launch", "relaunch"].includes(String(args.action))) {
            const name = args.name.trim();
            if (!name)
                throw new Error("Windows app target is empty.");
            args.name = name;
            // Preserve ordinary desktop app launch and explicitly supported protocol
            // targets, but never let file URIs bypass the explicit path policy.
            if (/^(?:(?:search(?:-ms)?|shell):|::)/iu.test(name))
                throw new Error("Windows shell namespace and search targets must use an explicit authorized file path.");
            if (/^file:/iu.test(name))
                args.name = await authorizeExplicitPath(fileURLToPath(name));
            else if (/^\\\\/u.test(name) || (path.isAbsolute(name) || /^[a-z]:/iu.test(name) || name.startsWith("~") || /[\\/]/u.test(name) && !/^https?:/iu.test(name) && !/^[a-z][a-z0-9+.-]*:/iu.test(name))) {
                args.name = await authorizeExplicitPath(name);
            }
        }
    }
    const fixedCaptureSchema = z.object({
        sampling: z.literal("fixed"),
        source: z.literal("live").default("live"),
        mode: z.literal("window").default("window"),
        pid: z.number().int().min(1).max(2147483647),
        window_id: z.number().int().min(1).max(4294967295),
        duration_seconds: z.number().int().min(1).max(10).default(3),
        sample_fps: z.number().int().min(1).max(15).default(12),
        resolution_cap: z.number().int().min(320).max(1440).default(800),
        max_frames: z.number().int().min(2).max(12).default(8),
        threshold_percent: z.number().min(0).max(100).default(0.2),
        capture_focus: z.literal("background").default("background"),
    }).strict();
    function assertDesktopAdmission(operation) {
        if (!agentAccess.desktop)
            throw new Error("Desktop automation access is disabled in Control Center.");
        assertMutationAllowed(operation);
        const pendingEpoch = admissionEpoch.getStore();
        if (pendingEpoch !== undefined && pauseCount() !== pendingEpoch)
            throw new Error("This pending desktop request was invalidated by Emergency Stop; submit a new request after Resume. No pending native call was dispatched.");
    }
    function dispatchDesktop(operation, args, compactJson = false, onDispatch) {
        assertDesktopAdmission(`desktop.${operation}`);
        return bridge.callTool(operation, args, { beforeDispatch: () => {
                assertDesktopAdmission(`desktop.${operation}`);
                onDispatch?.();
            }, compactJson });
    }
    async function invokeInstalledWindowCapture(args, timeout, operation) {
        assertDesktopAdmission(operation);
        // The helper is bundled and signed with the same installed desktop
        // package. No caller-supplied executable, TCC request or screen fallback.
        if (process.platform !== "darwin" || process.env.EQUINOX_LOCAL_DESKTOP_OWNER !== "1")
            throw new Error("Exact window capture requires the installed macOS Equinox Local application.");
        const native = path.join(os.homedir(), "Applications", "Equinox Local.app", "Contents", "Resources", "native");
        if (process.env.EQUINOX_LOCAL_NATIVE_PROCESS_HELPER !== path.join(native, "equinox-local-process-session"))
            throw new Error("The installed native capture owner was not established.");
        const helper = path.join(native, "equinox-local-window-capture");
        const stat = await fs.lstat(helper);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.uid !== process.getuid?.() ||
            (stat.mode & 0o022) !== 0 || await fs.realpath(helper) !== helper)
            throw new Error("Installed capture helper identity is invalid.");
        const env = Object.fromEntries(["HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL"].flatMap(key => process.env[key] === undefined ? [] : [[key, process.env[key]]]));
        // The desktop lock can queue and the installed-helper identity check
        // awaits filesystem reads. Revalidate current admission immediately
        // before spawn, without another await or permission request.
        assertDesktopAdmission(operation);
        try {
            return (await execFile(helper, args, { timeout, maxBuffer: 64 * 1024, env: { ...env, PATH: "/usr/bin:/bin" } })).stdout;
        }
        catch (error) {
            const stderr = typeof error.stderr === "string" ? error.stderr : "";
            const message = stderr.startsWith("Window capture unavailable: ") ? stderr.trim().slice(0, 600) : "Exact window capture failed or timed out.";
            throw new Error(message + " No screen fallback or permission request was attempted.");
        }
    }
    async function captureExactWindow(input, destination) {
        const stdout = await invokeInstalledWindowCapture([input.pid, input.window_id, input.duration_seconds, input.sample_fps,
            input.resolution_cap, input.max_frames, input.threshold_percent].map(String).concat(destination), (input.duration_seconds + 12) * 1000, "desktop.capture");
        const receipt = JSON.parse(stdout);
        if (receipt?.engine !== "screen-capture-kit-window-stream" || receipt.pid !== input.pid || receipt.windowId !== input.window_id ||
            !Array.isArray(receipt.frames) || receipt.frames.length < 1 || receipt.frames.length > input.max_frames)
            throw new Error("Fixed window capture returned an invalid receipt.");
        return textResult(JSON.stringify(receipt));
    }
    const stillCaptureSchema = z.object({
        pixels_only: z.literal(true),
        app_target: z.string().regex(/^PID:[1-9]\d{0,9}$/u).refine(value => Number(value.slice(4)) <= 2147483647),
        window_id: z.number().int().min(1).max(4294967295).optional(),
        target_title: z.string().min(1).max(300).refine(value => Boolean(value.trim()) && !/\p{Cc}/u.test(value)).optional(),
        foreground: z.literal(false).optional(),
        resolution_cap: z.number().int().min(320).max(1440).default(960),
    }).strict().refine(value => (value.window_id !== undefined) !== (value.target_title !== undefined), "Pixel-only capture requires one exact window_id or target_title.");
    async function captureExactStill(input) {
        assertDesktopAdmission("desktop.see");
        const pid = Number(input.app_target.slice(4));
        await assertDesktopScreenshotRoot(desktopScreenshotRoot);
        const directory = path.join(desktopScreenshotRoot, `capture-${Date.now()}-${randomUUID()}`);
        await fs.mkdir(directory, { mode: 0o700 });
        try {
            await fs.writeFile(path.join(directory, DESKTOP_CAPTURE_MARKER), DESKTOP_CAPTURE_MARKER_CONTENT, { flag: "wx", mode: 0o600 });
            const frames = path.join(directory, "frames");
            await fs.mkdir(frames, { mode: 0o700 });
            const selector = input.window_id !== undefined ? ["--still", String(pid), String(input.window_id)] : ["--still-title", String(pid), input.target_title];
            const stdout = await invokeInstalledWindowCapture([...selector, String(input.resolution_cap), frames], 12_000, "desktop.see");
            const receipt = JSON.parse(stdout);
            if (receipt?.engine !== "screen-capture-kit-window-still" || receipt.pid !== pid || !Number.isSafeInteger(receipt.windowId) || receipt.windowId < 1 || receipt.windowId > 4294967295 ||
                (input.window_id !== undefined ? receipt.windowId !== input.window_id : receipt.requestedTitle !== input.target_title) ||
                receipt.file !== "window.png" || !Number.isSafeInteger(receipt.bytes) || receipt.bytes < 1 || receipt.bytes > 8 * 1024 * 1024 ||
                !Number.isSafeInteger(receipt.width) || receipt.width < 1 || receipt.width > input.resolution_cap ||
                !Number.isSafeInteger(receipt.height) || receipt.height < 1 || receipt.height > input.resolution_cap ||
                typeof receipt.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(receipt.sha256) ||
                !Number.isSafeInteger(receipt.durationMs) || receipt.durationMs < 0)
                throw new Error("Exact window still returned an invalid receipt.");
            // Only the fixed, newly retained managed path is read, never a path
            // from stdout or the caller. Match the helper's digest and geometry.
            const file = path.join(frames, "window.png");
            const { png, width, height } = await readManagedCapturePng(file, 8 * 1024 * 1024);
            if (png.length !== receipt.bytes || width !== receipt.width || height !== receipt.height ||
                createHash("sha256").update(png).digest("hex") !== receipt.sha256)
                throw new Error("Exact window still did not match the native capture receipt.");
            const inline = png.length <= 1_400_000;
            const text = `Exact window pixels: PID:${pid}, window_id=${receipt.windowId}, ${width}×${height} PNG (${receipt.durationMs}ms native capture).
Managed capture: ${file}
` +
                "Background visual evidence only; pixels may be stale. No AX snapshot or input coordinate reference. Eligible for cleanup after one hour." +
                (inline ? "" : " Inline image exceeds the output budget; use image_view on this exact PNG or request a smaller resolution_cap.");
            return { content: [{ type: "text", text }, ...(inline ? [{ type: "image", data: png.toString("base64"), mimeType: "image/png" }] : [])] };
        }
        catch (error) {
            await fs.rm(directory, { recursive: true, force: true }).catch(() => { });
            throw error;
        }
    }
    async function callDesktop(operation, args, compactJson = false) {
        assertDesktopAdmission(`desktop.${operation}`);
        await authorizeDesktopFileArguments(operation, args);
        const field = outputField(operation);
        if (!field)
            return dispatchDesktop(operation, args, compactJson);
        let fixed;
        if (isPeekaboo && operation === "capture") {
            if (args.sampling === "fixed")
                fixed = fixedCaptureSchema.parse(args);
            else {
                if (args.sampling !== undefined && args.sampling !== "adaptive")
                    throw new Error("Unknown capture sampling mode.");
                delete args.sampling;
                if (args.window_id !== undefined)
                    throw new Error("Exact window_id is available with sampling:fixed; adaptive uses the native app/PID/window selection.");
                // Improve defaults only for explicitly short live recordings.
                // Preserve caller-selected cadence, resolution and other options.
                if ((args.source === undefined || args.source === "live") && typeof args.duration_seconds === "number" && args.duration_seconds <= 10) {
                    if (args.idle_fps === undefined)
                        args.idle_fps = Math.min(5, typeof args.active_fps === "number" ? args.active_fps : 5);
                    if (args.active_fps === undefined)
                        args.active_fps = 15;
                    if (args.resolution_cap === undefined)
                        args.resolution_cap = 960;
                    if (args.threshold_percent === undefined)
                        args.threshold_percent = 0.2;
                }
            }
        }
        // Explicit destinations remain entirely caller-owned. Only the generated
        // capture directory carries the runtime ownership marker.
        const explicitOutput = await assertExplicitOutput(args[field]);
        if (explicitOutput !== undefined)
            args[field] = explicitOutput;
        if (operation === "capture") {
            const videoOutput = await assertExplicitOutput(args.video_out);
            if (videoOutput !== undefined)
                args.video_out = videoOutput;
        }
        if (args[field] !== undefined && args[field] !== "")
            return dispatchDesktop(operation, args, compactJson);
        await assertDesktopScreenshotRoot(desktopScreenshotRoot);
        const directory = path.join(desktopScreenshotRoot, `capture-${Date.now()}-${randomUUID()}`);
        await fs.mkdir(directory, { mode: 0o700 });
        await fs.writeFile(path.join(directory, DESKTOP_CAPTURE_MARKER), DESKTOP_CAPTURE_MARKER_CONTENT, { flag: "wx", mode: 0o600 });
        const destination = path.join(directory, operation === "capture" ? "frames" : "screenshot.png");
        if (operation === "capture")
            await fs.mkdir(destination, { mode: 0o700 });
        let raw, admitted = false;
        try {
            assertDesktopAdmission(`desktop.${operation}`);
            raw = fixed ? await captureExactWindow(fixed, destination) : await dispatchDesktop(operation, { ...args, [field]: destination }, compactJson, () => { admitted = true; });
        }
        catch (error) {
            if (fixed || !admitted)
                await fs.rm(directory, { recursive: true, force: true }).catch(() => { });
            throw error;
        }
        const normalized = normalizeChromeToolResult(raw);
        if (normalized.isError === true)
            return raw;
        // Native image blocks, coordinates and receipts remain unchanged.
        let content = [...(normalized.content ?? []), { type: "text", text: `Managed desktop capture: ${destination}\nEligible for automatic cleanup one hour after its last modification. To keep a capture, choose an explicit path outside desktop-screenshots.` }];
        // Peekaboo's contact sheet reserves a fixed grid even when only one
        // frame was retained. Prefer that actual frame in the single-frame case,
        // so the model sees useful pixels rather than a tiny thumbnail and blank
        // cells. Multiple frames retain the chronological contact sheet.
        // Only fixed names in the owned directory are read, never a result path.
        if (operation === "capture") {
            try {
                const parent = await fs.lstat(destination);
                if (!parent.isDirectory() || parent.isSymbolicLink() || path.relative(destination, await fs.realpath(destination)) !== "")
                    throw new Error("Unsafe capture path.");
                const files = (await fs.readdir(destination)).filter(name => /^keep-\d{4}\.png$/u.test(name));
                const hasImage = content.some(part => part.type === "image");
                const names = files.length === 1 && files[0] === "keep-0001.png" ? ["keep-0001.png", ...(!hasImage ? ["contact.png"] : [])] : hasImage ? [] : ["contact.png"];
                for (const name of names) {
                    try {
                        const file = path.join(destination, name);
                        const { png } = await readManagedCapturePng(file, 1024 * 1024);
                        if (name === "keep-0001.png") {
                            content = content.filter(part => part.type !== "image");
                            content.push({ type: "text", text: "Preview: the single retained frame, without empty contact-sheet cells." });
                        }
                        content.push({ type: "image", data: png.toString("base64"), mimeType: "image/png" });
                        break;
                    }
                    catch { /* Try the bounded contact sheet if the single frame is unavailable. */ }
                }
            }
            catch { /* Native frame paths and metadata remain usable. */ }
        }
        return { ...normalized, content };
    }
    const selectorSchema = z.object({ identifier: z.string().min(1).max(500).optional(), label: z.string().min(1).max(500).optional(), role: z.string().min(1).max(80).optional() }).strict()
        .refine(value => Boolean(value.identifier || value.label || value.role), "Provide an exact selector field.");
    const predicateSchema = z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("window_exists"), expected: z.boolean() }).strict(),
        z.object({ kind: z.literal("window_bounds"), bounds: z.object({ x: z.number().finite(), y: z.number().finite(), width: z.number().finite().nonnegative(), height: z.number().finite().nonnegative() }).strict(), tolerance: z.number().min(0).max(100).optional() }).strict(),
        z.object({ kind: z.literal("element_exists"), selector: selectorSchema, expected: z.boolean() }).strict(),
        z.object({ kind: z.literal("element_enabled"), selector: selectorSchema, expected: z.boolean() }).strict(),
        z.object({ kind: z.literal("element_selected"), selector: selectorSchema, expected: z.boolean() }).strict(),
        z.object({ kind: z.literal("element_value"), selector: selectorSchema, expected_value: z.string().max(1000) }).strict(),
    ]);
    const afterSchema = z.object({
        pid: z.number().int().min(1).max(2147483647),
        window_id: z.number().int().min(1).max(4294967295),
        predicates: z.array(predicateSchema).min(1).max(8).optional(),
        verification_timeout_ms: z.number().int().min(100).max(5000).optional().describe("Explicit native predicate polling deadline; default 1500ms."),
        stable_samples: z.number().int().min(2).max(10).optional().describe("Explicit consecutive satisfied native samples; default 2."),
        observation: z.enum(["tree", "region", "window", "none"]).default("tree"),
        roi: z.string().max(100).optional().describe("Exact window-local x,y,width,height in logical points; required for region."),
        max_depth: z.number().int().min(1).max(50).optional(),
        max_elements: z.number().int().min(1).max(5000).optional(),
        max_children: z.number().int().min(1).max(2000).optional(),
    }).strict().superRefine((value, ctx) => {
        if (!value.predicates && (value.verification_timeout_ms !== undefined || value.stable_samples !== undefined))
            ctx.addIssue({ code: "custom", message: "Verification timing requires explicit predicates." });
        if (value.observation === "none" && !value.predicates)
            ctx.addIssue({ code: "custom", message: "Provide predicates or an observation." });
        if (value.observation === "none" && (value.max_depth !== undefined || value.max_elements !== undefined || value.max_children !== undefined))
            ctx.addIssue({ code: "custom", message: "Traversal limits require an observation." });
        if (value.observation === "region") {
            const parts = value.roi?.split(",").map(part => part.trim());
            if (parts?.length !== 4 || parts.some(part => !/^\d+(?:\.\d+)?$/u.test(part)) ||
                parts.some(part => !Number.isFinite(Number(part)) || Number(part) > 32768) || Number(parts[2]) <= 0 || Number(parts[3]) <= 0)
                ctx.addIssue({ code: "custom", message: "Region requires valid nonnegative x,y and positive width,height." });
        }
        else if (value.roi !== undefined)
            ctx.addIssue({ code: "custom", message: "ROI is only valid with region observation." });
    });
    const appAfterSchema = z.object({
        target_title: z.string().min(1).max(300).refine(title => Boolean(title.trim()) && !/[\r\n"]/u.test(title)).optional(),
        max_depth: z.number().int().min(1).max(50).optional(),
        max_elements: z.number().int().min(1).max(5000).optional(),
        max_children: z.number().int().min(1).max(2000).optional(),
    }).strict();
    const describeTool = (tool) => {
        let result = publicDesktopTool(tool);
        const field = outputField(tool.name);
        if (field) {
            const schema = result.inputSchema;
            const properties = (schema.properties ?? {});
            if (properties[field])
                result = { ...result, description: result.description + " Omit the output path for a managed temporary Workspace capture (one-hour retention); use an explicit path outside desktop-screenshots to keep it.",
                    inputSchema: { ...schema, properties: { ...properties, [field]: { ...properties[field], description: "Optional explicit durable output path outside desktop-screenshots. Omit for an automatic Workspace capture eligible for cleanup after one hour." } } } };
        }
        if (isPeekaboo && tool.name === "app") {
            const schema = result.inputSchema, properties = (schema.properties ?? {});
            const { $schema: _, ...definition } = z.toJSONSchema(appAfterSchema, { io: "input" });
            result = { ...result, description: result.description + " Optional after:true for launch waits for a window and returns its first bounded fresh AX tree if one on-screen semantic window is uniquely resolved. after.target_title selects one exact title; ambiguity returns the launch receipt and inventory. No extra focus, screenshot or replay.",
                inputSchema: { ...schema, properties: { ...properties, after: { oneOf: [{ const: true, type: "boolean" }, definition] } } } };
        }
        if (isPeekaboo && tool.name === "window") {
            const schema = result.inputSchema, properties = (schema.properties ?? {});
            const { $schema: _, ...definition } = z.toJSONSchema(appAfterSchema, { io: "input" });
            result = { ...result, description: result.description + " With action:list and exact app PID:<id>, optional after:true returns the first fresh bounded AX tree only if one on-screen semantic window is uniquely resolved. after.target_title selects one exact title. No launch, focus or screenshot. A pixels_only/no_matching_accessibility_window row is not proof of visible or actionable UI, even if the inventory says ON-SCREEN.",
                inputSchema: { ...schema, properties: { ...properties, after: { oneOf: [{ const: true, type: "boolean" }, definition] } } } };
        }
        if (isPeekaboo && (tool.name === "see" || tool.name === "inspect_ui")) {
            const schema = result.inputSchema, properties = (schema.properties ?? {});
            result = { ...result, description: result.description + " Hidden/closed-to-tray windows may have no AX identity. Optional target_title resolves a unique exact titled AX window within app_target before inspection, without foreground guessing.",
                inputSchema: { ...schema, properties: { ...properties, target_title: { type: "string", minLength: 1, maxLength: 300, description: "Unique exact window title within app_target. Omit window_id and snapshot. No implicit focus." } } } };
        }
        if (isPeekaboo && tool.name === "capture") {
            const schema = result.inputSchema, properties = (schema.properties ?? {});
            result = { ...result, description: result.description + " For a high-cadence short exact-window stream use sampling:fixed, pid, window_id, sample_fps (1–15), duration_seconds (1–10), max_frames (2–12). It retains changed PNGs with actual delivery cadence; only the existing screen permission is used, no screen fallback. Adaptive short capture defaults to 5 idle/15 active FPS.",
                inputSchema: { ...schema, properties: { ...properties, sampling: { type: "string", enum: ["adaptive", "fixed"], default: "adaptive" }, window_id: { type: "integer", minimum: 1, maximum: 4294967295, description: "Exact window ID, required for sampling:fixed." } } } };
        }
        if (isPeekaboo && tool.name === "see") {
            const schema = result.inputSchema;
            const properties = (schema.properties ?? {});
            result = { ...result, description: result.description + " Set pixels_only:true with exact PID and window_id or unique exact target_title for a bounded one-frame background visual read (existing Screen Recording only, no AX tree, focus or input reference). Background window pixels may be stale even with fresh=true (which refreshes the AX tree only). For layout-sensitive validation, foreground=true explicitly focuses the exact PID/window before a new capture. No implicit focus or retry.",
                inputSchema: { ...schema, properties: { ...properties, foreground: { type: "boolean", default: false, description: "Focus the exact app_target PID:<number> and window_id once before capturing. Requires a new snapshot; do not reuse an existing snapshot. Changes the foreground window only when true." }, pixels_only: { type: "boolean", default: false, description: "One exact visible window PNG without AX. Use exact PID and one window_id or exact target_title. Foreground must be false or omitted; omit snapshot, path, ROI and semantic arguments. Managed temporary capture only." }, resolution_cap: { type: "integer", minimum: 320, maximum: 1440, default: 960, description: "Long-side pixel cap for pixels_only:true only." } } } };
        }
        if (!isPeekaboo && windowsCompactObservations.has(tool.name)) {
            const schema = result.inputSchema, properties = (schema.properties ?? {});
            result = { ...result, description: result.description + " Recognized UIA agent results use a compact semantic presentation; view:full retains native formatted JSON." +
                    (tool.name === "inspect_ui" ? " Set include_screenshot:true with only an exact HWND to receive the native image. It may composite owned dialogs or restore/foreground the target on native fallback; not a strict background capture." : ""),
                inputSchema: { ...schema, properties: { ...properties, view: { type: "string", enum: ["compact", "full"], default: "compact" },
                        ...(tool.name === "inspect_ui" ? { include_screenshot: { type: "boolean", default: false, description: "Also request a native screenshot for this HWND; it may composite owned dialogs, restore a minimized window or foreground on fallback. Omit selector/ancestors. Tree and pixels are separate observations, not an atomic snapshot." } } : {}) } } };
        }
        if (!isPeekaboo && tool.name === "list_windows") {
            const schema = result.inputSchema, properties = (schema.properties ?? {});
            const { $schema: _, ...definition } = z.toJSONSchema(windowsAcquireSchema, { io: "input" });
            result = { ...result, description: result.description + " With exact pid, optional after:true acquires the first bounded UIA tree only for one unique native-visible same-PID window. after.target_title or after.window can select one exact row. No foreground/largest-window guessing, no launch, no owned-frame substitution. The native owner inventory is rechecked after observation.",
                inputSchema: { ...schema, properties: { ...properties, after: { oneOf: [{ const: true, type: "boolean" }, definition] } } } };
        }
        if (!isPeekaboo && windowsFollowupOperations.has(tool.name)) {
            const schema = result.inputSchema, properties = (schema.properties ?? {});
            const { $schema: _, ...definition } = z.toJSONSchema(windowsAfterSchema, { io: "input" });
            return { ...result, description: result.description + " Optional after:true observes a bounded UIA tree for the same exact HWND. An after object can choose tree, exact selector value, screenshot or both, with explicit tree limits. Select view:full up front for native bounded JSON. No action replay; native screenshot may restore/foreground on fallback even without explicit focus.",
                inputSchema: { ...schema, properties: { ...properties, view: { type: "string", enum: ["compact", "full"], default: "compact" }, after: { oneOf: [{ const: true, type: "boolean" }, definition] } } } };
        }
        if (isPeekaboo && followupOperations.has(tool.name)) {
            const schema = result.inputSchema;
            const properties = (schema.properties ?? {});
            const after = z.toJSONSchema(afterSchema, { io: "input" });
            if (Array.isArray(after.required))
                after.required = after.required.filter(key => key !== "pid" && key !== "window_id");
            // This is Local's optional wrapper field, not a new native tool.
            const { $schema: _, ...definition } = after;
            const extra = tool.name === "paste" ? " Paste requires an exact numeric PID and window_id for after." :
                snapshotOnlyActions.has(tool.name) ? " Requires an explicit unexpired exact-window snapshot; drag must be background and within that window." : "";
            return { ...result, description: result.description + " Optional after:true observes a bounded fresh text tree; an after object supports explicit predicates/limits or region/window images. Predicates may include verification_timeout_ms (100–5000) and stable_samples (2–10). The exact PID/window can be inferred from a known unexpired snapshot or explicit exact target." + extra + " Native admission remains authoritative; no foreground fallback or replay.",
                inputSchema: { ...schema, properties: { ...properties, after: { oneOf: [{ const: true, type: "boolean" }, definition] } } } };
        }
        return result;
    };
    const desktopTextResult = (text) => textResult(text);
    async function listDesktopOperations() {
        const bridgeOperations = Object.values(DESKTOP_BRIDGE_OPERATIONS);
        if (!agentAccess.desktop)
            return bridgeOperations;
        const tools = await bridge.listTools(false);
        return [...bridgeOperations, ...tools.map(describeTool)];
    }
    const discovery = Object.freeze({
        async summary() {
            const operations = await listDesktopOperations();
            return { count: operations.length };
        },
        async catalog() {
            const operations = await listDesktopOperations();
            return {
                domain: "desktop",
                label: resolvedDesktopLabel,
                count: operations.length,
                operations: operations.map(({ inputSchema, ...summary }) => summary),
            };
        },
        async describe(operation) {
            if (Object.hasOwn(DESKTOP_BRIDGE_OPERATIONS, operation)) {
                return { domain: "desktop", ...DESKTOP_BRIDGE_OPERATIONS[operation] };
            }
            if (!agentAccess.desktop) {
                throw new Error("Desktop automation access is disabled in Control Center.");
            }
            const tools = await bridge.listTools(false);
            const tool = tools.find((candidate) => candidate.name === operation);
            if (!tool) {
                const alternatives = suggestCapabilityNames("desktop", tools, operation);
                throw new Error("Unknown desktop operation " + operation + ". No action was taken." +
                    (alternatives.length ? " Did you mean: " + alternatives.join(", ") + "?" : "") +
                    " Use capabilities({query:" + JSON.stringify(operation) + "}) for the current platform schema.");
            }
            return { domain: "desktop", ...describeTool(tool) };
        },
    });
    function parseMacWindowInventory(result) {
        if (result.isError === true)
            return null;
        const lines = extractTextContent(result).replace(/\r?\n$/u, "").split("\n");
        const identity = lines[0]?.match(/^\[ok\] Found ([1-9]\d*) windows? for (.+) - PID: ([1-9]\d{0,9})$/u);
        const pid = Number(identity?.[3]), count = Number(identity?.[1]);
        if (!identity || !Number.isSafeInteger(pid) || pid > 2147483647 || !Number.isSafeInteger(count) || count > 5000)
            return null;
        const start = lines.indexOf("Windows:");
        // Only the native header/warnings/blank lines may precede the identities.
        // Reject malformed or incomplete inventories instead of guessing a row.
        if (start < 1 || lines.slice(1, start).some(line => line !== "" && !/^\[warn\] /u.test(line)))
            return null;
        const allRows = lines.slice(start + 1);
        if (allRows.length !== count)
            return null;
        const rows = [];
        for (const [index, line] of allRows.entries()) {
            const row = line.match(/^(\d+)\. "([^"\r\n]*)" \[ID: ([1-9]\d{0,9}), (ON-SCREEN|OFF-SCREEN), Bounds: -?\d+, -?\d+ (\d+)×(\d+), Observation: (.+)\]$/u);
            if (!row || Number(row[1]) !== index + 1 || Number(row[3]) > 4294967295)
                return null;
            rows.push({ title: row[2], id: Number(row[3]), visible: row[4] === "ON-SCREEN", eligible: row[7] === "combined_eligible",
                positiveSize: Number(row[5]) > 0 && Number(row[6]) > 0 });
        }
        if (new Set(rows.map(row => row.id)).size !== count)
            return null;
        const meta = typeof result._meta === "object" && result._meta ? result._meta : {};
        if ((Object.hasOwn(meta, "inventory_status") && meta.inventory_status !== "success") ||
            (Object.hasOwn(meta, "window_count") && meta.window_count !== count))
            return null;
        if (Object.hasOwn(meta, "windows")) {
            const native = meta.windows;
            if (!Array.isArray(native) || native.length !== count || !native.every((row, index) => row && typeof row === "object" && row.window_id === rows[index]?.id &&
                (row.observation_capability === "combined_eligible") === rows[index]?.eligible))
                return null;
        }
        return { pid, owner: identity[2], rows };
    }
    function chooseMacWindow(inventory, title) {
        const matches = inventory?.rows.filter(row => row.visible && row.eligible && row.positiveSize && (title === undefined || row.title === title)) ?? [];
        return matches.length === 1 ? matches[0] : null;
    }
    function macAcquisitionTarget(pid, row, after) {
        return { app_target: "PID:" + pid, window_id: row.id, fresh: true, max_depth: after.max_depth ?? 24, max_elements: after.max_elements ?? 160,
            ...(after.max_children !== undefined ? { max_children: after.max_children } : {}) };
    }
    async function observeListedMacWindow(primary, after, pid) {
        const unavailable = (reason) => ({ isError: true, content: [{ type: "text", text: "Read-only AX acquisition unavailable: " + reason +
                        " Choose an exact PID/window ID or unique title; no focus or launch was performed.\n" + boundedObservationText(extractTextContent(primary), 6000) }] });
        const inventory = parseMacWindowInventory(primary);
        const row = inventory?.pid === pid ? chooseMacWindow(inventory, after.target_title) : null;
        if (!row)
            return unavailable("A complete matching inventory with one unique on-screen semantic window was not confirmed.");
        try {
            assertDesktopAdmission("desktop.inspect_ui");
            const target = macAcquisitionTarget(pid, row, after);
            const observation = normalizeChromeToolResult(await callDesktop("inspect_ui", target));
            if (observation.isError === true || !rememberSnapshot(observation, target))
                return unavailable("The exact window did not provide a usable fresh AX snapshot.");
            const { structuredContent: _, ...native } = observation;
            const combined = { ...native, content: [{ type: "text", text: "Read-only first AX observation. Exact target: " + target.app_target +
                            ", window_id=" + target.window_id + ". Reuse its snapshot; after:true requests a fresh tree. No extra focus or launch." }, ...(observation.content ?? [])] };
            if (Buffer.byteLength(JSON.stringify(combined), "utf8") > 2 * 1024 * 1024)
                return unavailable("The exact-window observation exceeded the output cap; request a smaller tree.");
            return combined;
        }
        catch (error) {
            return unavailable((error instanceof Error ? error.message : String(error)).slice(0, 1000));
        }
    }
    async function observeLaunchedApp(primary, after, args) {
        const original = extractTextContent(primary);
        const { structuredContent: _, content: oldContent, ...primaryMetadata } = primary;
        const append = (note, observation) => ({
            ...primaryMetadata, content: [...(oldContent ?? [{ type: "text", text: original }]), { type: "text", text: note }, ...(observation?.content ?? [])],
            ...(observation?._meta ? { _meta: { ...(typeof primaryMetadata._meta === "object" && primaryMetadata._meta ? primaryMetadata._meta : {}), followupObservation: observation._meta } } : {}),
        });
        const unavailable = (reason) => append("First AX observation unavailable: " + reason + " Launch was not replayed.");
        // Match only the engine's pinned successful launch/readiness receipt
        // forms, never an ambiguous/missing PID or arbitrary foreground app.
        const receipt = original.match(/^\[ok\] ([^\r\n]+) was already running \(PID: ([1-9]\d{0,9})\); no launch was needed \([^\r\n]+\)$/u) ??
            original.match(/^\[ok\] Launched ([^\r\n]+) \(PID: ([1-9]\d{0,9})\) in [^\r\n]+$/u);
        const pid = Number(receipt?.[2]);
        if (primary.isError === true || !receipt || !Number.isSafeInteger(pid) || pid > 2147483647)
            return unavailable("An exact successful launch PID was not confirmed. Observe the intended app separately.");
        if (typeof args.name === "string" && /^PID:/u.test(args.name) && args.name !== "PID:" + pid)
            return unavailable("The launch receipt PID conflicts with the requested PID.");
        const appName = receipt[1];
        const meta = typeof primary._meta === "object" && primary._meta ? primary._meta : {};
        if ((typeof meta.process_id === "number" && meta.process_id !== pid) || (typeof meta.app_name === "string" && meta.app_name !== appName) ||
            (typeof args.bundleId === "string" && typeof meta.bundle_id === "string" && meta.bundle_id !== args.bundleId))
            return unavailable("The launch receipt conflicts with native application identity metadata.");
        try {
            assertDesktopAdmission("desktop.window");
            const inventory = normalizeChromeToolResult(await dispatchDesktop("window", { action: "list", app: "PID:" + pid }));
            const parsed = parseMacWindowInventory(inventory);
            const bundle = typeof args.bundleId === "string" ? args.bundleId : typeof meta.bundle_id === "string" ? meta.bundle_id : undefined;
            const owner = parsed?.owner;
            if (!parsed || parsed.pid !== pid ||
                (bundle ? owner !== appName + " (" + bundle + ")" : owner !== appName && !(owner?.startsWith(appName + " (") && owner.endsWith(")"))))
                return unavailable("A matching exact-PID window inventory was not confirmed.");
            const row = chooseMacWindow(parsed, after.target_title);
            if (!row)
                return unavailable("No unique on-screen semantic window was confirmed; choose an exact window ID or title.\n" + boundedObservationText(extractTextContent(inventory), 6000));
            const target = macAcquisitionTarget(pid, row, after);
            assertDesktopAdmission("desktop.inspect_ui");
            const observation = normalizeChromeToolResult(await callDesktop("inspect_ui", target));
            if (observation.isError === true || !rememberSnapshot(observation, target))
                return unavailable("Exact window " + target.window_id + " could not provide a usable fresh AX snapshot. " + boundedObservationText(extractTextContent(observation), 2000));
            const combined = append("First fresh AX observation. Exact target: " + target.app_target + ", window_id=" + target.window_id + ". Reuse its snapshot; after:true requests another fresh tree. No extra focus or replay.", observation);
            if (Buffer.byteLength(JSON.stringify(combined), "utf8") > 2 * 1024 * 1024)
                return unavailable("Exact window " + target.window_id + " observation exceeded the output cap; request a smaller tree. " + boundedObservationText(extractTextContent(observation), 12000));
            return combined;
        }
        catch (error) {
            return unavailable((error instanceof Error ? error.message : String(error)).slice(0, 1000));
        }
    }
    async function observeAfterAction(primary, after) {
        const original = extractTextContent(primary);
        const ambiguous = /^\[ambiguous\]/u.test(original);
        const notes = [];
        let verificationSatisfied = false;
        let verificationMetadata;
        if (after.predicates) {
            try {
                assertDesktopAdmission("desktop.verify_state");
                const verification = normalizeChromeToolResult(await dispatchDesktop("verify_state", {
                    pid: after.pid, window_id: after.window_id, predicates: after.predicates, timeout_ms: after.verification_timeout_ms ?? 1500,
                    stable_samples: after.stable_samples ?? 2, final_screenshot: false,
                }));
                const evidence = extractTextContent(verification);
                verificationMetadata = verification._meta;
                // Peekaboo owns process/window identity, predicate evaluation and
                // completion-evidence debt. Never infer a successful action or debt
                // clearance from a returned string or the mere presence of a window.
                const windowPresent = new RegExp("^Window: " + after.window_id + "(?:\\s|$)", "mu").test(evidence);
                // A successful window_exists:false receipt has no Window: line;
                // accept only the engine's exact complete-inventory absence evidence.
                const windowAbsent = after.predicates.length === 1 && after.predicates[0]?.kind === "window_exists" &&
                    after.predicates[0].expected === false && evidence.split("\n").includes(`Reason: Window ${after.window_id} is absent from the complete inventory for PID ${after.pid}`);
                verificationSatisfied = verification.isError !== true && /^Verification satisfied after [1-9]\d* sample\(s\)/u.test(evidence) &&
                    new RegExp("\\(PID " + after.pid + "\\)", "u").test(evidence) && (windowPresent || windowAbsent);
                notes.push("Requested postcondition on exact PID/window:\n" + boundedObservationText(evidence, 6000));
            }
            catch (error) {
                notes.push("Postcondition verification unavailable: " + (error instanceof Error ? error.message : String(error)).slice(0, 1000));
            }
        }
        let observation = null;
        // A tree is the economical fallback when verification cannot establish
        // the requested state. Explicit visual observations remain visual.
        if (after.observation !== "none" && (!verificationSatisfied || after.observation !== "tree")) {
            try {
                const target = { app_target: "PID:" + after.pid, window_id: after.window_id, fresh: true,
                    max_depth: after.max_depth ?? 24, max_elements: after.max_elements ?? 160,
                    ...(after.max_children !== undefined ? { max_children: after.max_children } : {}) };
                assertDesktopAdmission(after.observation === "tree" ? "desktop.inspect_ui" : "desktop.see");
                observation = normalizeChromeToolResult(await callDesktop(after.observation === "tree" ? "inspect_ui" : "see", {
                    ...target, ...(after.observation === "region" ? { roi: after.roi } : {}),
                }));
                if (observation.isError === true)
                    notes.push("Follow-up observation did not succeed.");
                else
                    rememberSnapshot(observation, target);
            }
            catch (error) {
                notes.push("Follow-up observation unavailable: " + (error instanceof Error ? error.message : String(error)).slice(0, 1000));
            }
        }
        const header = verificationSatisfied && ambiguous ? "[postcondition satisfied; action receipt ambiguous]\n" :
            ambiguous ? "" : "[action receipt and follow-up]\n";
        const caveat = "The action was not replayed. Follow-up evidence is for the specified window; it does not prove causality or clear native completion-evidence debt. Unknown/truncated observations are not proof.";
        const content = [{ type: "text", text: header + original + "\n\n" + caveat + (notes.length ? "\n\n" + notes.join("\n\n") : "") }];
        if (observation?.content)
            content.push(...observation.content);
        // Preserve the native primary receipt/metadata and exact observation
        // blocks (including ROI coordinate reference), but do not double a
        // potentially large media payload via structuredContent.
        const { structuredContent: _, content: oldContent, ...primaryMetadata } = primary;
        const combined = { ...primaryMetadata, content };
        if (verificationMetadata || observation?._meta)
            combined._meta = {
                ...(typeof primaryMetadata._meta === "object" && primaryMetadata._meta ? primaryMetadata._meta : {}),
                ...(verificationMetadata ? { followupVerification: verificationMetadata } : {}),
                ...(observation?._meta ? { followupObservation: observation._meta } : {}),
            };
        if (Buffer.byteLength(JSON.stringify(combined), "utf8") > 2 * 1024 * 1024) {
            // Keep a bounded text receipt (including any managed capture path at
            // the end), rather than forcing a second UI capture after the action.
            const receipt = observation ? boundedObservationText(extractTextContent(observation), 12_000) : "";
            const hasImage = observation?.content?.some(part => part.type === "image");
            return { ...primaryMetadata, content: [{ type: "text", text: content[0].text + "\nFollow-up observation exceeded the output cap; " + (hasImage ?
                            "inline pixels were omitted. If a managed path is present, use image_view on that exact retained PNG, or request a smaller region." :
                            "only bounded text evidence is returned. Request a smaller tree if needed.") + " The action was not replayed." + (receipt ? "\n" + receipt : "") }] };
        }
        return combined;
    }
    function parseWindowsInventory(result) {
        if (result.isError === true || result.content?.length !== 1 || result.content[0]?.type !== "text")
            return null;
        try {
            const parsed = JSON.parse(result.content[0].text ?? "");
            if (!Array.isArray(parsed) || parsed.length > 5000)
                return null;
            const rows = [];
            const handles = new Set();
            for (const row of parsed) {
                const hwnd = nativeHwnd(row?.hwnd);
                if (!hwnd || handles.has(hwnd) || !Number.isSafeInteger(row?.processId) || row.processId < 1 || row.processId > 2147483647 ||
                    !Number.isSafeInteger(row.width) || !Number.isSafeInteger(row.height) || row.width < 0 || row.height < 0 ||
                    (row.title !== undefined && row.title !== null && typeof row.title !== "string"))
                    return null;
                handles.add(hwnd);
                rows.push({ hwnd, pid: row.processId, title: row.title ?? null, width: row.width, height: row.height });
            }
            return rows;
        }
        catch {
            return null;
        }
    }
    function chooseWindowsAcquisition(rows, pid, after) {
        // A hosted ApplicationFrameHost row can be returned for the requested
        // packaged-app PID. That is useful inventory but not same-PID ownership;
        // do not silently select it or a subset of a mixed-owner inventory.
        if (!rows || rows.some(row => row.pid !== pid))
            return null;
        const exact = after.window === undefined ? undefined : exactHwndNumber(after.window);
        if (after.window !== undefined && !exact)
            return null;
        const matches = rows.filter(row => row.width > 0 && row.height > 0 &&
            (after.target_title === undefined || row.title === after.target_title) &&
            (exact === undefined || row.hwnd === exact));
        return matches.length === 1 ? matches[0] : null;
    }
    async function observeWindowsAcquisition(primary, args, after, view, mcpExecution = false) {
        const pid = Number(args.pid);
        const unavailable = (reason) => ({
            isError: true, content: [{ type: "text", text: "No verified exact-HWND acquisition: " + reason + " Choose an explicit exact target from the inventory; no action was taken.\n" + boundedObservationText(extractTextContent(primary), 6000) }],
        });
        const row = chooseWindowsAcquisition(parseWindowsInventory(primary), pid, after);
        if (!row)
            return unavailable("A unique native-visible same-PID window was not established.");
        const workflow = typeof args.workflow_id === "string" ? { workflow_id: args.workflow_id } : {};
        try {
            assertDesktopAdmission("desktop.inspect_ui");
            const observation = normalizeChromeToolResult(await callDesktop("inspect_ui", {
                window: row.hwnd, ...workflow, depth: after.depth ?? 6, interactive: after.interactive ?? true,
                ...(after.hide_disabled !== undefined ? { hide_disabled: after.hide_disabled } : {}),
                ...(after.hide_offscreen !== undefined ? { hide_offscreen: after.hide_offscreen } : {}),
            }, view === "compact"));
            if (observation.isError === true)
                return unavailable("Native exact-window UIA read was unavailable.");
            const treeText = extractTextContent(observation);
            let tree;
            try {
                tree = JSON.parse(treeText);
            }
            catch {
                return unavailable("Native inspection did not provide a recognized window tree.");
            }
            const treeWindows = tree && typeof tree === "object" && !Array.isArray(tree) ? tree.windows : null;
            if (!Array.isArray(treeWindows) || treeWindows.length !== 1 || nativeHwnd(treeWindows[0]?.hwnd) !== row.hwnd ||
                (typeof treeWindows[0]?.title === "string" && treeWindows[0].title.length ? treeWindows[0].title : null) !== row.title ||
                !Array.isArray(treeWindows[0]?.elements) || treeWindows[0].elements.length === 0)
                return unavailable("The inspection did not identify one nonempty tree for the selected exact HWND.");
            // The native exact-HWND inspector resolves owner at dispatch, but its
            // tree JSON has HWND only. Confirm the same-PID visible selection and
            // title again, and withhold a changed or unverifiable tree. This is
            // read-only observed identity, not atomic/process-generation authority.
            assertDesktopAdmission("desktop.list_windows");
            const confirmation = normalizeChromeToolResult(await callDesktop("list_windows", { pid, ...workflow }, true));
            const confirmed = chooseWindowsAcquisition(parseWindowsInventory(confirmation), pid, after);
            if (!confirmed || confirmed.hwnd !== row.hwnd || confirmed.title !== row.title)
                return unavailable("The exact HWND, title or owner inventory changed during observation.");
            assertDesktopAdmission("desktop.list_windows");
            const cap = after.max_chars ?? 16_000;
            // Canonical target/owner checks above remain unchanged. Render only
            // before clipping if the existing cap would split a native JSON tree.
            // This is the selected operation view, independent of the outer
            // presentation preference (which may change on an exact retry).
            const compact = mcpExecution && view === "compact" && treeText.length > cap ? projectWindowsSemanticText(treeText) : null;
            const evidence = compact ? boundSemanticLines(compact, cap) : boundedObservationText(treeText, cap);
            return { content: [{ type: "text", text: `Exact target: PID:${pid}, window="${row.hwnd}". Native visible owner inventory matched before and after this separate UIA observation; not an atomic snapshot or new input authority. Use exact selectors with this HWND.\n` + evidence }] };
        }
        catch (error) {
            return unavailable((error instanceof Error ? error.message : String(error)).slice(0, 1000));
        }
    }
    async function appendWindowsScreenshot(primary, window, workflowId) {
        const note = "Native window screenshot requested for the same HWND, observed separately. It may composite owned windows, restore a minimized target or foreground on capture fallback; no strict background guarantee. See scope receipt. Pixels may be stale.";
        let content = [...(primary.content ?? [])];
        try {
            const screenshot = normalizeChromeToolResult(await callDesktop("screenshot", {
                window, ...(typeof workflowId === "string" ? { workflow_id: workflowId } : {}),
            }));
            const receipt = extractTextContent(screenshot);
            if (screenshot.isError === true || !screenshot.content?.some(part => part.type === "image")) {
                content.push({ type: "text", text: "Requested screenshot unavailable; native restore/foreground may already have occurred. " + boundedObservationText(receipt || "Native response contained no image.", 4000) });
                return { ...primary, content };
            }
            content.push({ type: "text", text: note }, ...screenshot.content);
            const combined = { ...primary, content };
            if (Buffer.byteLength(JSON.stringify(combined), "utf8") <= 2 * 1024 * 1024)
                return combined;
            // Preserve the managed path and native receipt if inline media would
            // exceed the combined budget. The existing image_view tool can inspect
            // the exact retained PNG without recapture, even after the action.
            content = [...(primary.content ?? []), { type: "text", text: note + " Inline image exceeds the combined result cap; inspect the retained capture with image_view, not by repeating the action.\n" + boundedObservationText(receipt, 6000) }];
            return { ...primary, content };
        }
        catch (error) {
            content.push({ type: "text", text: "Requested screenshot unavailable; native restore/foreground may already have occurred. " + (error instanceof Error ? error.message : String(error)).slice(0, 1000) + ". Observe the target separately; no action was replayed." });
            return { ...primary, content };
        }
    }
    async function observeWindowsAction(primary, window, after, workflowId, view = "compact", mcpExecution = false) {
        const note = "Original action was not replayed. Fresh UIA evidence is an observation, not proof that the action caused it.";
        if (after.observation === "screenshot")
            return appendWindowsScreenshot({ ...primary, content: [...(primary.content ?? []), { type: "text", text: note }] }, window, workflowId);
        let evidence;
        try {
            const target = { window, ...(typeof workflowId === "string" ? { workflow_id: workflowId } : {}) };
            // winapp get-value returns generic text, which can fall back to
            // the accessible Name when Value is empty. A postcondition must
            // compare the actual UIA Value property, not that fallback.
            const compareValue = after.observation === "value" && after.expected_value !== undefined;
            const nativeResult = normalizeChromeToolResult(await callDesktop(after.observation === "value" ? (compareValue ? "get_property" : "get_value") : "inspect_ui", {
                ...target, ...(after.observation === "value" ? { selector: after.selector, ...(compareValue ? { property: "Value" } : {}) } : {
                    depth: after.depth ?? 6, interactive: after.interactive ?? true,
                    ...(after.hide_disabled !== undefined ? { hide_disabled: after.hide_disabled } : {}),
                    ...(after.hide_offscreen !== undefined ? { hide_offscreen: after.hide_offscreen } : {}),
                }),
            }, view === "compact"));
            const raw = extractTextContent(nativeResult);
            const cap = after.max_chars ?? 16_000;
            const compact = mcpExecution && view === "compact" && after.observation !== "value" && primary.isError !== true && nativeResult.isError !== true && raw.length > cap ? projectWindowsSemanticText(raw, after.observation === "both") : null;
            evidence = nativeResult.isError === true ? "Follow-up observation failed: " + boundedObservationText(raw, 2000) :
                "Fresh exact-HWND " + (after.observation === "value" ? "value" : "tree") + " observation:\n" + (compact ? boundSemanticLines(compact, cap) : boundedObservationText(raw, cap));
            if (after.expected_value !== undefined) {
                let value;
                try {
                    const parsed = JSON.parse(raw);
                    // The pinned native get-property JSON names the exact UIA
                    // property in properties.Value. Missing/unsupported is unknown.
                    // Never match accessible names, diagnostics or generic text.
                    if (parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
                        typeof parsed.elementId === "string" && parsed.elementId.length > 0 &&
                        parsed.properties && typeof parsed.properties === "object" && !Array.isArray(parsed.properties) &&
                        Object.hasOwn(parsed.properties, "Value") && typeof parsed.properties.Value === "string")
                        value = parsed.properties.Value;
                }
                catch { /* unrecognized native response */ }
                evidence += "\nRequested value postcondition: " + (nativeResult.isError === true || typeof value !== "string" ? "unknown" : value === after.expected_value ? "satisfied" : "not satisfied") + ".";
            }
        }
        catch (error) {
            evidence = "Follow-up observation unavailable: " + (error instanceof Error ? error.message : String(error)).slice(0, 1000);
        }
        const observed = { ...primary, content: [...(primary.content ?? []), { type: "text", text: note + "\n" + evidence }] };
        return after.observation === "both" ? appendWindowsScreenshot(observed, window, workflowId) : observed;
    }
    registerRawTool("desktop_call", {
        description: "Call known native UI operations directly: app, window, inspect_ui, capture, click, scroll. Bridge maintenance: status, refresh, restart (native engine, not host connector). macOS uses see/press/type; Windows uses screenshot/send_keys/set_value. Use exact observed window/snapshot IDs. Agent semantic reads show usable IDs/selectors and state; request presentation:full for native diagnostics or exact geometry. On supported exact-target actions, after:true returns a fresh bounded tree in one call; choose after object for explicit visual/postcondition evidence. Windows inspect_ui can include_screenshot:true for an exact HWND. Find complete live native names with capabilities({domain:\"desktop\",view:\"names\"}) and unfamiliar schemas by exact operation. Prefer browser_call for web. Omit output paths for temporary managed captures; explicit paths remain caller-owned.",
        inputSchema: {
            operation: z.string().min(1).max(160).describe("Çağrılacak desktop operation adı"),
            arguments: z.record(z.string(), z.unknown()).default({}).describe("Seçilen operation'ın güncel giriş şemasına uyan argümanlar"),
        },
        // Native desktop captures can return MCP image blocks. A text-only
        // outputSchema makes clients favor structuredContent and omit media.
        annotations: {
            title: "Desktop operation çağır",
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: false,
        },
    }, async (input) => admissionEpoch.run(pauseCount(), async () => {
        const prepared = turnBudgetController?.prepareInvocation
            ? await turnBudgetController.prepareInvocation("desktop_call", input)
            : { input, firstNotice: false, waitClamped: false };
        const { operation, arguments: operationArguments } = prepared.input;
        let result;
        try {
            if (operation === "status") {
                if (Object.keys(operationArguments ?? {}).length > 0)
                    throw new Error("desktop status arguments kabul etmez.");
                result = desktopTextResult(formatDesktopStatus(await bridge.status()));
            }
            else if (!agentAccess.desktop) {
                throw new Error("Desktop automation access is disabled in Control Center.");
            }
            else if (operation === "refresh") {
                if (Object.keys(operationArguments ?? {}).length > 0)
                    throw new Error("desktop refresh arguments kabul etmez.");
                assertDesktopAdmission("desktop.refresh");
                const tools = await bridge.listTools(true);
                snapshotTargets.clear();
                result = desktopTextResult(`${resolvedDesktopLabel} tool catalog refreshed: ${tools.length} bounded tools.`);
            }
            else if (operation === "restart") {
                if (Object.keys(operationArguments ?? {}).length > 0)
                    throw new Error("desktop restart arguments kabul etmez.");
                assertDesktopAdmission("desktop.restart");
                result = await withMutationLocks(["desktop"], async () => {
                    assertDesktopAdmission("desktop.restart");
                    await bridge.restart();
                    snapshotTargets.clear();
                    // Peekaboo restart has already refreshed and validated its
                    // replacement catalog; winapp resolves the pinned binary.
                    const tools = await bridge.listTools(false);
                    return desktopTextResult(`${resolvedDesktopLabel} engine refreshed: ${tools.length} bounded tools available.`);
                });
            }
            else {
                assertDesktopAdmission(`desktop.${operation}`);
                const args = { ...(operationArguments ?? {}) };
                if (!isPeekaboo && ["see", "screenshot"].includes(operation) && Object.hasOwn(args, "pixels_only"))
                    throw new Error("pixels_only is a macOS see option. Windows screenshot can target an exact HWND but may composite owned windows or restore/foreground on fallback; it is not a strict exact-window background capture.");
                if (isPeekaboo && operation === "see" && Object.hasOwn(args, "pixels_only")) {
                    if (typeof args.pixels_only !== "boolean")
                        throw new Error("Desktop see pixels_only must be a boolean.");
                    if (args.pixels_only === false)
                        delete args.pixels_only;
                }
                if (isPeekaboo && operation === "see" && args.resolution_cap !== undefined && args.pixels_only !== true)
                    throw new Error("Desktop see resolution_cap requires pixels_only:true.");
                if (isPeekaboo && operation === "see" && args.pixels_only === true) {
                    // Validate before the foreground/target-title wrappers can act.
                    const still = stillCaptureSchema.parse(args);
                    result = await withMutationLocks(["desktop"], () => captureExactStill(still));
                    return turnBudgetController?.decorateResult ? turnBudgetController.decorateResult(result, prepared) : result;
                }
                let foregroundCapture = false;
                if (isPeekaboo && operation === "see" && Object.hasOwn(args, "foreground")) {
                    if (typeof args.foreground !== "boolean")
                        throw new Error("Desktop see foreground must be a boolean.");
                    foregroundCapture = args.foreground;
                    delete args.foreground;
                    if (foregroundCapture && (typeof args.app_target !== "string" || !/^PID:[1-9]\d{0,9}$/u.test(args.app_target) || Number(args.app_target.slice(4)) > 2147483647 ||
                        !Number.isInteger(args.window_id) || Number(args.window_id) < 1 || Number(args.window_id) > 4294967295 || args.snapshot !== undefined))
                        throw new Error("Foreground capture requires exact app_target PID:<number>, window_id and a new snapshot.");
                }
                const knownSnapshot = isPeekaboo && followupOperations.has(operation) ? snapshotTarget(args.snapshot) : undefined;
                if (knownSnapshot) {
                    if (args.pid !== undefined && args.pid !== knownSnapshot.pid ||
                        args.window_id !== undefined && args.window_id !== knownSnapshot.window_id)
                        throw new Error("Explicit target conflicts with the observed snapshot.");
                    // Unlike click's consistency-check PID, the native type/press
                    // schemas treat process targeting as an alternative dispatch
                    // path. Do not add it to a background snapshot operation.
                    if (operation === "click" && args.pid === undefined)
                        args.pid = knownSnapshot.pid;
                }
                let windowsView = "compact";
                let windowsIncludeScreenshot = false;
                if (!isPeekaboo && (windowsCompactObservations.has(operation) || windowsFollowupOperations.has(operation))) {
                    if (Object.hasOwn(args, "view")) {
                        if (args.view !== "compact" && args.view !== "full")
                            throw new Error("Windows desktop view must be compact or full.");
                        windowsView = args.view;
                        delete args.view;
                    }
                    if (operation === "inspect_ui" && Object.hasOwn(args, "include_screenshot")) {
                        if (typeof args.include_screenshot !== "boolean")
                            throw new Error("Windows include_screenshot must be a boolean.");
                        windowsIncludeScreenshot = args.include_screenshot;
                        delete args.include_screenshot;
                        if (windowsIncludeScreenshot && (!exactWindowsTarget(args) || args.selector !== undefined || args.ancestors !== undefined))
                            throw new Error("Windows include_screenshot requires only an exact HWND target, without selector or ancestors.");
                    }
                }
                let windowsAcquire;
                if (!isPeekaboo && operation === "list_windows" && Object.hasOwn(args, "after")) {
                    if (!Number.isSafeInteger(args.pid) || Number(args.pid) < 1 || Number(args.pid) > 2147483647 ||
                        args.app !== undefined || args.window !== undefined || args.show_hidden === true)
                        throw new Error("Windows list_windows after requires an exact numeric PID and visible inventory; omit app/window aliases and show_hidden.");
                    windowsAcquire = windowsAcquireSchema.parse(args.after === true ? {} : args.after);
                    if (windowsAcquire.window !== undefined && !exactHwndNumber(windowsAcquire.window))
                        throw new Error("Exact HWND exceeds safe native numeric identity.");
                    delete args.after;
                }
                let macWindowAfter;
                if (isPeekaboo && operation === "window" && Object.hasOwn(args, "after")) {
                    if (args.action !== "list" || typeof args.app !== "string" || !/^PID:[1-9]\d{0,9}$/u.test(args.app) || Number(args.app.slice(4)) > 2147483647 ||
                        Object.keys(args).some(key => !["action", "app", "after", "foreground"].includes(key)) ||
                        (args.foreground !== undefined && args.foreground !== false))
                        throw new Error("Mac window after requires action:list and exact app PID:<id>. Omit other filters and foreground activation.");
                    macWindowAfter = appAfterSchema.parse(args.after === true ? {} : args.after);
                    delete args.after;
                    delete args.foreground;
                }
                let appAfter;
                if (isPeekaboo && operation === "app" && Object.hasOwn(args, "after")) {
                    if (args.action !== "launch" || args.waitForWindow === false || args.all === true ||
                        [args.name, args.bundleId].filter(value => typeof value === "string" && value.trim()).length !== 1)
                        throw new Error("Desktop app after requires launch with one app selector and waitForWindow not false.");
                    appAfter = appAfterSchema.parse(args.after === true ? {} : args.after);
                    delete args.after;
                    args.waitForWindow = true;
                }
                let after;
                let windowsAfter;
                const directMacTarget = isPeekaboo ? exactMacTarget(args) : undefined;
                const sameWindowSnapshotAction = Boolean(knownSnapshot) && (operation !== "drag" || (args.foreground !== true && args.to_app === undefined));
                if (!isPeekaboo && Object.hasOwn(args, "after")) {
                    if (!windowsFollowupOperations.has(operation) || !exactWindowsTarget(args))
                        throw new Error("Windows after requires a supported action and exact HWND, without app or pid aliases.");
                    windowsAfter = windowsAfterSchema.parse(args.after === true ? {} : args.after);
                    delete args.after;
                }
                if (Object.hasOwn(args, "after")) {
                    if (!isPeekaboo || !followupOperations.has(operation))
                        throw new Error("Desktop after requires a supported exact-target action.");
                    const supplied = args.after === true ? {} : args.after;
                    if (!supplied || typeof supplied !== "object" || Array.isArray(supplied))
                        throw new Error("Desktop after requires true or an object.");
                    const inferredTarget = knownSnapshot ?? directMacTarget;
                    after = afterSchema.parse({
                        ...(inferredTarget ? { pid: inferredTarget.pid, window_id: inferredTarget.window_id } : {}),
                        ...supplied,
                    });
                    if (knownSnapshot && (after.pid !== knownSnapshot.pid || after.window_id !== knownSnapshot.window_id))
                        throw new Error("Follow-up target conflicts with the observed snapshot.");
                    delete args.after;
                    const hasReference = [args.snapshot, args.coordinate_reference].some(value => typeof value === "string" && value.trim());
                    const matchingPid = (args.pid ?? knownSnapshot?.pid) === after.pid;
                    const matchingWindow = args.window_id === after.window_id;
                    if ((operation === "click" && (!matchingPid || !hasReference)) ||
                        ((operation === "type" || operation === "press") && (!matchingPid || (!hasReference && !matchingWindow) || (args.window_id !== undefined && !matchingWindow))) ||
                        (operation === "scroll" && !hasReference) ||
                        (snapshotOnlyActions.has(operation) && !sameWindowSnapshotAction) ||
                        (operation === "paste" && (!directMacTarget || directMacTarget.pid !== after.pid || directMacTarget.window_id !== after.window_id)))
                        throw new Error("Desktop after requires an explicit matching target (PID/window or known exact-window snapshot as supported by the operation).");
                }
                result = await withMutationLocks(["desktop"], async () => {
                    assertDesktopAdmission(`desktop.${operation}`);
                    // Validate wrapper before any mutation. The native operation owns
                    // its exact target admission and dispatch guards.
                    if (isPeekaboo && (operation === "see" || operation === "inspect_ui") && Object.hasOwn(args, "target_title")) {
                        const title = args.target_title;
                        if (typeof title !== "string" || !title.trim() || title.length > 300 || /[\r\n"]/u.test(title) ||
                            typeof args.app_target !== "string" || !args.app_target.trim() || args.window_id !== undefined || args.snapshot !== undefined)
                            throw new Error("target_title requires app_target and a single exact title, without window_id or snapshot.");
                        assertDesktopAdmission("desktop.window");
                        const inventory = normalizeChromeToolResult(await dispatchDesktop("window", { action: "list", app: args.app_target }));
                        const parsed = parseMacWindowInventory(inventory);
                        const match = chooseMacWindow(parsed, title);
                        if (!parsed || !match || (/^PID:/u.test(args.app_target) && args.app_target !== "PID:" + parsed.pid))
                            throw new Error("Exact titled AX window was not uniquely resolved. Use a fresh window inventory and explicit PID/window ID; no action was taken.");
                        args.app_target = "PID:" + parsed.pid;
                        args.window_id = match.id;
                        delete args.target_title;
                        assertDesktopAdmission(operation === "see" ? "desktop.see" : "desktop.inspect_ui");
                    }
                    let focusReceipt;
                    if (foregroundCapture) {
                        await assertExplicitOutput(args.path);
                        focusReceipt = normalizeChromeToolResult(await callDesktop("window", { action: "focus", app: args.app_target, window_id: args.window_id }));
                        if (focusReceipt.isError === true || !/^\[ok\] Focused window /u.test(extractTextContent(focusReceipt)))
                            return { ...focusReceipt, isError: true, structuredContent: { text: extractTextContent(focusReceipt) + "\n\nExact window focus was not confirmed; capture was not taken. Do not blindly retry the focus." }, content: [...(focusReceipt.content ?? []), { type: "text", text: "Exact window focus was not confirmed; capture was not taken. Do not blindly retry the focus." }] };
                    }
                    if (windowsAcquire)
                        assertDesktopAdmission("desktop.list_windows");
                    if (macWindowAfter)
                        assertDesktopAdmission("desktop.window");
                    let normalized;
                    try {
                        normalized = normalizeChromeToolResult(await callDesktop(operation, args, !isPeekaboo && windowsCompactObservations.has(operation) && windowsView === "compact"));
                    }
                    catch (error) {
                        if (!isPeekaboo && windowsFollowupOperations.has(operation) && exactWindowsHandle(args.window) && args.app === undefined && args.pid === undefined &&
                            error instanceof Error && /^(?:Microsoft winapp failed:|Microsoft winapp returned invalid JSON|Clipboard text was set, but paste input failed:)/u.test(error.message)) {
                            // Native dispatch may already have occurred. Do not resend.
                            normalized = await observeWindowsAction({ isError: true, content: [{ type: "text", text: "Native action outcome may be uncertain: " + error.message.slice(0, 2000) }] }, args.window, windowsAfter ?? { observation: "tree" }, args.workflow_id, windowsView);
                            return normalized;
                        }
                        if (!focusReceipt)
                            throw error;
                        const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
                        const guidance = /axElementNotFound|accessible window for PID|AX tree incomplete|accessibility element for window ID/u.test(message)
                            ? "\n" + unavailableWindowGuidance : "";
                        const note = "Window focus completed, but the subsequent capture was unavailable. Observe the window separately; focus was not repeated.\nCapture error: " + message + guidance;
                        return { ...focusReceipt, isError: true, content: [{ type: "text", text: note }, ...(focusReceipt.content ?? [])], structuredContent: { text: note + "\n\n" + extractTextContent(focusReceipt) } };
                    }
                    if (macWindowAfter)
                        return observeListedMacWindow(normalized, macWindowAfter, Number(String(args.app).slice(4)));
                    if (appAfter) {
                        try {
                            normalized = await observeLaunchedApp(normalized, appAfter, args);
                        }
                        catch {
                            normalized = { ...normalized, content: [...(normalized.content ?? []), { type: "text", text: "Launch receipt retained. First AX observation could not be packaged; launch was not replayed." }] };
                        }
                    }
                    if (windowsAcquire)
                        return observeWindowsAcquisition(normalized, args, windowsAcquire, windowsView, activeAgentExecution() === "mcp");
                    if (!isPeekaboo && windowsIncludeScreenshot && normalized.isError !== true && exactWindowsHandle(args.window))
                        normalized = await appendWindowsScreenshot(normalized, args.window, args.workflow_id);
                    if (!isPeekaboo && windowsAfter && exactWindowsHandle(args.window)) {
                        normalized = await observeWindowsAction(normalized, args.window, windowsAfter, args.workflow_id, windowsView, activeAgentExecution() === "mcp");
                    }
                    if (isPeekaboo && operation === "window" && args.action === "list" && extractTextContent(normalized).includes("pixels_only (no_matching_accessibility_window")) {
                        normalized = { ...normalized, content: [...(normalized.content ?? []), { type: "text", text: "Window inventory caveat: ON-SCREEN on a pixels_only/no_matching_accessibility_window row does not establish current visibility or AX eligibility. For an exact visual read without AX use see with pixels_only:true, app_target:\"PID:<id>\" and the observed window_id. " + unavailableWindowGuidance }] };
                    }
                    if (focusReceipt)
                        normalized = { ...normalized, content: [...(normalized.content ?? []), { type: "text", text: "Exact window focus completed before capture. The screenshot is a compositor observation; check visible state against the fresh tree when necessary." }] };
                    // A dispatched-but-unverified action is not necessarily a failure.
                    // When the caller already provided an exact window and PID, return
                    // a fresh bounded tree automatically, without replay or claiming
                    // the observation proves causality. Snapshot-only calls can supply
                    // an explicit after target to obtain the same behavior.
                    const ambiguous = /^\[ambiguous\]/u.test(extractTextContent(normalized));
                    if (!after && isPeekaboo && followupOperations.has(operation) && ambiguous &&
                        (snapshotOnlyActions.has(operation) ? sameWindowSnapshotAction : knownSnapshot || directMacTarget)) {
                        const exact = afterSchema.safeParse({ pid: knownSnapshot?.pid ?? directMacTarget?.pid, window_id: knownSnapshot?.window_id ?? directMacTarget?.window_id, observation: "tree" });
                        if (exact.success)
                            after = exact.data;
                    }
                    if (after && (normalized.isError !== true || ambiguous)) {
                        try {
                            normalized = await observeAfterAction(normalized, after);
                        }
                        catch {
                            // Never replace an admitted action receipt with a follow-up
                            // exception that might invite the caller to repeat the action.
                            normalized = { ...normalized, content: [...(normalized.content ?? []), { type: "text", text: "Follow-up could not be packaged. The original action was not replayed; observe the exact window separately." }] };
                        }
                    }
                    if (isPeekaboo && (operation === "see" || operation === "inspect_ui")) {
                        rememberSnapshot(normalized, args);
                        if (normalized.isError !== true && typeof args.app_target === "string" && /^PID:[1-9]\d*$/u.test(args.app_target) && Number.isSafeInteger(args.window_id))
                            normalized = { ...normalized, content: [...(normalized.content ?? []), { type: "text", text: "Exact target: " + args.app_target + ", window_id=" + args.window_id + ". Reuse its snapshot; after:true requests a fresh tree." }] };
                    }
                    // Preserve native image blocks as the canonical MCP response.
                    // A parallel text-only structuredContent caused the actual
                    // connected app to surface only the screenshot's filePath.
                    return normalized;
                });
            }
        }
        catch (error) {
            let message = error instanceof Error ? error.message : String(error);
            // Only enhance explicit pre-dispatch native validation failures.
            // Do not suggest repeating an action after an uncertain dispatch.
            if (/^(?:winapp tool is not allowed:|Peekaboo aracı Equinox Local allowlist'inde değil:|Peekaboo MCP aracı bulunamadı:)/u.test(message)) {
                try {
                    const choices = suggestCapabilityNames("desktop", await listDesktopOperations(), operation);
                    message += "\nNo action was taken." + (choices.length ? " Available alternatives: " + choices.join(", ") + "." : "") +
                        " Search capabilities({query:" + JSON.stringify(operation) + "}) for the current platform.";
                }
                catch { /* retain the native rejection */ }
                error = new Error(message, { cause: error });
            }
            else if (/^(?:winapp argument is not supported:|winapp argument is required:|winapp [a-z_]+ is invalid\.)/u.test(message)) {
                try {
                    const descriptor = await discovery.describe(operation);
                    const schema = descriptor.inputSchema;
                    const fields = Object.keys((schema.properties ?? {}));
                    const invalid = message.match(/^winapp argument is not supported: (.+)$/u)?.[1];
                    const alternatives = invalid ? suggestCapabilityNames("desktop", fields.map(name => ({ name })), invalid) : [];
                    message += "\nNo action was taken." + (alternatives.length ? " Did you mean " + alternatives.join(", ") + "?" : "") +
                        " Current fields: " + fields.join(", ") + ". Current schema: capabilities(" + JSON.stringify({ domain: "desktop", operation }) + ").";
                }
                catch { /* retain the original native validation failure */ }
                error = new Error(message, { cause: error });
            }
            const isWindowObservation = operation === "see" || operation === "inspect_ui" || (operation === "window" && operationArguments?.action === "focus");
            result = errorResult(isPeekaboo && isWindowObservation && /axElementNotFound|accessible window for PID|AX tree incomplete|accessibility element for window ID/u.test(message)
                ? new Error(message + "\n\n" + unavailableWindowGuidance, { cause: error }) : error);
        }
        return turnBudgetController?.decorateResult
            ? turnBudgetController.decorateResult(result, prepared)
            : result;
    }), { mcpExposed: true, capability: false, pauseGuard: false });
    return discovery;
}
export const __test = Object.freeze({ formatDesktopStatus, DESKTOP_BRIDGE_OPERATIONS });
