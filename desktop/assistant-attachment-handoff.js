import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import { dialog } from "electron";
const WORLD = 1005;
const LIMIT_FILES = 20;
const LIMIT_BYTES = 512 * 1024 * 1024;
const PROBE_MS = 4000;
const FILE_SELECTOR = 'form[data-chatgpt-composer]:not([data-logged-out]) input[type="file"][multiple]:not([accept])';
const refused = (reason) => ({ outcome: "refused", reason });
function canonicalRoute(value) {
    try {
        const url = new URL(value);
        if (url.origin !== "https://chatgpt.com" || url.username || url.password || url.search || url.hash)
            return null;
        if (url.pathname === "/")
            return url.origin + "/";
        return /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(url.pathname) ?
            url.origin + url.pathname.replace(/\/$/u, "") : null;
    }
    catch {
        return null;
    }
}
async function bounded(operation) {
    let timer;
    try {
        return await Promise.race([operation, new Promise((_resolve, reject) => {
                timer = setTimeout(() => reject(Error("attachment-timeout")), PROBE_MS);
            })]);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
export async function stageAssistantFiles(selected, staging, owned, current) {
    if (!constants.O_NOFOLLOW || selected.length < 1 || selected.length > LIMIT_FILES || selected.some(path => !isAbsolute(path)))
        throw Error("unsupported-selection");
    const names = selected.map(path => basename(path));
    if (names.some(name => !name || name === "." || name === ".." || name.length > 255 || /[\u0000-\u001f\u007f]/u.test(name)) ||
        new Set(names.map(name => name.normalize("NFC").toLowerCase())).size !== names.length)
        throw Error("ambiguous-selection");
    const reservation = staging.reserve();
    owned.add(reservation);
    const paths = [], files = [];
    let total = 0;
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    try {
        for (const [index, source] of selected.entries()) {
            if (!current() || !staging.current(reservation))
                throw Error("selection-stale");
            const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
            let output;
            try {
                const before = await input.stat({ bigint: true });
                if (!before.isFile() || before.size < 0n || before.size > BigInt(LIMIT_BYTES - total))
                    throw Error("selection-limit");
                const size = Number(before.size), name = names[index], destination = join(reservation.filesDirectory, name);
                output = await open(destination, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
                const outputIdentity = await output.stat({ bigint: true });
                if (!staging.admitFile(reservation, name, outputIdentity))
                    throw Error("stage-owner");
                let offset = 0;
                while (offset < size) {
                    if (!current())
                        throw Error("selection-stale");
                    const { bytesRead } = await input.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
                    if (!bytesRead)
                        throw Error("selection-changed");
                    let written = 0;
                    while (written < bytesRead) {
                        const receipt = await output.write(buffer, written, bytesRead - written, offset + written);
                        if (!receipt.bytesWritten)
                            throw Error("stage-write");
                        written += receipt.bytesWritten;
                    }
                    offset += bytesRead;
                }
                const after = await input.stat({ bigint: true });
                if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
                    before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs)
                    throw Error("selection-changed");
                if (!staging.completeFile(reservation, name, await output.stat({ bigint: true })))
                    throw Error("stage-owner");
                total += size;
                paths.push(destination);
                files.push({ name, size });
            }
            finally {
                try {
                    await input.close();
                }
                finally {
                    await output?.close();
                }
            }
        }
        if (!staging.ready(reservation, files))
            throw Error("selection-stale");
        return { reservation, paths, files };
    }
    catch (error) {
        if (staging.release(reservation))
            owned.delete(reservation);
        throw error;
    }
    finally {
        buffer.fill(0);
    }
}
// Retain exact physical form/input identity in the private isolated world;
// the only serialized data is a locally generated, expiring proof token.
function ownerProof(token, capture) {
    const world = globalThis;
    if (location.origin !== "https://chatgpt.com" || !document.querySelector("#app-shell-sidebar") ||
        document.querySelector("form[data-logged-out]"))
        return false;
    const forms = Array.from(document.querySelectorAll("form[data-chatgpt-composer]:not([data-logged-out])"))
        .filter(form => form.isConnected && form.getClientRects().length && !form.closest('[hidden],[inert],[aria-hidden="true"]'));
    if (forms.length !== 1)
        return false;
    const form = forms[0], nodes = Array.from(document.querySelectorAll('input[type="file"]'));
    // Independently mirror the adapter's exact form/descendant proof. Other
    // specialized chooser inputs are allowed only when empty and never used
    // by the fixed CDP selector. No generic/foreign fallback is possible.
    if (!nodes.length || nodes.length > 16 || nodes.some(node => !(node instanceof HTMLInputElement) || !node.isConnected ||
        !form.contains(node) || node.form !== form || node.files === null || node.files.length !== 0))
        return false;
    const inputs = nodes;
    const generic = inputs.filter(input => input.multiple && !input.getAttribute("accept"));
    if (generic.length !== 1)
        return false;
    const input = generic[0];
    if (input.hasAttribute("accept") || input.matches(":disabled"))
        return false;
    if (capture) {
        world.__equinoxAttachmentOwner = { token, form, input, inputs };
        return true;
    }
    const owner = world.__equinoxAttachmentOwner;
    return owner?.token === token && owner.form === form && owner.input === input &&
        owner.inputs.length === inputs.length && owner.inputs.every((node, i) => node === inputs[i]);
}
export function createAssistantAttachmentHandoff(options) {
    const { parent, contents, checkAdmission, staging } = options;
    let disposed = false, busy = false, epoch = 0;
    let retained = null;
    const ownedDirectories = new Set();
    const onNavigation = (details) => { if (details.isMainFrame)
        epoch++; };
    const onGone = () => { epoch++; };
    const onDestroyed = () => {
        disposed = true;
        for (const reservation of ownedDirectories)
            if (staging.release(reservation))
                ownedDirectories.delete(reservation);
        if (retained && !ownedDirectories.has(retained.staged.reservation))
            retained = null;
    };
    contents.on("did-start-navigation", onNavigation);
    contents.on("render-process-gone", onGone);
    contents.once("destroyed", onDestroyed);
    const alive = () => !disposed && !parent.isDestroyed() && !contents.isDestroyed();
    const valid = (expected, generation) => alive() && parent.isVisible() && epoch === generation && !contents.isLoadingMainFrame() && canonicalRoute(contents.getURL()) === expected.route;
    async function verify(expected, generation, token, capture = false) {
        if (!valid(expected, generation) || !await bounded(checkAdmission(expected)) || !valid(expected, generation))
            return false;
        const result = await bounded(contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: "(" + ownerProof.toString() + ")(" + JSON.stringify(token) + "," + capture + ")" }]));
        return result === true && valid(expected, generation);
    }
    async function readBackend() {
        const { root } = await bounded(contents.debugger.sendCommand("DOM.getDocument", { depth: 0 }));
        if (!root || !Number.isSafeInteger(root.nodeId))
            return null;
        const { nodeIds } = await bounded(contents.debugger.sendCommand("DOM.querySelectorAll", { nodeId: root.nodeId, selector: FILE_SELECTOR }));
        if (nodeIds?.length !== 1 || !Number.isSafeInteger(nodeIds[0]))
            return null;
        const { node } = await bounded(contents.debugger.sendCommand("DOM.describeNode", { nodeId: nodeIds[0] }));
        return node?.nodeName === "INPUT" && typeof node.backendNodeId === "number" && Number.isSafeInteger(node.backendNodeId) && node.backendNodeId > 0 ?
            node.backendNodeId : null;
    }
    // Only call from a main-process, admitted, explicit Add files UI action.
    // No renderer-selected filesystem path is accepted by this method.
    async function pick(expected) {
        if (busy || retained || !alive() || !parent.isVisible() || !constants.O_NOFOLLOW ||
            !expected.tabId || !expected.documentNonce || !expected.composerIdentity)
            return refused("attachment-unavailable");
        busy = true;
        const generation = epoch, token = randomUUID();
        let staged = null, attached = false, dispatchedLease = null;
        try {
            if (!await verify(expected, generation, token, true) || contents.debugger.isAttached())
                return refused("attachment-owner");
            contents.debugger.attach("1.3");
            attached = true;
            const before = await readBackend();
            contents.debugger.detach();
            attached = false;
            if (before === null || !await verify(expected, generation, token))
                return refused("attachment-input");
            const tr = options.language === "tr";
            const selection = await dialog.showOpenDialog(parent, { title: tr ? "ChatGPT'ye dosya yükle" : "Upload files to ChatGPT",
                buttonLabel: tr ? "ChatGPT'ye yükle" : "Upload to ChatGPT", properties: ["openFile", "multiSelections", "noResolveAliases", "dontAddToRecent"] });
            if (selection.canceled || selection.filePaths.length === 0)
                return { outcome: "cancelled" };
            if (!await verify(expected, generation, token))
                return refused("attachment-stale");
            staged = await stageAssistantFiles(selection.filePaths, staging, ownedDirectories, () => valid(expected, generation));
            if (!await verify(expected, generation, token) || contents.debugger.isAttached())
                return refused("attachment-stale");
            contents.debugger.attach("1.3");
            attached = true;
            const backend = await readBackend();
            if (backend !== before || !await verify(expected, generation, token) || !staging.ready(staged.reservation, staged.files))
                return refused("attachment-input");
            // No retry after this one mutation, even if Electron rejects or the
            // document changes. Retain the private staged files until actual provider
            // card/upload/removal proof or destruction, never just a timer.
            const lease = randomUUID();
            retained = { lease, staged };
            dispatchedLease = lease;
            await bounded(contents.debugger.sendCommand("DOM.setFileInputFiles", { backendNodeId: backend, files: staged.paths }));
            return { outcome: valid(expected, generation) ? "dispatched" : "uncertain", lease, files: [...staged.files] };
        }
        catch {
            return dispatchedLease && staged ? { outcome: "uncertain", lease: dispatchedLease, files: [...staged.files] } :
                refused("attachment-selection-failed");
        }
        finally {
            if (attached && !contents.isDestroyed())
                try {
                    if (contents.debugger.isAttached())
                        contents.debugger.detach();
                }
                catch { /* no retry */ }
            if (staged && !dispatchedLease && staging.release(staged.reservation))
                ownedDirectories.delete(staged.reservation);
            busy = false;
        }
    }
    // Main adapter only: release AFTER exact delivered send or all owned cards
    // removed. An upload/card receipt alone might still retain a lazy File.
    async function releaseAfterProviderSettled(lease) {
        if (busy || retained?.lease !== lease)
            return false;
        const reservation = retained.staged.reservation;
        if (!staging.release(reservation))
            return false;
        ownedDirectories.delete(reservation);
        retained = null;
        return true;
    }
    return { pick, releaseAfterProviderSettled, dispose() {
            disposed = true;
            epoch++;
            contents.removeListener("did-start-navigation", onNavigation);
            contents.removeListener("render-process-gone", onGone);
            // Keep the destruction cleanup for an unresolved staged lease.
            if (!ownedDirectories.size && !busy)
                contents.removeListener("destroyed", onDestroyed);
        } };
}
