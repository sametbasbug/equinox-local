import fs from "node:fs/promises";
import { constants as fileConstants } from "node:fs";
import { inspectImageBuffer } from "./equinox-local-image-tools.js";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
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
        status.serverStatus ? `Peekaboo server durumu:\n${status.serverStatus}` : null,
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
export function registerDesktopGatewayTools({ registerRawTool, z, agentAccess, desktopBridge = null, peekabooBridge = null, desktopLabel = null, desktopScreenshotRoot, withMutationLocks, normalizeChromeToolResult, extractTextContent, textResult, errorResult, assertMutationAllowed = () => { }, turnBudgetController = null, }) {
    const bridge = (desktopBridge ?? peekabooBridge);
    if (!bridge)
        throw new Error("Desktop bridge is required.");
    const resolvedDesktopLabel = desktopLabel ?? bridge.label ?? "Desktop";
    const isPeekaboo = resolvedDesktopLabel === "macOS desktop";
    // WindowServer can retain a hidden window while macOS exposes no AX window.
    // In the pinned engine the list may still report ON-SCREEN. Activation alone
    // does not reopen a close-to-tray window; do not retry an impossible focus.
    const unavailableWindowGuidance = "If the window is hidden or closed to tray, reopen the exact application/window using its normal reopen action (for an installed macOS app, open -a with its verified bundle path), then refresh the window inventory. App focus alone may not reopen it. Do not restart the bridge or retry a mutation merely because AX evidence is missing.";
    const followupOperations = new Set(["click", "type", "press", "scroll"]);
    const windowsFollowupOperations = new Set(["click", "invoke", "set_value", "paste", "send_keys", "scroll", "scroll_into_view"]);
    const exactWindowsHandle = (value) => typeof value === "string" && /^(?:0x[0-9a-f]{1,16}|[1-9][0-9]{0,18})$/iu.test(value);
    const windowsAfterSchema = z.object({
        observation: z.enum(["tree", "value"]).default("tree"),
        selector: z.string().min(1).max(1000).optional(),
    }).strict().superRefine((value, ctx) => {
        if (value.observation === "value" && !value.selector)
            ctx.addIssue({ code: "custom", message: "Value observation requires an exact UIA selector." });
        if (value.observation === "tree" && value.selector)
            ctx.addIssue({ code: "custom", message: "Selector is only valid for value observation." });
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
    async function assertExplicitOutput(target) {
        if (typeof target !== "string" || !target.trim())
            return;
        const expanded = target.startsWith("~/") || target.startsWith("~\\") ? path.join(os.homedir(), target.slice(2)) : target;
        const resolved = path.resolve(expanded);
        if (isWithin(desktopScreenshotRoot, resolved) || isWithin(desktopScreenshotRoot, await resolveOutputLocation(resolved))) {
            throw new Error("desktop-screenshots is reserved for automatic temporary captures. Omit the output path, or choose a durable location outside this directory.");
        }
    }
    async function callDesktop(operation, args) {
        const field = outputField(operation);
        if (!field)
            return bridge.callTool(operation, args);
        // Explicit destinations remain entirely caller-owned. Only the generated
        // capture directory carries the runtime ownership marker.
        await assertExplicitOutput(args[field]);
        if (operation === "capture")
            await assertExplicitOutput(args.video_out);
        if (args[field] !== undefined && args[field] !== "")
            return bridge.callTool(operation, args);
        await assertDesktopScreenshotRoot(desktopScreenshotRoot);
        const directory = path.join(desktopScreenshotRoot, `capture-${Date.now()}-${randomUUID()}`);
        await fs.mkdir(directory, { mode: 0o700 });
        await fs.writeFile(path.join(directory, DESKTOP_CAPTURE_MARKER), DESKTOP_CAPTURE_MARKER_CONTENT, { flag: "wx", mode: 0o600 });
        const destination = path.join(directory, operation === "capture" ? "frames" : "screenshot.png");
        if (operation === "capture")
            await fs.mkdir(destination, { mode: 0o700 });
        const raw = await bridge.callTool(operation, { ...args, [field]: destination });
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
                        const handle = await fs.open(file, fileConstants.O_RDONLY | (process.platform === "win32" ? 0 : fileConstants.O_NOFOLLOW) | (fileConstants.O_NONBLOCK ?? 0));
                        try {
                            const stat = await handle.stat();
                            if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > 1024 * 1024)
                                throw new Error("Capture preview exceeds cap.");
                            // On Windows the open may follow a link. Validate the current
                            // pathname against this already-open descriptor before reading.
                            const expected = await fs.lstat(file);
                            if (!expected.isFile() || expected.isSymbolicLink() || expected.nlink !== 1 ||
                                stat.dev !== expected.dev || stat.ino !== expected.ino ||
                                path.relative(file, await fs.realpath(file)) !== "")
                                continue;
                            const data = Buffer.alloc(stat.size + 1);
                            let bytes = 0;
                            while (bytes < data.length) {
                                const result = await handle.read(data, bytes, data.length - bytes, bytes);
                                if (!result.bytesRead)
                                    break;
                                bytes += result.bytesRead;
                            }
                            const after = await handle.stat();
                            if (bytes !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs)
                                throw new Error("Capture preview changed.");
                            const png = data.subarray(0, bytes), info = inspectImageBuffer(png);
                            if (info.mimeType === "image/png" && info.width * info.height <= 4_000_000) {
                                if (name === "keep-0001.png") {
                                    content = content.filter(part => part.type !== "image");
                                    content.push({ type: "text", text: "Preview: the single retained frame, without empty contact-sheet cells." });
                                }
                                content.push({ type: "image", data: png.toString("base64"), mimeType: "image/png" });
                                break;
                            }
                        }
                        finally {
                            await handle.close();
                        }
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
        observation: z.enum(["tree", "region", "window", "none"]).default("tree"),
        roi: z.string().max(100).optional().describe("Exact window-local x,y,width,height in logical points; required for region."),
    }).strict().superRefine((value, ctx) => {
        if (value.observation === "none" && !value.predicates)
            ctx.addIssue({ code: "custom", message: "Provide predicates or an observation." });
        if (value.observation === "region") {
            const parts = value.roi?.split(",").map(part => part.trim());
            if (parts?.length !== 4 || parts.some(part => !/^\d+(?:\.\d+)?$/u.test(part)) ||
                parts.some(part => !Number.isFinite(Number(part)) || Number(part) > 32768) || Number(parts[2]) <= 0 || Number(parts[3]) <= 0)
                ctx.addIssue({ code: "custom", message: "Region requires valid nonnegative x,y and positive width,height." });
        }
        else if (value.roi !== undefined)
            ctx.addIssue({ code: "custom", message: "ROI is only valid with region observation." });
    });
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
        if (isPeekaboo && tool.name === "window")
            result = { ...result, description: result.description + " A pixels_only/no_matching_accessibility_window row is not proof of visible or actionable UI, even if the native inventory says ON-SCREEN. For a hidden app, explicitly reopen it before refreshing the inventory. Use the app bundle ID or PID if its display name is unavailable." };
        if (isPeekaboo && (tool.name === "see" || tool.name === "inspect_ui"))
            result = { ...result, description: result.description + " Hidden/closed-to-tray windows may have no AX identity. Reopen the exact app if necessary; app focus alone may not reveal it." };
        if (isPeekaboo && tool.name === "see") {
            const schema = result.inputSchema;
            const properties = (schema.properties ?? {});
            result = { ...result, description: result.description + " Background window pixels may be stale even with fresh=true (which refreshes the AX tree only). For layout-sensitive validation, foreground=true explicitly focuses the exact PID/window before a new capture. No implicit focus or retry.",
                inputSchema: { ...schema, properties: { ...properties, foreground: { type: "boolean", default: false, description: "Focus the exact app_target PID:<number> and window_id once before capturing. Requires a new snapshot; do not reuse an existing snapshot. Changes the foreground window only when true." } } } };
        }
        if (!isPeekaboo && windowsFollowupOperations.has(tool.name)) {
            const schema = result.inputSchema, properties = (schema.properties ?? {});
            const { $schema: _, ...definition } = z.toJSONSchema(windowsAfterSchema);
            return { ...result, description: result.description + " Optional after observes the same exact HWND via a bounded UIA tree or exact selector value. Native dispatch errors on exact HWNDs automatically include a fresh tree when available; never replay the action.",
                inputSchema: { ...schema, properties: { ...properties, after: definition } } };
        }
        if (isPeekaboo && followupOperations.has(tool.name)) {
            const schema = result.inputSchema;
            const properties = (schema.properties ?? {});
            const after = z.toJSONSchema(afterSchema);
            // This is Local's optional wrapper field, not a new native tool.
            const { $schema: _, ...definition } = after;
            return { ...result, description: result.description + " Optional after: verify postconditions or observe the exact PID/window in the same call. Click requires matching pid and snapshot/reference; type/press require matching pid and exact window or snapshot; scroll requires snapshot/reference. Never repeats the action.",
                inputSchema: { ...schema, properties: { ...properties, after: definition } } };
        }
        return result;
    };
    const desktopTextResult = (text) => ({
        ...textResult(text),
        structuredContent: { text },
    });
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
            if (!tool)
                throw new Error(`desktop capability kataloğunda operation bulunamadı: ${operation}`);
            return { domain: "desktop", ...describeTool(tool) };
        },
    });
    async function observeAfterAction(primary, after) {
        const original = extractTextContent(primary);
        const ambiguous = /^\[ambiguous\]/u.test(original);
        const notes = [];
        let verificationSatisfied = false;
        let verificationMetadata;
        if (after.predicates) {
            try {
                const verification = normalizeChromeToolResult(await bridge.callTool("verify_state", {
                    pid: after.pid, window_id: after.window_id, predicates: after.predicates, timeout_ms: 1500, stable_samples: 2, final_screenshot: false,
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
                notes.push("Requested postcondition on exact PID/window:\n" + evidence.slice(0, 6000));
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
                const target = { app_target: "PID:" + after.pid, window_id: after.window_id, fresh: true, max_depth: 24, max_elements: 160 };
                observation = normalizeChromeToolResult(await callDesktop(after.observation === "tree" ? "inspect_ui" : "see", {
                    ...target, ...(after.observation === "region" ? { roi: after.roi } : {}),
                }));
                if (observation.isError === true)
                    notes.push("Follow-up observation did not succeed.");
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
            return { ...primaryMetadata, content: [{ type: "text", text: content[0].text + "\nFollow-up observation exceeded the output cap; request a smaller region or tree. The action was not replayed." }] };
        }
        return combined;
    }
    async function observeWindowsAction(primary, window, after, workflowId) {
        const note = "Original action was not replayed. Fresh UIA evidence is an observation, not proof that the action caused it.";
        let evidence;
        try {
            const target = { window, ...(typeof workflowId === "string" ? { workflow_id: workflowId } : {}) };
            const result = normalizeChromeToolResult(await callDesktop(after.observation === "value" ? "get_value" : "inspect_ui", {
                ...target, ...(after.observation === "value" ? { selector: after.selector } : { depth: 6, interactive: true }),
            }));
            const raw = extractTextContent(result);
            evidence = result.isError === true ? "Follow-up observation failed: " + raw.slice(0, 2000) :
                "Fresh exact-HWND " + after.observation + " observation:\n" + raw.slice(0, 16000) + (raw.length > 16000 ? "\n[Observation truncated]" : "");
        }
        catch (error) {
            evidence = "Follow-up observation unavailable: " + (error instanceof Error ? error.message : String(error)).slice(0, 1000);
        }
        return { ...primary, content: [...(primary.content ?? []), { type: "text", text: note + "\n" + evidence }] };
    }
    registerRawTool("desktop_call", {
        description: "Platform desktop operation çağırır; bilinen operation için doğrudan çağır. macOS Peekaboo: window(action:list,app), see(app_target,window_id), click(on,snapshot,pid,after?), inspect_ui for text without images, see(roi) for an exact-window region, capture(mode:window,pid,duration_seconds) for short visual transitions with changed frames and a contact sheet, press, type. Optional after for click/type/press/scroll verifies or observes the specified exact PID/window without replay; prefer tree unless layout matters. Ambiguous macOS actions with explicit pid and window_id automatically include a fresh bounded tree. This is observation, not proof of causality. Windows pinned Microsoft winapp: capture(window,duration_seconds,sample_fps) samples an exact HWND with changed frames; optional after observes an exact HWND after supported actions, and uncertain native dispatch errors include a bounded fresh tree without replay. Discover exact platform-specific operations when unfamiliar. Use capabilities(domain:desktop,operation:...) for exact schemas. Prefer browser_call for web content. Omit screenshot paths for temporary Workspace captures; explicit paths outside desktop-screenshots remain caller-owned.",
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
    }, async (input) => {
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
                assertMutationAllowed("desktop.refresh");
                const tools = await bridge.listTools(true);
                result = desktopTextResult(`${resolvedDesktopLabel} tool catalog refreshed: ${tools.length} bounded tools.`);
            }
            else if (operation === "restart") {
                if (Object.keys(operationArguments ?? {}).length > 0)
                    throw new Error("desktop restart arguments kabul etmez.");
                assertMutationAllowed("desktop.restart");
                result = await withMutationLocks(["desktop"], async () => {
                    await bridge.restart();
                    const tools = await bridge.listTools(true);
                    return desktopTextResult(`${resolvedDesktopLabel} engine refreshed: ${tools.length} bounded tools available.`);
                });
            }
            else {
                assertMutationAllowed(`desktop.${operation}`);
                const args = { ...(operationArguments ?? {}) };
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
                let after;
                let windowsAfter;
                if (!isPeekaboo && Object.hasOwn(args, "after")) {
                    if (!windowsFollowupOperations.has(operation) || !exactWindowsHandle(args.window) || args.app !== undefined || args.pid !== undefined)
                        throw new Error("Windows after requires a supported action and exact HWND, without app or pid aliases.");
                    windowsAfter = windowsAfterSchema.parse(args.after);
                    delete args.after;
                }
                if (Object.hasOwn(args, "after")) {
                    if (!isPeekaboo || !followupOperations.has(operation))
                        throw new Error("Desktop after is supported only for macOS click, type, press and scroll.");
                    after = afterSchema.parse(args.after);
                    delete args.after;
                    const hasReference = [args.snapshot, args.coordinate_reference].some(value => typeof value === "string" && value.trim());
                    const matchingPid = args.pid === after.pid;
                    const matchingWindow = args.window_id === after.window_id;
                    if ((operation === "click" && (!matchingPid || !hasReference)) ||
                        ((operation === "type" || operation === "press") && (!matchingPid || (!hasReference && !matchingWindow) || (args.window_id !== undefined && !matchingWindow))) ||
                        (operation === "scroll" && !hasReference))
                        throw new Error("Desktop after requires an explicit matching target (PID/window or snapshot/reference as supported by the operation).");
                }
                result = await withMutationLocks(["desktop"], async () => {
                    // Validate wrapper before any mutation. The native operation owns
                    // its exact target admission and dispatch guards.
                    let focusReceipt;
                    if (foregroundCapture) {
                        await assertExplicitOutput(args.path);
                        focusReceipt = normalizeChromeToolResult(await callDesktop("window", { action: "focus", app: args.app_target, window_id: args.window_id }));
                        if (focusReceipt.isError === true || !/^\[ok\] Focused window /u.test(extractTextContent(focusReceipt)))
                            return { ...focusReceipt, isError: true, structuredContent: { text: extractTextContent(focusReceipt) + "\n\nExact window focus was not confirmed; capture was not taken. Do not blindly retry the focus." }, content: [...(focusReceipt.content ?? []), { type: "text", text: "Exact window focus was not confirmed; capture was not taken. Do not blindly retry the focus." }] };
                    }
                    let normalized;
                    try {
                        normalized = normalizeChromeToolResult(await callDesktop(operation, args));
                    }
                    catch (error) {
                        if (!isPeekaboo && windowsFollowupOperations.has(operation) && exactWindowsHandle(args.window) && args.app === undefined && args.pid === undefined &&
                            error instanceof Error && /^(?:Microsoft winapp failed:|Microsoft winapp returned invalid JSON|Clipboard text was set, but paste input failed:)/u.test(error.message)) {
                            // Native dispatch may already have occurred. Do not resend.
                            normalized = await observeWindowsAction({ isError: true, content: [{ type: "text", text: "Native action outcome may be uncertain: " + error.message.slice(0, 2000) }] }, args.window, windowsAfter ?? { observation: "tree" }, args.workflow_id);
                            return { ...normalized, structuredContent: { text: extractTextContent(normalized) } };
                        }
                        if (!focusReceipt)
                            throw error;
                        const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
                        const guidance = /axElementNotFound|accessible window for PID|AX tree incomplete|accessibility element for window ID/u.test(message)
                            ? "\n" + unavailableWindowGuidance : "";
                        const note = "Window focus completed, but the subsequent capture was unavailable. Observe the window separately; focus was not repeated.\nCapture error: " + message + guidance;
                        return { ...focusReceipt, isError: true, content: [{ type: "text", text: note }, ...(focusReceipt.content ?? [])], structuredContent: { text: note + "\n\n" + extractTextContent(focusReceipt) } };
                    }
                    if (!isPeekaboo && windowsAfter && exactWindowsHandle(args.window)) {
                        normalized = await observeWindowsAction(normalized, args.window, windowsAfter, args.workflow_id);
                    }
                    if (isPeekaboo && operation === "window" && args.action === "list" && extractTextContent(normalized).includes("pixels_only (no_matching_accessibility_window")) {
                        normalized = { ...normalized, content: [...(normalized.content ?? []), { type: "text", text: "Window inventory caveat: ON-SCREEN on a pixels_only/no_matching_accessibility_window row does not establish current visibility or AX eligibility. The native no_elements suggestion may not be available in the MCP see schema. " + unavailableWindowGuidance }] };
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
                        typeof args.pid === "number" && typeof args.window_id === "number") {
                        const exact = afterSchema.safeParse({ pid: args.pid, window_id: args.window_id, observation: "tree" });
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
                    // Preserve native image blocks as the canonical MCP response.
                    // A parallel text-only structuredContent caused the actual
                    // connected app to surface only the screenshot's filePath.
                    if (normalized.content?.some((part) => part.type === "image"))
                        return normalized;
                    return {
                        ...normalized,
                        structuredContent: { text: extractTextContent(normalized) },
                    };
                });
            }
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const isWindowObservation = operation === "see" || operation === "inspect_ui" || (operation === "window" && operationArguments?.action === "focus");
            result = errorResult(isPeekaboo && isWindowObservation && /axElementNotFound|accessible window for PID|AX tree incomplete|accessibility element for window ID/u.test(message)
                ? new Error(message + "\n\n" + unavailableWindowGuidance, { cause: error }) : error);
        }
        return turnBudgetController?.decorateResult
            ? turnBudgetController.decorateResult(result, prepared)
            : result;
    }, { mcpExposed: true, capability: false, pauseGuard: false });
    return discovery;
}
export const __test = Object.freeze({ formatDesktopStatus, DESKTOP_BRIDGE_OPERATIONS });
