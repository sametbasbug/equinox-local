import { constants } from "node:fs";
import { dialog } from "electron";
import { stageAssistantFiles } from "./assistant-attachment-handoff.js";
const SELECTOR = 'input[type="file"][name="project-source-files"][multiple][hidden][tabindex="-1"]:not([accept])';
const BUDGET = 4000;
async function bounded(promise) {
    let timer;
    try {
        return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error("project-source-timeout")), BUDGET); })]);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
// Main only. Picker result is never a renderer argument, and this transport
// has no generic debugger bridge. The actual project source input may
// immediately upload on selection, so the private stage and the single
// committed provider handoff are intentionally separate human actions.
export function createAssistantProjectSourceUpload(options) {
    const { parent, contents, staging, route, checkAdmission } = options;
    const owned = new Set();
    let staged = null, backend = null, attempted = false, busy = false, disposed = false, epoch = 0;
    const onNavigation = (details) => { if (details.isMainFrame)
        epoch++; };
    const onGone = () => { epoch++; };
    const onDestroyed = () => { disposed = true; for (const r of owned)
        if (staging.release(r))
            owned.delete(r); staged = null; };
    contents.on("did-start-navigation", onNavigation);
    contents.on("render-process-gone", onGone);
    contents.once("destroyed", onDestroyed);
    const valid = (generation) => !disposed && !parent.isDestroyed() && parent.isVisible() && !contents.isDestroyed() && !contents.isLoadingMainFrame() && epoch === generation && contents.getURL().replace(/\/$/u, "") === route;
    const check = async (generation) => valid(generation) && await bounded(checkAdmission()) && valid(generation);
    async function readBackend() {
        const { root } = await bounded(contents.debugger.sendCommand("DOM.getDocument", { depth: 0 }));
        if (!root || !Number.isSafeInteger(root.nodeId))
            return null;
        const { nodeIds } = await bounded(contents.debugger.sendCommand("DOM.querySelectorAll", { nodeId: root.nodeId, selector: SELECTOR }));
        if (nodeIds?.length !== 1 || !Number.isSafeInteger(nodeIds[0]))
            return null;
        const { node } = await bounded(contents.debugger.sendCommand("DOM.describeNode", { nodeId: nodeIds[0] }));
        return node?.nodeName === "INPUT" && typeof node.backendNodeId === "number" && Number.isSafeInteger(node.backendNodeId) && node.backendNodeId > 0 ? node.backendNodeId : null;
    }
    async function identity(generation) {
        if (!await check(generation) || contents.debugger.isAttached())
            return null;
        let attached = false;
        try {
            contents.debugger.attach("1.3");
            attached = true;
            const value = await readBackend();
            return value !== null && await check(generation) ? value : null;
        }
        finally {
            if (attached && !contents.isDestroyed())
                try {
                    contents.debugger.detach();
                }
                catch { /* not retried */ }
        }
    }
    const release = () => { if (!staged)
        return true; if (!staging.release(staged.reservation))
        return false; owned.delete(staged.reservation); staged = null; backend = null; return true; };
    async function pick() {
        if (busy || staged || attempted || disposed || !constants.O_NOFOLLOW)
            return { outcome: "refused", reason: "project-source-stage-unavailable" };
        busy = true;
        const generation = epoch;
        try {
            const before = await identity(generation);
            if (before === null)
                return { outcome: "refused", reason: "project-source-input-owner" };
            const tr = options.language === "tr";
            const selection = await dialog.showOpenDialog(parent, { title: tr ? "Projeye eklenecek dosyaları seç (henüz yüklenmez)" : "Choose project files (not uploaded yet)",
                buttonLabel: tr ? "Dosyaları seç" : "Choose files", properties: ["openFile", "multiSelections", "noResolveAliases", "dontAddToRecent"] });
            if (selection.canceled || !selection.filePaths.length)
                return { outcome: "cancelled" };
            if (!await check(generation))
                return { outcome: "refused", reason: "project-source-selection-stale" };
            staged = await stageAssistantFiles(selection.filePaths, staging, owned, () => valid(generation));
            const after = await identity(generation);
            if (after !== before || !staging.ready(staged.reservation, staged.files)) {
                release();
                return { outcome: "refused", reason: "project-source-input-owner" };
            }
            backend = before;
            return { outcome: "staged", files: staged.files.map(file => ({ ...file })) };
        }
        catch {
            release();
            return { outcome: "refused", reason: "project-source-stage-failed" };
        }
        finally {
            busy = false;
        }
    }
    async function upload() {
        if (busy || !staged || backend === null || attempted || disposed)
            return { outcome: "refused", reason: "project-source-stage-stale" };
        busy = true;
        const generation = epoch;
        let attached = false;
        try {
            if (!await check(generation) || contents.debugger.isAttached() || !staging.ready(staged.reservation, staged.files))
                return { outcome: "refused", reason: "project-source-input-owner" };
            contents.debugger.attach("1.3");
            attached = true;
            const node = await readBackend();
            if (node !== backend || !await check(generation) || !staging.ready(staged.reservation, staged.files))
                return { outcome: "refused", reason: "project-source-input-owner" };
            // Once the set command is attempted, the provider may already have
            // begun the upload. Never retry, clear the input, infer success from
            // FileList length, or release the exact staged files on a timer.
            attempted = true;
            await bounded(contents.debugger.sendCommand("DOM.setFileInputFiles", { backendNodeId: backend, files: staged.paths }));
            return { outcome: "uncertain", reason: "project-source-upload-unverified" };
        }
        catch {
            return attempted ? { outcome: "uncertain", reason: "project-source-upload-unverified" } : { outcome: "refused", reason: "project-source-input-owner" };
        }
        finally {
            if (attached && !contents.isDestroyed())
                try {
                    contents.debugger.detach();
                }
                catch { /* no retry */ }
            busy = false;
        }
    }
    return { pick, upload, cancel: () => !busy && !attempted && release(), dispose() {
            disposed = true;
            epoch++;
            contents.removeListener("did-start-navigation", onNavigation);
            contents.removeListener("render-process-gone", onGone);
            if (!attempted && !busy)
                release();
            if (!owned.size && !busy)
                contents.removeListener("destroyed", onDestroyed);
        } };
}
