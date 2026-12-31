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
    if ((v.operation === "confirm-retry" || v.operation === "cancel-retry") && Object.keys(v).length === 5 && opaque(v.confirmationToken, 256))
        return { tabId: v.tabId, route: v.route, operation: v.operation, token: v.token, confirmationToken: v.confirmationToken };
    if (v.operation === "submit-edit" && Object.keys(v).length === 5 && validText(v.text))
        return { tabId: v.tabId, route: v.route, operation: v.operation, token: v.token, text: v.text };
    if (Object.keys(v).length === 4 && (v.operation === "begin-edit" || v.operation === "open-more" || v.operation === "open-feedback" || v.operation === "open-fork" || v.operation === "cancel-edit" || v.operation === "abandon-edit" || v.operation === "close" || v.operation === "recover" || v.operation === "copy" || v.operation === "prepare-retry"))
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
        return { status: "ready", ...(previousTerminal.deliveredMessageId ? { deliveredMessageId: previousTerminal.deliveredMessageId } : {}), ...(previousTerminal.responseMessageId ? { responseMessageId: previousTerminal.responseMessageId } : {}) };
    const terminal = (operation, deliveredMessageId, responseMessageId) => {
        // Keep only a minimal route/document/token-scoped terminal proof so a
        // lost isolated-world reply can be reconciled read-only, never replayed.
        world.__equinoxTranscriptTerminal = { owner: input.owner, token: input.token, target: input.target, document, operation, ...(deliveredMessageId ? { deliveredMessageId } : {}), ...(responseMessageId ? { responseMessageId } : {}) };
        delete world.__equinoxTranscriptActionState;
        return { status: "ready", ...(deliveredMessageId ? { deliveredMessageId } : {}), ...(responseMessageId ? { responseMessageId } : {}) };
    };
    const visibleGeometry = (node, allowOpacity = false) => {
        if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        const rect = node.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1)
            return false;
        for (let n = node, depth = 0; n && depth < 32; n = n.parentElement, depth++) {
            const s = getComputedStyle(n);
            if (s.display === "none" || s.visibility !== "visible" || !allowOpacity && Number(s.opacity) === 0)
                return false;
        }
        return true;
    };
    const visible = (node) => visibleGeometry(node);
    const potentialVisible = (node) => visibleGeometry(node, true);
    const enabled = (node) => !node.disabled && node.getAttribute("aria-disabled") !== "true";
    const nestedAction = 'a,area,button,input,select,textarea,form,[contenteditable="true"],[role="button"],[role="link"],[role="menuitem"],[target],[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]';
    const decorativeGlyph = (node, owner) => {
        // SVG <use href="...svg#glyph"> is an observed noninteractive
        // provider icon reference, not a navigation target. No HTML/SVG
        // anchor, arbitrary href, navigable descendant or remote sprite is
        // exempted from the local-action check.
        if (node.namespaceURI !== "http://www.w3.org/2000/svg" || node.localName !== "use" || !owner.contains(node) || node.children.length)
            return false;
        const svg = node.closest("svg");
        if (!svg || !owner.contains(svg) || svg.namespaceURI !== "http://www.w3.org/2000/svg" || svg.getAttribute("aria-hidden") !== "true" ||
            svg.closest('a,area,button,[role="button"],[role="menuitem"],[role="link"]') !== owner)
            return false;
        let part = node, depth = 0;
        for (; part && depth++ < 8; part = part.parentElement) {
            if (part.hasAttribute("role") || part.hasAttribute("tabindex") || part.hasAttribute("focusable") && part.getAttribute("focusable") !== "false" ||
                Array.from(part.attributes).some(attribute => /^on/iu.test(attribute.name)))
                return false;
            if (part === svg)
                break;
            if (part !== node && (part.hasAttribute("href") || part.hasAttributeNS("http://www.w3.org/1999/xlink", "href")))
                return false;
        }
        if (part !== svg)
            return false;
        const href = node.getAttribute("href"), xlink = node.getAttributeNS("http://www.w3.org/1999/xlink", "href");
        if (!href && !xlink || href !== null && xlink !== null && href !== xlink)
            return false;
        try {
            const target = new URL(href ?? xlink, location.href);
            return target.protocol === "https:" && target.origin === location.origin && !target.username && !target.password && !target.search &&
                /^\/cdn\/assets\/startup-v2\/optimized\/assets\/icons-[a-f0-9]{8,64}\.svg$/u.test(target.pathname) && /^#codex-icon-[a-z0-9-]{1,120}$/u.test(target.hash);
        }
        catch {
            return false;
        }
    };
    const hasNestedAction = (owner) => {
        if (owner.querySelector(nestedAction))
            return true;
        const refs = owner.querySelectorAll('[href],[xlink\\:href]');
        return refs.length > 16 || Array.from(refs).some(node => !decorativeGlyph(node, owner));
    };
    const localButton = (node) => !node.closest('a,area,[href],[role="link"],[target],form,[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') && !node.form && node.getAttribute("type") !== "submit" && node.getAttribute("type") !== "reset" && !hasNestedAction(node);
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
        if (n instanceof HTMLElement && (n instanceof HTMLButtonElement || n.matches('[role="menuitem"]'))) {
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
    const canonical = /\/c\/([A-Za-z0-9_-]{8,160})$/u.exec(input.target.route)?.[1] ?? null;
    const conversationRoot = () => {
        const markers = bounded(document, '[data-chatgpt-conversation-selection-target]', 32);
        if (!markers || !canonical)
            return null;
        const exact = markers.filter(n => n.getAttribute("data-chatgpt-conversation-selection-target") === canonical && n.isConnected && !n.closest('[hidden],[inert],[aria-hidden="true"]'));
        const outer = exact.filter(n => !exact.some(other => other !== n && other.contains(n)));
        // Actual transcript-key wrappers are per message, not conversation
        // roots. Only the exact canonical route's unique selection owner admits
        // cross-unit controls in that same physical response turn.
        return outer.length === 1 ? outer[0] : null;
    };
    const transcript = conversationRoot();
    if (!transcript)
        return refuse("transcript-canonical-owner-unverified");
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
    const turnKey = input.target.turnId;
    if (!turnKey || !idValid(turnKey))
        return refuse("turn-identity-invalid");
    const physicalTurn = () => {
        const matches = bounded(transcript, '[data-virtualized-turn] [data-turn-key]', 128)?.filter(n => n.getAttribute("data-turn-key") === turnKey);
        if (!matches)
            return null;
        const outer = matches.filter(n => !matches.some(other => other !== n && other.contains(n)));
        if (outer.length !== 1)
            return null;
        const turn = outer[0], virtual = turn.closest('[data-virtualized-turn]');
        return virtual && transcript.contains(virtual) && matches.every(n => turn.contains(n)) ? turn : null;
    };
    const turn = physicalTurn();
    if (!turn)
        return refuse("transcript-physical-turn-unverified");
    const providerUnitShown = (node) => {
        if (potentialVisible(node))
            return true;
        if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only') || getComputedStyle(node).display !== "contents" || getComputedStyle(node).visibility !== "visible")
            return false;
        let budget = 128;
        const descendants = (candidate, depth) => {
            if (depth > 4)
                return false;
            for (const child of candidate.children) {
                if (--budget < 0)
                    return false;
                if (potentialVisible(child))
                    return true;
                if (!child.closest('[hidden],[inert],[aria-hidden="true"],.sr-only') && getComputedStyle(child).display === "contents" && getComputedStyle(child).visibility === "visible" && descendants(child, depth + 1))
                    return true;
            }
            return false;
        };
        return descendants(node, 0);
    };
    const exactUnit = (role) => {
        const markers = bounded(turn, '[data-chatgpt-search-unit-key][data-chatgpt-search-message-ids]', 16)?.filter(n => providerUnitShown(n) && n.getAttribute("data-chatgpt-search-unit-key")?.endsWith(":" + role) && n.closest('[data-turn-key]')?.getAttribute("data-turn-key") === turnKey);
        if (!markers || markers.length !== 1)
            return null;
        const unit = markers[0], wrapper = unit.closest('[data-transcript-key]');
        if (!wrapper || !turn.contains(wrapper) || !wrapper.getAttribute("data-transcript-key") || wrapper.closest('[data-turn-key]')?.getAttribute("data-turn-key") !== turnKey)
            return null;
        return unit;
    };
    const userUnit = exactUnit("user"), assistantUnit = exactUnit("assistant");
    if (!userUnit)
        return refuse("prompt-owner-unverified");
    const userId = userUnit.getAttribute("data-chatgpt-search-message-ids"), accepted = userUnit.getAttribute("data-accepted-prompt-id");
    if (!idValid(userId) || accepted !== userId || userId !== turnKey)
        return refuse("prompt-accepted-id-mismatch");
    const userWrapper = userUnit.closest('[data-transcript-key]');
    const assistantWrapper = assistantUnit?.closest('[data-transcript-key]');
    let assistantFailure = "assistant-message-unverified";
    const assistantIdentifiers = () => {
        if (!assistantUnit) {
            assistantFailure = "assistant-search-unit-missing";
            return null;
        }
        if (!assistantWrapper || assistantWrapper === userWrapper) {
            assistantFailure = "assistant-transcript-wrapper-conflict";
            return null;
        }
        if (assistantUnit.hasAttribute("data-accepted-prompt-id")) {
            assistantFailure = "assistant-user-marker-conflict";
            return null;
        }
        const raw = assistantUnit.getAttribute("data-chatgpt-search-message-ids")?.trim() ?? "";
        const identifiers = raw ? raw.split(/\s+/u) : [];
        if (!identifiers.length) {
            assistantFailure = "assistant-search-id-missing";
            return null;
        }
        if (identifiers.length > 8) {
            assistantFailure = "assistant-search-id-bounded";
            return null;
        }
        if (identifiers.some(value => !idValid(value))) {
            assistantFailure = "assistant-search-id-shape";
            return null;
        }
        if (identifiers.includes(userId)) {
            assistantFailure = "assistant-search-id-user-conflict";
            return null;
        }
        // The provider can publish the same chunk identifier repeatedly in
        // one physical search unit. This is a set of response identities,
        // not a list of separately owned messages. Normalize only here;
        // projectionIdOf still receives the untouched full attribute, as in
        // the snapshot (a repeated token remains a multi-token turn ID).
        const unique = [...new Set(identifiers)];
        // Repetition within one attribute is harmless; a second physical
        // search-unit owner is not. Check exact token membership, including
        // hidden units, before admitting a response or proving regeneration.
        const all = bounded(transcript, '[data-chatgpt-search-unit-key][data-chatgpt-search-message-ids]', 512);
        if (!all) {
            assistantFailure = "assistant-search-owner-bounded";
            return null;
        }
        let competing = 0;
        for (const candidate of all) {
            if (candidate === assistantUnit)
                continue;
            const other = candidate.getAttribute("data-chatgpt-search-message-ids")?.trim();
            if (other?.split(/\s+/u).some(value => unique.includes(value)))
                competing++;
        }
        if (competing) {
            assistantFailure = "assistant-search-owner-conflict-" + Math.min(competing, 9);
            return null;
        }
        return unique;
    };
    const projectionIdOf = (value) => { const normalized = value?.trim() ?? ""; return idValid(normalized) ? normalized : null; };
    let assistantProjectionSource = "turn-multi";
    const assistantProjectionId = () => {
        if (!assistantIdentifiers() || !assistantUnit || !assistantWrapper)
            return null;
        // Mirror the provider snapshot's actual outer assistant-unit selection
        // and identifier precedence, not an inferred constituent of a multi-ID
        // string. The exact physical turn and fresh main snapshot already bind
        // this candidate; another row, descendant alias or user unit never can.
        const selector = '[data-chatgpt-search-unit-key$=":assistant"],[data-content-search-unit-key$=":assistant"],[data-message-author-role="assistant"],section[data-turn="assistant"][data-testid],[data-conversation-role="assistant"][data-chatgpt-selection-message-id]';
        const observed = bounded(turn, selector, 128)?.filter(providerUnitShown);
        if (!observed) {
            assistantFailure = "assistant-projection-bounded";
            return null;
        }
        if (turn.matches(selector) && providerUnitShown(turn))
            observed.unshift(turn);
        const outer = observed.filter(n => !observed.some(other => other !== n && other.contains(n)));
        const owned = outer.filter(n => n !== userUnit && !n.contains(userUnit) && n.contains(assistantUnit) && n.closest('[data-turn-key]')?.getAttribute("data-turn-key") === turnKey &&
            (assistantWrapper.contains(n) || n.contains(assistantWrapper)) && n.closest('[data-chatgpt-conversation-selection-target]') === transcript);
        if (owned.length !== 1 || outer.some(n => n !== owned[0] && (!assistantWrapper.contains(n) || n.contains(userUnit) || n.closest('[data-turn-key]')?.getAttribute("data-turn-key") !== turnKey))) {
            assistantFailure = "assistant-projection-owner-unverified";
            return null;
        }
        const unit = owned[0];
        const raw = projectionIdOf(unit.getAttribute("data-chatgpt-search-message-ids")), directMessage = projectionIdOf(unit.getAttribute("data-message-id")), directSelection = projectionIdOf(unit.getAttribute("data-chatgpt-selection-message-id"));
        assistantProjectionSource = outer.length > 1 ? "turn-multiple-owners" : raw ? "raw-single" : directMessage ? "direct-message" : directSelection ? "direct-selection" : assistantIdentifiers()?.length === 1 ? "turn-single" : "turn-multi";
        const projected = outer.length > 1 ? turnKey : raw ?? directMessage ?? directSelection ?? turnKey;
        // A provider may expose a distinct, exact logical response ID (e.g.
        // data-message-id) in addition to the two rendered chunk IDs. This is
        // the same marker the snapshot uses and is not an arbitrary alias.
        return projected !== userId || projected === turnKey ? projected : null;
    };
    const assistantMatches = () => {
        const projected = assistantProjectionId();
        if (!projected)
            return false;
        if (projected !== id) {
            assistantFailure = "assistant-projection-id-mismatch-" + assistantProjectionSource + (id === turnKey ? "-snapshot-turn" : "-snapshot-other");
            return false;
        }
        return true;
    };
    if (input.operation === "verify-retry") {
        const prior = world.__equinoxTranscriptActionState, admission = prior?.retryConfirmation;
        if (!prior || prior.owner !== input.owner || prior.token !== input.token || prior.phase !== "retry-dispatched" || prior.transcript !== transcript || JSON.stringify(prior.target) !== JSON.stringify(input.target) || !admission || admission.userId !== userId)
            return refuse("retry-proof-owner-changed");
        const activePopup = bounded(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]', 32)?.filter(visible);
        // A provider-owned model picker is not proof of regeneration. Do not
        // guess a model, click an unrelated popup or automatically re-dispatch.
        if (!activePopup || activePopup.length)
            return waiting("retry-provider-popup-unverified");
        const identifiers = assistantIdentifiers();
        if (!identifiers || identifiers.some(value => admission.oldIds.includes(value)))
            return waiting("retry-new-response-id-unconfirmed");
        const nestedBodies = assistantUnit ? bounded(assistantUnit, '[data-markdown-text-style="assistant-message"]', 16) : null;
        const bodies = nestedBodies && assistantUnit ? [...nestedBodies, ...(assistantUnit.matches('[data-markdown-text-style="assistant-message"]') ? [assistantUnit] : [])].filter(visible) : null;
        if (!bodies?.some(node => Boolean(node.innerText?.trim() || node.textContent?.trim())))
            return waiting("retry-response-body-unconfirmed");
        if (!routeLive() || conversationRoot() !== transcript || physicalTurn() !== turn || exactUnit("user") !== userUnit || exactUnit("assistant") !== assistantUnit)
            return refuse("retry-proof-owner-changed");
        // A multi-ID assistant projection is publicly keyed by its exact
        // physical turn, so its public ID can stay unchanged across a retry.
        const projected = assistantProjectionId();
        return projected ? terminal("verify-retry", undefined, projected + ":assistant") : waiting("retry-projection-id-unconfirmed");
    }
    let root = null;
    if (input.target.role === "user") {
        if (userId !== id)
            return refuse("prompt-message-id-mismatch");
        root = userUnit;
    }
    else {
        if (!assistantMatches())
            return refuse(assistantFailure);
        root = turn;
    }
    if (!root || !root.isConnected || root.closest('[hidden],[inert],[aria-hidden="true"]'))
        return refuse("transcript-target-unavailable");
    const ownerLive = () => {
        if (!routeLive() || !root || !root.isConnected || conversationRoot() !== transcript || physicalTurn() !== turn || exactUnit("user") !== userUnit ||
            userUnit.getAttribute("data-chatgpt-search-message-ids") !== userId || userUnit.getAttribute("data-accepted-prompt-id") !== accepted || userUnit.closest('[data-transcript-key]') !== userWrapper)
            return false;
        return input.target.role === "user" ? root === userUnit && userId === id : root === turn && exactUnit("assistant") === assistantUnit && assistantUnit?.closest('[data-transcript-key]') === assistantWrapper && assistantMatches();
    };
    const popups = () => bounded(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]', 32)?.filter(visible) ?? null;
    const noPending = (edit, allowedPopup) => {
        const popup = popups();
        if (!popup || (allowedPopup ? popup.length !== 1 || popup[0] !== allowedPopup : popup.length !== 0))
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
        if (!active || active.some(n => potentialVisible(n) && (anyName(n, /^(?:Remove|Turn off|Disable|Kaldır|Devre dışı bırak)\s+|(?:\s+kaldır|\s+devre dışı bırak)$/iu) || ["aria-pressed", "aria-checked", "aria-selected"].some(a => n.getAttribute(a) === "true") && anyName(n, /^(?:web search|search the web|search|web.de ara|web araması|deep research|derin araştırma|create image|create an image|görsel oluştur|study and learn|çalış ve öğren)$/iu))))
            return false;
        const pending = bounded(document, 'button,[role="button"]', 600);
        if (!pending || pending.some(n => potentialVisible(n) && anyName(n, /^(?:Stop|Durdur|Stop generating|Stop streaming|Stop response|Yanıtı durdur|Oluşturmayı durdur|Approve|Approve action|Allow|Allow once|Always allow|Deny|Reject|Confirm|Authorize|Onayla|Onayla ve devam et|İzin ver|Bir kez izin ver|Her zaman izin ver|Reddet|Yetkilendir|Proceed|Devam et|Doğrula)$/iu)))
            return false;
        const formsOrApproval = bounded(transcript, 'iframe,input:not([type="hidden"]),select,textarea,[data-testid*="approval"],[role="alertdialog"],[role="dialog"]', 128);
        if (!formsOrApproval || formsOrApproval.some(potentialVisible))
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
    const userActionGroup = (node) => {
        const copy = node.closest('[data-markdown-copy]');
        if (!copy || !root.contains(copy) || node.closest('[data-accepted-prompt-id]') !== root)
            return null;
        const group = node.closest('[class~="group/user-message"]');
        const actions = node.closest(".turn-action-controls");
        if (actions && root.contains(actions) && actions.contains(copy))
            return actions;
        return group && root.contains(group) && group.contains(copy) ? group : copy;
    };
    const assistantActionGroup = (node) => {
        const group = node.closest('.turn-action-controls[data-markdown-copy]'), phase = group?.closest('[data-talvt-turn-state]');
        return group && phase && root.contains(phase) && group.closest('[data-turn-key]') === root ? group : null;
    };
    const semanticActionName = (node) => {
        const labels = input.target.role === "user" ? ["Mesajı düzenle", "Edit message", "Kopyala", "Copy", "Paylaş", "Share"] :
            ["Kopyala", "Copy", "Geri bildirim", "Feedback", "Sesli oku", "Read aloud", "Paylaş", "Share", "Diğer işlemler", "Other actions", "More actions"];
        // Hover-only admission requires positive accessible label and agreement
        // with every other observed naming channel, not merely hidden text.
        return labels.includes(node.getAttribute("aria-label") ?? "") && equal(node, labels);
    };
    const hoverAction = (node, group) => {
        if (!ownerLive() || !group.contains(node) || !root.contains(group) || !node.isConnected || !enabled(node) || !semanticActionName(node) ||
            node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only') || node.getAttribute("role") && !node.matches('[role="button"]'))
            return false;
        const rect = node.getBoundingClientRect(), groupRect = group.getBoundingClientRect(), rootRect = root.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2 || groupRect.width < 1 || groupRect.height < 1 || rootRect.width < 1 || rootRect.height < 1)
            return false;
        let hovered = false, depth = 0;
        for (let n = node; n && depth++ < 48; n = n.parentElement) {
            const css = getComputedStyle(n);
            if (css.display === "none" || css.clip !== "auto" || /^(?:inset\(50%|circle\(0(?:px|%|\s|\)))/u.test(css.clipPath))
                return false;
            if (css.visibility !== "visible" || Number(css.opacity) === 0) {
                // Permit only the exact turn action wrapper (or owned descendants)
                // with a positive hover/focus reveal utility on the concealed node.
                // Do not exempt a hidden transcript, arbitrary ancestor or CSS box.
                const classes = Array.from(n.classList), inside = group.contains(n);
                const hoverReveal = (value) => /(?:^|:)(?:group-hover(?:\/[^:]+)?|hover|group-focus-within(?:\/[^:]+)?|focus-within|group-focus-visible(?:\/[^:]+)?|focus-visible):/u.test(value);
                const variableReveal = n.matches('.turn-action-controls') && classes.includes("opacity-(--actions-opacity)") && classes.includes("[--actions-opacity:0]") &&
                    classes.includes("focus-within:[--actions-opacity:1]") && classes.includes("group-[:is(:hover,:focus-within)]/user-message:[--actions-opacity:1]");
                const revealedOpacity = variableReveal || classes.some(value => hoverReveal(value) && /(?:^|:)opacity-100$/u.test(value));
                const revealedVisibility = classes.some(value => hoverReveal(value) && /(?:^|:)visible$/u.test(value));
                if (!inside || Number(css.opacity) === 0 && !revealedOpacity || css.visibility !== "visible" && !revealedVisibility)
                    return false;
                hovered = true;
            }
        }
        return hovered;
    };
    const controlAvailable = (node, group) => visible(node) || hoverAction(node, group);
    let controlsFailure = "message-controls-unavailable";
    const rootNames = (kind) => kind === "more" ? ["Diğer işlemler", "Other actions", "More actions"] : ["Geri bildirim", "Feedback"];
    const rootAnchorGate = (node, kind) => {
        if (input.target.role !== "assistant" || !ownerLive())
            return "owner";
        const group = assistantActionGroup(node);
        if (!group)
            return "group";
        if (!controlAvailable(node, group))
            return "geometry";
        if (!enabled(node))
            return "disabled";
        if (!localButton(node))
            return "local";
        if (!equal(node, rootNames(kind)))
            return "label";
        if (node.getAttribute("aria-haspopup") !== "menu")
            return "popup";
        if (!node.id)
            return "id-missing";
        if (uniqueId(node.id) !== node)
            return "id-conflict";
        return null;
    };
    const closedAnchorGate = (node) => {
        if (node.getAttribute("aria-expanded") !== "false")
            return node.hasAttribute("aria-expanded") ? "expanded-other" : "expanded-missing";
        if (node.getAttribute("data-state") !== "closed")
            return node.hasAttribute("data-state") ? "state-other" : "state-missing";
        if (node.hasAttribute("aria-controls")) {
            const id = node.getAttribute("aria-controls");
            if (!id)
                return "closed-controls-empty";
            return uniqueId(id) ? "closed-controls-present" : "closed-controls-unresolved";
        }
        return null;
    };
    let controlsDiagnostic;
    const controls = () => {
        const buttons = bounded(root, 'button', 128);
        if (!buttons) {
            controlsFailure = "message-controls-bounded";
            return null;
        }
        const rows = [];
        let semantic = 0, owned = 0, geometry = 0, labels = 0;
        const diagnostics = { more: [], feedback: [] };
        for (const node of buttons) {
            if (input.target.role === "assistant" && node instanceof HTMLButtonElement) {
                for (const kind of ["more", "feedback"]) {
                    if (!rootNames(kind).includes(node.getAttribute("aria-label") ?? "") && !rootNames(kind).includes(label(node)))
                        continue;
                    const gate = !semanticActionName(node) ? "semantic" : rootAnchorGate(node, kind) ?? closedAnchorGate(node) ?? "ready";
                    if (diagnostics[kind].length < 9)
                        diagnostics[kind].push(gate);
                }
            }
            if (!(node instanceof HTMLButtonElement) || !semanticActionName(node))
                continue;
            semantic++;
            const group = input.target.role === "user" ? userActionGroup(node) : assistantActionGroup(node);
            if (!group)
                continue;
            owned++;
            if (!enabled(node) || !controlAvailable(node, group))
                continue;
            geometry++;
            let kind = "unavailable", id = "";
            if (input.target.role === "user") {
                if (equal(node, ["Mesajı düzenle", "Edit message"]) && localButton(node)) {
                    id = "edit";
                    kind = "edit";
                }
                else if (equal(node, ["Kopyala", "Copy"]) && localButton(node)) {
                    id = "copy";
                    kind = "copy";
                }
                else if (equal(node, ["Paylaş", "Share"]))
                    id = "share";
            }
            else {
                if (equal(node, ["Kopyala", "Copy"]) && localButton(node)) {
                    id = "copy";
                    kind = "copy";
                }
                else if (equal(node, rootNames("feedback"))) {
                    id = "feedback";
                    if (!rootAnchorGate(node, "feedback") && !closedAnchorGate(node))
                        kind = "feedback";
                }
                else if (equal(node, ["Sesli oku", "Read aloud"]))
                    id = "read-aloud";
                else if (equal(node, ["Paylaş", "Share"]))
                    id = "share";
                else if (equal(node, rootNames("more"))) {
                    id = "more";
                    if (!rootAnchorGate(node, "more") && !closedAnchorGate(node))
                        kind = "more";
                }
            }
            if (id) {
                labels++;
                const detail = kind === "unavailable" && (id === "more" || id === "feedback") ? rootAnchorGate(node, id) ?? closedAnchorGate(node) : null;
                rows.push({ item: { id, label: label(node), kind, disabled: kind === "unavailable", ...(detail ? { detail: "transcript-menu-" + detail } : {}) }, button: node });
            }
        }
        controlsDiagnostic = input.target.role === "assistant" && ["more", "feedback"].some(kind => diagnostics[kind].length !== 1 || diagnostics[kind][0] !== "ready") ?
            ["more", "feedback"].map(kind => kind + "=" + (diagnostics[kind].join(",") || "absent")).join("; ") : undefined;
        if (new Set(rows.map(r => r.item.id)).size !== rows.length) {
            controlsFailure = "message-controls-duplicate";
            return null;
        }
        if (!rows.length)
            controlsFailure = !buttons.length ? "message-controls-none" : !semantic ? "message-controls-label-unverified" : !owned ? "message-controls-owner-unverified" : !geometry ? "message-controls-hidden-or-disabled" : !labels ? "message-controls-action-unverified" : "message-controls-unavailable";
        return rows;
    };
    const closedAnchor = (node) => closedAnchorGate(node) === null;
    const rootAnchor = (node, kind) => rootAnchorGate(node, kind) === null;
    if (input.operation === "read") {
        if (world.__equinoxTranscriptActionState?.owner === input.owner && world.__equinoxTranscriptActionState.phase !== "menu" && world.__equinoxTranscriptActionState.token !== input.token)
            return refuse("transcript-action-in-progress");
        const p = popups();
        if (!p || p.length)
            return refuse("provider-popup-active");
        const rows = controls();
        if (!rows?.length)
            return refuse(controlsFailure);
        if (previousTerminal?.token === input.token && previousTerminal.owner === input.owner)
            return refuse("transcript-token-retired");
        delete world.__equinoxTranscriptTerminal;
        world.__equinoxTranscriptActionState = { owner: input.owner, token: input.token, target: input.target, root, transcript, rows, phase: "menu" };
        return { status: "ready", items: rows.map(r => r.item), ...(controlsDiagnostic ? { diagnostic: controlsDiagnostic } : {}) };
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
        if (kind !== "edit") {
            if (!rootAnchor(button, kind) || !closedAnchor(button))
                return refuse("transcript-menu-trigger-unverified");
            state.more = button;
            state.moreId = button.id;
            state.moreLabel = label(button);
            state.rootMenuKind = kind;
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
        state.phase = kind === "edit" ? "editing" : kind;
        // Verified Radix triggers open on pointerdown, not click. Dispatch once
        // on the admitted physical control only; no fallback/retry event.
        if (kind !== "edit")
            button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true }));
        else
            button.click();
        return { status: "dispatched" };
    };
    if (input.operation === "copy") {
        if (state.phase !== "menu" || !ownerLive() || popups()?.length !== 0)
            return refuse("copy-owner-unavailable");
        const old = state.rows.filter(row => row.item.kind === "copy"), fresh = controls()?.filter(row => row.item.kind === "copy");
        if (old.length !== 1 || fresh?.length !== 1 || old[0].button !== fresh[0].button || old[0].item.label !== fresh[0].item.label || !localButton(old[0].button) || !routeLive())
            return refuse("copy-control-changed");
        // Only admit the exact local clipboard copy in main; do not click the
        // provider's arbitrary copy handler or obtain Clipboard read permission.
        return terminal("read-close");
    }
    if (input.operation === "edit" || input.operation === "more" || input.operation === "feedback")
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
        if (state.editorBaseline !== undefined && state.editorBaseline !== draft)
            return refuse("edit-draft-changed");
        state.editorBaseline = draft;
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
    const unchangedOwnedEditor = (editor) => {
        if (!routeLive() || !ownerLive() || !root?.contains(editor) || editor.closest('[data-accepted-prompt-id]') !== root)
            return "edit-cancel-owner-changed";
        const editors = bounded(root, 'div[contenteditable="true"][data-composer-markdown][aria-label]', 8)?.filter(n => visible(n) && equal(n, ["Mesajı düzenle", "Edit message"]));
        if (editors?.length !== 1 || editors[0] !== editor || !visible(editor))
            return "edit-cancel-editor-unverified";
        if (state.editorBaseline === undefined || editor.innerText.replace(/\r\n?/gu, "\n") !== state.editorBaseline)
            return "edit-cancel-draft-changed";
        const modal = popups();
        if (!modal || modal.length)
            return "edit-cancel-popup-active";
        const approval = bounded(document, 'button,[role="button"],[role="menuitem"]', 600);
        if (!approval || approval.some(n => potentialVisible(n) && anyName(n, /^(?:Stop|Durdur|Stop generating|Stop streaming|Stop response|Yanıtı durdur|Oluşturmayı durdur|Approve|Approve action|Allow|Allow once|Always allow|Deny|Reject|Confirm|Authorize|Onayla|Onayla ve devam et|İzin ver|Bir kez izin ver|Her zaman izin ver|Reddet|Yetkilendir)$/iu)))
            return "edit-cancel-approval-active";
        const islands = bounded(transcript, 'iframe,input:not([type="hidden"]),select,textarea,[data-testid*="approval"],[role="alertdialog"],[role="dialog"]', 128);
        if (!islands || islands.some(potentialVisible))
            return "edit-cancel-provider-control-active";
        const edits = bounded(transcript, '[contenteditable="true"]', 16)?.filter(potentialVisible);
        if (!edits || edits.some(n => n !== editor))
            return "edit-cancel-other-editor";
        return routeLive() && ownerLive() ? null : "edit-cancel-owner-changed";
    };
    const abandonWorkspaceIssue = (editor) => {
        // Closing a whole local workspace, unlike Cancel, must also positively
        // exclude an independent draft in the ordinary composer. A missing,
        // ambiguous or unrendered composer does not prove it is empty.
        const forms = bounded(document, 'form[data-chatgpt-composer]', 8);
        if (forms?.length !== 1 || !visible(forms[0]) || forms[0].hasAttribute("data-logged-out"))
            return "edit-abandon-main-composer-unverified";
        const form = forms[0];
        const fields = bounded(form, '#prompt-textarea[contenteditable="true"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]', 8)?.filter(visible);
        if (fields?.length !== 1 || fields[0] === editor || !(fields[0] instanceof HTMLElement))
            return "edit-abandon-main-editor-unverified";
        const composer = fields[0], meaningful = (value) => Boolean(value?.replace(/[\s\u200b\ufeff]/gu, ""));
        // Detached innerText can be empty while textContent retains an actual
        // draft. Require both independent observations to be empty.
        if (meaningful(composer.innerText) || meaningful(composer.textContent) || composer.querySelector(forbidden))
            return "edit-abandon-main-draft-active";
        const attachments = '[class*="group/composer-attachment"],[data-testid*="attachment"],[data-testid*="file-chip"],[data-testid*="image-preview"],[class*="resource-card"],[data-system-hint-type],[data-prompt-link-href]';
        const fileInputs = bounded(document, 'input[type="file"]', 32);
        if (!fileInputs || fileInputs.some(n => n instanceof HTMLInputElement && Boolean(n.files?.length)) || form.querySelector(attachments))
            return "edit-abandon-attachment-or-tool-active";
        const controls = bounded(form, 'button,[role="button"],[role="switch"],[role="checkbox"],[role="radio"],input', 128);
        if (!controls || controls.some(n => potentialVisible(n) && (["aria-pressed", "aria-checked", "aria-selected"].some(a => n.getAttribute(a) === "true") || ["on", "checked"].includes(n.getAttribute("data-state") ?? "") || n instanceof HTMLInputElement && ["checkbox", "radio"].includes(n.type) && n.checked)))
            return "edit-abandon-selected-control-active";
        const otherEditors = bounded(document, '[contenteditable="true"],textarea', 64);
        if (!otherEditors || otherEditors.some(n => potentialVisible(n) && n !== editor && n !== composer && !editor.contains(n) && !composer.contains(n)))
            return "edit-abandon-other-draft-active";
        if (!noPending(editor))
            return "edit-abandon-provider-pending";
        return routeLive() && ownerLive() ? null : "edit-abandon-owner-changed";
    };
    if (input.operation === "abandon-edit-check") {
        // This is only a read-only preflight for explicitly closing the native
        // app-owned workspace. Never invoke provider Cancel or Send here.
        if (state.phase !== "editing" || !state.editor)
            return refuse("edit-abandon-unavailable");
        const issue = unchangedOwnedEditor(state.editor);
        if (issue)
            return refuse(issue);
        const workspaceIssue = abandonWorkspaceIssue(state.editor);
        return workspaceIssue ? refuse(workspaceIssue) : { status: "ready" };
    }
    if (input.operation === "cancel") {
        const { editor, cancel } = state;
        if (state.phase !== "editing" || !editor || !cancel)
            return refuse("edit-cancel-phase-unavailable");
        const issue = unchangedOwnedEditor(editor);
        if (issue)
            return refuse(issue);
        const buttons = bounded(root, 'button', 128)?.filter(n => visible(n) && equal(n, ["İptal et", "Cancel"]));
        if (buttons?.length !== 1 || buttons[0] !== cancel || cancel.closest('[data-accepted-prompt-id]') !== root)
            return refuse("edit-cancel-button-unverified");
        if (cancel.type !== "button" || !enabled(cancel) || !equal(cancel, ["İptal et", "Cancel"]) || !visible(cancel))
            return refuse("edit-cancel-button-disabled");
        if (!noFormOverrides(cancel) || hasNestedAction(cancel))
            return refuse("edit-cancel-button-overrides");
        const parentForm = cancel.form, editorForm = editor.closest("form");
        if (parentForm && (!root.contains(parentForm) || !parentForm.contains(cancel) || parentForm.matches('[data-chatgpt-composer]')) ||
            editorForm && (!root.contains(editorForm) || editorForm.matches('[data-chatgpt-composer]')) || parentForm && editorForm && parentForm !== editorForm || !parentForm && !localButton(cancel))
            return refuse("edit-cancel-form-unverified");
        if (!routeLive() || !ownerLive())
            return refuse("edit-cancel-owner-changed");
        // A local type=button Cancel cannot submit. Its safety does not depend
        // on Send being valid, enabled, or sharing its form. Never dispatch Send
        // or change either editor for this operation.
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
    const openLinked = (trigger) => {
        if (trigger.getAttribute("aria-expanded") !== "true" || trigger.getAttribute("data-state") !== "open" || trigger.getAttribute("aria-haspopup") !== "menu")
            return null;
        const id = trigger.getAttribute("aria-controls"), popup = uniqueId(id);
        return popup && visible(popup) && popup.matches('[role="menu"][data-radix-menu-content][data-state="open"]') && popup.getAttribute("aria-labelledby") === trigger.id ? popup : null;
    };
    const rootTrigger = () => state.more && state.rootMenuKind && rootAnchor(state.more, state.rootMenuKind) && state.moreId === state.more.id && state.moreLabel === label(state.more) ? state.more : null;
    const ownedRoot = (possibleChild = false) => {
        const trigger = rootTrigger();
        if (!trigger)
            return null;
        const p = popups(), popup = openLinked(trigger);
        if (!p || !popup || !p.includes(popup) || p.length !== (possibleChild ? 2 : 1) || state.popup && state.popup !== popup || state.popupId && state.popupId !== popup.id)
            return null;
        return popup;
    };
    const forkNames = ["Konuşmayı dallandır", "Fork conversation"];
    const safeFork = (node, rootPopup) => node instanceof HTMLElement && node.tagName === "DIV" && node.matches('[role="menuitem"][aria-haspopup="menu"]') && node.closest('[role="menu"]') === rootPopup && visible(node) &&
        node.getAttribute("aria-disabled") !== "true" && !node.hasAttribute("data-disabled") && equal(node, forkNames) && uniqueId(node.id) === node &&
        !node.closest('a,area,[href],[target],form,[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') && !hasNestedAction(node);
    const ownedFork = () => {
        const parent = ownedRoot(true), trigger = state.fork;
        if (state.rootMenuKind !== "more" || !parent || !trigger || !safeFork(trigger, parent) || state.forkId !== trigger.id || state.forkLabel !== label(trigger))
            return null;
        const child = openLinked(trigger), p = popups();
        if (!child || child === parent || !p || p.length !== 2 || !p.includes(child) || state.forkPopup && state.forkPopup !== child || state.forkPopupId && state.forkPopupId !== child.id)
            return null;
        return child;
    };
    const retryNames = ["Retry", "Yeniden dene", "Try again"];
    const safeRetry = (node, popup) => node instanceof HTMLElement && node.tagName === "DIV" && node.matches('[role="menuitem"][data-radix-collection-item]:not([aria-haspopup]):not([aria-controls]):not([aria-expanded]):not([data-state]):not([aria-label]):not([aria-labelledby]):not([title])') &&
        node.closest('[role="menu"]') === popup && visible(node) && node.getAttribute("aria-disabled") !== "true" && !node.hasAttribute("data-disabled") && equal(node, retryNames) &&
        !node.closest('a,area,[href],[target],form,[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') && !hasNestedAction(node);
    const retryCurrent = () => {
        if (!state.retry || !state.popup || ownedRoot() !== state.popup || state.rootMenuKind !== "more" || !safeRetry(state.retry, state.popup) || state.retryLabel !== label(state.retry) || !noPending(undefined, state.popup) || !ownerLive())
            return null;
        const rows = bounded(state.popup, '[role="menuitem"]', 24)?.filter(n => visible(n) && equal(n, retryNames));
        const ids = assistantIdentifiers();
        return rows?.length === 1 && rows[0] === state.retry && ids?.length && idValid(userId) ? { node: state.retry, ids, userId } : null;
    };
    const rowsOf = (popup, kind) => {
        const options = bounded(popup, '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]', 24)?.filter(visible);
        if (!options || options.some(n => n.closest('[role="menu"]') !== popup))
            return null;
        const items = [];
        const keys = new Set();
        for (const node of options) {
            const text = label(node);
            if (!text || text.length > 120 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(text))
                continue;
            let key = "", itemKind = "unavailable", disabled = true;
            if (kind === "more") {
                if (equal(node, forkNames)) {
                    key = "fork";
                    if (safeFork(node, popup) && closedAnchor(node)) {
                        itemKind = "fork";
                        disabled = false;
                        if (state.fork && (state.fork !== node || state.forkId !== node.id || state.forkLabel !== text))
                            return null;
                        state.fork = node;
                        state.forkId = node.id;
                        state.forkLabel = text;
                    }
                }
                else if (equal(node, retryNames)) {
                    key = "retry";
                    if (safeRetry(node, popup)) {
                        if (state.retry && (state.retry !== node || state.retryLabel !== text))
                            return null;
                        state.retry = node;
                        state.retryLabel = text;
                        if (assistantIdentifiers()?.length) {
                            itemKind = "retry";
                            disabled = false;
                        }
                    }
                }
                else if (/^\d{1,2} [\p{L}.]{2,12} \d{4},? \d{1,2}:\d{2}$/u.test(text)) {
                    key = "time";
                    itemKind = "information";
                }
            }
            else if (node.matches('[role="menuitem"]:not([aria-haspopup]):not([aria-label])')) {
                // These are genuine observed destinations or ratings. They are
                // represented but never dispatched by this read-only adapter.
                if (kind === "feedback") {
                    if (equal(node, ["İyi yanıt", "Good response", "Good answer"]))
                        key = "good";
                    else if (equal(node, ["Kötü yanıt", "Bad response", "Bad answer"]))
                        key = "bad";
                }
                else {
                    if (equal(node, ["Çalışma modunda dal oluştur", "Branch in Work mode"]))
                        key = "work";
                    else if (equal(node, ["Yeni sohbette dallandır", "Branch in new chat"]))
                        key = "new-chat";
                }
            }
            if (!key)
                continue;
            if (keys.has(key))
                return null;
            keys.add(key);
            items.push({ id: key, label: text, kind: itemKind, disabled });
        }
        if (kind === "feedback" && (!keys.has("good") || !keys.has("bad")) || kind === "fork" && (!keys.has("work") || !keys.has("new-chat")))
            return null;
        return items;
    };
    if (input.operation === "read-more" || input.operation === "read-feedback") {
        const kind = input.operation === "read-more" ? "more" : "feedback";
        if (state.phase !== kind || state.rootMenuKind !== kind || !state.more?.isConnected || state.more.getAttribute("aria-expanded") !== "true")
            return waiting("transcript-menu-not-open");
        const popup = ownedRoot();
        if (!popup)
            return refuse("transcript-menu-owner-unverified");
        state.popup = popup;
        state.popupId = popup.id;
        const items = rowsOf(popup, kind);
        if (!items)
            return refuse("transcript-menu-shape-unverified");
        return { status: "ready", menuKind: kind, items };
    }
    if (input.operation === "prepare-retry") {
        if (state.phase !== "more" || !input.confirmationToken || !idValid(input.confirmationToken))
            return refuse("retry-confirmation-unavailable");
        const exact = retryCurrent();
        if (!exact)
            return refuse("retry-action-unverified");
        delete state.retryCancelled;
        state.retryConfirmation = { token: input.confirmationToken, userId: exact.userId, oldIds: exact.ids, expires: Date.now() + 120000 };
        state.phase = "retry-confirm";
        return { status: "ready", confirmation: { token: input.confirmationToken, kind: "retry", label: "Regenerate response" } };
    }
    if (input.operation === "read-retry-confirm" || input.operation === "cancel-retry" || input.operation === "confirm-retry") {
        if (input.operation === "read-retry-confirm" && state.phase === "more" && state.retryCancelled && state.popup && ownedRoot() === state.popup) {
            const items = rowsOf(state.popup, "more");
            if (items)
                return { status: "ready", menuKind: "more", items };
        }
        const admission = state.retryConfirmation, exact = retryCurrent();
        if (state.phase !== "retry-confirm" || !admission || !exact || admission.userId !== exact.userId || JSON.stringify(admission.oldIds) !== JSON.stringify(exact.ids) || input.operation !== "read-retry-confirm" && input.confirmationToken !== admission.token)
            return refuse("retry-confirmation-changed");
        if (input.operation === "cancel-retry") {
            state.phase = "more";
            state.retryCancelled = admission.token;
            delete state.retryConfirmation;
            const items = state.popup ? rowsOf(state.popup, "more") : null;
            return items ? { status: "ready", menuKind: "more", items } : refuse("retry-parent-unverified");
        }
        if (Date.now() >= admission.expires)
            return refuse("retry-confirmation-expired");
        if (input.operation === "read-retry-confirm")
            return { status: "ready", confirmation: { token: admission.token, kind: "retry", label: "Regenerate response" } };
        if (!routeLive() || !ownerLive() || retryCurrent()?.node !== exact.node)
            return refuse("retry-action-changed");
        state.phase = "retry-dispatched";
        exact.node.click(); // one explicit, confirmed human request only
        return { status: "dispatched" };
    }
    if (input.operation === "fork") {
        if (state.phase !== "more" || state.rootMenuKind !== "more" || !state.fork || !state.popup || ownedRoot() !== state.popup ||
            !safeFork(state.fork, state.popup) || state.forkId !== state.fork.id || state.forkLabel !== label(state.fork) || !closedAnchor(state.fork) || !routeLive())
            return refuse("fork-menu-trigger-unverified");
        state.phase = "fork";
        delete state.forkBack;
        delete state.closingKind;
        delete state.forkPopup;
        delete state.forkPopupId;
        // The observed Radix submenu trigger opens on click. Dispatch it once,
        // never a leaf action, second click or alternate opening event.
        state.fork.click();
        return { status: "dispatched" };
    }
    if (input.operation === "read-fork") {
        if (state.phase !== "fork" || state.fork?.getAttribute("aria-expanded") !== "true")
            return waiting("fork-menu-not-open");
        const child = ownedFork();
        if (!child)
            return refuse("fork-menu-owner-unverified");
        state.forkPopup = child;
        state.forkPopupId = child.id;
        const items = rowsOf(child, "fork");
        if (!items)
            return refuse("fork-menu-shape-unverified");
        return { status: "ready", menuKind: "fork", items };
    }
    if (input.operation === "close") {
        if (state.phase === "menu")
            return terminal("read-close");
        if (state.phase !== "more" && state.phase !== "feedback" && state.phase !== "fork")
            return refuse("transcript-close-unverified");
        const popup = state.phase === "fork" ? ownedFork() : ownedRoot();
        if (!popup || popup !== (state.phase === "fork" ? state.forkPopup : state.popup) || !routeLive())
            return refuse("transcript-close-unverified");
        state.closingKind = state.phase;
        state.phase = "closing";
        delete state.forkBack;
        // Only the exact linked deepest popup receives Escape. Never click
        // a leaf, the anchor again, or issue a second speculative Escape.
        popup.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        return { status: "dispatched" };
    }
    if (input.operation === "read-close") {
        if (state.phase !== "closing" && !(state.phase === "more" && state.forkBack))
            return refuse("transcript-close-not-owned");
        const trigger = rootTrigger(), p = popups();
        if (!trigger || !p)
            return waiting("transcript-close-unverified");
        if (closedAnchor(trigger) && (!state.popup || !visible(state.popup)) && (!state.forkPopup || !visible(state.forkPopup)) && p.length === 0)
            return terminal("read-close");
        // Escape may close just the child submenu. Positively prove both
        // the closed child and still-linked parent; return that actual parent
        // to the native UI. Repeat only reads if the delivery receipt was lost.
        if (state.closingKind === "fork" && state.fork && state.popup && state.forkPopup && !visible(state.forkPopup) && ownedRoot() === state.popup &&
            safeFork(state.fork, state.popup) && state.forkId === state.fork.id && state.forkLabel === label(state.fork) && closedAnchor(state.fork)) {
            const items = rowsOf(state.popup, "more");
            if (!items)
                return waiting("fork-parent-unverified");
            state.phase = "more";
            state.forkBack = true;
            return { status: "ready", menuKind: "more", items };
        }
        return waiting("transcript-menu-still-open");
    }
    return refuse("transcript-operation-unsupported");
}
export function createAssistantTranscriptActions(contents) {
    const owner = randomUUID();
    let current = null;
    let copyTerminal = null;
    let disposed = false, busy = false, epoch = 0;
    const invalidate = () => { epoch++; current = null; copyTerminal = null; };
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
        copyTerminal = null;
        return { outcome: "confirmed", menu: { token, title: target.role === "user" ? "Message actions" : "Response actions", kind: target.role === "user" ? "message" : "response", items: result.items, ...(result.diagnostic ? { diagnostic: result.diagnostic } : {}) } };
    });
    const titleFor = (phase) => phase === "more" ? "Other actions" : phase === "feedback" ? "Feedback" : "Fork conversation";
    const open = async (token, phase) => run(async () => {
        const session = current, generation = epoch;
        if (!session || token !== session.token || session.closing || session.phase !== (phase === "fork" ? "more" : "menu"))
            return refuse("transcript-token-invalid");
        const result = await evaluate({ owner, token, target: session.target, operation: phase === "editing" ? "edit" : phase, expires: Date.now() + 2000 });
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
        const proof = await poll(session, phase === "editing" ? "read-edit" : phase === "more" ? "read-more" : phase === "feedback" ? "read-feedback" : "read-fork", generation);
        if (proof?.status !== "ready")
            return uncertain(proof?.reason ?? "transcript-action-unverified");
        if (phase !== "editing" && proof.menuKind === phase && proof.items)
            return { outcome: "confirmed", menu: { token, title: titleFor(phase), kind: phase, items: proof.items } };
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
        if (!session || token !== session.token || session.closing || (edit ? session.phase !== "editing" : session.phase === "editing" || session.phase === "edit-submitted" || session.phase === "retry-confirm" || session.phase === "retry-dispatched"))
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
            if (!edit && proof.menuKind === "more" && proof.items) {
                session.phase = "more";
                delete session.closing;
                return { outcome: "confirmed", menu: { token, title: "Other actions", kind: "more", items: proof.items } };
            }
        }
        else if (result.status !== "ready")
            return uncertain("transcript-close-unverified");
        if (current === session)
            current = null;
        return { outcome: "confirmed" };
    });
    const checkAbandonEdit = async (token, stillSelected = () => true) => run(async () => {
        const session = current, generation = epoch;
        if (!session || session.token !== token || session.phase !== "editing" || session.closing || !stillSelected())
            return refuse("edit-abandon-token-invalid");
        const proof = await evaluate({ owner, token, target: session.target, operation: "abandon-edit-check", expires: Date.now() + 2000 });
        if (epoch !== generation || current !== session || !stillSelected() || !proof)
            return refuse("edit-abandon-unverified");
        return proof.status === "ready" ? { outcome: "confirmed" } : refuse(proof.reason ?? "edit-abandon-unverified");
    });
    const admitCopy = async (token, stillSelected = () => true) => run(async () => {
        const session = current, generation = epoch;
        if (!session || session.token !== token || session.phase !== "menu" || session.closing || !stillSelected())
            return refuse("copy-token-invalid");
        session.closing = "close";
        session.copyPending = true;
        const result = await evaluate({ owner, token, target: session.target, operation: "copy", expires: Date.now() + 2000 });
        if (result?.status === "refused" && epoch === generation && current === session) {
            delete session.closing;
            delete session.copyPending;
            return refuse(result.reason ?? "copy-refused");
        }
        if (result?.status !== "ready" || epoch !== generation || current !== session)
            return uncertain("copy-admission-unverified");
        // The isolated admission is terminal, but the caller may lose its
        // selected native tab before it can perform the clipboard write. Keep
        // only exact token and target so recovery can attest closure READ ONLY.
        // This record is not clipboard-delivery evidence.
        copyTerminal = { token, target: session.target };
        current = null;
        return stillSelected() ? { outcome: "confirmed" } : uncertain("copy-selection-changed");
    });
    const prepareRetry = async (token, stillSelected = () => true) => run(async () => {
        const session = current, generation = epoch;
        if (!session || session.token !== token || session.phase !== "more" || session.closing || !stillSelected())
            return refuse("retry-token-invalid");
        const confirmationToken = randomUUID();
        const proof = await evaluate({ owner, token, target: session.target, operation: "prepare-retry", confirmationToken, expires: Date.now() + 2000 });
        if (!proof || epoch !== generation || current !== session) {
            session.phase = "retry-confirm";
            session.retryToken = confirmationToken;
            return uncertain("retry-confirmation-unverified");
        }
        if (proof.status === "refused")
            return refuse(proof.reason ?? "retry-action-unavailable");
        session.phase = "retry-confirm";
        session.retryToken = confirmationToken;
        if (!stillSelected() || proof.status !== "ready" || proof.confirmation?.token !== confirmationToken)
            return uncertain("retry-confirmation-unverified");
        return { outcome: "confirmed", confirmation: proof.confirmation };
    });
    const cancelRetry = async (token, confirmationToken, stillSelected = () => true) => run(async () => {
        const session = current, generation = epoch;
        if (!session || session.token !== token || session.phase !== "retry-confirm" || session.retryToken !== confirmationToken || !stillSelected())
            return refuse("retry-confirmation-invalid");
        const proof = await evaluate({ owner, token, target: session.target, operation: "cancel-retry", confirmationToken, expires: Date.now() + 2000 });
        if (!proof || epoch !== generation || current !== session)
            return uncertain("retry-cancel-unverified");
        if (proof.status === "refused")
            return refuse(proof.reason ?? "retry-cancel-refused");
        if (proof.status !== "ready" || proof.menuKind !== "more" || !proof.items)
            return uncertain("retry-cancel-unverified");
        session.phase = "more";
        delete session.retryToken;
        return stillSelected() ? { outcome: "confirmed", menu: { token, title: "Other actions", kind: "more", items: proof.items } } : uncertain("retry-selection-changed");
    });
    const confirmRetry = async (token, confirmationToken, stillSelected = () => true) => run(async () => {
        const session = current, generation = epoch;
        if (!session || session.token !== token || session.phase !== "retry-confirm" || session.retryToken !== confirmationToken || !stillSelected())
            return refuse("retry-confirmation-invalid");
        // This host admission is retired before exactly one provider dispatch.
        session.phase = "retry-dispatched";
        const dispatched = await evaluate({ owner, token, target: session.target, operation: "confirm-retry", confirmationToken, expires: Date.now() + 2000 });
        if (epoch !== generation || current !== session || !stillSelected() || !dispatched)
            return uncertain("retry-delivery-unknown");
        if (dispatched.status === "refused") {
            session.phase = "retry-confirm";
            return refuse(dispatched.reason ?? "retry-action-refused");
        }
        if (dispatched.status !== "dispatched")
            return uncertain("retry-delivery-unknown");
        const proof = await poll(session, "verify-retry", generation, undefined, stillSelected, 8000);
        if (proof?.status !== "ready" || !proof.responseMessageId)
            return uncertain(proof?.reason ?? "retry-response-unverified");
        current = null;
        return { outcome: "confirmed", retried: true, responseMessageId: proof.responseMessageId };
    });
    const recover = async (token, stillSelected = () => true) => run(async () => {
        const session = current, generation = epoch;
        if (!session) {
            const terminal = copyTerminal;
            if (!terminal || terminal.token !== token || !stillSelected())
                return uncertain("transcript-recovery-owner-lost");
            const proof = await evaluate({ owner, token, target: terminal.target, operation: "read-close", expires: Date.now() + 2000 });
            return generation === epoch && copyTerminal === terminal && !current && stillSelected() && proof?.status === "ready" && !proof.items && !proof.deliveredMessageId ?
                { outcome: "confirmed", copied: false } : uncertain("copy-closure-unverified");
        }
        if (token !== session.token || !stillSelected())
            return uncertain("transcript-recovery-owner-lost");
        const operation = session.closing === "cancel" ? "read-cancel" : session.closing === "close" ? "read-close" : session.phase === "edit-submitted" ? "verify-edit" : session.phase === "editing" ? "read-edit" : session.phase === "more" ? "read-more" : session.phase === "feedback" ? "read-feedback" : session.phase === "fork" ? "read-fork" : session.phase === "retry-confirm" ? "read-retry-confirm" : session.phase === "retry-dispatched" ? "verify-retry" : "read";
        const proof = await poll(session, operation, generation, undefined, stillSelected);
        if (proof?.status !== "ready")
            return uncertain(proof?.reason ?? "transcript-recovery-unverified");
        if (session.phase === "retry-confirm") {
            if (proof.confirmation && proof.confirmation.token === session.retryToken)
                return { outcome: "confirmed", confirmation: proof.confirmation };
            if (proof.menuKind === "more" && proof.items) {
                session.phase = "more";
                delete session.retryToken;
                return { outcome: "confirmed", menu: { token, title: "Other actions", kind: "more", items: proof.items } };
            }
            return uncertain("retry-confirmation-unverified");
        }
        if (session.phase === "retry-dispatched") {
            if (!proof.responseMessageId)
                return uncertain("retry-response-unverified");
            if (current === session)
                current = null;
            return { outcome: "confirmed", retried: true, responseMessageId: proof.responseMessageId };
        }
        if (session.closing || session.phase === "edit-submitted") {
            if (session.closing === "close" && proof.menuKind === "more" && proof.items) {
                session.phase = "more";
                delete session.closing;
                return { outcome: "confirmed", menu: { token, title: "Other actions", kind: "more", items: proof.items } };
            }
            if (session.phase === "edit-submitted" && !proof.deliveredMessageId)
                return uncertain("transcript-recovery-unverified");
            if (session.copyPending) {
                if (proof.items || proof.deliveredMessageId)
                    return uncertain("copy-closure-unverified");
                copyTerminal = { token, target: session.target };
            }
            if (current === session)
                current = null;
            return { outcome: "confirmed", ...(session.copyPending ? { copied: false } : {}), ...(proof.deliveredMessageId ? { deliveredMessageId: proof.deliveredMessageId } : {}) };
        }
        if (session.phase === "editing" && typeof proof.text === "string")
            return { outcome: "confirmed", editor: { token, text: proof.text, maxLength: MAX_DRAFT, canSubmit: proof.canSubmit === true } };
        if (session.phase === "menu" && proof.items)
            return { outcome: "confirmed", menu: { token, title: session.target.role === "user" ? "Message actions" : "Response actions", kind: session.target.role === "user" ? "message" : "response", items: proof.items, ...(proof.diagnostic ? { diagnostic: proof.diagnostic } : {}) } };
        if ((session.phase === "more" || session.phase === "feedback" || session.phase === "fork") && proof.menuKind === session.phase && proof.items)
            return { outcome: "confirmed", menu: { token, title: titleFor(session.phase), kind: session.phase, items: proof.items } };
        return uncertain("transcript-recovery-unverified");
    });
    return { menu, openMore: (token) => open(token, "more"), openFeedback: (token) => open(token, "feedback"), openFork: (token) => open(token, "fork"), beginEdit: (token) => open(token, "editing"), cancelEdit: (token) => finish(token, true), submitEdit, checkAbandonEdit, admitCopy, prepareRetry, cancelRetry, confirmRetry, recover, close: (token) => finish(token, false), dispose() { disposed = true; invalidate(); contents.removeListener("did-start-navigation", navigation); contents.removeListener("render-process-gone", invalidate); } };
}
