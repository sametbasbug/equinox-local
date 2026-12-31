import { randomUUID } from "node:crypto";
const TRANSCRIPT_WORLD = 1017;
const MAX_DRAFT = 32000;
function exactRoute(value) {
    try {
        const u = new URL(value);
        return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash && /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
    }
    catch {
        return null;
    }
}
// This fixed isolated-world adapter never reads application framework state,
// stores transcripts, clicks speculative actions or admits remote selectors.
function transcriptOperation(input) {
    const refuse = (reason) => ({ status: "refused", reason });
    const waiting = (reason) => ({ status: "waiting", reason });
    const route = (() => { try {
        const u = new URL(location.href);
        return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash && /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
    }
    catch {
        return null;
    } })();
    if (route !== input.target.route || Date.now() >= input.expires || document.readyState === "loading")
        return refuse("transcript-route-unavailable");
    const visible = (node) => {
        if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        const rect = node.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1)
            return false;
        for (let n = node, depth = 0; n && depth < 32; n = n.parentElement, depth++) {
            const s = getComputedStyle(n);
            if (s.display === "none" || s.visibility !== "visible")
                return false;
        }
        return true;
    };
    const enabled = (node) => !node.disabled && node.getAttribute("aria-disabled") !== "true";
    const localButton = (node) => !node.closest('a,[href],[target],form,[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') && !node.form && node.getAttribute("type") !== "submit" && node.getAttribute("type") !== "reset";
    const label = (n) => (n.getAttribute("aria-label") || n.textContent || "").trim().replace(/\s+/gu, " ");
    const equal = (n, labels) => labels.includes(label(n));
    const bounded = (root, selector, max) => {
        const nodes = root.querySelectorAll(selector);
        return nodes.length <= max ? Array.from(nodes) : null;
    };
    const trans = bounded(document, '[data-transcript-key]', 16)?.filter(n => n.isConnected && !n.closest('[hidden],[inert],[aria-hidden="true"]'));
    if (!trans || trans.length !== 1)
        return refuse("transcript-owner-unverified");
    const transcript = trans[0];
    const id = input.target.messageId.slice(0, -(input.target.role.length + 1));
    if (!/^[A-Za-z0-9_:-]{1,200}$/u.test(id) || !input.target.messageId.endsWith(":" + input.target.role))
        return refuse("message-identity-invalid");
    let root = null;
    if (input.target.role === "user") {
        const units = bounded(transcript, '[data-chatgpt-search-unit-key][data-chatgpt-search-message-ids][data-accepted-prompt-id]', 128);
        if (!units)
            return refuse("transcript-bounded");
        const matches = units.filter(n => n.getAttribute("data-chatgpt-search-message-ids") === id && n.getAttribute("data-accepted-prompt-id") === id);
        if (matches.length !== 1)
            return refuse("prompt-owner-unverified");
        root = matches[0];
        const turn = root.closest('[data-turn-key]');
        if (!turn || input.target.turnId && turn.getAttribute("data-turn-key") !== input.target.turnId)
            return refuse("prompt-turn-unverified");
    }
    else {
        const key = input.target.turnId;
        if (!key || !/^[A-Za-z0-9_:-]{1,200}$/u.test(key))
            return refuse("turn-identity-invalid");
        const turns = bounded(transcript, '[data-virtualized-turn] [data-turn-key]', 128);
        if (!turns)
            return refuse("transcript-bounded");
        const found = turns.filter(n => n.getAttribute("data-turn-key") === key);
        if (found.length !== 1)
            return refuse("assistant-turn-unverified");
        root = found[0];
        if (id !== key) {
            const units = bounded(root, '[data-chatgpt-search-message-ids],[data-message-id],[data-chatgpt-selection-message-id]', 32);
            if (!units || !units.some(n => !n.closest('[data-accepted-prompt-id]') && ["data-chatgpt-search-message-ids", "data-message-id", "data-chatgpt-selection-message-id"].some(a => n.getAttribute(a) === id)))
                return refuse("assistant-message-unverified");
        }
    }
    if (!root || !root.isConnected || root.closest('[hidden],[inert],[aria-hidden="true"]'))
        return refuse("transcript-target-unavailable");
    const world = globalThis;
    const popups = () => bounded(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]', 32)?.filter(visible) ?? null;
    const controls = () => {
        const buttons = bounded(root, 'button', 128);
        if (!buttons)
            return null;
        const rows = [];
        for (const node of buttons) {
            if (!(node instanceof HTMLButtonElement) || !visible(node) || !enabled(node))
                continue;
            const copy = node.closest('[data-markdown-copy]');
            if (!copy || !root.contains(copy))
                continue;
            let kind = "unavailable", id = "";
            if (input.target.role === "user") {
                if (node.closest('[data-accepted-prompt-id]') !== root)
                    continue;
                if (equal(node, ["Mesajı düzenle", "Edit message"]) && localButton(node)) {
                    id = "edit";
                    kind = "edit";
                }
                else if (equal(node, ["Kopyala", "Copy"]))
                    id = "copy";
                else if (equal(node, ["Paylaş", "Share"]))
                    id = "share";
            }
            else {
                const group = node.closest('.turn-action-controls[data-markdown-copy]'), phase = group?.closest('[data-talvt-turn-state]');
                if (!group || !phase || !root.contains(phase) || group.closest('[data-turn-key]') !== root)
                    continue;
                if (equal(node, ["Kopyala", "Copy"]))
                    id = "copy";
                else if (equal(node, ["Geri bildirim", "Feedback"]) && node.getAttribute("aria-haspopup") === "menu")
                    id = "feedback";
                else if (equal(node, ["Sesli oku", "Read aloud"]))
                    id = "read-aloud";
                else if (equal(node, ["Paylaş", "Share"]))
                    id = "share";
                else if (equal(node, ["Diğer işlemler", "Other actions", "More actions"]) && node.getAttribute("aria-haspopup") === "menu" && node.getAttribute("aria-expanded") === "false" && localButton(node)) {
                    id = "more";
                    kind = "more";
                }
            }
            if (id)
                rows.push({ item: { id, label: label(node), kind, disabled: kind === "unavailable" }, button: node });
        }
        if (new Set(rows.map(r => r.item.id)).size !== rows.length)
            return null;
        return rows;
    };
    if (input.operation === "read") {
        if (world.__equinoxTranscriptActionState?.owner === input.owner && world.__equinoxTranscriptActionState.phase !== "menu" && world.__equinoxTranscriptActionState.token !== input.token)
            return refuse("transcript-action-in-progress");
        const p = popups();
        if (!p || p.length)
            return refuse("provider-popup-active");
        const rows = controls();
        if (!rows?.length)
            return refuse("message-controls-unavailable");
        world.__equinoxTranscriptActionState = { owner: input.owner, token: input.token, target: input.target, root, transcript, rows, phase: "menu" };
        return { status: "ready", items: rows.map(r => r.item) };
    }
    const state = world.__equinoxTranscriptActionState;
    if (!state || state.owner !== input.owner || state.token !== input.token || state.root !== root || state.transcript !== transcript || JSON.stringify(state.target) !== JSON.stringify(input.target))
        return refuse("transcript-admission-changed");
    const dispatch = (kind) => {
        if (state.phase !== "menu")
            return refuse("transcript-action-in-progress");
        const p = popups();
        if (!p || p.length)
            return refuse("provider-popup-active");
        const old = state.rows.filter(r => r.item.kind === kind), fresh = controls()?.filter(r => r.item.kind === kind);
        if (old.length !== 1 || fresh?.length !== 1 || old[0].button !== fresh[0].button || old[0].item.label !== fresh[0].item.label)
            return refuse("message-control-changed");
        const button = old[0].button;
        state.phase = kind === "edit" ? "editing" : "more";
        if (kind === "more")
            state.more = button;
        // No submissions: Edit opens its own local draft; More opens a menu.
        button.click();
        return { status: "dispatched" };
    };
    if (input.operation === "edit" || input.operation === "more")
        return dispatch(input.operation);
    if (input.operation === "read-edit") {
        if (state.phase !== "editing")
            return refuse("edit-not-owned");
        const all = bounded(root, 'div[contenteditable="true"][data-composer-markdown][aria-label]', 8)?.filter(n => visible(n) && equal(n, ["Mesajı düzenle", "Edit message"]));
        if (!all)
            return refuse("edit-field-bounded");
        if (!all.length)
            return waiting("edit-not-rendered");
        if (all.length !== 1)
            return refuse("edit-field-ambiguous");
        const field = all[0];
        const buttons = bounded(root, 'button', 128)?.filter(visible) ?? [];
        const cancels = buttons.filter(n => n instanceof HTMLButtonElement && n.type === "button" && equal(n, ["İptal et", "Cancel"]) && enabled(n));
        const submits = buttons.filter(n => n instanceof HTMLButtonElement && n.type === "submit" && equal(n, ["Gönder", "Send", "Send message"]));
        if (cancels.length !== 1 || submits.length !== 1 || field.closest('[data-accepted-prompt-id]') !== root || cancels[0].closest('[data-accepted-prompt-id]') !== root || submits[0].closest('[data-accepted-prompt-id]') !== root)
            return refuse("edit-controls-unverified");
        if (state.editor && state.editor !== field)
            return refuse("edit-owner-changed");
        const draft = field.innerText.replace(/\r\n?/gu, "\n");
        if (draft.length > 32000)
            return refuse("edit-draft-bounded");
        state.editor = field;
        state.cancel = cancels[0];
        state.submit = submits[0];
        return { status: "ready", text: draft };
    }
    if (input.operation === "cancel") {
        const { editor, cancel, submit } = state;
        if (state.phase !== "editing" || !editor || !cancel || !submit || !root.contains(editor) || !root.contains(cancel) || !root.contains(submit) || editor.closest('[data-accepted-prompt-id]') !== root || cancel.closest('[data-accepted-prompt-id]') !== root || submit.closest('[data-accepted-prompt-id]') !== root || !visible(editor) || !visible(cancel) || !visible(submit) || !enabled(cancel) || cancel.type !== "button" || !equal(cancel, ["İptal et", "Cancel"]) || !equal(submit, ["Gönder", "Send", "Send message"]) || submit.type !== "submit")
            return refuse("edit-cancel-unverified");
        state.phase = "cancelled";
        cancel.click();
        return { status: "dispatched" };
    }
    if (input.operation === "read-cancel") {
        if (state.phase !== "cancelled")
            return refuse("edit-cancel-not-owned");
        if (state.editor?.isConnected && visible(state.editor))
            return waiting("edit-still-open");
        if (!controls()?.some(r => r.item.kind === "edit"))
            return waiting("edit-trigger-not-restored");
        delete world.__equinoxTranscriptActionState;
        return { status: "ready" };
    }
    if (input.operation === "read-more") {
        if (state.phase !== "more" || !state.more?.isConnected || state.more.getAttribute("aria-expanded") !== "true")
            return waiting("more-not-open");
        const p = popups();
        if (!p || p.length !== 1 || p[0]?.getAttribute("role") !== "menu")
            return refuse("more-menu-unverified");
        const popup = p[0];
        const linked = state.more.getAttribute("aria-controls");
        if (linked && popup.id !== linked)
            return refuse("more-menu-owner-changed");
        if (state.popup && state.popup !== popup)
            return refuse("more-menu-changed");
        state.popup = popup;
        const options = bounded(popup, '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]', 24);
        if (!options)
            return refuse("more-menu-bounded");
        const items = options.filter(visible).flatMap((n, i) => {
            const text = label(n);
            if (!text || text.length > 120 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(text))
                return [];
            if (!/^(?:Retry|Yeniden dene|Fork conversation|Konuşmayı dallandır)$/u.test(text) && !/^\d{1,2} [\p{L}.]{2,12} \d{4},? \d{1,2}:\d{2}$/u.test(text))
                return [];
            return [{ id: "observed-" + i, label: text, kind: /^\d/u.test(text) ? "information" : "unavailable", disabled: true }];
        });
        return { status: "ready", items };
    }
    if (input.operation === "close") {
        if (state.phase === "menu") {
            delete world.__equinoxTranscriptActionState;
            return { status: "ready" };
        }
        if (state.phase !== "more" || !state.more || !state.popup || !visible(state.popup) || state.more.getAttribute("aria-expanded") !== "true" || popups()?.length !== 1)
            return refuse("more-close-unverified");
        // Only the exact menu anchor is allowed to dismiss this owned popup.
        state.phase = "closing";
        state.more.click();
        return { status: "dispatched" };
    }
    if (input.operation === "read-close") {
        if (state.phase !== "closing")
            return refuse("more-close-not-owned");
        if (state.more?.getAttribute("aria-expanded") !== "false" || state.popup && visible(state.popup))
            return waiting("more-still-open");
        delete world.__equinoxTranscriptActionState;
        return { status: "ready" };
    }
    return refuse("transcript-operation-unsupported");
}
export function createAssistantTranscriptActions(contents) {
    const owner = randomUUID();
    let current = null;
    let disposed = false, busy = false, epoch = 0;
    const invalidate = () => { epoch++; current = null; };
    const navigation = (details) => { if (details.isMainFrame)
        invalidate(); };
    contents.on("did-start-navigation", navigation);
    contents.on("render-process-gone", invalidate);
    const valid = (target) => !disposed && !contents.isDestroyed() && !contents.isLoadingMainFrame() && exactRoute(target.route) === target.route && exactRoute(contents.getURL()) === target.route && typeof target.messageId === "string" && target.messageId.length <= 211 && ["user", "assistant"].includes(target.role);
    const refuse = (reason) => ({ outcome: "refused", reason });
    const uncertain = (reason) => ({ outcome: "uncertain", reason });
    const evaluate = async (input) => {
        if (!valid(input.target) || Date.now() >= input.expires)
            return null;
        let timer;
        try {
            return await Promise.race([contents.executeJavaScriptInIsolatedWorld(TRANSCRIPT_WORLD, [{ code: "(" + transcriptOperation.toString() + ")(" + JSON.stringify(input) + ")" }]),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, input.expires - Date.now())); })]);
        }
        catch {
            return null;
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    };
    const run = async (job) => {
        if (busy || disposed)
            return refuse("transcript-action-busy");
        busy = true;
        try {
            return await job();
        }
        finally {
            busy = false;
        }
    };
    const poll = async (session, operation, generation) => {
        const expires = Date.now() + 2000;
        do {
            if (epoch !== generation || current !== session)
                return null;
            const result = await evaluate({ owner, token: session.token, target: session.target, operation, expires });
            if (!result || result.status !== "waiting")
                return result;
            await new Promise(resolve => setTimeout(resolve, 75));
        } while (Date.now() < expires);
        return null;
    };
    const menu = async (target) => run(async () => {
        if (!valid(target) || current)
            return refuse("transcript-target-unavailable");
        const generation = epoch, token = randomUUID(), session = { token, target: { route: target.route, messageId: target.messageId, role: target.role, ...(target.turnId ? { turnId: target.turnId } : {}) }, phase: "menu" };
        const result = await evaluate({ owner, token, target: session.target, operation: "read", expires: Date.now() + 2000 });
        if (epoch !== generation || !result)
            return refuse("transcript-menu-unavailable");
        if (result.status !== "ready" || !result.items)
            return refuse(result.reason ?? "transcript-menu-unavailable");
        current = session;
        return { outcome: "confirmed", menu: { token, title: target.role === "user" ? "Message actions" : "Response actions", items: result.items } };
    });
    const open = async (token, phase) => run(async () => {
        const session = current, generation = epoch;
        if (!session || token !== session.token || session.phase !== "menu")
            return refuse("transcript-token-invalid");
        const result = await evaluate({ owner, token, target: session.target, operation: phase === "more" ? "more" : "edit", expires: Date.now() + 2000 });
        if (epoch !== generation || !result) {
            current = null;
            return uncertain("transcript-action-delivery-unknown");
        }
        if (result.status === "refused")
            return refuse(result.reason ?? "transcript-action-refused");
        if (result.status !== "dispatched") {
            current = null;
            return uncertain("transcript-action-delivery-unknown");
        }
        session.phase = phase;
        const proof = await poll(session, phase === "more" ? "read-more" : "read-edit", generation);
        if (proof?.status !== "ready")
            return uncertain(proof?.reason ?? "transcript-action-unverified");
        if (phase === "more")
            return { outcome: "confirmed", menu: { token, title: "Other actions", items: proof.items ?? [] } };
        if (typeof proof.text !== "string")
            return uncertain("edit-draft-unverified");
        return { outcome: "confirmed", editor: { token, text: proof.text, maxLength: MAX_DRAFT } };
    });
    const finish = async (token, edit) => run(async () => {
        const session = current, generation = epoch;
        if (!session || token !== session.token || (edit ? session.phase !== "editing" : session.phase === "editing"))
            return refuse("transcript-token-invalid");
        const result = await evaluate({ owner, token, target: session.target, operation: edit ? "cancel" : "close", expires: Date.now() + 2000 });
        if (epoch !== generation || !result)
            return uncertain("transcript-close-delivery-unknown");
        if (result.status === "refused")
            return refuse(result.reason ?? "transcript-close-refused");
        if (result.status === "dispatched") {
            const proof = await poll(session, edit ? "read-cancel" : "read-close", generation);
            if (proof?.status !== "ready")
                return uncertain(proof?.reason ?? "transcript-close-unverified");
        }
        else if (result.status !== "ready")
            return uncertain("transcript-close-unverified");
        if (current === session)
            current = null;
        return { outcome: "confirmed" };
    });
    return { menu, openMore: (token) => open(token, "more"), beginEdit: (token) => open(token, "editing"), cancelEdit: (token) => finish(token, true), close: (token) => finish(token, false), dispose() { disposed = true; invalidate(); contents.removeListener("did-start-navigation", navigation); contents.removeListener("render-process-gone", invalidate); } };
}
