import { randomUUID } from "node:crypto";
import { exchangeNativeChat } from "./control-client.js";
const ORIGIN = "https://chatgpt.com";
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
/** Fixed isolated-world DOM operation, never a script or selector supplied by
 * the runtime, provider, renderer or MCP caller. Returns only identity/booleans. */
function providerProbe(action, expected) {
    const last = (items) => items.at(-1) ?? null;
    const id = (value) => {
        const token = String(value || "").trim().split(/\s+/u)[0] || "";
        return /^[A-Za-z0-9_:-]{1,200}$/u.test(token) ? token : null;
    };
    const url = new URL(location.href);
    const safe = url.origin === "https://chatgpt.com" && !url.username && !url.password && !url.port;
    const route = safe ? /^\/(?:g\/([A-Za-z0-9_-]{8,160})\/)?c\/([A-Za-z0-9-]{8,160})\/?$/u.exec(url.pathname) : null;
    const project = safe ? /^\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?(?:\/project)?\/?$/u.exec(url.pathname) : null;
    const home = safe && !url.search && !url.hash ? url.pathname === "/" ? "root" : project?.[1] ?? null : null;
    const visible = (element) => {
        const r = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return element.isConnected && r.width > 0 && r.height > 0 && element.getClientRects().length > 0
            && style.visibility !== "hidden" && style.display !== "none";
    };
    const nodes = (selector) => [...document.querySelectorAll(selector)];
    const modern = last(nodes("[data-turn-key]"));
    const modernKey = id(modern?.getAttribute("data-turn-key"));
    const modernUser = last(nodes('[data-chatgpt-search-unit-key$=":user"][data-chatgpt-search-message-ids]'));
    const user = last(nodes('[data-message-author-role="user"][data-message-id]'));
    const assistant = last(nodes('[data-message-author-role="assistant"][data-message-id]'));
    const userTurn = last(nodes('section[data-turn="user"][data-testid]'));
    const assistantTurn = last(nodes('section[data-turn="assistant"][data-testid]'));
    const modernAssistant = modern ? last([...modern.querySelectorAll('[data-chatgpt-search-unit-key$=":assistant"][data-chatgpt-search-message-ids]')]) : null;
    const userEpoch = modernKey || id(user?.getAttribute("data-message-id")) || id(userTurn?.getAttribute("data-testid")) || id(modernUser?.getAttribute("data-chatgpt-search-message-ids"));
    const assistantTurnKey = modernKey || id(assistantTurn?.getAttribute("data-testid")) || id(assistant?.getAttribute("data-message-id")) || id(modernAssistant?.getAttribute("data-chatgpt-search-message-ids"));
    const composers = nodes('#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],form[data-chatgpt-composer] .ProseMirror[contenteditable="true"][role="textbox"]').filter(visible);
    const composer = composers.length === 1 ? composers[0] : null;
    const attachments = Boolean(composer?.closest("form")?.querySelector('span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"]'));
    const composerForm = composer?.closest("form") ?? composer?.closest("[data-composer-body]");
    const namedStop = Boolean(composerForm && [...composerForm.querySelectorAll("button")].some(button => {
        if (!visible(button))
            return false;
        const labelledBy = (button.getAttribute("aria-labelledby") || "").split(/\s+/u).filter(Boolean)
            .map(value => document.getElementById(value)?.textContent || "").join(" ");
        const label = (button.getAttribute("aria-label") || labelledBy || button.getAttribute("title") || button.textContent || "").trim();
        return /^(?:Stop|Durdur|Stop generating|Stop streaming|Yanıtı durdur|Oluşturmayı durdur)$/iu.test(label);
    }));
    const modernStop = nodes('[data-composer-body] button.bg-composer-primary').filter(visible).some(button => {
        const path = button.querySelector('svg[viewBox="0 0 20 20"] path');
        if (!path)
            return false;
        try {
            const box = path.getBBox();
            return box.x >= 4 && box.x <= 5.5 && box.y >= 4 && box.y <= 5.5 && box.width >= 10 && box.width <= 12 && box.height >= 10 && box.height <= 12 && Math.abs(box.width - box.height) <= 1;
        }
        catch {
            return false;
        }
    });
    const semanticStop = nodes('button[data-testid="stop-button"],button[data-testid="stop-generating-button"],button[aria-label="Stop generating" i],button[aria-label="Stop streaming" i],button[aria-label="Yanıtı durdur" i],button[aria-label="Oluşturmayı durdur" i]').some(visible);
    const generationActive = semanticStop || namedStop || modernStop;
    const draft = composer?.textContent || "";
    const canonicalUrl = route && !url.search && !url.hash ? url.origin + url.pathname.replace(/\/$/u, "") : null;
    // Confirm only the latest turn, never a matching prompt in old history.
    const latestUser = modern
        ? last([...modern.querySelectorAll(".bg-user-message.text-user-message")])
            || last([...modern.querySelectorAll('[data-chatgpt-search-unit-key$=":user"][data-chatgpt-search-message-ids]')])
        : last(nodes(".bg-user-message.text-user-message")) || modernUser || user || userTurn;
    const normalizeText = (value) => value.replace(/\s+/gu, " ").trim();
    const matches = Boolean(expected && latestUser && normalizeText(latestUser.innerText || latestUser.textContent || "") === normalizeText(expected.prompt));
    const result = { canonicalUrl, conversationId: canonicalUrl ? route?.[2] ?? null : null, home,
        title: (document.title || "ChatGPT").trim().slice(0, 200), userEpoch, assistantTurnKey, generationActive,
        composerReady: Boolean(composer), composerEmpty: Boolean(composer && !draft.trim() && !attachments), lastUserMatches: matches, performed: false };
    if (action === "workerResult") {
        if (!expected?.worker || Date.now() >= expected.expiresAt || canonicalUrl !== expected.canonicalUrl ||
            generationActive || !userEpoch || !assistantTurnKey)
            return result;
        // Only the assistant response belonging to the latest user turn, not
        // an earlier answer, hidden page data, or the user's draft.
        const answer = modern ? modernAssistant : (assistant || assistantTurn);
        if (!answer || !latestUser || !(latestUser.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING) || !visible(answer))
            return result;
        // The current provider wraps the answer with an accessibility-only
        // author heading (e.g. "ChatGPT said:"). Use the observed response
        // body, not the author wrapper, so structured findings keep their prefix.
        const responseBodies = [...answer.querySelectorAll(":scope > [data-response-body]")];
        if (responseBodies.length > 1)
            return result;
        const body = responseBodies[0] ?? last([...answer.querySelectorAll(".markdown")]);
        if (!body && answer.querySelector("[data-conversation-role]"))
            return result;
        const text = (body ?? answer).innerText?.trim() ?? "";
        if (text) {
            result.finalText = text.slice(0, 12000);
            result.truncated = text.length > 12000;
        }
        return result;
    }
    if (action === "inspect" || !expected || Date.now() >= expected.expiresAt || !composer || generationActive || attachments
        || (expected.home ? home !== expected.home || canonicalUrl !== null : canonicalUrl !== expected.canonicalUrl)
        || userEpoch !== expected.userEpoch || assistantTurnKey !== expected.assistantTurnKey)
        return result;
    if (action === "brainCapture" || action === "brainAppend") {
        // The exact draft stays in this isolated world only. Never return its
        // contents to the local renderer, runtime or an agent.
        const scope = window;
        if (!expected.reviewId || composer.closest('form')?.hasAttribute('data-logged-out'))
            return result;
        if (action === "brainCapture") {
            if (composer.innerHTML.length > 64000)
                return result;
            const captured = { id: expected.reviewId, html: composer.innerHTML, expiresAt: expected.expiresAt };
            scope.__equinoxBrainReview = captured;
            setTimeout(() => { if (scope.__equinoxBrainReview === captured)
                delete scope.__equinoxBrainReview; }, Math.max(0, captured.expiresAt - Date.now()));
            result.performed = true;
            return result;
        }
        const captured = scope.__equinoxBrainReview;
        delete scope.__equinoxBrainReview;
        if (!captured || captured.id !== expected.reviewId || Date.now() >= captured.expiresAt || captured.html !== composer.innerHTML || !expected.appendText || expected.appendText.length > 12000)
            return result;
        // Synchronous compare-and-insert in the same DOM operation; never submit.
        const before = composer.innerText;
        composer.focus();
        const selection = getSelection();
        if (!selection || document.activeElement !== composer || captured.html !== composer.innerHTML)
            return result;
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
        const suffix = (before.trim() ? "\n\n" : "") + expected.appendText;
        const accepted = document.execCommand("insertText", false, suffix);
        const normalized = (value) => value.replace(/\s+/gu, " ").trim();
        result.performed = accepted && normalized(composer.innerText) === normalized(before + suffix);
    }
    else if (action === "return" && result.composerEmpty && expected.returnUrl) {
        const destination = new URL(expected.returnUrl);
        if (destination.origin === url.origin && !destination.username && !destination.password && !destination.search && !destination.hash &&
            /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9-]{8,160}\/?$/u.test(destination.pathname)) {
            location.assign(destination.href);
            result.performed = true;
        }
    }
    else if (action === "fresh" && result.composerEmpty && expected.freshUrl && route) {
        const scope = route[1] ? /^(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?$/u.exec(route[1])?.[1] : "root";
        const destination = scope === "root" ? url.origin + "/" : scope ? url.origin + "/g/" + scope : null;
        // Recheck the empty composer and current turn in the same DOM operation
        // that initiates the navigation. Do not discard a newly entered draft.
        if (destination === expected.freshUrl) {
            location.assign(destination);
            result.performed = true;
        }
    }
    else if (action === "workerSubmit" && expected.worker && result.composerEmpty && !composer.closest("form")?.hasAttribute("data-logged-out")) {
        composer.focus();
        if (document.activeElement !== composer || !document.execCommand("insertText", false, expected.prompt))
            return result;
        const normalized = (value) => value.replace(/\s+/gu, " ").trim();
        result.performed = normalized(composer.innerText) === normalized(expected.prompt);
    }
    else if (action === "focus" && result.composerEmpty) {
        composer.focus();
        result.performed = document.activeElement === composer;
    }
    else if (action === "discardInsertedDraft" && expected.worker && normalizeText(composer.innerText) === normalizeText(expected.prompt)) {
        // Only called before any send click was attempted, on our own exact
        // insertion. Do not touch an inherited or human-modified draft.
        composer.focus();
        if (document.activeElement !== composer)
            return result;
        const range = document.createRange();
        range.selectNodeContents(composer);
        const selection = getSelection();
        if (!selection)
            return result;
        selection.removeAllRanges();
        selection.addRange(range);
        result.performed = document.execCommand("delete", false) && !composer.innerText.trim();
    }
    else if ((action === "submit" || action === "submitReady") && (draft === expected.prompt || expected.worker === true && normalizeText(composer.innerText) === normalizeText(expected.prompt)) && (expected.worker === true || document.activeElement === composer)) {
        const form = composer.closest("form");
        const buttons = [...(form?.querySelectorAll('[data-composer-body] button.bg-composer-primary[type="submit"],button[data-testid="send-button"][type="submit"],button#composer-submit-button[type="submit"]:not([data-testid="stop-button"])') || [])]
            .filter(button => visible(button) && !button.disabled && button.getAttribute("aria-disabled") !== "true");
        if (buttons.length === 1) {
            if (action === "submit")
                buttons[0].click();
            result.performed = true;
        }
    }
    return result;
}
function routeIdentity(value) {
    try {
        const url = new URL(value);
        if (url.origin !== ORIGIN || url.username || url.password || url.search || url.hash)
            return null;
        const match = /^\/(?:g\/([A-Za-z0-9_-]{8,160})\/)?c\/([A-Za-z0-9-]{8,160})\/?$/u.exec(url.pathname);
        if (!match)
            return null;
        const scope = match[1] ? /^(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?$/u.exec(match[1])?.[1] ?? "" : "root";
        return { canonicalUrl: url.origin + url.pathname.replace(/\/$/u, ""), conversationId: match[2],
            scope, freshUrl: scope === "root" ? ORIGIN + "/" : scope ? ORIGIN + "/g/" + scope : "" };
    }
    catch {
        return null;
    }
}
/** Bound to a single owned WebContents, with one outstanding exchange. */
export function createNativeChatContinuity(win, contents, isVisible, onBudget = () => { }, worker = false, savedIdentity, onTabState, reviewer = false, isProviderVisible = isVisible, hasNativeDraft = () => false) {
    const instanceId = savedIdentity ? savedIdentity.instanceId : "native-" + randomUUID();
    const tabId = savedIdentity ? savedIdentity.tabId : contents.id;
    let stopped = false;
    // One composer/navigation mutation at a time for this exact view only.
    // A human action in the app-owned workspace must not race a continuation.
    let providerMutation = false;
    async function withProviderMutation(operation, refused) {
        if (stopped || providerMutation)
            return refused;
        providerMutation = true;
        try {
            return await operation();
        }
        finally {
            providerMutation = false;
        }
    }
    let timer = null;
    let generation = null;
    let reply;
    let lastPromotedDelivery = null;
    const alive = () => !stopped && !win.isDestroyed() && !contents.isDestroyed();
    const aliveVisible = () => alive() && isVisible() && win.isVisible() && !win.isMinimized();
    const inspectable = () => alive() && !contents.isLoadingMainFrame()
        && (() => { try {
            return new URL(contents.getURL()).origin === ORIGIN;
        }
        catch {
            return false;
        } })();
    const usable = () => aliveVisible() && inspectable();
    async function probe(action = "inspect", expected) {
        const available = action === "inspect" || action === "return" || action === "fresh" || action === "workerSubmit" || (action === "submit" || action === "submitReady" || action === "discardInsertedDraft") && expected?.worker || worker && action === "workerResult" ? inspectable : usable;
        if (!available())
            return null;
        const before = contents.getURL();
        try {
            const result = await contents.executeJavaScriptInIsolatedWorld(1001, [{ code: "(" + providerProbe.toString() + ")(" + JSON.stringify(action) + "," + JSON.stringify(expected ?? null) + ")" }]);
            if (!available() || contents.getURL() !== before)
                return (action === "submit" || action === "fresh" || action === "return" || action === "workerSubmit") && result?.performed ? result : null;
            return result;
        }
        catch {
            return null;
        }
    }
    async function observe() {
        const route = inspectable() ? routeIdentity(contents.getURL()) : null;
        const state = route ? await probe() : null;
        if (!route || !state || state.conversationId !== route.conversationId || state.canonicalUrl !== route.canonicalUrl) {
            generation = null;
            return null;
        }
        const turnKey = state.userEpoch || state.assistantTurnKey
            ? JSON.stringify([state.userEpoch, state.assistantTurnKey]) : null;
        const key = turnKey ? JSON.stringify([route.conversationId, turnKey]) : null;
        if (!state.generationActive || !key)
            generation = null;
        else if (generation?.key !== key)
            generation = { key, at: Date.now() };
        return { tabId: tabId, conversationId: route.conversationId, canonicalUrl: route.canonicalUrl, title: state.title || "ChatGPT",
            userEpoch: state.userEpoch, assistantTurnKey: state.assistantTurnKey, generationActive: state.generationActive,
            composerReady: state.composerReady, composerEmpty: state.composerEmpty, generationStartedAtMs: generation?.at ?? null };
    }
    async function submitInserted(expected, verifyBeforeSubmit) {
        // React may not enable the provider send button in the same tick as
        // insertion. Wait for readiness without issuing repeated mutations.
        const workerExpected = { ...expected, worker: true };
        const readyUntil = Math.min(expected.expiresAt - 500, Date.now() + 4000);
        while (Date.now() < readyUntil && alive()) {
            if ((await probe("submitReady", workerExpected))?.performed) {
                if (verifyBeforeSubmit && !await verifyBeforeSubmit().catch(() => false)) {
                    const cleared = await probe("discardInsertedDraft", workerExpected);
                    return cleared?.performed ? "model_not_confirmed" : "ambiguous";
                }
                // The exact route/turn/draft and enabled button are rechecked in the
                // same DOM operation as the click, including after model verification.
                const result = await probe("submit", workerExpected);
                // A lost renderer response after the click is ambiguous. Never
                // clear the draft or repeat the send after that point.
                return result?.performed ? "submitted" : "ambiguous";
            }
            await delay(150);
        }
        const cleared = await probe("discardInsertedDraft", workerExpected);
        return cleared?.performed ? "not_started" : "ambiguous";
    }
    async function deliver(request) {
        const fail = { id: request.id, confirmed: false };
        const args = request.args;
        const source = routeIdentity(contents.getURL());
        if (hasNativeDraft() || !inspectable() || request.instanceId !== instanceId || !/^[a-f0-9-]{36}$/u.test(request.id) || !Number.isSafeInteger(request.expiresAt)
            || request.expiresAt <= Date.now() || request.expiresAt > Date.now() + 40_000 || !args || args.tabId !== tabId || !source || source.canonicalUrl !== args.canonicalUrl || source.conversationId !== args.conversationId
            || !args.userEpoch || !args.assistantTurnKey || typeof args.prompt !== "string" || args.prompt.length > 2000
            || !/^Continue task task-[a-z0-9-]{6,80} from checkpoint [1-9][0-9]*(?: in this fresh chat)?\./u.test(args.prompt)
            || !["continuation.deliver", "resume.create"].includes(request.method))
            return fail;
        const fresh = request.method === "resume.create";
        let expected = { canonicalUrl: source.canonicalUrl, userEpoch: args.userEpoch, assistantTurnKey: args.assistantTurnKey, prompt: args.prompt, expiresAt: request.expiresAt };
        const initial = await probe("inspect", expected);
        if (!initial || initial.canonicalUrl !== source.canonicalUrl || initial.userEpoch !== expected.userEpoch || initial.assistantTurnKey !== expected.assistantTurnKey
            || initial.generationActive || !initial.composerReady || !initial.composerEmpty)
            return fail;
        if (fresh) {
            if (hasNativeDraft() || !source.freshUrl || Date.now() >= request.expiresAt || !inspectable())
                return fail;
            // Same owned view and provider account; preserve the source conversation
            // in provider history. A failed transition is ambiguous and never retried.
            const navigation = await probe("fresh", { ...expected, freshUrl: source.freshUrl });
            if (!navigation?.performed)
                return fail;
            expected = { home: source.scope, userEpoch: null, assistantTurnKey: null, prompt: args.prompt, expiresAt: request.expiresAt };
            const homeDeadline = Math.min(request.expiresAt - 5_000, Date.now() + 12_000);
            let ready = false;
            while (Date.now() < homeDeadline) {
                const home = await probe();
                if (home?.home === source.scope && !home.conversationId && !home.userEpoch && !home.assistantTurnKey && !home.generationActive && home.composerReady && home.composerEmpty) {
                    ready = true;
                    break;
                }
                if (home?.conversationId && home.conversationId !== source.conversationId)
                    return fail;
                await delay(150);
            }
            if (!ready)
                return fail;
        }
        if (hasNativeDraft() || Date.now() >= request.expiresAt || !inspectable())
            return fail;
        // No OS focus or selected-tab dependency. An exact empty composer is
        // rechecked inside the owned provider document before sending.
        if (usable() && isProviderVisible()) {
            // Preserve the previously working foreground delivery path. Only a
            // physically presented provider may receive WebContents keyboard input.
            const focused = await probe("focus", expected);
            if (!focused?.performed || hasNativeDraft() || !usable() || !isProviderVisible() || Date.now() >= request.expiresAt)
                return fail;
            await contents.insertText(args.prompt);
        }
        else {
            const inserted = await probe("workerSubmit", { ...expected, worker: true });
            if (!inserted?.performed)
                return fail;
        }
        if (await submitInserted(expected, async () => !hasNativeDraft()) !== "submitted")
            return fail;
        const deadline = Math.min(request.expiresAt - 200, Date.now() + (fresh ? 15_000 : 5_000));
        // After submission, confirm the receipt even if the local view is hidden.
        // This is read-only; never repeat an ambiguous mutation.
        while (Date.now() < deadline && alive()) {
            if (contents.isLoadingMainFrame()) {
                await delay(150);
                continue;
            }
            const state = await probe("inspect", expected);
            const route = routeIdentity(contents.getURL());
            if (state && route && state.conversationId === route.conversationId && state.canonicalUrl === route.canonicalUrl && state.userEpoch && state.userEpoch !== expected.userEpoch && state.lastUserMatches) {
                if (!fresh && route.canonicalUrl === source.canonicalUrl)
                    return { id: request.id, confirmed: true };
                if (fresh && route.conversationId !== source.conversationId && route.scope === source.scope)
                    return { id: request.id, confirmed: true, destinationTabId: tabId, destinationConversationId: route.conversationId, destinationCanonicalUrl: route.canonicalUrl };
            }
            if (!fresh && route?.canonicalUrl !== source.canonicalUrl)
                return fail;
            if (fresh && route && route.scope !== source.scope)
                return fail;
            await delay(150);
        }
        return fail;
    }
    async function tick() {
        if (stopped)
            return;
        try {
            const state = await observe();
            if (!alive())
                return;
            if (onTabState) {
                const snapshot = state ?? await probe();
                if (!alive())
                    return;
                if (snapshot)
                    onTabState({ title: state?.title ?? "New chat", working: snapshot.generationActive });
            }
            // Only metadata from the exact currently observed provider route is
            // projected through the existing authenticated shell exchange.
            const requestEvidence = state?.generationActive && state.conversationId === routeIdentity(contents.getURL())?.conversationId
                ? await contents.executeJavaScript("window.__equinoxNativeRequestEvidence?.(" + JSON.stringify(state.conversationId) + "," + JSON.stringify(state.generationStartedAtMs) + ") ?? []").catch(() => [])
                : [];
            if (!alive())
                return;
            const result = await exchangeNativeChat({ instanceId, viewVisible: aliveVisible(), state, ...(worker ? { worker: true, reviewer } : {}),
                ...(Array.isArray(requestEvidence) ? { requestEvidence } : {}), ...(reply ? { reply } : {}) });
            reply = undefined;
            if (alive()) {
                const statuses = result.promotedProcessStatus;
                if (state && state.canonicalUrl === routeIdentity(contents.getURL())?.canonicalUrl && Array.isArray(statuses) && statuses.length <= 128 && statuses.length) {
                    // The authenticated private exchange returns only exact native
                    // owner statuses. The provider main world sees no socket or IDs.
                    const safe = statuses.filter((row) => row && typeof row === "object" &&
                        /^proc-[a-zA-Z0-9_-]{6,80}$/u.test(String(row.processId)) &&
                        ["success", "failed"].includes(String(row.state)) &&
                        (row.exitCode === null || Number.isSafeInteger(row.exitCode)));
                    const signature = JSON.stringify([state.canonicalUrl, safe]);
                    // New statuses are delivered immediately. Occasional re-projection
                    // covers a same-route reload or decoration refresh without injecting
                    // identical data on every existing continuity tick.
                    if (safe.length && (!lastPromotedDelivery || lastPromotedDelivery.signature !== signature || Date.now() - lastPromotedDelivery.at >= 5000)) {
                        const applied = await contents.executeJavaScriptInIsolatedWorld(1002, [{ code: "Boolean(location.origin==='https://chatgpt.com'&&location.pathname.replace(/\\/+$/u,'')===" + JSON.stringify(new URL(state.canonicalUrl).pathname) +
                                    "&&window.__equinoxRunTimeline&&(window.__equinoxRunTimeline.updateProcessStatus(" + JSON.stringify(safe) + "),true))" }]).catch(() => false);
                        if (applied === true)
                            lastPromotedDelivery = { signature, at: Date.now() };
                    }
                }
                else
                    lastPromotedDelivery = null;
                if (!alive())
                    return;
                const remaining = result.budgetRemainingMs;
                onBudget(usable() && state?.generationActive && state.canonicalUrl === routeIdentity(contents.getURL())?.canonicalUrl
                    && typeof remaining === "number" && Number.isFinite(remaining) && remaining >= 0 && remaining <= 120 * 60_000
                    && !result.request ? remaining : null);
            }
            if (alive() && result.request) {
                const request = result.request;
                try {
                    reply = await withProviderMutation(() => deliver(request), { id: request.id, confirmed: false });
                }
                catch {
                    reply = { id: request.id, confirmed: false };
                }
            }
        }
        catch {
            onBudget(null); /* Runtime unavailable or exchange lost; never repeat a claimed operation. */
        }
        finally {
            if (alive())
                timer = setTimeout(() => { void tick(); }, reply ? 0 : aliveVisible() ? 650 : 1_000);
        }
    }
    function dispose() { if (stopped)
        return; stopped = true; if (timer)
        clearTimeout(timer); timer = null; contents.removeListener("destroyed", dispose); onBudget(null); }
    contents.once("destroyed", dispose);
    void tick();
    return {
        withProviderMutation,
        async sendWorkerText(text, expiresAt, start, savedUrl, verifyBeforeSubmit) {
            const refused = { outcome: "not_started" };
            const ambiguous = { outcome: "ambiguous" };
            if (!worker || typeof text !== "string" || !text.trim() || text.length > 4000 || text.includes("\0"))
                return refused;
            const deadline = Math.min(expiresAt - 3000, Date.now() + 25_000);
            let initial = null;
            let composerNotEmpty = false;
            while (Date.now() < deadline && alive()) {
                initial = await probe();
                composerNotEmpty = Boolean(initial?.composerReady && !initial.composerEmpty);
                if (initial?.composerReady && initial.composerEmpty && !initial.generationActive &&
                    (start ? initial.home === "root" && !initial.canonicalUrl && !initial.userEpoch && !initial.assistantTurnKey : Boolean(initial.canonicalUrl === savedUrl && initial.userEpoch && initial.assistantTurnKey)))
                    break;
                initial = null;
                await delay(200);
            }
            if (!initial || Date.now() >= deadline)
                return { ...refused, reason: composerNotEmpty ? "composer_not_empty" : "composer_unavailable" };
            const expected = { ...(start ? { home: "root" } : { canonicalUrl: initial.canonicalUrl }),
                userEpoch: initial.userEpoch, assistantTurnKey: initial.assistantTurnKey, prompt: text, expiresAt: deadline, worker: true };
            const inserted = await probe("workerSubmit", expected);
            if (!inserted?.performed)
                return { ...ambiguous, reason: "draft_insert_uncertain" };
            const submitted = await submitInserted(expected, verifyBeforeSubmit);
            if (submitted === "model_not_confirmed")
                return { ...refused, reason: "model_not_confirmed:before-send" };
            if (submitted === "not_started")
                return { ...refused, reason: "send_not_ready" };
            if (submitted !== "submitted")
                return { ...ambiguous, reason: "send_uncertain" };
            while (Date.now() < expiresAt - 1500 && alive()) {
                const state = await probe("inspect", expected), route = routeIdentity(contents.getURL());
                if (state && route && state.conversationId === route.conversationId && state.canonicalUrl === route.canonicalUrl &&
                    state.userEpoch && state.userEpoch !== expected.userEpoch && state.lastUserMatches &&
                    (start ? route.scope === "root" : route.canonicalUrl === expected.canonicalUrl)) {
                    const observed = await observe();
                    if (!observed || observed.conversationId !== route.conversationId)
                        return ambiguous;
                    const evidence = await contents.executeJavaScript("window.__equinoxNativeRequestEvidence?.(" + JSON.stringify(route.conversationId) + ") ?? []").catch(() => []);
                    await exchangeNativeChat({ instanceId, viewVisible: aliveVisible(), worker: true, reviewer, state: observed,
                        ...(Array.isArray(evidence) ? { requestEvidence: evidence } : {}) });
                    return { outcome: "confirmed", binding: { browserContext: "native", browserInstanceId: instanceId,
                            tabId: tabId, conversationId: route.conversationId, canonicalUrl: route.canonicalUrl } };
                }
                await delay(200);
            }
            return { ...ambiguous, reason: "receipt_missing" };
        },
        async readWorkerResult(savedUrl, expiresAt) {
            if (!worker)
                return null;
            const route = routeIdentity(contents.getURL());
            if (!route || route.canonicalUrl !== savedUrl)
                return null;
            const state = await probe("workerResult", { worker: true, canonicalUrl: savedUrl,
                userEpoch: null, assistantTurnKey: null, prompt: "", expiresAt });
            if (!state || state.canonicalUrl !== savedUrl)
                return null;
            const observed = await observe();
            if (!observed || observed.canonicalUrl !== savedUrl)
                return null;
            await exchangeNativeChat({ instanceId, viewVisible: aliveVisible(), worker: true, reviewer, state: observed });
            if (state.generationActive || observed.generationActive || !state.finalText ||
                state.userEpoch !== observed.userEpoch || state.assistantTurnKey !== observed.assistantTurnKey)
                return { status: "waiting" };
            return { status: "ready", text: state.finalText, truncated: state.truncated === true,
                userEpoch: state.userEpoch, assistantTurnKey: state.assistantTurnKey };
        },
        async workerIdle() {
            if (!worker)
                return false;
            const state = await probe();
            return Boolean(state?.canonicalUrl && !state.generationActive && state.composerReady && state.composerEmpty);
        },
        tabIdentity() {
            if (!inspectable())
                return null;
            const route = routeIdentity(contents.getURL());
            return route ? { browserContext: "native", browserInstanceId: instanceId, tabId,
                conversationId: route.conversationId, canonicalUrl: route.canonicalUrl } : null;
        },
        currentTaskIdentity() {
            if (!(worker ? inspectable() : usable()) || contents.isLoadingMainFrame())
                return null;
            const route = routeIdentity(contents.getURL());
            return route ? { browserContext: "native", browserInstanceId: instanceId, tabId: tabId,
                conversationId: route.conversationId, canonicalUrl: route.canonicalUrl } : null;
        },
        async captureBrainReview(reviewId) {
            if (!usable() || hasNativeDraft())
                return null;
            const current = await probe();
            if (!current || current.generationActive || !current.composerReady || (!current.canonicalUrl && !current.home))
                return null;
            const expected = { ...(current.canonicalUrl ? { canonicalUrl: current.canonicalUrl } : { home: current.home }), userEpoch: current.userEpoch, assistantTurnKey: current.assistantTurnKey, prompt: "", expiresAt: Date.now() + 180000, reviewId };
            return (await probe("brainCapture", expected))?.performed ? expected : null;
        },
        async appendBrainReview(expected, text) {
            if (!usable() || hasNativeDraft() || !expected.reviewId || Date.now() >= expected.expiresAt)
                return false;
            return withProviderMutation(async () => !hasNativeDraft() && (await probe("brainAppend", { ...expected, appendText: text }))?.performed === true, false);
        },
        async returnToConversation(canonicalUrl, conversationId) {
            return withProviderMutation(async () => {
                if (hasNativeDraft())
                    return false;
                const destination = routeIdentity(canonicalUrl);
                if (!destination || destination.conversationId !== conversationId || !inspectable())
                    return false;
                if (routeIdentity(contents.getURL())?.canonicalUrl === destination.canonicalUrl)
                    return true;
                const current = await probe();
                if (hasNativeDraft() || !current || current.generationActive || !current.composerReady || !current.composerEmpty ||
                    (!current.canonicalUrl && !current.home))
                    return false;
                const result = await probe("return", { ...(current.canonicalUrl ? { canonicalUrl: current.canonicalUrl } : { home: current.home }),
                    userEpoch: current.userEpoch, assistantTurnKey: current.assistantTurnKey, prompt: "", expiresAt: Date.now() + 5000, returnUrl: destination.canonicalUrl });
                if (!result?.performed)
                    return false;
                for (let i = 0; i < 40 && alive(); i++) {
                    if (!contents.isLoadingMainFrame() && routeIdentity(contents.getURL())?.canonicalUrl === destination.canonicalUrl)
                        return true;
                    await delay(250);
                }
                return false;
            }, false);
        },
        dispose
    };
}
