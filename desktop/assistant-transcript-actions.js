import { randomUUID } from "node:crypto";
const TRANSCRIPT_WORLD = 1017;
const MAX_DRAFT = 12000;
const validText = (value) => typeof value === "string" && Boolean(value.trim()) && value.length <= MAX_DRAFT && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\r]/u.test(value);
// The preload must synchronously require real user activation for each
// operation (especially submit-edit) before forwarding the shape to main.
// The main handler additionally binds exact selection/route/epoch and the
// shared mutation lane; shape validity alone grants no capability.
export function parseAssistantTranscriptRequest(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return null;
    const v = value;
    const opaque = (x, max) => typeof x === "string" && x.length > 0 && x.length <= max && !/[\u0000-\u001f\u007f]/u.test(x);
    if (!opaque(v.tabId, 256) || typeof v.route !== "string" || exactRoute(v.route) !== v.route)
        return null;
    if (v.operation === "menu") {
        if (Object.keys(v).length !== (v.turnId === undefined ? 5 : 6) || !opaque(v.messageId, 211) || (v.role !== "user" && v.role !== "assistant") || !v.messageId.endsWith(":" + v.role) || v.turnId !== undefined && !opaque(v.turnId, 200))
            return null;
        return { tabId: v.tabId, route: v.route, operation: v.operation, messageId: v.messageId, role: v.role, ...(typeof v.turnId === "string" ? { turnId: v.turnId } : {}) };
    }
    if (!opaque(v.token, 256))
        return null;
    if (v.operation === "submit-edit" && Object.keys(v).length === 5 && validText(v.text))
        return { tabId: v.tabId, route: v.route, operation: v.operation, token: v.token, text: v.text };
    if (Object.keys(v).length === 4 && (v.operation === "begin-edit" || v.operation === "open-more" || v.operation === "cancel-edit" || v.operation === "close" || v.operation === "recover"))
        return { tabId: v.tabId, route: v.route, operation: v.operation, token: v.token };
    return null;
}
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
    const routeNow = () => { try {
        const u = new URL(location.href);
        return u.origin === "https://chatgpt.com" && !u.username && !u.password && !u.search && !u.hash && /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
    }
    catch {
        return null;
    } };
    const route = routeNow(), routeLive = () => routeNow() === input.target.route && Date.now() < input.expires && document.readyState !== "loading";
    if (!routeLive())
        return refuse("transcript-route-unavailable");
    const world = globalThis;
    const previousTerminal = world.__equinoxTranscriptTerminal;
    if (previousTerminal?.owner === input.owner && previousTerminal.token === input.token && previousTerminal.document === document && JSON.stringify(previousTerminal.target) === JSON.stringify(input.target) && previousTerminal.operation === input.operation)
        return { status: "ready", ...(previousTerminal.deliveredMessageId ? { deliveredMessageId: previousTerminal.deliveredMessageId } : {}) };
    const terminal = (operation, deliveredMessageId) => {
        // Keep only a minimal route/document/token-scoped terminal proof so a
        // lost isolated-world reply can be reconciled read-only, never replayed.
        world.__equinoxTranscriptTerminal = { owner: input.owner, token: input.token, target: input.target, document, operation, ...(deliveredMessageId ? { deliveredMessageId } : {}) };
        delete world.__equinoxTranscriptActionState;
        return { status: "ready", ...(deliveredMessageId ? { deliveredMessageId } : {}) };
    };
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
    const nestedAction = 'a,area,[href],button,input,select,textarea,form,[contenteditable="true"],[role="button"],[role="link"]';
    const localButton = (node) => !node.closest('a,area,[href],[role="link"],[target],form,[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') && !node.form && node.getAttribute("type") !== "submit" && node.getAttribute("type") !== "reset" && !node.querySelector(nestedAction);
    const normalizeLabel = (value) => value.trim().replace(/\s+/gu, " ");
    const uniqueId = (id) => {
        if (!id || id.length > 200 || /[\s\u0000-\u001f\u007f]/u.test(id))
            return null;
        const candidates = document.querySelectorAll("#" + CSS.escape(id));
        return candidates.length === 1 ? candidates[0] : null;
    };
    const label = (n) => (n.getAttribute("aria-label") || n.textContent || "").trim().replace(/\s+/gu, " ");
    // An accessible label cannot mask contradictory rendered action text,
    // another accessible naming source or a different title. Icon buttons
    // may have no text at all; editor contents are draft text, not its label.
    const observedNames = (n) => {
        const names = [n.getAttribute("aria-label"), n.getAttribute("title")].filter((x) => x !== null).map(normalizeLabel);
        const refs = n.getAttribute("aria-labelledby");
        if (refs !== null) {
            const ids = refs.trim().split(/\s+/u), nodes = ids.map(uniqueId);
            if (nodes.some(x => !x))
                return null;
            names.push(normalizeLabel(nodes.map(x => x?.textContent || "").join(" ")));
        }
        if (n instanceof HTMLButtonElement) {
            const text = normalizeLabel(n.innerText || "");
            if (text)
                names.push(text);
        }
        return names;
    };
    const equal = (n, labels) => { const names = observedNames(n); return !!names?.length && names.every(name => labels.includes(name)); };
    const anyName = (n, test) => [label(n), ...(observedNames(n) ?? [])].some(name => test.test(name));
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
    const idValid = (value) => Boolean(value && /^[A-Za-z0-9_:-]{1,200}$/u.test(value));
    const promptUnits = () => {
        const found = bounded(transcript, '[data-chatgpt-search-unit-key][data-chatgpt-search-message-ids][data-accepted-prompt-id]', 128);
        if (!found)
            return null;
        const pairs = found.map(node => ({ node, id: node.getAttribute("data-chatgpt-search-message-ids"), accepted: node.getAttribute("data-accepted-prompt-id") }));
        if (pairs.some(pair => !idValid(pair.id) || pair.accepted !== pair.id) || new Set(pairs.map(pair => pair.id)).size !== pairs.length)
            return null;
        return pairs;
    };
    const forbidden = '[data-testid*="attachment"],[class*="resource-card"],[data-system-hint-type],[data-prompt-link-href],[data-mcp-app-portal-target],img,audio,video,iframe,canvas,object,embed,input,select,textarea,[contenteditable="false"]';
    const plainBubble = (unit) => {
        const nodes = bounded(unit, '.bg-user-message.text-user-message,[data-user-message-bubble]', 8)?.filter(visible);
        if (!nodes || nodes.length !== 1 || nodes[0].querySelector(forbidden + ',button,[role="button"],a[href]'))
            return null;
        return nodes[0].innerText.replace(/\r\n?/gu, "\n");
    };
    if (input.operation === "verify-edit") {
        const prior = world.__equinoxTranscriptActionState;
        if (!prior || prior.owner !== input.owner || prior.token !== input.token || prior.phase !== "edit-submitted" || prior.transcript !== transcript || JSON.stringify(prior.target) !== JSON.stringify(input.target) || !prior.expected || input.text !== undefined && prior.expected !== input.text || prior.index === undefined || !prior.prefix)
            return refuse("edit-proof-owner-changed");
        if (prior.editor?.isConnected && visible(prior.editor))
            return waiting("edit-still-open");
        const pairs = promptUnits();
        if (!pairs || pairs.length <= prior.index)
            return waiting("edit-new-prompt-unavailable");
        if (prior.prefix.some((previous, i) => pairs[i]?.id !== previous))
            return refuse("edit-prefix-changed");
        const delivered = pairs[prior.index];
        if (delivered.id === id || pairs.some(pair => pair.id === id) || plainBubble(delivered.node) !== prior.expected || !delivered.node.closest('[data-turn-key]') || delivered.node.querySelector('div[contenteditable="true"][data-composer-markdown]'))
            return waiting("edit-delivery-unconfirmed");
        return terminal("verify-edit", delivered.id + ":user");
    }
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
    const ownerLive = () => {
        if (!routeLive() || !root || !root.isConnected || !transcript.isConnected || !transcript.contains(root))
            return false;
        const owners = bounded(document, '[data-transcript-key]', 16)?.filter(n => n.isConnected && !n.closest('[hidden],[inert],[aria-hidden="true"]'));
        if (owners?.length !== 1 || owners[0] !== transcript)
            return false;
        if (input.target.role === "user") {
            const matches = bounded(transcript, '[data-chatgpt-search-unit-key][data-chatgpt-search-message-ids][data-accepted-prompt-id]', 128)?.filter(n => n.getAttribute("data-chatgpt-search-message-ids") === id && n.getAttribute("data-accepted-prompt-id") === id);
            const turn = root.closest('[data-turn-key]');
            return matches?.length === 1 && matches[0] === root && !!turn && (!input.target.turnId || turn.getAttribute("data-turn-key") === input.target.turnId);
        }
        const matches = bounded(transcript, '[data-virtualized-turn] [data-turn-key]', 128)?.filter(n => n.getAttribute("data-turn-key") === input.target.turnId);
        return matches?.length === 1 && matches[0] === root;
    };
    const popups = () => bounded(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]', 32)?.filter(visible) ?? null;
    const noPending = (edit) => {
        const popup = popups();
        if (!popup || popup.length)
            return false;
        const forms = bounded(document, 'form[data-chatgpt-composer]', 8)?.filter(visible);
        if (forms?.length !== 1 || forms[0].hasAttribute("data-logged-out"))
            return false;
        const main = forms[0];
        const mainEditor = bounded(main, '#prompt-textarea[contenteditable="true"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]', 8)?.filter(visible);
        if (mainEditor?.length !== 1 || mainEditor[0] === edit || (mainEditor[0].innerText || "").replace(/[\s\u200b]/gu, "") || mainEditor[0].querySelector(forbidden))
            return false;
        if (main.querySelector('[data-testid*="attachment"],[class*="resource-card"],[data-system-hint-type],[data-prompt-link-href],[aria-busy="true"],[data-testid="stop-button"]'))
            return false;
        const inputs = bounded(document, 'input[type="file"]', 32);
        if (!inputs || inputs.some(n => n instanceof HTMLInputElement && Boolean(n.files?.length)))
            return false;
        const active = bounded(main, 'button,[role="button"],[role="switch"]', 128);
        if (!active || active.some(n => visible(n) && (anyName(n, /^(?:Remove|Turn off|Disable|Kaldır|Devre dışı bırak)\s+|(?:\s+kaldır|\s+devre dışı bırak)$/iu) || ["aria-pressed", "aria-checked", "aria-selected"].some(a => n.getAttribute(a) === "true") && anyName(n, /^(?:web search|search the web|search|web.de ara|web araması|deep research|derin araştırma|create image|create an image|görsel oluştur|study and learn|çalış ve öğren)$/iu))))
            return false;
        const pending = bounded(document, 'button,[role="button"]', 600);
        if (!pending || pending.some(n => visible(n) && anyName(n, /^(?:Stop|Durdur|Stop generating|Stop streaming|Stop response|Yanıtı durdur|Oluşturmayı durdur|Approve|Approve action|Allow|Allow once|Always allow|Deny|Reject|Confirm|Authorize|Onayla|Onayla ve devam et|İzin ver|Bir kez izin ver|Her zaman izin ver|Reddet|Yetkilendir|Proceed|Devam et|Doğrula)$/iu)))
            return false;
        const formsOrApproval = bounded(transcript, 'iframe,input:not([type="hidden"]),select,textarea,[data-testid*="approval"],[role="alertdialog"],[role="dialog"]', 128);
        if (!formsOrApproval || formsOrApproval.some(visible))
            return false;
        const edits = bounded(transcript, '[contenteditable="true"]', 16);
        return !!edits && edits.filter(visible).every(n => n === edit);
    };
    const noFormOverrides = (node) => !["form", "formaction", "formtarget", "formmethod", "formenctype", "formnovalidate", "target"].some(attr => node.hasAttribute(attr)) && !node.closest('a,area,[href],[role="link"]');
    const editControls = () => {
        const editors = bounded(root, 'div[contenteditable="true"][data-composer-markdown][aria-label]', 8)?.filter(n => visible(n) && equal(n, ["Mesajı düzenle", "Edit message"]));
        const buttons = bounded(root, 'button', 128)?.filter(visible);
        if (!editors || !buttons)
            return null;
        const cancels = buttons.filter(n => n instanceof HTMLButtonElement && n.type === "button" && equal(n, ["İptal et", "Cancel"]) && enabled(n));
        const submits = buttons.filter(n => n instanceof HTMLButtonElement && n.type === "submit" && equal(n, ["Gönder", "Send", "Send message"]));
        return editors.length === 1 && cancels.length === 1 && submits.length === 1 ? { editor: editors[0], cancel: cancels[0], submit: submits[0] } : null;
    };
    const safeEditor = (editor, cancel, submit) => {
        const fresh = editControls();
        if (!ownerLive() || !fresh || fresh.editor !== editor || fresh.cancel !== cancel || fresh.submit !== submit)
            return false;
        if (!root || editor.closest('[data-accepted-prompt-id]') !== root || cancel.closest('[data-accepted-prompt-id]') !== root || submit.closest('[data-accepted-prompt-id]') !== root ||
            !visible(editor) || !visible(cancel) || !visible(submit) || cancel.type !== "button" || submit.type !== "submit" || !equal(cancel, ["İptal et", "Cancel"]) || !equal(submit, ["Gönder", "Send", "Send message"]) ||
            !enabled(cancel) || !noFormOverrides(cancel) || !noFormOverrides(submit) || cancel.querySelector('a,area,[href],button,input,select,textarea,form,[contenteditable="true"],[role="button"]') || submit.querySelector('a,area,[href],button,input,select,textarea,form,[contenteditable="true"],[role="button"]') || editor.querySelector(forbidden + ',a[href],button,[role="button"]') || root.querySelector('[data-testid*="attachment"],[class*="resource-card"],[data-system-hint-type],[data-prompt-link-href]'))
            return false;
        const form = submit.form;
        if (cancel.form !== form || editor.closest("form") !== form || !form && !localButton(cancel))
            return false;
        if (form) {
            if (!root.contains(form) || !form.contains(editor) || !form.contains(submit) || !form.contains(cancel) || form.matches('[data-chatgpt-composer]') || form.action !== route || !["", "_self"].includes((form.getAttribute("target") ?? "").toLowerCase()) || !["", "post"].includes((form.getAttribute("method") ?? "").toLowerCase()) || form.querySelector('[name="action"],[name="target"]'))
                return false;
        }
        if (!["", "_self"].includes((document.querySelector('base[target]')?.getAttribute("target") ?? "").toLowerCase()))
            return false;
        return noPending(editor) && ownerLive();
    };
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
                else if (equal(node, ["Diğer işlemler", "Other actions", "More actions"]) && node.getAttribute("aria-haspopup") === "menu" && node.getAttribute("aria-expanded") === "false" && node.getAttribute("data-state") === "closed" && !node.hasAttribute("aria-controls") && moreAnchor(node)) {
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
    const moreAnchor = (node) => {
        const group = node.closest('.turn-action-controls[data-markdown-copy]'), phase = group?.closest('[data-talvt-turn-state]');
        return input.target.role === "assistant" && ownerLive() && visible(node) && enabled(node) && localButton(node) && equal(node, ["Diğer işlemler", "Other actions", "More actions"]) &&
            node.getAttribute("aria-haspopup") === "menu" && !!group && !!phase && root.contains(phase) && group.closest('[data-turn-key]') === root && uniqueId(node.id) === node;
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
        if (previousTerminal?.token === input.token && previousTerminal.owner === input.owner)
            return refuse("transcript-token-retired");
        delete world.__equinoxTranscriptTerminal;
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
        if (kind === "more") {
            if (!moreAnchor(button) || button.getAttribute("data-state") !== "closed" || button.getAttribute("aria-expanded") !== "false" || button.hasAttribute("aria-controls"))
                return refuse("more-trigger-unverified");
            state.more = button;
            state.moreId = button.id;
            state.moreLabel = label(button);
        }
        else {
            if (!noPending())
                return refuse("edit-provider-busy");
            const pairs = promptUnits(), position = pairs?.findIndex(pair => pair.node === root) ?? -1;
            const original = plainBubble(root);
            if (pairs && position >= 0 && original !== null && original.length <= 12000) {
                state.original = original;
                state.prefix = pairs.slice(0, position).map(pair => pair.id);
                state.index = position;
            }
        }
        if (!routeLive())
            return refuse("transcript-route-changed");
        state.phase = kind === "edit" ? "editing" : "more";
        // Verified Radix triggers open on pointerdown, not click. Dispatch once
        // on the admitted physical control only; no fallback/retry event.
        if (kind === "more")
            button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true }));
        else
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
        if (state.editor && (state.editor !== field || state.cancel !== cancels[0] || state.submit !== submits[0]))
            return refuse("edit-owner-changed");
        const draft = field.innerText.replace(/\r\n?/gu, "\n");
        if (draft.length > 12000)
            return refuse("edit-draft-bounded");
        state.editor = field;
        state.cancel = cancels[0];
        state.submit = submits[0];
        return { status: "ready", text: draft, canSubmit: state.original === draft && state.index !== undefined && safeEditor(field, state.cancel, state.submit) };
    }
    if (input.operation === "insert-edit" || input.operation === "submit-edit") {
        const editor = state.editor, cancel = state.cancel, submit = state.submit, text = input.text;
        if (!editor || !cancel || !submit || typeof text !== "string" || !text.trim() || text.length > 12000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\r]/u.test(text) || !state.original || text === state.original || state.index === undefined || !safeEditor(editor, cancel, submit))
            return refuse("edit-submission-unavailable");
        const exactText = () => editor.innerText.replace(/\r\n?/gu, "\n");
        if (input.operation === "insert-edit") {
            if (state.phase !== "editing" || exactText() !== state.original)
                return refuse("edit-draft-changed");
            editor.focus();
            const selection = document.getSelection();
            if (document.activeElement !== editor || !selection || !safeEditor(editor, cancel, submit) || !routeLive() || exactText() !== state.original)
                return refuse("edit-focus-changed");
            const range = document.createRange();
            range.selectNodeContents(editor);
            selection.removeAllRanges();
            selection.addRange(range);
            const selected = selection.rangeCount === 1 ? selection.getRangeAt(0) : null;
            if (!selected || selected.startContainer !== range.startContainer || selected.endContainer !== range.endContainer || selected.startOffset !== range.startOffset || selected.endOffset !== range.endOffset || !safeEditor(editor, cancel, submit) || exactText() !== state.original || !routeLive())
                return refuse("edit-range-changed");
            state.phase = "edit-inserted";
            state.expected = text;
            try {
                if (!document.execCommand("insertText", false, text) || exactText() !== text)
                    return { status: "dispatched", reason: "edit-insertion-unconfirmed" };
            }
            catch {
                return { status: "dispatched", reason: "edit-insertion-unconfirmed" };
            }
            return { status: "dispatched" };
        }
        if (state.phase !== "edit-inserted" || state.expected !== text || exactText() !== text || document.activeElement !== editor || !enabled(submit) || !safeEditor(editor, cancel, submit) || !routeLive())
            return refuse("edit-submission-not-ready");
        state.phase = "edit-submitted";
        submit.click(); // one dispatch; never replay
        return { status: "dispatched" };
    }
    if (input.operation === "cancel") {
        const { editor, cancel, submit } = state;
        if ((state.phase !== "editing" && state.phase !== "edit-inserted") || !editor || !cancel || !submit || !safeEditor(editor, cancel, submit) || !routeLive())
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
        if (!ownerLive() || !controls()?.some(r => r.item.kind === "edit"))
            return waiting("edit-trigger-not-restored");
        return terminal("read-cancel");
    }
    const ownedMore = () => {
        const trigger = state.more;
        if (!trigger || !moreAnchor(trigger) || state.moreId !== trigger.id || state.moreLabel !== label(trigger) || trigger.getAttribute("aria-expanded") !== "true" || trigger.getAttribute("data-state") !== "open")
            return null;
        const p = popups(), linked = trigger.getAttribute("aria-controls"), popup = uniqueId(linked);
        if (!p || p.length !== 1 || !popup || p[0] !== popup || !popup.matches('[role="menu"][data-radix-menu-content][data-state="open"]') || popup.getAttribute("aria-labelledby") !== trigger.id || state.popup && state.popup !== popup || state.popupId && state.popupId !== linked)
            return null;
        return popup;
    };
    if (input.operation === "read-more") {
        if (state.phase !== "more" || !state.more?.isConnected || state.more.getAttribute("aria-expanded") !== "true")
            return waiting("more-not-open");
        const popup = ownedMore();
        if (!popup)
            return refuse("more-menu-owner-unverified");
        state.popup = popup;
        state.popupId = popup.id;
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
        if (state.phase === "menu")
            return terminal("read-close");
        if (state.phase !== "more" || !state.more || !state.popup || ownedMore() !== state.popup || !routeLive())
            return refuse("more-close-unverified");
        // Dismiss the exact linked Radix popup by its ordinary Escape event.
        // Never click the trigger again, send a global Escape or replay.
        state.phase = "closing";
        state.popup.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        return { status: "dispatched" };
    }
    if (input.operation === "read-close") {
        if (state.phase !== "closing")
            return refuse("more-close-not-owned");
        if (!state.more || !moreAnchor(state.more) || state.more.id !== state.moreId || label(state.more) !== state.moreLabel || state.more.getAttribute("aria-expanded") !== "false" || state.more.getAttribute("data-state") !== "closed" || state.more.hasAttribute("aria-controls") || state.popup && visible(state.popup) || popups()?.length !== 0)
            return waiting("more-still-open");
        return terminal("read-close");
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
    const poll = async (session, operation, generation, text, stillSelected = () => true, timeout = 2000) => {
        const expires = Date.now() + timeout;
        do {
            if (epoch !== generation || current !== session || !stillSelected())
                return null;
            const result = await evaluate({ owner, token: session.token, target: session.target, operation, expires, ...(text !== undefined ? { text } : {}) });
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
            session.phase = phase;
            return uncertain("transcript-action-delivery-unknown");
        }
        if (result.status === "refused")
            return refuse(result.reason ?? "transcript-action-refused");
        if (result.status !== "dispatched") {
            session.phase = phase;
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
        return { outcome: "confirmed", editor: { token, text: proof.text, maxLength: MAX_DRAFT, canSubmit: proof.canSubmit === true } };
    });
    const submitEdit = async (token, text, stillSelected = () => true) => run(async () => {
        const session = current, generation = epoch;
        if (!session || token !== session.token || session.phase !== "editing" || !validText(text) || !stillSelected())
            return refuse("edit-token-invalid");
        const same = () => epoch === generation && current === session && stillSelected() && valid(session.target);
        const inserted = await evaluate({ owner, token, target: session.target, operation: "insert-edit", text, expires: Date.now() + 2000 });
        if (!same() || !inserted) {
            session.phase = "edit-submitted";
            return uncertain("edit-insertion-delivery-unknown");
        }
        if (inserted.status === "refused")
            return refuse(inserted.reason ?? "edit-insertion-refused");
        if (inserted.status !== "dispatched" || inserted.reason) {
            session.phase = "edit-submitted";
            return uncertain(inserted.reason ?? "edit-insertion-unverified");
        }
        // Explicitly admitted human operation, only one click in the same target.
        // Retire submit admission before dispatch, even if IPC reply is lost.
        session.phase = "edit-submitted";
        if (!same())
            return uncertain("edit-selection-changed");
        const submitted = await evaluate({ owner, token, target: session.target, operation: "submit-edit", text, expires: Date.now() + 2000 });
        if (!same() || submitted?.status !== "dispatched")
            return uncertain(submitted?.reason ?? "edit-delivery-unknown");
        const proof = await poll(session, "verify-edit", generation, text, stillSelected, 8000);
        if (proof?.status !== "ready" || !proof.deliveredMessageId)
            return uncertain(proof?.reason ?? "edit-delivery-unverified");
        if (current === session)
            current = null;
        return { outcome: "confirmed", deliveredMessageId: proof.deliveredMessageId };
    });
    const finish = async (token, edit) => run(async () => {
        const session = current, generation = epoch;
        if (!session || token !== session.token || session.closing || (edit ? session.phase !== "editing" : session.phase === "editing" || session.phase === "edit-submitted"))
            return refuse("transcript-token-invalid");
        session.closing = edit ? "cancel" : "close";
        const result = await evaluate({ owner, token, target: session.target, operation: edit ? "cancel" : "close", expires: Date.now() + 2000 });
        if (epoch !== generation || !result)
            return uncertain("transcript-close-delivery-unknown");
        if (result.status === "refused") {
            delete session.closing;
            return refuse(result.reason ?? "transcript-close-refused");
        }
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
    const recover = async (token, stillSelected = () => true) => run(async () => {
        const session = current, generation = epoch;
        if (!session || token !== session.token || !stillSelected())
            return uncertain("transcript-recovery-owner-lost");
        const operation = session.closing === "cancel" ? "read-cancel" : session.closing === "close" ? "read-close" : session.phase === "edit-submitted" ? "verify-edit" : session.phase === "editing" ? "read-edit" : session.phase === "more" ? "read-more" : "read";
        const proof = await poll(session, operation, generation, undefined, stillSelected);
        if (proof?.status !== "ready")
            return uncertain(proof?.reason ?? "transcript-recovery-unverified");
        if (session.closing || session.phase === "edit-submitted") {
            if (session.phase === "edit-submitted" && !proof.deliveredMessageId)
                return uncertain("transcript-recovery-unverified");
            if (current === session)
                current = null;
            return { outcome: "confirmed", ...(proof.deliveredMessageId ? { deliveredMessageId: proof.deliveredMessageId } : {}) };
        }
        if (session.phase === "editing" && typeof proof.text === "string")
            return { outcome: "confirmed", editor: { token, text: proof.text, maxLength: MAX_DRAFT, canSubmit: proof.canSubmit === true } };
        if ((session.phase === "menu" || session.phase === "more") && proof.items)
            return { outcome: "confirmed", menu: { token, title: session.phase === "more" ? "Other actions" : session.target.role === "user" ? "Message actions" : "Response actions", items: proof.items } };
        return uncertain("transcript-recovery-unverified");
    });
    return { menu, openMore: (token) => open(token, "more"), beginEdit: (token) => open(token, "editing"), cancelEdit: (token) => finish(token, true), submitEdit, recover, close: (token) => finish(token, false), dispose() { disposed = true; invalidate(); contents.removeListener("did-start-navigation", navigation); contents.removeListener("render-process-gone", invalidate); } };
}
