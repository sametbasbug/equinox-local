export function decorateNativeToolActivity(update, generation) {
    const world = window;
    if (world.__equinoxRunTimeline && world.__equinoxRunTimeline.generation > generation)
        return;
    const normalizePath = (value) => value.replace(/\/+$/u, "") || "/";
    if (update && (location.origin !== "https://chatgpt.com" || normalizePath(location.pathname) !== normalizePath(update.pathname)))
        return;
    // Reapplying appearance or reopening the same hidden view is not a new
    // transcript. Keep the verified rows and their disclosure state.
    if (update && world.__equinoxRunTimeline?.refresh(update.pathname, update.language, generation, update.recording === true))
        return;
    world.__equinoxRunTimeline?.dispose();
    if (!update) {
        delete world.__equinoxRunTimeline;
        return;
    }
    const route = location.origin + normalizePath(location.pathname);
    const sameRoute = () => location.origin + normalizePath(location.pathname) === route;
    let language = update.language;
    let recording = update.recording === true;
    let placementOrder = Date.now() * 1000;
    // Provider virtualization may detach whole turn subtrees. Keep the exact
    // placement keys strongly, but never keep those old provider DOM trees alive.
    const lastProse = new Map();
    const seenProse = new Set();
    const manualDisclosures = new Set();
    const openedDisclosures = new WeakMap();
    const pending = new Map();
    const tr = (en, turkish) => language === "tr" ? turkish : en;
    const selector = "[data-response-body] > [data-mcp-app-portal-target] iframe";
    const entries = new Map();
    // Only data received from a verified live invocation is retained. Keep
    // this bounded to the current document/route and exact provider turn and
    // response identifiers, never reconstruct from a general execution log.
    const retained = new Map();
    const completedProcesses = new Map();
    const processIdOf = (value) => typeof value === "string" && /^proc-[a-zA-Z0-9_-]{6,80}$/u.test(value) ? value : "";
    // The provider may retain a local transcript UUID after assigning the canonical route.
    // Bind that alias only from a verified live invocation with matching selection ownership.
    const messageId = /^[a-f0-9-]{36}$/iu;
    let localTranscript = null;
    const ownerOf = (body, admitLocal = false) => {
        const turn = body.closest("[data-turn-key]");
        const scope = body.closest("[data-content-search-turn-key]");
        const transcript = body.closest("[data-chatgpt-conversation-selection-target]");
        const conversation = /\/c\/([A-Za-z0-9-]{8,160})\/?$/u.exec(location.pathname)?.[1];
        const transcriptId = transcript?.getAttribute("data-chatgpt-conversation-selection-target");
        const turnId = turn?.getAttribute("data-turn-key");
        const scopeId = scope?.getAttribute("data-content-search-turn-key");
        const users = turn?.querySelectorAll('[data-chatgpt-search-unit-key$=":user"]');
        const userId = users?.length === 1 ? users[0]?.getAttribute("data-chatgpt-search-message-ids") : null;
        if (!conversation || !transcript || !turnId || !scopeId || !userId || !turn?.contains(scope ?? null) || turnId !== userId)
            return null;
        if (transcriptId !== conversation) {
            if (!messageId.test(conversation) || !transcriptId?.startsWith("local-chatgpt:") || !messageId.test(transcriptId.slice("local-chatgpt:".length)) ||
                !messageId.test(turnId) || !messageId.test(scopeId) ||
                document.querySelectorAll("[data-chatgpt-conversation-selection-target]").length !== 1 || !transcript.contains(turn))
                return null;
            const selections = turn.querySelectorAll("[data-chatgpt-selection-conversation-id]");
            if (!selections.length || [...selections].some(node => node.getAttribute("data-chatgpt-selection-conversation-id") !== transcriptId))
                return null;
            if (localTranscript !== null && localTranscript !== transcriptId)
                return null;
            if (localTranscript === null) {
                if (!admitLocal)
                    return null;
                localTranscript = transcriptId;
            }
        }
        return JSON.stringify([conversation, turnId, scopeId, userId]);
    };
    const keyOf = (e) => e.owner ? JSON.stringify([e.owner, e.id]) : null;
    const record = (e) => {
        const key = keyOf(e);
        if (!recording || !key || !e.owner || !e.signature || e.operation !== "terminal_exec" || !e.status || e.status === "running" || e.fromDisk)
            return;
        const revision = JSON.stringify([e.signature, e.placement ?? null]);
        if (e.recordedSignature === revision)
            return;
        e.recordedSignature = revision;
        pending.set(key, { owner: e.owner, id: e.id, signature: e.signature, ...(e.placement ? { placement: e.placement } : {}) });
        while (pending.size > 120) {
            const first = pending.keys().next().value;
            if (first === undefined)
                break;
            pending.delete(first);
        }
    };
    const expanded = new WeakMap();
    let scheduled = 0;
    let disposed = false;
    let frames = 0, candidates = 0, requests = 0, replies = 0, accepted = 0;
    const valid = (e) => !disposed && sameRoute() && e.frame.isConnected && e.body.isConnected &&
        e.frame.src === e.src && e.body.getAttribute("data-response-body") === e.id &&
        (!e.owner || ownerOf(e.body) === e.owner) &&
        e.portal.parentElement === e.body && e.portal.contains(e.frame);
    // WindowProxy exposes child references across origins without granting DOM
    // access. The observed provider shell has exactly one inner resource frame.
    // Do not enumerate arbitrary descendants or deliver data to them.
    const resourceWindow = (e) => {
        try {
            const outer = e.frame.contentWindow;
            if (!outer)
                return null;
            if (outer.length === 0)
                return outer;
            return outer.length === 1 ? outer.frames[0] ?? null : null;
        }
        catch {
            return null;
        }
    };
    const request = (e) => {
        if (!valid(e))
            return;
        const target = resourceWindow(e);
        if (!target)
            return;
        requests = Math.min(10000, requests + 1);
        // An inner sandbox may have an opaque origin. Only an opaque random
        // challenge is sent with wildcard targeting, never command/result data.
        target.postMessage({ type: "equinox-native-run/request-v1", nonce: e.nonce }, target === e.frame.contentWindow ? e.origin : "*");
    };
    // Reserve one compact row as soon as an eligible frame mounts, before
    // its provider-assigned initial height can enter the transcript layout.
    // The placeholder contains no guessed command data. Unverified resources
    // regain the original interactive presentation after a bounded grace.
    const clearLoading = (e) => {
        if (e.loadingTimer !== undefined)
            window.clearTimeout(e.loadingTimer);
        delete e.loadingTimer;
        if (e.loading) {
            e.loading.remove();
            delete e.loading;
            e.portal.removeAttribute("data-equinox-run-loading");
        }
    };
    const showLoading = (e) => {
        if (!valid(e) || e.row || e.loading)
            return;
        const row = document.createElement("div");
        row.className = "eq-run-host eq-run-loading";
        row.setAttribute("data-equinox-activity-ui", "");
        row.setAttribute("role", "status");
        row.textContent = tr("Loading tool…", "Araç yükleniyor…");
        e.loading = row;
        e.portal.setAttribute("data-equinox-run-loading", "");
        e.portal.before(row);
        e.loadingTimer = window.setTimeout(() => clearLoading(e), 4000);
    };
    const detach = (e) => {
        e.host?.remove();
        e.collapsedSlot?.removeAttribute("data-equinox-run-collapsed");
        delete e.collapsedSlot;
        e.body.removeAttribute("data-equinox-native-run");
        e.historySlot?.remove();
        delete e.historySlot;
        releaseDetachedBody(e);
    };
    // Keep the bounded renderer-owned row and exact placement evidence, not
    // a virtualized provider subtree previously used as its projection host.
    // Live Entry objects still own their exact frame/body until forget().
    function releaseDetachedBody(e) {
        if (e.projectedBody && !e.body.isConnected) {
            e.body.removeAttribute("data-equinox-native-run");
            e.body = document.createElement("div");
            delete e.projectedBody;
        }
    }
    const forget = (e, keep = true) => {
        for (const timer of e.timers)
            window.clearTimeout(timer);
        clearLoading(e);
        detach(e);
        entries.delete(e.frame);
        const key = keyOf(e);
        if (!keep || !key || !e.host || !e.row || !e.status || e.status === "running")
            return;
        // Store the presentation only, not a detached provider frame or window.
        // A detached group button closes over its original entry. Drop it
        // before retaining the row, so no provider iframe is kept alive.
        if (e.group) {
            e.group.onclick = null;
            e.group.remove();
            delete e.group;
        }
        const { id, owner, host, row, operation, status, signature, placement } = e;
        const saved = { body: document.createElement("div"), id, owner, host, row };
        if (operation !== undefined)
            saved.operation = operation;
        if (status !== undefined)
            saved.status = status;
        if (signature !== undefined)
            saved.signature = signature;
        if (placement !== undefined)
            saved.placement = placement;
        if (e.recordedSignature !== undefined)
            saved.recordedSignature = e.recordedSignature;
        const previous = retained.get(key);
        if (previous)
            detach(previous);
        retained.set(key, saved);
        while (retained.size > 120) {
            const first = retained.keys().next().value;
            if (first === undefined)
                break;
            const item = retained.get(first);
            if (item)
                detach(item);
            retained.delete(first);
        }
    };
    // The provider's response scope can include the user message itself.
    // An exact ownership match is necessary but not sufficient for placement:
    // only use a provider response branch that follows this turn's user unit.
    const afterUser = (node, user) => !node.contains(user) && !user.contains(node) &&
        Boolean(user.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
    function userOf(scope) {
        const users = scope.closest("[data-turn-key]")?.querySelectorAll('[data-chatgpt-search-unit-key$=":user"]');
        return users?.length === 1 ? users[0] : null;
    }
    const proseSelector = '[data-markdown-text-style="assistant-message"]';
    const validAnchor = (value) => typeof value === "string" && /^(?:progress|body|selection|prose):[A-Za-z0-9_-]{1,200}$/u.test(value);
    const keyPart = (prefix, value) => value && validAnchor(prefix + ":" + value) ? prefix + ":" + value : null;
    function visibleProse(node) {
        return node.getClientRects().length > 0 && !node.closest('[hidden],[aria-hidden="true"],[inert]') && getComputedStyle(node).visibility === "visible";
    }
    function proseOf(scope, owner, user) {
        return [...scope.querySelectorAll(proseSelector)].filter(node => !node.parentElement?.closest(proseSelector) && !node.closest('[data-equinox-activity-ui],[data-response-body] [data-mcp-app-portal-target],[class~="group/activity-header"],[role="status"],[role="progressbar"]') &&
            ownerOf(node) === owner && afterUser(node, user) && visibleProse(node) && Boolean(node.textContent?.trim()));
    }
    const singleProse = (node) => node && (node.matches(proseSelector) ? 1 : node.querySelectorAll(proseSelector).length) === 1;
    function proseFingerprint(node) {
        // A local presentation anchor, not an authentication or content key.
        // Only fingerprint text already painted as public assistant prose.
        if (!visibleProse(node))
            return null;
        const text = node.innerText?.replace(/\s+/gu, " ").trim();
        if (!text || text.length > 12000 || /^(?:Thinking|Thought|Working|Düşünüyor|Çalışıyor)(?:…|\.\.\.)?$/iu.test(text))
            return null;
        let a = 2166136261, b = 5381;
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            a = Math.imul(a ^ c, 16777619);
            b = Math.imul(b, 33) ^ c;
        }
        return "prose:" + text.length + "_" + (a >>> 0).toString(16) + "_" + (b >>> 0).toString(16);
    }
    function proseKeys(node) {
        const progress = keyPart("progress", node.getAttribute("data-equinox-progress-id") ?? node.getAttribute("data-equinox-retained-progress"));
        const publicId = keyPart("selection", node.getAttribute("data-equinox-public-message-id"));
        const selection = node.closest('[data-chatgpt-selection-message-id]');
        const selected = keyPart("selection", selection?.getAttribute("data-chatgpt-selection-message-id"));
        const body = node.closest('[data-response-body]');
        return uniqueKeys([progress, publicId, singleProse(selection) ? selected : null,
            singleProse(body) ? keyPart("body", body?.getAttribute("data-response-body")) : null, proseFingerprint(node)].filter((value) => value !== null));
    }
    const uniqueKeys = (keys) => [...new Set(keys)].filter(validAnchor).slice(0, 6);
    const anchorKeys = (key, aliases) => key ? uniqueKeys([key, ...(aliases ?? [])]) : [];
    const storedAliases = (value) => Array.isArray(value) && value.length <= 6 && value.every(validAnchor) ? uniqueKeys(value) : [];
    function resolveProse(prose, keys) {
        if (!keys.length)
            return null;
        const strong = keys.filter(key => !key.startsWith("prose:"));
        const matches = prose.filter(node => proseKeys(node).some(key => strong.includes(key)));
        if (matches.length)
            return matches.length === 1 ? matches[0] : null;
        const fingerprints = keys.filter(key => key.startsWith("prose:"));
        const fallback = prose.filter(node => proseKeys(node).some(key => fingerprints.includes(key)));
        return fallback.length === 1 ? fallback[0] : null;
    }
    // Remember the last actually painted prose even if the provider closes its
    // earlier activity disclosure before the next invocation frame mounts.
    function observeProse() {
        for (const scope of [...document.querySelectorAll('[data-content-search-turn-key]')].slice(-2)) {
            const owner = ownerOf(scope), user = userOf(scope);
            if (!owner || !user)
                continue;
            for (const node of proseOf(scope, owner, user)) {
                const keys = proseKeys(node), key = keys[0];
                if (!key)
                    continue;
                const prior = lastProse.get(owner);
                const known = keys.some(k => seenProse.has(JSON.stringify([owner, k])));
                for (const k of keys)
                    seenProse.add(JSON.stringify([owner, k]));
                if (!known)
                    lastProse.set(owner, { keys: uniqueKeys(keys), node: new WeakRef(node) });
                else if (prior && keys.some(k => prior.keys.includes(k))) {
                    const aliases = uniqueKeys([...keys, ...prior.keys]), sameNode = prior.node.deref() === node;
                    if (!sameNode || aliases.length !== prior.keys.length || aliases.some((key, i) => key !== prior.keys[i]))
                        lastProse.set(owner, { keys: aliases, node: sameNode ? prior.node : new WeakRef(node) });
                }
            }
        }
        while (lastProse.size > 240) {
            const first = lastProse.keys().next().value;
            if (first === undefined)
                break;
            lastProse.delete(first);
        }
        while (seenProse.size > 1600) {
            const first = seenProse.values().next().value;
            if (first === undefined)
                break;
            seenProse.delete(first);
        }
    }
    // Capture at frame discovery, before the result or a new message can
    // replace the provider slot. The verified handshake still gates storage.
    function capturePlacement(e) {
        if (!e.owner || !e.body.isConnected || ownerOf(e.body) !== e.owner)
            return;
        // Stream metadata is presentation-only and can be used only after the
        // exact native invocation has been verified. A public predecessor must
        // resolve inside the same owned scope before a row can move.
        if (e.signature) {
            try {
                const raw = e.body.getAttribute("data-equinox-stream-position");
                if (raw && raw.length < 600) {
                    const value = JSON.parse(raw), owner = JSON.parse(e.owner);
                    const after = keyPart("selection", value.after), bodyAlias = keyPart("body", value.after);
                    if (value.owner === JSON.stringify(owner.slice(0, 3)) && after && bodyAlias && messageId.test(value.after) && Number.isSafeInteger(value.order) && value.order > 0) {
                        const progressAlias = typeof value.progress === "string" && messageId.test(value.progress) ? keyPart("progress", value.progress) : null;
                        const aliases = progressAlias ? [bodyAlias, progressAlias] : [bodyAlias];
                        if (!e.placement?.stream || e.placement.after !== after)
                            e.placement = { after, afterAliases: aliases, order: value.order, observed: true, stream: true };
                        else
                            e.placement.afterAliases = uniqueKeys([...aliases, ...(e.placement.afterAliases ?? [])]);
                    }
                }
            }
            catch { /* malformed or stale presentation metadata */ }
        }
        const scope = e.body.closest('[data-content-search-turn-key]'), user = userOf(e.body);
        if (!scope || !user || !afterUser(e.body, user))
            return;
        const prose = proseOf(scope, e.owner, user);
        const previous = prose.filter(node => Boolean(node.compareDocumentPosition(e.body) & Node.DOCUMENT_POSITION_FOLLOWING) && !node.contains(e.body) && !e.body.contains(node)).at(-1);
        const next = prose.find(node => Boolean(e.body.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) && !e.body.contains(node) && !node.contains(e.body));
        if (e.placement?.stream) {
            const node = resolveProse(prose, anchorKeys(e.placement.after, e.placement.afterAliases));
            if (node)
                e.placement.afterAliases = uniqueKeys([...proseKeys(node), ...anchorKeys(e.placement.after, e.placement.afterAliases)].filter(key => key !== e.placement.after));
            return;
        }
        if (!e.placement) {
            const remembered = lastProse.get(e.owner);
            const rememberedNode = remembered?.node.deref();
            const rememberedBefore = remembered && (!rememberedNode || !rememberedNode.isConnected || !visibleProse(rememberedNode) ||
                (!rememberedNode.contains(e.body) && Boolean(rememberedNode.compareDocumentPosition(e.body) & Node.DOCUMENT_POSITION_FOLLOWING)));
            const keys = previous ? proseKeys(previous) : rememberedBefore ? remembered.keys : [];
            if (previous && !keys.length)
                return;
            e.placement = { after: keys[0] ?? null, order: ++placementOrder, observed: true, ...(keys.length > 1 ? { afterAliases: uniqueKeys(keys.slice(1)) } : {}) };
        }
        else if (previous && e.placement.after) {
            const keys = proseKeys(previous), old = anchorKeys(e.placement.after, e.placement.afterAliases);
            if (keys.some(key => old.includes(key)))
                e.placement.afterAliases = uniqueKeys([...keys, ...old].filter(key => key !== e.placement.after));
        }
        if (next && !e.placement.before) {
            const keys = proseKeys(next);
            if (keys[0]) {
                e.placement.before = keys[0];
                if (keys.length > 1)
                    e.placement.beforeAliases = uniqueKeys(keys.slice(1));
            }
        }
    }
    // The provider's public activity header is not always exposed as an AX
    // button (some renderings use a clickable text wrapper). Match the exact
    // label and a genuine interactive ancestor, never arbitrary chat prose.
    const workedLabel = (value) => /^(?:Worked(?: for [^\n]{1,60})?|Çalıştı(?:: [^\n]{1,60})?)$/iu.test((value ?? "").trim());
    function disclosureOf(node, turn) {
        if (node.closest(proseSelector + ', [data-equinox-activity-ui], [data-response-body] [data-mcp-app-portal-target]'))
            return null;
        const candidate = node.closest('button,[role="button"],summary,[aria-expanded],[data-state="closed"],[data-state="open"]');
        if (candidate instanceof HTMLElement && turn.contains(candidate) &&
            [candidate.getAttribute("aria-label"), candidate.textContent, node.textContent].some(workedLabel))
            return candidate;
        if (!workedLabel(node.textContent))
            return null;
        // Non-semantic clickable wrapper, observed only in the exact turn.
        for (let parent = node; parent && parent !== turn; parent = parent.parentElement) {
            if (!(parent instanceof HTMLElement) || !turn.contains(parent) || !workedLabel(parent.textContent))
                break;
            if (getComputedStyle(parent).cursor === "pointer" || parent.tabIndex === 0)
                return parent;
        }
        return null;
    }
    function onDisclosureClick(event) {
        if (!event.isTrusted || !(event.target instanceof Element))
            return;
        const turn = event.target.closest('[data-turn-key]');
        if (!turn)
            return;
        const control = disclosureOf(event.target, turn);
        if (!control)
            return;
        for (const scope of turn.querySelectorAll('[data-content-search-turn-key]')) {
            const owner = ownerOf(scope);
            if (owner)
                manualDisclosures.add(owner);
        }
    }
    // Keep the latest turn's own verified public timeline available through
    // partial-final and completed transitions, regardless of transient Stop
    // button/turn-state attributes. Never expand an unrelated historical turn.
    function keepLiveDisclosure() {
        const turn = [...document.querySelectorAll('[data-turn-key]')].at(-1);
        if (!turn)
            return;
        const missing = [];
        for (const scope of turn.querySelectorAll('[data-content-search-turn-key]')) {
            const owner = ownerOf(scope), user = userOf(scope);
            if (!owner || !user || manualDisclosures.has(owner))
                continue;
            const rows = [...entries.values(), ...retained.values()].filter(e => e.owner === owner && e.signature && e.placement?.after);
            if (!rows.length)
                continue;
            const prose = proseOf(scope, owner, user);
            for (const row of rows)
                if (!resolveProse(prose, anchorKeys(row.placement.after, row.placement.afterAliases)))
                    missing.push(JSON.stringify([owner, row.placement.after]));
        }
        // An actual user choice applies to this whole latest turn, including
        // provider headers that sit just outside the owned response scope.
        if (!missing.length || [...turn.querySelectorAll('[data-content-search-turn-key]')].some(scope => { const owner = ownerOf(scope); return owner && manualDisclosures.has(owner); }))
            return;
        const missingKey = [...new Set(missing)].sort().join("|");
        const controls = new Set();
        for (const node of turn.querySelectorAll('button,[role="button"],summary,[aria-expanded],span,div')) {
            // Do not read a whole response wrapper: only leaf labels or explicit
            // controls. The disclosure contains public history, not a tool call.
            if (!node.matches('button,[role="button"],summary,[aria-expanded]') && node.children.length > 2)
                continue;
            if (![node.getAttribute("aria-label"), node.textContent].some(workedLabel) || !visibleProse(node))
                continue;
            const control = disclosureOf(node, turn);
            if (control && visibleProse(control))
                controls.add(control);
        }
        // Exactly one genuine header must be present. A semantic open state
        // always wins; a stateless header gets one attempt per missing set.
        const candidates = [...controls].filter(control => ![...controls].some(other => other !== control && control.contains(other)));
        if (candidates.length !== 1)
            return;
        const control = candidates[0];
        if (control.getAttribute("aria-expanded") === "true" || control.getAttribute("data-state") === "open" || control.closest('details')?.open)
            return;
        if (openedDisclosures.get(control) === missingKey)
            return;
        openedDisclosures.set(control, missingKey);
        control.click();
    }
    function proseBox(node, scope, user) {
        let anchor = node;
        // Never climb across another prose block, a tool slot, or the prompt.
        while (anchor.parentElement && anchor.parentElement !== scope && scope.contains(anchor.parentElement) &&
            afterUser(anchor.parentElement, user) && !anchor.parentElement.matches('[data-spacing="activity"],[data-talvt-turn-state]') &&
            anchor.parentElement.querySelectorAll(proseSelector).length === 1 &&
            ![...anchor.parentElement.querySelectorAll('[data-response-body]')].some(body => !body.contains(node)) &&
            !anchor.parentElement.querySelector('[data-equinox-activity-ui]'))
            anchor = anchor.parentElement;
        return anchor;
    }
    function historyAnchor(scope, owner, user, placement) {
        const prose = proseOf(scope, owner, user);
        const previous = resolveProse(prose, anchorKeys(placement.after, placement.afterAliases));
        const next = resolveProse(prose, anchorKeys(placement.before, placement.beforeAliases));
        if (previous && next && !(previous.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING))
            return null;
        if (previous)
            return { anchor: proseBox(previous, scope, user), before: false };
        if (placement.after !== null)
            return null;
        if (next)
            return { anchor: proseBox(next, scope, user), before: true };
        // Only a call observed before ANY prose can use the first response branch.
        const evidence = [...scope.querySelectorAll('[data-response-body],' + proseSelector)]
            .find(node => !node.closest('[data-equinox-activity-ui],[hidden],[aria-hidden="true"]') && ownerOf(node) === owner && afterUser(node, user));
        return evidence ? { anchor: proseBox(evidence, scope, user), before: true } : null;
    }
    const displayBody = (e) => e.historySlot ?? e.body;
    function clearProjection(e) {
        if (!e.historySlot)
            return;
        e.host?.remove();
        e.historySlot.remove();
        delete e.historySlot;
        e.collapsedSlot?.removeAttribute("data-equinox-run-collapsed");
        delete e.collapsedSlot;
    }
    function projectRow(e, scope, user, position) {
        const anchor = position.anchor, parent = anchor.parentElement;
        if (!parent)
            return;
        const slotNode = e.historySlot;
        const correctSide = slotNode && Boolean((position.before ? slotNode.compareDocumentPosition(anchor) : anchor.compareDocumentPosition(slotNode)) & Node.DOCUMENT_POSITION_FOLLOWING);
        const between = slotNode && proseOf(scope, e.owner, user).some(node => !anchor.contains(node) && !node.contains(anchor) && Boolean((position.before ? slotNode.compareDocumentPosition(node) : anchor.compareDocumentPosition(node)) & Node.DOCUMENT_POSITION_FOLLOWING) &&
            Boolean((position.before ? node.compareDocumentPosition(anchor) : node.compareDocumentPosition(slotNode)) & Node.DOCUMENT_POSITION_FOLLOWING));
        let next = position.before ? anchor : anchor.nextSibling;
        // All projected rows at the same exact prose anchor share one order,
        // even if one remains a live invocation and another is retained.
        if (!position.before)
            while (next instanceof Element && next.hasAttribute("data-equinox-activity-ui")) {
                if (next === slotNode) {
                    next = next.nextSibling;
                    continue;
                }
                const sibling = [...retained.values(), ...entries.values()].find(item => item.historySlot === next);
                if (!sibling || sibling.owner !== e.owner || !sibling.placement || sibling.placement.order > (e.placement?.order ?? 0))
                    break;
                const other = historyAnchor(scope, e.owner, user, sibling.placement);
                if (other?.anchor !== anchor || other.before !== position.before)
                    break;
                next = next.nextSibling;
            }
        if (slotNode?.parentElement !== parent || !afterUser(slotNode, user) || !correctSide || between || (!position.before && slotNode.nextSibling !== next)) {
            clearProjection(e);
            const slot = document.createElement("div");
            slot.setAttribute("data-equinox-activity-ui", "");
            slot.setAttribute("data-equinox-native-run", "");
            parent.insertBefore(slot, next);
            e.historySlot = slot;
        }
        if (e.host && e.host.parentElement !== e.historySlot)
            e.historySlot.append(e.host);
    }
    function reconcileLive() {
        for (const e of [...entries.values()].sort((a, b) => (a.placement?.order ?? 0) - (b.placement?.order ?? 0))) {
            if (!valid(e) || !e.row || !e.owner)
                continue;
            capturePlacement(e);
            record(e);
            const scope = e.body.closest('[data-content-search-turn-key]'), user = userOf(e.body);
            const position = e.placement?.stream && scope && user ? historyAnchor(scope, e.owner, user, e.placement) : null;
            if (position && scope && user) {
                projectRow(e, scope, user, position);
                e.body.setAttribute("data-equinox-native-run", "");
            }
            else {
                clearProjection(e);
                if (e.host?.parentElement !== e.body && e.host)
                    e.body.append(e.host);
            }
        }
    }
    function reconcileRetained() {
        reconcileLive();
        for (const [key, e] of [...retained].sort((a, b) => (a[1].placement?.order ?? 0) - (b[1].placement?.order ?? 0))) {
            releaseDetachedBody(e);
            const live = [...entries.values()].find(x => keyOf(x) === key && valid(x));
            if (live) {
                detach(e);
                if (live.row)
                    retained.delete(key);
                continue;
            }
            const scopes = [...document.querySelectorAll("[data-content-search-turn-key]")].filter(scope => ownerOf(scope) === e.owner);
            const scope = scopes.length === 1 ? scopes[0] : null, user = scope ? userOf(scope) : null;
            const position = scope && user && e.owner && e.placement && (e.placement.observed || e.placement.after !== null) ? historyAnchor(scope, e.owner, user, e.placement) : null;
            const slots = [...document.querySelectorAll("[data-response-body]")].filter(body => body.getAttribute("data-response-body") === e.id && ownerOf(body) === e.owner);
            const body = slots.length === 1 ? slots[0] : null, bodyUser = body ? userOf(body) : null;
            const empty = body && bodyUser && afterUser(body, bodyUser) && !body.querySelector("[data-mcp-app-portal-target],iframe") &&
                ![...body.childNodes].some(n => n !== e.host && (n.nodeType === Node.ELEMENT_NODE || Boolean(n.textContent?.trim())));
            if (empty && !(e.placement?.stream && position)) {
                clearProjection(e);
                if (e.body !== body) {
                    e.body.removeAttribute("data-equinox-native-run");
                    e.body = body;
                    e.projectedBody = true;
                }
                if (e.host?.parentElement !== body && e.host)
                    body.append(e.host);
                body.setAttribute("data-equinox-native-run", "");
                record(e);
                continue;
            }
            if (slots.length > 1 || body?.querySelector("[data-mcp-app-portal-target],iframe") || !scope || !user || !position) {
                detach(e);
                continue;
            }
            e.body.removeAttribute("data-equinox-native-run");
            projectRow(e, scope, user, position);
            record(e);
        }
    }
    function reconcileGroups() {
        const ready = [
            ...[...entries.values()].filter(e => e.host?.isConnected && e.row && valid(e)),
            ...[...retained.values()].filter(e => e.host?.isConnected && e.row && ownerOf(displayBody(e)) === e.owner),
        ].sort((a, b) => displayBody(a).compareDocumentPosition(displayBody(b)) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
        const groups = [];
        const slot = (e) => {
            const body = displayBody(e), p = body.parentElement;
            return p?.parentElement?.getAttribute("data-spacing") === "activity" && p.children.length === 1 ? p : body;
        };
        for (const e of ready) {
            const last = groups.at(-1)?.at(-1), previous = last && slot(last), current = slot(e);
            let adjacent = false;
            if (last?.owner && last.owner === e.owner && previous && previous.parentElement === current.parentElement &&
                (current.parentElement?.getAttribute("data-spacing") === "activity" ||
                    (last?.historySlot === previous && e.historySlot === current))) {
                let next = previous.nextElementSibling;
                while (next && next !== current && !next.textContent?.trim() && !next.querySelector("iframe,button,img,video,canvas,svg"))
                    next = next.nextElementSibling;
                adjacent = next === current;
            }
            if (adjacent)
                groups.at(-1).push(e);
            else
                groups.push([e]);
        }
        for (const e of ready) {
            e.collapsedSlot?.removeAttribute("data-equinox-run-collapsed");
            delete e.collapsedSlot;
            e.host.classList.remove("eq-run-nested");
        }
        for (const group of groups) {
            const first = group[0];
            for (const e of group.slice(1)) {
                e.group?.remove();
                delete e.group;
            }
            if (group.length === 1) {
                first.group?.remove();
                delete first.group;
                first.row.hidden = false;
                continue;
            }
            const open = expanded.get(first.body) ?? (group.some(e => e.status === "running" || e.placement?.observed) ||
                (group.some(e => e.historySlot) && [...entries.values()].some(e => e.owner === first.owner && valid(e))));
            const commands = group.filter(e => e.operation === "terminal_exec").length;
            const other = group.length - commands;
            const title = [commands ? tr(commands === 1 ? "1 command" : commands + " commands", commands + " komut") : "",
                other ? tr(other === 1 ? "1 tool call" : other + " tool calls", other + " araç çağrısı") : ""].filter(Boolean).join(" · ");
            if (!first.group) {
                first.group = document.createElement("button");
                first.group.type = "button";
                first.group.className = "eq-run-group";
                first.host.prepend(first.group);
            }
            const button = first.group;
            button.textContent = title;
            button.setAttribute("aria-expanded", String(open));
            button.onclick = () => { expanded.set(first.body, button.getAttribute("aria-expanded") !== "true"); reconcileGroups(); };
            for (const e of group) {
                e.row.hidden = !open;
                e.host.classList.add("eq-run-nested");
                if (!open && e !== first) {
                    e.collapsedSlot = slot(e);
                    e.collapsedSlot.setAttribute("data-equinox-run-collapsed", "");
                }
            }
        }
    }
    function statusLabel(state) {
        return state === "running" ? tr("Running", "Çalışıyor") : state === "failed" ? tr("Failed", "Başarısız") :
            state === "cancelled" ? tr("Cancelled", "İptal") : state === "background" ? tr("Background", "Arka planda") :
                state === "success" ? tr("Success", "Başarılı") : tr("Completed", "Tamamlandı");
    }
    function localizeRow(e) {
        if (!e.row || !e.signature)
            return;
        // The signature was produced from our bounded, validated projection.
        const data = JSON.parse(e.signature);
        const status = e.row.querySelector(".eq-run-status");
        const heading = e.row.querySelector(".eq-run-detail-label");
        const footer = e.row.querySelector(".eq-run-footer");
        const waiting = e.row.querySelector(".eq-run-waiting");
        if (status)
            status.textContent = statusLabel(data.state);
        if (heading)
            heading.textContent = data.command ? "Shell" : tr("Result", "Sonuç");
        if (waiting)
            waiting.textContent = tr("Waiting for result…", "Sonuç bekleniyor…");
        const promotionNote = e.row.querySelector(".eq-run-promotion-note");
        if (promotionNote)
            promotionNote.textContent = tr("Output preview at promotion; use process_logs for later output.", "Arka plana geçişteki çıktı önizlemesi; sonraki çıktı için process_logs kullan.");
        if (footer)
            footer.textContent = [
                data.truncated ? tr("Output truncated", "Çıktı kısaltıldı") : "",
                data.exit !== null ? tr("Exit ", "Çıkış ") + data.exit : "",
                data.duration !== null ? data.duration + " ms" : "", statusLabel(data.state)
            ].filter(Boolean).join(" · ");
    }
    function onMessage(event) {
        if (disposed || !sameRoute() || event.data?.type !== "equinox-native-run/v1")
            return;
        replies = Math.min(10000, replies + 1);
        const e = [...entries.values()].find(x => {
            const source = resourceWindow(x);
            return source !== null && source === event.source && x.nonce === event.data.nonce &&
                (event.origin === x.origin || (source !== x.frame.contentWindow && event.origin === "null"));
        });
        if (!e || !valid(e))
            return;
        const d = event.data.data;
        if (!d || typeof d.operation !== "string" || !/^[a-z][a-z0-9_]{0,159}$/.test(d.operation) ||
            !["running", "success", "complete", "failed", "cancelled", "background"].includes(d.state))
            return;
        const str = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
        const command = str(d.command, 12000);
        if (d.operation === "terminal_exec" && !command)
            return;
        e.owner ??= ownerOf(e.body, true);
        const knownKey = keyOf(e), prior = knownKey ? retained.get(knownKey) : undefined;
        if (prior?.placement?.observed)
            e.placement = prior.placement;
        capturePlacement(e);
        const data = { operation: d.operation, state: d.state, command, stdout: str(d.stdout, 24000), stderr: str(d.stderr, 24000),
            result: str(d.result, 24000), error: str(d.error, 24000), truncated: d.truncated === true,
            exit: Number.isSafeInteger(d.exitCode) ? Number(d.exitCode) : null,
            duration: typeof d.durationMs === "number" && Number.isFinite(d.durationMs) && d.durationMs >= 0 ? Math.round(d.durationMs) : null,
            processId: processIdOf(d.processId) };
        accepted = Math.min(10000, accepted + 1);
        applyCompletedProcess(data);
        if (!["running"].includes(data.state)) {
            for (const timer of e.timers)
                window.clearTimeout(timer);
            e.timers.length = 0;
        }
        const signature = JSON.stringify(data);
        if (signature === e.signature && e.host?.isConnected) {
            record(e);
            return;
        }
        renderRow(e, data, signature, true);
        clearLoading(e);
        record(e);
        const key = keyOf(e);
        if (key && retained.has(key)) {
            const previous = retained.get(key);
            detach(previous);
            retained.delete(key);
        }
        reconcileRetained();
        reconcileGroups();
    }
    function applyCompletedProcess(data) {
        if (data.state !== "background" || !data.processId)
            return;
        const status = completedProcesses.get(data.processId);
        if (!status)
            return;
        data.state = status.state;
        data.exit = status.exit;
    }
    function updateProcessStatus(input) {
        if (disposed || !sameRoute() || !Array.isArray(input) || input.length > 128)
            return;
        let updated = false;
        for (const item of input) {
            const id = processIdOf(item?.processId);
            if (!id || !["success", "failed"].includes(item?.state) ||
                !(item.exitCode === null || Number.isSafeInteger(item.exitCode)))
                continue;
            const previous = completedProcesses.get(id);
            if (previous && previous.state === item.state && previous.exit === item.exitCode)
                continue;
            completedProcesses.set(id, { state: item.state, exit: item.exitCode });
            updated = true;
        }
        if (!updated)
            return;
        while (completedProcesses.size > 128)
            completedProcesses.delete(completedProcesses.keys().next().value);
        for (const e of [...entries.values(), ...retained.values()]) {
            if (e.status !== "background" || !e.signature)
                continue;
            try {
                const data = JSON.parse(e.signature);
                applyCompletedProcess(data);
                if (data.state === "background")
                    continue;
                // The original command and output remain the verified invocation
                // projection. Only the status/exit fields change from private IPC.
                renderRow(e, data, JSON.stringify(data), entries.has(e.frame));
                if (e.fromDisk)
                    delete e.fromDisk;
                record(e);
            }
            catch { /* preserve the original background receipt */ }
        }
        reconcileGroups();
    }
    function renderRow(e, data, signature, attach) {
        const command = data.command;
        const wasOpen = e.row?.open ?? false;
        const wasFocused = e.row?.querySelector("summary") === document.activeElement;
        if (!e.host) {
            e.host = document.createElement("div");
            e.host.className = "eq-run-host";
            e.host.setAttribute("data-equinox-activity-ui", "");
        }
        if (attach && !e.host.isConnected)
            displayBody(e).append(e.host);
        e.row?.remove();
        const row = document.createElement("details");
        row.className = "eq-run-row";
        row.open = wasOpen;
        const summary = document.createElement("summary");
        const icon = document.createElement("span");
        icon.className = "eq-run-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = data.operation === "terminal_exec" ? "›_" : "◇";
        const name = document.createElement("span");
        name.className = "eq-run-label";
        name.textContent = command || data.operation.replace(/_/g, " ");
        name.title = name.textContent;
        const status = document.createElement("span");
        status.className = "eq-run-status";
        status.dataset.kind = data.state;
        status.textContent = statusLabel(data.state);
        summary.append(icon, name, status);
        row.append(summary);
        const detail = document.createElement("div");
        detail.className = "eq-run-detail";
        const heading = document.createElement("div");
        heading.className = "eq-run-detail-label";
        heading.textContent = command ? "Shell" : tr("Result", "Sonuç");
        detail.append(heading);
        const pre = (value) => { if (value) {
            const el = document.createElement("pre");
            el.textContent = value;
            detail.append(el);
        } };
        pre(command ? "$ " + command : "");
        pre(data.stdout);
        if (data.stderr)
            pre("stderr\n" + data.stderr);
        pre(data.error);
        pre(data.result);
        if (data.processId) {
            const note = document.createElement("div");
            note.className = "eq-run-detail-label eq-run-promotion-note";
            note.textContent = tr("Output preview at promotion; use process_logs for later output.", "Arka plana geçişteki çıktı önizlemesi; sonraki çıktı için process_logs kullan.");
            detail.append(note);
        }
        if (data.state === "running") {
            const waiting = document.createElement("pre");
            waiting.className = "eq-run-waiting";
            waiting.textContent = tr("Waiting for result…", "Sonuç bekleniyor…");
            detail.append(waiting);
        }
        const footer = document.createElement("div");
        footer.className = "eq-run-footer";
        detail.append(footer);
        row.append(detail);
        e.host.append(row);
        e.row = row;
        e.operation = data.operation;
        e.status = data.state;
        e.signature = signature;
        localizeRow(e);
        if (attach)
            e.body.setAttribute("data-equinox-native-run", "");
        if (wasFocused && !row.hidden)
            summary.focus({ preventScroll: true });
    }
    function restore(input) {
        if (disposed || !sameRoute() || !recording || !Array.isArray(input) || input.length > 240)
            return;
        for (const raw of input) {
            if (!raw || typeof raw.owner !== "string" || typeof raw.id !== "string" || typeof raw.signature !== "string")
                continue;
            const e = { body: document.createElement("div"), owner: raw.owner, id: raw.id, fromDisk: true };
            const p = raw.placement;
            if (p && (p.after === null || validAnchor(p.after)) && (p.before === undefined || validAnchor(p.before)) && Number.isSafeInteger(p.order) && p.order > 0) {
                const afterAliases = p.after ? storedAliases(p.afterAliases) : [], beforeAliases = p.before ? storedAliases(p.beforeAliases) : [];
                e.placement = { after: p.after, order: p.order, ...(p.before ? { before: p.before } : {}), ...(afterAliases.length ? { afterAliases } : {}), ...(beforeAliases.length ? { beforeAliases } : {}), ...(p.observed === true ? { observed: true } : {}), ...(p.stream === true ? { stream: true } : {}) };
            }
            const key = keyOf(e);
            if (!key || retained.has(key) || [...entries.values()].some(x => keyOf(x) === key && x.row))
                continue;
            try {
                const data = JSON.parse(raw.signature);
                if (data.operation !== "terminal_exec" || data.state === "running" || !data.command)
                    continue;
                const previousState = data.state;
                applyCompletedProcess(data);
                renderRow(e, data, JSON.stringify(data), false);
                retained.set(key, e);
                if (previousState !== data.state) {
                    delete e.fromDisk;
                    record(e);
                }
            }
            catch { /* invalid cached presentation */ }
        }
        while (retained.size > 240) {
            const first = retained.keys().next().value;
            if (first === undefined)
                break;
            const old = retained.get(first);
            if (old)
                detach(old);
            retained.delete(first);
        }
        reconcileRetained();
        reconcileGroups();
    }
    // Read-only projection for the first-party Assistant. A row must still
    // be mounted in its exact verified provider turn. Never read arbitrary
    // DOM text, another conversation, pending invocations or detached history.
    // The first-party transcript can only represent commands before or after
    // its whole assistant message; genuinely interleaved rows remain in the
    // provider view rather than being placed beside the wrong prose.
    function project(expectedPath) {
        if (disposed || !sameRoute() || typeof expectedPath !== "string" ||
            !/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(expectedPath) ||
            normalizePath(expectedPath) !== normalizePath(location.pathname))
            return [];
        const painted = (node) => {
            const rect = node.getBoundingClientRect();
            if (!node.isConnected || !visibleProse(node) || rect.width <= 0 || rect.height <= 0 ||
                node.closest("[data-equinox-run-collapsed]"))
                return false;
            for (let parent = node; parent; parent = parent.parentElement)
                if (getComputedStyle(parent).opacity === "0")
                    return false;
            return true;
        };
        const precedes = (a, b) => a !== b && !a.contains(b) && !b.contains(a) &&
            Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        const safeId = (value) => typeof value === "string" && value.length > 0 && value.length <= 200 &&
            !/[\x00-\x1f\x7f]/u.test(value);
        const candidates = [...entries.values(), ...retained.values()].filter(e => {
            if (!e.owner || !e.signature || !e.placement?.observed || !Number.isSafeInteger(e.placement.order) ||
                e.placement.order <= 0 || !e.host || !e.row || e.row.parentElement !== e.host ||
                e.host.parentElement !== displayBody(e) || !painted(e.host) || !painted(e.row) ||
                ownerOf(e.host) !== e.owner || (e.fromDisk && !recording))
                return false;
            return !("frame" in e) || valid(e);
        });
        const counts = new Map();
        for (const e of candidates) {
            const key = keyOf(e);
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        const ordered = candidates.filter(e => counts.get(keyOf(e)) === 1)
            .sort((a, b) => precedes(a.host, b.host) ? -1 : precedes(b.host, a.host) ? 1 : 0);
        // A real provider response body can contain a structured sibling not
        // recognized by the Markdown mapper. Treat its geometry as an ordering
        // boundary too, without reading that unknown content. Only exact,
        // verified tool-only slots may be excluded.
        const toolOnlyBodies = new Set();
        for (const e of candidates) {
            for (const body of new Set([displayBody(e), e.body])) {
                if ([...body.childNodes].every(node => node === e.host || ("portal" in e && node === e.portal) ||
                    (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim())))
                    toolOnlyBodies.add(body);
            }
        }
        const proseCache = new Map();
        function wholeTurnProse(turn, user, owner) {
            if (proseCache.has(turn))
                return proseCache.get(turn);
            // Recognize the same additional genuine Markdown wrappers as the
            // first-party transcript as well as the exact activity prose anchors.
            const contentSelector = proseSelector + ',.markdown,[data-response-body] [class*="MarkdownRoot"]';
            const nodes = [...turn.querySelectorAll(contentSelector)].filter(node => !node.parentElement?.closest(contentSelector) &&
                !node.closest('[data-equinox-activity-ui],[data-mcp-app-portal-target],[class~="group/activity-header"],[role="status"],[role="progressbar"]') &&
                afterUser(node, user) && visibleProse(node) && Boolean(node.textContent?.trim()));
            const keys = JSON.parse(owner);
            const validNodes = nodes.length <= 120 && nodes.every(node => {
                const actual = ownerOf(node);
                if (!actual)
                    return false;
                const tuple = JSON.parse(actual);
                return tuple[0] === keys[0] && tuple[1] === keys[1] && tuple[3] === keys[3];
            });
            const boundaries = [...turn.querySelectorAll("[data-response-body]")].filter(body => afterUser(body, user) && visibleProse(body) && !toolOnlyBodies.has(body) &&
                !body.closest("[data-equinox-activity-ui],[data-mcp-app-portal-target]"));
            const result = validNodes && boundaries.length <= 120 ? { prose: nodes, boundaries } : null;
            proseCache.set(turn, result);
            return result;
        }
        const rows = [];
        const byteLength = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
        let remaining = 24 * 1024 - 2;
        const fields = ["stdout", "stderr", "result", "error"];
        const prefix = (value, length) => {
            // Do not split a pair in an output prefix.
            if (length > 0 && length < value.length && /[\uD800-\uDBFF]/u.test(value.charAt(length - 1)) && /[\uDC00-\uDFFF]/u.test(value.charAt(length)))
                length--;
            return value.slice(0, length);
        };
        // Prefer recent exact rows when a long conversation exceeds the budget.
        for (let index = ordered.length - 1; index >= 0 && rows.length < 24; index--) {
            const e = ordered[index], host = e.host, scope = host.closest("[data-content-search-turn-key]"), turn = host.closest("[data-turn-key]"), user = userOf(host);
            if (!scope || !turn || !user || !afterUser(host, user) || !safeId(e.id))
                continue;
            const position = e.placement;
            try {
                const owner = JSON.parse(e.owner);
                if (!Array.isArray(owner) || owner.length !== 4 || !owner.every(safeId) ||
                    owner[1] !== turn.getAttribute("data-turn-key") || owner[2] !== scope.getAttribute("data-content-search-turn-key") || owner[1] !== owner[3])
                    continue;
                const content = wholeTurnProse(turn, user, e.owner);
                if (!content)
                    continue;
                const { prose, boundaries } = content;
                // Require both the recorded semantic anchor and actual DOM side.
                // In particular, a disappeared former following anchor is not
                // proof that an interleaved call belongs at the end of the answer.
                let placement = null;
                const ownedProse = proseOf(scope, e.owner, user);
                if (position.after === null && [...prose, ...boundaries].every(node => precedes(host, node))) {
                    const next = position.before ? resolveProse(ownedProse, anchorKeys(position.before, position.beforeAliases)) : null;
                    if (!position.before || next && next === prose[0])
                        placement = "before";
                }
                else if (position.after !== null && !position.before && prose.length && [...prose, ...boundaries].every(node => precedes(node, host))) {
                    const prior = resolveProse(ownedProse, anchorKeys(position.after, position.afterAliases));
                    if (prior === prose.at(-1))
                        placement = "after";
                }
                if (!placement)
                    continue;
                const data = JSON.parse(e.signature);
                if (!/^[a-z][a-z0-9_]{0,159}$/u.test(data.operation) ||
                    !["running", "success", "complete", "failed", "cancelled", "background"].includes(data.state) ||
                    data.operation !== e.operation || data.state !== e.status ||
                    typeof data.command !== "string" || data.command.length > 4096 || (data.operation === "terminal_exec" && !data.command) ||
                    !fields.every(field => typeof data[field] === "string" && data[field].length <= 24000) ||
                    typeof data.truncated !== "boolean" ||
                    !(data.exit === null || Number.isSafeInteger(data.exit)) ||
                    !(data.duration === null || typeof data.duration === "number" && Number.isFinite(data.duration) && data.duration >= 0))
                    continue;
                const row = { id: e.id, turnId: owner[1], scopeId: owner[2],
                    state: data.state, operation: data.operation, command: data.command, stdout: "", stderr: "", result: "", error: "",
                    exit: data.exit, duration: data.duration, truncated: data.truncated, order: index + 1, placement };
                // The actual command is never shortened into a misleading copy. If
                // even metadata exceeds the budget this exact row stays provider-only.
                const base = byteLength({ ...row, truncated: true }) + 1;
                if (base > remaining)
                    continue;
                let available = Math.min(6000, remaining - base);
                for (const field of fields) {
                    const value = data[field];
                    let low = 0, high = Math.min(value.length, 2000);
                    // Count serialized bytes rather than JS characters: escapes and
                    // non-ASCII output still count toward the fixed IPC budget.
                    while (low < high) {
                        const middle = Math.ceil((low + high) / 2);
                        if (byteLength(prefix(value, middle)) - 2 <= available)
                            low = middle;
                        else
                            high = middle - 1;
                    }
                    row[field] = prefix(value, low);
                    available -= byteLength(row[field]) - 2;
                    if (row[field] !== value)
                        row.truncated = true;
                }
                const size = byteLength(row) + 1;
                if (size > remaining)
                    continue;
                remaining -= size;
                rows.unshift(row);
            }
            catch { /* invalid or ambiguous row stays in the genuine provider pane */ }
        }
        return sameRoute() ? rows : [];
    }
    function scan() {
        if (scheduled)
            cancelAnimationFrame(scheduled);
        scheduled = 0;
        if (disposed)
            return;
        if (!sameRoute()) {
            dispose();
            return;
        }
        let changed = false;
        observeProse();
        for (const e of entries.values()) {
            if (!valid(e)) {
                forget(e);
                changed = true;
            }
            else {
                if (!e.owner && e.signature)
                    e.owner = ownerOf(e.body, true);
                // A provider reconciliation may remove our presentation without
                // unmounting the verified original iframe. Restore that same row.
                if (e.host && e.row && !e.host.isConnected) {
                    displayBody(e).append(e.host);
                    e.body.setAttribute("data-equinox-native-run", "");
                    changed = true;
                }
            }
        }
        const mounted = Array.from(document.querySelectorAll(selector)).slice(-120);
        frames = Math.max(frames, mounted.length);
        for (const frame of mounted) {
            if (entries.has(frame))
                continue;
            const portal = frame.closest("[data-mcp-app-portal-target]"), body = portal?.parentElement;
            const id = body?.getAttribute("data-response-body");
            if (!body || !portal || !id || body.querySelectorAll(selector).length !== 1)
                continue;
            let origin;
            try {
                origin = new URL(frame.src).origin;
            }
            catch {
                continue;
            }
            if (!/^https:\/\/connector-id-[a-f0-9-]+\.web-sandbox\.oaiusercontent\.com$/u.test(origin) ||
                frame.closest("[data-mcp-app-origin-generated]")?.getAttribute("data-mcp-app-origin-generated") !== origin)
                continue;
            const e = { frame, body, portal, id, owner: ownerOf(body), src: frame.src, origin, nonce: crypto.randomUUID(), timers: [] };
            candidates = Math.min(10000, candidates + 1);
            entries.set(frame, e);
            capturePlacement(e);
            showLoading(e);
            request(e);
            for (const delay of [300, 1200, 4000, 9000, 16000])
                e.timers.push(window.setTimeout(() => request(e), delay));
        }
        keepLiveDisclosure();
        if (changed || retained.size || entries.size) {
            reconcileRetained();
            reconcileGroups();
        }
    }
    function schedule() { if (!disposed && !scheduled)
        scheduled = requestAnimationFrame(scan); }
    const observer = new MutationObserver(records => {
        // A frame/portal insertion or its identifying attributes can change
        // geometry immediately. Handle that mutation batch before paint;
        // ordinary text/activity updates keep the coalesced frame path.
        const relevant = records.filter(r => !(r.target instanceof Element) || !r.target.closest("[data-equinox-activity-ui]"));
        const frameChanged = relevant.some(r => {
            if (r.type === "attributes")
                return ["src", "data-response-body", "data-mcp-app-portal-target", "data-mcp-app-origin-generated"].includes(r.attributeName ?? "") &&
                    r.target instanceof Element && (r.target.matches("iframe") || Boolean(r.target.querySelector("iframe")));
            return [...r.addedNodes, ...r.removedNodes].some(n => n instanceof Element && !n.hasAttribute("data-equinox-activity-ui") &&
                (n.matches("iframe") || Boolean(n.querySelector("iframe"))));
        });
        if (frameChanged)
            scan();
        else if (relevant.length)
            schedule();
    });
    function onLoad(event) { if (event.target instanceof HTMLIFrameElement) {
        const e = entries.get(event.target);
        if (e)
            request(e);
        else
            scan();
    } }
    function dispose() {
        if (disposed)
            return;
        disposed = true;
        observer.disconnect();
        if (scheduled)
            cancelAnimationFrame(scheduled);
        document.removeEventListener("click", onDisclosureClick, true);
        window.removeEventListener("message", onMessage);
        window.removeEventListener("load", onLoad, true);
        for (const e of entries.values())
            forget(e, false);
        for (const e of retained.values())
            detach(e);
        retained.clear();
        pending.clear();
        lastProse.clear();
        seenProse.clear();
        manualDisclosures.clear();
        completedProcesses.clear();
    }
    world.__equinoxRunTimeline = { generation, dispose, restore, updateProcessStatus, project, discardPending(clearRestored = false) {
            pending.clear();
            if (clearRestored) {
                for (const [key, e] of retained)
                    if (e.fromDisk) {
                        detach(e);
                        retained.delete(key);
                    }
                reconcileGroups();
            }
        }, take(expectedPath) {
            if (disposed || !sameRoute() || normalizePath(expectedPath) !== normalizePath(location.pathname))
                return null;
            const items = [...pending.entries()].slice(0, 32);
            for (const [key] of items)
                pending.delete(key);
            return JSON.stringify({ pathname: normalizePath(location.pathname), items: items.map(([, item]) => item), recording,
                observed: accepted, owned: [...entries.values()].filter(e => e.owner && e.signature).length,
                retained: retained.size });
        }, refresh(pathname, nextLanguage, nextGeneration, nextRecording) {
            if (disposed || !sameRoute() || normalizePath(location.pathname) !== normalizePath(pathname))
                return false;
            this.generation = nextGeneration;
            recording = nextRecording;
            if (!recording)
                pending.clear();
            if (language !== nextLanguage) {
                language = nextLanguage;
                for (const e of entries.values()) {
                    localizeRow(e);
                    if (e.loading)
                        e.loading.textContent = tr("Loading tool…", "Araç yükleniyor…");
                }
                for (const e of retained.values())
                    localizeRow(e);
                reconcileGroups();
            }
            schedule();
            return true;
        }, inspect: () => ({ frames, candidates, requests, replies, accepted }) };
    document.addEventListener("click", onDisclosureClick, true);
    window.addEventListener("message", onMessage);
    window.addEventListener("load", onLoad, true);
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["src", "data-response-body", "data-mcp-app-portal-target", "data-mcp-app-origin-generated", "data-spacing", "data-turn-key", "data-content-search-turn-key", "data-chatgpt-conversation-selection-target", "data-chatgpt-search-message-ids", "data-chatgpt-search-unit-key", "data-equinox-progress-id", "data-equinox-public-message-id", "data-equinox-stream-position", "data-markdown-text-style", "data-talvt-turn-state", "aria-expanded", "aria-hidden", "hidden", "data-state"] });
    scan();
}
