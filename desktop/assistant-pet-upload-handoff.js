import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import { dialog } from "electron";
const PET_ROUTE = "https://chatgpt.com/settings/pets";
const SELECTOR = '[role="dialog"] form input[type="file"][accept="image/png,image/webp"]:not([multiple])';
const MAX = 20 * 1024 * 1024;
const WORLD = 1007;
const validRoute = (url) => url === PET_ROUTE || url === PET_ROUTE + "/";
const safeName = (name) => Boolean(name && name.length <= 255 && basename(name) === name && !/[\u0000-\u001f\u007f]/u.test(name));
async function bounded(promise) {
    let timer;
    try {
        return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error("pet-picker-timeout")), 4000); })]);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
// A PNG or WebP suffix is not enough. Validate its exact binary container
// signature, declared size and basic mandatory envelope on the same fd.
async function format(input, size, name) {
    if (size < 24 || size > MAX)
        return null;
    const header = Buffer.alloc(24), tail = Buffer.alloc(12);
    try {
        if ((await input.read(header, 0, 24, 0)).bytesRead !== 24)
            return null;
        if (/\.png$/iu.test(name) && header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
            header.readUInt32BE(8) === 13 && header.toString("ascii", 12, 16) === "IHDR" && header.readUInt32BE(16) > 0 && header.readUInt32BE(20) > 0 && size >= 45) {
            if ((await input.read(tail, 0, 12, size - 12)).bytesRead === 12 && tail.equals(Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])))
                return "image/png";
        }
        if (/\.webp$/iu.test(name) && header.toString("ascii", 0, 4) === "RIFF" && header.readUInt32LE(4) === size - 8 && header.toString("ascii", 8, 12) === "WEBP" &&
            ["VP8 ", "VP8L", "VP8X"].includes(header.toString("ascii", 12, 16)) && header.readUInt32LE(16) >= 4 && 20 + header.readUInt32LE(16) + (header.readUInt32LE(16) & 1) <= size)
            return "image/webp";
        return null;
    }
    finally {
        header.fill(0);
        tail.fill(0);
    }
}
function ownerProof(token, capture) {
    const world = globalThis;
    if (location.href !== "https://chatgpt.com/settings/pets" && location.href !== "https://chatgpt.com/settings/pets/")
        return false;
    const visible = (n) => n.isConnected && n.getClientRects().length > 0 && !n.closest('[hidden],[inert],[aria-hidden="true"]') && getComputedStyle(n).visibility === "visible";
    const triggers = document.querySelectorAll('#chatgpt-pet-upload'), trigger = triggers[0];
    const popups = Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')).filter(visible), popup = popups[0];
    if (triggers.length !== 1 || !(trigger instanceof HTMLButtonElement) || trigger.type !== "button" || popups.length !== 1 || !(popup instanceof HTMLElement) || popup.getAttribute("role") !== "dialog")
        return false;
    const headId = popup.getAttribute("aria-labelledby") || "", heads = headId && !/\s/u.test(headId) ? document.querySelectorAll('#' + CSS.escape(headId)) : [];
    const head = heads[0];
    if (heads.length !== 1 || !head || !popup.contains(head) || !visible(head) || !head.matches('h1,h2') || !["Upload a pet", "Upload pet", "Maskot yükle"].includes(head.innerText.trim()))
        return false;
    const forms = popup.querySelectorAll('form'), form = forms[0], files = document.querySelectorAll('input[type="file"]'), file = files[0];
    if (forms.length !== 1 || !(form instanceof HTMLFormElement) || files.length !== 1 || !(file instanceof HTMLInputElement) || file.form !== form || !form.contains(file) ||
        file.accept !== "image/png,image/webp" || file.multiple || file.matches(":disabled") || !visible(file) || file.files?.length !== 0 || !file.id || document.querySelectorAll('#' + CSS.escape(file.id)).length !== 1)
        return false;
    if (["action", "method", "target", "enctype", "name", "novalidate"].some(attr => form.hasAttribute(attr)) || form.noValidate ||
        form.method !== "get" || form.target || form.enctype !== "application/x-www-form-urlencoded" ||
        document.querySelector('base[target]:not([target="_self"])') || form.querySelector('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]'))
        return false;
    try {
        const action = new URL(form.action);
        if (action.origin !== "https://chatgpt.com" || action.username || action.password || action.search || action.hash || action.pathname.replace(/\/$/u, "") !== "/settings/pets")
            return false;
    }
    catch {
        return false;
    }
    const labels = Array.from(file.labels ?? []);
    if (labels.length !== 1 || labels[0].control !== file || !form.contains(labels[0]) || !visible(labels[0]) || labels[0].innerText.trim() !== "Sprite sheet")
        return false;
    if (capture) {
        world.__equinoxPetPickerOwner = { token, trigger, dialog: popup, form, file };
        return true;
    }
    const prior = world.__equinoxPetPickerOwner;
    return prior?.token === token && prior.trigger === trigger && prior.dialog === popup && prior.form === form && prior.file === file;
}
export function createPetUploadHandoff(contents, context) {
    let disposed = false, busy = false, generation = 0, retained = null;
    const { parent, staging } = context;
    const onNavigation = (event) => { if (event.isMainFrame)
        generation++; };
    const onGone = () => { generation++; };
    const release = () => { if (retained && staging.release(retained.reservation))
        retained = null; };
    contents.on("did-start-navigation", onNavigation);
    contents.on("render-process-gone", onGone);
    contents.once("destroyed", release);
    const alive = (epoch) => !disposed && !contents.isDestroyed() && !parent.isDestroyed() && parent.isVisible() && generation === epoch && validRoute(contents.getURL()) && !contents.isLoadingMainFrame();
    async function backend() {
        const { root } = await bounded(contents.debugger.sendCommand("DOM.getDocument", { depth: 0 }));
        if (!root || !Number.isSafeInteger(root.nodeId))
            return null;
        const { nodeIds } = await bounded(contents.debugger.sendCommand("DOM.querySelectorAll", { nodeId: root.nodeId, selector: SELECTOR }));
        if (nodeIds?.length !== 1 || !Number.isSafeInteger(nodeIds[0]))
            return null;
        const { node } = await bounded(contents.debugger.sendCommand("DOM.describeNode", { nodeId: nodeIds[0] }));
        return node?.nodeName === "INPUT" && Number.isSafeInteger(node.backendNodeId) && node.backendNodeId > 0 ? node.backendNodeId : null;
    }
    async function pick(checkAdmission) {
        if (busy || retained || disposed || !constants.O_NOFOLLOW || !alive(generation))
            return { outcome: "refused", reason: "pet-picker-unavailable" };
        busy = true;
        const epoch = generation, token = randomUUID();
        let reservation, attached = false, dispatched = false;
        const verify = async (capture = false) => alive(epoch) && await bounded(checkAdmission()) && alive(epoch) &&
            await bounded(contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: "(" + ownerProof.toString() + ")(" + JSON.stringify(token) + "," + capture + ")" }])) === true && alive(epoch);
        try {
            if (!await verify(true) || contents.debugger.isAttached())
                return { outcome: "refused", reason: "pet-picker-owner" };
            contents.debugger.attach("1.3");
            attached = true;
            const before = await backend();
            contents.debugger.detach();
            attached = false;
            if (before === null || !await verify())
                return { outcome: "refused", reason: "pet-picker-owner" };
            const tr = context.language === "tr";
            const picked = await dialog.showOpenDialog(parent, { title: tr ? "ChatGPT için maskot sprite sheet seç" : "Choose a pet sprite sheet for ChatGPT", buttonLabel: tr ? "ChatGPT için seç" : "Choose for ChatGPT", properties: ["openFile", "noResolveAliases", "dontAddToRecent"], filters: [{ name: "PNG / WebP", extensions: ["png", "webp"] }] });
            if (picked.canceled || picked.filePaths.length !== 1)
                return { outcome: "cancelled" };
            const source = picked.filePaths[0], name = basename(source);
            if (!isAbsolute(source) || !safeName(name) || !await verify())
                return { outcome: "refused", reason: "pet-picker-stale" };
            const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
            let output;
            const buffer = Buffer.alloc(1024 * 1024);
            try {
                const first = await input.stat({ bigint: true }), size = Number(first.size);
                if (!first.isFile() || first.size <= 0n || first.size > BigInt(MAX))
                    return { outcome: "refused", reason: "pet-file-size" };
                const mime = await format(input, size, name);
                if (!mime)
                    return { outcome: "refused", reason: "pet-file-format" };
                reservation = staging.reserve();
                const path = join(reservation.filesDirectory, name);
                output = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
                if (!staging.admitFile(reservation, name, await output.stat({ bigint: true })))
                    throw Error("pet-staging-owner");
                for (let offset = 0; offset < size;) {
                    if (!alive(epoch))
                        throw Error("pet-picker-stale");
                    const { bytesRead } = await input.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
                    if (!bytesRead)
                        throw Error("pet-source-changed");
                    let done = 0;
                    while (done < bytesRead) {
                        const { bytesWritten } = await output.write(buffer, done, bytesRead - done, offset + done);
                        if (!bytesWritten)
                            throw Error("pet-stage-write");
                        done += bytesWritten;
                    }
                    offset += bytesRead;
                }
                const last = await input.stat({ bigint: true });
                if (first.dev !== last.dev || first.ino !== last.ino || first.size !== last.size || first.mtimeNs !== last.mtimeNs || first.ctimeNs !== last.ctimeNs)
                    throw Error("pet-source-changed");
                if (!staging.completeFile(reservation, name, await output.stat({ bigint: true })))
                    throw Error("pet-stage-owner");
                await output.close();
                output = undefined;
                const file = { name, size, mime };
                if (!staging.ready(reservation, [file]) || !await verify() || contents.debugger.isAttached())
                    throw Error("pet-picker-stale");
                contents.debugger.attach("1.3");
                attached = true;
                const current = await backend();
                if (current !== before || !await verify() || !staging.ready(reservation, [file]))
                    throw Error("pet-picker-owner");
                retained = { reservation, file };
                dispatched = true;
                await bounded(contents.debugger.sendCommand("DOM.setFileInputFiles", { backendNodeId: current, files: [path] }));
                return { outcome: alive(epoch) ? "staged" : "uncertain", file };
            }
            finally {
                buffer.fill(0);
                try {
                    await input.close();
                }
                finally {
                    await output?.close();
                }
            }
        }
        catch {
            return dispatched && retained ? { outcome: "uncertain", file: retained.file } : { outcome: "refused", reason: "pet-file-selection-failed" };
        }
        finally {
            if (attached && !contents.isDestroyed())
                try {
                    if (contents.debugger.isAttached())
                        contents.debugger.detach();
                }
                catch { /* no replay */ }
            if (reservation && !dispatched)
                staging.release(reservation);
            busy = false;
        }
    }
    return { pick, ready: (file) => Boolean(retained && retained.file.name === file.name && retained.file.size === file.size && retained.file.mime === file.mime && staging.ready(retained.reservation, [file])),
        cancelConfirmed: release, dispose() { disposed = true; if (contents.isDestroyed())
            release(); } };
}
