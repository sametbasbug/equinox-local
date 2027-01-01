import { randomUUID } from "node:crypto";
import { readNativeModelSelection } from "./native-worker-model.js";
const WORLD = 1003;
const WAIT_MS = 2500;
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
function unavailable(status, reason) {
    return { status, route: null, token: null, title: "ChatGPT", working: false, canSend: false, canStop: false, messages: [], conversations: [], reason };
}
function canonicalRoute(value) {
    try {
        const url = new URL(value);
        if (url.origin !== "https://chatgpt.com" || url.username || url.password || url.search || url.hash)
            return null;
        return url.pathname === "/" ? url.origin + "/" :
            (/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(url.pathname) ||
                /^\/g\/g-p-[a-f0-9]{32}(?:-[a-z0-9][a-z0-9-]{0,126})?\/project\/?$/u.test(url.pathname)) ?
                url.origin + url.pathname.replace(/\/$/u, "") : null;
    }
    catch {
        return null;
    }
}
function projectHomeIdentity(value) {
    return /^https:\/\/chatgpt\.com\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.exec(value)?.[1] ?? null;
}
function projectChatIdentity(value) {
    const match = /^https:\/\/chatgpt\.com\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/c\/([A-Za-z0-9_-]{8,160})$/u.exec(value);
    return match ? { project: match[1], chat: match[2] } : null;
}
// A fixed isolated-world function; the caller supplies only an opaque
// document nonce, a previously observed identity, and validated action data.
// No API requests, credentials, page framework state, raw HTML or remote IPC.
function providerOperation(input) {
    const base = (status, reason, route = null) => ({ status, route, identity: null, lastUser: null, title: "ChatGPT", working: false, canSend: false, canStop: false, messages: [], conversations: [], reason });
    const routeOf = (value) => {
        try {
            const u = new URL(value);
            if (u.origin !== "https://chatgpt.com" || u.username || u.password || u.hash || u.search)
                return null;
            if (u.pathname === "/")
                return u.origin + "/";
            return /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
        }
        catch {
            return null;
        }
    };
    const projectRouteOf = (value) => {
        try {
            const u = new URL(value);
            if (u.origin !== "https://chatgpt.com" || u.username || u.password || u.hash || u.search)
                return null;
            return /^\/g\/g-p-[a-f0-9]{32}(?:-[a-z0-9][a-z0-9-]{0,126})?\/project\/?$/u.test(u.pathname) ? u.origin + u.pathname.replace(/\/$/u, "") : null;
        }
        catch {
            return null;
        }
    };
    const navigationRouteOf = (value) => routeOf(value) ?? projectRouteOf(value);
    const projectIdOf = (value) => /^\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/(?:project|c\/)/u.exec(new URL(value).pathname)?.[1] ?? null;
    const idOf = (value) => {
        const id = value?.trim() ?? "";
        return /^[A-Za-z0-9_:-]{1,200}$/u.test(id) ? id : null;
    };
    const visible = (node) => {
        if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        const rect = node.getBoundingClientRect(), style = getComputedStyle(node);
        if (style.display === "contents" && style.visibility === "visible") {
            let budget = 128;
            const descendant = (container, depth) => {
                if (depth > 4)
                    return false;
                for (const child of container.children) {
                    if (--budget < 0)
                        return false;
                    if (child.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
                        continue;
                    const childStyle = getComputedStyle(child);
                    if (childStyle.visibility !== "visible" || childStyle.display === "none")
                        continue;
                    const bounds = child.getBoundingClientRect();
                    if (bounds.width > 0 && bounds.height > 0)
                        return true;
                    if (childStyle.display === "contents" && descendant(child, depth + 1))
                        return true;
                }
                return false;
            };
            return descendant(node, 0);
        }
        return rect.width > 0 && rect.height > 0 && style.visibility === "visible" && style.display !== "none";
    };
    const all = (root, selector) => Array.from(root.querySelectorAll(selector));
    const shown = (root, selector) => all(root, selector).filter(visible);
    const label = (button) => (button.getAttribute("aria-label") ||
        (button.getAttribute("aria-labelledby") || "").split(/\s+/u).filter(Boolean).map(id => document.getElementById(id)?.textContent || "").join(" ") ||
        button.getAttribute("title") || button.textContent || "").trim();
    const enabled = (button) => !button.disabled && button.getAttribute("aria-disabled") !== "true";
    const textOf = (node) => (node.innerText || "").replace(/\r\n?/gu, "\n");
    const exactText = (node) => textOf(node);
    const stopLabel = /^(?:Stop|Durdur|Stop generating|Stop streaming|Stop response|Yanıtı durdur|Oluşturmayı durdur)$/iu;
    const sendSelector = 'button[data-testid="send-button"][type="submit"],button#composer-submit-button[type="submit"]:not([data-testid="stop-button"])';
    const sendLabel = /^(?:Send|Send prompt|Send message|Gönder|İlet|Mesajı gönder)$/iu;
    const voiceLabel = /^(?:Voice mode|Start voice mode|Start voice|Use voice mode|Sesli mod|Sesli modu başlat|Sesli sohbeti başlat)$/iu;
    const attachmentSelector = 'span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"],[data-testid*="attachment-chip"],[class*="resource-card"]';
    const activitySpacing = '[data-spacing="activity"]';
    const portalMarker = '[data-mcp-app-portal-target]';
    const strictActivityIsland = '[class~="group/activity-header"],.eq-run-host,[data-equinox-run-loading],[data-equinox-activity-ui],[data-equinox-native-run]';
    const hardActivityIsland = portalMarker + ',' + strictActivityIsland;
    const activityIsland = activitySpacing + ',' + hardActivityIsland;
    const nonLayoutUnsupported = strictActivityIsland + ',[data-testid*="attachment"],[class*="resource-card"],button[aria-haspopup="dialog"] > img';
    const genericActivityLayout = activitySpacing + ',' + portalMarker;
    const unsupportedTurn = genericActivityLayout + ',' + nonLayoutUnsupported;
    // Genuine controls are not hidden accessibility/clipboard helpers.
    // Narrow bounded CSS checks apply only to the small set of controls; the
    // rich transcript parser does not perform per-text Range/layout scans.
    const controlShown = (element) => {
        if (!visible(element))
            return false;
        const rect = element.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2)
            return false;
        for (let node = element, depth = 0; node && depth < 12; node = node.parentElement, depth++) {
            const style = getComputedStyle(node);
            if (style.visibility !== "visible" || style.display === "none" || style.opacity === "0" ||
                style.clip !== "auto" || /^(?:inset\(50%|circle\(0(?:px|%|\s|\)))/u.test(style.clipPath))
                return false;
        }
        return true;
    };
    const semanticControlShown = (element, strong = false) => {
        if (!visible(element))
            return false;
        for (let node = element, depth = 0; node && depth < 12; node = node.parentElement, depth++) {
            const style = getComputedStyle(node);
            if (style.visibility !== "visible" || style.display === "none" || (!strong && style.opacity === "0"))
                return false;
        }
        // Semantic modal/approval detection must not require its own physical
        // hit-test rectangle; display:contents/animated wrappers can be active.
        return true;
    };
    // Ownership and rendered widget content are separate. Hidden CSS
    // helpers must not make an otherwise exact semantic bubble opaque, while
    // a display:contents/zero-box widget with a rendered child is not hidden.
    // ARIA alone is not proof of visual concealment. Bound both walks; an
    // unbounded or uncertain widget is conservatively treated as rendered.
    let paintedIslandMemo = new WeakMap(), paintedUnsupportedMemo = new WeakMap();
    const paintedIsland = (element) => {
        const cached = paintedIslandMemo.get(element);
        if (cached !== undefined)
            return cached;
        const remember = (result) => { paintedIslandMemo.set(element, result); return result; };
        const concealed = (candidate) => {
            if (!candidate.isConnected)
                return true;
            let node = candidate, depth = 0;
            while (node && depth++ < 24) {
                const style = getComputedStyle(node);
                if (style.display === "none" || style.opacity === "0" ||
                    ((style.position === "absolute" || style.position === "fixed") && /^rect\(0(?:px)?,\s*0(?:px)?,\s*0(?:px)?,\s*0(?:px)?\)$/u.test(style.clip)) ||
                    /^(?:inset\(50%|circle\(0(?:px|%|\s|\)))/u.test(style.clipPath))
                    return true;
                node = node.parentElement;
            }
            return false;
        };
        // A zero-box or display:contents node can paint direct text with no
        // Element child (including overflow). Geometry alone does not prove
        // its concealed state. Treat bounded nonempty direct text as painted.
        const painted = (candidate) => {
            if (concealed(candidate))
                return false;
            const style = getComputedStyle(candidate), rect = candidate.getBoundingClientRect();
            if (style.visibility !== "visible")
                return false;
            return rect.width > 0 && rect.height > 0 || candidate.childNodes.length > 128 ||
                Array.from(candidate.childNodes).some(node => node.nodeType === Node.TEXT_NODE && Boolean(node.nodeValue?.trim()));
        };
        if (concealed(element))
            return remember(false);
        if (painted(element))
            return remember(true);
        const descendants = element.querySelectorAll("*");
        return remember(descendants.length > 64 || Array.from(descendants).some(painted));
    };
    const paintedUnsupported = (root) => {
        const cached = paintedUnsupportedMemo.get(root);
        if (cached !== undefined)
            return cached;
        const descendants = root.querySelectorAll(unsupportedTurn), result = descendants.length > 128 || Array.from(descendants).some(paintedIsland);
        paintedUnsupportedMemo.set(root, result);
        return result;
    };
    const boundedShown = (root, selector, limit) => {
        const nodes = root.querySelectorAll(selector);
        return nodes.length > limit ? null : Array.from(nodes).filter(visible);
    };
    const stopButtons = (form) => {
        const found = boundedShown(form, "button", 128);
        if (!found)
            return null;
        const buttons = found;
        const explicit = buttons.filter(button => semanticControlShown(button, true) && (button.matches('button[data-testid="stop-button"],button[data-testid="stop-generating-button"]') || stopLabel.test(label(button))));
        if (explicit.length)
            return explicit;
        // A visual square fallback applies only to an otherwise unlabeled
        // primary provider action. A known Voice/Send action cannot be Stop.
        return buttons.filter(button => {
            if (!controlShown(button) || !button.matches('[data-composer-body] button.bg-composer-primary') ||
                button.matches(sendSelector) || sendLabel.test(label(button)) || voiceLabel.test(label(button)) ||
                button.hasAttribute("aria-haspopup") || label(button))
                return false;
            const path = button.querySelector('svg[viewBox="0 0 20 20"] path');
            if (!path)
                return false;
            try {
                const r = path.getBBox();
                return r.x >= 4 && r.x <= 5.5 && r.y >= 4 && r.y <= 5.5 && r.width >= 10 && r.width <= 12 && r.height >= 10 && r.height <= 12 && Math.abs(r.width - r.height) <= 1;
            }
            catch {
                return false;
            }
        });
    };
    const modalReason = () => {
        const popup = boundedShown(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[data-homepage-takeover]:not([data-homepage-takeover="false"]),[data-composer-expanded]:not([data-composer-expanded="false"])', 128);
        return !popup ? "provider-popup-bounded" : popup.some(node => semanticControlShown(node, true)) ? "provider-popup" : null;
    };
    const outsideEditor = (form, composer) => {
        const editors = boundedShown(document, '[contenteditable="true"],textarea', 64);
        return !editors || editors.some(element => element !== composer && !composer.contains(element) && !form.contains(element) && semanticControlShown(element));
    };
    const approvalLabel = /^(?:Approve|Approve action|Allow|Allow once|Always allow|Deny|Reject|Confirm|Authorize|Onayla|Onayla ve devam et|İzin ver|Bir kez izin ver|Her zaman izin ver|Reddet|Yetkilendir)$/iu;
    const approvalReason = (turn, eligible) => {
        if (!turn)
            return null;
        const scoped = (selector) => {
            if (!eligible)
                return boundedShown(turn, selector, 128);
            const nodes = turn.querySelectorAll(selector);
            if (nodes.length > 4096)
                return null;
            const unowned = Array.from(nodes).filter(eligible);
            return unowned.length > 256 ? null : unowned.filter(visible);
        };
        const buttons = scoped('button,[role="button"],[role="menuitem"]');
        if (!buttons)
            return "provider-control-bounded";
        if (buttons.some(button => semanticControlShown(button, true) && approvalLabel.test(label(button))))
            return "provider-approval-button";
        const candidates = scoped('iframe,input:not([type="hidden"]),select,textarea,[role="dialog"],[role="alertdialog"],[data-testid*="approval"]');
        if (!candidates)
            return "provider-control-bounded";
        const controls = candidates.filter(node => !node.closest(".eq-run-host") && semanticControlShown(node, node.matches('[data-testid*="approval"],[role="dialog"],[role="alertdialog"]')));
        if (controls.some(node => node.tagName === "IFRAME"))
            return "provider-iframe";
        return controls.length ? "provider-input-control" : null;
    };
    // Some documents mount the MCP portal target on a shared layout
    // ancestor, not on the actual per-invocation resource. An outer spacing
    // or portal marker is a layout boundary only when a positive, exact
    // modern turn and its canonical (or already admitted) transcript own
    // the projected node. A real portal INSIDE the turn remains an island.
    const externalActivityLayout = (scope, route, node, turn, layout) => {
        if (!layout.matches(genericActivityLayout) || layout.matches(nonLayoutUnsupported) ||
            layout === turn || turn.contains(layout) || !layout.contains(turn) || !turn.contains(node) ||
            node.closest('[data-turn-key]')?.getAttribute("data-turn-key") !== turn.getAttribute("data-turn-key") ||
            !(scope instanceof Element) || !scope.contains(turn))
            return false;
        const canonical = /\/c\/([A-Za-z0-9_-]{8,160})$/u.exec(route)?.[1];
        const selected = scope.getAttribute("data-chatgpt-conversation-selection-target");
        const bound = world.__equinoxAssistantAliasAdmission;
        if (!canonical || !selected || selected !== canonical &&
            !(selected.startsWith("local-chatgpt:") && bound?.document === docNonce && bound.route === route && bound.alias === selected))
            return false;
        if (node.closest('[data-chatgpt-conversation-selection-target]')?.getAttribute("data-chatgpt-conversation-selection-target") !== selected ||
            turn.closest('[data-chatgpt-conversation-selection-target]')?.getAttribute("data-chatgpt-conversation-selection-target") !== selected)
            return false;
        return true;
    };
    // Exempting the containing layout must not hide an actual unowned
    // invocation, popup, approval or input sharing that layout. Scan its
    // complete bounded outer scope, not just the selected message.
    const outerLayoutApproval = (scope, form, sidebar) => {
        const route = routeOf(location.href);
        const turns = boundedShown(scope, '[data-turn-key]', 128);
        if (!turns || !route)
            return "provider-layout-bounded";
        const modern = turns.filter(node => !turns.some(other => other !== node && other.contains(node)));
        if (turns.some(node => {
            const owner = modern.find(turn => turn.contains(node));
            return !owner || !idOf(owner.getAttribute("data-turn-key")) || owner.getAttribute("data-turn-key") !== node.getAttribute("data-turn-key");
        }))
            return "provider-layout-bounded";
        const layouts = new Set(), structural = new Set();
        for (const turn of modern) {
            let marker = turn.parentElement?.closest(activityIsland), outer, depth = 0;
            while (marker) {
                if (++depth > 16)
                    return "provider-layout-bounded";
                if (!externalActivityLayout(scope, route, turn, turn, marker))
                    return "provider-unowned-activity";
                structural.add(marker);
                outer = marker;
                marker = marker.parentElement?.closest(activityIsland);
            }
            if (outer)
                layouts.add(outer);
            if (layouts.size > 16 || structural.size > 128)
                return "provider-layout-bounded";
        }
        const unowned = (node) => !form.contains(node) && !sidebar.contains(node) && !modern.some(turn => turn.contains(node));
        // A separately mounted unowned approval outside the containing portal
        // is still a gate. Do not let the layout exemption hide it.
        if (layouts.size) {
            const globalApproval = approvalReason(document.documentElement, unowned);
            if (globalApproval)
                return globalApproval;
        }
        else if (modern.length) {
            const buttons = document.querySelectorAll('button,[role="button"],[role="menuitem"]');
            if (buttons.length > 4096)
                return "provider-control-bounded";
            if (Array.from(buttons).some(node => unowned(node) && semanticControlShown(node, true) && approvalLabel.test(label(node))))
                return "provider-approval-button";
        }
        for (const layout of layouts) {
            const islands = layout.querySelectorAll(hardActivityIsland);
            if (islands.length > 128)
                return "provider-layout-bounded";
            if (Array.from(islands).some(node => !structural.has(node) && unowned(node) && paintedIsland(node)))
                return "provider-unowned-activity";
        }
        return null;
    };
    const transcriptOwner = (route) => {
        const conversationId = /\/c\/([A-Za-z0-9_-]{8,160})$/u.exec(route)?.[1] ?? null;
        const roots = boundedShown(document, '[data-chatgpt-conversation-selection-target]', 32);
        if (!roots)
            return { scope: null, reason: "transcript-owner-bounded" };
        if (conversationId && roots.length) {
            const exact = roots.filter(node => node.getAttribute("data-chatgpt-conversation-selection-target") === conversationId);
            const outer = exact.filter(node => !exact.some(other => other !== node && other.contains(node)));
            if (outer.length === 1) {
                if (world.__equinoxAssistantAliasAdmission && !world.__equinoxAssistantAliasAdmission.route)
                    delete world.__equinoxAssistantAliasAdmission;
                return { scope: outer[0] };
            }
            if (outer.length)
                return { scope: null, reason: "transcript-owner-ambiguous" };
            // After our one admitted home send, the provider can retain an exact
            // local-chatgpt UUID in the same document while assigning its new
            // canonical route. Bind only the sole transcript, matching user/turn
            // and selection identity, and exact just-inserted prompt. No arbitrary
            // alias admission after manual navigation, reload or provider actions.
            const admission = world.__equinoxAssistantAliasAdmission;
            const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;
            const candidate = roots.length === 1 && document.querySelectorAll('[data-chatgpt-conversation-selection-target]').length === 1 ? roots[0] : null;
            const alias = candidate?.getAttribute("data-chatgpt-conversation-selection-target");
            if (candidate && alias?.startsWith("local-chatgpt:") && uuid.test(alias.slice(14)) && uuid.test(conversationId)) {
                const boundAlias = admission?.document === docNonce && admission.route === route && admission.alias === alias;
                const nav = performance.getEntriesByType("navigation");
                const freshExactDocument = nav.length === 1 && routeOf(nav[0].name) === route;
                const admittedSend = admission?.document === docNonce && !admission.route && Date.now() < admission.expiresAt && (!admission.alias || admission.alias === alias) && (!admission.projectId || projectIdOf(route) === admission.projectId);
                if (boundAlias || (freshExactDocument || admittedSend) && !admission?.route) {
                    const turns = boundedShown(candidate, '[data-turn-key]', 128);
                    const parents = turns?.filter(node => !turns.some(other => other !== node && other.contains(node))) ?? [];
                    let matchedPrompt = false, valid = parents.length > 0;
                    for (const turn of parents) {
                        const key = turn.getAttribute("data-turn-key");
                        const users = boundedShown(turn, '[data-chatgpt-search-unit-key$=":user"]', 8);
                        const outerUsers = users?.filter(node => !users.some(other => node !== other && other.contains(node))) ?? [];
                        const user = outerUsers.length === 1 ? outerUsers[0] : null;
                        const userId = user?.getAttribute("data-chatgpt-search-message-ids");
                        const selections = boundedShown(turn, '[data-chatgpt-selection-conversation-id]', 128);
                        if (!key || !uuid.test(key) || key !== userId || !turns?.filter(node => turn.contains(node)).every(node => node.getAttribute("data-turn-key") === key) ||
                            !selections?.length || !selections.every(node => node.getAttribute("data-chatgpt-selection-conversation-id") === alias)) {
                            valid = false;
                            break;
                        }
                        if (admittedSend && user) {
                            const bubbles = boundedShown(user, '.bg-user-message.text-user-message,[data-user-message-bubble]', 8);
                            const bodies = bubbles?.filter(node => !bubbles.some(other => other !== node && other.contains(node))) ?? [];
                            if (bodies.length === 1 && typeof admission.expectedText === "string") {
                                const rendered = exactText(bodies[0]);
                                // Only the actual tool label attested at the one send click
                                // may explain this exact provider-rendered message prefix.
                                // No inferred label, arbitrary prefix removal or whitespace normalization.
                                if (rendered === admission.expectedText || admission.expectedToolLabel &&
                                    rendered === admission.expectedToolLabel + "\n " + admission.expectedText)
                                    matchedPrompt = true;
                            }
                        }
                    }
                    // The full-navigation PerformanceNavigationTiming entry proves
                    // this document originally loaded the exact canonical route.
                    // For a same-document home send, exact new user/selection evidence
                    // and the one admitted prompt are additionally mandatory.
                    if (valid && (boundAlias || freshExactDocument || parents.length === 1 && matchedPrompt)) {
                        if (!boundAlias)
                            world.__equinoxAssistantAliasAdmission = { document: docNonce, expiresAt: 0, alias, route };
                        return { scope: candidate };
                    }
                }
            }
            if (admission && !admission.route && Date.now() >= admission.expiresAt)
                delete world.__equinoxAssistantAliasAdmission;
            return { scope: null, reason: "transcript-owner-ambiguous" };
        }
        if (conversationId) {
            const turns = boundedShown(document, '[data-turn-key]', 128);
            if (!turns)
                return { scope: null, reason: "transcript-owner-bounded" };
            if (turns.length) {
                const scrollers = boundedShown(document, '.thread-scroll-container', 16);
                const containers = scrollers?.filter(node => turns.some(turn => node.contains(turn))) ?? [];
                const complete = containers.filter(node => turns.every(turn => node.contains(turn)));
                if (complete.length === 1)
                    return { scope: complete[0] };
                const mains = boundedShown(document, '[data-app-shell-main-surface],main,[role="main"]', 16);
                const matching = mains?.filter(node => turns.every(turn => node.contains(turn))) ?? [];
                const outer = matching.filter(node => !matching.some(other => other !== node && other.contains(node)));
                if (containers.length <= 1 && outer.length === 1)
                    return { scope: outer[0] };
                return { scope: null, reason: "transcript-owner-unmarked" };
            }
        }
        return { scope: document };
    };
    const authorSelector = (role) => '[data-chatgpt-search-unit-key$=":' + role + '"],[data-content-search-unit-key$=":' + role + '"],[data-message-author-role="' + role + '"],section[data-turn="' + role + '"][data-testid],[data-conversation-role="' + role + '"][data-chatgpt-selection-message-id]';
    const currentTurnOwner = (scope = document) => {
        const modern = boundedShown(scope, '[data-turn-key]', 128);
        if (!modern)
            return undefined;
        const parents = modern.filter(node => !modern.some(other => other !== node && other.contains(node)));
        return parents.at(-1) ?? shown(scope, '[data-message-author-role="assistant"]').at(-1);
    };
    const currentPairApproval = (scope) => {
        const modern = boundedShown(scope, '[data-turn-key]', 128);
        if (!modern)
            return "provider-control-bounded";
        const parents = modern.filter(node => !modern.some(other => other !== node && other.contains(node)));
        const latest = parents.at(-1) ?? currentTurnOwner(scope);
        const approval = approvalReason(latest);
        if (approval)
            return approval;
        const previous = parents.at(-2);
        if (!latest || !previous)
            return null;
        const userSelector = authorSelector("user") + ',.bg-user-message.text-user-message,[data-user-message-bubble]';
        const assistantSelector = authorSelector("assistant") + ', [data-markdown-text-style="assistant-message"]';
        const owns = (wrapper, selector) => wrapper.matches(selector) || Boolean(wrapper.querySelector(selector));
        // A directly preceding explicit user-only wrapper is part of the latest
        // split display pair for conservative approval detection, not a new
        // owner of the assistant's tool/activity data.
        if (!owns(latest, userSelector) && owns(latest, assistantSelector) && owns(previous, userSelector) && !owns(previous, assistantSelector))
            return approvalReason(previous);
        return null;
    };
    const projectBlocks = (root, allowOpaqueCode = false, working = false) => {
        let visited = 0, reason, total = 0, providerControls = false;
        const blocks = [], evidence = [], omissions = [];
        const fail = (code) => { reason ??= code; };
        const norm = (value) => value.replace(/\s+/gu, "");
        const inlineTags = new Set(["SPAN", "STRONG", "B", "EM", "I", "CODE", "KBD", "DEL", "S", "SUB", "SUP", "MARK", "BR", "A"]);
        const wrappers = new Set(["DIV", "SECTION", "ARTICLE", "HEADER", "MAIN", "P"]);
        const benignRoles = new Set(["", "presentation", "none", "group", "article", "region", "paragraph"]);
        const copyButton = (element) => element.tagName === "BUTTON" &&
            /^(?:Copy code|Kodu kopyala|Copy table|Tabloyu kopyala|Copy|Kopyala)$/iu.test(label(element)) &&
            Boolean(element.closest('pre,[data-code-block="true"],[data-d-table-viewport],[data-d-component="table"],table,[role="table"]'));
        // Expand is a presentation-only control on the actual code component.
        // Exact native button labels and ownership are mandatory; an identically
        // named button in ordinary prose, a literal, or an arbitrary widget is not
        // silently exempted from interactive-content checks.
        const expandCodeButton = (element) => element.tagName === "BUTTON" &&
            /^(?:Expand|Expand code|Expand code block|Genişlet|Kodu genişlet|Kod bloğunu genişlet)$/iu.test(label(element)) &&
            Boolean(element.closest('[data-code-block="true"]')) && !element.closest("pre,code") &&
            element.getAttribute("type") !== "submit" && !element.closest("form") && !element.querySelector('a[href],input,iframe,[role="button"]');
        const interactive = (element) => element.matches('img,video,audio,iframe,canvas,math,details,input,select,textarea,[role="img"],[contenteditable="true"],[role="dialog"],[role="alertdialog"]') ||
            (element.matches('button,[role="button"],[role="menuitem"]') && !copyButton(element) && !expandCodeButton(element));
        const interactiveNodes = boundedShown(root, 'img,video,audio,iframe,canvas,math,details,input,select,textarea,[role="img"],[contenteditable="true"],button,[role="button"],[role="dialog"],[role="alertdialog"],[role="menuitem"]', 128);
        const nonInteractive = Boolean(interactiveNodes && !interactiveNodes.some(node => interactive(node) && paintedIsland(node)));
        const within = (depth) => { if (++visited > 3000 || depth > 32) {
            fail("projection-bounded");
            return false;
        } return true; };
        const visibleMemo = new WeakMap(), literalMemo = new WeakMap();
        const domShown = (element, literal = false) => {
            const memo = literal ? literalMemo : visibleMemo;
            const cached = memo.get(element);
            if (cached !== undefined)
                return cached;
            if (!element.isConnected || element.closest('[hidden],[inert],[aria-hidden="true"],.sr-only')) {
                memo.set(element, false);
                return false;
            }
            const style = getComputedStyle(element);
            if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0" || style.clip !== "auto" || style.clipPath !== "none") {
                memo.set(element, false);
                return false;
            }
            const result = literal || element.tagName === "BR" || visible(element) || style.display === "contents";
            memo.set(element, result);
            return result;
        };
        // For a textual fallback, independently prove that the full rendered
        // text came from nodes with real visible text ranges, not CSS-opaque,
        // clipped, offscreen accessibility-only or concealed provider content.
        const provePlain = () => {
            const nodes = Array.from(root.querySelectorAll("*"));
            if (nodes.length > 2000)
                return false;
            let concealed = false;
            for (const node of nodes) {
                const text = node.textContent || "";
                if (!text.trim())
                    continue;
                if (!domShown(node) || node.matches('[aria-hidden="true"],[inert],[hidden],.sr-only')) {
                    concealed = true;
                    break;
                }
            }
            // No per-text Range/selection/layout probes. A known visible prose
            // root must have no nonempty concealed descendants, and literal DOM
            // text must agree with the complete visible-text stream.
            return !concealed && norm(root.textContent || "") === norm(textOf(root));
        };
        const inline = (node, depth, mode = "plain", literal = false) => {
            if (!within(depth))
                return [];
            if (node.nodeType === Node.TEXT_NODE)
                return [{ text: node.nodeValue || "", format: mode }];
            if (!(node instanceof Element) || !domShown(node, literal))
                return [];
            if (node.tagName === "BR")
                return [{ text: "\n", format: mode }];
            if (node.tagName === "A") {
                if (literal) {
                    fail("code-content");
                    return [];
                }
                // No remote URL or navigation delegated: preserve the exact rendered
                // anchor label and let the genuine provider pane own its actions.
                providerControls = true;
                mode = "link";
            }
            else if (!literal) {
                if (["B", "STRONG"].includes(node.tagName))
                    mode = "strong";
                else if (["I", "EM"].includes(node.tagName))
                    mode = "emphasis";
                else if (["CODE", "KBD"].includes(node.tagName))
                    mode = "code";
            }
            if (copyButton(node)) {
                providerControls = true;
                return [];
            }
            if (interactive(node)) {
                fail("interactive-content");
                return [];
            }
            if (!inlineTags.has(node.tagName) && !wrappers.has(node.tagName) && !["LI", "UL", "OL"].includes(node.tagName)) {
                fail(literal ? "code-content" : "inline-shape");
                return [];
            }
            if (!benignRoles.has(node.getAttribute("role") || "") && node.tagName !== "A") {
                fail("inline-role");
                return [];
            }
            const out = Array.from(node.childNodes).flatMap(child => inline(child, depth + 1, mode, literal));
            if (!literal && ["P", "LI", "UL", "OL", "DIV"].includes(node.tagName))
                out.push({ text: "\n", format: mode });
            return out;
        };
        const compact = (runs) => {
            const out = [];
            for (const run of runs) {
                if (!run.text)
                    continue;
                if (out.at(-1)?.format === run.format)
                    out.at(-1).text += run.text;
                else
                    out.push({ ...run });
            }
            if (out.length) {
                out[0].text = out[0].text.trimStart();
                out.at(-1).text = out.at(-1).text.trimEnd();
            }
            return out.filter(run => run.text);
        };
        const add = (block, observed) => {
            const size = block.text?.length ?? block.items?.reduce((n, item) => n + item.length, 0) ?? block.rows?.reduce((n, row) => n + row.reduce((m, cell) => m + cell.length, 0), 0) ?? 0;
            total += size;
            if (total > 12000 || blocks.length >= 160) {
                fail("projection-bounded");
                return;
            }
            if (size > 0) {
                blocks.push(block);
                evidence.push(observed ?? block.text ?? block.items?.join("\n") ?? block.rows?.map(row => row.join("\t")).join("\n") ?? "");
            }
        };
        const contentOf = (node, depth) => compact(Array.from(node.childNodes).flatMap(child => inline(child, depth + 1)));
        const inlineBlock = (kind, runs, level) => {
            const clean = compact(runs), text = clean.map(run => run.text).join("");
            if (!text.trim())
                return;
            const styled = clean.some(run => run.format !== "plain");
            add({ kind, text, ...(level ? { level } : {}), ...(styled ? { runs: clean } : {}) });
        };
        const isTable = (element) => element.matches('table,[role="table"]');
        const isTableWrapper = (element) => element.matches('[data-d-table-viewport],[data-d-component="table"],[class*="TableFrame-"],[class*="TableViewport-"]');
        const table = (node, depth) => {
            const allTables = [...(isTable(node) ? [node] : []), ...shown(node, 'table,[role="table"]')];
            const candidates = allTables.filter(candidate => !allTables.some(other => other !== candidate && other.contains(candidate)));
            const tableRoot = candidates.length === 1 ? candidates[0] : null;
            if (!tableRoot) {
                fail("table-shape");
                return;
            }
            const rows = shown(tableRoot, 'tr,[role="row"]').filter(row => row.closest('table,[role="table"]') === tableRoot);
            if (!rows.length || rows.length > 80) {
                fail("table-shape");
                return;
            }
            const matrix = rows.map(row => {
                const cells = shown(row, 'th,td,[role="cell"],[role="columnheader"],[role="rowheader"]').filter(cell => cell.closest('tr,[role="row"]') === row);
                return cells.map(cell => {
                    const native = cell;
                    if ((cell.matches('th,td') && (native.colSpan !== 1 || native.rowSpan !== 1)) ||
                        Number(cell.getAttribute("aria-colspan") || 1) !== 1 || Number(cell.getAttribute("aria-rowspan") || 1) !== 1) {
                        fail("table-span");
                        return "";
                    }
                    const text = contentOf(cell, depth + 1).map(run => run.text).join("");
                    if (norm(text) !== norm(textOf(cell)))
                        fail("table-content");
                    return text;
                });
            });
            const width = matrix[0]?.length ?? 0;
            if (!width || width > 12 || matrix.some(row => row.length !== width) ||
                (tableRoot.hasAttribute("aria-rowcount") && Number(tableRoot.getAttribute("aria-rowcount")) !== rows.length) ||
                (tableRoot.hasAttribute("aria-colcount") && Number(tableRoot.getAttribute("aria-colcount")) !== width)) {
                fail("table-shape");
                return;
            }
            const cellText = matrix.map(row => row.join("\t")).join("\n");
            if (norm(cellText) !== norm(textOf(tableRoot))) {
                fail("table-content");
                return;
            }
            const buttons = shown(node, "button");
            if (buttons.some(button => !copyButton(button))) {
                fail("interactive-table");
                return;
            }
            if (buttons.length)
                providerControls = true;
            const extras = buttons.map(button => textOf(button)).join("");
            const actual = textOf(node), accepted = [norm(cellText), norm(extras + cellText), norm(cellText + extras)];
            if (!accepted.includes(norm(actual))) {
                fail("table-wrapper");
                return;
            }
            add({ kind: "table", rows: matrix }, actual);
        };
        const parseCodeBlock = (node, depth) => {
            const explicit = node.matches('[data-code-block="true"]');
            const painted = (element) => domShown(element) && paintedIsland(element);
            const literalSelector = 'code,[role="code"]';
            const find = (selector) => {
                const descendants = node.querySelectorAll(selector);
                if (descendants.length > 32)
                    return null;
                return [...(node.matches(selector) ? [node] : []), ...Array.from(descendants)].filter(painted);
            };
            const deepest = (nodes) => {
                const leaves = nodes.filter(element => !nodes.some(other => other !== element && element.contains(other)));
                return leaves.length === 1 ? leaves[0] : null;
            };
            const pres = find("pre"), codes = find(literalSelector);
            if (!pres || !codes) {
                fail("code-literal-bounded");
                return;
            }
            const pre = deepest(pres), code = deepest(codes);
            if (pres.length && !pre) {
                fail("code-pre-ambiguous");
                return;
            }
            if (codes.length && !code) {
                fail("code-literal-ambiguous");
                return;
            }
            // Collapse a positive nested semantic chain only, never two rendered
            // code siblings or line fragments. The deepest code may be mounted
            // before its <pre>, but requires the explicit enclosing component.
            if (code && (pres.some(wrapper => !wrapper.contains(code)) ||
                codes.some(wrapper => !wrapper.contains(code) || wrapper.textContent !== code.textContent || textOf(wrapper) !== textOf(code)))) {
                fail("code-literal-owner-conflict");
                return;
            }
            const selected = code ?? pre;
            if (!selected || (!pre && !explicit) || !node.contains(selected) || !painted(selected)) {
                // A readonly-looking editor is not evidence of complete source:
                // virtualization or editor-only helpers can hide lines. Emit only
                // a static shape category rather than reading/reconstructing it.
                const editors = shown(node, '.cm-editor .cm-content').filter(painted);
                fail(editors.length === 1 ? "code-readonly-editor-unverified" : editors.length > 1 ? "code-readonly-editor-ambiguous" : "code-literal-missing");
                return;
            }
            if (selected.matches('[contenteditable="true"],[role="textbox"]') || selected.closest('textarea,input,[contenteditable="true"]')) {
                fail("code-literal-control");
                return;
            }
            // No control (including a copy icon inside the literal) is part of a
            // static code body. A hidden helper containing text is caught again
            // by the independent exact textContent and visible-text comparisons.
            const literalControls = boundedShown(selected, 'button,[role="button"],[role="menuitem"],a[href],input,iframe,select,textarea,[role="dialog"],[role="alertdialog"],[contenteditable="true"],img,video,audio,canvas,math,details', 64);
            if (!literalControls || literalControls.some(paintedIsland)) {
                fail("code-literal-control");
                return;
            }
            const exact = selected.textContent || "", visibleCode = textOf(selected);
            if (!exact || exact.length > 12000) {
                fail("code-literal-bounded");
                return;
            }
            const literal = Array.from(selected.childNodes).flatMap(child => inline(child, depth + 1, "plain", true)).map(run => run.text).join("");
            if (reason)
                return;
            if (exact !== literal) {
                fail("code-literal-text-mismatch");
                return;
            }
            if (!(visibleCode === exact || exact === visibleCode + "\n")) {
                fail("code-literal-visible-mismatch");
                return;
            }
            // Code is proven independently of the surrounding toolbar. Never
            // copy toolbar text, labels, downloads or hidden content as code.
            const copyCode = (element) => copyButton(element) && /^(?:Copy code|Kodu kopyala|Copy|Kopyala)$/iu.test(label(element)) && !selected.contains(element) &&
                element.getAttribute("type") !== "submit" && !element.closest("form");
            const owner = selected.closest('[data-code-block="true"]');
            const expandCode = (element) => expandCodeButton(element) && element.closest('[data-code-block="true"]') === owner;
            const codeControl = (element) => (copyCode(element) || expandCode(element)) && !selected.contains(element) &&
                element.closest('[data-code-block="true"]') === owner;
            const controls = boundedShown(node, 'button,[role="button"],[role="menuitem"],a[href],input,iframe,select,textarea,[role="dialog"],[role="alertdialog"]', 64);
            if (!controls) {
                fail("code-controls-bounded");
                return;
            }
            if (approvalReason(node) || node.matches('[role="dialog"],[role="alertdialog"],[data-testid*="approval"]') ||
                controls.some(control => approvalLabel.test(label(control)) || control.matches('iframe,input,textarea,select,[role="dialog"],[role="alertdialog"],[data-testid*="approval"]'))) {
                fail("code-approval-control");
                return;
            }
            // Even if an account's toolbar uses a non-native button/outer wrapper,
            // these exact labels identify harmless presentation actions for read
            // eligibility only. We never dispatch them. Unknown controls during
            // generation retain the existing opaque-interaction gate.
            const presentationOnly = (element) => element.matches('button,[role="button"]') && !selected.contains(element) &&
                !element.closest("form") && element.getAttribute("type") !== "submit" &&
                /^(?:Copy code|Kodu kopyala|Copy|Kopyala|Expand|Expand code|Expand code block|Genişlet|Kodu genişlet|Kod bloğunu genişlet)$/iu.test(label(element));
            const unknownControl = controls.some(control => !presentationOnly(control));
            if (working && unknownControl) {
                fail("code-unknown-working");
                return;
            }
            if (controls.length)
                providerControls = true;
            const supportedControls = controls.every(codeControl) && controls.filter(copyCode).length <= 1 && controls.filter(expandCode).length <= 1;
            const knownLang = (selected.getAttribute("data-language") || pre?.getAttribute("data-language") ||
                Array.from(selected.classList).find(name => /^language-[a-z0-9+#._-]{1,40}$/iu.test(name))?.slice(9) || "").trim();
            const cleanLanguage = /^[\p{L}\p{N}+#._ -]{1,40}$/u;
            const literalLanguage = cleanLanguage.test(knownLang) ? knownLang : "";
            // The stronger toolbar proof supplies a genuine short caption when
            // available. It is not the admission proof for the literal itself.
            const outsideText = (element, includeControls = false) => {
                if (element === selected)
                    return includeControls ? exact : "";
                if (codeControl(element))
                    return includeControls ? textOf(element) : "";
                if (element !== node && (!["DIV", "SPAN", "PRE", "CODE", "HEADER", "LABEL"].includes(element.tagName) ||
                    (!benignRoles.has(element.getAttribute("role") || "") && element.getAttribute("role") !== "toolbar") ||
                    element.hasAttribute("aria-haspopup")))
                    return null;
                let value = "";
                for (const child of element.childNodes) {
                    if (child.nodeType === Node.TEXT_NODE)
                        value += child.nodeValue || "";
                    else if (child instanceof Element && domShown(child)) {
                        if (child.tagName.toLowerCase() === "svg")
                            continue;
                        const part = outsideText(child, includeControls);
                        if (part === null)
                            return null;
                        value += part;
                    }
                }
                return value;
            };
            const toolbar = outsideText(node)?.replace(/\s+/gu, " ").trim();
            const knownCaption = toolbar !== undefined && literalLanguage && norm(toolbar).toLowerCase() === norm(literalLanguage).toLowerCase();
            const realCaption = toolbar !== undefined && explicit && controls.filter(copyCode).length === 1 && controls.filter(expandCode).length <= 1 && cleanLanguage.test(toolbar);
            const actual = textOf(node), observed = outsideText(node, true);
            if (supportedControls && toolbar !== undefined && (!toolbar || knownCaption || realCaption) && observed !== null && norm(observed) === norm(actual)) {
                const language = toolbar || literalLanguage;
                add({ kind: "code", text: exact, ...(language ? { language } : {}) }, actual);
                return;
            }
            if (!allowOpaqueCode) {
                fail("code-toolbar-omitted");
                return;
            }
            // The exact body remains available even when provider toolbar
            // actions or its shape are not. Count the whole component solely
            // for isolated rendered-text evidence. The partial copy receipt is
            // rebuilt from verified semantic blocks, excluding all toolbar text.
            providerControls = true;
            omissions.push("code-toolbar-omitted");
            add({ kind: "code", text: exact, ...(literalLanguage ? { language: literalLanguage } : {}) }, actual);
        };
        const codeBlock = (node, depth) => {
            const count = blocks.length, evidenceCount = evidence.length, beforeTotal = total;
            parseCodeBlock(node, depth);
            if (!reason || reason === "projection-bounded" || !allowOpaqueCode)
                return;
            // A failed, positively located code component cannot make earlier
            // or later verified prose disappear. Roll back that component only,
            // retain a local omission marker and count its rendered text solely
            // in the isolated whole-root evidence comparison. Its content is
            // never copied or returned to the local renderer.
            if (count >= 160) {
                fail("projection-bounded");
                return;
            }
            const failure = reason;
            reason = undefined;
            blocks.length = count;
            evidence.length = evidenceCount;
            total = beforeTotal;
            omissions.push(failure);
            providerControls = true;
            blocks.push({ kind: "opaque", omissionReason: failure });
            evidence.push(textOf(node));
        };
        const walk = (container, depth) => {
            if (!within(depth))
                return;
            let pending = [];
            const flush = () => { inlineBlock("paragraph", pending); pending = []; };
            for (const node of container.childNodes) {
                if (reason || !within(depth))
                    return;
                if (node.nodeType === Node.TEXT_NODE) {
                    pending.push({ text: node.nodeValue || "", format: "plain" });
                    continue;
                }
                if (!(node instanceof Element) || !domShown(node))
                    continue;
                const tag = node.tagName;
                if (inlineTags.has(tag)) {
                    pending.push(...inline(node, depth + 1));
                    continue;
                }
                flush();
                if (tag === "P" || /^H[1-6]$/u.test(tag)) {
                    inlineBlock(tag === "P" ? "paragraph" : "heading", contentOf(node, depth), tag === "P" ? undefined : Number(tag.slice(1)));
                }
                else if (tag === "PRE" || node.matches('[data-code-block="true"]'))
                    codeBlock(node, depth);
                else if (tag === "BLOCKQUOTE")
                    inlineBlock("quote", contentOf(node, depth));
                else if (tag === "UL" || tag === "OL") {
                    const children = Array.from(node.children).filter(child => domShown(child));
                    if (!children.length || children.length > 80 || children.some(child => child.tagName !== "LI") ||
                        (tag === "OL" && node.start !== 1) || node.hasAttribute("reversed")) {
                        fail("list-shape");
                        return;
                    }
                    const items = children.map(child => contentOf(child, depth + 1).map(run => run.text).join(""));
                    if (items.some(item => !item))
                        fail("list-shape");
                    add({ kind: "list", ordered: tag === "OL", items });
                }
                else if (isTable(node) || isTableWrapper(node))
                    table(node, depth);
                else if (wrappers.has(tag) && benignRoles.has(node.getAttribute("role") || "") && !node.hasAttribute("aria-haspopup") && (!node.hasAttribute("tabindex") || node.getAttribute("tabindex") === "-1")) {
                    // Scrollable code/table wrappers legitimately have tabindex.
                    // No arbitrary interactive descendants or unknown roles are skipped.
                    walk(node, depth + 1);
                }
                else if (copyButton(node)) {
                    providerControls = true;
                    evidence.push(textOf(node));
                }
                else {
                    fail(interactive(node) ? "interactive-content" : "block-shape");
                    return;
                }
            }
            flush();
        };
        if (root.matches('[data-code-block="true"],pre'))
            codeBlock(root, 0);
        else if (isTable(root) || isTableWrapper(root))
            table(root, 0);
        else
            walk(root, 0);
        if (!reason && norm(evidence.join("\n")) !== norm(textOf(root)))
            fail("visible-text-proof");
        // Whole-root evidence still covers omitted regions without disclosing
        // their text. Any unrelated parser failure discards the partial attempt.
        const omission = omissions.find(code => code === "interactive-code" || code === "interactive-content" || code === "code-approval-control" || code === "code-unknown-working" || code === "code-literal-control") ?? omissions[0];
        const partial = !reason && Boolean(omission);
        return { blocks: reason ? [] : blocks, providerControls, plainSafe: !partial && nonInteractive && (!reason || provePlain()),
            ...(partial ? { partial: true } : {}), ...(reason || omission ? { reason: reason ?? omission } : {}) };
    };
    const originRoute = navigationRouteOf(location.href);
    if (location.origin !== "https://chatgpt.com" || !originRoute)
        return { observation: base("provider", "provider-route") };
    if (document.querySelector('[contenteditable][aria-label="ChatGPT ile çalış"],[contenteditable][aria-label="Work with ChatGPT"]') || originRoute === "https://chatgpt.com/" && Array.from(document.querySelectorAll('[role="group"][aria-label="Oluşturucu modu"] button,[role="group"][aria-label="Composer mode"] button')).some(b => ["Çalışma", "Work"].includes(b.innerText.trim()) && b.getAttribute("aria-pressed") === "true"))
        return { observation: base("provider", "work-mode") };
    // A nonce lives only in the isolated document. Reload replaces the world,
    // even when the visible URL and message identities are unchanged.
    const world = window;
    if (!world.__equinoxAssistantAdapterDocument)
        world.__equinoxAssistantAdapterDocument = input.nonce;
    const docNonce = world.__equinoxAssistantAdapterDocument;
    if (world.__equinoxAssistantAliasAdmission && !world.__equinoxAssistantAliasAdmission.route && Date.now() >= world.__equinoxAssistantAliasAdmission.expiresAt)
        delete world.__equinoxAssistantAliasAdmission;
    if (!world.__equinoxAssistantHydration || world.__equinoxAssistantHydration.route !== originRoute)
        world.__equinoxAssistantHydration = { route: originRoute, since: Date.now(), lastWorking: 0 };
    const hydration = world.__equinoxAssistantHydration;
    // Retire old composer ownership when the actual project document/route
    // is no longer current. Never use a stale inserted draft for another page.
    if (world.__equinoxAssistantProjectComposer && (world.__equinoxAssistantProjectComposer.document !== docNonce || world.__equinoxAssistantProjectComposer.route !== originRoute || !world.__equinoxAssistantProjectComposer.composer.isConnected))
        delete world.__equinoxAssistantProjectComposer;
    if (world.__equinoxAssistantProjectInsertion && (world.__equinoxAssistantProjectInsertion.owner.document !== docNonce || world.__equinoxAssistantProjectInsertion.owner.route !== originRoute || !world.__equinoxAssistantProjectInsertion.owner.composer.isConnected))
        delete world.__equinoxAssistantProjectInsertion;
    if (world.__equinoxAssistantOwnedHint && (world.__equinoxAssistantOwnedHint.document !== docNonce ||
        world.__equinoxAssistantOwnedHint.route !== originRoute || !world.__equinoxAssistantOwnedHint.node.isConnected)) {
        delete world.__equinoxAssistantOwnedHint;
        delete world.__equinoxAssistantHintInsertion;
    }
    // The only out-of-text object admitted by this path is the exact known
    // pill. Ordinary ProseMirror paragraphs/spans/formatting remain valid.
    const editorObjectSelector = 'a,area,img,picture,video,audio,source,track,canvas,svg,math,iframe,object,embed,portal,details,summary,button,input,textarea,select,option,label,form,fieldset,dialog,[href],[src],[srcset],[contenteditable],[tabindex],[draggable="true"],[popover],[role]:not([role="none"]):not([role="presentation"]),[data-inline-selection-pill],[app-mention-name]';
    const editorHasObjects = (composer, except) => all(composer, editorObjectSelector).some(element => element !== except && !except?.contains(element));
    const emptyEditor = (composer) => !(composer.textContent ?? "").replace(/[\s\u200b]/gu, "") && !exactText(composer).replace(/[\s\u200b]/gu, "") && !editorHasObjects(composer);
    const knownHint = (composer) => {
        const marks = all(composer, '[data-inline-selection-pill],[app-mention-name]');
        if (marks.length !== 1 || !(marks[0] instanceof HTMLElement))
            return null;
        const node = marks[0], kind = node.getAttribute("data-system-hint-type"), name = node.getAttribute("data-system-hint-label") ?? "";
        if (!node.hasAttribute("data-inline-selection-pill") || node.hasAttribute("app-mention-name") ||
            node.getAttribute("data-prompt-link-href") !== "chatgpt-system-hint://" + kind || !visible(node))
            return null;
        const mode = kind === "search" && /^(?:Web search|Web araması)$/iu.test(name) ? "web-search" :
            kind === "picture_v2" && /^(?:Create image|Görsel oluştur)$/iu.test(name) ? "image" : null;
        if (!mode)
            return null;
        if (editorHasObjects(composer, node))
            return null;
        return { kind: kind === "search" ? "search" : "picture_v2", label: name, mode, node, composer };
    };
    const hintPlain = (hint) => {
        if (!hint.node.isConnected || !hint.composer.contains(hint.node) || editorHasObjects(hint.composer, hint.node))
            return null;
        const clone = hint.composer.cloneNode(true);
        const marks = all(clone, '[data-inline-selection-pill],[app-mention-name]');
        if (marks.length !== 1 || marks[0].getAttribute("data-system-hint-type") !== hint.kind ||
            marks[0].getAttribute("data-system-hint-label") !== hint.label ||
            marks[0].getAttribute("data-prompt-link-href") !== "chatgpt-system-hint://" + hint.kind)
            return null;
        marks[0].remove();
        if (editorHasObjects(clone))
            return null;
        return clone.textContent ?? "";
    };
    const hintOnly = (hint) => { const plain = hintPlain(hint); return plain !== null && !plain.replace(/[\s\u200b]/gu, ""); };
    const toolRemovalPopupAbsent = () => !modalReason() && !shown(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"],[data-state="open"][data-side],[data-state="open"][data-align],[data-mention-section-id="chatgpt-primary"],[data-mention-section-id="plugins"]').length &&
        !(world.__equinoxAssistantNativeMenu?.anchor.isConnected && world.__equinoxAssistantNativeMenu.anchor.getAttribute("aria-expanded") === "true");
    const observeHint = (hint) => {
        const prior = world.__equinoxAssistantHintObservation;
        if (!hint) {
            delete world.__equinoxAssistantHintObservation;
            return null;
        }
        if (prior && prior.document === docNonce && prior.route === originRoute && prior.node === hint.node && prior.composer === hint.composer && prior.kind === hint.kind && prior.label === hint.label)
            return prior;
        const observed = { document: docNonce, route: originRoute, node: hint.node, composer: hint.composer, kind: hint.kind, label: hint.label, nonce: input.nonce };
        world.__equinoxAssistantHintObservation = observed;
        return observed;
    };
    const owningHint = (hint) => {
        const owner = world.__equinoxAssistantOwnedHint;
        return hint && owner && owner.document === docNonce && owner.route === originRoute && owner.composer === hint.composer &&
            owner.node === hint.node && owner.kind === hint.kind && owner.label === hint.label ? owner : null;
    };
    const admitHint = (hint, session) => {
        if (!hintOnly(hint))
            return false;
        world.__equinoxAssistantOwnedHint = { ...hint, document: docNonce, route: originRoute, session };
        delete world.__equinoxAssistantHintInsertion;
        return true;
    };
    const hintFromForm = (form) => {
        if (!form || !form.matches('form[data-chatgpt-composer]:not([data-logged-out])') ||
            form.querySelector(attachmentSelector) || all(form, 'input[type="file"]').some(node => Boolean(node.files?.length)))
            return null;
        const editors = shown(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]');
        return editors.length === 1 && editors[0] instanceof HTMLElement ? knownHint(editors[0]) : null;
    };
    const sameDraft = (owner, text, baselineVisible, baselinePlain) => {
        const actual = knownHint(owner.composer);
        if (owningHint(actual) !== owner)
            return false;
        const rendered = exactText(owner.composer), plain = hintPlain(owner);
        // The provider may insert one normal separator around an inline pill.
        // Both independently observed visible text and the clone's text after
        // removing the exact marker must agree with the explicit native draft.
        const visibleMatches = ["", " ", "\n"].some(sep => rendered === baselineVisible + sep + text);
        const withoutNewlines = (value) => value.replace(/\r?\n/gu, "");
        return plain !== null && visibleMatches && ["", " ", "\n"].some(sep => withoutNewlines(plain) === withoutNewlines(baselinePlain + sep + text));
    };
    // Sidebar rows are the visible provider catalogue, not the whole account
    // history. Group/project identities come only from exact rendered anchors
    // and their bounded structural owner; no guessed destinations or titles.
    // Detached provider WebContents can return an empty innerText even on
    // a structurally visible local title/control. Fall back only to bounded,
    // locally rendered direct text nodes within that exact local owner. Never
    // use unfiltered textContent, a hidden helper or unrelated row text.
    const ownedCompactText = (root, limit = 200, opacityAnimationOwner) => {
        const clean = (value) => { const text = value.replace(/\s+/gu, " ").trim(); return text && text.length <= limit && !/[\u0000-\u001f\u007f]/u.test(text) ? text : ""; };
        const inner = textOf(root);
        if (inner.trim() && !opacityAnimationOwner)
            return clean(inner);
        let visited = 0, invalid = false;
        const fragments = [];
        const paintedTextParent = (element) => {
            if (!element.isConnected || element.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
                return false;
            for (let part = element, depth = 0; part && depth < 24; part = part.parentElement, depth++) {
                const css = getComputedStyle(part);
                if (css.display === "none" || css.visibility !== "visible" || Number(css.opacity) === 0 && part !== opacityAnimationOwner || css.clip !== "auto" ||
                    /^(?:inset\(50%|circle\(0)/u.test(css.clipPath))
                    return false;
            }
            const style = getComputedStyle(element);
            return Number.parseFloat(style.fontSize) > 0 && style.color !== "transparent" && !/^rgba\([^)]*,\s*0(?:\.0+)?\)$/u.test(style.color) &&
                Math.abs(Number.parseFloat(style.textIndent) || 0) < 1000;
        };
        const walk = (node, depth) => {
            if (invalid || ++visited > 96 || depth > 10) {
                invalid = true;
                return;
            }
            if (node.nodeType === Node.TEXT_NODE) {
                const raw = node.nodeValue ?? "";
                if (!raw.trim()) {
                    if (fragments.length)
                        fragments.push(raw);
                    return;
                }
                const parent = node.parentElement;
                if (!parent || !paintedTextParent(parent))
                    return;
                if (!/^(?:BUTTON|DIV|SPAN|P|A|H1|H2|H3|STRONG|B|EM|I|SMALL|LABEL|SUMMARY)$/u.test(parent.tagName)) {
                    invalid = true;
                    return;
                }
                const range = document.createRange();
                range.selectNodeContents(node);
                const rects = Array.from(range.getClientRects());
                const painted = rects.some(rect => rect.width > 0 && rect.height > 0);
                // A detached view may not expose text-range geometry; a positive
                // visible leaf box with only this local direct text is independent
                // structural evidence. Text in layout wrappers needs range proof.
                const exactLeaf = parent.children.length === 0 && visible(parent) && Array.from(parent.childNodes).filter(child => child.nodeType === Node.TEXT_NODE && Boolean(child.nodeValue?.trim())).length === 1;
                if (!painted && !exactLeaf) {
                    invalid = true;
                    return;
                }
                fragments.push(raw);
                return;
            }
            if (!(node instanceof Element))
                return;
            if (node !== root && !paintedTextParent(node))
                return;
            if (node !== root && node.matches('a[href],button,input,select,textarea,[contenteditable="true"],iframe,[role="button"],[role="link"]')) {
                invalid = true;
                return;
            }
            if (node.tagName.toLowerCase() === "svg") {
                // Decorative geometry is not a project name; a visible SVG text
                // element is contradictory/unclassified text rather than proof.
                if (node.querySelector("text"))
                    invalid = true;
                return;
            }
            for (const child of node.childNodes)
                walk(child, depth + 1);
        };
        walk(root, 0);
        return invalid ? "" : clean(fragments.join(""));
    };
    const historyWakeDiagnostic = (action) => {
        const clamped = (value) => Math.min(999, Math.max(0, value)), bit = (value) => value ? 1 : 0;
        const state = document.visibilityState;
        return "history-wake events=" + clamped(action.events) + "/" + clamped(action.trusted) + " notify=" + bit(action.notified) +
            " frame=" + bit(action.frame) + " observer=" + clamped(action.observer) + "/" + bit(action.hit) + " visibility=" + (["visible", "hidden"].includes(state) ? state : "other");
    };
    const projectCreateOwner = (sidebar) => {
        const navs = shown(sidebar, 'nav[aria-label]').filter(n => /^(?:Chat history|Conversation history|Sohbet geçmişi)$/iu.test(n.getAttribute("aria-label") ?? ""));
        if (navs.length !== 1)
            return null;
        const nav = navs[0], buttons = document.querySelectorAll('[data-app-action-sidebar-project-create]'), button = buttons[0];
        if (buttons.length !== 1 || !(button instanceof HTMLButtonElement) || !nav.contains(button) || !safeSidebarButton(button, true) || button.type !== "button" || button.form ||
            !["Yeni proje ekle", "Add new project", "New project"].includes(button.getAttribute("aria-label") ?? "") || button.getAttribute("aria-haspopup") !== "dialog" ||
            button.id || button.hasAttribute("aria-controls") || button.hasAttribute("aria-owns") || button.hasAttribute("aria-expanded") || button.hasAttribute("data-state") ||
            ownedCompactText(button) || button.parentElement?.tagName !== "DIV")
            return null;
        return { button, sidebar, nav };
    };
    // Read-only workspace discovery. A matching label alone is not a
    // destination: each item must be the unique actual semantic control under
    // its admitted owner, and URL-based items must have the exact provider href.
    // No navigation or unsupported action token is issued here.
    const workspaceProjection = (sidebar, sections) => {
        const bits = (value) => value ? 1 : 0, count = (scope, selector) => Math.min(999, scope.querySelectorAll(selector).length);
        const sidebarOK = sidebar.id === "app-shell-sidebar" && document.querySelectorAll("#app-shell-sidebar").length === 1 && visible(sidebar);
        // The provider mounts a mirrored compact rail as well as the real flat
        // history navigation. Choose the positively marked flat owner, never
        // deduplicate two equal labels/URLs across physical mirrors.
        const flatSelector = '[data-sidebar-navigation-root="true"][data-sidebar-flat="true"]', primarySelector = '[data-sidebar-primary-navigation="true"]', listSelector = '[data-sidebar-nav-list]';
        const roots = shown(sidebar, flatSelector), nav = sidebarOK && roots.length === 1 ? roots[0] : undefined;
        // The flat rail may divide primary destinations into several actual
        // visible nav groups. Admit each physical list via its nearest marked
        // primary owner in this one flat root, then prove uniqueness per item.
        const primary = nav ? shown(nav, primarySelector) : [], lists = nav ? shown(nav, listSelector).filter(list => {
            const owner = list.closest(primarySelector);
            return !!owner && primary.includes(owner) && owner.closest(flatSelector) === nav && list.closest(flatSelector) === nav;
        }) : [];
        const items = [], listOwner = (node) => { const list = node.closest(listSelector); return list && lists.includes(list) ? list : null; };
        const clean = (value) => { const text = value.replace(/\s+/gu, " ").trim(); return text && text.length <= 100 && !/[\u0000-\u001f\u007f]/u.test(text) ? text : ""; };
        const actualName = (node) => {
            const direct = clean(node.getAttribute("aria-label") ?? ""), painted = ownedCompactText(node, 100), title = clean(node.getAttribute("title") ?? "");
            const refs = (node.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u).filter(Boolean);
            const labels = refs.length <= 4 ? refs.map(id => { const found = document.querySelectorAll("#" + CSS.escape(id)); return found.length === 1 && visible(found[0]) ? ownedCompactText(found[0], 100) : ""; }) : [];
            if (refs.length && (!labels.length || labels.some(value => !value)))
                return "";
            const named = clean(labels.join(" ")), evidence = [direct, named, painted, title].filter(Boolean);
            return evidence.length && evidence.every(value => value === evidence[0]) ? evidence[0] : "";
        };
        const maybe = (node, pattern) => pattern.test(clean(node.getAttribute("aria-label") ?? "")) || pattern.test(clean(node.getAttribute("title") ?? "")) || pattern.test(clean(node.textContent ?? "")) || pattern.test(clean(label(node)));
        const safeButton = (node) => node instanceof HTMLButtonElement && controlShown(node) && !node.form && !["submit", "reset"].includes((node.getAttribute("type") ?? "").toLowerCase()) &&
            !node.closest('a[href],[role="link"],form,[contenteditable], [role="menu"],[role="dialog"],[role="listbox"]') &&
            !["form", "formaction", "formtarget", "formmethod", "formenctype", "formnovalidate", "target"].some(attribute => node.hasAttribute(attribute)) &&
            !node.querySelector('button,a[href],input,select,textarea,[role="button"],[role="link"]');
        const outsideHistory = (node) => !sections.some(section => section.content.contains(node) || section.heading.contains(node)) &&
            !node.closest('[data-sidebar-project-container-id],[data-sidebar-archive-chatgpt-id],[data-interactive-row-link],[data-thread-title-trigger]');
        const raw = [...new Set(lists.flatMap(list => all(list, 'button,a[href]').filter(node => listOwner(node) === list)))];
        // Independently admitted header and project controls must survive a
        // different navigation layout or an overfull/ambiguous top-level list.
        const controls = lists.length > 0 && lists.length <= 12 && raw.length <= 64 ? raw : [];
        function uniqueButton(pattern, scope, needsMenu = false) {
            const matches = controls.filter(node => scope(node) && maybe(node, pattern) && safeButton(node) && pattern.test(actualName(node)) &&
                (!needsMenu || node.getAttribute("aria-haspopup") === "menu" && node.getAttribute("aria-expanded") === "false" && node.getAttribute("data-state") === "closed"));
            return matches.length === 1 ? matches[0] : null;
        }
        function uniqueLink(pattern, path, destination) {
            const matches = controls.filter(node => {
                if (!(node instanceof HTMLAnchorElement) || node.getAttribute("data-sidebar-destination") !== destination || !node.hasAttribute("data-sidebar-cycle-item") ||
                    !outsideHistory(node) || !maybe(node, pattern) || !controlShown(node) || node.hasAttribute("download") ||
                    node.closest('[role="menu"],[role="dialog"],[role="listbox"],form,[contenteditable]') || node.querySelector('button,input,select,textarea,[role="button"]') || !pattern.test(actualName(node)))
                    return false;
                try {
                    const url = new URL(node.href);
                    return url.origin === "https://chatgpt.com" && !url.username && !url.password && !url.search && !url.hash && url.pathname.replace(/\/$/u, "") === path;
                }
                catch {
                    return false;
                }
            });
            return matches.length === 1 ? matches[0] : null;
        }
        const add = (id, kind, node, selected) => {
            if (node) {
                const name = actualName(node);
                if (name)
                    items.push({ id, label: name, kind, enabled: false, ...(selected !== undefined ? { selected } : {}) });
            }
        };
        add("scheduled", "navigation", uniqueButton(/^(?:Scheduled|Scheduled tasks|Zamanlananlar|Zamanlanmış görevler|Planlanan görevler)$/u, node => outsideHistory(node) && node.parentElement === listOwner(node) && node.getAttribute("data-sidebar-destination") === "builtin:automations" && node.hasAttribute("data-sidebar-cycle-item")));
        const space = uniqueLink(/^(?:Space|Spaces|Alan|Alanlar)$/u, "/space", "builtin:space");
        add("space", "navigation", space);
        add("new-space", "menu", uniqueButton(/^(?:Create in Space|Create Space|New Space|Space'te oluştur|Space’te oluştur|Alan oluştur|Yeni alan)$/u, node => !!space && space.parentElement?.parentElement === listOwner(space) && listOwner(node) === listOwner(space) && Boolean(space.parentElement?.contains(node)) && outsideHistory(node) && !node.hasAttribute("data-sidebar-destination"), true));
        add("plugins", "navigation", uniqueLink(/^(?:Plugins|Eklentiler)$/u, "/plugins", "builtin:skills"));
        add("images", "navigation", uniqueLink(/^(?:Images|Görseller|Görselleştirme)$/u, "/images", "builtin:images"));
        add("more", "menu", uniqueButton(/^(?:More|Daha fazla)$/u, node => outsideHistory(node) && node.parentElement === listOwner(node) && !node.hasAttribute("data-sidebar-destination"), true));
        const projectCreate = sidebarOK ? projectCreateOwner(sidebar) : null;
        // Reuse exact mutation-admitted owner (which supports the actual
        // hover-only icon without treating an invisible lookalike as a CTA).
        if (projectCreate) {
            const name = actualName(projectCreate.button);
            if (name)
                add("new-project", "create", projectCreate.button);
        }
        // The exact app-shell header context surface independently establishes
        // the global header owner. Temporary is in that surface; the paired
        // mode controls are sibling buttons in its same actual main header.
        const contexts = shown(document, '[data-testid="app-shell-header-context-menu-surface"]');
        const header = contexts.length === 1 ? contexts[0].closest("header") : null;
        if (sidebarOK && header && visible(header) && header.parentElement?.tagName === "MAIN" && !header.closest('[data-message-id],[data-turn],[data-message-author-role]')) {
            const buttons = boundedShown(header, "button", 80);
            if (buttons) {
                const exact = (pattern) => buttons.filter(node => maybe(node, pattern) && safeButton(node) && pattern.test(actualName(node)));
                const temporary = exact(/^(?:Temporary chat|Turn on temporary chat|Turn off temporary chat|Geçici sohbet|Geçici sohbeti aç|Geçici sohbeti kapat)$/u).filter(node => contexts[0].contains(node));
                if (temporary.length === 1) {
                    const node = temporary[0], pressed = node.getAttribute("aria-pressed");
                    add("temporary", "toggle", node, pressed === "true" ? true : pressed === "false" ? false : undefined);
                }
                const chats = exact(/^(?:Chat|Sohbet)$/u), works = exact(/^(?:Work|Çalışma)$/u);
                if (chats.length === 1 && works.length === 1 && chats[0] !== works[0]) {
                    const chat = chats[0], work = works[0], owner = chat.parentElement;
                    const c = chat.getAttribute("aria-pressed"), w = work.getAttribute("aria-pressed");
                    if (owner && owner === work.parentElement && owner.getAttribute("role") === "group" && owner.querySelectorAll("button").length === 2 &&
                        (c === "true" && w === "false" || c === "false" && w === "true")) {
                        add("mode-chat", "mode", chat, c === "true");
                        add("mode-work", "mode", work, w === "true");
                    }
                }
            }
        }
        const ids = ["scheduled", "space", "new-space", "plugins", "images", "more", "new-project", "temporary", "mode-chat", "mode-work"];
        const actualControls = (id) => count(sidebar, '[data-sidebar-destination="' + id + '"]');
        const cap = (n) => Math.min(999, n);
        // Counts and positive proof flags only. No names, URLs, IDs or content.
        const diagnostic = "workspace-gate sidebar=" + [count(document, "#app-shell-sidebar"), bits(sidebarOK)].join("/") + " roots=" +
            [count(sidebar, '[data-sidebar-navigation-root]'), count(sidebar, flatSelector), cap(roots.length), count(sidebar, '.sidebar-navigation')].join("/") + " primary=" +
            [count(sidebar, primarySelector), cap(primary.length), count(sidebar, listSelector), cap(lists.length), cap(raw.length)].join("/") + " dest=" +
            [actualControls("builtin:automations"), actualControls("builtin:space"), actualControls("builtin:skills"), actualControls("builtin:images")].map(n => Math.min(999, n)).join("/") + " project=" +
            [count(sidebar, 'section[data-app-action-sidebar-section-heading="Projects"]'), count(document, '[data-app-action-sidebar-project-create]'), bits(projectCreate)].join("/") + " header=" +
            [count(document, '[data-testid="app-shell-header-context-menu-surface"]'), cap(contexts.length), bits(header), bits(header?.parentElement?.tagName === "MAIN"), header ? count(header, "button") : 0].join("/") + " admitted=" + ids.map(id => bits(items.some(item => item.id === id))).join("/");
        return { diagnostic, ...(items.length ? { catalogue: { items } } : {}) };
    };
    const sidebarProjection = (sidebar) => {
        const links = new Map(), conversations = [];
        const projectOwners = new Map(), ambiguousProjects = new Set(), groups = [];
        const groupOwners = new Map();
        const physicalProjects = [], order = new Map();
        let partial = false;
        const clean = (value, limit = 200) => { const text = value.replace(/\s+/gu, " ").trim(); return text && text.length <= limit && !/[\u0000-\u001f\u007f]/u.test(text) ? text : ""; };
        const category = (name) => {
            if (/^(?:Pinned|Pinned chats|Sabitlenenler|Sabitlenmiş sohbetler|Sabitlenen sohbetler)$/iu.test(name))
                return "pinned";
            if (/^(?:Recent|Recents|Recent chats|Chats|Your chats|Yakın zamanlılar|Son sohbetler|Sohbetler|Sohbetleriniz)$/iu.test(name))
                return "recent";
            if (/^(?:Projects|Projeler)$/iu.test(name))
                return "projects";
            return "other";
        };
        const titleOf = (link) => {
            const named = boundedShown(link, '[data-conversation-title],[data-testid="conversation-title"]', 12);
            if (named?.length === 1) {
                const value = clean(textOf(named[0]));
                if (value)
                    return value;
            }
            return clean(textOf(link)) || clean(link.getAttribute("aria-label") ?? "");
        };
        const historyNavs = shown(sidebar, 'nav[aria-label]').filter(node => /^(?:Chat history|Conversation history|Sohbet geçmişi)$/iu.test(node.getAttribute("aria-label") ?? ""));
        if (historyNavs.length > 1)
            return { links, conversations, projectOwners, groupOwners, history: undefined, create: undefined, sidebar: { groups, partial: true } };
        const nav = historyNavs[0] ?? sidebar;
        const sections = [];
        if (historyNavs.length === 1) {
            const headings = boundedShown(nav, 'h2', 48);
            if (!headings)
                partial = true;
            else
                for (const heading of headings) {
                    const name = ownedCompactText(heading, 100), kind = category(name);
                    if (kind === "other")
                        continue;
                    const button = heading.closest('button[aria-expanded]') ?? (shown(heading, 'button[aria-expanded]').length === 1 ? shown(heading, 'button[aria-expanded]')[0] : null);
                    if (!(button instanceof HTMLButtonElement) || !["true", "false"].includes(button.getAttribute("aria-expanded") ?? "")) {
                        partial = true;
                        continue;
                    }
                    // Actual provider owns a heading/button and a sibling aria-hidden
                    // section content inside one flex wrapper. Never walk across
                    // another named section or infer a group from row order alone.
                    let content = null;
                    for (let owner = heading.parentElement, depth = 0; owner && owner !== nav && depth < 6; owner = owner.parentElement, depth++) {
                        if (headings.filter(candidate => owner.contains(candidate) && category(ownedCompactText(candidate, 100)) !== "other").length !== 1)
                            break;
                        const headingChild = Array.from(owner.children).find(child => child === heading || child.contains(heading));
                        const candidates = Array.from(owner.children).filter(child => child !== headingChild && child.matches('div[aria-hidden]'));
                        if (candidates.length === 1) {
                            content = candidates[0];
                            break;
                        }
                        if (candidates.length > 1)
                            break;
                    }
                    if (!content || content.getAttribute("aria-hidden") !== (button.getAttribute("aria-expanded") === "true" ? "false" : "true") ||
                        sections.some(section => section.group.kind === kind)) {
                        partial = true;
                        continue;
                    }
                    const group = { id: kind, kind, label: name, items: [], expanded: button.getAttribute("aria-expanded") === "true" };
                    groups.push(group);
                    sections.push({ content, heading, group });
                    if ((kind === "projects" || kind === "recent") && routeOf(originRoute)) {
                        const scope = heading.closest('section[data-app-action-sidebar-section][data-app-action-sidebar-section-heading][data-sidebar-recents]');
                        const names = kind === "projects" ? ["Proje kenar çubuğu seçenekleri", "Project sidebar options"] : ["Sohbet kenar çubuğu seçenekleri", "Chat sidebar options"];
                        const selector = names.map(name => 'button[aria-haspopup="menu"][aria-label="' + CSS.escape(name) + '"]').join(",");
                        const choices = scope ? boundedShown(scope, selector, 4)?.filter(node => names.includes(node.getAttribute("aria-label") ?? "")) : null;
                        if (scope && scope.contains(content) && scope.getAttribute("data-app-action-sidebar-section-heading") === (kind === "projects" ? "Projects" : "Recents") &&
                            scope.getAttribute("data-sidebar-recents") === (kind === "recent" ? "true" : "false") && choices?.length === 1 && choices[0] instanceof HTMLButtonElement) {
                            const trigger = choices[0];
                            if (!content.contains(trigger) && safeSidebarButton(trigger, true) && trigger.getAttribute("type") === "button" && trigger.getAttribute("aria-expanded") === "false" &&
                                trigger.getAttribute("data-state") === "closed" && !trigger.hasAttribute("aria-controls") && trigger.getAttribute("data-color") === "secondary" &&
                                trigger.getAttribute("data-variant") === "transparent" && trigger.getAttribute("data-size") === "xs" && trigger.hasAttribute("data-pill") && trigger.hasAttribute("data-uniform") &&
                                trigger.id && document.querySelectorAll('#' + CSS.escape(trigger.id)).length === 1)
                                group.optionsAvailable = true;
                        }
                    }
                    const exactLabelledBy = (node) => {
                        if (!node.hasAttribute("aria-labelledby"))
                            return true;
                        const ids = (node.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u).filter(Boolean);
                        if (!ids.length || new Set(ids).size !== ids.length)
                            return false;
                        const labels = ids.map(id => {
                            const nodes = document.querySelectorAll('#' + CSS.escape(id));
                            return nodes.length === 1 && visible(nodes[0]) ? ownedCompactText(nodes[0], 100) : "";
                        });
                        return labels.every(Boolean) && labels.join(" ") === name;
                    };
                    if (headings.filter(candidate => category(ownedCompactText(candidate, 100)) === kind).length === 1 && ownedCompactText(button, 100) === name &&
                        [button.getAttribute("aria-label"), button.getAttribute("title")].filter(value => Boolean(value?.trim())).every(value => clean(value, 100) === name) &&
                        exactLabelledBy(button) && exactLabelledBy(heading) && exactLabelledBy(content))
                        groupOwners.set("group:" + kind, { heading, content, button, item: group });
                    else
                        group.actionable = false;
                }
        }
        else
            partial = true;
        const sectionFor = (node) => sections.filter(section => section.content.contains(node)).length === 1 ? sections.find(section => section.content.contains(node)) : undefined;
        const fallbackGroup = () => { let group = groups.find(item => item.id === "other"); if (!group) {
            group = { id: "other", kind: "other", label: "Chats", items: [] };
            groups.push(group);
        } return group; };
        const projectId = (value) => /^g-p-[a-f0-9]{32}$/u.test(value ?? "") ? value : null;
        // Static structural diagnostics only. Never reveal titles, routes, IDs,
        // labels, attributes, account details, text or raw DOM.
        const projectGate = { section: 0, row: 0, identity: 0, button: 0, title: 0, textMissing: 0, textConflict: 0, ariaMissing: 0, ariaConflict: 0, extraConflict: 0, expanded: 0, admitted: 0 };
        const projectSelector = '[data-sidebar-project-container-id][data-sidebar-project-kind]';
        const projectOuters = boundedShown(nav, projectSelector, 96);
        const boundedCount = (root, selector) => Math.min(999, root.querySelectorAll(selector).length);
        if (!projectOuters)
            partial = true;
        else
            for (const outer of projectOuters) {
                const section = sectionFor(outer);
                if (!section || !["pinned", "projects"].includes(section.group.kind)) {
                    projectGate.section++;
                    partial = true;
                    continue;
                }
                const rows = boundedShown(outer, '[role="group"][data-app-action-sidebar-project-row][data-app-action-sidebar-project-id][data-app-action-sidebar-project-label][data-sidebar-project-expandable]', 4);
                if (rows?.length !== 1) {
                    projectGate.row++;
                    partial = true;
                    continue;
                }
                const row = rows[0], id = projectId(row.getAttribute("data-app-action-sidebar-project-id"));
                if (!id || outer.getAttribute("data-sidebar-project-container-id") !== "project:" + id || outer.getAttribute("data-sidebar-project-kind") !== "local") {
                    projectGate.identity++;
                    partial = true;
                    continue;
                }
                const buttons = boundedShown(row, 'button[data-interactive-row-button][data-sidebar-row-label][aria-expanded][aria-label]', 4);
                if (buttons?.length !== 1 || !(buttons[0] instanceof HTMLButtonElement)) {
                    projectGate.button++;
                    partial = true;
                    continue;
                }
                const button = buttons[0], title = clean(row.getAttribute("data-app-action-sidebar-project-label") ?? ""), expanded = button.getAttribute("aria-expanded");
                const visibleTitle = ownedCompactText(button), ariaTitle = clean(button.getAttribute("aria-label") ?? "");
                const labelEvidence = [button.getAttribute("data-sidebar-row-label"), row.getAttribute("aria-label")]
                    .filter(value => Boolean(value?.trim())).map(value => clean(value));
                if (!title || visibleTitle !== title || ariaTitle !== title || !labelEvidence.every(value => value === title) || !["true", "false"].includes(expanded ?? "")) {
                    if (!title)
                        projectGate.title++;
                    if (!visibleTitle)
                        projectGate.textMissing++;
                    else if (visibleTitle !== title)
                        projectGate.textConflict++;
                    if (!ariaTitle)
                        projectGate.ariaMissing++;
                    else if (ariaTitle !== title)
                        projectGate.ariaConflict++;
                    if (!labelEvidence.every(value => value === title))
                        projectGate.extraConflict++;
                    if (!["true", "false"].includes(expanded ?? ""))
                        projectGate.expanded++;
                    partial = true;
                    continue;
                }
                projectGate.admitted++;
                const canonical = id, opaque = "project:" + canonical;
                const item = { id: opaque, title, kind: "project", projectId: canonical, active: Boolean(projectRouteOf(originRoute) && projectIdOf(originRoute) === canonical), expanded: expanded === "true" };
                const overflows = boundedShown(row, 'button[aria-haspopup="menu"]', 4), overflow = overflows?.length === 1 && overflows[0] instanceof HTMLButtonElement && overflows[0] !== button ? overflows[0] : null;
                if (overflow && safeSidebarButton(overflow, true) && overflow.getAttribute("aria-expanded") === "false" && overflow.getAttribute("data-state") === "closed" && overflow.id && document.querySelectorAll('#' + CSS.escape(overflow.id)).length === 1 && (overflow.getAttribute("aria-label") ?? "").includes(title))
                    item.projectMenuOwner = true;
                const owner = { outer, row, button, overflow, item, group: section.group.kind };
                if (ambiguousProjects.has(opaque) || projectOwners.has(opaque)) {
                    const previous = projectOwners.get(opaque);
                    if (previous) {
                        previous.item.actionable = false;
                        delete previous.item.projectMenuOwner;
                    }
                    item.actionable = false;
                    delete item.projectMenuOwner;
                    projectOwners.delete(opaque);
                    ambiguousProjects.add(opaque);
                    partial = true;
                }
                else
                    projectOwners.set(opaque, owner);
                physicalProjects.push(owner);
                order.set(item, outer);
                section.group.items.push(item);
            }
        const anchors = boundedShown(nav, 'a[href]', 240);
        if (!anchors)
            partial = true;
        else
            for (const node of anchors) {
                if (!(node instanceof HTMLAnchorElement) || node.target && node.target !== "_self" || node.hasAttribute("download"))
                    continue;
                const route = routeOf(node.href);
                if (!route || route === "https://chatgpt.com/")
                    continue;
                // The current provider uses explicit interactive row anchors. Older
                // signed layouts without the exact history nav preserve their
                // previously admitted visible chat links as unclassified.
                if (historyNavs.length === 1 && !node.matches('a[data-interactive-row-link]'))
                    continue;
                const title = titleOf(node);
                if (!title) {
                    partial = true;
                    continue;
                }
                const id = new URL(route).pathname, pid = projectIdOf(route);
                const item = { id, title, kind: "chat", active: route === originRoute, ...(pid ? { projectId: pid } : {}) };
                const owners = physicalProjects.filter(owner => owner.outer.contains(node));
                let group;
                if (owners.length) {
                    if (owners.length !== 1 || owners[0].item.expanded !== true || pid !== owners[0].item.projectId) {
                        partial = true;
                        continue;
                    }
                    const children = owners[0].item.children ?? (owners[0].item.children = []);
                    if (!children.some(child => child.id === id))
                        children.push(item);
                }
                else {
                    if (node.closest('[data-sidebar-project-container-id][data-sidebar-project-kind]')) {
                        partial = true;
                        continue;
                    }
                    // Ordinary exact visible chat row, not a source or unrelated link.
                    if (historyNavs.length === 1) {
                        const owner = node.closest('[role="group"][data-sidebar-archive-chatgpt-id][data-sidebar-cycle-item]');
                        if (!node.closest('[data-thread-title-trigger]') || !owner || owner.getAttribute("data-sidebar-archive-chatgpt-id") !== id.split("/").at(-1)) {
                            partial = true;
                            continue;
                        }
                    }
                    group = sectionFor(node)?.group ?? fallbackGroup();
                    if (!group.items.some(value => value.id === id)) {
                        group.items.push(item);
                        order.set(item, node);
                    }
                }
                if (!links.has(id)) {
                    links.set(id, node);
                    conversations.push({ id, title, kind: "chat", active: item.active, ...(pid ? { projectId: pid } : {}), ...(group ? { group: group.label } : {}) });
                }
                if (conversations.length >= 120) {
                    partial = true;
                    break;
                }
            }
        // Project child pagination is a separate actual list-owned control,
        // not recent-history scrolling. Only the observed pinned-project
        // archive-list marker is admitted; do not guess other provider keys.
        for (const owner of projectOwners.values()) {
            const { item, outer } = owner;
            if (owner.group !== "pinned" || item.expanded !== true || item.actionable === false || !item.children?.length ||
                projectRouteOf(originRoute) && projectIdOf(originRoute) === item.projectId)
                continue;
            const lists = boundedShown(outer, '[data-sidebar-archive-list][role="list"]', 8);
            if (lists?.length !== 1)
                continue;
            const list = lists[0], marker = "chatgpt:pinned:" + item.projectId + ":threads";
            if (list.getAttribute("data-sidebar-archive-list") !== marker || list.closest('[data-sidebar-project-container-id][data-sidebar-project-kind]') !== outer ||
                ![item.title + " içindeki sohbetler", "Chats in " + item.title].includes(list.getAttribute("aria-label") ?? "") ||
                all(nav, '[data-sidebar-archive-list]').filter(candidate => candidate.getAttribute("data-sidebar-archive-list") === marker).length !== 1)
                continue;
            const children = boundedShown(list, 'a[data-interactive-row-link][href]', 120);
            if (!children?.length)
                continue;
            const ids = [];
            let valid = true;
            for (const node of children) {
                const route = node instanceof HTMLAnchorElement ? routeOf(node.href) : null;
                if (!route || projectIdOf(route) !== item.projectId || node.closest('[data-sidebar-project-container-id][data-sidebar-project-kind]') !== outer ||
                    node.closest('[data-sidebar-archive-list]') !== list || !(node instanceof HTMLAnchorElement) || node.hasAttribute("download") || node.target && node.target !== "_self") {
                    valid = false;
                    break;
                }
                const id = new URL(route).pathname, chat = /\/c\/([A-Za-z0-9_-]{8,160})$/u.exec(route)?.[1], row = node.closest('[role="group"][data-sidebar-archive-chatgpt-id][data-sidebar-cycle-item]');
                if (!chat || !row || !list.contains(row) || !node.closest('[data-thread-title-trigger]') || row.getAttribute("data-sidebar-archive-chatgpt-id") !== chat ||
                    links.get(id) !== node || ids.includes(id)) {
                    valid = false;
                    break;
                }
                ids.push(id);
            }
            if (!valid || ids.length !== item.children.length || !ids.every((id, i) => item.children[i]?.id === id))
                continue;
            const buttons = all(list, 'button.sidebar-page-button');
            if (buttons.length > 1)
                continue;
            let button = null, state = "at-end";
            if (buttons.length === 1) {
                const candidate = buttons[0], name = ownedCompactText(candidate, 100);
                if (!(candidate instanceof HTMLButtonElement) || !visible(candidate) || candidate.parentElement?.getAttribute("role") !== "listitem" ||
                    candidate.closest('[data-sidebar-archive-list]') !== list || candidate.getAttribute("type") !== "button" || candidate.getAttribute("data-color") !== "secondary" ||
                    candidate.getAttribute("data-variant") !== "ghost" || candidate.getAttribute("data-size") !== "xl" || candidate.getAttribute("data-optically-align") !== "start" ||
                    !["Daha fazla göster", "Show more"].includes(name) || [candidate.getAttribute("aria-label"), candidate.getAttribute("title")].filter(value => value !== null).some(value => clean(value, 100) !== name) ||
                    candidate.hasAttribute("aria-labelledby") || candidate.querySelector('a,area,[href],[xlink\\:href],button,input,select,textarea,form,[role="button"],[role="link"],[contenteditable="true"]') ||
                    candidate.closest('form,a,[href],[role="link"]') || ["form", "formaction", "formtarget", "formmethod", "formenctype", "formnovalidate", "target"].some(attr => candidate.hasAttribute(attr)))
                    continue;
                button = candidate;
                if (candidate.getAttribute("aria-disabled") === "false" && candidate.getAttribute("aria-busy") === "false" && safeSidebarButton(candidate))
                    state = "available";
                else if (candidate.getAttribute("aria-busy") === "true" || candidate.getAttribute("aria-disabled") === "true" || candidate.disabled)
                    state = "busy";
                else
                    continue;
            }
            if (conversations.length >= 120 || ids.length >= 120)
                state = "limit";
            owner.childPage = { list, button, ids, state };
            if (state !== "busy")
                item.childPagination = { state };
        }
        // Keep actual provider row order in each group (pinned may mix project
        // and chat rows). No alphabetical sorting or invented recency.
        for (const group of groups)
            group.items.sort((a, b) => {
                const first = order.get(a), second = order.get(b);
                if (!first || !second)
                    return 0;
                return first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : first === second ? 0 : 1;
            });
        const project = [...projectOwners.values()].find(owner => owner.item.active);
        // The project catalogue currently needs one visible admitted sidebar
        // owner to prove its page identity. Closing that owner's section on the
        // project home would strand the native panel; do not offer/dispatch
        // that one collapse until page identity has an independent proof.
        if (project && projectRouteOf(originRoute)) {
            const ownerSection = sectionFor(project.outer);
            if (ownerSection?.group.expanded === true) {
                ownerSection.group.actionable = false;
                groupOwners.delete("group:" + ownerSection.group.id);
            }
        }
        // History pagination is a native action on the provider's exact
        // rendered recent-history scroller, not an invented endpoint or a
        // generic scroll. All currently visible recent links must agree with
        // the individually admitted row identities and physical section.
        let history;
        const recentGroup = groups.find(group => group.kind === "recent");
        const recent = groupOwners.get("group:recent");
        const scrollers = historyNavs.length === 1 ? boundedShown(nav, 'div[data-app-action-sidebar-scroll]', 4) : null;
        const scroll = scrollers?.length === 1 && scrollers[0] instanceof HTMLDivElement ? scrollers[0] : null;
        const recentSection = recent?.heading.closest('section[data-sidebar-recents][data-app-action-sidebar-section][data-app-action-sidebar-section-collapsed]');
        const sectionMarker = Boolean(recentSection && recentSection.getAttribute("data-sidebar-recents") === "true" && recentSection.getAttribute("data-app-action-sidebar-section") === "" &&
            recentSection.getAttribute("data-app-action-sidebar-section-collapsed") === "false" && recentSection.getAttribute("data-app-action-sidebar-section-heading") === "Recents");
        const contained = Boolean(scroll && recentSection && recent && scroll.contains(recentSection) && recentSection.contains(recent.content) && recentSection.contains(recent.heading));
        const exactSections = scroll ? boundedShown(scroll, 'section[data-sidebar-recents="true"]', 4) : null;
        const uniqueSection = Boolean(recentSection && exactSections?.length === 1 && exactSections[0] === recentSection);
        const overflow = scroll ? getComputedStyle(scroll).overflowY : "";
        const recentAnchors = recent ? boundedShown(recent.content, 'a[data-interactive-row-link][href]', 240) : null;
        const recentRows = recent?.item.items.filter((item) => item.kind === "chat") ?? [];
        const ids = recentRows.map(item => item.id);
        // Reuse the exact same physical rows already admitted into this group
        // by sidebarProjection. Do not re-interpret an unrelated container ID
        // marker as a project without the actual paired project-kind marker.
        // Per-group instance ownership is stronger than matching equal URLs,
        // titles or the first globally mirrored anchor.
        const admittedRows = new Map();
        for (const item of recentRows) {
            const node = order.get(item);
            if (node)
                admittedRows.set(node, item.id);
        }
        const exact = recent ? recentAnchors?.map(node => {
            if (!(node instanceof HTMLAnchorElement) || node.hasAttribute("download") || node.target && node.target !== "_self" ||
                node.closest('[data-sidebar-project-container-id][data-sidebar-project-kind]'))
                return null;
            const admittedId = admittedRows.get(node), route = routeOf(node.href);
            if (!admittedId || !route || route === "https://chatgpt.com/" || new URL(route).pathname !== admittedId)
                return null;
            const owner = node.closest('[role="group"][data-sidebar-archive-chatgpt-id][data-sidebar-cycle-item]');
            if (!owner || !recent.content.contains(owner) || !node.closest('[data-thread-title-trigger]') || owner.getAttribute("data-sidebar-archive-chatgpt-id") !== admittedId.split("/").at(-1))
                return null;
            return admittedId;
        }) : null;
        const top = scroll?.scrollTop ?? 0, max = scroll ? scroll.scrollHeight - scroll.clientHeight : 0;
        const cap = conversations.length >= 120 || Boolean(recentAnchors && recentAnchors.length >= 120);
        const validMetrics = Boolean(scroll && scroll.clientHeight >= 2 && scroll.scrollHeight >= scroll.clientHeight && Number.isFinite(top) && top >= -1 && top <= max + 1 && Number.isFinite(max) && max >= 0);
        const ordered = Boolean(exact && exact.length === ids.length && exact.every((id, index) => id === ids[index]));
        const unique = Boolean(exact && exact.every(Boolean) && new Set(exact).size === exact.length);
        // At the display cap the unprojected suffix is deliberately not admitted;
        // report the cap only (never permit a scroll beyond it).
        const capSafe = Boolean(cap && exact && exact.length >= ids.length && ids.every((id, index) => exact[index] === id) && new Set(ids).size === ids.length);
        if (recent && recent.item.expanded && scroll && recentSection && sectionMarker && contained && uniqueSection && ["auto", "scroll"].includes(overflow) && validMetrics && (unique && ordered || capSafe)) {
            history = { scroller: scroll, section: recentSection, heading: recent.heading, content: recent.content, ids: ids.slice(),
                state: cap ? "limit" : max - top > 2 ? "available" : "at-end", top, max, ...(recentRows.length && order.get(recentRows.at(-1)) ? { lastAnchor: order.get(recentRows.at(-1)) } : {}) };
        }
        const bit = (value) => value ? 1 : 0;
        const metric = (value) => Math.min(999999, Math.max(0, Math.round(Number.isFinite(value) ? value : 0)));
        const rect = scroll?.getBoundingClientRect();
        // Static counts/geometry and positive structural gates only; never
        // include an account title, chat identifier, source text or selector.
        const historyDiagnostic = historyNavs.length === 1 ?
            "history-gate group=" + [bit(recentGroup), bit(recent), bit(recentGroup?.expanded)].join("/") +
                " scroll=" + [boundedCount(nav, 'div[data-app-action-sidebar-scroll]'), scrollers?.length ?? 999, bit(scroll)].join("/") +
                " section=" + [boundedCount(nav, 'section[data-sidebar-recents="true"]'), bit(recentSection), bit(sectionMarker), bit(contained), bit(uniqueSection)].join("/") +
                " metrics=" + [metric(rect?.width), metric(rect?.height), metric(scroll?.clientHeight), metric(scroll?.scrollHeight), metric(top), metric(max), bit(validMetrics)].join("/") +
                " rows=" + [recentAnchors?.length ?? 999, ids.length, exact?.filter(Boolean).length ?? 0, bit(unique), bit(ordered)].join("/") +
                " overflow=" + (["auto", "scroll"].includes(overflow) ? overflow : "other") + " state=" + (history?.state ?? "unavailable") : undefined;
        const diagnostic = (partial || groups.some(group => ["projects", "pinned"].includes(group.kind) && group.expanded && group.items.length === 0)) ?
            "project-gate nav=" + historyNavs.length + " out=" + boundedCount(sidebar, projectSelector) + "/" + boundedCount(nav, projectSelector) + "/" + (projectOuters?.length ?? 999) +
                " markers=" + boundedCount(nav, '[data-app-action-sidebar-project-row]') + "/" + boundedCount(nav, '[data-app-action-sidebar-project-id]') + "/" + boundedCount(nav, '[data-sidebar-project-container-id]') +
                " reject=" + [projectGate.section, projectGate.row, projectGate.identity, projectGate.button, projectGate.title, projectGate.textMissing, projectGate.textConflict, projectGate.ariaMissing, projectGate.ariaConflict, projectGate.extraConflict, projectGate.expanded].join("/") +
                " ok=" + projectGate.admitted : undefined;
        const workspace = workspaceProjection(sidebar, sections);
        const create = projectCreateOwner(sidebar) ?? undefined;
        return { links, conversations, projectOwners, groupOwners, history, create, sidebar: { groups, partial, ...(workspace.catalogue ? { workspace: workspace.catalogue } : {}), workspaceDiagnostic: workspace.diagnostic, ...(create ? { projectCreateAvailable: true } : {}), ...(history ? { pagination: { state: history.state } } : {}), ...(historyDiagnostic ? { historyDiagnostic } : {}), ...(world.__equinoxAssistantSidebarHistoryAction?.route === originRoute && world.__equinoxAssistantSidebarHistoryAction.document === docNonce ? { historyWakeDiagnostic: historyWakeDiagnostic(world.__equinoxAssistantSidebarHistoryAction) } : {}), ...(diagnostic ? { diagnostic } : {}), ...(project ? { projectPage: { id: project.item.id, title: project.item.title } } : {}) } };
    };
    const safeSidebarButton = (node, hoverAction = false) => node.isConnected && (controlShown(node) || hoverAction && semanticControlShown(node, true) && node.getBoundingClientRect().width >= 2 && node.getBoundingClientRect().height >= 2) && enabled(node) && !node.form &&
        !["submit", "reset"].includes((node.getAttribute("type") ?? "").toLowerCase()) && !node.closest('a,area,[href],[role="link"]') &&
        !["form", "formaction", "formtarget", "formmethod", "formenctype", "formnovalidate", "target"].some(attribute => node.hasAttribute(attribute));
    const sidebarContext = (projectDraft) => {
        if (document.readyState === "loading" || modalReason() || document.querySelector('form[data-logged-out]'))
            return null;
        const sidebars = shown(document, '#app-shell-sidebar');
        if (sidebars.length !== 1)
            return null;
        const sidebar = sidebars[0];
        if (!sidebar.querySelector('[data-sidebar-navigation-root],.sidebar-navigation'))
            return null;
        const forms = shown(document, 'form[data-chatgpt-composer]');
        if (forms.length > 1)
            return null;
        const form = forms[0], editors = form ? shown(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]') : [];
        const exactProjectDraft = Boolean(projectDraft && projectDraft.owner.document === docNonce && projectDraft.owner.route === originRoute && projectDraft.owner.form === form && projectDraft.owner.composer === editors[0] && exactText(editors[0]) === projectDraft.text && !editorHasObjects(editors[0]));
        if (form && (editors.length !== 1 || !emptyEditor(editors[0]) && !exactProjectDraft || outsideEditor(form, editors[0]) || stopButtons(form)?.length !== 0 ||
            form.querySelector(attachmentSelector) || all(form, 'input[type="file"]').some(node => Boolean(node.files?.length))))
            return null;
        if (!form && !projectRouteOf(originRoute) || !form && shown(document, '[contenteditable="true"],textarea').length)
            return null;
        const scope = transcriptOwner(originRoute).scope;
        const approvals = boundedShown(document, 'button,[data-testid*="approval"],iframe', 4096);
        if (!scope || !approvals || currentPairApproval(scope) || form && routeOf(location.href) && outerLayoutApproval(scope, form, sidebar) ||
            approvals.some(node => !sidebar.contains(node) && (node.matches('[data-testid*="approval"],iframe') || approvalLabel.test(label(node)))))
            return null;
        return sidebar;
    };
    const projectTabs = (main, projectId) => {
        const owners = new Map(), tabs = boundedShown(main, '[role="tab"]', 8);
        const panels = boundedShown(main, '[role="tabpanel"]', 8);
        if (tabs?.length !== 2 || panels?.length !== 1)
            return null;
        const cleanLabel = (node) => ownedCompactText(node, 100);
        const uniqueId = (id) => Boolean(id && document.querySelectorAll('#' + CSS.escape(id)).length === 1);
        for (const tab of tabs) {
            if (!(tab instanceof HTMLButtonElement) || tab.getAttribute("type") !== "button" || !safeSidebarButton(tab))
                return null;
            const name = cleanLabel(tab), explicit = tab.getAttribute("aria-label"), title = tab.getAttribute("title");
            if (explicit && explicit.trim() !== name || title && title.trim() !== name || tab.hasAttribute("aria-labelledby"))
                return null;
            const id = /^(?:Chats|Sohbetler)$/iu.test(name) ? "project-tab:chats" : /^(?:Sources|Kaynaklar)$/iu.test(name) ? "project-tab:sources" : null;
            const selected = tab.getAttribute("aria-selected"), panelId = tab.getAttribute("aria-controls")?.trim() ?? "";
            if (!id || owners.has(id) || !["true", "false"].includes(selected ?? "") || !uniqueId(tab.id) || !panelId || /\s/u.test(panelId))
                return null;
            owners.set(id, { projectId, main, button: tab, panelId, item: { id, label: name, selected: selected === "true" } });
        }
        const selected = [...owners.values()].filter(owner => owner.item.selected);
        const panel = panels[0];
        if (selected.length !== 1 || selected[0].panelId !== panel.id || !uniqueId(panel.id) || panel.getAttribute("aria-labelledby") !== selected[0].button.id ||
            [...owners.values()].some(owner => !owner.item.selected && (owner.panelId === panel.id || document.querySelectorAll('#' + CSS.escape(owner.panelId)).length !== 0)))
            return null;
        return { owners, panel, selected: selected[0] };
    };
    let projectPageGate = "sidebar-project-page-context";
    const projectPageContext = (projectDraft) => {
        const sidebar = sidebarContext(projectDraft);
        if (!sidebar || !projectRouteOf(originRoute)) {
            projectPageGate = "sidebar-project-page-context";
            return null;
        }
        const navigation = sidebarProjection(sidebar), project = navigation.sidebar.projectPage;
        const main = boundedShown(document, 'main[data-app-shell-main-surface="browser"]', 8);
        const headings = main?.length === 1 ? shown(main[0], 'h1') : [];
        if (!project) {
            projectPageGate = "sidebar-project-page-owner";
            return null;
        }
        if (main?.length !== 1) {
            projectPageGate = "sidebar-project-page-main";
            return null;
        }
        if (headings.length !== 1) {
            projectPageGate = "sidebar-project-page-heading";
            return null;
        }
        const heading = headings[0];
        const headingText = ownedCompactText(heading), explicit = heading.getAttribute("aria-label")?.replace(/\s+/gu, " ").trim();
        const title = heading.getAttribute("title")?.replace(/\s+/gu, " ").trim();
        if (!headingText || headingText !== project.title || explicit && explicit !== headingText || title && title !== headingText) {
            projectPageGate = "sidebar-project-page-title";
            return null;
        }
        if (heading.hasAttribute("aria-labelledby")) {
            const ids = (heading.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u).filter(Boolean);
            const values = ids.map(id => { const nodes = document.querySelectorAll('#' + CSS.escape(id)); return nodes.length === 1 && visible(nodes[0]) ? ownedCompactText(nodes[0]) : ""; });
            if (!ids.length || new Set(ids).size !== ids.length || values.some(value => !value) || values.join(" ") !== headingText) {
                projectPageGate = "sidebar-project-page-title";
                return null;
            }
        }
        const parent = navigation.projectOwners.get(project.id);
        if (!parent) {
            projectPageGate = "sidebar-project-page-owner";
            return null;
        }
        projectPageGate = "project-catalog";
        return { navigation, project, parent, main: main[0], tabs: projectTabs(main[0], project.id) };
    };
    const sameProjectComposer = (a, b) => a.document === b.document && a.route === b.route && a.projectId === b.projectId && a.title === b.title && a.main === b.main && a.row === b.row && a.form === b.form && a.composer === b.composer;
    let projectComposeGate = "project-compose-context";
    const projectComposer = (context, draft) => {
        projectComposeGate = "project-compose-context";
        if (!projectRouteOf(originRoute) || context.parent.item.projectId !== projectIdOf(originRoute) || context.project.id !== "project:" + context.parent.item.projectId || context.tabs?.selected.item.id !== "project-tab:chats")
            return null;
        projectComposeGate = "project-compose-unique-form";
        const forms = boundedShown(document, 'form[data-chatgpt-composer]', 8);
        if (forms?.length !== 1 || !(forms[0] instanceof HTMLFormElement))
            return null;
        const form = forms[0], self = (target) => !target || target.toLowerCase() === "_self";
        projectComposeGate = "project-compose-form-or-pending";
        if (!context.main.contains(form) || form.getAttribute("data-composer-placement") !== "home" || form.getAttribute("data-thread-find-composer") !== "true" ||
            form.hasAttribute("data-logged-out") || projectRouteOf(form.action) !== originRoute || !self(form.getAttribute("target")) || !self(document.querySelector("base[target]")?.getAttribute("target") ?? null) ||
            !["", "post"].includes((form.getAttribute("method") ?? "").toLowerCase()) || form.querySelector(attachmentSelector + ', [data-system-hint-type], [data-prompt-link-href], [aria-busy="true"]') ||
            all(form, 'input[type="file"]').some(node => Boolean(node.files?.length)) || stopButtons(form)?.length !== 0)
            return null;
        projectComposeGate = "project-compose-unique-editor";
        const editors = boundedShown(form, '[data-composer-markdown][contenteditable="true"][role="textbox"]', 8);
        if (editors?.length !== 1 || !(editors[0] instanceof HTMLElement))
            return null;
        projectComposeGate = "project-compose-editor-owner";
        const composer = editors[0], labels = [context.project.title + " içinde Yeni sohbet", context.project.title + " içinde yeni sohbet", "New chat in " + context.project.title];
        if (!labels.includes(composer.getAttribute("aria-label") ?? "") || composer.getAttribute("aria-multiline") !== "true" || !composer.closest('[data-composer-input][data-composer-input-variant="home"]') ||
            outsideEditor(form, composer) || editorHasObjects(composer) || knownHint(composer))
            return null;
        projectComposeGate = "project-compose-tool-active";
        const controls = boundedShown(form, 'button,[role="button"],[role="switch"],[role="checkbox"]', 128);
        if (!controls || controls.some(node => ["aria-pressed", "aria-selected", "aria-checked"].some(attr => node.getAttribute(attr) === "true") ||
            /^(?:Remove|Turn off|Disable|Kaldır|Devre dışı bırak)\s+|(?:\s+kaldır|\s+devre dışı bırak)$/iu.test(label(node))))
            return null;
        const owner = { document: docNonce, route: originRoute, projectId: context.project.id, title: context.project.title, main: context.main, row: context.parent.row, form, composer };
        projectComposeGate = "project-compose-draft-active";
        if (draft ? (!sameProjectComposer(draft.owner, owner) || exactText(composer) !== draft.text) : !emptyEditor(composer))
            return null;
        projectComposeGate = "project-compose-ready";
        return owner;
    };
    const projectSendLabel = (button) => {
        const normalize = (value) => value.trim().replace(/\s+/gu, " ");
        const names = [button.getAttribute("aria-label"), button.getAttribute("title")].filter((value) => value !== null).map(normalize);
        const refs = button.getAttribute("aria-labelledby");
        if (refs !== null) {
            const ids = refs.trim().split(/\s+/u);
            if (!ids.length || ids.length > 8 || ids.some(id => !id || id.length > 200))
                return false;
            const nodes = ids.map(id => document.querySelectorAll("#" + CSS.escape(id)));
            if (nodes.some(matches => matches.length !== 1))
                return false;
            names.push(normalize(nodes.map(matches => matches[0].textContent ?? "").join(" ")));
        }
        const rendered = normalize(button.innerText ?? "");
        if (rendered)
            names.push(rendered);
        return names.length > 0 && names.every(name => sendLabel.test(name));
    };
    const projectSubmitButton = (owner) => {
        const { form } = owner, buttons = boundedShown(form, 'button', 128);
        const sends = buttons?.filter(node => node instanceof HTMLButtonElement && (node.matches(sendSelector) || node.matches('[data-composer-body] button.bg-composer-primary[type="submit"]')));
        if (sends?.length !== 1 || !(sends[0] instanceof HTMLButtonElement))
            return null;
        const button = sends[0];
        if (button.type !== "submit" || button.form !== form || !form.contains(button) || !controlShown(button) || !enabled(button) || !projectSendLabel(button) ||
            button.closest('a,area,[href],[role="link"]') || ["form", "formaction", "formtarget", "formmethod", "formenctype", "formnovalidate", "target"].some(attr => button.hasAttribute(attr)) ||
            button.querySelector('a,area,[href],[role="link"],button,input,select,textarea,form,[contenteditable="true"],[role="button"]'))
            return null;
        return button;
    };
    const projectPageProjection = () => {
        const sidebar = document.querySelector("#app-shell-sidebar");
        if (!sidebar || document.readyState === "loading" || document.querySelector('form[data-logged-out]'))
            return { observation: base("loading", "provider-hydrating", originRoute) };
        const insertion = input.action?.kind === "send" && input.phase === "click" ? world.__equinoxAssistantProjectInsertion : undefined;
        const context = projectPageContext(insertion);
        const navigation = context?.navigation ?? sidebarProjection(sidebar), project = navigation.sidebar.projectPage;
        const verified = Boolean(context);
        if (context && project) {
            const { tabs, parent } = context;
            if (tabs) {
                project.tabs = [...tabs.owners.values()].map(owner => owner.item);
                if (tabs.selected.item.id === "project-tab:chats") {
                    const links = boundedShown(tabs.panel, 'a[href]', 120);
                    if (links)
                        for (const node of links) {
                            if (!(node instanceof HTMLAnchorElement) || node.target && node.target !== "_self" || node.hasAttribute("download"))
                                continue;
                            const target = routeOf(node.href);
                            if (!target || projectIdOf(target) !== parent.item.projectId)
                                continue;
                            const title = ownedCompactText(node);
                            if (!title || title.length > 200 || /[\u0000-\u001f\u007f]/u.test(title))
                                continue;
                            const id = new URL(target).pathname, child = { id, title, kind: "chat", active: false, projectId: parent.item.projectId };
                            const children = parent.item.children ?? (parent.item.children = []);
                            if (!children.some(value => value.id === id))
                                children.push(child);
                            if (!navigation.links.has(id)) {
                                navigation.links.set(id, node);
                                navigation.conversations.push(child);
                            }
                        }
                    else
                        navigation.sidebar.partial = true;
                }
                else {
                    // Actual Sources panel has one exact local Add source trigger.
                    // Open only the verified source menu; source creation, upload
                    // and connectors remain unavailable until separately proven.
                    const controls = boundedShown(tabs.panel, 'button,a[href],input,textarea,[role="button"],[role="link"],[role="listitem"],[role="menuitem"],[contenteditable="true"],iframe', 120);
                    const add = controls?.filter(node => node instanceof HTMLButtonElement && node.getAttribute("type") === "button" && node.getAttribute("aria-haspopup") === "menu" && /^(?:Add source|Kaynak ekle)$/iu.test(ownedCompactText(node, 100)));
                    const trigger = add?.length === 1 && add[0] instanceof HTMLButtonElement ? add[0] : null;
                    const addText = trigger ? ownedCompactText(trigger, 100) : "";
                    const menuAvailable = Boolean(trigger && addText && safeSidebarButton(trigger) && trigger.id && document.querySelectorAll('#' + CSS.escape(trigger.id)).length === 1 &&
                        trigger.getAttribute("aria-expanded") === "false" && trigger.getAttribute("data-state") === "closed" &&
                        [trigger.getAttribute("aria-label"), trigger.getAttribute("title")].filter(value => Boolean(value?.trim())).every(value => value.replace(/\s+/gu, " ").trim() === addText) && !trigger.hasAttribute("aria-labelledby"));
                    // A detached panel may return empty innerText despite a visible
                    // Add button. Only report visible-empty after bounded inspection
                    // proves no other rendered text/control outside this exact trigger.
                    let foreignText = false, visited = 0;
                    const check = (node, depth) => {
                        if (foreignText || node === trigger)
                            return;
                        if (++visited > 128 || depth > 12) {
                            foreignText = true;
                            return;
                        }
                        if (node.nodeType === Node.TEXT_NODE) {
                            if (!node.nodeValue?.trim())
                                return;
                            const parent = node.parentElement;
                            if (parent && !parent.closest('[hidden],[inert],[aria-hidden="true"],.sr-only') && paintedIsland(parent))
                                foreignText = true;
                            return;
                        }
                        if (!(node instanceof Element))
                            return;
                        if (node !== tabs.panel) {
                            const css = getComputedStyle(node);
                            if (node.matches('[hidden],[inert],[aria-hidden="true"],.sr-only') || css.display === "none" || css.visibility !== "visible" || css.opacity === "0" || css.clip !== "auto" || /^(?:inset\(50%|circle\(0)/u.test(css.clipPath))
                                return;
                        }
                        if (node.tagName.toLowerCase() === "svg") {
                            if (node.querySelector("text"))
                                foreignText = true;
                            return;
                        }
                        for (const child of node.childNodes)
                            check(child, depth + 1);
                    };
                    check(tabs.panel, 0);
                    const empty = Boolean(controls?.length === 1 && trigger && addText && !foreignText);
                    project.sourceCatalogue = { state: empty ? "empty" : "unavailable", addAvailable: false, ...(menuAvailable ? { menuAvailable: true } : {}) };
                }
            }
            else
                navigation.sidebar.partial = true;
        }
        const composerOwner = context ? projectComposer(context, insertion) : null;
        if (project) {
            project.canCompose = Boolean(composerOwner && !insertion);
            if (!project.canCompose)
                project.composeReason = projectComposeGate;
        }
        const observation = { ...base(verified ? "ready" : "provider", projectPageGate, originRoute), title: project?.title ?? "Project", canSend: Boolean(composerOwner && !insertion),
            conversations: navigation.conversations, sidebar: navigation.sidebar, identity: verified ? JSON.stringify([docNonce, originRoute, "project-catalog", project.id]) : null };
        if (!input.action && !input.readinessOnly) {
            world.__equinoxAssistantSidebarProjection = { route: originRoute, document: docNonce, owners: navigation.projectOwners, groups: navigation.groupOwners, ...(navigation.history ? { history: navigation.history } : {}), ...(navigation.create ? { create: navigation.create } : {}), ...(context?.tabs ? { tabs: context.tabs.owners } : {}) };
            if (composerOwner && !insertion)
                world.__equinoxAssistantProjectComposer = composerOwner;
            else
                delete world.__equinoxAssistantProjectComposer;
        }
        if (input.readinessOnly)
            return { observation, documentNonce: docNonce, ...(verified ? { navigationProof: { route: originRoute, document: docNonce } } : {}) };
        if (input.action) {
            const action = input.action;
            if (action.kind === "send") {
                const refuseProject = (reason, uncertain = false) => ({ observation, receipt: { outcome: uncertain ? "uncertain" : "refused", reason }, documentNonce: docNonce });
                const admitted = world.__equinoxAssistantProjectComposer;
                const originalLocation = location.href, liveDocument = document;
                const projectRouteLive = () => document === liveDocument && world.__equinoxAssistantAdapterDocument === docNonce && document.readyState !== "loading" &&
                    location.href === originalLocation && projectRouteOf(location.href) === originRoute && Boolean(input.expiresAt && Date.now() < input.expiresAt) &&
                    admitted?.form.ownerDocument === document && admitted.composer.ownerDocument === document;
                if (!context || !composerOwner || !admitted || !sameProjectComposer(admitted, composerOwner) || input.expected !== observation.identity || action.projectId !== admitted.projectId ||
                    !projectRouteLive() || !action.text.trim() || action.text.length > 12000)
                    return refuseProject("project-composer-unverified", input.phase === "click");
                if (input.phase === "insert") {
                    if (world.__equinoxAssistantProjectInsertion || !emptyEditor(admitted.composer))
                        return refuseProject("project-composer-draft-active");
                    admitted.composer.focus();
                    // Focus handlers can synchronously navigate or replace the
                    // composer. Recheck before inspecting the newly focused DOM,
                    // then immediately before the editing primitive.
                    if (!projectRouteLive())
                        return refuseProject("project-composer-changed");
                    const focused = projectPageContext(), fresh = focused ? projectComposer(focused) : null;
                    if (!fresh || !sameProjectComposer(admitted, fresh) || document.activeElement !== admitted.composer || !emptyEditor(admitted.composer) || !projectRouteLive())
                        return refuseProject("project-composer-changed");
                    // Standard browser editing, exactly as normal native send.
                    try {
                        if (!document.execCommand("insertText", false, action.text) || exactText(admitted.composer) !== action.text || editorHasObjects(admitted.composer))
                            return refuseProject("project-insertion-unconfirmed", true);
                    }
                    catch {
                        return refuseProject("project-insertion-unconfirmed", true);
                    }
                    world.__equinoxAssistantProjectInsertion = { owner: admitted, text: action.text };
                    return { observation, stage: "inserted", documentNonce: docNonce };
                }
                if (input.phase !== "click" || !insertion || !sameProjectComposer(admitted, insertion.owner) || insertion.text !== action.text || document.activeElement !== admitted.composer || exactText(admitted.composer) !== action.text)
                    return refuseProject("project-draft-changed", true);
                const send = projectSubmitButton(admitted);
                if (!send)
                    return { observation, stage: "waiting", documentNonce: docNonce };
                const freshContext = projectPageContext(insertion), fresh = freshContext ? projectComposer(freshContext, insertion) : null;
                if (!fresh || !sameProjectComposer(admitted, fresh) || projectSubmitButton(fresh) !== send || document.activeElement !== admitted.composer || !projectRouteLive())
                    return refuseProject("project-send-changed", true);
                // Preserve exact newly admitted project + prompt for SPA alias proof.
                world.__equinoxAssistantAliasAdmission = { document: docNonce, expiresAt: Date.now() + 15000, expectedText: action.text, projectId: context.parent.item.projectId };
                delete world.__equinoxAssistantProjectInsertion;
                delete world.__equinoxAssistantProjectComposer;
                send.click(); // exactly one dispatch; no guessed URL or retry
                return { observation, stage: "clicked", documentNonce: docNonce };
            }
            if (action.kind !== "open" || !verified || input.expected !== observation.identity || !input.expiresAt || Date.now() >= input.expiresAt ||
                projectRouteOf(location.href) !== originRoute)
                return { observation, receipt: { outcome: "refused", reason: "project-catalog-unavailable" } };
            const link = navigation.links.get(action.id), target = link ? routeOf(link.href) : null;
            if (!link || !visible(link) || !target || target !== "https://chatgpt.com" + action.id || link.target && link.target !== "_self" || link.hasAttribute("download"))
                return { observation, receipt: { outcome: "refused", reason: "conversation-unavailable" } };
            location.assign(target);
            return { observation, stage: "clicked", documentNonce: docNonce };
        }
        return { observation, documentNonce: docNonce };
    };
    // Dedicated read-only catalogue: no transcript, profile, model or
    // account settings payload. A canonical empty home and the exact existing
    // sidebar context gates must hold before projecting or admitting scroll.
    // Before a catalogue destination can replace the primary document, prove
    // the live composer is empty and idle using every editor/form, not just
    // visible composer candidates or the shell's prior ready snapshot.
    const historyCataloguePrimaryIdle = (sidebar) => {
        if (!sidebar.isConnected || sidebarContext() !== sidebar || document.readyState === "loading")
            return false;
        const forms = all(document, 'form[data-chatgpt-composer]'), editorSelector = '[contenteditable]:not([contenteditable="false"]),textarea,[role="textbox"]';
        const editors = all(document, editorSelector), fileInputs = all(document, 'input[type="file"]');
        if (forms.length > 1 || editors.length > 8 || fileInputs.length > 64 || fileInputs.some(node => !(node instanceof HTMLInputElement) || !node.files || node.files.length !== 0))
            return false;
        // An unmarked secondary text field can carry a draft even when hidden.
        // Never inspect its value, or assume an unknown field is harmless.
        if (document.querySelector('input:not([type="file"]):not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]),select'))
            return false;
        const potential = (node) => {
            if (!node.isConnected || node.closest('[hidden],.sr-only'))
                return false;
            let part = node, depth = 0;
            for (; part && depth < 24; part = part.parentElement, depth++) {
                const css = getComputedStyle(part);
                if (css.display === "none" || css.visibility !== "visible")
                    return false;
            }
            return true; // opacity, inert and zero geometry do not prove absence
        };
        const overlays = all(document, '[data-testid*="approval"],iframe,[role="dialog"],[role="alertdialog"],[role="menu"],dialog[open],[popover]:popover-open,[data-homepage-takeover]:not([data-homepage-takeover="false"]),[data-composer-expanded]:not([data-composer-expanded="false"])');
        const busyIslands = all(document, '[aria-busy="true"],[data-testid*="upload-progress"]');
        if (busyIslands.length > 128 || busyIslands.some(node => !sidebar.contains(node) && potential(node)))
            return false;
        const controls = all(document, 'button,[role="button"],[role="menuitem"]');
        const names = (node) => [node.getAttribute("aria-label") ?? "", node.getAttribute("title") ?? "", node instanceof HTMLElement ? node.innerText : "", node.textContent ?? "", label(node)].map(value => value.replace(/\s+/gu, " ").trim()).filter(Boolean);
        if (overlays.length > 128 || overlays.some(node => potential(node) || node.matches('dialog[open],[data-state="open"]')) || controls.length > 4096 ||
            controls.some(node => potential(node) && names(node).some(name => approvalLabel.test(name) || stopLabel.test(name))))
            return false;
        const project = projectRouteOf(originRoute) ? projectPageContext() : null;
        if (projectRouteOf(originRoute) && (!project || !project.tabs))
            return false;
        // A composer-free project Sources tab is a positively owned distinct
        // page; a missing ordinary composer is never treated as idle.
        if (!forms.length)
            return editors.length === 0 && Boolean(project?.tabs?.selected.item.id === "project-tab:sources");
        const form = forms[0], marked = all(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]');
        if (!(form instanceof HTMLFormElement) || !visible(form) || form.hasAttribute("data-logged-out") || marked.length !== 1 || !(marked[0] instanceof HTMLElement) || editors.length !== 1 || editors[0] !== marked[0] || !visible(marked[0]) || !emptyEditor(marked[0]))
            return false;
        const editor = marked[0];
        if (project) {
            const labels = [project.project.title + " içinde Yeni sohbet", project.project.title + " içinde yeni sohbet", "New chat in " + project.project.title];
            const wrapper = editor.closest('[data-composer-input][data-composer-input-variant="home"]');
            if (!project.main.contains(form) || form.getAttribute("data-composer-placement") !== "home" || form.getAttribute("data-thread-find-composer") !== "true" ||
                projectRouteOf(form.action) !== originRoute || !wrapper || !form.contains(wrapper) || editor.getAttribute("aria-multiline") !== "true" || !labels.includes(editor.getAttribute("aria-label") ?? ""))
                return false;
        }
        else if (!routeOf(originRoute) || !form.closest("main"))
            return false;
        const pending = attachmentSelector + ', [aria-busy="true"],[data-testid*="upload-progress"],[data-testid="stop-button"],[data-testid="stop-generating-button"],[data-system-hint-type],[data-prompt-link-href],[data-inline-selection-pill],[app-mention-name]';
        if (form.matches(pending) || form.querySelector(pending) || stopButtons(form)?.length !== 0)
            return false;
        const fields = all(form, 'input,textarea,select,[contenteditable]:not([contenteditable="false"])');
        if (fields.length > 64 || fields.some(node => node !== editor && (!(node instanceof HTMLInputElement) || node.type !== "file" || node.form !== form || !node.files || node.files.length !== 0)))
            return false;
        const buttons = all(form, 'button,[role="button"],[role="switch"],[role="checkbox"]');
        const removing = /^(?:Remove|Turn off|Disable|Kaldır|Devre dışı bırak)\s+|(?:\s+kaldır|\s+devre dışı bırak)$/iu;
        if (buttons.length > 128 || buttons.some(node => ["aria-pressed", "aria-selected", "aria-checked"].some(attr => node.getAttribute(attr) === "true") ||
            names(node).some(name => removing.test(name) || approvalLabel.test(name) || stopLabel.test(name)) ||
            node.matches('[data-composer-body] button.bg-composer-primary') && !node.matches(sendSelector) && !names(node).some(name => sendLabel.test(name) || voiceLabel.test(name))))
            return false;
        return true;
    };
    if (input.historyCatalogueOpen) {
        const request = input.historyCatalogueOpen, observation = base("provider", "sidebar-history-catalogue-open", originRoute);
        const refuse = () => ({ observation, documentNonce: docNonce, receipt: { outcome: "refused", reason: "sidebar-history-catalogue-stale" } });
        if (input.expectedRoute !== originRoute || request.document !== docNonce || !input.expiresAt || Date.now() >= input.expiresAt || !request.baseline.length)
            return refuse();
        const sidebar = sidebarContext(), projection = sidebar ? sidebarProjection(sidebar) : null;
        const groups = projection?.sidebar.groups.filter(group => group.kind === "recent" && group.expanded === true);
        const rows = groups?.length === 1 ? groups[0].items : [];
        const target = routeOf("https://chatgpt.com" + request.id);
        if (!target || target === originRoute || target !== "https://chatgpt.com" + request.id || rows.length !== request.baseline.length || rows.some((row, index) => row.kind !== "chat" || row.id !== request.baseline[index]?.id || row.title !== request.baseline[index]?.title))
            return refuse();
        // The main process holds the separate exact offscreen catalogue token.
        // This fixed primary document gate only navigates; no row mutation or
        // unknown provider control is invoked.
        if (!sidebar || !historyCataloguePrimaryIdle(sidebar) || navigationRouteOf(location.href) !== originRoute || world.__equinoxAssistantAdapterDocument !== docNonce || Date.now() >= input.expiresAt)
            return refuse();
        location.assign(target);
        return { observation, documentNonce: docNonce, stage: "clicked" };
    }
    if (input.historyCatalogueOnly) {
        const result = (historyCatalogue, historyCatalogueDiagnostic) => ({ observation: base("provider", "sidebar-history-catalogue", originRoute), documentNonce: docNonce, ...(historyCatalogue ? { historyCatalogue } : {}), ...(historyCatalogueDiagnostic ? { historyCatalogueDiagnostic } : {}) });
        if (originRoute !== "https://chatgpt.com/" || input.expectedRoute !== originRoute || !input.expiresAt || Date.now() >= input.expiresAt)
            return result(undefined, "route");
        const sidebar = sidebarContext();
        if (!sidebar)
            return result(undefined, "sidebar");
        // Also refuse any visible or hidden nonempty composer draft; a new
        // catalogue must not act as an alternate path around the primary draft.
        const forms = all(document, 'form[data-chatgpt-composer]');
        if (forms.length !== 1 || all(forms[0], '[contenteditable="true"][role="textbox"]').length !== 1 ||
            !emptyEditor(all(forms[0], '[contenteditable="true"][role="textbox"]')[0]) ||
            all(forms[0], '[contenteditable="true"][role="textbox"]').some(node => Boolean(node.textContent?.trim() || node.innerText?.trim())) ||
            document.querySelector('[data-message-author-role],[data-turn-key]'))
            return result(undefined, "idle");
        const projection = sidebarProjection(sidebar), owner = projection.history;
        const recent = projection.sidebar.groups.filter(group => group.kind === "recent");
        if (!owner || recent.length !== 1 || recent[0].expanded !== true)
            return result(undefined, "owner");
        const rows = recent[0].items.filter((item) => item.kind === "chat").map(item => ({ id: item.id, title: item.title }));
        const physical = boundedShown(owner.content, 'a[data-interactive-row-link][href]', 240);
        if (!rows.length || rows.length !== owner.ids.length || !physical || physical.length < rows.length || rows.some((row, index) => {
            if (row.id !== owner.ids[index] || !row.title || row.title.length > 300 || /[\u0000-\u001f\u007f]/u.test(row.title))
                return true;
            const anchor = physical[index];
            return !(anchor instanceof HTMLAnchorElement) || routeOf(anchor.href) !== "https://chatgpt.com" + row.id || ownedCompactText(anchor, 300) !== row.title ||
                [anchor.getAttribute("aria-label"), anchor.getAttribute("title")].filter(value => Boolean(value?.trim())).some(value => value.replace(/\s+/gu, " ").trim() !== row.title) ||
                anchor.hasAttribute("aria-labelledby");
        }))
            return result(undefined, "rows");
        world.__equinoxAssistantSidebarProjection = { route: originRoute, document: docNonce, owners: projection.projectOwners, groups: projection.groupOwners, history: owner };
        return result({ rows, state: owner.state });
    }
    if (input.sidebarHistory) {
        const request = input.sidebarHistory, result = (status, action, notifyAvailable = false) => ({ observation: base("provider", "sidebar-history", originRoute), sidebarHistory: { status, ...(action ? { diagnostic: historyWakeDiagnostic(action),
                    frameUnavailable: !action.frame && action.observer === 0 && action.trusted === 0 } : {}), ...(notifyAvailable ? { notifyAvailable: true } : {}) }, documentNonce: docNonce });
        if (input.expectedRoute !== originRoute || request.document !== docNonce || !input.expiresAt || Date.now() >= input.expiresAt)
            return result("refused");
        const sidebar = sidebarContext(), projection = sidebar ? sidebarProjection(sidebar) : null;
        if (request.projectId !== undefined) {
            const id = request.projectId;
            if (!/^project:g-p-[a-f0-9]{32}$/u.test(id) || !projection)
                return result("refused");
            const fresh = projection.projectOwners.get(id), page = fresh?.childPage;
            const sameProject = (owner) => Boolean(fresh && fresh.outer === owner.outer && fresh.row === owner.row && fresh.button === owner.button &&
                fresh.group === owner.group && fresh.item.title === owner.item.title && fresh.item.expanded === true);
            const sameOwner = (owner, old) => Boolean(sameProject(owner) && page?.list === old.list);
            if (request.operation === "verify") {
                const pending = world.__equinoxAssistantProjectChildAction;
                if (!pending || pending.route !== originRoute || pending.document !== docNonce || pending.id !== id || !sameProject(pending.owner) ||
                    navigationRouteOf(location.href) !== originRoute || Date.now() >= input.expiresAt)
                    return result("refused");
                if (!page)
                    return pending.page.list.isConnected && fresh.outer.contains(pending.page.list) ? result("waiting") : result("refused");
                if (!sameOwner(pending.owner, pending.page))
                    return result("refused");
                const previous = pending.page.ids;
                if (page.ids.length > previous.length && previous.every((value, index) => page.ids[index] === value) && new Set(page.ids).size === page.ids.length)
                    return result("confirmed");
                if (page.ids.length !== previous.length || !previous.every((value, index) => page.ids[index] === value))
                    return result("refused");
                return page.state === "at-end" ? result("at-end") : result("waiting");
            }
            const prior = world.__equinoxAssistantSidebarProjection, original = prior?.owners.get(id), old = original?.childPage;
            if (request.operation !== "scroll" || !prior || prior.route !== originRoute || prior.document !== docNonce || !original || !old || !fresh || !page || !sameOwner(original, old) ||
                old.state !== "available" || page.state !== "available" || !page.button || page.button !== old.button || !safeSidebarButton(page.button) ||
                old.ids.length !== page.ids.length || !old.ids.every((value, index) => page.ids[index] === value) || (routeOf(location.href) ?? projectRouteOf(location.href)) !== originRoute ||
                Date.now() >= input.expiresAt || world.__equinoxAssistantAdapterDocument !== docNonce)
                return result("refused");
            world.__equinoxAssistantProjectChildAction = { route: originRoute, document: docNonce, id, owner: fresh, page };
            delete original.childPage; // consume exact admission; no replay
            page.button.click();
            return result("dispatched");
        }
        const fresh = projection?.history;
        const same = (owner) => Boolean(fresh && owner.scroller === fresh.scroller && owner.section === fresh.section && owner.heading === fresh.heading && owner.content === fresh.content);
        if (request.operation === "verify" || request.operation === "notify") {
            const admitted = world.__equinoxAssistantSidebarHistoryAction;
            if (!admitted || admitted.route !== originRoute || admitted.document !== docNonce || !same(admitted.owner) || !fresh)
                return result("refused", admitted);
            const previous = admitted.owner.ids;
            if (fresh.ids.length > previous.length && previous.every((id, index) => fresh.ids[index] === id)) {
                admitted.cleanup();
                return result("confirmed", admitted);
            }
            if (fresh.ids.length !== previous.length || !previous.every((id, index) => fresh.ids[index] === id)) {
                admitted.cleanup();
                return result("refused", admitted);
            }
            const atEnd = fresh.state === "at-end" && fresh.top >= admitted.owner.max - 2 && fresh.max === admitted.owner.max;
            const notifyAvailable = atEnd && Date.now() - admitted.started >= 400 && !admitted.notified && admitted.events === 0 && !admitted.frame && admitted.observer === 0;
            if (request.operation === "notify") {
                if (!notifyAvailable)
                    return result("refused", admitted);
                // Detached Chromium can update actual scrollTop without producing
                // any scroll event, rAF or IntersectionObserver frame. Notify only
                // the same physically moved scroller once, after proving ZERO
                // events/frames. This is not a second scroll or a private endpoint,
                // and success still requires actual new admitted history rows.
                admitted.notified = true;
                fresh.scroller.dispatchEvent(new Event("scroll", { bubbles: false, cancelable: false }));
                return result("dispatched", admitted);
            }
            return atEnd ? result("at-end", admitted, notifyAvailable) : result("waiting", admitted);
        }
        const prior = world.__equinoxAssistantSidebarProjection;
        const original = prior?.history;
        if (request.operation !== "scroll" || !prior || prior.route !== originRoute || prior.document !== docNonce || !original || !fresh || !same(original) ||
            original.state !== "available" || fresh.state !== "available" || original.max !== fresh.max || Math.abs(original.top - fresh.top) > 1 ||
            original.ids.length !== fresh.ids.length || !original.ids.every((id, index) => fresh.ids[index] === id))
            return result("refused");
        world.__equinoxAssistantSidebarHistoryAction?.cleanup();
        let observer, frame, timer, cleaned = false;
        const action = { route: originRoute, document: docNonce, owner: fresh, started: Date.now(), events: 0, trusted: 0, observer: 0, hit: false, frame: false, notified: false, cleanup: () => {
                if (cleaned)
                    return;
                cleaned = true;
                fresh.scroller.removeEventListener("scroll", onScroll);
                observer?.disconnect();
                if (frame !== undefined)
                    cancelAnimationFrame(frame);
                if (timer !== undefined)
                    clearTimeout(timer);
            } };
        const onScroll = (event) => { if (event.target === fresh.scroller) {
            action.events++;
            if (event.isTrusted)
                action.trusted++;
        } };
        fresh.scroller.addEventListener("scroll", onScroll, { passive: true });
        frame = requestAnimationFrame(() => { action.frame = true; });
        if (fresh.lastAnchor && fresh.scroller.contains(fresh.lastAnchor) && typeof IntersectionObserver === "function") {
            observer = new IntersectionObserver(entries => { action.observer++; if (entries.some(entry => entry.isIntersecting))
                action.hit = true; }, { root: fresh.scroller });
            observer.observe(fresh.lastAnchor);
        }
        timer = setTimeout(action.cleanup, 7000);
        world.__equinoxAssistantSidebarHistoryAction = action;
        delete prior.history; // Consume this exact scroll admission before dispatch.
        fresh.scroller.scrollTop = fresh.max;
        return result("dispatched", action);
    }
    // Preserve the actual idle composer/transcript owner at admission.
    // A provider modal may apply aria-hidden to its background; that is not
    // authority to ignore newly appeared working, draft or approval controls.
    const createIdleCapture = (sidebar) => {
        if (sidebarContext() !== sidebar)
            return null;
        const scope = transcriptOwner(originRoute).scope, forms = boundedShown(document, 'form[data-chatgpt-composer]', 8);
        if (!scope || !forms || forms.length > 1)
            return null;
        const form = forms[0] instanceof HTMLFormElement ? forms[0] : null;
        if (projectRouteOf(originRoute)) {
            const context = projectPageContext();
            if (!context)
                return null;
            if (form) {
                const project = projectComposer(context);
                if (!project || project.form !== form)
                    return null;
                return { sidebar, scope, form, editor: project.composer, project };
            }
            return context.tabs?.selected.item.id === "project-tab:sources" ? { sidebar, scope, form: null, editor: null } : null;
        }
        if (!form || routeOf(form.action) !== originRoute || form.target && form.target !== "_self")
            return null;
        const editors = boundedShown(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]', 8);
        if (editors?.length !== 1 || !(editors[0] instanceof HTMLElement) || !emptyEditor(editors[0]))
            return null;
        return { sidebar, scope, form, editor: editors[0] };
    };
    const createIdleStill = (proof, ownDialog, retainedClosedMenu) => {
        if (!proof.sidebar.isConnected || proof.scope instanceof Element && !proof.scope.isConnected || document.querySelector('form[data-logged-out]'))
            return false;
        const own = (node) => Boolean(ownDialog && (node === ownDialog || ownDialog.contains(node)) || retainedClosedMenu?.matches('[role="menu"][data-radix-menu-content][data-state="closed"]') && (node === retainedClosedMenu || retainedClosedMenu.contains(node)));
        // Geometrically present background controls remain relevant even when
        // the verified modal temporarily aria-hides/inerts its siblings.
        const painted = (node) => {
            if (!node.isConnected || node.closest('[hidden],.sr-only'))
                return false;
            const rect = node.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0)
                return false;
            for (let p = node, depth = 0; p && depth < 18; p = p.parentElement, depth++) {
                const style = getComputedStyle(p);
                if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0)
                    return false;
            }
            return true;
        };
        const popupNodes = document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-homepage-takeover]:not([data-homepage-takeover="false"]),[data-composer-expanded]:not([data-composer-expanded="false"])');
        if (popupNodes.length > 128 || Array.from(popupNodes).some(n => !own(n) && painted(n)))
            return false;
        const forms = Array.from(document.querySelectorAll('form[data-chatgpt-composer]')).filter(n => !own(n));
        if (forms.length !== (proof.form ? 1 : 0) || proof.form && forms[0] !== proof.form)
            return false;
        const { form, editor, project } = proof;
        // Every editor can carry a draft even while CSS/aria-hidden or a
        // modal hides it. The sole positively admitted editor is the ONLY
        // exempt nonfile editor; containment in the composer is not blanket
        // authority for additional textareas/contenteditable fields.
        const editorNodes = Array.from(document.querySelectorAll('[contenteditable="true"],[contenteditable="plaintext-only"],textarea,[role="textbox"]')).filter(n => !own(n));
        if (editorNodes.length > 64 || editorNodes.some(n => n !== editor))
            return false;
        const draftMarkers = Array.from(document.querySelectorAll('[data-composer-markdown],[data-composer-draft],[data-provider-draft],[data-chatgpt-draft],[data-draft-text],[data-inline-selection-pill],[app-mention-name],[data-system-hint-type],[data-prompt-link-href]')).filter(n => !own(n));
        if (draftMarkers.length > 128 || draftMarkers.some(n => n !== editor || n.matches('[data-composer-draft],[data-provider-draft],[data-chatgpt-draft],[data-draft-text],[data-inline-selection-pill],[app-mention-name],[data-system-hint-type],[data-prompt-link-href]')))
            return false;
        if (form) {
            const editors = form.querySelectorAll('#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]');
            const inputs = form.querySelectorAll('input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"]');
            if (inputs.length > 64 || Array.from(inputs).some(n => n !== editor && (!(n instanceof HTMLInputElement) || n.type !== "file" || n.files === null || n.files.length !== 0)))
                return false;
            if (!editor || !form.isConnected || !editor.isConnected || !form.contains(editor) || editors.length !== 1 || editors[0] !== editor || !emptyEditor(editor) ||
                navigationRouteOf(form.action) !== originRoute || form.target && form.target !== "_self" || document.querySelector('base[target]:not([target="_self"])') ||
                form.querySelector(attachmentSelector + ', [data-system-hint-type], [data-prompt-link-href], [aria-busy="true"]') ||
                all(form, 'input[type="file"]').some(node => Boolean(node.files?.length)))
                return false;
            if (project && (project.route !== originRoute || project.document !== docNonce || project.form !== form || project.composer !== editor || !project.main.isConnected || !project.main.contains(form) ||
                !project.row.isConnected || projectRouteOf(form.action) !== originRoute || form.getAttribute("data-composer-placement") !== "home" || form.getAttribute("data-thread-find-composer") !== "true" ||
                editor.getAttribute("aria-multiline") !== "true" || !editor.closest('[data-composer-input][data-composer-input-variant="home"]') ||
                ![project.title + " içinde Yeni sohbet", project.title + " içinde yeni sohbet", "New chat in " + project.title].includes(editor.getAttribute("aria-label") ?? "")))
                return false;
            const controls = form.querySelectorAll('button,[role="button"],[role="switch"],[role="checkbox"]');
            if (controls.length > 128 || Array.from(controls).some(n => {
                if (!painted(n))
                    return false;
                if (n.matches('button[data-testid="stop-button"],button[data-testid="stop-generating-button"]') || stopLabel.test(label(n)) ||
                    ["aria-pressed", "aria-selected", "aria-checked"].some(attr => n.getAttribute(attr) === "true") ||
                    /^(?:Remove|Turn off|Disable|Kaldır|Devre dışı bırak)\s+|(?:\s+kaldır|\s+devre dışı bırak)$/iu.test(label(n)))
                    return true;
                if (n.matches('[data-composer-body] button.bg-composer-primary') && !n.matches(sendSelector) && !sendLabel.test(label(n)) && !voiceLabel.test(label(n)) && !n.hasAttribute("aria-haspopup") && !label(n)) {
                    const path = n.querySelector('svg[viewBox="0 0 20 20"] path');
                    if (path)
                        try {
                            const r = path.getBBox();
                            if (r.x >= 4 && r.x <= 5.5 && r.y >= 4 && r.y <= 5.5 && r.width >= 10 && r.width <= 12 && r.height >= 10 && r.height <= 12 && Math.abs(r.width - r.height) <= 1)
                                return true;
                        }
                        catch {
                            return true;
                        }
                }
                return false;
            }))
                return false;
        }
        else if (editor || editorNodes.length)
            return false;
        const controls = document.querySelectorAll('button,[role="button"],[role="menuitem"],[data-testid*="approval"],iframe,input:not([type="hidden"]),select,textarea');
        if (controls.length > 4096 || Array.from(controls).some(n => !own(n) && !proof.sidebar.contains(n) && !form?.contains(n) && painted(n) &&
            (approvalLabel.test(label(n)) || n.matches('[data-testid*="approval"],iframe,input:not([type="hidden"]),select,textarea'))))
            return false;
        return true;
    };
    if (input.projectCreate) {
        const request = input.projectCreate, result = (status, reason, baselineIds) => ({ observation: base("provider", "project-create", originRoute), projectCreate: { status, ...(reason ? { reason } : {}), ...(baselineIds ? { baselineIds } : {}) }, documentNonce: docNonce });
        if (input.expectedRoute !== originRoute || request.document !== docNonce || !input.expiresAt || Date.now() >= input.expiresAt)
            return result("refused", "project-create-document");
        const prior = world.__equinoxAssistantSidebarProjection, stored = world.__equinoxAssistantProjectCreate;
        if (request.operation === "open") {
            const sidebar = sidebarContext(), original = prior?.create, fresh = sidebar ? projectCreateOwner(sidebar) : null;
            if (!sidebar || !prior || prior.route !== originRoute || prior.document !== docNonce || !original || !fresh || original.button !== fresh.button || original.sidebar !== fresh.sidebar || original.nav !== fresh.nav ||
                stored && !stored.cancelled && !stored.submitted || shown(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]').length)
                return result("refused", "project-create-owner");
            const idle = createIdleCapture(sidebar);
            if (!idle || !createIdleStill(idle, null))
                return result("refused", "project-create-idle");
            const baseline = Array.from(sidebar.querySelectorAll('[data-sidebar-project-container-id][data-sidebar-project-kind="local"]'));
            if (baseline.length > 96)
                return result("refused", "project-create-catalogue");
            const ids = baseline.map(n => n.getAttribute("data-sidebar-project-container-id") ?? "");
            if (ids.some(id => !/^project:g-p-[a-f0-9]{32}$/u.test(id)) || new Set(ids).size !== ids.length)
                return result("refused", "project-create-catalogue");
            world.__equinoxAssistantProjectCreate = { route: originRoute, document: docNonce, owner: fresh, baselineIds: ids, idle };
            fresh.button.click();
            return result("dispatched", undefined, ids);
        }
        if (!stored || stored.route !== originRoute || stored.document !== docNonce || !stored.owner.button.isConnected || !stored.owner.sidebar.contains(stored.owner.button) ||
            document.querySelectorAll('[data-app-action-sidebar-project-create]').length !== 1 || document.querySelector('[data-app-action-sidebar-project-create]') !== stored.owner.button)
            return result("refused", "project-create-owner");
        const popups = shown(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]');
        if (request.operation === "verify-close") {
            if (stored.submitted)
                return result("refused", "project-create-submitted");
            const fresh = projectCreateOwner(stored.owner.sidebar);
            return !popups.length && fresh?.button === stored.owner.button ? result("confirmed") : result("waiting", "project-create-close");
        }
        if (stored.submitted || stored.cancelled)
            return result("refused", "project-create-already-dispatched");
        const d = popups[0];
        if (!popups.length)
            return result("waiting", "project-create-dialog");
        if (popups.length !== 1 || !(d instanceof HTMLElement) || d.getAttribute("role") !== "dialog" || d.getAttribute("aria-modal") !== "true" || d.getAttribute("data-state") !== "open" ||
            !d.id || document.querySelectorAll('#' + CSS.escape(d.id)).length !== 1 || stored.dialog && stored.dialog !== d)
            return result("refused", "project-create-dialog");
        const ref = d.getAttribute("aria-labelledby") ?? "", headings = ref && !/\s/u.test(ref) ? document.querySelectorAll('#' + CSS.escape(ref)) : [];
        const h = headings[0];
        if (headings.length !== 1 || !h || !d.contains(h) || h.tagName !== "H2" || !visible(h) || !["Proje oluştur", "Create project"].includes(ownedCompactText(h, 100)))
            return result("refused", "project-create-heading");
        const normalizeLabel = (x) => x.replace(/\s+/gu, " ").trim();
        const labelAgrees = (node, expected) => {
            if (!expected)
                return false;
            for (const attr of ["aria-label", "title"]) {
                const value = node.getAttribute(attr);
                if (value !== null && normalizeLabel(value) !== expected)
                    return false;
            }
            const linked = node.getAttribute("aria-labelledby");
            if (linked !== null) {
                const ids = linked.trim().split(/\s+/u).filter(Boolean);
                if (!ids.length || ids.length > 4 || new Set(ids).size !== ids.length)
                    return false;
                const texts = [];
                for (const id of ids) {
                    const found = document.querySelectorAll("#" + CSS.escape(id));
                    if (found.length !== 1 || !d.contains(found[0]) || !visible(found[0]))
                        return false;
                    const value = normalizeLabel(ownedCompactText(found[0], 100) || found[0].textContent || "");
                    if (!value)
                        return false;
                    texts.push(value);
                }
                if (texts.join(" ") !== expected)
                    return false;
            }
            return true;
        };
        const forms = d.querySelectorAll("form"), form = forms[0], fields = d.querySelectorAll("input,textarea,select,[contenteditable=true]"), field = fields[0];
        const safeForm = () => form instanceof HTMLFormElement && !["action", "method", "target", "enctype", "name", "novalidate"].some(attr => form.hasAttribute(attr)) && !form.noValidate && form.method === "get" && !form.target &&
            form.enctype === "application/x-www-form-urlencoded" && navigationRouteOf(form.action) === originRoute && !document.querySelector('base[target]:not([target="_self"])') &&
            !form.querySelector('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]');
        if (forms.length !== 1 || !(form instanceof HTMLFormElement) || !safeForm() || fields.length !== 1 || !(field instanceof HTMLInputElement) || field.form !== form ||
            field.getAttribute("type") !== "text" || field.getAttribute("name") !== "project-name" || !field.id || document.querySelectorAll('#' + CSS.escape(field.id)).length !== 1 || field.maxLength !== -1 ||
            field.disabled || field.readOnly || !controlShown(field) || field.parentElement?.tagName !== "DIV" ||
            stored.form && stored.form !== form || stored.field && stored.field !== field)
            return result("refused", "project-create-form");
        const labels = Array.from(field.labels ?? []), associated = labels[0];
        const fieldLabel = associated ? ownedCompactText(associated, 100) || (!associated.children.length && associated.childNodes.length === 1 && associated.firstChild?.nodeType === Node.TEXT_NODE ? normalizeLabel(associated.firstChild.nodeValue ?? "") : "") : "";
        if (labels.length !== 1 || !associated || associated.control !== field || associated.htmlFor !== field.id || !form.contains(associated) || !visible(associated) || !["Project name", "Proje adı"].includes(fieldLabel) || !labelAgrees(associated, fieldLabel) || !labelAgrees(field, fieldLabel))
            return result("refused", "project-create-name");
        const buttons = shown(d, "button").filter(n => n instanceof HTMLButtonElement);
        const actionSafe = (b) => !b.matches('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') && !b.closest('a,area,[href],[role=link]') && !b.querySelector('button,a[href],input,select,textarea,[role=button]');
        const icon = buttons.filter(b => b.form === form && b.type === "button" && b.getAttribute("aria-haspopup") === "dialog" && ["Yeni proje için simgeyi ve rengi değiştir", "Change icon and color for new project", "Change icon and color for the new project"].includes(b.getAttribute("aria-label") ?? "") && labelAgrees(b, b.getAttribute("aria-label") ?? "") && actionSafe(b));
        const memory = buttons.filter(b => b.form === form && b.type === "button" && b.getAttribute("aria-haspopup") === "menu" && b.getAttribute("aria-expanded") === "false" && b.getAttribute("data-state") === "closed" && ["Default memory", "Varsayılan bellek"].includes(ownedCompactText(b, 100)) && labelAgrees(b, ownedCompactText(b, 100)) && actionSafe(b));
        const submit = buttons.filter(b => b.form === form && b.type === "submit" && ["Create project", "Proje oluştur"].includes(ownedCompactText(b, 100)) && !b.hasAttribute("aria-haspopup") && labelAgrees(b, ownedCompactText(b, 100)) && actionSafe(b));
        const close = buttons.filter(b => !b.form && b.type === "button" && !form.contains(b) && ["Close dialog", "İletişim kutusunu kapat"].includes(label(b)) && labelAgrees(b, label(b)) && !b.hasAttribute("aria-haspopup") && actionSafe(b));
        if (buttons.length !== 4 || icon.length !== 1 || memory.length !== 1 || submit.length !== 1 || close.length !== 1 || stored.icon && stored.icon !== icon[0] || stored.memory && stored.memory !== memory[0] ||
            stored.submit && stored.submit !== submit[0] || stored.close && stored.close !== close[0])
            return result("refused", "project-create-controls");
        const create = submit[0], dismiss = close[0];
        if (!stored.dialog) {
            if (field.value !== "" || !create.disabled)
                return result("refused", "project-create-draft");
            stored.dialog = d;
            stored.form = form;
            stored.field = field;
            stored.icon = icon[0];
            stored.memory = memory[0];
            stored.submit = create;
            stored.close = dismiss;
        }
        if (request.operation === "read")
            return field.value === "" && create.disabled ? result("confirmed", undefined, stored.baselineIds) : result("refused", "project-create-draft");
        if (request.operation === "cancel") {
            if (field.value !== "" || !enabled(dismiss))
                return result("refused", "project-create-draft");
            stored.cancelled = true;
            dismiss.click();
            return result("dispatched");
        }
        if (!createIdleStill(stored.idle, d))
            return result("refused", "project-create-idle-changed");
        const text = request.text;
        if (typeof text !== "string" || !text || text.length > 200 || text.trim() !== text || /[\u0000-\u001f\u007f]/u.test(text))
            return result("refused", "project-create-text");
        if (request.operation === "prepare-save") {
            if (stored.typed !== undefined || field.value !== "" || !create.disabled)
                return result("refused", "project-create-draft");
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
            if (!setter)
                return result("refused", "project-create-input");
            stored.typed = text;
            setter.call(field, text);
            field.dispatchEvent(new Event("input", { bubbles: true }));
            // This receipt only acknowledges insertion; it cannot authorize
            // another insertion or claim the provider has enabled Create.
            return result("inserted");
        }
        const freshPopups = shown(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]');
        if (stored.typed !== text || navigationRouteOf(location.href) !== originRoute || world.__equinoxAssistantAdapterDocument !== docNonce || Date.now() >= input.expiresAt ||
            freshPopups.length !== 1 || freshPopups[0] !== d || d.querySelectorAll("form").length !== 1 || d.querySelector("form") !== form || !safeForm() ||
            form.querySelectorAll("input,textarea,select,[contenteditable=true]").length !== 1 || form.querySelector("input") !== field || field.form !== form || field.value !== text ||
            field.getAttribute("name") !== "project-name" || field.type !== "text" || field.disabled || field.readOnly || !controlShown(field) || field.labels?.length !== 1 || field.labels[0] !== associated || associated.control !== field ||
            create.form !== form || create.type !== "submit" || form.querySelectorAll('button[type="submit"]').length !== 1 || form.querySelector('button[type="submit"]') !== create ||
            !["Create project", "Proje oluştur"].includes(ownedCompactText(create, 100)) || !actionSafe(create) ||
            memory[0].form !== form || memory[0].getAttribute("aria-expanded") !== "false" || memory[0].getAttribute("data-state") !== "closed" || !["Default memory", "Varsayılan bellek"].includes(ownedCompactText(memory[0], 100)) ||
            icon[0].form !== form || !icon[0].isConnected || !dismiss.isConnected)
            return result("refused", "project-create-draft-changed");
        if (request.operation === "verify-save")
            return enabled(create) ? result("confirmed") : result("waiting", "project-create-submit-disabled");
        if (request.operation !== "submit" || !enabled(create) || !createIdleStill(stored.idle, d) || !labelAgrees(create, ownedCompactText(create, 100)) || !labelAgrees(field, fieldLabel) || !labelAgrees(associated, fieldLabel))
            return result("refused", "project-create-submit-disabled");
        stored.submitted = true;
        create.click();
        return result("dispatched", undefined, stored.baselineIds);
    }
    if (input.sidebarProject) {
        const request = input.sidebarProject, result = (status, title, reason, detail) => ({ observation: base("provider", "sidebar-project", originRoute), sidebarProject: { status, ...(title ? { title } : {}), ...(reason ? { reason } : {}), ...(typeof detail === "string" ? { diagnostic: detail } : Array.isArray(detail) ? { items: detail } : detail ? { settings: detail } : {}) }, documentNonce: docNonce });
        if (input.expectedRoute !== originRoute || request.document !== docNonce || !input.expiresAt || Date.now() >= input.expiresAt)
            return result("refused");
        const prior = world.__equinoxAssistantSidebarProjection, action = world.__equinoxAssistantSidebarAction;
        if (/^project-tab:(?:chats|sources)$/u.test(request.id)) {
            const context = projectPageContext(), fresh = context?.tabs?.owners.get(request.id);
            if (request.operation === "verify-tab") {
                const pending = world.__equinoxAssistantProjectTabAction;
                if (!pending || pending.id !== request.id || pending.route !== originRoute || pending.document !== docNonce)
                    return result("refused");
                return fresh && fresh.projectId === pending.projectId && fresh.item.label === pending.title && fresh.item.selected ? result("confirmed", fresh.item.label) : result("waiting");
            }
            const original = prior?.tabs?.get(request.id);
            if (request.operation !== "select-tab" || !prior || prior.route !== originRoute || prior.document !== docNonce || !context || !original || !fresh ||
                original.projectId !== fresh.projectId || original.main !== fresh.main || original.button !== fresh.button || original.panelId !== fresh.panelId ||
                original.item.label !== fresh.item.label || original.item.selected !== fresh.item.selected || !safeSidebarButton(fresh.button))
                return result("refused");
            if (fresh.item.selected)
                return result("confirmed", fresh.item.label);
            world.__equinoxAssistantProjectTabAction = { id: request.id, route: originRoute, document: docNonce, projectId: fresh.projectId, title: fresh.item.label };
            fresh.button.click();
            return result("dispatched", fresh.item.label);
        }
        if (/^group:(?:pinned|projects|recent)$/u.test(request.id)) {
            const sidebar = sidebarContext();
            if (!sidebar || typeof request.expanded !== "boolean")
                return result("refused");
            const fresh = sidebarProjection(sidebar).groupOwners.get(request.id);
            if (request.operation === "verify-toggle") {
                const groupAction = world.__equinoxAssistantSidebarGroupAction;
                if (!groupAction || groupAction.id !== request.id || groupAction.route !== originRoute || groupAction.document !== docNonce || groupAction.expanded !== request.expanded)
                    return result("refused");
                return fresh && fresh.item.label === groupAction.title && fresh.item.expanded === groupAction.expanded ? result("confirmed", fresh.item.label) : result("waiting");
            }
            const original = prior?.groups.get(request.id);
            if (request.operation !== "toggle" || !prior || prior.route !== originRoute || prior.document !== docNonce || !original || !fresh ||
                original.heading !== fresh.heading || original.content !== fresh.content || original.button !== fresh.button ||
                original.item.label !== fresh.item.label || original.item.expanded !== fresh.item.expanded || !safeSidebarButton(fresh.button))
                return result("refused");
            if (fresh.item.expanded === request.expanded)
                return result("confirmed", fresh.item.label);
            world.__equinoxAssistantSidebarGroupAction = { id: request.id, route: originRoute, document: docNonce, title: fresh.item.label, expanded: request.expanded };
            fresh.button.click();
            return result("dispatched", fresh.item.label);
        }
        if (request.operation === "toggle" || request.operation === "open-menu") {
            const sidebar = sidebarContext();
            if (!sidebar || !prior || prior.route !== originRoute || prior.document !== docNonce)
                return result("refused", undefined, "sidebar-project-disclosure-context");
            const original = prior.owners.get(request.id), fresh = sidebarProjection(sidebar).projectOwners.get(request.id);
            if (!original || !fresh || original.outer !== fresh.outer || original.row !== fresh.row || original.button !== fresh.button ||
                original.item.title !== fresh.item.title || original.item.expanded !== fresh.item.expanded || original.group !== fresh.group)
                return result("refused", undefined, "sidebar-project-disclosure-owner");
            if (request.operation === "toggle") {
                if (typeof request.expanded !== "boolean" || !safeSidebarButton(fresh.button))
                    return result("refused");
                if (fresh.item.expanded === request.expanded)
                    return result("confirmed", fresh.item.title);
                world.__equinoxAssistantSidebarAction = { id: request.id, route: originRoute, document: docNonce, owner: fresh, expanded: request.expanded };
                fresh.button.click();
                return result("dispatched", fresh.item.title);
            }
            const overflow = fresh.overflow;
            // A menu disclosure must be the same exact project-owned local
            // control, not an arbitrary nearby button or an external action.
            if (!request.menuOnly && fresh.item.active || request.menuOnly && (!fresh.item.projectMenuOwner || !original.item.projectMenuOwner || shown(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]').length > 0) || !overflow || overflow !== original.overflow || !safeSidebarButton(overflow, true) || overflow.getAttribute("aria-expanded") !== "false" || overflow.getAttribute("data-state") !== "closed" || !overflow.id || document.querySelectorAll('#' + CSS.escape(overflow.id)).length !== 1 || !(overflow.getAttribute("aria-label") ?? "").includes(fresh.item.title))
                return result("refused", undefined, "sidebar-project-disclosure-trigger");
            const settingsIdle = request.menuOnly ? createIdleCapture(sidebar) : null;
            world.__equinoxAssistantSidebarAction = { id: request.id, route: originRoute, document: docNonce, owner: fresh, ...(settingsIdle && createIdleStill(settingsIdle, null) ? { settingsIdle } : {}) };
            if (overflow.hasAttribute("data-state"))
                overflow.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, bubbles: true, cancelable: true }));
            else
                overflow.click();
            return result("dispatched", fresh.item.title);
        }
        if (!action || action.id !== request.id || action.route !== originRoute || action.document !== docNonce) {
            // The opening receipt may be lost before any click. A recover can
            // retire this exact admission only if the original row and its
            // exact overflow are still positively observed closed and no popup
            // exists; never infer closure from a missing owner.
            if (request.menuOnly && request.operation === "verify-close" && prior?.route === originRoute && prior.document === docNonce) {
                const sidebar = sidebarContext(), original = prior.owners.get(request.id), fresh = sidebar ? sidebarProjection(sidebar).projectOwners.get(request.id) : null;
                if (original && fresh && original.outer === fresh.outer && original.row === fresh.row && original.overflow === fresh.overflow && fresh.item.projectMenuOwner &&
                    original.item.title === fresh.item.title && fresh.overflow?.getAttribute("aria-expanded") === "false" && fresh.overflow.getAttribute("data-state") === "closed" &&
                    !shown(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]').length)
                    return result("confirmed");
            }
            return result("refused");
        }
        if (request.operation === "verify-toggle") {
            if (action.expanded !== request.expanded)
                return result("refused");
            const sidebar = sidebarContext();
            if (!sidebar)
                return result("waiting");
            const fresh = sidebarProjection(sidebar).projectOwners.get(action.id);
            return fresh && fresh.item.title === action.owner.item.title && fresh.item.expanded === action.expanded ? result("confirmed", fresh.item.title) : result("waiting");
        }
        if (request.operation === "verify-settings-close") {
            const state = action.settings, d = state?.dialog, oldMenu = action.menu;
            if (!state?.closed || !d)
                return result("refused", undefined, "project-settings-close");
            const retained = d.isConnected && d.matches('[role="dialog"][data-state="closed"]') && d.getAttribute("aria-modal") === "true";
            const menuClosed = oldMenu?.isConnected && oldMenu.matches('[role="menu"][data-radix-menu-content][data-state="closed"]') && action.owner.overflow?.getAttribute("aria-expanded") === "false";
            const foreign = all(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]').some(n => n !== d && !(menuClosed && n === oldMenu) && (visible(n) || n.getAttribute("data-state") === "open"));
            if (d.isConnected && !retained || foreign || !action.settingsIdle || !createIdleStill(action.settingsIdle, retained ? d : null, menuClosed ? oldMenu : undefined))
                return result("waiting", undefined, "project-settings-close-state");
            const sidebar = sidebarContext(), fresh = sidebar ? sidebarProjection(sidebar).projectOwners.get(action.id) : null;
            return fresh && fresh.item.title === action.owner.item.title && fresh.group === action.owner.group ? result("confirmed", fresh.item.title) : result("waiting");
        }
        if (request.operation === "read-settings" || request.operation === "settings-show-instructions" || request.operation === "settings-close") {
            const state = action.settings, outer = action.owner.outer, row = action.owner.row;
            if (!state || state.closed || request.operation === "settings-show-instructions" && !state.dialog || !outer.isConnected || !outer.contains(row) || outer.getAttribute("data-sidebar-project-container-id") !== action.id ||
                outer.getAttribute("data-sidebar-project-kind") !== "local" || row.getAttribute("data-app-action-sidebar-project-id") !== action.owner.item.projectId ||
                row.getAttribute("data-app-action-sidebar-project-label") !== action.owner.item.title)
                return result("refused", undefined, "project-settings-owner");
            const oldMenu = action.menu, trigger = action.owner.overflow;
            const menuClosed = Boolean(oldMenu?.isConnected && oldMenu.matches('[role="menu"][data-radix-menu-content][data-state="closed"]') && trigger?.isConnected && trigger.getAttribute("aria-expanded") === "false" && trigger.getAttribute("data-state") === "closed" && oldMenu.getAttribute("aria-labelledby") === trigger.id && trigger.id && oldMenu.id && document.querySelectorAll('#' + CSS.escape(trigger.id)).length === 1 && document.querySelectorAll('#' + CSS.escape(oldMenu.id)).length === 1 && (!trigger.getAttribute("aria-controls") || trigger.getAttribute("aria-controls") === oldMenu.id));
            // Radix can retain the exact exiting menu with positive geometry in
            // an unattached compositor. It is no longer the interaction owner
            // only after the original reciprocal trigger has explicitly closed.
            // Exclude only that physical menu, not arbitrary closed/hidden popups.
            const raw = all(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]');
            if (raw.length > 128)
                return result("refused", undefined, "project-settings-dialog-budget");
            const popups = raw.filter(n => !(menuClosed && n === oldMenu) && visible(n)), d = popups[0];
            if (!popups.length)
                return result("waiting", undefined, "project-settings-dialog-wait-" + [Math.min(9, raw.filter(n => n.getAttribute("role") === "dialog").length), Math.min(9, raw.filter(n => n.getAttribute("data-state") === "open").length), menuClosed ? 1 : 0].join("-"));
            if (popups.length === 1 && d === oldMenu && !menuClosed && !state.dialog)
                return result("waiting", undefined, "project-settings-menu-exit-pending");
            if (popups.length !== 1 || !(d instanceof HTMLElement) || d.getAttribute("role") !== "dialog" || d.getAttribute("aria-modal") !== "true" || d.getAttribute("data-state") !== "open" || state.dialog && state.dialog !== d)
                return result("refused", undefined, "project-settings-dialog-conflict-" + [Math.min(9, popups.length), d?.getAttribute("role") === "dialog" ? 1 : 0, d?.getAttribute("aria-modal") === "true" ? 1 : 0, d?.getAttribute("data-state") === "open" ? 1 : 0, menuClosed ? 1 : 0].join("-"));
            if (!action.settingsIdle || !createIdleStill(action.settingsIdle, d, menuClosed ? oldMenu : undefined) ||
                all(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"][data-state="open"]').some(n => n !== d && !(menuClosed && n === oldMenu) && n.getAttribute("data-state") === "open"))
                return result("refused", undefined, "project-settings-idle");
            const normalize = (v) => v.replace(/\s+/gu, " ").trim();
            const labelled = (node, names, tag) => {
                const ids = (node.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u).filter(Boolean);
                if (ids.length !== 1)
                    return false;
                const matches = document.querySelectorAll('#' + CSS.escape(ids[0])), labelNode = matches[0];
                return matches.length === 1 && Boolean(labelNode && d.contains(labelNode) && visible(labelNode) && (!tag || labelNode.tagName === tag) && names.includes(normalize(ownedCompactText(labelNode, 120) || labelNode.textContent || "")));
            };
            if (!labelled(d, ["Project settings", "Proje ayarları"], "H2"))
                return result("refused", undefined, "project-settings-heading");
            const forms = d.querySelectorAll("form"), form = forms[0];
            if (forms.length !== 1 || !(form instanceof HTMLFormElement) || ["action", "method", "target", "enctype", "name", "novalidate"].some(a => form.hasAttribute(a)) || form.noValidate ||
                form.method !== "get" || form.target || form.enctype !== "application/x-www-form-urlencoded" || navigationRouteOf(form.action) !== originRoute || document.querySelector('base[target]:not([target="_self"])') ||
                form.querySelector('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') || state.form && state.form !== form)
                return result("refused", undefined, "project-settings-form");
            const allFields = form.querySelectorAll('input,textarea,select,[contenteditable="true"],[role="switch"]');
            const names = form.querySelectorAll('input[type="text"][name="project-name"]'), name = names[0], notes = form.querySelectorAll('textarea[name="project-instructions"]'), instructions = notes[0], spaces = form.querySelectorAll('button[role="switch"]'), space = spaces[0];
            const fileInputs = Array.from(form.querySelectorAll('input[type="file"]'));
            // The exact three owned controls remain mandatory. Empty auxiliary
            // file pickers vary by platform/provider layout and do not authorize
            // uploads; refuse any extra editable/switch fields or selected file.
            if (allFields.length !== 3 + fileInputs.length || names.length !== 1 || !(name instanceof HTMLInputElement) || notes.length !== 1 || !(instructions instanceof HTMLTextAreaElement) || spaces.length !== 1 || !(space instanceof HTMLButtonElement) || fileInputs.length > 4)
                return result("refused", undefined, "project-settings-fields-shape-" + [allFields.length, names.length, notes.length, spaces.length, fileInputs.length].map(v => Math.min(9, v)).join("-"));
            if (fileInputs.some((file, i) => !(file instanceof HTMLInputElement) || file.files === null || file.files.length !== 0 || state.files && state.files[i] !== file) || state.files && state.files.length !== fileInputs.length ||
                [name, instructions, space, ...fileInputs].some(n => n.form !== form))
                return result("refused", undefined, "project-settings-fields-form");
            if (name.value !== action.owner.item.title || !name.id || document.querySelectorAll('#' + CSS.escape(name.id)).length !== 1 ||
                !visible(name) || !["Project name", "Proje adı"].includes(name.getAttribute("aria-label") ?? "") || name.hasAttribute("aria-labelledby"))
                return result("refused", undefined, "project-settings-fields-name-owner-" + [name.value === action.owner.item.title ? 1 : 0, name.id ? 1 : 0, visible(name) ? 1 : 0, ["Project name", "Proje adı"].includes(name.getAttribute("aria-label") ?? "") ? 1 : 0, name.hasAttribute("aria-labelledby") ? 1 : 0].join("-"));
            // A unique explicit accessible name is sufficient when the provider
            // does not render an additional HTML label. Any present label must
            // still reciprocate this exact control and agree semantically.
            const nameLabels = name.labels;
            if (!nameLabels || nameLabels.length > 1 || nameLabels.length === 1 && (nameLabels[0].control !== name || !visible(nameLabels[0]) || !["Name", "Ad"].includes(normalize(ownedCompactText(nameLabels[0], 100) || nameLabels[0].textContent || ""))))
                return result("refused", undefined, "project-settings-fields-name-label-" + Math.min(9, nameLabels?.length ?? 0));
            if (!instructions.id || document.querySelectorAll('#' + CSS.escape(instructions.id)).length !== 1)
                return result("refused", undefined, "project-settings-fields-instructions-id");
            const spaceNames = ["Space access", "Space'e erişim"], spaceAria = space.getAttribute("aria-label"), spaceRef = space.getAttribute("aria-labelledby");
            const spaceNamed = spaceRef !== null ? labelled(space, spaceNames, "SPAN") && (spaceAria === null || spaceNames.includes(spaceAria)) : spaceAria !== null && spaceNames.includes(spaceAria);
            if (!spaceNamed || !["true", "false"].includes(space.getAttribute("aria-checked") ?? "") || !visible(space))
                return result("refused", undefined, "project-settings-fields-space-" + [spaceNamed ? 1 : 0, ["true", "false"].includes(space.getAttribute("aria-checked") ?? "") ? 1 : 0, visible(space) ? 1 : 0, spaceRef !== null ? 1 : 0, spaceAria !== null ? 1 : 0].join("-"));
            if (state.name && state.name !== name || state.instructions && state.instructions !== instructions || state.space && state.space !== space)
                return result("refused", undefined, "project-settings-fields-identity");
            const instructionLabel = instructions.getAttribute("aria-labelledby") ?? "", summaries = instructionLabel && !/\s/u.test(instructionLabel) ? document.querySelectorAll('#' + CSS.escape(instructionLabel)) : [], summary = summaries[0];
            const details = summary?.parentElement, body = details?.children[1];
            const expectedSummary = details instanceof HTMLDetailsElement && details.open ? ["Instructions", "Talimatlar"] : ["Instructions Edit", "Talimatlar Düzenle"];
            if (summaries.length !== 1 || !(summary instanceof HTMLElement) || summary.tagName !== "SUMMARY" || !(details instanceof HTMLDetailsElement) || details.firstElementChild !== summary || details.children.length !== 2 ||
                !body || body.tagName !== "DIV" || !body.contains(instructions) || !form.contains(details) || !visible(summary) || !expectedSummary.includes(normalize(ownedCompactText(summary, 100))) ||
                [summary, details].some(n => n.hasAttribute("role") || n.hasAttribute("tabindex") || n.hasAttribute("aria-haspopup") || Array.from(n.attributes).some(a => /^on/iu.test(a.name))) ||
                [summary.getAttribute("aria-label"), summary.getAttribute("title")].some(v => v !== null && !expectedSummary.includes(normalize(v))) || summary.hasAttribute("aria-labelledby") ||
                summary.querySelector('button,a[href],input,select,textarea,[role="button"],[contenteditable]') || details.querySelectorAll('button,input,select,textarea,[contenteditable]').length !== 1 ||
                details.querySelector('textarea') !== instructions || state.disclosure && (state.disclosure.details !== details || state.disclosure.summary !== summary))
                return result("refused", undefined, "project-settings-disclosure-owner");
            // Only the user's separate native disclosure click authorizes reading
            // this field. Opening the settings modal never reads its value.
            // No provider field write, including autosave or Space permission:
            // project settings has no explicit Submit/Save in the observed form.
            const buttons = shown(d, "button").filter(n => n instanceof HTMLButtonElement);
            const safeButton = (b) => b.type === "button" && !b.matches('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') && !b.closest('a,area,[href],[role=link]') && !b.querySelector('button,a[href],input,select,textarea,[role=button]');
            const memory = buttons.filter(b => safeButton(b) && b.form === form && b.getAttribute("aria-haspopup") === "menu" && b.getAttribute("aria-expanded") === "false" && b.getAttribute("data-state") === "closed" &&
                /^(?:Memory|Bellek) (?:Default|Varsayılan|Project-only|Yalnızca proje)$/iu.test(normalize(ownedCompactText(b, 100))));
            const sources = buttons.filter(b => safeButton(b) && b.form === form && b.getAttribute("aria-haspopup") === "menu" && b.getAttribute("aria-expanded") === "false" && b.getAttribute("data-state") === "closed" && ["Add sources", "Kaynak ekle"].includes(normalize(ownedCompactText(b, 100))));
            const icon = buttons.filter(b => safeButton(b) && b.form === form && b.getAttribute("aria-haspopup") === "dialog" && b.getAttribute("aria-expanded") === "false" && b.getAttribute("data-state") === "closed");
            const remove = buttons.filter(b => safeButton(b) && b.form === form && ["Delete project", "Projeyi sil"].includes(b.getAttribute("aria-label") ?? "") && !b.hasAttribute("aria-haspopup"));
            const closeName = (b) => {
                const expected = ["Close dialog", "İletişim kutusunu kapat", "Close", "Kapat"], values = [];
                const aria = b.getAttribute("aria-label"), title = b.getAttribute("title"), refs = b.getAttribute("aria-labelledby"), rendered = normalize(ownedCompactText(b, 100)), raw = normalize(b.textContent ?? "");
                if (aria !== null)
                    values.push(normalize(aria));
                if (title !== null)
                    values.push(normalize(title));
                if (rendered)
                    values.push(rendered);
                if (raw)
                    values.push(raw);
                if (refs !== null) {
                    const ids = refs.trim().split(/\s+/u).filter(Boolean);
                    if (ids.length !== 1)
                        return false;
                    const matches = document.querySelectorAll('#' + CSS.escape(ids[0]));
                    if (matches.length !== 1 || !d.contains(matches[0]) || !visible(matches[0]))
                        return false;
                    values.push(normalize(ownedCompactText(matches[0], 100)));
                }
                return values.length > 0 && expected.includes(values[0]) && values.every(v => v === values[0]) && Boolean(aria || rendered || refs || Array.from(b.children).filter(n => n.matches('span.sr-only') && normalize(n.textContent ?? "") === values[0]).length === 1);
            };
            const close = buttons.filter(b => safeButton(b) && !b.form && !form.contains(b) && closeName(b) && !b.hasAttribute("aria-haspopup"));
            // The exact owner/form/name/instructions/Space were independently
            // verified above. Unrelated read-only menu buttons are not action
            // authority: their presence need not invalidate the whole catalogue.
            // Only the unique actual close button may dispatch; optional memory
            // value is withheld unless its own exact label is proved.
            if (buttons.length > 32 || close.length !== 1 || state.close && state.close !== close[0])
                return result("refused", undefined, "project-settings-controls-close-" + [buttons.length, close.length, memory.length, sources.length, icon.length, remove.length].map(v => Math.min(99, v)).join("-"));
            const memoryOwner = memory.length === 1 ? memory[0] : undefined;
            if (state.memory && state.memory !== memoryOwner)
                return result("refused", undefined, "project-settings-controls-memory");
            const selected = space.getAttribute("aria-checked") === "true", memoryText = memoryOwner ? normalize(ownedCompactText(memoryOwner, 100)) : "", memoryValue = memoryText ? memoryText.replace(/^(?:Memory|Bellek) /iu, "") : "Unavailable";
            // Only an actually rendered, exact owned textarea may expose its
            // content to the local native read-only field. Never read a collapsed
            // provider field merely because it is present in the DOM.
            const disclosure = state.disclosure;
            const visibleInstructions = Boolean(disclosure?.requested && details.open && controlShown(instructions)), instructionValue = visibleInstructions ? instructions.value : undefined;
            const projectedInstructions = instructionValue !== undefined && instructionValue.length <= 12000 && !/[\u0000\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(instructionValue) ? instructionValue : undefined;
            if (!state.dialog) {
                state.dialog = d;
                state.form = form;
                state.name = name;
                state.instructions = instructions;
                state.space = space;
                if (memoryOwner)
                    state.memory = memoryOwner;
                state.close = close[0];
                state.files = fileInputs;
                state.disclosure = { details, summary, initiallyOpen: details.open };
                state.baseline = { name: name.value, ...(projectedInstructions !== undefined ? { instructions: projectedInstructions } : {}), space: selected, memory: memoryText };
            }
            const ownedDisclosure = state.disclosure;
            if (!state.baseline || !ownedDisclosure || state.baseline.name !== name.value || state.baseline.space !== selected || state.baseline.memory !== memoryText ||
                !ownedDisclosure.requested && details.open !== ownedDisclosure.initiallyOpen || ownedDisclosure.observed && (!details.open || !visibleInstructions || instructionValue !== ownedDisclosure.rawBaseline || state.baseline.instructions !== projectedInstructions))
                return result("refused", undefined, "project-settings-changed");
            if (request.operation === "settings-show-instructions") {
                if (!state.dialog || ownedDisclosure.requested || ownedDisclosure.observed || !createIdleStill(action.settingsIdle, d, menuClosed ? oldMenu : undefined) ||
                    navigationRouteOf(location.href) !== originRoute || world.__equinoxAssistantAdapterDocument !== docNonce || Date.now() >= input.expiresAt)
                    return result("refused", undefined, "project-settings-disclosure-stale");
                ownedDisclosure.requested = true;
                if (!details.open)
                    summary.click();
                return result("dispatched", action.owner.item.title);
            }
            if (ownedDisclosure.requested && !ownedDisclosure.observed) {
                if (!details.open || !visibleInstructions || instructionValue === undefined)
                    return result("waiting", undefined, "project-settings-disclosure-unconfirmed");
                if (instructionValue.length > 128000)
                    return result("refused", undefined, "project-settings-disclosure-limit");
                ownedDisclosure.observed = true;
                ownedDisclosure.rawBaseline = instructionValue;
                if (projectedInstructions !== undefined)
                    state.baseline.instructions = projectedInstructions;
            }
            if (request.operation === "settings-close") {
                if (!enabled(close[0]) || !closeName(close[0]) || !createIdleStill(action.settingsIdle, d, menuClosed ? oldMenu : undefined) || fileInputs.some(f => !f.isConnected || f.files === null || f.files.length !== 0))
                    return result("refused", undefined, "project-settings-close");
                state.closed = true;
                close[0].click();
                return result("dispatched", action.owner.item.title);
            }
            // The previously observed settings form has no Save/Cancel action.
            // Do not type into its writable controls: provider input/change may
            // auto-save, and closing the dialog is not cancellation. Inspect only
            // the static action shape of the already admitted owner so a later
            // implementation can distinguish an actual explicit save from that
            // unsupported form. No field value is read here.
            function projectSettingsEditDiagnostic(form, name, instructions, disclosed, buttons, enabled, visible, compact) {
                const normalize = (v) => v.replace(/\s+/gu, " ").trim();
                const exactAction = (button, names, types) => {
                    if (!visible(button) || !types.includes(button.type) || button.form !== form || !form.contains(button) || button.matches('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate],[aria-haspopup],[aria-controls],[aria-owns],[aria-labelledby],[role]') || button.closest('a,area,[href],[role="link"]') || button.querySelector('button,a[href],input,select,textarea,[role="button"],[contenteditable]'))
                        return false;
                    const rendered = normalize(compact(button, 100)), aria = button.getAttribute("aria-label"), title = button.getAttribute("title");
                    return names.includes(rendered) && (aria === null || names.includes(normalize(aria))) && (title === null || names.includes(normalize(title)));
                };
                const save = buttons.filter(b => exactAction(b, ["Save", "Kaydet"], ["submit", "button"]));
                const cancel = buttons.filter(b => exactAction(b, ["Cancel", "İptal"], ["button"]));
                const associated = [...form.elements], submit = associated.filter(n => n instanceof HTMLButtonElement && n.type === "submit" || n instanceof HTMLInputElement && ["submit", "image"].includes(n.type));
                return { name: "separate-rename", instructions: !disclosed ? "not-disclosed" : save.length === 0 ? "no-explicit-save" : "save-observed-unverified",
                    fieldsWritable: { name: visible(name) && !name.disabled && !name.readOnly, instructions: disclosed ? visible(instructions) && !instructions.disabled && !instructions.readOnly : null },
                    controls: { save: Math.min(save.length, 99), enabledSave: Math.min(save.filter(enabled).length, 99), cancel: Math.min(cancel.length, 99), enabledCancel: Math.min(cancel.filter(enabled).length, 99), submit: Math.min(submit.length, 99), foreignAssociated: Math.min(associated.filter(n => !form.contains(n)).length, 99) } };
            }
            const editEvidence = projectSettingsEditDiagnostic(form, name, instructions, visibleInstructions, buttons, enabled, visible, ownedCompactText);
            const settings = { title: "Project settings", editEvidence, fields: [
                    { id: "name", label: "Project name", value: name.value, readOnly: true, unavailableReason: "Use Rename in the project menu." },
                    { id: "instructions", label: "Project instructions", readOnly: true, ...(projectedInstructions !== undefined ? { value: projectedInstructions, unavailableReason: "Editing requires a verified provider Save action." } : { unavailableReason: visibleInstructions ? "Provider instructions exceed the native read-only limit." : "Show project instructions to read them.", ...(!ownedDisclosure.requested ? { disclosureAvailable: true } : {}) }) }
                ], preferences: [
                    { id: "memory", label: "Memory", detail: memoryValue, disabled: true },
                    { id: "space-access", label: "Space access", selected, disabled: true },
                    { id: "icon-color", label: "Icon and color", disabled: true },
                    { id: "sources", label: "Add sources", disabled: true },
                    { id: "delete", label: "Delete project", disabled: true }
                ] };
            return result("confirmed", action.owner.item.title, undefined, settings);
        }
        if (request.operation === "verify-transfer" || request.operation === "verify-rename") {
            const sidebar = sidebarContext();
            if (!sidebar)
                return result("waiting");
            const fresh = sidebarProjection(sidebar).projectOwners.get(action.id);
            if (request.operation === "verify-transfer") {
                if (!action.transfer)
                    return result("refused");
                return fresh && fresh.item.title === action.owner.item.title && fresh.group === action.transfer ? result("confirmed", fresh.item.title) : result("waiting");
            }
            if (!action.rename || !action.rename.dispatched && !action.rename.cancelled)
                return result("refused");
            const expected = action.rename.cancelled ? action.owner.item.title : action.rename.expected;
            return fresh && fresh.item.title === expected && fresh.group === action.owner.group ? result("confirmed", fresh.item.title) : result("waiting");
        }
        if (request.operation === "read-rename" || request.operation === "rename-save" || request.operation === "rename-cancel") {
            const state = action.rename;
            if (!state || state.dispatched || state.cancelled)
                return result("refused", undefined, "project-rename-stale");
            const popups = shown(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]');
            if (!popups.length)
                return result("waiting");
            const d = popups[0];
            if (popups.length !== 1 || !(d instanceof HTMLElement) || d.getAttribute("role") !== "dialog" || state.dialog && state.dialog !== d)
                return result("refused", undefined, "project-rename-dialog");
            const headingId = d.getAttribute("aria-labelledby") ?? "", headings = headingId && !/\s/u.test(headingId) ? document.querySelectorAll('#' + CSS.escape(headingId)) : [];
            const h = headings[0];
            if (headings.length !== 1 || !h || !d.contains(h) || !visible(h) || h.tagName !== "H2" || !["Rename project", "Projeyi yeniden adlandır"].includes(ownedCompactText(h, 100)))
                return result("refused", undefined, "project-rename-heading");
            const forms = d.querySelectorAll("form"), form = forms[0], fields = d.querySelectorAll("input,textarea,select,[contenteditable=true]"), field = fields[0];
            if (forms.length !== 1 || !(form instanceof HTMLFormElement) || ["action", "method", "target", "enctype", "name", "novalidate"].some(attr => form.hasAttribute(attr)) || form.noValidate || form.method !== "get" || form.target ||
                form.enctype !== "application/x-www-form-urlencoded" || navigationRouteOf(form.action) !== originRoute || document.querySelector('base[target]:not([target="_self"])') ||
                form.querySelector('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') || fields.length !== 1 || !(field instanceof HTMLInputElement) || field.form !== form || field.type !== "text" ||
                field.hasAttribute("type") || field.hasAttribute("name") || field.id || field.maxLength !== -1 || field.readOnly || field.disabled || !controlShown(field) ||
                !["Project name", "Proje adı"].includes(field.getAttribute("aria-label") ?? "") || field.getAttribute("placeholder") !== field.getAttribute("aria-label") || field.hasAttribute("aria-labelledby") ||
                (field.labels?.length ?? 0) !== 0 || field.parentElement?.tagName !== "DIV" || state.form && state.form !== form || state.field && state.field !== field)
                return result("refused", undefined, "project-rename-form");
            const buttons = shown(d, "button").filter(n => n instanceof HTMLButtonElement);
            const exact = (button, names, type, owner) => button.type === type && button.form === owner &&
                names.includes(ownedCompactText(button, 100)) && !button.hasAttribute("aria-haspopup") && !button.hasAttribute("aria-labelledby") &&
                (!button.hasAttribute("aria-label") || names.includes(button.getAttribute("aria-label") ?? "")) && (!button.hasAttribute("title") || names.includes(button.getAttribute("title") ?? "")) &&
                !button.matches('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') && !button.closest('a,area,[href],[role=link]') && !button.querySelector('button,a[href],input,select,textarea,[role=button]');
            const saves = buttons.filter(b => exact(b, ["Save", "Kaydet"], "submit", form)), cancels = buttons.filter(b => exact(b, ["Cancel", "İptal"], "button", form));
            const close = buttons.filter(b => b.type === "button" && !b.form && !form.contains(b) && !b.hasAttribute("aria-haspopup") && ["Close", "Close dialog", "Kapat", "İletişim kutusunu kapat"].includes(label(b)));
            if (buttons.length !== 3 || saves.length !== 1 || cancels.length !== 1 || close.length !== 1 || state.save && state.save !== saves[0] || state.cancel && state.cancel !== cancels[0])
                return result("refused", undefined, "project-rename-controls");
            const save = saves[0], cancel = cancels[0];
            if (!state.dialog) {
                if (field.value !== action.owner.item.title)
                    return result("refused", undefined, "project-rename-current");
                state.dialog = d;
                state.form = form;
                state.field = field;
                state.save = save;
                state.cancel = cancel;
            }
            if (request.operation === "read-rename")
                return field.value === action.owner.item.title ? result("confirmed", action.owner.item.title) : result("refused", undefined, "project-rename-current");
            if (request.operation === "rename-cancel") {
                if (!enabled(cancel) || field.value !== action.owner.item.title)
                    return result("refused", undefined, "project-rename-cancel");
                state.cancelled = true;
                cancel.click();
                return result("dispatched", action.owner.item.title);
            }
            const text = request.text;
            if (typeof text !== "string" || !text || text.length > 200 || text.trim() !== text || /[\u0000-\u001f\u007f]/u.test(text) || field.value !== action.owner.item.title || !enabled(save))
                return result("refused", undefined, "project-rename-text");
            if (text === action.owner.item.title) {
                state.cancelled = true;
                cancel.click();
                return result("dispatched", text);
            }
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
            if (!setter)
                return result("refused", undefined, "project-rename-field");
            // The only typed text is from the owning native editor. A single
            // explicit Save operates on this one positively recognized form.
            setter.call(field, text);
            field.dispatchEvent(new Event("input", { bubbles: true }));
            if (!state.dialog.isConnected || !form.contains(field) || !form.contains(save) || field.form !== form || save.form !== form || field.value !== text || !enabled(save) || !exact(save, ["Save", "Kaydet"], "submit", form) || !exact(cancel, ["Cancel", "İptal"], "button", form) ||
                !controlShown(field) || field.hasAttribute("type") || field.hasAttribute("name") || Boolean(field.id) || field.maxLength !== -1 || field.disabled || field.readOnly || field.hasAttribute("aria-labelledby") || !["Project name", "Proje adı"].includes(field.getAttribute("aria-label") ?? "") || field.getAttribute("placeholder") !== field.getAttribute("aria-label") ||
                shown(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]').length !== 1 ||
                shown(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')[0] !== d ||
                d.querySelectorAll("form").length !== 1 || d.querySelector("form") !== form || !d.contains(h) || !["Rename project", "Projeyi yeniden adlandır"].includes(ownedCompactText(h, 100)) ||
                document.querySelector('base[target]:not([target="_self"])') || navigationRouteOf(location.href) !== originRoute || world.__equinoxAssistantAdapterDocument !== docNonce || request.document !== docNonce ||
                form.querySelectorAll("input,textarea,select,[contenteditable=true]").length !== 1 || form.querySelector("input") !== field || form.querySelectorAll('button[type="submit"]').length !== 1 || form.querySelector('button[type="submit"]') !== save ||
                ["action", "method", "target", "enctype", "name", "novalidate"].some(attr => form.hasAttribute(attr)) || form.querySelector('[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') || navigationRouteOf(form.action) !== originRoute ||
                Date.now() >= input.expiresAt)
                return result("refused", undefined, "project-rename-changed");
            state.expected = text;
            state.dispatched = true;
            save.click();
            return result("dispatched", text);
        }
        const overflow = action.owner.overflow, owner = action.owner.outer, row = action.owner.row;
        // The actual provider renders a duplicate container-id marker on a
        // nested decorative SPAN. It is not a project container: only the
        // positively owned local DIV carries data-sidebar-project-kind and
        // owns the exact row. Do not mistake the provider's marker for a
        // second project, and do not accept another actual owner.
        const markers = Array.from(document.querySelectorAll('[data-sidebar-project-container-id="' + CSS.escape(action.id) + '"]'));
        const owners = markers.filter(n => n.getAttribute("data-sidebar-project-kind") === "local");
        const decoration = markers.filter(n => n !== owner && n.tagName === "SPAN" && !n.hasAttribute("data-sidebar-project-kind") && owner.contains(n) && !n.contains(row) &&
            !n.hasAttribute("data-app-action-sidebar-project-row") && !n.querySelector('[data-app-action-sidebar-project-row],[data-sidebar-project-kind]'));
        const checks = [
            Boolean(overflow && overflow.isConnected), owner.isConnected, owner.contains(row), Boolean(overflow && row.contains(overflow)),
            owner.getAttribute("data-sidebar-project-container-id") === action.id, owner.getAttribute("data-sidebar-project-kind") === "local",
            row.getAttribute("data-app-action-sidebar-project-id") === action.owner.item.projectId,
            row.getAttribute("data-app-action-sidebar-project-label") === action.owner.item.title,
            owners.length === 1 && owners[0] === owner, markers.length === 1 + decoration.length,
            Boolean(overflow && (overflow.getAttribute("aria-label") ?? "").includes(action.owner.item.title))
        ];
        if (checks.some(bit => !bit) || !overflow) {
            const diagnostic = "project-menu-owner markers=" + Math.min(99, markers.length) + "/" + Math.min(99, owners.length) + "/" + Math.min(99, decoration.length) + " bits=" + checks.map(bit => bit ? "1" : "0").join("");
            return result("refused", undefined, "sidebar-project-menu-owner:" + checks.map(bit => bit ? "1" : "0").join(""), diagnostic);
        }
        const menus = shown(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]');
        if (request.operation === "verify-close") {
            const collapsed = overflow.getAttribute("aria-expanded") === "false" && overflow.getAttribute("data-state") === "closed";
            // Radix can retain its exact exiting DOM indefinitely in a detached
            // compositor. Closure is a positive semantic transition on both the
            // original owner and its already admitted menu, not missing paint.
            const exiting = Boolean(action.menu && action.menu.isConnected && action.menu.matches('[role="menu"][data-radix-menu-content][data-state="closed"]') &&
                action.menu.id && action.menu.getAttribute("aria-labelledby") === overflow.id && document.querySelectorAll('#' + CSS.escape(action.menu.id)).length === 1 &&
                (!overflow.getAttribute("aria-controls") || overflow.getAttribute("aria-controls") === action.menu.id));
            const foreignOpen = all(document, '[role="menu"][data-state="open"],[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"],[role="listbox"][data-state="open"]').some(n => n !== action.menu);
            const closed = collapsed && !foreignOpen && menus.every(n => n === action.menu && exiting) && (!action.menu?.isConnected || exiting);
            if (closed) {
                const receipt = result("confirmed");
                // The detached renderer can keep a positively closed, still
                // geometrically present Radix menu forever. Do not infer a safe
                // document reload from that alone: reprove the exact original
                // idle transcript/composer, no drafts, controls or foreign popup.
                if (exiting && action.closed && action.settingsIdle && action.menu && createIdleStill(action.settingsIdle, null, action.menu))
                    receipt.sidebarProject.retainedIdleMenu = true;
                return receipt;
            }
            return result("waiting", undefined, "project-menu-close-gate:" + [collapsed, exiting, foreignOpen, menus.length > 0, Boolean(action.menu?.isConnected)].map(bit => bit ? 1 : 0).join(""));
        }
        if (!menus.length)
            return result("waiting", undefined, "sidebar-project-menu-not-open");
        if (menus.length !== 1 || !menus[0].matches('[role="menu"]') || !(menus[0] instanceof HTMLElement))
            return result("refused", undefined, "sidebar-project-menu-conflict");
        if (overflow.getAttribute("aria-expanded") !== "true")
            return result("waiting", undefined, "sidebar-project-menu-not-open");
        const menu = menus[0];
        const controls = (overflow.getAttribute("aria-controls") ?? "").trim();
        const labelledBy = (menu.getAttribute("aria-labelledby") ?? "").trim();
        const linked = Boolean(menu.id && overflow.id && controls === menu.id && labelledBy === overflow.id &&
            overflow.matches('button[aria-haspopup="menu"][aria-expanded="true"][data-state="open"]') &&
            menu.matches('[role="menu"][data-radix-menu-content][data-state="open"]') &&
            document.querySelectorAll('#' + CSS.escape(menu.id)).length === 1 && document.querySelectorAll('#' + CSS.escape(overflow.id)).length === 1);
        if (!linked || action.menu && action.menu !== menu) {
            if (request.menuOnly && (request.operation === "read-menu" || request.operation === "read-menu-owner") && !action.menu &&
                (!controls || !menu.id || controls === menu.id) && (!labelledBy || !overflow.id || labelledBy === overflow.id))
                return result("waiting", undefined, "sidebar-project-menu-link-waiting");
            return result("refused", undefined, "sidebar-project-menu-link");
        }
        action.menu = menu;
        // Positive owner-only observation enables explicit Close even if the
        // provider catalogue cannot yet be interpreted. Never invent choices
        // or dispatch an action from a mere reciprocal menu association.
        if (request.operation === "read-menu-owner") {
            if (action.homeDispatched || action.closed || action.rename || action.transfer || action.settings)
                return result("refused", undefined, "sidebar-project-menu-stale");
            return result("confirmed", action.owner.item.title, undefined, []);
        }
        if (request.operation === "close-menu") {
            if (action.homeDispatched || action.closed)
                return result("refused", undefined, "sidebar-project-menu-owner");
            action.closed = true;
            const focus = document.activeElement, target = focus instanceof HTMLElement && menu.contains(focus) ? focus : menu;
            target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
            return result("dispatched");
        }
        const items = boundedShown(menu, '[role="menuitem"]', 32);
        if (!items || all(document, '[role="menu"][data-state="open"],[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"],[role="listbox"][data-state="open"]').some(n => n !== menu))
            return result("refused", undefined, "sidebar-project-menu-items");
        // The detached native provider can preserve opacity 0 indefinitely
        // on a genuine open menu: no compositor frame or CSSAnimation exists.
        // Only an explicitly admitted native menu with reciprocal trigger IDs,
        // exact open Radix root and its direct popper wrapper may ignore that
        // single root opacity. Geometry, all other visibility/opacity guards,
        // actual collection item identity and exact catalogue labels remain
        // required. This is not a general allowance for hidden controls.
        const menuEntryOpacity = () => {
            if (getComputedStyle(menu).opacity !== "0" || !visible(menu))
                return null;
            const foreignOpen = all(document, '[role="menu"][data-state="open"],[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"],[role="listbox"][data-state="open"]').some(n => n !== menu);
            if (foreignOpen)
                return null;
            const wrapper = menu.parentElement;
            if (request.menuOnly && wrapper instanceof HTMLElement && wrapper.hasAttribute("data-radix-popper-content-wrapper") &&
                wrapper.querySelectorAll('[role="menu"][data-radix-menu-content]').length === 1 && wrapper.querySelector('[role="menu"][data-radix-menu-content]') === menu &&
                !wrapper.hasAttribute("role") && !wrapper.hasAttribute("tabindex") && visible(wrapper) && !menu.closest('a,area,form,[role="link"]') &&
                menu.querySelectorAll('[role="menuitem"]').length === 6 && items.length === 6 && items.every(n => n.hasAttribute("data-radix-collection-item") && n.closest('[role="menu"]') === menu))
                return menu;
            const entry = menu.getAnimations().filter(animation => {
                if (!(animation instanceof CSSAnimation) || !(animation.effect instanceof KeyframeEffect) || animation.effect.target !== menu ||
                    !["running", "paused"].includes(animation.playState) && !animation.pending)
                    return false;
                const frames = animation.effect.getKeyframes();
                return frames.length >= 2 && frames.length <= 16 && Number(frames[0]?.opacity) === 0 && Number(frames.at(-1)?.opacity) > 0;
            });
            return entry.length === 1 ? menu : null;
        };
        const animationOwner = menuEntryOpacity();
        const menuControlShown = (node) => {
            if (controlShown(node))
                return true;
            if (!animationOwner || !visible(node) || node.closest('[role="menu"]') !== menu || !node.matches('[role="menuitem"][data-radix-collection-item]') || getComputedStyle(node).pointerEvents === "none")
                return false;
            const bounds = node.getBoundingClientRect();
            if (bounds.width < 2 || bounds.height < 2)
                return false;
            let reached = false;
            for (let part = node, depth = 0; part; part = part.parentElement, depth++) {
                if (depth >= 24)
                    return false;
                const css = getComputedStyle(part);
                if (css.display === "none" || css.visibility !== "visible" || Number(css.opacity) === 0 && part !== animationOwner || css.clip !== "auto" ||
                    /^(?:inset\(50%|circle\(0(?:px|%|\s|\)))/u.test(css.clipPath))
                    return false;
                if (part === animationOwner)
                    reached = true;
            }
            return reached;
        };
        const menuText = (node) => ownedCompactText(node, 100, menuControlShown(node) ? animationOwner ?? undefined : undefined);
        const exactMenuLabel = (node, pattern) => {
            const text = menuText(node);
            if (!pattern.test(text))
                return false;
            const explicit = node.getAttribute("aria-label")?.replace(/\s+/gu, " ").trim();
            const labelledBy = node.getAttribute("aria-labelledby");
            const references = labelledBy?.trim().split(/\s+/u).filter(Boolean) ?? [];
            if (explicit && explicit !== text)
                return false;
            const title = node.getAttribute("title")?.replace(/\s+/gu, " ").trim();
            if (title && title !== text)
                return false;
            if (labelledBy !== null) {
                if (!references.length || new Set(references).size !== references.length)
                    return false;
                const values = references.map(id => { const found = document.querySelectorAll('#' + CSS.escape(id)); return found.length === 1 && node.contains(found[0]) && visible(found[0]) ? ownedCompactText(found[0], 100, animationOwner ?? undefined) : ""; });
                if (values.some(value => !value) || values.join(" ") !== text)
                    return false;
            }
            return true;
        };
        // Read-only acquisition may occur while Radix still paints the
        // reciprocal menu. In a detached provider view, even text fallback
        // can be empty until opacity settles. Delay catalogue interpretation
        // only for the exact, geometrically visible transient paint condition.
        if (request.menuOnly && request.operation === "read-menu" && items.some(node => {
            if (menuControlShown(node) || !visible(node))
                return false;
            const bounds = node.getBoundingClientRect();
            let transparent = false, clipping = false;
            for (let part = node, depth = 0; part && depth < 12; part = part.parentElement, depth++) {
                const css = getComputedStyle(part);
                if (Number(css.opacity) === 0)
                    transparent = true;
                if (css.clip !== "auto" || /^(?:inset\(50%|circle\(0(?:px|%|\s|\)))/u.test(css.clipPath) || css.visibility !== "visible" || css.display === "none")
                    clipping = true;
            }
            return bounds.width >= 2 && bounds.height >= 2 && transparent && !clipping;
        })) {
            const css = getComputedStyle(menu), animationCount = Math.min(9, menu.getAnimations().length);
            const parent = menu.parentElement, wrapper = Boolean(parent?.hasAttribute("data-radix-popper-content-wrapper"));
            return result("waiting", undefined, "sidebar-project-menu-item-paint:" + [Number(css.opacity) === 0, css.animationName !== "none", Boolean(animationOwner), wrapper, Boolean(parent && Number(getComputedStyle(parent).opacity) === 0)].map(bit => bit ? 1 : 0).join("") + ":" + animationCount);
        }
        const home = items.filter(node => node.closest('[role="menu"]') === menu && node.hasAttribute("data-radix-collection-item") && exactMenuLabel(node, /^(?:Project home|Proje ana sayfası)$/iu));
        const settings = items.filter(node => node.closest('[role="menu"]') === menu && node.hasAttribute("data-radix-collection-item") && exactMenuLabel(node, /^(?:Project settings|Proje ayarları)$/iu));
        const item = home.length === 1 ? home[0] : undefined;
        const rect = item?.getBoundingClientRect(), html = item instanceof HTMLElement;
        let opacityZero = false, clipped = false;
        for (let part = item ?? null, depth = 0; part && depth < 12; part = part.parentElement, depth++) {
            const css = getComputedStyle(part);
            if (Number(css.opacity) === 0)
                opacityZero = true;
            if (css.clip !== "auto" || /^(?:inset\(50%|circle\(0(?:px|%|\s|\)))/u.test(css.clipPath) || css.visibility !== "visible" || css.display === "none")
                clipped = true;
        }
        const bit = (value) => value ? 1 : 0;
        const painted = Boolean(item && menuControlShown(item)), disabled = Boolean(item && (item.getAttribute("aria-disabled") === "true" || item.hasAttribute("disabled") || item.hasAttribute("data-disabled")));
        const ancestorLink = Boolean(item?.parentElement?.closest('a,area,[href],[role="link"]'));
        const decorativeUse = (node) => {
            if (node.namespaceURI !== "http://www.w3.org/2000/svg" || node.localName !== "use" || !node.closest('svg[aria-hidden="true"]') ||
                node.hasAttribute("role") || node.hasAttribute("tabindex") || node.hasAttribute("focusable") && node.getAttribute("focusable") !== "false" ||
                Array.from(node.attributes).some(attribute => /^on/iu.test(attribute.name)))
                return false;
            const svg = node.closest("svg");
            if (!svg || svg.getAttribute("aria-hidden") !== "true" || svg.hasAttribute("role") || svg.hasAttribute("tabindex") ||
                Array.from(svg.attributes).some(attribute => /^on/iu.test(attribute.name)) || (() => { const control = svg.closest('a,area,[role="link"],button,[role="button"]'); return Boolean(control && control !== item); })())
                return false;
            for (let part = node, depth = 0; part && part !== svg && depth < 8; part = part.parentElement, depth++) {
                if (part.hasAttribute("role") || part.hasAttribute("tabindex") || part.hasAttribute("focusable") && part.getAttribute("focusable") !== "false" ||
                    Array.from(part.attributes).some(attribute => /^on/iu.test(attribute.name)))
                    return false;
            }
            const href = node.getAttribute("href"), xlink = node.getAttributeNS("http://www.w3.org/1999/xlink", "href");
            if (href && xlink && href !== xlink)
                return false;
            try {
                const target = new URL(href ?? xlink ?? "", location.href);
                return target.protocol === "https:" && target.origin === location.origin && !target.username && !target.password && !target.search &&
                    /\.svg$/iu.test(target.pathname) && /^#[A-Za-z0-9_.:-]{1,160}$/u.test(target.hash);
            }
            catch {
                return false;
            }
        };
        const descendantHrefs = item ? Array.from(item.querySelectorAll('[href],[xlink\\:href]')) : [];
        const decorativeCount = descendantHrefs.filter(decorativeUse).length;
        const childLink = Boolean(item && (item.querySelector('a,area,[role="link"]') || descendantHrefs.some(node => !decorativeUse(node))));
        const ancestorForm = Boolean(item?.closest('form')), childForm = Boolean(item?.querySelector('form'));
        const ownLink = Boolean(item?.matches('a,area,[href],[role="link"]'));
        const tag = item instanceof HTMLAnchorElement ? "a" : item instanceof HTMLButtonElement ? "button" : item?.tagName === "DIV" ? "div" : item ? "other" : "none";
        const diagnostic = "project-home-gate items=" + items.length + " home=" + home.length + " settings=" + settings.length + " tag=" + tag +
            " hrefs=" + Math.min(99, descendantHrefs.length) + "/" + Math.min(99, decorativeCount) + " bits=" + [bit(html), bit(item && visible(item)), bit(painted), bit(rect && rect.width >= 2 && rect.height >= 2), bit(disabled), bit(ownLink), bit(ancestorLink), bit(childLink), bit(ancestorForm), bit(childForm), bit(opacityZero), bit(clipped)].join("/");
        if (home.length !== 1)
            return result("refused", undefined, "sidebar-project-home-label", diagnostic);
        if (settings.length !== 1)
            return result("refused", undefined, "sidebar-project-settings-label", diagnostic);
        if (request.operation === "read-menu" || action.menuItems) {
            const recognized = [
                { id: "settings", pattern: /^(?:Project settings|Proje ayarları)$/iu },
                { id: "pin", pattern: /^(?:Pin project|Projeyi sabitle)$/iu },
                { id: "unpin", pattern: /^(?:Unpin project|Projenin sabitlemesini kaldır)$/iu },
                { id: "share", pattern: /^(?:Share project|Projeyi paylaş)$/iu },
                { id: "rename", pattern: /^(?:Rename project|Projeyi yeniden adlandır)$/iu },
                { id: "home", pattern: /^(?:Project home|Proje ana sayfası)$/iu },
                { id: "delete", pattern: /^(?:Delete project|Projeyi sil)$/iu },
            ];
            const catalogue = [];
            if (action.homeDispatched || action.closed)
                return result("refused", undefined, "sidebar-project-menu-stale");
            for (const node of items) {
                if (!(node instanceof HTMLElement) || node.closest('[role="menu"]') !== menu || !node.hasAttribute("data-radix-collection-item") ||
                    node.querySelector('button,a[href],input,select,textarea,[role="button"],[role="menuitem"],[contenteditable="true"]'))
                    return result("refused", undefined, "sidebar-project-menu-item-structure");
                // Radix's opening animation may initially leave a genuine visible
                // item at opacity zero. Require positive painted content before
                // returning choices, but let that bounded transient condition settle.
                if (!menuControlShown(node)) {
                    const bounds = node.getBoundingClientRect();
                    let transparent = false, clipping = false;
                    for (let part = node, depth = 0; part && depth < 12; part = part.parentElement, depth++) {
                        const css = getComputedStyle(part);
                        if (Number(css.opacity) === 0)
                            transparent = true;
                        if (css.clip !== "auto" || /^(?:inset\(50%|circle\(0(?:px|%|\s|\)))/u.test(css.clipPath) || css.visibility !== "visible" || css.display === "none")
                            clipping = true;
                    }
                    if (visible(node) && bounds.width >= 2 && bounds.height >= 2 && transparent && !clipping)
                        return result("waiting", undefined, "sidebar-project-menu-item-paint");
                    return result("refused", undefined, "sidebar-project-menu-item-unpainted");
                }
                const candidates = recognized.filter(item => exactMenuLabel(node, item.pattern));
                if (candidates.length !== 1)
                    return result("refused", undefined, "sidebar-project-menu-label");
                const id = candidates[0].id;
                // Only the already verified Project home path is an actionable
                // navigation. Other actual commands stay visibly disabled until
                // separately proven exact flows exist; no generic menu click.
                catalogue.push({ node, item: { id, label: menuText(node), disabled: !(id === "home" || id === "settings" || id === "rename" || id === "pin" && action.owner.group === "projects" || id === "unpin" && action.owner.group === "pinned") || node.getAttribute("aria-disabled") === "true" || node.hasAttribute("data-disabled") || node.matches(":disabled") } });
            }
            if (catalogue.length !== 6 || new Set(catalogue.map(row => row.item.id)).size !== 6 ||
                catalogue.filter(row => row.item.id === "pin" || row.item.id === "unpin").length !== 1 ||
                !["settings", "share", "rename", "home", "delete"].every(id => catalogue.some(row => row.item.id === id)))
                return result("refused", undefined, "sidebar-project-menu-catalogue");
            if (action.menuItems && (action.menuItems.length !== catalogue.length || catalogue.some((row, i) => row.node !== action.menuItems[i].node || JSON.stringify(row.item) !== JSON.stringify(action.menuItems[i].item))))
                return result("refused", undefined, "sidebar-project-menu-changed");
            if (request.operation === "read-menu") {
                action.menuItems = catalogue;
                return result("confirmed", action.owner.item.title, undefined, catalogue.map(row => row.item));
            }
            if (["choose-settings", "choose-rename", "choose-pin", "choose-unpin"].includes(request.operation)) {
                const choice = request.operation === "choose-settings" ? "settings" : request.operation === "choose-rename" ? "rename" : request.operation === "choose-pin" ? "pin" : "unpin", selected = catalogue.filter(row => row.item.id === choice && !row.item.disabled);
                if (selected.length !== 1 || action.rename || action.transfer || action.settings)
                    return result("refused", undefined, "project-menu-choice");
                const node = selected[0].node;
                if (node.closest('a,area,[href],[role="link"],form') || node.querySelector('a[href],button,input,select,textarea,form') || node instanceof HTMLButtonElement && !safeSidebarButton(node))
                    return result("refused", undefined, "project-menu-choice");
                if (choice === "settings") {
                    if (!action.settingsIdle || !createIdleStill(action.settingsIdle, menu))
                        return result("refused", undefined, "project-settings-idle");
                    // The exact Radix item closed the old menu in the detached live
                    // view, but no settings dialog appeared. Unlike a raw click on an
                    // unfocused menu item, keyboard activation must target its actual
                    // focused collection item. Focus once and re-prove the same owner,
                    // exact label, idle controls and physical node before dispatch.
                    if (!node.matches('[role="menuitem"][data-radix-collection-item]') || node.tabIndex !== -1 && node.tabIndex !== 0)
                        return result("refused", undefined, "project-settings-focus-shape");
                    node.focus({ preventScroll: true });
                    if (document.activeElement !== node || !node.isConnected || node.closest('[role="menu"]') !== menu || action.menu !== menu ||
                        !menu.matches('[role="menu"][data-radix-menu-content][data-state="open"]') || overflow.getAttribute("aria-expanded") !== "true" ||
                        overflow.getAttribute("aria-controls") !== menu.id || menu.getAttribute("aria-labelledby") !== overflow.id || !overflow.isConnected || !overflow.id || !menu.id ||
                        document.querySelectorAll('#' + CSS.escape(overflow.id)).length !== 1 || document.querySelectorAll('#' + CSS.escape(menu.id)).length !== 1 ||
                        all(document, '[role="menu"][data-state="open"],[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"],[role="listbox"][data-state="open"],[aria-modal="true"]').some(n => n !== menu) ||
                        !exactMenuLabel(node, /^(?:Project settings|Proje ayarları)$/iu) || !menuControlShown(node) ||
                        node.getAttribute("aria-disabled") === "true" || node.hasAttribute("data-disabled") || node.matches(":disabled") ||
                        node.closest('a,area,[href],[role="link"],form') || node.querySelector('a[href],button,input,select,textarea,form') || node instanceof HTMLButtonElement && !safeSidebarButton(node) ||
                        navigationRouteOf(location.href) !== originRoute || world.__equinoxAssistantAdapterDocument !== docNonce || Date.now() >= input.expiresAt ||
                        !createIdleStill(action.settingsIdle, menu))
                        return result("refused", undefined, "project-settings-focus-changed");
                    action.settings = {};
                    // A single Enter keydown is the native ARIA menuitem selection
                    // path. Radix handles the event; never follow it with click or
                    // another key if the dialog fails to appear.
                    node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
                    return result("dispatched", action.owner.item.title);
                }
                else if (choice === "rename")
                    action.rename = {};
                else
                    action.transfer = choice === "pin" ? "pinned" : "projects";
                node.click();
                return result("dispatched", action.owner.item.title);
            }
            if (!catalogue.some(row => row.node === home[0] && row.item.id === "home" && !row.item.disabled))
                return result("refused", undefined, "sidebar-project-home-unavailable");
        }
        if (request.operation !== "choose-home" || action.homeDispatched || action.closed || !html || disabled)
            return result("refused", undefined, "sidebar-project-home-control", diagnostic);
        // Radix animates menu opacity on entry. The exact item can be
        // semantically present before its painted control is ready; wait for
        // positive real rendering instead of rejecting instantly or clicking
        // a hidden control. No second trigger or item click is attempted.
        if (!painted) {
            if (item && visible(item) && rect && rect.width >= 2 && rect.height >= 2 && opacityZero && !clipped)
                return result("waiting", undefined, "sidebar-project-home-control-paint", diagnostic);
            return result("refused", undefined, "sidebar-project-home-control", diagnostic);
        }
        if (item instanceof HTMLAnchorElement) {
            const destination = projectRouteOf(item.href);
            if (!destination || projectIdOf(destination) !== action.owner.item.projectId || item.target && item.target !== "_self" || item.hasAttribute("download") || ancestorLink || ancestorForm || childForm)
                return result("refused", undefined, "sidebar-project-home-control", diagnostic);
            action.homeDispatched = true;
            location.assign(destination);
        }
        else {
            if (!item || ownLink || ancestorLink || childLink || ancestorForm || childForm || item instanceof HTMLButtonElement && !safeSidebarButton(item))
                return result("refused", undefined, "sidebar-project-home-control", diagnostic);
            action.homeDispatched = true;
            item.click();
        }
        return result("dispatched", action.owner.item.title);
    }
    if (projectRouteOf(originRoute))
        return projectPageProjection();
    const transientReasons = new Set(["composer-unavailable", "workspace-unavailable", "generation-ambiguous", "send-ambiguous", "turn-ambiguous", "turn-unavailable", "history-unavailable", "response-unavailable"]);
    const readiness = () => {
        const route = routeOf(location.href);
        if (!route || route !== originRoute)
            return { observation: base("loading", "provider-changed") };
        const formNodes = all(document, 'form[data-chatgpt-composer]');
        if (formNodes.some(form => form.hasAttribute("data-logged-out") && visible(form)))
            return { observation: base("provider", "sign-in", route) };
        const signedIn = formNodes.filter(form => !form.hasAttribute("data-logged-out"));
        const sidebar = document.querySelector('#app-shell-sidebar');
        if (document.readyState === "loading" || signedIn.length !== 1 || !sidebar ||
            !sidebar.querySelector('[data-sidebar-navigation-root],.sidebar-navigation'))
            return { observation: base("loading", "provider-hydrating", route) };
        const form = signedIn[0];
        const editorSelector = '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]';
        const editorNodes = all(form, editorSelector);
        if (editorNodes.length !== 1)
            return { observation: base("loading", "provider-hydrating", route) };
        const navigationProof = { route, document: docNonce };
        const composer = editorNodes[0];
        const stops = stopButtons(form);
        const working = stops?.length === 1;
        const dirtyText = !emptyEditor(composer);
        const attachment = Boolean(form.querySelector(attachmentSelector) || all(form, 'input[type="file"]').some(node => Boolean(node.files?.length)));
        const dirty = dirtyText || attachment;
        const popup = modalReason() ?? (outsideEditor(form, composer) ? "provider-outside-editor" : null);
        const owner = transcriptOwner(route);
        const approval = owner.scope ? currentPairApproval(owner.scope) ?? outerLayoutApproval(owner.scope, form, sidebar) : null;
        const reason = dirty ? "provider-draft" : popup || !stops ? "provider-controls" : approval ? "active-interactive" : !owner.scope ? "history-unavailable" : "provider-pane-ready";
        const eligibilityReason = dirtyText ? "provider-draft-text" : attachment ? "provider-attachment" : popup ?? (!stops ? "composer-control-bounded" : null) ?? approval ?? owner.reason;
        const returnReady = !dirty && !popup && !approval && Boolean(owner.scope) && visible(composer) && Boolean(stops && stops.length <= 1);
        return { observation: { ...base("provider", reason, route), working, title: (document.title || "ChatGPT").trim().slice(0, 200), returnReady, ...(eligibilityReason ? { eligibilityReason } : {}) }, documentNonce: docNonce, navigationProof };
    };
    const validAttachmentFiles = (files, allowEmpty = false) => Array.isArray(files) && files.length <= (20) &&
        (allowEmpty || files.length > 0) && files.every(file => file && typeof file.name === "string" && Boolean(file.name) && file.name.length <= 255 &&
        !/[\u0000-\u001f\u007f]/u.test(file.name) && Number.isSafeInteger(file.size) && file.size >= 0) &&
        new Set(files.map(file => file.name.normalize("NFC").toLowerCase())).size === files.length && files.reduce((sum, file) => sum + file.size, 0) <= 512 * 1024 * 1024;
    const sameAttachmentFiles = (a, b) => a.length === b.length &&
        a.every((file, i) => file.name === b[i].name && file.size === b[i].size);
    const validAttachmentText = (text) => typeof text === "string" && Boolean(text.trim()) && text.length <= 12000 &&
        !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\r]/u.test(text);
    const tidy = (value, limit = 150) => { const t = value.replace(/\s+/gu, " ").trim(); return t && t.length <= limit && !/[\u0000-\u001f\u007f@]/u.test(t) ? t : ""; };
    const toolModeName = (value) => {
        const norm = value.replace(/\s+/gu, " ").trim().toLowerCase();
        if (/^(?:web search|search the web|search|web'de ara|web’de ara|web araması)$/iu.test(norm))
            return "web-search";
        if (/^(?:deep research|derin araştırma)$/iu.test(norm))
            return "deep-research";
        if (/^(?:create image|create an image|görsel oluştur)$/iu.test(norm))
            return "image";
        if (/^(?:study and learn|çalış ve öğren)$/iu.test(norm))
            return "study";
        return "";
    };
    const safeToolAction = (node) => !(node instanceof HTMLAnchorElement && Boolean(node.getAttribute("href"))) &&
        !(node instanceof HTMLButtonElement && (node.getAttribute("type") === "submit" || node.type === "submit" && node.form !== null)) &&
        !Array.from(node.querySelectorAll('a[href]')).some(link => Boolean(link.getAttribute("href")));
    const modeEvidence = (mode) => {
        // A selected chip is distinct from a merely named tool option. Only
        // an explicit accessible remove action or selected provider button
        // within the exact signed-in composer is positive evidence.
        const forms = shown(document, 'form[data-chatgpt-composer]:not([data-logged-out])');
        if (forms.length !== 1 || !mode)
            return null;
        const hint = hintFromForm(forms[0]);
        const controls = boundedShown(forms[0], 'button,[role="button"],[role="switch"]', 128);
        if (!controls)
            return null;
        const matches = controls.map(node => {
            const title = tidy(label(node), 120);
            const prefix = title.match(/^(?:Remove|Turn off|Disable|Kaldır|Devre dışı bırak)\s+(.+)$/iu);
            const suffix = title.match(/^(.+?)(?:\s+kaldır|\s+devre dışı bırak)$/iu);
            const remove = Boolean(prefix && toolModeName(prefix[1]) === mode || suffix && toolModeName(suffix[1]) === mode);
            const selected = remove || toolModeName(title) === mode && (node.getAttribute("aria-pressed") === "true" || node.getAttribute("aria-checked") === "true" || node.getAttribute("aria-selected") === "true");
            return { node, remove, selected };
        }).filter(item => item.selected);
        const removals = matches.filter(item => item.remove);
        if (removals.length > 1)
            return null;
        const item = removals[0];
        const remove = item?.node instanceof HTMLElement && safeToolAction(item.node) && !item.node.matches(":disabled") && item.node.getAttribute("aria-disabled") !== "true" &&
            !(item.node instanceof HTMLButtonElement && item.node.disabled) ? item.node : null;
        return { selected: matches.length > 0 || Boolean(hint && hint.mode === mode && hintOnly(hint)), remove };
    };
    const modeInComposer = (mode) => modeEvidence(mode)?.selected === true;
    const knownToolModes = ["web-search", "deep-research", "image", "study"];
    const attachmentModesAbsent = (form) => !hintFromForm(form) && knownToolModes.every(mode => {
        const evidence = modeEvidence(mode);
        // Missing/ambiguous evidence is not proof of the absence of a mode.
        return evidence !== null && !evidence.selected;
    });
    const attachmentFormSafe = (form) => {
        const method = form.getAttribute("method");
        const baseTarget = document.querySelector('base[target]')?.getAttribute("target");
        const selfTarget = (target) => !target || target.toLowerCase() === "_self";
        return form.isConnected && routeOf(form.action) === originRoute && selfTarget(form.getAttribute("target")) &&
            selfTarget(baseTarget ?? null) && (method === null || method.toLowerCase() === "post") && !form.closest('a,area,[href],[role="link"]');
    };
    const attachmentButtonSafe = (node, form, type) => node instanceof HTMLButtonElement && node.type === type && node.form === form && form.contains(node) && node.isConnected &&
        !node.closest('a,area,[href],[role="link"]') && !node.hasAttribute("target") &&
        !["form", "formaction", "formtarget", "formmethod", "formenctype", "formnovalidate"].some(attribute => node.hasAttribute(attribute)) &&
        !node.querySelector('a,area,[href],[role="link"],button,input,select,textarea,form,[contenteditable="true"],[role="button"]');
    const attachmentRemoveLabel = (node, name) => {
        const value = node.getAttribute("aria-label") ?? "";
        return value.startsWith(name + " ") && /^(?:Remove|Remove file|Remove attachment|Kaldır|Dosyayı kaldır|Eki kaldır)$/iu.test(value.slice(name.length + 1));
    };
    // The established provider generic picker is exactly one multiple
    // file input with no accept restriction. A composer may also own image,
    // camera or other specialized inputs. They are never selected, and any
    // foreign, ambiguous or occupied specialized input refuses ownership.
    const attachmentFileInputs = (form) => {
        const nodes = all(document, 'input[type="file"]');
        if (!nodes.length || nodes.length > 16 || nodes.some(node => !(node instanceof HTMLInputElement) || !node.isConnected ||
            !form.contains(node) || node.form !== form || node.files === null))
            return null;
        const inputs = nodes;
        // An explicitly empty accept is also generic for ambiguity detection,
        // but only the established absent-accept selector may be dispatched.
        const generic = inputs.filter(input => input.multiple && !input.getAttribute("accept"));
        if (generic.length !== 1)
            return null;
        const input = generic[0];
        if (input.hasAttribute("accept") || input.matches(":disabled") || inputs.some(other => other !== input && other.files.length !== 0))
            return null;
        return { input, inputs };
    };
    const sameAttachmentInputs = (a, b) => Boolean(a && a.length === b.length && a.every((node, i) => node === b[i]));
    const attachmentContext = (requireEmpty) => {
        if (document.readyState === "loading" || modalReason() || shown(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"],[data-state="open"][data-side],[data-state="open"][data-align],[data-mention-section-id="chatgpt-primary"],[data-mention-section-id="plugins"]').length)
            return null;
        const forms = shown(document, 'form[data-chatgpt-composer]'), sidebar = document.querySelector("#app-shell-sidebar");
        if (forms.length !== 1 || !(forms[0] instanceof HTMLFormElement) || forms[0].hasAttribute("data-logged-out") ||
            !sidebar || !sidebar.querySelector('[data-sidebar-navigation-root],.sidebar-navigation'))
            return null;
        const form = forms[0], editors = shown(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]');
        const inputProof = attachmentFileInputs(form);
        if (editors.length !== 1 || !(editors[0] instanceof HTMLElement) || !inputProof)
            return null;
        const composer = editors[0], fileInput = inputProof.input, fileInputs = inputProof.inputs;
        if (!attachmentFormSafe(form) || !attachmentModesAbsent(form) || !form.contains(composer) || outsideEditor(form, composer) || (requireEmpty ? !emptyEditor(composer) : editorHasObjects(composer)) ||
            stopButtons(form)?.length !== 0 || !fileInput.isConnected || fileInput.form !== form || !fileInput.multiple || fileInput.hasAttribute("accept") ||
            fileInput.matches(":disabled") || fileInput.files === null)
            return null;
        const transcript = transcriptOwner(originRoute);
        if (!transcript.scope || currentPairApproval(transcript.scope) || outerLayoutApproval(transcript.scope, form, sidebar))
            return null;
        const cards = boundedShown(form, 'span[class*="group/composer-attachment"],img[alt]', 64), buttons = boundedShown(form, 'button[aria-label]', 128);
        if (!cards || !buttons)
            return null;
        const uploadBusy = form.matches('[aria-busy="true"],[data-testid*="upload-progress"]') || Boolean(form.querySelector('[aria-busy="true"],[data-testid*="upload-progress"]'));
        return { form, composer, fileInput, fileInputs, cards, buttons, uploadBusy };
    };
    // This evidence-only diagnostic deliberately reports bounded counts and
    // boolean gates, never a path, file name/value, account text or raw DOM.
    const attachmentGateDiagnostic = (form, composer, sidebar, scope, capability, proof) => {
        const n = (value) => Math.min(99, value), bit = (value) => value ? 1 : 0;
        const inputs = all(document, 'input[type="file"]'), inside = all(form, 'input[type="file"]');
        if (inputs.length > 128 || inside.length > 128)
            return `attachment-gate: cap=${bit(capability)}; proof=${bit(proof)}; files-budget=${n(inputs.length)}/${n(inside.length)}`;
        const associated = inputs.filter(input => input instanceof HTMLInputElement && input.form === form);
        const generic = associated.filter(input => input instanceof HTMLInputElement && input.multiple && !input.getAttribute("accept"));
        const exact = inside.filter(input => input instanceof HTMLInputElement && input.form === form && input.multiple && !input.hasAttribute("accept"));
        const emptyAccept = generic.filter(input => input.hasAttribute("accept"));
        const typedForms = shown(document, 'form[data-chatgpt-composer]');
        const editors = shown(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]');
        const popups = shown(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"],[data-state="open"][data-side],[data-state="open"][data-align],[data-mention-section-id="chatgpt-primary"],[data-mention-section-id="plugins"]');
        const method = form.getAttribute("method"), target = form.getAttribute("target"), baseTarget = document.querySelector('base[target]')?.getAttribute("target");
        const self = (value) => !value || value.toLowerCase() === "_self";
        const modes = knownToolModes.map(mode => modeEvidence(mode));
        const busy = form.matches('[aria-busy="true"],[data-testid*="upload-progress"]') || Boolean(form.querySelector('[aria-busy="true"],[data-testid*="upload-progress"]'));
        return `attachment-gate: cap=${bit(capability)}; proof=${bit(proof)}; route=${bit(routeOf(location.href) === originRoute)}; auth=${bit(typedForms.length === 1 && !form.hasAttribute("data-logged-out") && Boolean(sidebar.querySelector('[data-sidebar-navigation-root],.sidebar-navigation')))}; forms=${n(typedForms.length)}; editors=${n(editors.length)}; empty=${bit(emptyEditor(composer))}; outside=${bit(outsideEditor(form, composer))}; idle=${bit(stopButtons(form)?.length === 0)}; scope=${bit(Boolean(scope))}; mode=${n(modes.filter(mode => mode?.selected).length)}/${n(modes.filter(mode => mode === null).length)}; popup=${n(popups.length)}; form=${bit(form instanceof HTMLFormElement && attachmentFormSafe(form))}; action=${bit(form instanceof HTMLFormElement && routeOf(form.action) === originRoute)}; self=${bit(self(target) && self(baseTarget))}; method=${bit(method === null || method.toLowerCase() === "post")}; files=${n(inputs.length)}/${n(inside.length)}/${n(associated.length)}; generic=${n(generic.length)}; exact=${n(exact.length)}; emptyAccept=${n(emptyAccept.length)}; disabled=${n(generic.filter(input => input.matches(":disabled")).length)}; occupied=${n(associated.filter(input => input instanceof HTMLInputElement && Boolean(input.files?.length)).length)}; cards=${n(all(form, attachmentSelector + ',img[alt]').length)}; busy=${bit(busy)}`;
    };
    const attachmentEvidence = (context, files) => {
        const { form, composer, fileInput, cards, buttons, uploadBusy } = context;
        if (fileInput.files.length && (fileInput.files.length !== files.length || files.some(expected => Array.from(fileInput.files).filter(file => expected.name === file.name && expected.size === file.size).length !== 1)))
            return { status: "refused" };
        if (uploadBusy || cards.length !== files.length)
            return { status: "waiting" };
        const attachmentMarkers = all(form, attachmentSelector);
        if (attachmentMarkers.length > 96 || attachmentMarkers.some(marker => !cards.some(card => card === marker || card.contains(marker) || marker.contains(card))))
            return { status: "refused" };
        const matched = [];
        for (const { name } of files) {
            const named = [...buttons.filter(node => node.getAttribute("aria-label") === name), ...cards.filter(node => node instanceof HTMLImageElement && node.alt === name)];
            const removes = buttons.filter(node => attachmentRemoveLabel(node, name));
            if (named.length !== 1 || removes.length !== 1)
                return { status: "waiting" };
            const card = cards.filter(node => node === named[0] || node.contains(named[0]));
            if (card.length !== 1 || matched.includes(card[0]))
                return { status: "refused" };
            let scope = card[0], ownedRemove = false;
            for (let depth = 0; scope && scope !== form && depth < 4; depth++, scope = scope.parentElement) {
                if (cards.some(other => other !== card[0] && scope.contains(other)) || scope.contains(composer))
                    break;
                if (scope.contains(removes[0])) {
                    ownedRemove = true;
                    break;
                }
            }
            if (!ownedRemove || !attachmentButtonSafe(removes[0], form, "button") || !controlShown(removes[0]) || !enabled(removes[0]))
                return { status: "refused" };
            matched.push(card[0], named[0], removes[0]);
        }
        return { status: "confirmed", nodes: matched };
    };
    const sameAttachmentNodes = (actual, expected) => actual.length === expected.length && actual.every((node, i) => node === expected[i]);
    if (input.nativeAttachment) {
        const request = input.nativeAttachment;
        const result = (value) => ({ observation: base("provider", "native-attachment", originRoute), nativeAttachment: value, documentNonce: docNonce });
        if (input.expectedRoute !== originRoute || request.document !== docNonce || !input.expiresAt || Date.now() >= input.expiresAt || !request.composerIdentity)
            return result({ status: "refused" });
        const context = attachmentContext(request.operation !== "click");
        if (!context)
            return result({ status: "refused" });
        const { form, composer, fileInput, fileInputs, uploadBusy } = context;
        const empty = !form.querySelector(attachmentSelector + ',img[alt]') && fileInput.files.length === 0 && !uploadBusy;
        const prior = world.__equinoxAssistantNativeAttachment;
        if (request.operation === "admit") {
            const menu = world.__equinoxAssistantNativeMenu;
            if (!empty || !menu || menu.kind !== "files" || menu.route !== originRoute || menu.activeModes?.length !== 0 || menu.triggerForm !== form || menu.triggerComposer !== composer || menu.attachmentInput !== fileInput || !sameAttachmentInputs(menu.attachmentInputs, fileInputs))
                return result({ status: "refused" });
            world.__equinoxAssistantNativeAttachment = { document: docNonce, route: originRoute, identity: request.composerIdentity, form, composer, input: fileInput, inputs: fileInputs };
            return result({ status: "admitted", identity: request.composerIdentity });
        }
        const exactOwner = (current) => Boolean(current && prior && prior.document === docNonce && prior.route === originRoute && prior.identity === request.composerIdentity &&
            prior.form === current.form && prior.composer === current.composer && prior.input === current.fileInput && sameAttachmentInputs(prior.inputs, current.fileInputs));
        if (!prior || !exactOwner(context))
            return result({ status: "refused" });
        if (request.operation === "check")
            return result(empty && !prior.owned && !prior.removing && !prior.clicked ? { status: "admitted", identity: prior.identity } : { status: "refused" });
        const files = request.files, removalProof = request.operation === "remove-proof" || request.operation === "finish-remove";
        if (!files || !validAttachmentFiles(files, removalProof))
            return result({ status: "refused" });
        const evidence = attachmentEvidence(context, files);
        if (evidence.status !== "confirmed" || !evidence.nodes)
            return result({ status: evidence.status });
        const nodes = evidence.nodes, names = files.map(file => file.name);
        const observe = () => {
            if (!prior.observed || !sameAttachmentNodes(nodes, prior.observed.nodes) || names.length !== prior.observed.names.length || names.some((name, i) => name !== prior.observed.names[i]))
                prior.observed = { nodes, identity: input.nonce, names };
            return prior.observed.identity;
        };
        if (request.operation === "confirm" || request.operation === "own") {
            if (prior.owned || prior.removing || prior.clicked)
                return result({ status: "refused" });
            const identity = observe();
            if (request.operation === "own") {
                if (identity !== request.proofIdentity)
                    return result({ status: "refused" });
                prior.owned = { files: files.map(file => ({ ...file })), nodes: [...nodes], identity };
            }
            return result({ status: "confirmed", identity });
        }
        const owned = prior.owned;
        if (!owned || prior.clicked || request.proofIdentity !== owned.identity)
            return result({ status: "refused" });
        if (removalProof) {
            const removing = prior.removing;
            if (!removing || !sameAttachmentFiles(files, removing.remaining) || !sameAttachmentNodes(nodes, removing.remainingNodes) || removing.removed.isConnected)
                return result({ status: "refused" });
            const identity = observe();
            if (request.operation === "finish-remove") {
                if (request.completionIdentity !== identity)
                    return result({ status: "refused" });
                delete prior.removing;
                if (files.length)
                    prior.owned = { files: files.map(file => ({ ...file })), nodes: [...nodes], identity };
                else {
                    delete prior.owned;
                    delete world.__equinoxAssistantNativeAttachment;
                }
            }
            return result({ status: "confirmed", identity });
        }
        if (prior.removing || !sameAttachmentFiles(files, owned.files) || !sameAttachmentNodes(nodes, owned.nodes))
            return result({ status: "refused" });
        if (request.operation === "remove") {
            if (prior.insertion)
                return result({ status: "refused" });
            const index = owned.files.findIndex(file => file.name === request.name);
            if (index < 0)
                return result({ status: "refused" });
            const remove = nodes[index * 3 + 2];
            // Revalidate the exact per-card label, physical button and local
            // action at dispatch. Reset, form overrides and link wrappers never
            // acquire click rights even inside an otherwise verified card.
            if (!attachmentButtonSafe(remove, form, "button") || !attachmentRemoveLabel(remove, owned.files[index].name) || !enabled(remove) || !controlShown(remove) ||
                !attachmentFormSafe(form) || !attachmentModesAbsent(form) || Date.now() >= input.expiresAt || routeOf(location.href) !== originRoute)
                return result({ status: "refused" });
            prior.removing = { name: owned.files[index].name, remaining: owned.files.filter((_, i) => i !== index),
                remainingNodes: owned.nodes.filter((_, i) => Math.floor(i / 3) !== index), removed: owned.nodes[index * 3], nonce: input.nonce };
            delete prior.observed;
            remove.click(); // One exact, user-admitted named card removal.
            return result({ status: "dispatched" });
        }
        if (!validAttachmentText(request.text))
            return result({ status: "refused" });
        const text = request.text, check = inspect();
        const observation = check.observation;
        if (!observation.identity || observation.route !== originRoute || check.activeInteractive || observation.working || check.composer !== composer || !check.attachment)
            return result({ status: "refused" });
        if (request.operation === "insert") {
            if (prior.insertion || !emptyEditor(composer) || !attachmentFormSafe(form) || check.send && !attachmentButtonSafe(check.send, form, "submit"))
                return result({ status: "refused" });
            composer.focus();
            const fresh = attachmentContext(true), next = fresh ? attachmentEvidence(fresh, files) : null;
            const focused = inspect();
            if (document.activeElement !== composer || !exactOwner(fresh) || next?.status !== "confirmed" || !next.nodes || !sameAttachmentNodes(next.nodes, owned.nodes) ||
                focused.observation.identity !== observation.identity || focused.activeInteractive || focused.observation.working ||
                !attachmentFormSafe(form) || focused.send && !attachmentButtonSafe(focused.send, form, "submit") || Date.now() >= input.expiresAt)
                return result({ status: "refused" });
            prior.insertion = { text, userIdentity: observation.lastUser, observationIdentity: observation.identity };
            try {
                if (!document.execCommand("insertText", false, text))
                    return result({ status: "waiting" });
            }
            catch {
                return result({ status: "waiting" });
            }
            const after = attachmentContext(false), proof = after ? attachmentEvidence(after, files) : null;
            if (!exactOwner(after) || proof?.status !== "confirmed" || !proof.nodes || !sameAttachmentNodes(proof.nodes, owned.nodes) || exactText(composer) !== text)
                return result({ status: "waiting" });
            return result({ status: "inserted", userIdentity: observation.lastUser });
        }
        const insertion = prior.insertion;
        if (request.operation !== "click" || !insertion || insertion.text !== text || insertion.observationIdentity !== observation.identity ||
            insertion.userIdentity !== observation.lastUser || exactText(composer) !== text || document.activeElement !== composer)
            return result({ status: "refused" });
        const send = check.send;
        if (!send)
            return result({ status: "waiting" });
        // The provider's actual submit may appear only after text insertion.
        // A present but unsafe submit is a refusal, not a retryable wait.
        if (!attachmentFormSafe(form) || !attachmentModesAbsent(form) || !attachmentButtonSafe(send, form, "submit"))
            return result({ status: "refused" });
        if (!enabled(send) || !controlShown(send))
            return result({ status: "waiting" });
        if (Date.now() >= input.expiresAt || routeOf(location.href) !== originRoute)
            return result({ status: "refused" });
        if (originRoute === "https://chatgpt.com/" && observation.lastUser === null) {
            const roots = boundedShown(document, '[data-chatgpt-conversation-selection-target]', 8);
            const alias = roots?.length === 1 ? roots[0].getAttribute("data-chatgpt-conversation-selection-target") : null;
            world.__equinoxAssistantAliasAdmission = { document: docNonce, expiresAt: Date.now() + 15000, expectedText: text, ...(alias?.startsWith("local-chatgpt:") ? { alias } : {}) };
        }
        prior.clicked = true;
        delete prior.insertion;
        send.click(); // Never retry a dispatched or ambiguous click.
        return result({ status: "dispatched", userIdentity: observation.lastUser, identity: owned.identity });
    }
    if (input.nativeMenu) {
        const request = input.nativeMenu;
        const result = (value) => ({ observation: base("provider", "native-menu", originRoute), nativeMenu: value, documentNonce: docNonce });
        if (input.expectedRoute !== originRoute || !input.expiresAt || Date.now() >= input.expiresAt ||
            (request.document !== undefined ? request.document !== docNonce : request.operation !== "status" && request.operation !== "recover-status"))
            return result({ status: "refused" });
        const active = (node) => node.isConnected && !node.closest('[hidden],[inert],[aria-hidden="true"],[data-state="closed"]');
        const menus = () => shown(document, '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]').filter(active);
        const signedIn = shown(document, 'form[data-chatgpt-composer]:not([data-logged-out])');
        const pickerSelector = '[data-testid="composer-intelligence-picker-content"],[data-model-picker-view]';
        const current = world.__equinoxAssistantNativeMenu;
        const same = Boolean(current && current.route === originRoute && current.session === request.session && current.kind === request.kind);
        const countClass = (n) => Math.min(2, n);
        const searchName = (value) => /^(?:Search chats|Search conversations|Search chat history|Search history|Sohbetlerde ara|Sohbetleri ara|Sohbet ara|Sohbet geçmişinde ara)(?:…|\.\.\.)?$/iu.test(value.trim());
        const genericSearch = (value) => /^(?:Search|Ara)(?:…|\.\.\.)?$/iu.test(value.trim());
        const controlName = (node, pattern) => {
            if (node.matches('button[data-list-navigation-item]') && node.closest('[data-mention-section-id="chatgpt-primary"],[data-mention-section-id="plugins"]') && visible(node)) {
                const candidates = all(node, 'span.truncate.shrink-0').filter(span => span.isConnected && !span.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'));
                if (candidates.length === 1) {
                    const exact = candidates[0], style = getComputedStyle(exact);
                    const range = document.createRange();
                    range.selectNodeContents(exact);
                    const painted = Array.from(range.getClientRects()).some(rect => rect.width > 0 && rect.height > 0);
                    const text = tidy(exact.textContent || "", 120);
                    if (style.display !== "none" && style.visibility === "visible" && painted && pattern.test(text))
                        return text;
                }
            }
            // Provider rows can render a subtitle or keyboard shortcut below
            // their primary label. Only an exact accessible or first visible
            // line may establish the requested action.
            const lines = textOf(node).split(/\n/u).map(line => tidy(line, 120)).filter(Boolean);
            const values = [node.getAttribute("aria-label") || "", lines[0] || "", tidy(label(node), 120)];
            const recognized = values.find(value => pattern.test(value.trim()))?.trim();
            if (recognized)
                return recognized;
            const leaves = boundedShown(node, 'span,div,p', 64);
            if (!leaves)
                return "";
            const exact = Array.from(new Set(leaves.filter(leaf => !shown(leaf, 'span,div,p').length)
                .map(leaf => tidy(textOf(leaf), 120)).filter(value => pattern.test(value))));
            return exact.length === 1 ? exact[0] : "";
        };
        const historyDestination = (node) => {
            // The actual provider search result can decorate its same-origin
            // conversation href with search state. The local app opens the
            // canonical observed conversation path only. Never forward search
            // terms, fragments, arbitrary path, credentials or external origins.
            try {
                const url = new URL(node.href);
                if (url.origin !== "https://chatgpt.com" || url.username || url.password)
                    return null;
                const target = routeOf(url.origin + url.pathname);
                return target && target !== "https://chatgpt.com/" ? target : null;
            }
            catch {
                return null;
            }
        };
        const historyTitle = (node) => {
            const explicit = boundedShown(node, '[data-conversation-title],[data-testid="conversation-title"],[role="heading"],h1,h2,h3,h4', 16);
            if (explicit?.length === 1) {
                const title = tidy(textOf(explicit[0]), 160);
                if (title)
                    return title;
            }
            const first = tidy(textOf(node).split(/\n/u)[0] ?? "", 160);
            if (first)
                return first;
            const accessible = tidy(node.getAttribute("aria-label") || node.getAttribute("title") || "", 160);
            if (accessible)
                return accessible;
            const leaves = boundedShown(node, 'span,div,p', 64);
            if (!leaves)
                return "";
            return leaves.filter(leaf => !shown(leaf, 'span,div,p').length)
                .map(leaf => tidy(textOf(leaf), 160)).find(Boolean) ?? "";
        };
        const historyNamed = (popup) => searchName(label(popup)) ||
            shown(popup, 'h1,h2,h3,[role="heading"]').some(node => searchName(label(node)));
        const historyInput = (popup, linked = false, expectedQuery) => {
            const inputs = shown(popup, 'input[type="text"],input[type="search"],input:not([type]),input[role="searchbox"],input[role="combobox"]').filter(node => node instanceof HTMLInputElement && !node.disabled && !node.readOnly);
            const recognized = inputs.filter(node => [node.getAttribute("placeholder"), node.getAttribute("aria-label")].some(value => searchName(value ?? "")));
            const generic = inputs.filter(node => node.getAttribute("role") === "searchbox" || node.matches('input[type="search"]') ||
                [node.getAttribute("placeholder"), node.getAttribute("aria-label")].some(value => genericSearch(value ?? "")));
            const hasConversation = shown(popup, 'a[href]').some(node => node instanceof HTMLAnchorElement && Boolean(historyDestination(node)));
            const queried = expectedQuery !== undefined ? generic.filter(node => node instanceof HTMLInputElement && node.value === expectedQuery) : [];
            const wanted = recognized.length ? recognized : historyNamed(popup) ? inputs : linked || hasConversation ? generic : queried;
            return wanted.length === 1 && wanted[0] instanceof HTMLInputElement ? wanted[0] : null;
        };
        const fileAdd = /^(?:Add photos & files|Add photos and files|Fotoğraf ve dosya ekle)$/iu;
        const fileOther = /^(?:Space files|Web search|Search the web|Deep research|Create image|Alan dosyaları|Web'de ara|Web’de ara|Web araması|Derin araştırma|Görsel oluştur)$/iu;
        const fileControlSelector = 'button,[role="button"],[role="menuitem"],[role="menuitemradio"],[role="option"],[data-mention-item-id],[data-mention-item],[data-mention-item-kind],[data-mention-section-id] [tabindex]';
        const fileSectionSelector = '[data-mention-section-id="chatgpt-primary"],[data-mention-section-id="plugins"]';
        const filesNamed = (popup) => {
            const controls = boundedShown(popup, fileControlSelector, 96);
            if (!controls)
                return false;
            const hasAdd = controls.some(node => Boolean(controlName(node, fileAdd)));
            const hasOther = controls.some(node => Boolean(controlName(node, fileOther)));
            const sections = popup.matches(fileSectionSelector) || Boolean(popup.querySelector(fileSectionSelector));
            const primary = shown(popup, '[data-mention-section-id="chatgpt-primary"]');
            const plugins = shown(popup, '[data-mention-section-id="plugins"]');
            const provenTool = primary.length === 1 && shown(primary[0], 'button[data-list-navigation-item]').some(node => Boolean(controlName(node, fileOther)));
            const paired = primary.length === 1 && plugins.length === 1 && provenTool;
            return paired || hasAdd && hasOther && (sections || popup.matches('[role="menu"],[role="dialog"],[role="listbox"],[data-state="open"],[data-radix-popper-content-wrapper]') || popup.hasAttribute("id"));
        };
        function linkedRoot(state) {
            const id = state.anchor.getAttribute("aria-controls");
            const target = id ? document.getElementById(id) : null;
            return target instanceof HTMLElement && active(target) && visible(target) ? target : null;
        }
        const safePopupRoot = (node) => node instanceof HTMLElement && active(node) && visible(node) &&
            !node.matches('body,html,main,form,nav,aside,[role="alertdialog"]') && !node.closest('[data-turn-key]') &&
            !node.querySelector('form[data-chatgpt-composer],#app-shell-sidebar,[data-turn-key]');
        function popupCandidates(kind, linked, expectedQuery) {
            const candidates = new Set(menus());
            if (linked)
                candidates.add(linked);
            // Explicit provider semantic markers and known popup containers, not
            // arbitrary page wrappers. Keep candidate traversal and label checks bounded.
            const roots = boundedShown(document, '[data-state="open"][data-side],[data-state="open"][data-align],[data-radix-popper-content-wrapper],[aria-modal="true"],' + fileSectionSelector, 96);
            if (roots)
                for (const node of roots) {
                    candidates.add(node);
                    if (kind === "files" && node.matches(fileSectionSelector)) {
                        let parent = node.parentElement;
                        for (let i = 0; i < 4 && parent && safePopupRoot(parent); i++, parent = parent.parentElement)
                            candidates.add(parent);
                    }
                }
            let commonFileRoot = null;
            if (kind === "files") {
                // Actual provider exposes two exact section markers even with no
                // role or aria-controls. Their unique smallest common ancestor is
                // positive structural evidence; never walk into the composer,
                // sidebar, conversation or document root.
                const markers = boundedShown(document, fileSectionSelector, 8);
                if (markers?.length === 2 && new Set(markers.map(node => node.getAttribute("data-mention-section-id"))).size === 2) {
                    let root = markers[0].parentElement;
                    for (let i = 0; i < 10 && root && safePopupRoot(root); i++, root = root.parentElement) {
                        if (root.contains(markers[1])) {
                            candidates.add(root);
                            commonFileRoot = root;
                            break;
                        }
                    }
                }
            }
            const admitted = Array.from(candidates).filter(safePopupRoot).filter(node => {
                if (linked && node !== linked && !linked.contains(node) && !node.contains(linked))
                    return false;
                if (kind === "history") {
                    const linkedProof = Boolean(linked && (node === linked || linked.contains(node) || node.contains(linked)));
                    return (node.matches('[role="dialog"],[aria-modal="true"]') || linkedProof) &&
                        (historyNamed(node) || Boolean(historyInput(node, linkedProof, expectedQuery)));
                }
                return kind === "files" && filesNamed(node);
            });
            // Prefer the exact aria-controls target when it independently proves
            // the content. Otherwise use the unique smallest semantic root and
            // refuse incomparable candidates.
            if (linked && admitted.includes(linked))
                return [linked];
            if (commonFileRoot && admitted.includes(commonFileRoot))
                return [commonFileRoot];
            return admitted.filter(node => !admitted.some(other => other !== node && node.contains(other)));
        }
        function foreignPopup(root, visibleMenus) {
            return visibleMenus.some(node => {
                if (node === root)
                    return false;
                if (node.matches('[role="alertdialog"]'))
                    return true;
                if (root.contains(node))
                    return node.matches('[role="alertdialog"]') ||
                        node.matches('[role="dialog"]') && !historyNamed(node) && !historyInput(node) && !filesNamed(node);
                if (!node.contains(root))
                    return true;
                // A presentation-only outer modal wrapper may contain the exact
                // semantic popup; any separately actionable content is unowned.
                const controls = boundedShown(node, 'button,[role="button"],[role="menuitem"],[role="option"],input,textarea,iframe,[data-testid*="approval"]', 128);
                return !controls || controls.some(control => !root.contains(control) &&
                    !/^(?:Close|Dismiss|Cancel|Kapat|İptal)$/iu.test(label(control)));
            });
        }
        function popupFor(state) {
            const visibleMenus = menus();
            if (state.kind === "history" || state.kind === "files") {
                const linked = linkedRoot(state);
                // Search can replace the actual dialog after an explicit provider
                // input event. Only its exact current query can identify a remount.
                const queryProof = state.kind === "history" ? state.historyQuery : undefined;
                const matching = popupCandidates(state.kind, linked, queryProof);
                if (matching.length !== 1 || !(matching[0] instanceof HTMLElement) || foreignPopup(matching[0], visibleMenus))
                    return null;
                const found = matching[0];
                if (state.ownedPopup && state.ownedPopup !== found) {
                    const independentlyNamed = historyNamed(found) || shown(found, 'input').some(input => [input.getAttribute("placeholder"), input.getAttribute("aria-label")].some(value => searchName(value ?? "")));
                    const actualResult = shown(found, 'a[href]').some(node => node instanceof HTMLAnchorElement && Boolean(historyDestination(node)));
                    const exactLinked = Boolean(linked && (linked === found || linked.contains(found) || found.contains(linked)));
                    // The same search text alone could describe an unrelated
                    // search modal. Remount requires independent history identity.
                    const sameVerifiedQuery = Boolean(queryProof && state.historyVerifiedQuery === queryProof && state.last);
                    if (state.kind !== "history" || state.historyBefore === undefined && !sameVerifiedQuery || queryProof === undefined || state.ownedPopup.isConnected ||
                        (!independentlyNamed && !actualResult && !exactLinked) || historyInput(found, Boolean(linked), queryProof)?.value !== queryProof)
                        return null;
                }
                state.ownedPopup = found;
                if (state.kind === "history")
                    state.historyPopup = found;
                return found;
            }
            if (!state.anchor.isConnected || state.anchor.getAttribute("aria-expanded") !== "true")
                return null;
            const popup = linkedRoot(state);
            if (!popup || !popup.matches('[role="menu"],[role="dialog"]'))
                return null;
            if (visibleMenus.some(node => node !== popup && (!popup.contains(node) || node.matches('[role="alertdialog"],[role="dialog"]'))))
                return null;
            if (state.kind === "model" || state.kind === "effort") {
                if (!popup.matches(pickerSelector) && !popup.querySelector(pickerSelector + ', [data-model-picker-view-toggle], [role="slider"][aria-valuenow], [role="menuitemradio"], [data-reasoning-slider]'))
                    return null;
            }
            // The exact genuine aria-controls owner may replace its own subview.
            return popup;
        }
        const popupDiagnostic = (state) => {
            const visibleMenus = menus(), linked = linkedRoot(state), id = state.anchor.getAttribute("aria-controls");
            const target = id ? document.getElementById(id) : null;
            const role = target?.getAttribute("role"), type = role === "menu" ? "m" : role === "dialog" ? "d" : role === "listbox" ? "l" : role === "alertdialog" ? "a" : "o";
            const expanded = state.anchor.getAttribute("aria-expanded");
            const candidates = popupCandidates(state.kind, linked);
            const markers = boundedShown(document, fileSectionSelector, 96);
            const markerRows = markers?.flatMap(marker => boundedShown(marker, fileControlSelector, 96) ?? []) ?? [];
            return `native-menu-popup-d${countClass(visibleMenus.length)}-e${expanded === "true" ? 1 : expanded === "false" ? 0 : 2}-c${id ? 1 : 0}-t${linked ? 1 : target ? 2 : 0}-r${type}-k${countClass(candidates.length)}-m${countClass(markers?.length ?? 2)}-a${countClass(markerRows.filter(node => Boolean(controlName(node, fileAdd))).length)}-w${countClass(markerRows.filter(node => Boolean(controlName(node, fileOther))).length)}`;
        };
        const collapsed = (node) => node.getAttribute("aria-expanded") === null || node.getAttribute("aria-expanded") === "false";
        const triggerIdentity = (node) => JSON.stringify([node.getAttribute("aria-controls") ?? "", collapsed(node) ? "collapsed" : node.getAttribute("aria-expanded"),
            node.getAttribute("aria-label") ?? "", node.getAttribute("data-testid") ?? "", node.getAttribute("data-composer-navigation-target") ?? "",
            node.getAttribute("role") ?? "", node.getAttribute("type") ?? "", node.getAttribute("aria-haspopup") ?? "", node.getAttribute("data-selected-reasoning-effort") ?? "", tidy(textOf(node), 120)]);
        const pendingPopupSelector = '[role="menu"][data-state="open"],[role="dialog"][data-state="open"],[role="listbox"][data-state="open"],[data-state="open"][data-side],[data-state="open"][data-align]';
        const noVisibleFileSections = () => { const sections = boundedShown(document, fileSectionSelector, 8); return sections !== null && sections.length === 0; };
        const retryGates = (state) => {
            const anchor = state.anchor;
            const form = anchor.closest('form[data-chatgpt-composer]:not([data-logged-out])');
            const editors = form ? shown(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]') : [];
            const forms = shown(document, 'form[data-chatgpt-composer]');
            const owner = transcriptOwner(originRoute), sidebar = document.querySelector("#app-shell-sidebar");
            const pendingFileSections = boundedShown(document, fileSectionSelector, 8);
            const formProof = Boolean(form && form === state.triggerForm && forms.length === 1 && forms[0] === form && editors.length === 1 && editors[0] === state.triggerComposer &&
                !outsideEditor(form, editors[0]) && stopButtons(form)?.length === 0);
            return { r: state.triggerEvent !== "click" && !state.triggerRetried && !state.ownedPopup && state.kind === "files", c: anchor.isConnected, v: controlShown(anchor), e: collapsed(anchor),
                i: triggerIdentity(anchor) === state.triggerIdentity, a: safeToolAction(anchor) && anchor.getAttribute("aria-disabled") !== "true" && !anchor.matches(":disabled"),
                f: formProof, p: pendingFileSections !== null && pendingFileSections.length === 0 && !menus().length && !modalReason() && !popupCandidates("files", linkedRoot(state)).length &&
                    !document.querySelector(pendingPopupSelector),
                g: Boolean(formProof && form && sidebar && owner.scope && !currentPairApproval(owner.scope) && !outerLayoutApproval(owner.scope, form, sidebar)) };
        };
        const canRetryTrigger = (state) => Object.values(retryGates(state)).every(Boolean);
        const filesClosedDiagnostic = (state) => {
            const sections = boundedShown(document, fileSectionSelector, 8), visiblePending = boundedShown(document, pendingPopupSelector, 32);
            const sectionCount = sections === null ? 3 : countClass(sections.length), visibleCount = visiblePending === null ? 3 : countClass(visiblePending.length);
            const rawCount = countClass(document.querySelectorAll(pendingPopupSelector).length);
            return "native-menu-files-closed-" + Object.entries(retryGates(state)).map(([key, value]) => key + (value ? 1 : 0)).join("-") +
                `-s${sectionCount}-m${countClass(menus().length)}-o${modalReason() ? 1 : 0}-k${countClass(popupCandidates("files", linkedRoot(state)).length)}-h${rawCount}-w${visibleCount}-q${state.triggerEvent === "click" ? 1 : 0}`;
        };
        const key = (node, value) => { node.focus({ preventScroll: true }); node.dispatchEvent(new KeyboardEvent("keydown", { key: value, code: value, bubbles: true, cancelable: true })); };
        if (request.operation === "recover-status") {
            return result(!menus().length && !modalReason() && signedIn.length === 1 && !popupCandidates("files", null).length && !popupCandidates("history", null).length &&
                !shown(document, '[data-state="open"][data-side],[data-state="open"][data-align]').length && noVisibleFileSections() ?
                { status: "closed" } : { status: "refused", reason: "native-menu-popup-owner" });
        }
        if (request.operation === "trigger") {
            if (same)
                return result({ status: "waiting", reason: "native-menu-existing" });
            if (current?.anchor.isConnected && current.anchor.getAttribute("aria-expanded") === "true")
                return result({ status: "refused", reason: "native-menu-prior-expanded" });
            if (signedIn.length !== 1 || menus().length || modalReason() ||
                (request.kind === "files" || request.kind === "history") && popupCandidates(request.kind, null).length ||
                request.kind === "files" && (!noVisibleFileSections() || shown(document, pendingPopupSelector).length))
                return result({ status: "refused", reason: "native-menu-trigger-context" });
            const form = signedIn[0], editors = shown(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]');
            const sidebar = document.querySelector("#app-shell-sidebar");
            if (editors.length !== 1 || outsideEditor(form, editors[0]) || !sidebar || stopButtons(form)?.length !== 0)
                return result({ status: "refused", reason: "native-menu-composer-context" });
            const owner = transcriptOwner(originRoute);
            if (owner.scope) {
                if (currentPairApproval(owner.scope) || outerLayoutApproval(owner.scope, form, sidebar))
                    return result({ status: "refused" });
            }
            else {
                // An old unsupported transcript can still have an active genuine
                // approval. Do not use failure to identify its owner as permission
                // to manipulate model/tool controls.
                const potential = boundedShown(document, 'button,[data-testid*="approval"],iframe', 4096);
                if (!potential || potential.some(node => node.tagName === "IFRAME" || node.matches('[data-testid*="approval"]') ||
                    /^(?:Approve|Approve action|Allow|Allow once|Always allow|Deny|Reject|Confirm|Authorize|Onayla|Onayla ve devam et|İzin ver|Bir kez izin ver|Her zaman izin ver|Reddet|Yetkilendir)$/iu.test(label(node))))
                    return result({ status: "refused" });
            }
            const candidates = request.kind === "model" || request.kind === "effort" ?
                shown(form, 'button[data-codex-intelligence-trigger],button[data-composer-navigation-target="reasoning"]') :
                request.kind === "files" ? shown(form, 'button').filter(node => node.getAttribute("type") !== "submit" && (node.matches('[data-testid="composer-plus-btn"],[data-testid="composer-plus-button"],[data-composer-navigation-target="add-attachments"],[data-composer-navigation-target="add-context"]') ||
                    /^(?:Add files and more|Dosya ve daha fazlasını ekle)$/iu.test(label(node)))) : request.kind === "account" ?
                    shown(sidebar, 'button[aria-label="Open profile menu" i],button[aria-label="Profil menüsünü aç" i]') :
                    shown(sidebar, 'button,[role="button"],a').filter(node => node.matches('[data-initial-home-action="search"],[data-testid="search-chats-button"]') ||
                        /^(?:Search chats|Search conversations|Sohbetlerde ara|Sohbetleri ara)$/iu.test(label(node)));
            if (candidates.length !== 1)
                return result({ status: "refused", reason: candidates.length ? "native-menu-trigger-ambiguous" : "native-menu-trigger-absent" });
            const anchor = candidates[0];
            if (!(anchor instanceof HTMLElement) || anchor.getAttribute("aria-expanded") === "true" || anchor.getAttribute("aria-disabled") === "true" ||
                anchor instanceof HTMLButtonElement && anchor.disabled || !controlShown(anchor) || request.kind === "files" && (!safeToolAction(anchor) || !collapsed(anchor)) ||
                request.kind === "history" && anchor instanceof HTMLAnchorElement && Boolean(anchor.getAttribute("href")) && anchor.getAttribute("href") !== "#" && routeOf(anchor.href) !== originRoute)
                return result({ status: "refused", reason: "native-menu-trigger-inactive" });
            // Preserve exact owner across the provider's Radix modal. The real
            // trigger opens on pointerdown, also in a hidden unfocused tab.
            const modes = knownToolModes;
            const removals = request.kind === "files" ? modes.flatMap(mode => {
                const remove = modeEvidence(mode)?.remove;
                if (remove)
                    return [{ mode, node: remove, label: tidy(label(remove), 120) }];
                const hint = hintFromForm(anchor.closest('form[data-chatgpt-composer]'));
                // The user can explicitly remove a sole, exact provider hint even
                // if it persisted from another tab. Never offer deletion of text,
                // unknown markers, attachments or an unrelated provider draft.
                return hint?.mode === mode && hintOnly(hint) ? [{ mode, node: hint.node, label: "Remove " + hint.label, hint }] : [];
            }) : [];
            // The provider's established add-context button is click-operated
            // in both new and existing chats. Do not first send a speculative
            // pointer event, or retry it after an uncertain click. Older genuine
            // Radix trigger variants retain the positively unchanged fallback.
            const clickTrigger = request.kind === "history" || request.kind === "files" && anchor.matches('button[data-composer-navigation-target="add-context"]');
            const activeModes = request.kind === "files" ? modes.filter(modeInComposer) : [];
            // Attachment drafts do not project or own a previously selected tool
            // chip. Require the user to remove any genuinely observed active mode
            // first rather than silently combining it with the new upload.
            const attachContext = request.kind === "files" && request.allowAttachment && activeModes.length === 0 ? attachmentContext(true) : null;
            const attachmentInput = attachContext && attachContext.form === form && attachContext.composer === editors[0] && !attachContext.uploadBusy &&
                !form.querySelector(attachmentSelector + ',img[alt]') && attachContext.fileInput.files?.length === 0 ? attachContext.fileInput : null;
            const attachmentDiagnostic = request.kind === "files" ? attachmentGateDiagnostic(form, editors[0], sidebar, owner.scope, Boolean(request.allowAttachment), Boolean(attachmentInput)) : undefined;
            const state = { route: originRoute, session: request.session, kind: request.kind, anchor, triggerIdentity: triggerIdentity(anchor),
                triggerEvent: clickTrigger ? "click" : "pointerdown", ...(request.kind === "files" ? { triggerForm: form, triggerComposer: editors[0], ...(attachmentInput && attachContext ? { attachmentInput, attachmentInputs: attachContext.fileInputs } : {}), ...(attachmentDiagnostic ? { attachmentDiagnostic } : {}), activeModes, removals } : {}) };
            world.__equinoxAssistantNativeMenu = state;
            if (clickTrigger)
                anchor.click();
            else
                anchor.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, bubbles: true, cancelable: true }));
            return result({ status: "dispatched" });
        }
        if (!same || !current)
            return result({ status: "refused", reason: !current ? "native-menu-owner-missing" : current.route !== originRoute ? "native-menu-owner-route" : current.session !== request.session ? "native-menu-owner-session" : "native-menu-owner-kind" });
        const popup = popupFor(current);
        if (request.operation === "retry-trigger") {
            // Only the read-only tool-menu opening path is eligible for one click
            // after a positively unchanged, non-expanded trigger and no popup.
            if (popup || !canRetryTrigger(current))
                return result({ status: "refused", reason: "native-menu-trigger-changed" });
            current.triggerRetried = true;
            current.anchor.click();
            return result({ status: "dispatched" });
        }
        if (request.operation === "remove") {
            const intent = current.removeIntent;
            if (popup || menus().length || current.anchor.getAttribute("aria-expanded") === "true" || modalReason() || !intent || request.id !== intent.id)
                return result({ status: "refused" });
            const admitted = current.removals?.find(row => row.mode === intent.mode);
            const observed = modeEvidence(intent.mode);
            if (!admitted || !observed?.selected)
                return result({ status: "refused" });
            if (admitted.hint) {
                const original = admitted.hint, form = current.anchor.closest('form[data-chatgpt-composer]');
                const fresh = hintFromForm(form);
                if (!fresh || fresh.node !== original.node || fresh.composer !== original.composer || fresh.kind !== original.kind || fresh.label !== original.label || !hintOnly(fresh))
                    return result({ status: "refused" });
                const removalContext = () => {
                    if (!form || !form.isConnected || routeOf(location.href) !== originRoute || Date.now() >= input.expiresAt ||
                        menus().length || modalReason() || current.anchor.getAttribute("aria-expanded") === "true" || outsideEditor(form, fresh.composer))
                        return false;
                    const forms = shown(document, 'form[data-chatgpt-composer]');
                    if (forms.length !== 1 || forms[0] !== form || form.hasAttribute("data-logged-out") || stopButtons(form)?.length !== 0)
                        return false;
                    const sidebar = document.querySelector("#app-shell-sidebar"), owner = transcriptOwner(originRoute);
                    if (!sidebar)
                        return false;
                    if (owner.scope)
                        return !currentPairApproval(owner.scope) && !outerLayoutApproval(owner.scope, form, sidebar);
                    const potential = boundedShown(document, 'button,[role="button"],[role="menuitem"],[data-testid*="approval"],iframe', 4096);
                    return Boolean(potential && !potential.some(node => node.tagName === "IFRAME" || node.matches('[data-testid*="approval"]') || approvalLabel.test(label(node))));
                };
                if (!removalContext())
                    return result({ status: "refused" });
                fresh.composer.focus();
                const focused = hintFromForm(form), selection = document.getSelection();
                if (!removalContext() || document.activeElement !== fresh.composer || !focused || focused.node !== fresh.node || focused.composer !== fresh.composer || !hintOnly(focused) || !selection)
                    return result({ status: "refused" });
                // Select ONLY the admitted physical pill, not arbitrary draft text.
                // Standard browser editing produces the provider editor transaction.
                const exact = document.createRange();
                exact.selectNode(focused.node);
                selection.removeAllRanges();
                selection.addRange(exact);
                if (selection.rangeCount !== 1 || selection.getRangeAt(0).startContainer !== exact.startContainer ||
                    selection.getRangeAt(0).endContainer !== exact.endContainer || selection.getRangeAt(0).startOffset !== exact.startOffset ||
                    selection.getRangeAt(0).endOffset !== exact.endOffset)
                    return result({ status: "refused" });
                const dispatchHint = hintFromForm(form);
                if (!removalContext() || document.activeElement !== fresh.composer || !dispatchHint || dispatchHint.node !== fresh.node || dispatchHint.composer !== fresh.composer || !hintOnly(dispatchHint))
                    return result({ status: "refused" });
                delete current.removeIntent;
                current.removedMode = intent.mode;
                try {
                    if (!document.execCommand("delete", false))
                        return result({ status: "waiting", reason: "native-menu-remove-unconfirmed" });
                }
                catch {
                    return result({ status: "waiting", reason: "native-menu-remove-unconfirmed" });
                }
                return result({ status: "dispatched" });
            }
            if (observed.remove !== admitted.node || tidy(label(admitted.node), 120) !== admitted.label)
                return result({ status: "refused" });
            delete current.removeIntent;
            current.removedMode = intent.mode;
            admitted.node.click();
            return result({ status: "dispatched" });
        }
        if (!popup) {
            if (!menus().length && !modalReason() && !shown(document, '[data-state="open"][data-side],[data-state="open"][data-align]').length &&
                (current.kind !== "files" || noVisibleFileSections()) && (current.anchor.isConnected && current.anchor.getAttribute("aria-expanded") !== "true" ||
                current.ownedPopup && !current.ownedPopup.isConnected)) {
                let selected = current.toolIntent ? modeInComposer(current.toolIntent) : false;
                if (current.toolIntent === "web-search" || current.toolIntent === "image") {
                    const hint = hintFromForm(current.anchor.closest('form[data-chatgpt-composer]'));
                    if (hint?.mode === current.toolIntent && hintOnly(hint))
                        selected = admitHint(hint, current.session);
                    else
                        selected = false;
                }
                let absent = current.removedMode ? modeEvidence(current.removedMode)?.selected === false : false;
                const removed = current.removals?.find(item => item.mode === current.removedMode)?.hint;
                if (removed) {
                    // A mutated/unknown replacement marker must never be counted as
                    // successful removal. Require the same editor now genuinely empty.
                    const { composer } = removed, form = current.anchor.closest('form[data-chatgpt-composer]:not([data-logged-out])');
                    absent = Boolean(form && form.contains(composer) && visible(composer) && !removed.node.isConnected &&
                        emptyEditor(composer) &&
                        !form.querySelector(attachmentSelector) && !all(form, 'input[type="file"]').some(node => Boolean(node.files?.length)));
                }
                return result({ status: "closed", ...(canRetryTrigger(current) ? { reason: "native-menu-trigger-click-required" } : current.kind === "files" && !current.toolIntent && !current.removedMode ? { reason: filesClosedDiagnostic(current) } : {}), ...(current.toolIntent ? { toolSelected: selected } : {}),
                    ...(current.removedMode ? { toolAbsent: absent } : {}) });
            }
            return result({ status: "waiting", reason: popupDiagnostic(current) });
        }
        if (request.operation === "status")
            return result({ status: "open" });
        const panelCandidates = all(popup, pickerSelector).filter(node => active(node) && visible(node));
        const panel = panelCandidates.length === 1 ? panelCandidates[0] : popup;
        const eligible = (node) => {
            if (!visible(node) || !popup.contains(node))
                return false;
            // Only the proven provider list row may carry its own closed
            // submenu state while remaining a visible interactive row.
            return request.kind === "files" && node.matches('button[data-list-navigation-item]') &&
                Boolean(node.closest('[data-mention-section-id="chatgpt-primary"],[data-mention-section-id="plugins"]')) ?
                node.isConnected && !node.closest('[hidden],[inert],[aria-hidden="true"]') && !node.parentElement?.closest('[data-state="closed"]') :
                active(node);
        };
        const rows = [];
        const isDisabled = (node) => node.getAttribute("aria-disabled") === "true" || node.matches(":disabled") || node.hasAttribute("data-disabled");
        const modelRows = all(panel, '[role="menuitemradio"]').filter(eligible);
        const ordinalSpeech = (node) => {
            const related = (node.getAttribute("aria-describedby") || "").split(/\s+/u).filter(Boolean).slice(0, 4)
                .map(id => document.getElementById(id)).filter((target) => target instanceof HTMLElement && popup.contains(target) && active(target))
                .map(target => target.textContent || "");
            const values = [node.getAttribute("aria-valuetext"), node.getAttribute("aria-label"), label(node), ...related];
            const matches = values.map(value => value?.replace(/\s+/gu, " ").trim().match(/^(.+?),?\s+(\d+)\s*(?:of|\/)\s*(\d+)(?:\.\s*Use Left and Right arrow keys to adjust power\.?)?$/iu))
                .filter((match) => Boolean(match))
                .map(match => ({ position: Number(match[2]), total: Number(match[3]), label: tidy(match[1].replace(/,$/u, ""), 80) }))
                .filter(value => Number.isInteger(value.position) && Number.isInteger(value.total) && value.position >= 1 && value.position <= value.total && value.total <= 13);
            if (!matches.length || matches.some(match => match.position !== matches[0].position || match.total !== matches[0].total))
                return null;
            return matches[0];
        };
        const markerOrdinalSpeech = (node) => {
            if (!node.matches('[data-reasoning-slider]') || all(panel, '[data-reasoning-slider]').filter(eligible).length !== 1)
                return null;
            const controls = all(node, 'button,a[href],input,select,textarea,[contenteditable="true"],[role="button"],[role="slider"],[role="switch"],[role="menuitem"],[tabindex]');
            if (controls.some(control => active(control) && visible(control)))
                return null;
            // Exact Power marker, no interactive descendant. An accessible
            // ordinal with explicit keyboard instruction is the positive proof
            // required to use the marker's historical arrow-key handler.
            const related = (node.getAttribute("aria-describedby") || "").split(/\s+/u).filter(Boolean).slice(0, 4)
                .map(id => document.getElementById(id)).filter((target) => target instanceof HTMLElement && popup.contains(target) && active(target));
            const leaves = all(node, 'span,div,p,output,label,[role="status"],[aria-live]');
            if (leaves.length > 64)
                return null;
            const owned = leaves.filter(leaf => active(leaf) && (!leaf.children.length || leaf.matches('[role="status"],[aria-live]')) &&
                (visible(leaf) || leaf.matches('[role="status"],[aria-live]') && getComputedStyle(leaf).display !== "none" && getComputedStyle(leaf).visibility === "visible"));
            const values = [...new Set([...owned, ...related].map(leaf => (visible(leaf) ? textOf(leaf) : leaf.textContent || "").replace(/\s+/gu, " ").trim()).filter(value => value && value.length <= 180))];
            const help = /^Use Left and Right arrow keys to adjust power\.?$/iu;
            let instructed = values.some(value => help.test(value));
            const matches = values.map(value => {
                const exact = value.match(/^(.+?),?\s+(\d+)\s*(?:of|\/)\s*(\d+)(?:\.\s*(Use Left and Right arrow keys to adjust power\.?))?\.?$/iu);
                if (!exact)
                    return null;
                if (exact[4] && help.test(exact[4]))
                    instructed = true;
                const position = Number(exact[2]), total = Number(exact[3]), name = tidy(exact[1].replace(/,$/u, ""), 80);
                return Number.isInteger(position) && Number.isInteger(total) && position >= 1 && position <= total && total <= 13 && name ? { position, total, label: name } : null;
            }).filter((match) => Boolean(match));
            if (!instructed || !matches.length || matches.some(match => match.position !== matches[0].position || match.total !== matches[0].total || match.label !== matches[0].label))
                return null;
            return matches[0];
        };
        const numericSlider = (node) => {
            const v = node.getAttribute("aria-valuenow"), lo = node.getAttribute("aria-valuemin"), hi = node.getAttribute("aria-valuemax");
            if (v === null || lo === null || hi === null)
                return null;
            const value = Number(v), min = Number(lo), max = Number(hi);
            return Number.isInteger(min) && Number.isInteger(max) && Number.isInteger(value) && min >= 0 && max <= 13 && max - min <= 12 && value >= min && value <= max ? { min, max, value } : null;
        };
        const nativeRange = (node) => {
            if (!(node instanceof HTMLInputElement) || node.type !== "range" || !node.closest('[data-reasoning-slider]'))
                return null;
            const low = node.min === "" ? 0 : Number(node.min), high = node.max === "" ? 100 : Number(node.max), step = node.step === "" ? 1 : Number(node.step), value = node.valueAsNumber;
            if (![low, high, step, value].every(Number.isFinite) || step <= 0 || high < low)
                return null;
            const count = (high - low) / step, pos = (value - low) / step;
            if (Math.abs(count - Math.round(count)) > 1e-6 || Math.abs(pos - Math.round(pos)) > 1e-6 || count > 12 || pos < 0 || pos > count)
                return null;
            return { min: 1, max: Math.round(count) + 1, value: Math.round(pos) + 1, valueText: tidy(node.getAttribute("aria-valuetext") || "", 80) };
        };
        const sliderPosition = (node) => {
            // The explicit accessible ordinal is the provider's user-visible
            // sequence. Numeric values can be arbitrary model effort enums;
            // arrows are verified against the next spoken position instead.
            const marker = markerOrdinalSpeech(node), regular = ordinalSpeech(node), native = nativeRange(node);
            if (marker && regular && (marker.position !== regular.position || marker.total !== regular.total))
                return null;
            const spoken = marker ?? regular;
            if (native)
                return spoken && (spoken.position !== native.value || spoken.total !== native.max) ? null :
                    { ...native, valueText: spoken?.label || native.valueText };
            if (spoken)
                return { min: 1, max: spoken.total, value: spoken.position, valueText: spoken.label };
            const numeric = numericSlider(node);
            return numeric ? { ...numeric, valueText: tidy(node.getAttribute("aria-valuetext") || node.getAttribute("aria-label") || "", 80) } : null;
        };
        const reportedSliders = all(panel, '[role="slider"],[data-reasoning-slider], [data-reasoning-slider] [tabindex], [data-reasoning-slider] [aria-valuetext], [data-reasoning-slider] [aria-label], [data-reasoning-slider] input[type="range"], [data-reasoning-slider] button, [data-reasoning-slider] [role="button"]').filter(eligible);
        const focusable = (node) => node instanceof HTMLElement && node.tabIndex >= 0;
        const candidates = reportedSliders.filter(node => node instanceof HTMLElement && Boolean(sliderPosition(node)) &&
            (Boolean(nativeRange(node)) || Boolean(markerOrdinalSpeech(node)) || node.getAttribute("role") === "slider" || focusable(node) && Boolean(node.closest('[data-reasoning-slider]')) && Boolean(ordinalSpeech(node)) &&
                (!node.matches('[data-reasoning-slider]') || node.hasAttribute("aria-valuetext") || node.hasAttribute("aria-label") || node.hasAttribute("aria-labelledby") || node.hasAttribute("aria-describedby"))));
        const samePower = (a, b) => {
            const ar = sliderPosition(a), br = sliderPosition(b);
            return Boolean(ar && br && ar.min === br.min && ar.max === br.max && ar.value === br.value);
        };
        const rank = (node) => (nativeRange(node) ? 4 : node.getAttribute("role") === "slider" ? 2 : 0) + (focusable(node) ? 1 : 0);
        const sliders = candidates.filter(node => !candidates.some(other => other !== node && (node.contains(other) || other.contains(node)) && samePower(node, other) && rank(other) > rank(node)));
        const effortDiagnostic = () => `native-menu-effort-d${countClass(reportedSliders.length)}-r${countClass(reportedSliders.filter(node => node.getAttribute("role") === "slider").length)}-f${countClass(reportedSliders.filter(focusable).length)}-s${countClass(reportedSliders.filter(node => Boolean(ordinalSpeech(node))).length)}-n${countClass(reportedSliders.filter(node => Boolean(numericSlider(node))).length)}-v${countClass(sliders.length)}-i${countClass(reportedSliders.filter(node => node instanceof HTMLInputElement && node.type === "range").length)}-b${countClass(reportedSliders.filter(node => node instanceof HTMLButtonElement || node.getAttribute("role") === "button").length)}-p${countClass(reportedSliders.filter(node => Boolean(markerOrdinalSpeech(node))).length)}`;
        const toggleCandidates = all(panel, '[data-model-picker-view-toggle],[role="menuitem"][aria-expanded]').filter(eligible);
        const catalogToggle = toggleCandidates.length === 1 && toggleCandidates[0] instanceof HTMLElement ? toggleCandidates[0] : null;
        if (request.kind === "effort" && modelRows.length && !sliders.length) {
            const toggles = all(panel, '[data-model-picker-view-toggle],button[aria-label],[role="menuitem"][aria-label]').filter(node => eligible(node) &&
                !node.closest('[role="menuitemradio"]') && (node.hasAttribute("data-model-picker-view-toggle") ||
                /^(?:Back|Back to thinking options|Back to power|Thinking options|Power|Geri|Düşünme seçenekleri)$/iu.test(label(node))));
            const toggle = toggles.length === 1 && toggles[0] instanceof HTMLElement ? toggles[0] : null;
            if (!toggle) {
                if (request.operation !== "close")
                    return result({ status: "waiting", reason: "native-menu-effort-view" });
            }
            else {
                const capture = JSON.stringify([docNonce, originRoute, request.session, "effort-view", tidy(label(toggle))]);
                if (request.operation === "reveal" && request.expected === capture && current.last?.fingerprint === capture && current.last.popup === popup && current.last.rows[0]?.node === toggle && !isDisabled(toggle)) {
                    delete current.last;
                    toggle.click();
                    return result({ status: "dispatched" });
                }
                if (request.operation === "read") {
                    current.last = { fingerprint: capture, popup, rows: [{ item: { id: "effort-view", label: "Thinking" }, node: toggle }] };
                    return result({ status: "reveal", fingerprint: capture });
                }
                if (request.operation !== "close")
                    return result({ status: "refused", reason: "native-menu-effort-view" });
            }
        }
        if (request.kind === "model" && !modelRows.length) {
            if (!catalogToggle)
                return result({ status: "waiting" });
            const capture = JSON.stringify([docNonce, originRoute, request.session, "reveal", tidy(label(catalogToggle))]);
            if (request.operation === "reveal" && request.expected === capture && current.last?.fingerprint === capture && current.last.popup === popup && current.last.rows[0]?.node === catalogToggle && !isDisabled(catalogToggle)) {
                delete current.last;
                catalogToggle.click();
                return result({ status: "dispatched" });
            }
            if (request.operation === "read") {
                current.last = { fingerprint: capture, popup, rows: [{ item: { id: "catalog", label: "Models" }, node: catalogToggle }] };
                return result({ status: "reveal", fingerprint: capture });
            }
            if (request.operation !== "close")
                return result({ status: "refused" });
        }
        if (request.kind === "model") {
            if (modelRows.length > 48)
                return result({ status: "refused" });
            for (const node of modelRows) {
                if (!(node instanceof HTMLElement))
                    continue;
                // The provider renders descriptions beneath model names. Read the
                // actual first visible text line, not hidden labels or model slugs.
                const lines = textOf(node).split(/\n/u).map(x => tidy(x)).filter(Boolean);
                const name = lines[0] || tidy(label(node));
                if (!name)
                    continue;
                const detail = tidy(lines.slice(1).join(" "), 180);
                const selected = node.getAttribute("aria-checked") === "true";
                rows.push({ node, item: { id: "choice:" + rows.length, label: name, ...(detail ? { detail } : {}), selected, disabled: isDisabled(node), kind: "choice" } });
            }
        }
        else if (request.kind === "effort" && sliders.length === 1) {
            const slider = sliders[0];
            if (!(slider instanceof HTMLElement))
                return result({ status: "refused", reason: "native-menu-effort-control" });
            const range = sliderPosition(slider);
            if (!range)
                return result({ status: "refused", reason: "native-menu-effort-range" });
            const { min, max, value, valueText } = range;
            // Only use explicitly rendered, owned tick labels with exact values.
            const ticks = new Map();
            const spoken = ordinalSpeech(slider);
            const tickScope = slider.closest('[data-reasoning-slider]') ?? slider.parentElement;
            if (tickScope)
                for (const node of all(tickScope, '[data-value],[data-reasoning-effort-value],[aria-valuenow]')) {
                    if (node === slider || !eligible(node))
                        continue;
                    const v = node.getAttribute("data-reasoning-effort-value") ?? node.getAttribute("data-value") ?? node.getAttribute("aria-valuenow");
                    const t = tidy(label(node), 80), n = v === null ? NaN : Number(v);
                    // Only map a raw numeric tick to a spoken ordinal when the
                    // underlying numeric range itself is exactly the ordinal range.
                    const numeric = numericSlider(slider);
                    const offset = spoken && numeric && numeric.max - numeric.min === max - min && numeric.value - numeric.min === value - min ? min - numeric.min : NaN;
                    const mapped = spoken ? n + offset : n;
                    if (Number.isInteger(mapped) && mapped >= min && mapped <= max && t && !ticks.has(mapped))
                        ticks.set(mapped, t);
                }
            for (let n = min; n <= max; n++)
                rows.push({ node: slider, value: n, item: { id: "level:" + n, label: ticks.get(n) || (n === value && valueText ? valueText : `${n - min + 1} / ${max - min + 1}`), selected: n === value, disabled: isDisabled(slider), kind: "choice" } });
        }
        else if (request.kind === "effort") {
            if (request.operation !== "close")
                return result({ status: "waiting", reason: effortDiagnostic() });
        }
        else if (request.kind === "history") {
            const linked = linkedRoot(current);
            const input = historyInput(popup, Boolean(linked && (linked === popup || linked.contains(popup) || popup.contains(linked))) || current.historyPopup === popup, current.historyQuery);
            if (!input && request.operation !== "close")
                return result({ status: "waiting", reason: "native-menu-history-input" });
            if (request.operation === "query" && input) {
                const value = request.query, last = current.last;
                if (typeof value !== "string" || value.length > 160 || /[\u0000-\u001f\u007f]/u.test(value) || !last || request.expected !== last.fingerprint ||
                    last.popup !== popup)
                    return result({ status: "refused" });
                if (input.value === value) {
                    current.historyQuery = value;
                    delete current.historyBefore;
                    return result({ status: "dispatched" });
                }
                current.historyBefore = last.rows.map(row => ({ node: row.node, destination: row.destination, ...(row.hrefIdentity ? { hrefIdentity: row.hrefIdentity } : {}) }));
                current.historyQuery = value;
                delete current.historyVerifiedQuery;
                delete current.last;
                const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
                if (!setter)
                    return result({ status: "refused" });
                input.focus({ preventScroll: true });
                setter.call(input, value);
                input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
                return result({ status: "dispatched" });
            }
            if ((request.operation === "read" || request.operation === "select") && input) {
                const links = boundedShown(popup, 'a[href]', 96);
                if (!links || input.value !== (current.historyQuery ?? input.value))
                    return result({ status: "waiting", reason: "native-menu-history-input-state" });
                const seenDestinations = new Set();
                for (const node of links) {
                    if (!(node instanceof HTMLAnchorElement) || !eligible(node) || node.hasAttribute("download"))
                        continue;
                    const target = node.getAttribute("target")?.toLowerCase() ?? "";
                    if (target && target !== "_self" && target !== "_blank")
                        continue;
                    const destination = historyDestination(node);
                    if (!destination || seenDestinations.has(destination))
                        continue;
                    const name = historyTitle(node);
                    if (!name)
                        continue;
                    // Raw href identity remains exclusively in this isolated world;
                    // neither the opaque projected token nor menu data carries it.
                    seenDestinations.add(destination);
                    rows.push({ node, destination, hrefIdentity: node.href, newTabTarget: target === "_blank", item: { id: "history:" + rows.length, label: name, selected: destination === originRoute, disabled: destination === originRoute, kind: "choice" } });
                }
                if (rows.length > 48 || new Set(rows.map(row => row.destination)).size !== rows.length)
                    return result({ status: "waiting" });
                if (popup.matches('[aria-busy="true"]') || shown(popup, '[aria-busy="true"]').length)
                    return result({ status: "waiting" });
                const before = current.historyBefore;
                if (before) {
                    // Never publish stale result identity after a changed query. A
                    // new/missing row or explicit genuine empty state is needed.
                    const changed = rows.length !== before.length || rows.some((row, i) => row.node !== before[i]?.node || row.destination !== before[i]?.destination || row.hrefIdentity !== before[i]?.hrefIdentity);
                    const empty = !rows.length && shown(popup, 'p,div,[role="status"]').some(node => /^(?:No results|No results found|No conversations found|No chats found|Sonuç yok|Sonuç bulunamadı|Sohbet bulunamadı)$/iu.test(tidy(textOf(node), 100)));
                    if (!changed && !empty || !rows.length && !empty) {
                        const facts = links.filter((node) => node instanceof HTMLAnchorElement).map(node => {
                            let same = false, path = false, decorated = false;
                            try {
                                const u = new URL(node.href);
                                same = u.origin === "https://chatgpt.com" && !u.username && !u.password;
                                path = same && /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(u.pathname);
                                decorated = path && Boolean(u.search || u.hash);
                            }
                            catch { }
                            return { same, path, decorated, target: node.getAttribute("target")?.toLowerCase() ?? "", eligible: eligible(node), title: Boolean(historyTitle(node)) };
                        });
                        return result({ status: "waiting", reason: `native-menu-history-d${countClass(links.length)}-r${countClass(rows.length)}-s${countClass(facts.filter(x => x.same).length)}-p${countClass(facts.filter(x => x.path).length)}-q${countClass(facts.filter(x => x.decorated).length)}-t${countClass(facts.filter(x => x.target && x.target !== "_self").length)}-v${countClass(facts.filter(x => x.eligible).length)}-n${countClass(facts.filter(x => x.title).length)}` });
                    }
                    delete current.historyBefore;
                    // A nonempty explicit query with positive new results admits only
                    // their observed logical canonical destination and title. It can
                    // survive a provider search rendering remount, not another query.
                    if (current.historyQuery && rows.length)
                        current.historyVerifiedQuery = current.historyQuery;
                }
            }
        }
        else if (request.kind === "files" || request.kind === "account") {
            // Show only bounded, allowlisted labels. Provider-owned dialogs,
            // authentication, subscription, approvals, external actions and
            // account mutations are not dispatched through a detached view.
            const whitelist = request.kind === "files" ? /^(?:Add photos & files|Add photos and files|Space files|Web search|Search the web|Deep research|Create image|Create an image|Study and learn|Fotoğraf ve dosya ekle|Alan dosyaları|Web'de ara|Web’de ara|Web araması|Derin araştırma|Görsel oluştur|Çalış ve öğren)$/iu : /^(?:Settings|Personalization|Help|Ayarlar|Kişiselleştirme|Yardım)$/iu;
            const candidates = all(popup, fileControlSelector).filter(eligible);
            if (candidates.length > 96)
                return result({ status: "refused" });
            for (const node of candidates) {
                if (!(node instanceof HTMLElement) || request.kind === "files" && !safeToolAction(node) || !(node instanceof HTMLButtonElement || node.getAttribute("role") === "button" ||
                    /^(?:menuitem|menuitemradio|option)$/u.test(node.getAttribute("role") ?? "") || node.tabIndex >= 0))
                    continue;
                const name = controlName(node, whitelist);
                if (candidates.some(other => other !== node && node.contains(other) && other instanceof HTMLElement &&
                    (other instanceof HTMLButtonElement || other.tabIndex >= 0 || /^(?:menuitem|menuitemradio|option|button)$/u.test(other.getAttribute("role") ?? "")) && controlName(other, whitelist) === name))
                    continue;
                if (!name)
                    continue;
                const mode = request.kind === "files" ? toolModeName(name) : "";
                const modeSelected = Boolean(mode && (current.activeModes?.includes(mode) || node.getAttribute("aria-checked") === "true" || node.getAttribute("aria-pressed") === "true" || node.getAttribute("aria-selected") === "true"));
                const input = current.attachmentInput, form = current.triggerForm;
                const inputProof = request.kind === "files" && request.allowAttachment && input && form instanceof HTMLFormElement ? attachmentFileInputs(form) : null;
                const attachment = request.kind === "files" && request.allowAttachment && fileAdd.test(name) && !isDisabled(node) && Boolean(input && form instanceof HTMLFormElement && form.isConnected && current.triggerComposer?.isConnected && inputProof?.input === input &&
                    sameAttachmentInputs(current.attachmentInputs, inputProof.inputs) && input.files?.length === 0 && !form.querySelector(attachmentSelector + ',img[alt]'));
                // The genuine menu row is available only after a current exact
                // pre-popup form/input proof and main-owned platform capability.
                const diagnostic = request.kind === "files" && fileAdd.test(name) && !attachment && current.attachmentDiagnostic ?
                    current.attachmentDiagnostic + `; post=${input?.isConnected ? 1 : 0}/${form?.isConnected ? 1 : 0}/${current.triggerComposer?.isConnected ? 1 : 0}; owner=${input && input.form === form ? 1 : 0}; trigger=${current.anchor.isConnected ? 1 : 0}; popupOwner=${current.ownedPopup === popup ? 1 : 0}; rowDisabled=${isDisabled(node) ? 1 : 0}` : undefined;
                rows.push({ node, ...(attachment ? { attachment: true } : {}), item: { id: (mode ? "mode:" : attachment ? "attach:" : "dialog:") + rows.length, label: name, disabled: !(mode || attachment) || isDisabled(node), kind: mode ? "choice" : "dialog", ...(mode ? { selected: modeSelected } : {}), ...(diagnostic ? { detail: diagnostic } : {}) } });
            }
            if (request.kind === "files")
                for (const remove of current.removals ?? []) {
                    // The owned composer may be temporarily inert while its popup is
                    // open. The admitted exact removal button will be revalidated after
                    // closing the popup, not clicked through inert DOM.
                    const sameHint = remove.hint && remove.hint.node === remove.node && remove.hint.composer.contains(remove.node) &&
                        remove.node.getAttribute("data-system-hint-type") === remove.hint.kind && remove.node.getAttribute("data-system-hint-label") === remove.hint.label &&
                        remove.node.getAttribute("data-prompt-link-href") === "chatgpt-system-hint://" + remove.hint.kind;
                    if (remove.node.isConnected && remove.label && (sameHint || !remove.hint && tidy(label(remove.node), 120) === remove.label))
                        rows.push({ node: remove.node, removeMode: remove.mode, item: { id: "remove-mode:" + remove.mode, label: remove.label, kind: "choice", disabled: false } });
                }
        }
        const fingerprints = JSON.stringify([docNonce, originRoute, request.session, request.kind, rows.map(row => [row.item.id, row.item.label, row.item.detail ?? "", row.item.disabled ?? false, row.item.selected ?? false, row.value ?? null, row.destination ?? null, row.newTabTarget ?? false, row.removeMode ?? null, row.attachment ?? false])]);
        if (request.operation === "close") {
            // Close the exact owned popup; unrelated modals never receive Escape.
            delete current.last;
            const focus = document.activeElement;
            key(focus instanceof HTMLElement && popup.contains(focus) ? focus : popup, "Escape");
            return result({ status: "dispatched" });
        }
        if (request.operation === "read") {
            if ((!rows.length && request.kind !== "history") || rows.length > 48 || request.kind !== "history" && new Set(rows.map(row => row.item.label)).size !== rows.length)
                return result({ status: "waiting", reason: request.kind === "files" || request.kind === "history" ? popupDiagnostic(current) + "-z" : request.kind === "effort" ? effortDiagnostic() : "native-menu-rows-empty" });
            current.last = { fingerprint: fingerprints, rows, popup };
            return result({ status: "open", fingerprint: fingerprints, items: rows.map(row => row.item), ...(request.kind === "history" ? { destinations: Object.fromEntries(rows.map(row => [row.item.id, row.destination])) } : {}), ...(request.kind === "effort" && sliders.length === 1 ? { current: sliderPosition(sliders[0])?.value ?? -1 } : {}) });
        }
        if (request.operation !== "select" || !current.last || request.expected !== current.last.fingerprint)
            return result({ status: "refused", reason: "native-menu-selection-admission" });
        const exactMenu = request.expected === fingerprints && current.last.popup === popup && rows.length === current.last.rows.length &&
            !rows.some((row, i) => row.node !== current.last.rows[i].node || row.hrefIdentity !== current.last.rows[i].hrefIdentity);
        let target = rows.filter(row => row.item.id === request.id);
        const verifiedSearch = request.kind === "history" && Boolean(current.historyQuery && current.historyVerifiedQuery === current.historyQuery);
        if (!exactMenu) {
            if (!verifiedSearch)
                return result({ status: "refused", reason: "native-menu-selection-changed" });
            const original = current.last.rows.filter(row => row.item.id === request.id && !row.item.disabled && row.item.kind === "choice");
            if (original.length !== 1 || !original[0].destination)
                return result({ status: "refused", reason: "native-menu-history-selection" });
            // Result lists are reactive, but the explicitly admitted destination
            // and title cannot change. Rebind only one independently rendered,
            // unique exact canonical target in the same verified search popup.
            const admitted = original[0];
            const linked = linkedRoot(current);
            const searchInput = historyInput(popup, Boolean(linked && (linked === popup || linked.contains(popup) || popup.contains(linked))) || current.historyPopup === popup, current.historyQuery);
            if (!searchInput || searchInput.value !== current.historyQuery || foreignPopup(popup, menus()))
                return result({ status: "refused", reason: "native-menu-history-selection-owner" });
            const candidates = boundedShown(popup, 'a[href]', 96);
            if (!candidates)
                return result({ status: "refused", reason: "native-menu-history-selection-owner" });
            const matches = candidates.filter((node) => node instanceof HTMLAnchorElement && eligible(node) && !node.hasAttribute("download") &&
                historyDestination(node) === admitted.destination);
            if (matches.length !== 1 || historyTitle(matches[0]) !== admitted.item.label)
                return result({ status: "refused", reason: "native-menu-history-selection-changed" });
            target = rows.filter(row => row.node === matches[0] && row.destination === admitted.destination && row.item.label === admitted.item.label &&
                row.newTabTarget === admitted.newTabTarget);
        }
        if (target.length !== 1 || !target[0].attachment && (target[0].item.disabled || target[0].item.kind !== "choice"))
            return result({ status: "refused", reason: "native-menu-selection-choice" });
        const row = target[0];
        delete current.last;
        if (row.attachment) {
            if (request.kind !== "files" || !safeToolAction(row.node) || isDisabled(row.node) || !fileAdd.test(controlName(row.node, fileAdd)))
                return result({ status: "refused" });
            // Never click the detached provider chooser. Close only this exact
            // menu and let trusted main own the native picker and fixed handoff.
            const focus = document.activeElement;
            key(focus instanceof HTMLElement && popup.contains(focus) ? focus : popup, "Escape");
            return result({ status: "dispatched", attachment: true });
        }
        if (row.item.selected) {
            if (request.kind === "files") {
                const mode = toolModeName(row.item.label);
                if (mode)
                    current.toolIntent = mode;
            }
            return result({ status: "open", fingerprint: fingerprints, items: rows.map(x => x.item), ...(row.value !== undefined ? { current: row.value, target: row.value } : {}) });
        }
        if (row.value !== undefined) {
            const value = sliderPosition(row.node)?.value;
            if (value === undefined || !Number.isInteger(value) || value === row.value)
                return result({ status: "refused", reason: "native-menu-effort-range" });
            const arrow = value < row.value ? "ArrowRight" : "ArrowLeft";
            if (row.node instanceof HTMLInputElement && row.node.type === "range" && nativeRange(row.node)) {
                if (isDisabled(row.node))
                    return result({ status: "refused", reason: "native-menu-effort-range" });
                // Standard, user-admitted native range action. Do not set an
                // arbitrary value or skip any provider position.
                if (arrow === "ArrowRight")
                    row.node.stepUp();
                else
                    row.node.stepDown();
                row.node.dispatchEvent(new Event("input", { bubbles: true }));
                row.node.dispatchEvent(new Event("change", { bubbles: true }));
            }
            else {
                key(row.node, arrow);
                row.node.dispatchEvent(new KeyboardEvent("keyup", { key: arrow, code: arrow, bubbles: true }));
            }
            return result({ status: "dispatched", current: value, target: row.value });
        }
        if (request.kind === "files" && row.removeMode) {
            current.removeIntent = { mode: row.removeMode, id: row.item.id };
            const focus = document.activeElement;
            key(focus instanceof HTMLElement && popup.contains(focus) ? focus : popup, "Escape");
            return result({ status: "dispatched", removal: true });
        }
        if (request.kind === "history") {
            if (!(row.node instanceof HTMLAnchorElement) || !row.destination || !row.hrefIdentity || row.node.href !== row.hrefIdentity || historyDestination(row.node) !== row.destination || row.destination === originRoute || row.node.hasAttribute("download"))
                return result({ status: "refused" });
            const target = row.node.getAttribute("target")?.toLowerCase() ?? "";
            if (row.newTabTarget ? target !== "_blank" : target && target !== "_self")
                return result({ status: "refused" });
            // The local app owns the selected tab. Use only the explicitly
            // admitted, exact same-origin conversation href, not a guessed path.
            if (verifiedSearch || row.newTabTarget || routeOf(row.node.href) !== row.destination)
                location.assign(row.destination);
            else
                row.node.click();
        }
        else if (request.kind === "files") {
            const mode = toolModeName(row.item.label);
            if (!mode || !safeToolAction(row.node) || isDisabled(row.node))
                return result({ status: "refused" });
            if (mode === "web-search" || mode === "image") {
                const form = current.anchor.closest('form[data-chatgpt-composer]:not([data-logged-out])');
                const editors = form ? all(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]') : [];
                const editor = editors.length === 1 && editors[0] instanceof HTMLElement ? editors[0] : null;
                if (!form || !editor || !emptyEditor(editor) ||
                    form.querySelector(attachmentSelector) || all(form, 'input[type="file"]').some(node => Boolean(node.files?.length)))
                    return result({ status: "refused", reason: "native-menu-existing-provider-draft" });
            }
            current.toolIntent = mode;
            if (row.node instanceof HTMLButtonElement || row.node.getAttribute("role") === "option" ||
                row.node.tabIndex >= 0 && row.node.matches('[data-mention-item-id],[data-mention-item],[data-mention-item-kind]'))
                row.node.click();
            else
                key(row.node, "Enter");
        }
        else
            key(row.node, "Enter");
        return result({ status: "dispatched" });
    }
    if (input.readinessOnly)
        return readiness();
    function inspect() {
        // The provider can mutate between two inspect calls in one operation.
        // Cache only within this read, never across an actual send/stop click.
        paintedIslandMemo = new WeakMap();
        paintedUnsupportedMemo = new WeakMap();
        const route = routeOf(location.href);
        const result = { observation: base("loading", "provider-loading", route), composer: null, send: null,
            stop: null, links: new Map(), attachment: false, draft: false, activeInteractive: false, latestText: null, knownHint: null, ownedHint: null, attachmentDeliveredUser: null };
        const fallback = (reason, detail = reason) => {
            const transient = transientReasons.has(reason) && (Date.now() - hydration.since < 6000 || Date.now() - hydration.lastWorking < 2000);
            result.observation = { ...base(transient ? "loading" : "provider", transient ? "provider-hydrating" : reason, route), eligibilityReason: detail };
            return result;
        };
        if (!route)
            return fallback("provider-route");
        if (document.readyState === "loading")
            return result;
        const composerForms = shown(document, 'form[data-chatgpt-composer]');
        if (composerForms.some(form => form.hasAttribute("data-logged-out")))
            return fallback("sign-in");
        if (composerForms.length !== 1)
            return fallback("composer-unavailable");
        const form = composerForms[0];
        const editors = shown(form, '#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],.ProseMirror[contenteditable="true"][role="textbox"]');
        if (editors.length !== 1)
            return fallback("composer-unavailable");
        const composer = editors[0];
        result.composer = composer;
        // Browser input files are local user-owned draft state; only a boolean is
        // inspected. Never return a provider draft or any staged file metadata.
        result.attachment = Boolean(form.querySelector(attachmentSelector)) ||
            all(form, 'input[type="file"]').some(n => Boolean(n.files?.length));
        const hint = result.attachment ? null : knownHint(composer);
        result.knownHint = hint;
        result.ownedHint = owningHint(hint);
        const observedHint = observeHint(hint);
        result.draft = hint ? !hintOnly(hint) : !emptyEditor(composer);
        const popup = modalReason() ?? (outsideEditor(form, composer) ? "provider-outside-editor" : null);
        if (popup)
            return fallback("provider-controls", popup);
        const sidebar = document.querySelector('#app-shell-sidebar');
        if (!sidebar || !sidebar.querySelector('[data-sidebar-navigation-root],.sidebar-navigation'))
            return fallback("workspace-unavailable");
        const boundedLabel = (value) => { const text = value.replace(/\s+/gu, " ").trim(); return text && text.length <= 80 && !/[\u0000-\u001f\u007f@]/u.test(text) ? text : ""; };
        const profileImageCandidates = shown(sidebar, 'nav[data-app-navigation-rail] button[aria-haspopup="menu"] img,[data-sidebar-flat] button[aria-haspopup="menu"].absolute + div.pointer-events-none img.rounded-full,button[aria-label="Open profile menu" i] img,button[aria-haspopup="menu"] img[class~="rounded-full"]');
        const image = profileImageCandidates.length === 1 ? profileImageCandidates[0] : null;
        let userAvatar, userName;
        if (image) {
            const alt = boundedLabel(image.alt);
            const name = alt.replace(/^(?:Profile picture of|Avatar of)\s+/iu, "").replace(/(?:'s profile picture| profile picture| profil resmi)$/iu, "").trim();
            if (name && /^[\p{L}\p{M}][\p{L}\p{M} .'’-]{1,79}$/u.test(name) && !/^(?:profile|account|user|avatar|photo|image|profile picture|open profile menu|user avatar|account menu)$/iu.test(name))
                userName = name;
            const source = image.currentSrc;
            if (world.__equinoxAssistantAvatar?.image === image && world.__equinoxAssistantAvatar.source === source)
                userAvatar = world.__equinoxAssistantAvatar.data;
            else if (image.complete && image.naturalWidth && image.naturalHeight) {
                // Draw only an already rendered profile image. Cross-origin taint
                // yields no avatar; never fetch/export a signed remote image URL.
                userAvatar = null;
                try {
                    const canvas = document.createElement("canvas");
                    canvas.width = 64;
                    canvas.height = 64;
                    const context = canvas.getContext("2d");
                    if (context) {
                        const side = Math.min(image.naturalWidth, image.naturalHeight);
                        context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 64, 64);
                        const data = canvas.toDataURL("image/png");
                        if (/^data:image\/png;base64,[A-Za-z0-9+/=]+$/u.test(data) && data.length <= 30000)
                            userAvatar = data;
                    }
                }
                catch { /* no profile image projection */ }
                world.__equinoxAssistantAvatar = { image, source, data: userAvatar };
            }
        }
        const profileName = shown(sidebar, '[data-testid="profile-name"],[data-testid="account-display-name"]');
        if (profileName.length === 1) {
            const verified = boundedLabel(textOf(profileName[0]));
            if (verified)
                userName = verified;
        }
        if (!userName) {
            // The genuine flat sidebar profile action can be an absolute overlay
            // over its adjacent visible name/plan row (including initial-only
            // avatars). Read only this exact owned row, not arbitrary account text.
            const profileControls = shown(sidebar, 'button[aria-label="Open profile menu" i],button[aria-label="Profil menüsünü aç" i]');
            const control = profileControls.length === 1 ? profileControls[0] : null;
            const sibling = control?.nextElementSibling;
            const scope = sibling && visible(sibling) && sibling.matches('div.pointer-events-none') && !sibling.querySelector('a,button,input,textarea') ? sibling : control;
            if (scope) {
                const plan = /^(?:Free|Plus|Pro|Team|Business|Enterprise|Edu|Go|Ücretsiz)$/iu;
                const generic = /^(?:Open profile menu|Profil menüsünü aç|Profile|Account|User|Avatar|Profil|Hesap)$/iu;
                const names = shown(scope, 'span,div,p').filter(element => !shown(element, 'span,div,p').length)
                    .map(element => boundedLabel(textOf(element))).filter(text => /^[\p{L}\p{M}][\p{L}\p{M} .’'-]{1,79}$/u.test(text) && !plan.test(text) && !generic.test(text) && !/^\p{Lu}{1,3}$/u.test(text));
                const unique = Array.from(new Set(names));
                // A distinct actual plan label or unique semantic name leaf is
                // required; never strip a guessed plan suffix from a joined string.
                if (unique.length === 1 && (!/(?: Free| Plus| Pro| Team| Business| Enterprise| Edu| Go| Ücretsiz)$/iu.test(unique[0]) ||
                    shown(scope, 'span,div,p').some(element => plan.test(boundedLabel(textOf(element))))))
                    userName = unique[0];
            }
        }
        const models = shown(form, 'button[data-equinox-model-picker]');
        const modelLabel = models.length === 1 ? boundedLabel(textOf(models[0])) : "";
        const efforts = shown(form, 'button[data-equinox-effort-picker],button[data-codex-intelligence-trigger],button[data-composer-navigation-target="reasoning"]');
        const effortLabel = efforts.length === 1 ? boundedLabel(textOf(efforts[0])) : "";
        const buttons = shown(form, "button");
        const stops = stopButtons(form);
        if (!stops || stops.length > 1)
            return fallback("generation-ambiguous", stops ? "generation-ambiguous" : "composer-control-bounded");
        const working = stops.length === 1;
        if (working)
            hydration.lastWorking = Date.now();
        result.stop = working && enabled(stops[0]) && controlShown(stops[0]) ? stops[0] : null;
        const sends = buttons.filter(b => !stops.includes(b) && (b.matches(sendSelector) || (b.matches('[data-composer-body] button.bg-composer-primary[type="submit"]') && sendLabel.test(label(b)))));
        if (sends.length === 1)
            result.send = sends[0];
        if (sends.length > 1)
            return fallback("send-ambiguous");
        const messages = [];
        const seen = new Set();
        let remaining = 96000, complex = false, ambiguous = false, bounded = false, lastUser = null, lastTurn = null, historyDetail = "history-unavailable";
        const push = (role, id, unit, bodies, turnId, extraProviderIsland = false, opaqueUserIsland) => {
            if (!id || !bodies.length || seen.has(id + ":" + role)) {
                ambiguous = true;
                historyDetail = !id ? "message-id-unavailable" : !bodies.length ? role === "user" ? "user-body-unavailable" : "assistant-body-unavailable" : "message-id-duplicate";
                return;
            }
            const messageId = id + ":" + role;
            seen.add(messageId);
            if (role === "user") {
                result.attachmentDeliveredUser = null;
                const expected = input.attachmentDelivery;
                if (expected && validAttachmentFiles(expected.files) && validAttachmentText(expected.text) && bodies.length === 1 && exactText(bodies[0]) === expected.text) {
                    const body = bodies[0];
                    const docs = boundedShown(unit, 'button[aria-label][class*="resource-card"]', 32);
                    const images = boundedShown(unit, 'button[aria-haspopup="dialog"] > img[alt]', 32);
                    const markers = boundedShown(unit, unsupportedTurn, 128);
                    const proof = projectBlocks(body, false, false);
                    if (docs && images && markers && proof.plainSafe && !proof.reason && !proof.providerControls && docs.length + images.length === expected.files.length) {
                        const objects = [...docs, ...images];
                        const names = [...docs.map(node => node.getAttribute("aria-label") ?? ""), ...images.map(node => node.getAttribute("alt") ?? "")];
                        const exactNames = expected.files.every(file => names.filter(name => name === file.name).length === 1);
                        const knownMarkers = markers.filter(paintedIsland).every(marker => !marker.matches(activityIsland) &&
                            objects.some(node => node === marker || node.contains(marker) || marker.contains(node)));
                        const outsideText = objects.every(node => !body.contains(node) && !node.contains(body));
                        const otherResources = boundedShown(unit, 'a[href],img,video,audio,iframe,canvas,math,[role="img"]', 128);
                        const knownResources = Boolean(otherResources && otherResources.every(node => body.contains(node) || objects.some(object => object === node || object.contains(node))));
                        if (exactNames && knownMarkers && outsideText && knownResources)
                            result.attachmentDeliveredUser = turnId ? "turn:" + turnId : "message:" + id;
                    }
                }
            }
            const unsupported = unit.querySelectorAll(unsupportedTurn);
            if (unsupported.length > 128) {
                bounded = true;
                return;
            }
            const painted = Array.from(unsupported).filter(paintedIsland);
            const opaqueUser = role === "user" && (opaqueUserIsland || painted.length > 0);
            if (opaqueUser) {
                // A confirmed user-owned widget is not user prose. Keep its exact
                // message/physical identity but no widget text (including filenames)
                // may become publication or delivery proof.
                complex = true;
                messages.push({ id: messageId, role, text: "", complex: true, providerControls: true,
                    projectionReason: opaqueUserIsland ?? "user-provider-island", ...(turnId ? { turnId } : {}) });
                lastUser = turnId ? "turn:" + turnId : "message:" + id;
                result.latestText = null;
                return;
            }
            const providerOnly = extraProviderIsland || painted.length > 0 || shown(unit, 'a[href],img,video,audio,iframe,canvas,math,[role="img"]').some(node => paintedIsland(node) && !bodies.some(body => body.contains(node) || node === body));
            const projections = bodies.map(body => ({ body, projection: projectBlocks(body, role === "assistant", working) }));
            let projectionReason = projections.find(item => item.projection.reason)?.projection.reason;
            const safe = projections.filter(item => item.projection.plainSafe ||
                role === "assistant" && item.projection.partial && item.projection.blocks.some(block => block.kind !== "opaque"));
            const omitted = safe.length !== projections.length || safe.some(item => item.projection.partial);
            const providerControls = providerOnly || omitted || projections.some(item => item.projection.providerControls || Boolean(item.projection.reason));
            const displayBlockText = (block) => block.kind === "opaque" ? "" : block.text ?? block.items?.join("\n") ?? block.rows?.map(row => row.join("\t")).join("\n") ?? "";
            const raw = safe.map(item => item.projection.partial ? item.projection.blocks.map(displayBlockText).filter(Boolean).join("\n\n") : exactText(item.body)).join("\n\n");
            const truncated = raw.length > 12000 || raw.length > remaining || projectionReason === "projection-bounded";
            const text = raw.slice(0, Math.min(12000, Math.max(0, remaining)));
            remaining -= text.length;
            const opaque = (!safe.length || !text.trim() && (providerOnly || omitted));
            if (!text.trim() && !opaque && role === "user") {
                ambiguous = true;
                historyDetail = "user-content-unavailable";
                return;
            }
            if (!text.trim() && !opaque && role === "assistant" && !working) {
                ambiguous = true;
                historyDetail = "assistant-content-unavailable";
                return;
            }
            if (!projectionReason && (opaque || omitted || extraProviderIsland))
                projectionReason = "provider-island";
            complex ||= opaque || truncated || providerControls;
            bounded ||= truncated;
            const typed = role === "assistant" && !truncated && safe.length > 0 && safe.every(item => !item.projection.reason || item.projection.partial);
            // New project delivery must see an actual accepted prompt identity,
            // not an unaccepted draft, a synthetic turn alias or unrelated prose.
            const acceptedPrompt = (() => {
                if (role !== "user" || opaque || truncated || providerControls || projectionReason || bodies.length !== 1 || !turnId || !id)
                    return false;
                const body = bodies[0], turn = body.closest('[data-turn-key]');
                const accepted = body.closest('[data-chatgpt-search-unit-key$=":user"][data-chatgpt-search-message-ids][data-accepted-prompt-id]');
                if (!turn || turn.getAttribute("data-turn-key") !== turnId || !accepted || !turn.contains(accepted) || !accepted.contains(body) || !(unit.contains(accepted) || accepted.contains(unit)) ||
                    accepted.getAttribute("data-accepted-prompt-id") !== id || accepted.getAttribute("data-chatgpt-search-message-ids") !== id)
                    return false;
                const matches = boundedShown(turn, '[data-chatgpt-search-unit-key$=":user"][data-chatgpt-search-message-ids][data-accepted-prompt-id]', 8);
                return matches?.length === 1 && matches[0] === accepted;
            })();
            messages.push({ id: messageId, role, text, complex: opaque || truncated, ...(acceptedPrompt ? { acceptedPrompt: true } : {}),
                ...(typed ? { blocks: safe.flatMap(item => item.projection.blocks) } : {}),
                ...(projectionReason ? { projectionReason } : {}),
                ...(providerControls ? { providerControls: true } : {}), ...(turnId ? { turnId } : {}) });
            // Publication identity and delivery identity are different. The
            // provider can fill in a message/selection ID after the initial paint;
            // that metadata upgrade does not prove a new physical user turn.
            if (role === "user") {
                lastUser = turnId ? "turn:" + turnId : "message:" + id;
                result.latestText = opaque || truncated || providerOnly || omitted ? null : raw;
            }
        };
        const owner = transcriptOwner(route);
        if (!owner.scope)
            return fallback("turn-ambiguous", owner.reason ?? "transcript-owner-ambiguous");
        const transcript = owner.scope;
        // Modern provider wrappers can nest the same immutable turn key.
        // Collapse only exact same-key descendants; a conflicting nested key
        // is an ambiguous ownership relation, never silently flattened.
        const rawTurns = boundedShown(transcript, '[data-turn-key]', 128);
        if (!rawTurns)
            return fallback("history-bounded", "turn-wrapper-count-bounded");
        const modern = rawTurns.filter(node => !rawTurns.some(other => other !== node && other.contains(node)));
        for (const child of rawTurns) {
            const owner = modern.find(node => node.contains(child));
            if (!owner || owner.getAttribute("data-turn-key") !== child.getAttribute("data-turn-key"))
                return fallback("turn-ambiguous", "turn-nested-owner-conflict");
        }
        // Check every matching ancestor. A generic outer portal must not
        // conceal a nested real invocation or another disallowed ancestor.
        const nonLayoutAncestor = (node, turn, selector) => {
            let ancestor = node.closest(selector), depth = 0;
            while (ancestor) {
                if (++depth > 16 || !externalActivityLayout(transcript, route, node, turn, ancestor))
                    return ancestor;
                ancestor = ancestor.parentElement?.closest(selector) ?? null;
            }
            return null;
        };
        const unsupportedAncestor = (node, turn) => nonLayoutAncestor(node, turn, unsupportedTurn);
        const activityAncestorReason = (node, turn) => {
            const ancestor = nonLayoutAncestor(node, turn, activityIsland);
            if (!ancestor)
                return null;
            if (ancestor.matches(strictActivityIsland))
                return ancestor.matches('[class~="group/activity-header"]') ? "turn-user-bubble-header-ancestor" : "turn-user-bubble-run-ancestor";
            if (ancestor.matches(portalMarker))
                return "turn-user-bubble-portal-ancestor";
            return turn.contains(ancestor) ? "turn-user-bubble-spacing-inside" : "turn-user-bubble-spacing-owner-unverified";
        };
        const latest = modern.at(-1);
        let observedApproval = approvalReason(latest);
        const units = (turn, role) => {
            const selector = authorSelector(role);
            const observed = boundedShown(turn, selector, 128);
            if (!observed)
                return null;
            // querySelectorAll does not include the scope itself. In the provider's
            // per-message layout the outer data-turn-key can be the author unit.
            if (turn.matches(selector) && visible(turn))
                observed.unshift(turn);
            const candidates = observed.filter(node => !unsupportedAncestor(node, turn));
            return candidates.filter(node => !candidates.some(other => other !== node && other.contains(node)));
        };
        const messageId = (node) => idOf(node.getAttribute("data-chatgpt-search-message-ids")) ?? idOf(node.getAttribute("data-message-id")) ?? idOf(node.getAttribute("data-chatgpt-selection-message-id"));
        const userMessageIdentity = (unit, body, key, bubbleOwner) => {
            const markers = boundedShown(unit, authorSelector("user"), 128);
            if (!markers)
                return { id: key, conflict: true };
            const selected = body?.closest('[data-chatgpt-selection-message-id],[data-message-id],[data-chatgpt-search-message-ids]');
            const identities = new Set([bubbleOwner, messageId(unit), ...markers.map(messageId), selected && unit.contains(selected) ? messageId(selected) : null].filter((value) => Boolean(value)));
            return { id: identities.values().next().value ?? key, conflict: identities.size > 1 };
        };
        const exactBubbleOwner = (turn, bubble, key) => {
            const canonical = /\/c\/([A-Za-z0-9_-]{8,160})$/u.exec(route)?.[1];
            // This fallback is narrower than transcriptOwner: it requires a
            // rendered exact selection root, not an unmarked scroller. A local
            // alias already admitted and revalidated by transcriptOwner is valid,
            // but this bubble proof cannot admit a new alias.
            if (!canonical)
                return { reason: "turn-user-bubble-route-unverified" };
            if (!(transcript instanceof Element))
                return { reason: "turn-user-bubble-root-unverified" };
            const selectedRoot = transcript.getAttribute("data-chatgpt-conversation-selection-target");
            if (!selectedRoot)
                return { reason: "turn-user-bubble-root-unverified" };
            if (selectedRoot !== canonical) {
                const bound = world.__equinoxAssistantAliasAdmission;
                if (!selectedRoot.startsWith("local-chatgpt:") || bound?.document !== docNonce || bound.route !== route || bound.alias !== selectedRoot)
                    return { reason: "turn-user-bubble-alias-unverified" };
            }
            if (bubble.closest('[data-chatgpt-conversation-selection-target]')?.getAttribute("data-chatgpt-conversation-selection-target") !== selectedRoot)
                return { reason: "turn-user-bubble-nested-scope-conflict" };
            if (turn.closest('[data-chatgpt-conversation-selection-target]')?.getAttribute("data-chatgpt-conversation-selection-target") !== selectedRoot)
                return { reason: "turn-user-bubble-turn-scope-conflict" };
            if (!turn.contains(bubble) || bubble.closest('[data-turn-key]')?.getAttribute("data-turn-key") !== key)
                return { reason: "turn-user-bubble-physical-owner-conflict" };
            const activityReason = activityAncestorReason(bubble, turn);
            if (activityReason)
                return { reason: activityReason };
            const ancestor = unsupportedAncestor(bubble, turn);
            const descendants = bubble.querySelectorAll(unsupportedTurn);
            if (descendants.length > 128)
                return { reason: "turn-user-bubble-island-bounded" };
            const painted = Array.from(descendants).filter(paintedIsland);
            const opaque = ancestor?.matches('[data-testid*="attachment"]') ? "user-attachment-ancestor" :
                ancestor?.matches('[class*="resource-card"]') ? "user-resource-ancestor" :
                    ancestor ? "user-provider-island" : painted.some(node => node.matches(activityIsland)) ? "user-activity-island" :
                        painted.some(node => node.matches('[data-testid*="attachment"]')) ? "user-attachment-island" :
                            painted.some(node => node.matches('[class*="resource-card"]')) ? "user-resource-island" : painted.length ? "user-provider-island" : undefined;
            if (!semanticControlShown(bubble) || bubble.querySelector(authorSelector("assistant") + ', [data-markdown-text-style="assistant-message"]'))
                return { reason: "turn-user-bubble-role-conflict" };
            const identities = new Set();
            // The selection can be a wrapper around the bubble, the bubble
            // itself, or an owned painted descendant. Read only bounded semantic
            // marker identities; contradictory or hidden explicit markers never
            // establish a user identity.
            const mark = (node, broader = false) => {
                for (const attr of ["data-message-author-role", "data-conversation-role", "data-turn"]) {
                    const role = node.getAttribute(attr);
                    if (role !== null && role !== "user")
                        return "turn-user-bubble-role-conflict";
                }
                for (const attr of ["data-chatgpt-search-unit-key", "data-content-search-unit-key"]) {
                    const roleKey = node.getAttribute(attr);
                    if (roleKey !== null && !roleKey.endsWith(":user"))
                        return "turn-user-bubble-role-conflict";
                }
                if (node.matches(authorSelector("assistant")) || node.matches('[data-markdown-text-style="assistant-message"]'))
                    return "turn-user-bubble-role-conflict";
                const physical = node.getAttribute("data-turn-key");
                if (physical !== null && physical !== key)
                    return "turn-user-bubble-turn-conflict";
                const conversation = node.getAttribute("data-chatgpt-selection-conversation-id");
                if (conversation !== null && conversation !== selectedRoot)
                    return "turn-user-bubble-conversation-conflict";
                const root = node.getAttribute("data-chatgpt-conversation-selection-target");
                if (root !== null && root !== selectedRoot)
                    return "turn-user-bubble-conversation-conflict";
                for (const attr of ["data-chatgpt-search-message-ids", "data-message-id", "data-chatgpt-selection-message-id"]) {
                    const raw = node.getAttribute(attr);
                    if (raw === null)
                        continue;
                    const id = idOf(raw);
                    if (!id)
                        return "turn-user-bubble-id-invalid";
                    if (broader) {
                        if (id !== key)
                            return "turn-user-bubble-id-conflict";
                        continue;
                    }
                    identities.add(id);
                }
                return null;
            };
            const markers = bubble.querySelectorAll('[data-turn-key],[data-message-author-role],[data-conversation-role],[data-turn],[data-chatgpt-search-unit-key],[data-content-search-unit-key],[data-chatgpt-conversation-selection-target],[data-chatgpt-selection-conversation-id],[data-chatgpt-search-message-ids],[data-message-id],[data-chatgpt-selection-message-id]');
            if (markers.length > 32)
                return { reason: "turn-user-bubble-owner-bounded" };
            for (const marker of markers) {
                if (!semanticControlShown(marker))
                    return { reason: "turn-user-bubble-hidden-marker" };
                const reason = mark(marker);
                if (reason)
                    return { reason };
            }
            let node = bubble, depth = 0;
            while (node && depth++ < 24) {
                // A common paired turn may also enclose the later assistant.
                // Generic message identity on that broad wrapper proves the user
                // only when it is the already observed physical key; otherwise the
                // ID cannot be attributed to either author without a selection.
                const broader = node !== bubble && Boolean(node.querySelector(authorSelector("assistant") + ', [data-markdown-text-style="assistant-message"]'));
                const reason = mark(node, broader);
                if (reason)
                    return { reason };
                if (node === turn)
                    break;
                node = node.parentElement;
            }
            if (node !== turn)
                return { reason: "turn-user-bubble-owner-bounded" };
            if (identities.size > 1)
                return { reason: "turn-user-bubble-id-conflict" };
            // Existing native continuity uses the exact physical turn key as the
            // user epoch and verifies the text inside its semantic bubble. The
            // same key is a stable identity fallback, not an invented message ID.
            return { id: identities.values().next().value ?? key, ...(opaque ? { opaque } : {}) };
        };
        const userBodyOf = (unit, key, turn) => {
            const selector = '.bg-user-message.text-user-message,[data-user-message-bubble]';
            const insideUser = (node) => !unsupportedAncestor(node, turn) && !node.closest(authorSelector("assistant")) && !node.querySelector(authorSelector("assistant"));
            const bounded = (selector, limit) => {
                const candidates = boundedShown(unit, selector, limit);
                if (candidates && unit.matches(selector) && visible(unit))
                    candidates.unshift(unit);
                return candidates?.filter(insideUser) ?? null;
            };
            const candidates = bounded(selector, 16), selection = bounded('[data-chatgpt-selection-message-id]', 16), legacy = bounded('.whitespace-pre-wrap', 16);
            if (!candidates || !selection || !legacy)
                return null;
            const bubbles = candidates.filter(body => !candidates.some(other => other !== body && other.contains(body)));
            if (bubbles.length === 1)
                return bubbles[0];
            if (bubbles.length)
                return null;
            if (selection.length === 1) {
                const selected = selection[0], own = selected.closest(authorSelector("user"));
                const id = messageId(own && unit.contains(own) ? own : unit) ?? messageId(unit) ?? key;
                return messageId(selected) === id ? selected : null;
            }
            return selection.length === 0 && legacy.length === 1 ? legacy[0] : null;
        };
        const assistantBodies = (turn, userUnit, assistantUnits) => {
            const proseSelector = '[data-markdown-text-style="assistant-message"],.markdown,[class*="MarkdownRoot"],[data-d-component="table"],[data-d-table-viewport],[data-code-block="true"],table,[role="table"],pre';
            // Explicit assistant prose beside its first unit is an observed
            // provider shape. Generic Markdown/table/code requires the actual
            // assistant unit or exact response slot in this verified parent turn.
            const observed = boundedShown(turn, proseSelector, 256);
            if (!observed)
                return null;
            if (turn.matches(proseSelector) && visible(turn))
                observed.unshift(turn);
            const turnKey = turn.getAttribute("data-turn-key");
            const afterUser = (body) => !userUnit.contains(body) && !body.contains(userUnit) && Boolean(userUnit.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                body.closest('[data-turn-key]')?.getAttribute("data-turn-key") === turnKey;
            const attributable = (body) => afterUser(body) && !unsupportedAncestor(body, turn) && !paintedUnsupported(body) &&
                !body.closest(authorSelector("user"));
            const attributed = observed.filter(body => {
                if (!attributable(body))
                    return false;
                if (body.matches('[data-markdown-text-style="assistant-message"]') || assistantUnits.some(unit => unit.contains(body)))
                    return true;
                // A generic sibling requires another positively attributed public
                // assistant marker inside the exact same provider response slot.
                const slot = body.closest('[data-response-body]');
                return Boolean(slot && afterUser(slot) && !unsupportedAncestor(slot, turn) && !paintedUnsupported(slot) &&
                    observed.some(other => other !== body && slot.contains(other) && attributable(other) &&
                        other.matches('[data-markdown-text-style="assistant-message"]')));
            });
            const candidates = Array.from(new Set(attributed.map(body => {
                const slot = body.closest('[data-response-body]');
                if (!slot || !turn.contains(slot) || !afterUser(slot) || !visible(slot) || unsupportedAncestor(slot, turn) || paintedUnsupported(slot) ||
                    slot.querySelector(authorSelector("user")))
                    return body;
                const controls = boundedShown(slot, 'button,[role="button"],iframe,input,textarea,select,[role="dialog"],[role="alertdialog"]', 128);
                if (!controls || controls.some(control => semanticControlShown(control) && !attributed.some(part => part.contains(control)) &&
                    !((control.tagName === "BUTTON") && /^(?:Copy code|Kodu kopyala|Copy table|Tabloyu kopyala|Copy|Kopyala)$/iu.test(label(control)) &&
                        control.closest('pre,[data-code-block="true"],[data-d-table-viewport],[data-d-component="table"],table,[role="table"]'))))
                    return body;
                return slot;
            })));
            return candidates.filter(body => !candidates.some(other => other !== body && other.contains(body)))
                .sort((a, b) => a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
        };
        if (modern.length) {
            if (modern.length > 40)
                return fallback("history-bounded", "turn-count-bounded");
            const first = modern[0], scroller = first.closest('.thread-scroll-container');
            for (let node = first.parentElement, depth = 0; node && node !== scroller && depth < 8; node = node.parentElement, depth++) {
                const offset = Number.parseFloat(node.style.marginTop || "0");
                if (Number.isFinite(offset) && offset > 64 && scroller?.contains(node))
                    return fallback("history-virtualized", "virtualized-spacer");
            }
            const turns = new Set();
            const splitState = { pending: null };
            for (const [index, turn] of modern.entries()) {
                const turnKey = idOf(turn.getAttribute("data-turn-key"));
                if (!turnKey)
                    return fallback("turn-ambiguous", "turn-id-missing");
                let user = units(turn, "user");
                const assistant = units(turn, "assistant");
                let bubbleOwner, bubbleOpaque;
                if (!user || !assistant)
                    return fallback("history-bounded", "turn-unit-count-bounded");
                // A positive, uniquely owned user bubble is also a user unit when
                // the provider omits its role wrapper. Its exact physical boundary
                // and any exact selection ID are independent evidence.
                if (!user.length) {
                    const bubbles = boundedShown(turn, '.bg-user-message.text-user-message,[data-user-message-bubble]', 8);
                    if (!bubbles)
                        return fallback("history-bounded", "turn-user-bubble-count-bounded");
                    const painted = bubbles.filter(node => semanticControlShown(node));
                    const outer = painted.filter(node => !painted.some(other => other !== node && other.contains(node)));
                    if (outer.length) {
                        if (outer.length !== 1)
                            return fallback("turn-unavailable", "turn-user-bubble-multiple");
                        const deepest = painted.filter(node => !painted.some(other => other !== node && node.contains(other)));
                        if (deepest.length !== 1)
                            return fallback("turn-unavailable", "turn-user-bubble-nested-multiple");
                        const bubble = outer[0], proof = exactBubbleOwner(turn, bubble, turnKey);
                        if (!proof.id)
                            return fallback("turn-unavailable", proof.reason ?? "turn-user-bubble-owner-unverified");
                        bubbleOwner = proof.id;
                        bubbleOpaque = proof.opaque;
                        user = [bubble];
                    }
                }
                if (user.length > 1) {
                    // Duplicate role metadata can be emitted beside the actual rendered
                    // body. Collapse only empty same-ID metadata, not repeated text or
                    // two distinct visible bodies, even if both claim the same ID.
                    const bodies = user.filter(unit => Boolean(userBodyOf(unit, turnKey, turn)));
                    const assigned = bodies.length === 1 ? messageId(bodies[0]) : null;
                    if (!assigned || user.some(unit => messageId(unit) !== assigned || unit !== bodies[0] && exactText(unit).trim() !== ""))
                        return fallback("turn-unavailable", "turn-user-unit-multiple");
                    user = bodies;
                }
                if (turn.matches(authorSelector("user")) && assistant.length || turn.matches(authorSelector("assistant")) && user.length)
                    return fallback("turn-ambiguous", "turn-role-conflict");
                if (user.length && assistant.some(node => node.contains(user[0]) || user[0].contains(node)))
                    return fallback("turn-ambiguous", "turn-role-conflict");
                const split = Boolean(splitState.pending);
                if (turns.has(turnKey) && !(split && splitState.pending?.key === turnKey && !user.length))
                    return fallback("turn-ambiguous", "turn-id-duplicate");
                turns.add(turnKey);
                lastTurn = turnKey;
                if (user.length) {
                    if (splitState.pending)
                        return fallback("turn-unavailable", "turn-split-user-order");
                    const userUnit = user[0], userBody = bubbleOwner ? userUnit : userBodyOf(userUnit, turnKey, turn);
                    const userIdentity = userMessageIdentity(userUnit, userBody, turnKey, bubbleOwner);
                    if (userIdentity.conflict)
                        return fallback("turn-ambiguous", "turn-user-identity-conflict");
                    push("user", userIdentity.id, userUnit, userBody ? [userBody] : [], turnKey, false, bubbleOpaque);
                    splitState.pending = { unit: userUnit, wrapper: turn, key: turnKey };
                }
                if (!splitState.pending)
                    return fallback("turn-unavailable", assistant.length ? "turn-split-assistant-order" : "turn-user-unit-zero");
                const pending = splitState.pending, userUnit = pending.unit;
                // When separate physical messages carry distinct keys, preserve
                // their exact identities independently. Native tool placement uses
                // a same-key user/assistant pair only; do not infer a tool owner from
                // display order or rename a physical provider key.
                const splitAssistant = pending.wrapper !== turn;
                const bodies = assistantBodies(turn, userUnit, assistant);
                if (!bodies)
                    return fallback("history-bounded", "turn-prose-count-bounded");
                const islands = turn.querySelectorAll(unsupportedTurn);
                if (islands.length > 128)
                    return fallback("history-bounded", "turn-island-count-bounded");
                const hasIsland = Array.from(islands).some(node => !userUnit.contains(node) && !node.contains(userUnit) && paintedIsland(node)) || shown(turn, 'img,video,audio,iframe,canvas').some(node => !userUnit.contains(node) && paintedIsland(node));
                if (splitAssistant && !assistant.length && !bodies.length)
                    return fallback("turn-unavailable", "turn-split-assistant-unverified");
                // A separate assistant wrapper must have an actual assistant marker
                // or explicitly attributed public assistant prose. An arbitrary
                // intervening tool widget cannot become a fabricated answer.
                if (splitAssistant && !assistant.length && bodies.length && !bodies.some(body => body.matches('[data-markdown-text-style="assistant-message"]') || body.querySelector('[data-markdown-text-style="assistant-message"]')))
                    return fallback("turn-unavailable", "turn-split-assistant-unverified");
                const slotControls = boundedShown(turn, '[data-response-body] button,[data-response-body] [role="button"],[data-response-body] iframe,[data-response-body] input,[data-response-body] textarea,[data-response-body] select', 128);
                const omittedControls = !slotControls || slotControls.some(node => !userUnit.contains(node) && semanticControlShown(node) && !bodies.some(body => body.contains(node)));
                const unprojected = omittedControls || assistant.some(unit => !bodies.some(body => unit.contains(body) || body.contains(unit)));
                const assistantId = assistant.length === 1 ? messageId(assistant[0]) ?? turnKey : turnKey;
                if (bodies.length) {
                    push("assistant", assistantId, turn, bodies, turnKey, hasIsland || unprojected);
                    splitState.pending = null;
                }
                else if (hasIsland || assistant.length) {
                    if (seen.has(assistantId + ":assistant")) {
                        ambiguous = true;
                        historyDetail = "assistant-id-duplicate";
                    }
                    else {
                        seen.add(assistantId + ":assistant");
                        complex = true;
                        messages.push({ id: assistantId + ":assistant", role: "assistant", text: "", complex: true, providerControls: true, projectionReason: hasIsland ? "provider-island" : "assistant-body-unavailable", turnId: turnKey });
                    }
                    splitState.pending = null;
                }
                else if (index === modern.length - 1 && !working) {
                    return fallback("turn-unavailable", "turn-split-assistant-missing");
                }
                if (index === modern.length - 1 && splitAssistant) {
                    observedApproval ??= approvalReason(pending.wrapper);
                }
            }
        }
        else {
            // The previous provider rendering identifies every actual message.
            // A route without semantic message bodies is loading/unavailable,
            // never proof of an empty transcript.
            const legacy = shown(transcript, '[data-message-author-role="user"][data-message-id],[data-message-author-role="assistant"][data-message-id]');
            if (legacy.length > 80)
                return fallback("history-bounded");
            const first = legacy[0], scroller = first?.closest(".thread-scroll-container");
            for (let node = first?.parentElement, depth = 0; node && node !== scroller && depth < 8; node = node.parentElement, depth++) {
                const offset = Number.parseFloat(node.style.marginTop || "0");
                if (Number.isFinite(offset) && offset > 64 && scroller?.contains(node))
                    return fallback("history-virtualized");
            }
            for (const unit of legacy) {
                const role = unit.getAttribute("data-message-author-role") === "user" ? "user" : "assistant";
                const id = idOf(unit.getAttribute("data-message-id"));
                const bodies = shown(unit, role === "user" ? '.bg-user-message.text-user-message,[data-user-message-bubble],.whitespace-pre-wrap' : '[data-markdown-text-style="assistant-message"],.markdown,[data-response-body] [class*="MarkdownRoot"]');
                const semantic = role === "assistant" ? bodies.filter(body => !body.closest(unsupportedTurn) && !paintedUnsupported(body) && !body.closest('[data-message-author-role="user"],[data-chatgpt-search-unit-key$=":user"]')) : bodies;
                const outer = semantic.filter(body => !semantic.some(other => other !== body && other.contains(body)));
                push(role, id, unit, role === "assistant" ? outer : outer.length === 1 ? outer : []);
                if (role === "user")
                    lastTurn = id;
            }
        }
        const layoutApproval = outerLayoutApproval(transcript, form, sidebar);
        const home = route === "https://chatgpt.com/";
        if (bounded)
            return fallback("history-bounded", "message-content-bounded");
        if (ambiguous)
            return fallback("history-unavailable", historyDetail);
        if (!home && !lastUser)
            return fallback("history-unavailable", "history-user-unavailable");
        if (home && (messages.length || modern.length))
            return fallback("history-unavailable", "home-transcript-conflict");
        if (messages.some((m, i) => m.role !== (i % 2 === 0 ? "user" : "assistant")))
            return fallback("history-unavailable", "history-role-order");
        // A verified idle conversation must have its latest response mounted.
        if (!home && !working && messages.at(-1)?.role !== "assistant")
            return fallback("response-unavailable");
        const navigation = sidebarProjection(sidebar);
        if (!input.action && !input.readinessOnly)
            world.__equinoxAssistantSidebarProjection = { route, document: docNonce, owners: navigation.projectOwners, groups: navigation.groupOwners, ...(navigation.history ? { history: navigation.history } : {}), ...(navigation.create ? { create: navigation.create } : {}) };
        result.links = navigation.links;
        const availableConversations = navigation.conversations;
        const identity = JSON.stringify([docNonce, route, lastTurn, lastUser, messages.at(-1)?.id ?? null, working, result.ownedHint?.session ?? null, observedHint?.nonce ?? null]);
        const dirty = result.draft || result.attachment;
        const unresolved = observedApproval ?? currentPairApproval(transcript) ?? layoutApproval;
        // A known opaque interactive island may require the real pane while it
        // is generating. An ordinary rich parser/shape mismatch is a placeholder,
        // not evidence that human interaction or approval is required.
        const activeOpaque = working && messages.slice(messages.findLastIndex(message => message.role === "user"))
            .some(message => (message.complex && ["provider-island", "interactive-content", "interactive-code", "interactive-table", "user-provider-island", "user-attachment-ancestor", "user-resource-ancestor", "user-activity-island", "user-attachment-island", "user-resource-island"].includes(message.projectionReason ?? "")) ||
            message.blocks?.some(block => block.kind === "opaque" && (block.omissionReason === "interactive-code" || block.omissionReason === "interactive-content" || block.omissionReason === "code-unknown-working" || block.omissionReason === "code-approval-control" || block.omissionReason === "code-literal-control")));
        const activeInteractive = Boolean(unresolved) || activeOpaque;
        const eligibilityReason = unresolved ?? (dirty ? (result.attachment ? "provider-attachment" : "provider-draft-text") : activeOpaque ? "provider-opaque-working" : null);
        result.activeInteractive = activeInteractive;
        const status = dirty || activeInteractive ? "provider" : "ready";
        // Preserve recognized content for passive review when an active
        // control blocks action. An unresolved outer boundary must never
        // establish a send/delivery identity from that observation.
        if (layoutApproval) {
            result.latestText = null;
            result.attachmentDeliveredUser = null;
        }
        result.observation = { status, route, identity: layoutApproval ? null : identity, lastUser: layoutApproval ? null : lastUser, title: (document.title || "ChatGPT").trim().slice(0, 200), working,
            canSend: status === "ready" && !working && (!result.knownHint || Boolean(result.ownedHint)) && Boolean(result.send || buttons.filter(button => button.matches('[data-composer-body] button.bg-composer-primary') && voiceLabel.test(label(button))).length === 1), canStop: status === "ready" && Boolean(result.stop) && Boolean(lastUser),
            messages, conversations: availableConversations, sidebar: navigation.sidebar, ...(eligibilityReason ? { eligibilityReason } : {}), ...(modelLabel ? { modelLabel } : {}), ...(effortLabel ? { effortLabel } : {}), ...(result.knownHint ? { toolLabel: result.knownHint.label, toolMode: result.knownHint.mode, toolOwned: Boolean(result.ownedHint), ...(status === "ready" && !working && hintOnly(result.knownHint) && toolRemovalPopupAbsent() ? { toolRemovable: true } : {}) } : {}), ...(userName ? { userName } : {}), ...(userAvatar !== undefined ? { userAvatar } : {}), ...(activeInteractive ? { reason: "active-interactive" } : dirty ? { reason: "provider-draft" } : complex ? { reason: "rich-content" } : {}) };
        return result;
    }
    const project = (state) => {
        const removal = world.__equinoxAssistantHintRemoval;
        const absent = removal && removal.document === docNonce && removal.route === originRoute && state.composer === removal.composer &&
            !removal.node.isConnected && state.observation.route === originRoute && state.observation.status === "ready" && !state.observation.working &&
            !state.draft && !state.attachment && !state.activeInteractive && !state.knownHint && emptyEditor(removal.composer) && toolRemovalPopupAbsent();
        return { observation: state.observation, latestText: state.latestText, draft: state.draft || state.attachment, documentNonce: docNonce,
            ...(absent ? { removedToolNonce: removal.nonce, toolRemovalAbsent: true } : {}),
            ...(state.attachmentDeliveredUser && state.attachmentDeliveredUser === state.observation.lastUser ? { attachmentDeliveredUser: state.attachmentDeliveredUser } : {}) };
    };
    const receipt = (outcome, reason) => ({ ...project(inspect()), receipt: { outcome, ...(reason ? { reason } : {}) } });
    const stage = (value) => ({ ...project(inspect()), stage: value });
    const initial = inspect(), before = initial.observation, action = input.action;
    if (!action)
        return project(initial);
    if (!input.expiresAt || Date.now() >= input.expiresAt)
        return receipt("refused", "operation-expired");
    if (!input.expected || before.identity !== input.expected || !before.route)
        return receipt("refused", "provider-changed");
    if (action.kind === "send" && input.phase === "click") {
        // An explicit second phase sees only the exact draft inserted by the
        // immediately preceding phase, in the same document and turn.
        const insertion = world.__equinoxAssistantHintInsertion;
        const exactDraft = initial.knownHint ? Boolean(initial.ownedHint && insertion && insertion.owner === initial.ownedHint && insertion.text === action.text &&
            sameDraft(initial.ownedHint, action.text, insertion.baselineVisible, insertion.baselinePlain)) :
            Boolean(initial.composer && exactText(initial.composer) === action.text);
        if (before.reason !== "provider-draft" || !initial.composer || initial.attachment || initial.activeInteractive ||
            !initial.draft || !exactDraft ||
            document.activeElement !== initial.composer)
            return receipt("uncertain", "provider-draft-changed");
        if (!initial.send || !enabled(initial.send) || !controlShown(initial.send))
            return stage("waiting");
        if (Date.now() >= input.expiresAt || routeOf(location.href) !== before.route)
            return receipt("uncertain", "operation-expired");
        // A known owned marker can only attest its label after exact insertion
        // AND the current composer/marker/text and send control were revalidated.
        const clickedToolLabel = initial.ownedHint && insertion?.owner === initial.ownedHint ? initial.ownedHint.label : undefined;
        if (before.route === "https://chatgpt.com/" && before.lastUser === null) {
            const roots = boundedShown(document, '[data-chatgpt-conversation-selection-target]', 8);
            const alias = roots?.length === 1 ? roots[0].getAttribute("data-chatgpt-conversation-selection-target") : null;
            world.__equinoxAssistantAliasAdmission = { document: docNonce, expiresAt: Date.now() + 15000, expectedText: action.text,
                ...(clickedToolLabel ? { expectedToolLabel: clickedToolLabel } : {}), ...(alias?.startsWith("local-chatgpt:") ? { alias } : {}) };
        }
        delete world.__equinoxAssistantHintInsertion;
        initial.send.click(); // Exactly one dispatch. Never retry an ambiguous click.
        return { ...stage("clicked"), ...(clickedToolLabel ? { clickedToolLabel } : {}) };
    }
    if (before.status !== "ready")
        return receipt("refused", "provider-changed");
    if (action.kind === "remove-tool") {
        const original = initial.knownHint, observed = world.__equinoxAssistantHintObservation;
        if (!before.toolRemovable || !original || original.mode !== action.mode || !observed || observed.node !== original.node ||
            !toolRemovalPopupAbsent())
            return receipt("refused", "tool-remove-unavailable");
        const exactMarker = (state) => state.observation.identity === before.identity && state.observation.status === "ready" &&
            state.observation.toolRemovable === true && state.composer === original.composer && state.knownHint?.node === original.node &&
            state.knownHint.kind === original.kind && state.knownHint.label === original.label && hintOnly(state.knownHint) &&
            !state.draft && !state.attachment && !state.activeInteractive && !state.observation.working &&
            routeOf(location.href) === before.route && toolRemovalPopupAbsent() && Date.now() < input.expiresAt;
        original.composer.focus();
        const focused = inspect(), selection = document.getSelection();
        if (document.activeElement !== original.composer || !selection || !exactMarker(focused))
            return receipt("refused", "tool-remove-stale");
        const exact = document.createRange();
        exact.selectNode(original.node);
        selection.removeAllRanges();
        selection.addRange(exact);
        if (selection.rangeCount !== 1 || selection.getRangeAt(0).startContainer !== exact.startContainer ||
            selection.getRangeAt(0).endContainer !== exact.endContainer || selection.getRangeAt(0).startOffset !== exact.startOffset ||
            selection.getRangeAt(0).endOffset !== exact.endOffset || document.activeElement !== original.composer || !exactMarker(inspect()))
            return receipt("refused", "tool-remove-stale");
        world.__equinoxAssistantHintRemoval = { document: docNonce, route: originRoute, node: original.node, composer: original.composer, nonce: input.nonce };
        try {
            if (!document.execCommand("delete", false))
                return receipt("uncertain", "tool-remove-unconfirmed");
        }
        catch {
            return receipt("uncertain", "tool-remove-unconfirmed");
        }
        return { ...stage("clicked"), removedToolNonce: input.nonce };
    }
    if (action.kind === "open") {
        if (before.working || initial.draft || initial.attachment)
            return receipt("refused", "provider-busy");
        const link = initial.links.get(action.id);
        if (!link || !visible(link) || navigationRouteOf(link.href) !== "https://chatgpt.com" + action.id)
            return receipt("refused", "conversation-unavailable");
        if (before.route === navigationRouteOf(link.href))
            return receipt("confirmed");
        if (Date.now() >= input.expiresAt || routeOf(location.href) !== before.route)
            return receipt("refused", "operation-expired");
        // Revalidate the actual observed href and current turn in this same
        // isolated transaction, then navigate the genuine provider document.
        // A detached SPA React click is not necessary for ordinary chat paths.
        const destination = navigationRouteOf(link.href);
        location.assign(destination);
        return { observation: before, stage: "clicked", documentNonce: docNonce };
    }
    if (action.kind === "stop") {
        if (!before.canStop || !initial.stop || !before.lastUser || !enabled(initial.stop) || !controlShown(initial.stop))
            return receipt("refused", "stop-unavailable");
        if (Date.now() >= input.expiresAt || routeOf(location.href) !== before.route)
            return receipt("refused", "operation-expired");
        initial.stop.click();
        return stage("clicked");
    }
    if (input.phase !== "insert" || !before.canSend || !initial.composer || initial.draft || initial.attachment ||
        !action.text.trim() || action.text.length > 12000)
        return receipt("refused", "send-unavailable");
    const composer = initial.composer;
    composer.focus();
    const focused = inspect();
    if (document.activeElement !== composer || focused.composer !== composer || focused.observation.identity !== before.identity ||
        focused.observation.status !== "ready" || focused.draft || focused.attachment || Date.now() >= input.expiresAt)
        return receipt("refused", "composer-changed");
    // The browser editing command updates the genuine ProseMirror
    // transaction. No synthetic HTML or provider framework state.
    const owner = focused.ownedHint;
    let baselineVisible = "", baselinePlain = "";
    if (focused.knownHint) {
        if (!owner || owner !== initial.ownedHint || !hintOnly(owner))
            return receipt("refused", "composer-changed");
        const plain = hintPlain(owner);
        if (plain === null)
            return receipt("refused", "composer-changed");
        baselineVisible = exactText(composer);
        baselinePlain = plain;
        // Preserve the exact marker; only place a collapsed caret after the
        // marker-only provider draft. No select-all, clear, or synthetic HTML.
        const selection = document.getSelection();
        if (!selection)
            return receipt("refused", "composer-changed");
        const end = document.createRange();
        end.selectNodeContents(composer);
        end.collapse(false);
        selection.removeAllRanges();
        selection.addRange(end);
        if (!selection.isCollapsed || !selection.anchorNode || !composer.contains(selection.anchorNode) && selection.anchorNode !== composer)
            return receipt("refused", "composer-changed");
    }
    let accepted = false;
    try {
        accepted = document.execCommand("insertText", false, action.text);
    }
    catch {
        return receipt("uncertain", "insertion-unconfirmed");
    }
    const matches = owner ? sameDraft(owner, action.text, baselineVisible, baselinePlain) : exactText(composer) === action.text;
    if (!accepted || !matches)
        return receipt("uncertain", "insertion-unconfirmed");
    if (owner)
        world.__equinoxAssistantHintInsertion = { owner, text: action.text, baselineVisible, baselinePlain };
    return stage("inserted");
}
function readProviderModelLabel(readSelection) {
    if (location.origin !== "https://chatgpt.com")
        return null;
    const forms = Array.from(document.querySelectorAll('form[data-chatgpt-composer]:not([data-logged-out])')).filter(form => form.getClientRects().length && !form.closest('[hidden],[inert],[aria-hidden="true"]'));
    if (forms.length !== 1)
        return null;
    const triggers = Array.from(forms[0].querySelectorAll('button[data-codex-intelligence-trigger],button[data-composer-navigation-target="reasoning"]')).filter(button => button.getClientRects().length && !button.closest('[hidden],[inert],[aria-hidden="true"]'));
    if (triggers.length !== 1)
        return null;
    const label = readSelection(triggers[0])?.label;
    return typeof label === "string" && label.length > 0 && label.length <= 80 && !/[\u0000-\u001f\u007f@]/u.test(label) ? label : null;
}
function signInRoute(value) {
    try {
        const url = new URL(value);
        return url.origin === "https://auth.openai.com" ||
            url.origin === "https://chatgpt.com" && /^\/(?:auth|login)(?:\/|$)/u.test(url.pathname);
    }
    catch {
        return false;
    }
}
export function createAssistantProviderAdapter(contents) {
    let disposed = false, busy = false, epoch = 0, projectionRevision = 0, hydratingSince = Date.now();
    let modelCache = null;
    let attachmentAdmission = null;
    let ownedAttachment = null;
    let projectCreateSession = null;
    let projectCreateTerminal = null;
    let projectMenuTerminal = null;
    let projectMenuSession = null;
    let nativeSession = null;
    let admitted = null;
    let cached = null;
    let capture = null;
    const owner = randomUUID(), runnerKey = "__equinoxAssistantAdapterRunnerV3";
    // Install one fixed function in the private isolated world per document.
    // Subsequent operations serialize only bounded input data, not the full
    // parser function source. No provider main-world callable is introduced.
    const installScript = "(()=>{const key=" + JSON.stringify(runnerKey) + ",owner=" + JSON.stringify(owner) +
        ";const old=globalThis[key];if(old?.owner===owner&&typeof old.run==='function')return owner;Object.defineProperty(globalThis,key,{configurable:true,value:Object.freeze({owner,run:(" + providerOperation.toString() + ")})});return owner})()";
    let installed = false, runnerGeneration = 0, installing = null;
    const invalidate = () => { epoch++; projectionRevision++; nativeSession = null; projectMenuSession = null; projectMenuTerminal = null; projectCreateSession = null; projectCreateTerminal = null; attachmentAdmission = null; ownedAttachment = null; admitted = null; modelCache = null; cached = null; capture = null; hydratingSince = Date.now(); };
    const resetRunner = () => { runnerGeneration++; installed = false; installing = null; };
    const onNavigation = (details) => {
        if (!details.isMainFrame)
            return;
        invalidate();
        if (!details.isSameDocument)
            resetRunner();
    };
    const onGone = () => { invalidate(); resetRunner(); };
    contents.on("did-start-navigation", onNavigation);
    contents.on("render-process-gone", onGone);
    const alive = () => !disposed && !contents.isDestroyed();
    const stableDocument = () => alive() && !contents.isLoadingMainFrame();
    async function executeFixed(code, deadline) {
        if (!stableDocument() || Date.now() >= deadline)
            return null;
        let timeout;
        try {
            const remaining = deadline - Date.now();
            const limit = new Promise(resolve => { timeout = setTimeout(() => resolve(null), Math.max(1, remaining)); });
            return await Promise.race([contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]), limit]);
        }
        catch {
            return null;
        }
        finally {
            if (timeout)
                clearTimeout(timeout);
        }
    }
    async function ensureRunner(deadline) {
        if (installed)
            return true;
        if (!stableDocument() || Date.now() >= deadline)
            return false;
        const generation = runnerGeneration;
        if (installing?.generation === generation) {
            let timer;
            try {
                return await Promise.race([installing.promise, new Promise(resolve => { timer = setTimeout(() => resolve(false), Math.max(1, deadline - Date.now())); })]);
            }
            finally {
                if (timer)
                    clearTimeout(timer);
            }
        }
        const promise = (async () => {
            const result = await executeFixed(installScript, deadline);
            if (!stableDocument() || runnerGeneration !== generation || result !== owner)
                return false;
            installed = true;
            return true;
        })();
        installing = { generation, promise };
        try {
            return await promise;
        }
        finally {
            if (installing?.promise === promise)
                installing = null;
        }
    }
    async function evaluate(input) {
        if (!stableDocument() || !canonicalRoute(contents.getURL()))
            return null;
        const deadline = Math.min(Date.now() + WAIT_MS, input.expiresAt ?? Infinity);
        const generation = runnerGeneration;
        // Never install a replacement world to perform an already admitted
        // mutation. A missing old document/runner is an uncertain/refused action.
        const nativeMutation = Boolean(input.historyCatalogueOpen || input.nativeMenu && ["trigger", "retry-trigger", "reveal", "select", "close", "query", "remove"].includes(input.nativeMenu.operation) ||
            input.nativeAttachment && ["remove", "insert", "click"].includes(input.nativeAttachment.operation) ||
            input.projectCreate && ["open", "prepare-save", "submit", "cancel"].includes(input.projectCreate.operation) || input.sidebarProject && ["toggle", "select-tab", "open-menu", "choose-home", "choose-settings", "choose-rename", "choose-pin", "choose-unpin", "settings-show-instructions", "settings-close", "rename-save", "rename-cancel", "close-menu"].includes(input.sidebarProject.operation) || input.sidebarHistory && ["scroll", "notify"].includes(input.sidebarHistory.operation));
        if ((input.action || nativeMutation) && !installed)
            return null;
        if (!await ensureRunner(deadline) || !stableDocument() || Date.now() >= deadline || generation !== runnerGeneration)
            return null;
        const invoke = "(()=>{const runner=globalThis[" + JSON.stringify(runnerKey) + "],owner=" + JSON.stringify(owner) +
            ";if(runner?.owner!==owner||typeof runner.run!=='function')return {owner,missing:true};return {owner,result:runner.run(" + JSON.stringify(input) + ")}})()";
        let envelope = await executeFixed(invoke, deadline);
        if (envelope?.owner === owner && envelope.missing) {
            installed = false;
            if (input.action || nativeMutation || !await ensureRunner(deadline) || !stableDocument() || generation !== runnerGeneration || Date.now() >= deadline)
                return null;
            // Installing after a positively missing runner is safe only for this
            // read-only snapshot/readiness/feature discovery, never for actions.
            envelope = await executeFixed(invoke, deadline);
        }
        const result = envelope?.owner === owner ? envelope.result : null;
        return result && result.observation && typeof result.observation.status === "string" ? result : null;
    }
    async function captureSnapshot(readinessOnly, revision) {
        if (!alive())
            return unavailable("loading", "provider-unavailable");
        if (busy)
            return unavailable("loading", "operation-in-progress");
        const url = contents.getURL();
        if (!canonicalRoute(url)) {
            admitted = null;
            if (signInRoute(url))
                return unavailable("provider", "sign-in");
            if ((!url || url === "about:blank") && Date.now() - hydratingSince < 10000)
                return unavailable("loading", "provider-hydrating");
            return unavailable("provider", "provider-route");
        }
        if (!stableDocument()) {
            admitted = null;
            cached = null;
            return unavailable("loading", "provider-hydrating");
        }
        const observedEpoch = epoch;
        const raw = await evaluate({ nonce: randomUUID(), ...(readinessOnly ? { readinessOnly: true } : {}) });
        if (!stableDocument() || observedEpoch !== epoch || revision !== projectionRevision || busy)
            return unavailable("loading", "provider-changed");
        if (!raw) {
            admitted = null;
            return unavailable("loading", "provider-unavailable");
        }
        const { identity, lastUser, ...projection } = raw.observation;
        if (projection.route !== canonicalRoute(contents.getURL())) {
            admitted = null;
            return unavailable("loading", "provider-changed");
        }
        if (readinessOnly) {
            admitted = null;
            if (modelCache?.route === projection.route && modelCache.label)
                projection.modelLabel = modelCache.label;
            return { ...projection, token: null };
        }
        if (projection.status === "ready" && projection.route && !projection.sidebar?.projectPage && !projection.modelLabel) {
            if (!projection.working && (projection.route === "https://chatgpt.com/" || Date.now() - hydratingSince >= 2500) &&
                (!modelCache || modelCache.route !== projection.route || Date.now() - modelCache.at > 5000)) {
                const route = projection.route;
                let timer;
                try {
                    const label = await Promise.race([contents.mainFrame.executeJavaScript("(" + readProviderModelLabel.toString() + ")(" + readNativeModelSelection.toString() + ")"), new Promise(resolve => { timer = setTimeout(() => resolve(null), 1200); })]);
                    if (!stableDocument() || observedEpoch !== epoch || revision !== projectionRevision || busy)
                        return unavailable("loading", "provider-changed");
                    modelCache = { route, at: Date.now(), label: typeof label === "string" && label.length <= 80 && !/[\u0000-\u001f\u007f@]/u.test(label) ? label : null };
                }
                catch {
                    modelCache = { route, at: Date.now(), label: null };
                }
                finally {
                    if (timer)
                        clearTimeout(timer);
                }
            }
            if (modelCache?.label)
                projection.modelLabel = modelCache.label;
        }
        else if (projection.status !== "ready")
            modelCache = null;
        if (!stableDocument() || observedEpoch !== epoch || revision !== projectionRevision || busy || projection.route !== canonicalRoute(contents.getURL()))
            return unavailable("loading", "provider-changed");
        const ready = projection.status === "ready" && identity && projection.route && typeof raw.documentNonce === "string";
        const token = ready ? (admitted?.identity === identity ? admitted.token : randomUUID()) : null;
        const value = { ...projection, token };
        admitted = ready && token ? { token, identity, route: projection.route, documentNonce: raw.documentNonce, lastUser, canSend: value.canSend, canStop: value.canStop, ...(value.toolRemovable && value.toolMode ? { toolMode: value.toolMode, toolRemovable: true } : {}), conversationIds: new Set(value.conversations.map(c => c.id)), historyAvailable: value.sidebar?.pagination?.state === "available", childHistoryIds: new Set(value.sidebar?.groups.flatMap(group => group.items.filter(item => item.kind === "project" && item.childPagination?.state === "available").map(item => item.id)) ?? []), ...(value.sidebar?.projectCreateAvailable ? { projectCreateAvailable: true } : {}), projectIds: new Set([...(value.sidebar?.groups.flatMap(group => [...group.items.filter(item => item.kind === "project" && item.actionable !== false).map(item => item.id), ...(typeof group.expanded === "boolean" && group.kind !== "other" && group.actionable !== false ? ["group:" + group.id] : [])]) ?? []), ...(value.sidebar?.projectPage?.tabs?.map(tab => tab.id) ?? [])]) } : null;
        if (value.status === "ready")
            cached = { epoch, at: Date.now(), value };
        return value;
    }
    async function snapshot(options = {}) {
        if (projectCreateSession)
            return { ...unavailable("loading", "project-create-active"), route: projectCreateSession.route, projectCreate: { route: projectCreateSession.route, pending: projectCreateSession.phase !== "editing" } };
        if (projectMenuSession)
            return { ...unavailable("loading", "project-menu-active"), route: projectMenuSession.route, projectMenu: { route: projectMenuSession.route, id: projectMenuSession.id, pending: projectMenuSession.phase !== "open" && projectMenuSession.phase !== "editing" && projectMenuSession.phase !== "settings" } };
        if (attachmentAdmission)
            return { ...unavailable("loading", "native-attachment-pending"), route: attachmentAdmission.expected.route };
        if (ownedAttachment?.operation)
            return { ...unavailable("loading", "native-attachment-pending"), route: ownedAttachment.expected.route };
        if (nativeSession && !busy && stableDocument()) {
            // Never silently dismiss a menu while polling. A positive closed
            // observation only releases stale admission after user/provider close.
            const session = nativeSession;
            const state = await evaluate({ nonce: randomUUID(), expectedRoute: session.route, expiresAt: Date.now() + 800,
                nativeMenu: { kind: session.kind, session: session.id, operation: "status", ...(session.document ? { document: session.document } : {}) } });
            if (nativeSession === session && epoch === session.epoch && !busy && state?.nativeMenu?.status === "closed")
                nativeSession = null;
        }
        if (nativeSession)
            return { ...unavailable("loading", "native-menu-open"), route: nativeSession.route };
        if (options.readinessOnly) {
            projectionRevision++;
            admitted = null;
            cached = null;
            capture = null;
            return captureSnapshot(true, projectionRevision);
        }
        if (!alive())
            return unavailable("loading", "provider-unavailable");
        if (busy)
            return unavailable("loading", "operation-in-progress");
        if (!stableDocument()) {
            admitted = null;
            cached = null;
            return unavailable("loading", "provider-hydrating");
        }
        if (cached?.epoch === epoch && Date.now() - cached.at < (cached.value.working ? 400 : 1200) &&
            cached.value.route === canonicalRoute(contents.getURL()))
            return cached.value;
        if (capture?.epoch === epoch && capture.revision === projectionRevision)
            return capture.promise;
        const currentEpoch = epoch, revision = projectionRevision;
        const promise = captureSnapshot(false, revision);
        capture = { epoch: currentEpoch, revision, promise };
        try {
            return await promise;
        }
        finally {
            if (capture?.promise === promise)
                capture = null;
        }
    }
    async function act(action, stillSelected = () => true) {
        const compatible = () => stableDocument() && stillSelected();
        if (!compatible() || busy || nativeSession || projectMenuSession || projectCreateSession || attachmentAdmission || ownedAttachment || !action || typeof action !== "object" || !admitted || action.token !== admitted.token)
            return { outcome: "refused", reason: "stale-or-busy" };
        const previous = admitted;
        let request;
        const homeProject = projectHomeIdentity(previous.route);
        if (action.kind === "send" && typeof action.text === "string" && action.text.length <= 12000 && action.text.trim() &&
            !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\r]/u.test(action.text) && previous.canSend &&
            (homeProject ? action.projectId === "project:" + homeProject && previous.projectIds.has(action.projectId) : action.projectId === undefined))
            request = { kind: "send", text: action.text, ...(action.projectId ? { projectId: action.projectId } : {}) };
        else if (action.kind === "stop" && previous.canStop)
            request = { kind: "stop" };
        else if (action.kind === "remove-tool" && previous.toolRemovable && previous.toolMode === action.mode)
            request = { kind: "remove-tool", mode: action.mode };
        else if (action.kind === "open" && typeof action.id === "string" && previous.conversationIds.has(action.id))
            request = { kind: "open", id: action.id };
        else
            return { outcome: "refused", reason: "action-unavailable" };
        if (canonicalRoute(contents.getURL()) !== previous.route) {
            invalidate();
            return { outcome: "refused", reason: "provider-changed" };
        }
        const start = epoch;
        projectMenuTerminal = null;
        busy = true;
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        let clickedToolLabel, removedToolNonce;
        const dispatch = (phase, expiresAt = Date.now() + WAIT_MS) => evaluate({
            nonce: randomUUID(), expected: previous.identity, action: request, expiresAt, ...(phase ? { phase } : {})
        });
        try {
            if (!compatible() || start !== epoch)
                return { outcome: "refused", reason: "provider-changed" };
            if (request.kind === "send") {
                const first = await dispatch("insert");
                if (first?.receipt)
                    return first.receipt;
                if (first?.stage !== "inserted")
                    return { outcome: "uncertain", reason: "insertion-unconfirmed" };
                const deadline = Date.now() + 3500;
                let clicked = false;
                while (Date.now() < deadline) {
                    // The selected view and exact document must still be current before
                    // every read/dispatch attempt. Only an explicit waiting stage proves
                    // that no click happened. Unknown results are never retried.
                    if (!compatible() || epoch !== start)
                        return { outcome: "uncertain", reason: "provider-selection-changed" };
                    const attempt = await dispatch("click", Math.min(deadline, Date.now() + WAIT_MS));
                    if (attempt?.stage === "clicked") {
                        clicked = true;
                        if (typeof attempt.clickedToolLabel === "string" && /^(?:Web search|Web araması|Create image|Görsel oluştur)$/iu.test(attempt.clickedToolLabel))
                            clickedToolLabel = attempt.clickedToolLabel;
                        break;
                    }
                    if (attempt?.receipt)
                        return { outcome: "uncertain", reason: attempt.receipt.reason ?? "send-unconfirmed" };
                    if (attempt?.stage !== "waiting")
                        return { outcome: "uncertain", reason: "send-unconfirmed" };
                    await delay(60);
                }
                if (!clicked)
                    return { outcome: "uncertain", reason: "send-control-unavailable" };
            }
            else {
                const dispatched = await dispatch();
                if (dispatched?.receipt)
                    return dispatched.receipt;
                // URL navigation can dispose the old world before it returns the
                // dispatch receipt. Confirmation is read-only, never a second click.
                if (dispatched?.stage !== "clicked" && request.kind !== "open")
                    return { outcome: "uncertain", reason: request.kind === "remove-tool" ? "tool-remove-unconfirmed" : "provider-operation-unconfirmed" };
                if (request.kind === "remove-tool") {
                    removedToolNonce = dispatched?.removedToolNonce;
                    if (!removedToolNonce)
                        return { outcome: "uncertain", reason: "tool-remove-unconfirmed" };
                }
            }
            const deadline = Date.now() + (homeProject && request.kind === "send" ? 9000 : 5000);
            while (alive() && Date.now() < deadline) {
                const check = await evaluate({ nonce: randomUUID(), ...(request.kind === "open" ? { readinessOnly: true } : {}) });
                const next = check?.observation;
                if (next) {
                    if (request.kind === "open") {
                        if (next.route === "https://chatgpt.com" + request.id && canonicalRoute(contents.getURL()) === next.route &&
                            check.navigationProof?.route === next.route && check.navigationProof.document !== previous.documentNonce)
                            return { outcome: "confirmed" };
                    }
                    else if (request.kind === "remove-tool") {
                        if (!compatible() || epoch !== start || next.route !== previous.route || check.documentNonce !== previous.documentNonce)
                            return { outcome: "uncertain", reason: "tool-remove-unconfirmed" };
                        if (check.toolRemovalAbsent === true && check.removedToolNonce === removedToolNonce && check.draft === false)
                            return { outcome: "confirmed" };
                    }
                    else if (request.kind === "stop") {
                        if (next.route !== previous.route || next.lastUser !== previous.lastUser)
                            return { outcome: "uncertain", reason: "provider-changed" };
                        if (!next.working && (next.status === "ready" || next.reason === "active-interactive"))
                            return { outcome: "confirmed" };
                    }
                    else {
                        if (request.kind === "send" && homeProject) {
                            const destination = next.route ? projectChatIdentity(next.route) : null;
                            if (next.route !== previous.route && (!destination || destination.project !== homeProject))
                                return { outcome: "uncertain", reason: "project-send-route-changed" };
                            if (!stillSelected() || canonicalRoute(contents.getURL()) !== next.route)
                                return { outcome: "uncertain", reason: "provider-selection-changed" };
                            if (destination) {
                                const previouslyKnown = [...previous.conversationIds].some(id => projectChatIdentity("https://chatgpt.com" + id)?.chat === destination.chat);
                                const users = next.messages.filter(message => message.role === "user");
                                if (!previouslyKnown && previous.lastUser === null && users.length === 1 && users[0].acceptedPrompt === true && !users[0].complex && !users[0].projectionReason && next.lastUser &&
                                    check.latestText === request.text && users[0].text === request.text && check.draft === false)
                                    return { outcome: "confirmed" };
                            }
                            await delay(80);
                            continue;
                        }
                        const expectedRoute = previous.route === "https://chatgpt.com/" ? Boolean(next.route && /^https:\/\/chatgpt\.com\/c\//u.test(next.route)) : next.route === previous.route;
                        if (!expectedRoute && next.route !== previous.route)
                            return { outcome: "uncertain", reason: "provider-changed" };
                        const sameUserIdentityKind = previous.lastUser === null || Boolean(next.lastUser && next.lastUser.startsWith("turn:") === previous.lastUser.startsWith("turn:"));
                        const exactSubmittedText = check.latestText === request.text || Boolean(clickedToolLabel && check.latestText === clickedToolLabel + "\n " + request.text);
                        if (expectedRoute && sameUserIdentityKind && Boolean(next.lastUser) && next.lastUser !== previous.lastUser && exactSubmittedText && check.draft === false)
                            return { outcome: "confirmed" };
                    }
                }
                await delay(80);
            }
            return { outcome: "uncertain", reason: request.kind === "send" ? "send-unconfirmed" : request.kind === "stop" ? "stop-unconfirmed" : request.kind === "remove-tool" ? "tool-remove-unconfirmed" : "navigation-unconfirmed" };
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
        }
    }
    async function openHistoryCatalogue(route, token, baseline, id, stillSelected) {
        const previous = admitted, start = epoch, target = "https://chatgpt.com" + id;
        const same = () => alive() && stillSelected() && stableDocument() && epoch === start && canonicalRoute(contents.getURL()) === route;
        if (!previous || previous.token !== token || previous.route !== route || busy || nativeSession || projectMenuSession || projectCreateSession || attachmentAdmission || ownedAttachment || !same() || canonicalRoute(target) !== target || target === route)
            return { outcome: "refused", reason: "sidebar-history-catalogue-stale" };
        busy = true;
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        try {
            const receipt = await evaluate({ nonce: randomUUID(), expectedRoute: route, expiresAt: Date.now() + WAIT_MS, historyCatalogueOpen: { document: previous.documentNonce, baseline, id } });
            if (receipt?.receipt?.outcome === "refused")
                return receipt.receipt;
            // A navigation can consume the old world before its response returns.
            // Readiness must positively prove the new exact destination/document.
            const deadline = Date.now() + 5000;
            while (alive() && stillSelected() && Date.now() < deadline) {
                const check = await evaluate({ nonce: randomUUID(), readinessOnly: true });
                if (check?.navigationProof?.route === target && check.navigationProof.document !== previous.documentNonce && canonicalRoute(contents.getURL()) === target)
                    return { outcome: "confirmed" };
                await delay(100);
            }
            return { outcome: "uncertain", reason: "sidebar-history-catalogue-navigation-unconfirmed" };
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
        }
    }
    async function readHistoryCatalogue(baseline, stillSelected, diagnose = () => { }) {
        const failed = (stage) => { diagnose(stage); return null; };
        const home = "https://chatgpt.com/", start = epoch;
        const same = () => alive() && stillSelected() && stableDocument() && epoch === start && contents.getURL() === home;
        if (busy || nativeSession || projectMenuSession || projectCreateSession || attachmentAdmission || ownedAttachment || !same() || !baseline.length || baseline.length > 120 ||
            new Set(baseline.map(row => row.id)).size !== baseline.length)
            return failed("adapter-admission");
        busy = true;
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        const deadline = Date.now() + 6500;
        const read = async () => same() ? await evaluate({ nonce: randomUUID(), expectedRoute: home, expiresAt: Math.min(deadline, Date.now() + WAIT_MS), historyCatalogueOnly: true }) : null;
        const prefix = (rows, previous) => rows.length >= previous.length && previous.every((row, index) => row.id === rows[index]?.id && row.title === rows[index]?.title);
        try {
            let first = await read();
            // Hydration only: no physical scroll has been dispatched yet.
            while (same() && !first?.historyCatalogue && Date.now() + 1400 < deadline) {
                await delay(120);
                first = await read();
            }
            const initial = first?.historyCatalogue;
            if (!same())
                return failed("adapter-selection");
            if (!initial || !first?.documentNonce) {
                const gate = first?.historyCatalogueDiagnostic;
                return failed(gate && ["route", "sidebar", "idle", "owner", "rows"].includes(gate) ? "adapter-" + gate : "adapter-hydration");
            }
            if (!prefix(initial.rows, baseline))
                return failed("adapter-prefix");
            // Already loaded rows may satisfy this click; do not scroll again.
            if (initial.rows.length > baseline.length || initial.state !== "available") {
                diagnose(initial.rows.length > baseline.length ? "adapter-loaded" : initial.state === "at-end" ? "adapter-at-end" : "adapter-limit");
                return initial;
            }
            const document = first.documentNonce;
            const probe = async (operation) => same() && Date.now() < deadline ? await evaluate({ nonce: randomUUID(), expectedRoute: home, expiresAt: Math.min(deadline, Date.now() + WAIT_MS), sidebarHistory: { operation, document } }) : null;
            const firstScroll = await probe("scroll");
            if (firstScroll?.documentNonce !== document || firstScroll.sidebarHistory?.status !== "dispatched")
                return failed("adapter-scroll");
            // This compositor-backed catalogue must use real render frames.
            // Never synthesize an event or repeat a physical scroll here.
            while (same() && Date.now() + 100 < deadline) {
                const verify = await probe("verify"), status = verify?.sidebarHistory?.status;
                if (verify?.documentNonce !== document || !status || status === "refused")
                    return failed("adapter-verify");
                if (status === "confirmed") {
                    const final = await read(), value = final?.historyCatalogue;
                    if (same() && final?.documentNonce === document && value && value.rows.length > initial.rows.length && prefix(value.rows, initial.rows)) {
                        diagnose("adapter-loaded");
                        return value;
                    }
                    return failed("adapter-final");
                }
                await delay(180);
            }
            // No exact additional row receipt. Return no catalogue rather than
            // presenting a timeout as a complete history or auto-retrying.
            return failed("adapter-timeout");
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
        }
    }
    async function sidebarLoadMore(route, token, stillSelected, projectId) {
        const previous = admitted, start = epoch, selected = () => alive() && stillSelected();
        const sameDocument = () => selected() && stableDocument() && epoch === start && canonicalRoute(contents.getURL()) === route;
        if (!previous || previous.token !== token || previous.route !== route || !(projectId === undefined ? previous.historyAvailable : /^project:g-p-[a-f0-9]{32}$/u.test(projectId) && previous.childHistoryIds.has(projectId)) || busy || nativeSession || projectMenuSession || projectCreateSession || attachmentAdmission || ownedAttachment || !sameDocument())
            return { outcome: "refused", reason: "sidebar-history-stale" };
        projectMenuTerminal = null;
        busy = true;
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        const deadline = Date.now() + 6500;
        const probe = async (operation) => {
            if (!sameDocument() || Date.now() >= deadline)
                return null;
            const receipt = await evaluate({ nonce: randomUUID(), expectedRoute: route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS), sidebarHistory: { operation, document: previous.documentNonce, ...(projectId !== undefined ? { projectId } : {}) } });
            return receipt?.documentNonce === previous.documentNonce ? receipt.sidebarHistory ?? null : null;
        };
        try {
            const first = await probe("scroll");
            if (first?.status === "refused")
                return { outcome: "refused", reason: "sidebar-history-unavailable" };
            if (first?.status !== "dispatched")
                return { outcome: "uncertain", reason: "sidebar-history-unconfirmed" };
            let last = null, notified = false;
            while (sameDocument() && Date.now() + 100 < deadline) {
                last = await probe("verify");
                if (last?.status === "confirmed")
                    return { outcome: "confirmed" };
                if (!last || last.status === "refused")
                    return { outcome: "uncertain", reason: "sidebar-history-unconfirmed", ...(last?.diagnostic ? { diagnostic: last.diagnostic } : {}) };
                if (last.notifyAvailable && !notified) {
                    notified = true;
                    const notification = await probe("notify");
                    if (notification?.status === "confirmed")
                        return { outcome: "confirmed" };
                    if (!notification || notification.status !== "dispatched")
                        return { outcome: "uncertain", reason: "sidebar-history-unconfirmed", ...(notification?.diagnostic ? { diagnostic: notification.diagnostic } : {}) };
                }
                await delay(180);
            }
            const diagnostic = last?.diagnostic;
            return last?.status === "at-end" && sameDocument() ? { outcome: "refused", reason: last.frameUnavailable ? "sidebar-history-render-unavailable" : "sidebar-history-no-new-rows", ...(diagnostic ? { diagnostic } : {}) } :
                { outcome: "uncertain", reason: "sidebar-history-unconfirmed", ...(diagnostic ? { diagnostic } : {}) };
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
        }
    }
    async function sidebarProject(route, token, id, operation, stillSelected) {
        const refused = (reason, diagnostic) => ({ outcome: "refused", reason, ...(diagnostic ? { diagnostic } : {}) });
        const uncertain = (reason, diagnostic) => ({ outcome: "uncertain", reason, ...(diagnostic ? { diagnostic } : {}) });
        const previous = admitted, start = epoch;
        const selected = () => alive() && stillSelected();
        const sameDocument = () => selected() && stableDocument() && epoch === start && canonicalRoute(contents.getURL()) === route;
        if (!previous || previous.token !== token || previous.route !== route || !previous.projectIds.has(id) || !/^(?:project:g-p-[a-f0-9]{32}|group:(?:pinned|projects|recent)|project-tab:(?:chats|sources))$/u.test(id) || id.startsWith("group:") && operation === "open" ||
            id.startsWith("project-tab:") !== (operation === "select") || !["expand", "collapse", "open", "select"].includes(operation) || busy || nativeSession || projectMenuSession || projectCreateSession || attachmentAdmission || ownedAttachment || !sameDocument())
            return refused("sidebar-project-stale");
        projectMenuTerminal = null;
        busy = true;
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        const deadline = Date.now() + 6500, expanded = operation === "expand";
        const probe = async (step) => {
            if (!sameDocument() || Date.now() >= deadline)
                return null;
            const receipt = await evaluate({ nonce: randomUUID(), expectedRoute: route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS),
                sidebarProject: { id, document: previous.documentNonce, operation: step, ...(operation !== "open" ? { expanded } : {}) } });
            if (!receipt || receipt.documentNonce !== previous.documentNonce)
                return null;
            return receipt.sidebarProject ?? null;
        };
        try {
            const first = await probe(operation === "open" ? "open-menu" : operation === "select" ? "select-tab" : "toggle");
            if (first?.status === "refused")
                return refused("sidebar-project-unavailable");
            if (first?.status === "confirmed" && operation !== "open")
                return { outcome: "confirmed" };
            if (first?.status !== "dispatched" || !first.title)
                return uncertain("sidebar-project-trigger-unconfirmed");
            if (operation !== "open") {
                while (sameDocument() && Date.now() < deadline) {
                    const next = await probe(operation === "select" ? "verify-tab" : "verify-toggle");
                    if (next?.status === "confirmed" && next.title === first.title)
                        return { outcome: "confirmed" };
                    if (next?.status === "refused")
                        break;
                    await delay(90);
                }
                return uncertain("sidebar-project-disclosure-unconfirmed");
            }
            let clicked = false, menuReason = "sidebar-project-menu-unconfirmed", menuDiagnostic;
            const menuDeadline = Math.min(deadline, Date.now() + 2700);
            while (sameDocument() && Date.now() < menuDeadline) {
                const next = await probe("choose-home");
                if (next?.reason)
                    menuReason = next.reason;
                if (next?.diagnostic)
                    menuDiagnostic = next.diagnostic;
                if (next?.status === "dispatched" && next.title === first.title) {
                    clicked = true;
                    break;
                }
                // A missing receipt may be the one dispatched Project home click,
                // even before the route event arrives. Never close/retry after it;
                // proceed only to read-only route confirmation.
                if (!next || next.status === "dispatched") {
                    clicked = true;
                    break;
                }
                if (next.status !== "waiting")
                    break;
                await delay(80);
            }
            if (!clicked) {
                if (sameDocument()) {
                    const closed = await probe("verify-close");
                    if (closed?.status === "confirmed")
                        return refused(menuReason, menuDiagnostic);
                    const close = await probe("close-menu");
                    if (close?.status === "dispatched") {
                        while (sameDocument() && Date.now() < deadline) {
                            if ((await probe("verify-close"))?.status === "confirmed")
                                return refused(menuReason, menuDiagnostic);
                            await delay(80);
                        }
                    }
                }
                return uncertain(menuReason, menuDiagnostic);
            }
            // The actual provider action supplies the destination. Never invent
            // a project slug or navigate the guessed /g/.../project path.
            let routeReason = "sidebar-project-home-route-unconfirmed";
            while (selected() && Date.now() < deadline) {
                const current = canonicalRoute(contents.getURL());
                if (current !== route && stableDocument() && current && /^https:\/\/chatgpt\.com\/g\/g-p-[a-f0-9]{32}(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.test(current)) {
                    const check = await evaluate({ nonce: randomUUID(), readinessOnly: true, expiresAt: Math.min(deadline, Date.now() + WAIT_MS) });
                    if (check?.observation.reason?.startsWith("sidebar-project-page-"))
                        routeReason = check.observation.reason;
                    else
                        routeReason = "sidebar-project-home-page-unconfirmed";
                    if (selected() && canonicalRoute(contents.getURL()) === current && check?.navigationProof?.route === current &&
                        check.observation.sidebar?.projectPage?.id === id && check.observation.sidebar.projectPage.title === first.title)
                        return { outcome: "confirmed" };
                }
                else if (current && current !== route)
                    routeReason = "sidebar-project-home-route-mismatch";
                await delay(100);
            }
            return uncertain(routeReason, menuDiagnostic);
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
            capture = null;
            projectionRevision++;
        }
    }
    // Read-only transfer proof for the exact current native project menu.
    // Retain its existing token and physical menu as the primary lock;
    // the independently rendered settings host may not act on other rows.
    async function admitProjectSettingsHost(route, id, token, stillSelected) {
        const session = projectMenuSession, start = epoch, same = () => alive() && stillSelected() && stableDocument() && epoch === start && canonicalRoute(contents.getURL()) === route && projectMenuSession === session;
        if (busy || !session || session.route !== route || session.id !== id || session.epoch !== start || session.phase !== "open" || session.token !== token || !session.title || !session.items?.some(i => i.id === "settings" && !i.disabled) || !same())
            return false;
        busy = true;
        try {
            const receipt = await evaluate({ nonce: randomUUID(), expectedRoute: route, expiresAt: Date.now() + WAIT_MS, sidebarProject: { id, document: session.document, operation: "read-menu", menuOnly: true } });
            return Boolean(same() && receipt?.documentNonce === session.document && receipt.sidebarProject?.status === "confirmed" && receipt.sidebarProject.title === session.title && receipt.sidebarProject.items?.some(i => i.id === "settings" && !i.disabled));
        }
        catch {
            return false;
        }
        finally {
            busy = false;
        }
    }
    async function sidebarProjectMenu(route, id, operation, token, choice, stillSelected, text) {
        const refused = (reason, closed = false) => ({ outcome: "refused", reason, pending: Boolean(projectMenuSession), ...(closed ? { menuClosed: true } : {}) });
        const uncertain = (reason) => ({ outcome: "uncertain", reason, pending: Boolean(projectMenuSession) });
        const start = epoch, selected = () => alive() && stillSelected(), same = () => selected() && stableDocument() && epoch === start && canonicalRoute(contents.getURL()) === route;
        if (operation === "recover" && !projectMenuSession && projectMenuTerminal) {
            const terminal = projectMenuTerminal;
            if (!busy && selected() && stableDocument() && terminal.id === id && terminal.epoch === epoch && (route === terminal.originRoute || route === terminal.route) &&
                canonicalRoute(contents.getURL()) === terminal.route && token === undefined && choice === undefined && text === undefined)
                return { outcome: "confirmed", pending: false, menuClosed: true };
            return refused("project-menu-terminal-stale");
        }
        if (!/^project:g-p-[a-f0-9]{32}$/u.test(id) || busy || nativeSession || projectCreateSession || attachmentAdmission || ownedAttachment || !same())
            return refused("project-menu-unavailable");
        const previous = admitted;
        let session = projectMenuSession;
        if (operation === "open") {
            if (session || !previous || previous.route !== route || previous.token !== token || !previous.projectIds.has(id) || choice !== undefined)
                return refused("project-menu-stale");
            projectMenuTerminal = null;
            session = { route, id, epoch: start, document: previous.documentNonce, phase: "opening" };
            projectMenuSession = session;
        }
        else if (!session || session.route !== route || session.id !== id || session.epoch !== start || operation !== "recover" && (operation === "rename-save" || operation === "rename-cancel" ? session.editorToken !== token : (operation === "settings-close" || operation === "settings-show-instructions") ? session.settingsToken !== token : session.token !== token) ||
            operation === "recover" && token !== undefined && session.token !== token || operation === "act" && (!["home", "settings", "rename", "pin", "unpin"].includes(choice ?? "") || session.phase !== "open" || !session.items?.some(item => item.id === choice && !item.disabled)) || operation !== "act" && choice !== undefined ||
            (operation === "rename-save" || operation === "rename-cancel") && session.phase !== "editing" || (operation === "settings-close" || operation === "settings-show-instructions") && session.phase !== "settings" || operation === "rename-save" && (typeof text !== "string" || !text || text.length > 200 || text.trim() !== text || /[\u0000-\u001f\u007f]/u.test(text)) || operation !== "rename-save" && text !== undefined)
            return refused("project-menu-stale");
        busy = true;
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        const deadline = Date.now() + 6500;
        const probe = async (step, renameText) => {
            if (!same() || Date.now() >= deadline || projectMenuSession !== session)
                return null;
            const receipt = await evaluate({ nonce: randomUUID(), expectedRoute: route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS),
                sidebarProject: { id, document: session.document, operation: step, menuOnly: true, ...(renameText !== undefined ? { text: renameText } : {}) } });
            return receipt?.documentNonce === session.document ? receipt.sidebarProject ?? null : null;
        };
        // The terminal contains no project name, entered text or editor
        // state. Preserve only the exact action identity and actually verified
        // resulting route/epoch, so a lost IPC receipt never forces a replay.
        const finish = (observedRoute = route) => {
            if (!selected() || !stableDocument() || canonicalRoute(contents.getURL()) !== observedRoute)
                return uncertain("project-menu-terminal-unconfirmed");
            projectMenuTerminal = { id, originRoute: route, route: observedRoute, epoch };
            if (projectMenuSession === session)
                projectMenuSession = null;
            return { outcome: "confirmed", pending: false, menuClosed: true };
        };
        let retainedIdleMenu = false;
        const observedClosed = async () => {
            const check = await probe("verify-close");
            if (check?.status !== "confirmed")
                return false;
            retainedIdleMenu = check.retainedIdleMenu === true;
            projectMenuSession = null;
            return true;
        };
        const ownerOnly = async (reason) => {
            const observed = await probe("read-menu-owner");
            if (observed?.status !== "confirmed" || !observed.title || session.title && session.title !== observed.title || observed.items?.length !== 0)
                return null;
            session.title = observed.title;
            session.items = [];
            session.token = randomUUID();
            session.phase = "open";
            return { outcome: "confirmed", reason, menu: { token: session.token, items: [] } };
        };
        let closeReason = "project-menu-close-unconfirmed";
        const close = async () => {
            session.phase = "closing";
            if (await observedClosed())
                return true;
            const dispatched = await probe("close-menu");
            if (dispatched?.status !== "dispatched")
                return false;
            while (same() && Date.now() < deadline) {
                const check = await probe("verify-close");
                if (check?.status === "confirmed") {
                    retainedIdleMenu = check.retainedIdleMenu === true;
                    projectMenuSession = null;
                    return true;
                }
                if (check?.reason)
                    closeReason = check.reason;
                await delay(100);
            }
            return false;
        };
        try {
            // Recovery is strictly observational. It may rotate a positively
            // observed menu/editor token, retire a positively confirmed close or
            // postcondition, or report uncertainty. It never dispatches Escape,
            // Cancel, a selection, text insertion or any provider mutation.
            if (operation === "recover") {
                const pending = session.pendingChoice;
                if (pending === "pin" || pending === "unpin" || pending === "rename" && session.expectedTitle) {
                    const observed = await probe(pending === "rename" ? "verify-rename" : "verify-transfer");
                    if (observed?.status === "confirmed" && observed.title === (pending === "rename" ? session.expectedTitle : session.title)) {
                        return finish();
                    }
                    return uncertain("project-menu-action-unconfirmed");
                }
                if (pending === "home") {
                    const current = canonicalRoute(contents.getURL());
                    if (current === route && stableDocument() && (await probe("verify-close"))?.status === "confirmed") {
                        const check = await evaluate({ nonce: randomUUID(), readinessOnly: true, expiresAt: Math.min(deadline, Date.now() + WAIT_MS) });
                        if (same() && check?.navigationProof?.route === current && check.observation.sidebar?.projectPage?.id === id && check.observation.sidebar.projectPage.title === session.title) {
                            return finish();
                        }
                    }
                    return uncertain("project-menu-navigation-unconfirmed");
                }
                if (pending === "settings-close") {
                    const read = await probe("verify-settings-close");
                    return read?.status === "confirmed" && read.title === session.title ? finish() : uncertain("project-settings-close-unconfirmed");
                }
                if (["settings-opening", "settings"].includes(session.phase)) {
                    const read = await probe("read-settings");
                    if (read?.status === "confirmed" && read.settings && read.title === session.title) {
                        session.phase = "settings";
                        session.settingsToken = randomUUID();
                        delete session.token;
                        return { outcome: "confirmed", settings: { ...read.settings, token: session.settingsToken } };
                    }
                    return uncertain(read?.reason ?? "project-settings-dialog-unconfirmed");
                }
                if (["rename-opening", "editing"].includes(session.phase)) {
                    const read = await probe("read-rename");
                    if (read?.status === "confirmed" && read.title && read.title === session.title) {
                        session.phase = "editing";
                        session.editorToken = randomUUID();
                        delete session.token;
                        return { outcome: "confirmed", editor: { token: session.editorToken, label: "Project name", value: read.title, maxLength: 200 } };
                    }
                    return uncertain("project-rename-dialog-unconfirmed");
                }
                let recoveryReason = "project-menu-catalogue-unconfirmed";
                const recoveryUntil = Math.min(deadline, Date.now() + 1800);
                while (same() && Date.now() < recoveryUntil) {
                    const read = await probe("read-menu");
                    if (read?.status === "confirmed" && read.title && (!session.title || session.title === read.title) && read.items?.length === 6) {
                        session.title = read.title;
                        session.items = read.items;
                        session.token = randomUUID();
                        session.phase = "open";
                        return { outcome: "confirmed", menu: { token: session.token, items: read.items } };
                    }
                    if (read?.reason)
                        recoveryReason = read.reason;
                    if (read?.status === "refused")
                        break;
                    await delay(90);
                }
                const owned = await ownerOnly(recoveryReason);
                if (owned)
                    return owned;
                if (await observedClosed())
                    return finish();
                return uncertain("project-menu-state-unconfirmed");
            }
            if (operation === "settings-show-instructions") {
                session.phase = "settings-opening";
                delete session.settingsToken;
                const dispatch = await probe("settings-show-instructions");
                if (dispatch?.status !== "dispatched")
                    return uncertain(dispatch?.reason ?? "project-settings-disclosure-unconfirmed");
                while (same() && Date.now() < deadline) {
                    const read = await probe("read-settings");
                    if (read?.status === "confirmed" && read.settings && read.title === session.title && !read.settings.fields.some(field => field.disclosureAvailable)) {
                        session.phase = "settings";
                        session.settingsToken = randomUUID();
                        delete session.token;
                        return { outcome: "confirmed", settings: { ...read.settings, token: session.settingsToken } };
                    }
                    if (read?.status === "refused")
                        return uncertain(read.reason ?? "project-settings-disclosure-unconfirmed");
                    await delay(100);
                }
                return uncertain("project-settings-disclosure-unconfirmed");
            }
            if (operation === "settings-close") {
                session.phase = "acting";
                session.pendingChoice = "settings-close";
                delete session.settingsToken;
                const dispatch = await probe("settings-close");
                if (dispatch?.status !== "dispatched")
                    return uncertain(dispatch?.reason ?? "project-settings-close-unconfirmed");
                while (same() && Date.now() < deadline) {
                    const read = await probe("verify-settings-close");
                    if (read?.status === "confirmed" && read.title === session.title)
                        return finish();
                    await delay(90);
                }
                return uncertain("project-settings-close-unconfirmed");
            }
            if (operation === "rename-save" || operation === "rename-cancel") {
                const save = operation === "rename-save", expected = save ? text : session.title;
                session.phase = "acting";
                session.pendingChoice = "rename";
                if (expected !== undefined)
                    session.expectedTitle = expected;
                const dispatch = await probe(save ? "rename-save" : "rename-cancel", save ? text : undefined);
                if (dispatch?.status === "refused") {
                    // Refusal is not success or permission to retry a possibly
                    // edited provider draft. Explicit recovery is required.
                    session.phase = "uncertain";
                    return uncertain(dispatch.reason ?? "project-rename-unconfirmed");
                }
                while (selected() && Date.now() < deadline) {
                    if (same()) {
                        const check = await probe("verify-rename");
                        if (check?.status === "confirmed" && check.title === expected)
                            return finish();
                    }
                    else if (save && stableDocument()) {
                        const current = canonicalRoute(contents.getURL());
                        if (current && /^https:\/\/chatgpt\.com\/g\/g-p-[a-f0-9]{32}(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.test(current)) {
                            const check = await evaluate({ nonce: randomUUID(), readinessOnly: true, expiresAt: Math.min(deadline, Date.now() + WAIT_MS) });
                            if (selected() && canonicalRoute(contents.getURL()) === current && check?.observation.sidebar?.projectPage?.id === id && check.observation.sidebar.projectPage.title === expected)
                                return finish(current);
                        }
                    }
                    await delay(100);
                }
                if (projectMenuSession === session)
                    session.phase = "uncertain";
                return uncertain("project-rename-unconfirmed");
            }
            if (operation === "close") {
                if (session.phase === "acting" || session.pendingChoice || ["rename-opening", "editing", "settings-opening", "settings"].includes(session.phase))
                    return uncertain("project-menu-action-pending");
                if (await close()) {
                    const terminal = finish();
                    return terminal.outcome === "confirmed" && retainedIdleMenu ? { ...terminal, retainedIdleMenu: true } : terminal;
                }
                session.phase = "uncertain";
                return uncertain(closeReason);
            }
            if (operation === "open") {
                const first = await probe("open-menu");
                if (first?.status === "refused") {
                    projectMenuSession = null;
                    return refused(first.reason ?? "project-menu-trigger");
                }
                if (first?.status !== "dispatched" || !first.title) {
                    session.phase = "uncertain";
                    return uncertain("project-menu-trigger-unconfirmed");
                }
                session.title = first.title;
                let reason = "project-menu-catalogue-unconfirmed";
                const until = Math.min(deadline, Date.now() + 2800);
                while (same() && Date.now() < until) {
                    const read = await probe("read-menu");
                    if (read?.status === "confirmed" && read.title === first.title && read.items?.length === 6) {
                        session.items = read.items;
                        session.token = randomUUID();
                        session.phase = "open";
                        return { outcome: "confirmed", menu: { token: session.token, items: read.items } };
                    }
                    if (read?.reason)
                        reason = read.reason;
                    if (read?.status === "refused")
                        break;
                    await delay(90);
                }
                const owned = await ownerOnly(reason);
                if (owned)
                    return owned;
                if (await observedClosed())
                    return refused(reason, true);
                session.phase = "uncertain";
                return uncertain(reason);
            }
            if (choice === "settings") {
                session.phase = "settings-opening";
                const dispatch = await probe("choose-settings");
                if (dispatch?.status === "refused") {
                    if (await observedClosed())
                        return refused(dispatch.reason ?? "project-settings-unavailable", true);
                    return uncertain(dispatch.reason ?? "project-settings-unavailable");
                }
                let reason = dispatch?.status === "dispatched" ? "project-settings-dialog-unconfirmed" : "project-settings-dispatch-unconfirmed";
                const until = Math.min(deadline, Date.now() + 3900);
                while (same() && Date.now() < until) {
                    const read = await probe("read-settings");
                    if (read?.status === "confirmed" && read.settings && read.title === session.title) {
                        session.phase = "settings";
                        session.settingsToken = randomUUID();
                        delete session.token;
                        return { outcome: "confirmed", settings: { ...read.settings, token: session.settingsToken } };
                    }
                    if (read?.reason)
                        reason = read.reason;
                    if (read?.status === "refused")
                        return uncertain(reason);
                    await delay(100);
                }
                return uncertain(reason);
            }
            if (choice === "rename") {
                session.phase = "rename-opening";
                const dispatch = await probe("choose-rename");
                if (dispatch?.status === "refused") {
                    if (await observedClosed())
                        return refused(dispatch.reason ?? "project-rename-unavailable", true);
                    session.phase = "uncertain";
                    return uncertain("project-rename-unavailable");
                }
                const until = Math.min(deadline, Date.now() + 3000);
                while (same() && Date.now() < until) {
                    const read = await probe("read-rename");
                    if (read?.status === "confirmed" && read.title && read.title === session.title) {
                        session.phase = "editing";
                        session.editorToken = randomUUID();
                        delete session.token;
                        return { outcome: "confirmed", editor: { token: session.editorToken, label: "Project name", value: read.title, maxLength: 200 } };
                    }
                    if (read?.status === "refused")
                        break;
                    await delay(100);
                }
                return uncertain("project-rename-dialog-unconfirmed");
            }
            if (choice === "pin" || choice === "unpin") {
                session.phase = "acting";
                session.pendingChoice = choice;
                const dispatch = await probe(choice === "pin" ? "choose-pin" : "choose-unpin");
                if (dispatch?.status === "refused") {
                    if (await observedClosed())
                        return refused(dispatch.reason ?? "project-pin-unavailable", true);
                    session.phase = "uncertain";
                    return uncertain("project-pin-unavailable");
                }
                while (same() && Date.now() < deadline) {
                    const check = await probe("verify-transfer");
                    if (check?.status === "confirmed" && check.title === session.title)
                        return finish();
                    await delay(100);
                }
                if (projectMenuSession === session)
                    session.phase = "uncertain";
                return uncertain("project-pin-state-unconfirmed");
            }
            session.phase = "acting";
            session.pendingChoice = "home";
            const dispatch = await probe("choose-home");
            if (dispatch?.status === "refused") {
                if (await observedClosed())
                    return refused(dispatch.reason ?? "project-menu-home-unavailable", true);
                session.phase = "uncertain";
                return uncertain("project-menu-home-unconfirmed");
            }
            // A lost receipt may be the single actual provider navigation. Do
            // not issue another home click or close after this point.
            while (selected() && Date.now() < deadline) {
                const current = canonicalRoute(contents.getURL());
                if (stableDocument() && current && /^https:\/\/chatgpt\.com\/g\/g-p-[a-f0-9]{32}(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.test(current)) {
                    const closed = current !== route || (await probe("verify-close"))?.status === "confirmed";
                    if (closed) {
                        const check = await evaluate({ nonce: randomUUID(), readinessOnly: true, expiresAt: Math.min(deadline, Date.now() + WAIT_MS) });
                        if (selected() && canonicalRoute(contents.getURL()) === current && check?.navigationProof?.route === current && check.observation.sidebar?.projectPage?.id === id && check.observation.sidebar.projectPage.title === session.title) {
                            return finish(current);
                        }
                    }
                }
                await delay(100);
            }
            if (projectMenuSession === session)
                session.phase = "uncertain";
            return uncertain("project-menu-home-unconfirmed");
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
            capture = null;
            projectionRevision++;
        }
    }
    async function projectCreate(route, operation, token, text, stillSelected) {
        const refuse = (reason) => ({ outcome: "refused", reason, pending: Boolean(projectCreateSession) });
        const uncertain = (reason) => ({ outcome: "uncertain", reason, pending: Boolean(projectCreateSession) });
        const start = epoch, selected = () => alive() && stillSelected(), same = () => selected() && stableDocument() && epoch === start && canonicalRoute(contents.getURL()) === route;
        if (operation === "recover" && !projectCreateSession && projectCreateTerminal) {
            const terminal = projectCreateTerminal;
            if (!busy && selected() && stableDocument() && terminal.epoch === epoch && (route === terminal.originRoute || route === terminal.route) && canonicalRoute(contents.getURL()) === terminal.route && token === undefined && text === undefined)
                return { outcome: "confirmed", pending: false, menuClosed: true, ...(terminal.project ? { project: terminal.project } : {}) };
            return refuse("project-create-terminal-stale");
        }
        if (!same() || busy || nativeSession || projectMenuSession || attachmentAdmission || ownedAttachment)
            return refuse("project-create-unavailable");
        const previous = admitted;
        let session = projectCreateSession;
        if (operation === "open") {
            if (session || !previous || previous.route !== route || previous.token !== token || previous.projectCreateAvailable !== true || text !== undefined)
                return refuse("project-create-stale");
            projectCreateTerminal = null;
            projectMenuTerminal = null;
            session = { route, document: previous.documentNonce, epoch: start, phase: "opening", baselineIds: [] };
            projectCreateSession = session;
        }
        else if (!session || session.route !== route || session.epoch !== start || operation !== "recover" && (session.phase !== "editing" || session.token !== token) || operation === "recover" && token !== undefined ||
            operation === "save" && (typeof text !== "string" || !text || text.length > 200 || text.trim() !== text || /[\u0000-\u001f\u007f]/u.test(text)) || operation !== "save" && text !== undefined)
            return refuse("project-create-stale");
        busy = true;
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        const deadline = Date.now() + 8000;
        const probe = async (step, name) => {
            if (!same() || Date.now() >= deadline || projectCreateSession !== session)
                return null;
            const receipt = await evaluate({ nonce: randomUUID(), expectedRoute: route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS), projectCreate: { document: session.document, operation: step, ...(name !== undefined ? { text: name } : {}) } });
            return receipt?.documentNonce === session.document ? receipt.projectCreate ?? null : null;
        };
        const editor = () => { session.phase = "editing"; session.token = randomUUID(); return { outcome: "confirmed", editor: { token: session.token, label: "Project name", value: "", maxLength: 200, memory: "Default memory" } }; };
        const finish = (observedRoute = route, project) => {
            if (!selected() || !stableDocument() || canonicalRoute(contents.getURL()) !== observedRoute)
                return uncertain("project-create-terminal-unconfirmed");
            projectCreateTerminal = { originRoute: route, route: observedRoute, epoch, ...(project ? { project } : {}) };
            if (projectCreateSession === session)
                projectCreateSession = null;
            return { outcome: "confirmed", pending: false, menuClosed: true, ...(project ? { project } : {}) };
        };
        try {
            if (operation === "recover") {
                // Strictly observational: no click, Cancel, text or submit replay.
                if (session.phase === "submitting" || session.expected !== undefined)
                    return uncertain("project-create-result-unconfirmed");
                if ((await probe("verify-close"))?.status === "confirmed")
                    return finish();
                const read = await probe("read");
                if (read?.status === "confirmed" && read.baselineIds) {
                    session.baselineIds = read.baselineIds;
                    return editor();
                }
                return uncertain("project-create-draft-unconfirmed");
            }
            if (operation === "open") {
                const first = await probe("open");
                if (first?.status === "refused") {
                    projectCreateSession = null;
                    return refuse(first.reason ?? "project-create-owner");
                }
                if (first?.status !== "dispatched") {
                    session.phase = "uncertain";
                    return uncertain("project-create-open-unconfirmed");
                }
                session.baselineIds = first.baselineIds ?? [];
                const until = Math.min(deadline, Date.now() + 3000);
                while (same() && Date.now() < until) {
                    const read = await probe("read");
                    if (read?.status === "confirmed" && read.baselineIds) {
                        session.baselineIds = read.baselineIds;
                        return editor();
                    }
                    if (read?.status === "refused")
                        return uncertain(read.reason ?? "project-create-dialog");
                    await delay(90);
                }
                return uncertain("project-create-dialog-unconfirmed");
            }
            if (operation === "cancel") {
                session.phase = "cancelling";
                delete session.token;
                const dispatch = await probe("cancel");
                if (dispatch?.status !== "dispatched")
                    return uncertain(dispatch?.reason ?? "project-create-cancel-unconfirmed");
                while (same() && Date.now() < deadline) {
                    if ((await probe("verify-close"))?.status === "confirmed")
                        return finish();
                    await delay(100);
                }
                return uncertain("project-create-cancel-unconfirmed");
            }
            session.phase = "submitting";
            session.expected = text;
            delete session.token;
            const inserted = await probe("prepare-save", text);
            if (inserted?.status !== "inserted")
                return uncertain(inserted?.reason ?? "project-create-input-unconfirmed");
            let ready = false;
            const settle = Math.min(deadline, Date.now() + 2000);
            while (same() && Date.now() < settle) {
                const verified = await probe("verify-save", text);
                if (verified?.status === "confirmed") {
                    ready = true;
                    break;
                }
                if (verified?.status === "refused")
                    return uncertain(verified.reason ?? "project-create-draft-changed");
                await delay(80);
            }
            if (!ready)
                return uncertain("project-create-submit-disabled");
            const dispatch = await probe("submit", text);
            if (dispatch?.status === "refused")
                return uncertain(dispatch.reason ?? "project-create-save-unconfirmed");
            if (dispatch?.baselineIds)
                session.baselineIds = dispatch.baselineIds;
            // Only the genuine provider navigation can supply the new identity.
            // A new observed project route and exact title plus absent old ID
            // prove creation. A lost receipt is never retried.
            while (selected() && Date.now() < deadline) {
                const current = canonicalRoute(contents.getURL());
                const match = current && /^https:\/\/chatgpt\.com\/g\/(g-p-[a-f0-9]{32})(?:-[a-z0-9][a-z0-9-]{0,126})?\/project$/u.exec(current);
                if (match && current !== route && !session.baselineIds.includes("project:" + match[1]) && stableDocument()) {
                    const check = await evaluate({ nonce: randomUUID(), readinessOnly: true, expiresAt: Math.min(deadline, Date.now() + WAIT_MS) });
                    if (selected() && canonicalRoute(contents.getURL()) === current && check?.navigationProof?.route === current && check.observation.sidebar?.projectPage?.id === "project:" + match[1] && check.observation.sidebar.projectPage.title === text)
                        return finish(current, { id: "project:" + match[1], route: current });
                }
                await delay(120);
            }
            return uncertain("project-create-result-unconfirmed");
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
            capture = null;
            projectionRevision++;
        }
    }
    async function nativeMenu(kind, route, operation, token, id, stillSelected, query, attachmentTabId, allowAttachment = false) {
        const refused = (reason) => ({ outcome: "refused", reason });
        const uncertain = (reason) => ({ outcome: "uncertain", reason });
        if (!["model", "effort", "files", "account", "history"].includes(kind) || !["open", "select", "close", "query", "recover"].includes(operation) ||
            operation === "query" && (kind !== "history" || typeof query !== "string" || query.length > 160 || /[\u0000-\u001f\u007f]/u.test(query)) || !stableDocument() || !stillSelected() || canonicalRoute(contents.getURL()) !== route || busy || projectMenuSession || projectCreateSession || attachmentAdmission || ownedAttachment || attachmentTabId && (kind !== "files" || operation !== "select" || !id?.startsWith("attach:")))
            return refused("native-menu-unavailable");
        const start = epoch;
        const compatible = () => stableDocument() && stillSelected() && epoch === start && canonicalRoute(contents.getURL()) === route;
        if (nativeSession && (nativeSession.route !== route || nativeSession.epoch !== start || operation !== "open" && nativeSession.kind !== kind))
            return refused("native-menu-active");
        if (operation !== "open" && operation !== "recover" && (!nativeSession || !token || nativeSession.token !== token))
            return refused("native-menu-stale");
        if (operation === "recover" && token && nativeSession?.token !== token)
            return refused("native-menu-stale");
        if (operation === "select" && (!id || !nativeSession?.items?.some(item => item.id === id && (!item.disabled && item.kind === "choice" || Boolean(attachmentTabId && nativeSession?.allowAttachment && !item.disabled && item.id.startsWith("attach:") && item.kind === "dialog")))))
            return refused("native-menu-choice");
        const prior = nativeSession;
        projectMenuTerminal = null;
        if (prior)
            prior.token = null; // One admitted operation, no duplicate dispatch.
        busy = true;
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        modelCache = null;
        const deadline = Date.now() + 6500;
        let lastDiagnostic = "";
        const probe = async (session, step, expected, choice, search) => {
            if (!compatible() || Date.now() >= deadline)
                return null;
            const value = await evaluate({ nonce: randomUUID(), expectedRoute: route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS), nativeMenu: {
                    kind: session.kind, session: session.id, operation: step, ...(session.document ? { document: session.document } : {}), ...(expected ? { expected } : {}), ...(choice ? { id: choice } : {}), ...(search !== undefined ? { query: search } : {}), ...(session.allowAttachment ? { allowAttachment: true } : {})
                } });
            if (!compatible() || !value?.documentNonce)
                return null;
            if (session.document !== undefined && value.documentNonce !== session.document)
                return null;
            if (!session.document && step === "status")
                session.document = value.documentNonce;
            if (step !== "status" && step !== "recover-status" && value.nativeMenu?.reason && /^native-menu-[a-z0-9-]{1,80}$/u.test(value.nativeMenu.reason))
                lastDiagnostic = value.nativeMenu.reason;
            return value.nativeMenu ?? null;
        };
        const readUntil = async (session, accept, ms = 1500) => {
            const until = Math.min(deadline, Date.now() + ms);
            while (compatible() && Date.now() < until) {
                const value = await probe(session, "read");
                if (!value)
                    return null;
                if (accept(value))
                    return value;
                await delay(70);
            }
            return null;
        };
        const present = (session, value) => {
            if (value.status !== "open" || !value.fingerprint || !value.items || !value.items.length && kind !== "history")
                return refused("native-menu-content");
            session.token = randomUUID();
            session.fingerprint = value.fingerprint;
            session.items = value.items;
            if (value.destinations)
                session.destinations = value.destinations;
            else
                delete session.destinations;
            const title = kind === "model" ? "Model" : kind === "effort" ? "Thinking" : kind === "files" ? "Files and tools" : kind === "history" ? "Search chats" : "Account";
            return { outcome: "confirmed", menu: { token: session.token, title, items: value.items } };
        };
        const close = async (session) => {
            const observed = await probe(session, "read");
            if (observed?.status === "closed") {
                nativeSession = null;
                return true;
            }
            if (!observed || observed.status === "refused" || !compatible())
                return false;
            const dispatch = await probe(session, "close");
            if (dispatch?.status !== "dispatched")
                return false;
            const after = await readUntil(session, value => value.status === "closed", 1800);
            if (after?.status !== "closed")
                return false;
            nativeSession = null;
            return true;
        };
        try {
            if (!await ensureRunner(Math.min(deadline, Date.now() + WAIT_MS)) || !compatible())
                return refused("provider-changed");
            if (operation === "recover") {
                if (prior)
                    return await close(prior) ? { outcome: "confirmed" } : refused(lastDiagnostic || "native-menu-popup-owner");
                // No previous opaque admission: confirm absence read-only. Never
                // send Escape or click an unowned provider control.
                const candidate = { kind, route, id: randomUUID(), epoch: start, token: null };
                const absent = await probe(candidate, "recover-status");
                return absent?.status === "closed" ? { outcome: "confirmed" } : refused(absent?.reason ?? "native-menu-popup-owner");
            }
            if (operation === "open") {
                let session = prior;
                // Explicitly opening another app menu normally closes the old one.
                // Close only the previously owned exact provider popup; if an
                // unknown modal took over, refuse without touching it.
                if (session && session.kind !== kind) {
                    if (!await close(session))
                        return uncertain("native-menu-active");
                    session = null;
                }
                if (session) {
                    // A previously unknown result is resolved only by fresh observation,
                    // never by retrying its click. Opening again is an explicit new intent.
                    const view = await probe(session, "read");
                    if (view?.status === "open")
                        return present(session, view);
                    if (view?.status === "closed") {
                        nativeSession = null;
                        session = null;
                    }
                    else if (view?.status !== "reveal")
                        return uncertain("native-menu-unconfirmed");
                }
                if (!session) {
                    session = { kind, route, id: randomUUID(), epoch: start, token: null, ...(kind === "files" && allowAttachment ? { allowAttachment: true } : {}) };
                    nativeSession = session;
                    // Observe the actual isolated document nonce before admitting the
                    // first menu mutation. Reload at the same route is still stale.
                    const observed = await probe(session, "status");
                    if (!observed || !session.document) {
                        nativeSession = null;
                        return refused("native-menu-document");
                    }
                    const opened = await probe(session, "trigger");
                    if (opened?.status === "refused") {
                        nativeSession = null;
                        return refused(opened.reason ?? "native-menu-trigger");
                    }
                    if (opened?.status !== "dispatched")
                        return uncertain("native-menu-unconfirmed");
                    lastDiagnostic = ""; // Initial nonce observation was not an admitted menu operation.
                }
                let view = await readUntil(session, value => value.status === "open" || value.status === "reveal" || value.status === "refused");
                if (!view && kind === "files" && lastDiagnostic === "native-menu-trigger-click-required") {
                    // Positively unchanged trigger, no mounted or pending popup.
                    // This is a bounded alternate event to open a read-only menu,
                    // never a second model/tool selection or blind mutation replay.
                    const retry = await probe(session, "retry-trigger");
                    if (retry?.status === "dispatched")
                        view = await readUntil(session, value => value.status === "open" || value.status === "refused");
                }
                if (view?.status === "reveal" && (kind === "model" || kind === "effort")) {
                    const reveal = await probe(session, "reveal", view.fingerprint);
                    if (reveal?.status !== "dispatched")
                        return uncertain("native-menu-catalog");
                    view = await readUntil(session, value => value.status === "open" || value.status === "refused");
                }
                if (view?.status === "open")
                    return present(session, view);
                const diagnostic = view?.reason ?? lastDiagnostic;
                if (await close(session))
                    return refused(diagnostic || "native-menu-content");
                return uncertain(diagnostic || "native-menu-unconfirmed");
            }
            const session = prior;
            if (operation === "close")
                return await close(session) ? { outcome: "confirmed" } : uncertain("native-menu-close");
            if (operation === "query") {
                const dispatched = await probe(session, "query", session.fingerprint, undefined, query);
                if (dispatched?.status !== "dispatched")
                    return dispatched?.status === "refused" ? refused("native-history-query-stale") : uncertain("native-history-query-unconfirmed");
                // Provider search renders results asynchronously. Require positive
                // post-query result identity and never retry an uncertain input.
                const fresh = await readUntil(session, value => value.status === "open", 4500);
                if (fresh)
                    return present(session, fresh);
                const diagnostic = lastDiagnostic;
                await close(session); // Close only the exact owned search dialog.
                return uncertain(diagnostic.startsWith("native-menu-popup-") || diagnostic.startsWith("native-menu-history-") ? diagnostic : "native-history-query-unconfirmed");
            }
            const selected = session.items.find(item => item.id === id);
            // Re-read is not used to expand admission: the exact original menu,
            // label, selection state and node identity must match on dispatch.
            const destination = kind === "history" && id ? session.destinations?.[id] : undefined;
            if (kind === "history" && (!destination || destination === route || canonicalRoute(destination) !== destination))
                return refused("native-history-stale");
            let step = await probe(session, "select", session.fingerprint, id);
            if (kind === "history") {
                if (step?.status === "refused") {
                    await close(session);
                    return refused("native-history-stale");
                }
                // SPA or document navigation can invalidate the dispatch reply.
                // Exact route and fresh provider navigation proof confirm only the
                // admitted destination, not another conversation. No second click.
                const until = Math.min(deadline, Date.now() + 3500);
                while (stillSelected() && alive() && Date.now() < until) {
                    const currentRoute = canonicalRoute(contents.getURL());
                    if (currentRoute !== route && currentRoute !== destination)
                        return uncertain("native-history-route-changed");
                    if (currentRoute === destination && stableDocument()) {
                        const proof = await evaluate({ nonce: randomUUID(), readinessOnly: true, expiresAt: Math.min(until, Date.now() + WAIT_MS) });
                        if (stillSelected() && canonicalRoute(contents.getURL()) === destination && proof?.navigationProof?.route === destination) {
                            nativeSession = null;
                            return { outcome: "confirmed" };
                        }
                    }
                    await delay(80);
                }
                if (compatible())
                    await close(session);
                return uncertain("native-history-navigation-unconfirmed");
            }
            if (!step)
                return uncertain("native-menu-selection");
            if (step.status === "refused") {
                const view = await probe(session, "read");
                if (view?.status === "open") {
                    const fresh = present(session, view);
                    return fresh.menu ? { ...refused("native-menu-stale"), menu: fresh.menu } : refused("native-menu-stale");
                }
                return refused("native-menu-stale");
            }
            if (step.status === "open" && selected.selected)
                return await close(session) ? { outcome: "confirmed" } : uncertain("native-menu-close");
            if (step.status !== "dispatched")
                return uncertain("native-menu-selection");
            if (step.attachment) {
                if (!attachmentTabId || !session.document)
                    return refused("native-attachment-admission");
                const closed = await readUntil(session, value => value.status === "closed", 1500);
                if (!closed || !compatible())
                    return uncertain("native-attachment-menu-close");
                const expected = { tabId: attachmentTabId, route, documentNonce: session.document, composerIdentity: randomUUID() };
                const proof = await evaluate({ nonce: randomUUID(), expectedRoute: route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS),
                    nativeAttachment: { operation: "admit", document: expected.documentNonce, composerIdentity: expected.composerIdentity } });
                if (!compatible() || proof?.documentNonce !== expected.documentNonce || proof.nativeAttachment?.status !== "admitted" ||
                    proof.nativeAttachment.identity !== expected.composerIdentity)
                    return refused("native-attachment-admission");
                nativeSession = null;
                attachmentAdmission = { expected, epoch: start };
                return { outcome: "confirmed" };
            }
            if (step.removal) {
                const closed = await readUntil(session, value => value.status === "closed", 1500);
                if (!closed)
                    return uncertain("native-menu-close");
                const removed = await probe(session, "remove", undefined, id);
                if (removed?.status !== "dispatched") {
                    nativeSession = null;
                    return removed?.status === "refused" ? refused("native-menu-remove-stale") : uncertain("native-menu-remove-unconfirmed");
                }
                const proof = await readUntil(session, value => value.status === "closed" && value.toolAbsent === true, 1500);
                nativeSession = null;
                return proof ? { outcome: "confirmed" } : uncertain("native-menu-remove-unconfirmed");
            }
            if (step.current !== undefined && step.target !== undefined) {
                // Each step is a distinct part of one explicit slider selection. Do
                // not repeat a key if its exact +1/-1 change cannot be observed.
                const target = step.target;
                for (let i = 0; i < 12 && step.current !== undefined && step.current !== target; i++) {
                    const old = step.current, next = old + (target > old ? 1 : -1);
                    const view = await readUntil(session, value => value.status === "open" && value.current !== old, 650);
                    if (!view || view.current !== next || !view.fingerprint)
                        return uncertain("native-menu-effort-unconfirmed");
                    if (next === target)
                        return await close(session) ? { outcome: "confirmed" } : uncertain("native-menu-close");
                    step = await probe(session, "select", view.fingerprint, id);
                    if (step?.status !== "dispatched" || step.current !== next || step.target !== target)
                        return uncertain("native-menu-effort-unconfirmed");
                }
                return uncertain("native-menu-effort-unconfirmed");
            }
            const view = await readUntil(session, value => value.status === "closed" || value.status === "reveal" ||
                value.status === "open" && Boolean(value.items?.some(item => item.id === id && item.label === selected.label && item.selected)), 1400);
            const observed = Boolean(view?.status === "open" && view.items?.some(item => item.label === selected.label && item.selected));
            if (kind === "files") {
                if (view?.status === "closed") {
                    // Keep the exact session alive long enough for the composer chip
                    // to mount. Every probe is read-only and tied to the same route.
                    const verified = view.toolSelected ? view : await readUntil(session, value => value.status === "closed" && value.toolSelected === true, 900);
                    nativeSession = null;
                    return verified?.toolSelected ? { outcome: "confirmed" } : uncertain("native-menu-tool-unconfirmed");
                }
                if (observed && await close(session))
                    return { outcome: "confirmed" };
                // An unknown popup may be a genuine permission or configuration
                // request: neither acknowledge nor dismiss it through this bridge.
                return uncertain("native-menu-tool-unconfirmed");
            }
            // Provider model choice may return immediately to its effort panel.
            // Close the exact popup then verify the committed visible model owner.
            if (!await close(session))
                return uncertain("native-menu-close");
            if (observed)
                return { outcome: "confirmed" };
            if (kind === "model" && compatible()) {
                let timer;
                try {
                    const label = await Promise.race([contents.mainFrame.executeJavaScript("(" + readProviderModelLabel.toString() + ")(" + readNativeModelSelection.toString() + ")"), new Promise(resolve => { timer = setTimeout(() => resolve(null), 1000); })]);
                    if (compatible() && label === selected.label)
                        return { outcome: "confirmed" };
                }
                catch { /* Never replay uncertain model changes. */ }
                finally {
                    if (timer)
                        clearTimeout(timer);
                }
            }
            return uncertain("native-menu-selection-unconfirmed");
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
        }
    }
    const sameAttachmentAdmission = (expected, stillSelected) => Boolean(attachmentAdmission && attachmentAdmission.epoch === epoch && stableDocument() && stillSelected() && canonicalRoute(contents.getURL()) === expected.route &&
        attachmentAdmission.expected.tabId === expected.tabId && attachmentAdmission.expected.route === expected.route &&
        attachmentAdmission.expected.documentNonce === expected.documentNonce && attachmentAdmission.expected.composerIdentity === expected.composerIdentity);
    async function prepareAttachment(tabId, route, menuToken, id, stillSelected) {
        if (!tabId || tabId.length > 256 || !id.startsWith("attach:"))
            return null;
        const receipt = await nativeMenu("files", route, "select", menuToken, id, stillSelected, undefined, tabId);
        return receipt.outcome === "confirmed" && attachmentAdmission ? { ...attachmentAdmission.expected } : null;
    }
    async function checkAttachmentAdmission(expected, stillSelected) {
        if (!sameAttachmentAdmission(expected, stillSelected))
            return false;
        const proof = await evaluate({ nonce: randomUUID(), expectedRoute: expected.route, expiresAt: Date.now() + WAIT_MS,
            nativeAttachment: { operation: "check", document: expected.documentNonce, composerIdentity: expected.composerIdentity } });
        return sameAttachmentAdmission(expected, stillSelected) && proof?.documentNonce === expected.documentNonce &&
            proof.nativeAttachment?.status === "admitted" && proof.nativeAttachment.identity === expected.composerIdentity;
    }
    async function confirmAttachment(expected, files, stillSelected) {
        if (!sameAttachmentAdmission(expected, stillSelected) || files.length < 1 || files.length > 20 ||
            files.some(file => typeof file.name !== "string" || !file.name || file.name.length > 255 || /[\u0000-\u001f\u007f]/u.test(file.name) || !Number.isSafeInteger(file.size) || file.size < 0) ||
            new Set(files.map(file => file.name.normalize("NFC").toLowerCase())).size !== files.length || files.reduce((sum, file) => sum + file.size, 0) > 512 * 1024 * 1024)
            return false;
        const deadline = Date.now() + 18000, known = files.map(file => ({ name: file.name, size: file.size }));
        let identity, stable = 0;
        while (sameAttachmentAdmission(expected, stillSelected) && Date.now() < deadline) {
            const proof = await evaluate({ nonce: randomUUID(), expectedRoute: expected.route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS),
                nativeAttachment: { operation: "confirm", document: expected.documentNonce, composerIdentity: expected.composerIdentity, files: known } });
            if (!sameAttachmentAdmission(expected, stillSelected) || proof?.documentNonce !== expected.documentNonce || proof.nativeAttachment?.status === "refused")
                return false;
            const next = proof.nativeAttachment?.status === "confirmed" ? proof.nativeAttachment.identity : undefined;
            stable = next ? next === identity ? stable + 1 : 1 : 0;
            identity = next;
            if (stable >= 4 && identity) {
                // Seal only the same independently stable physical cards. A
                // fresh read must still prove the exact input/form/editor and nodes.
                const sealed = await evaluate({ nonce: randomUUID(), expectedRoute: expected.route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS),
                    nativeAttachment: { operation: "own", document: expected.documentNonce, composerIdentity: expected.composerIdentity, files: known, proofIdentity: identity } });
                if (!sameAttachmentAdmission(expected, stillSelected) || sealed?.documentNonce !== expected.documentNonce || sealed.nativeAttachment?.status !== "confirmed" || sealed.nativeAttachment.identity !== identity || !identity)
                    return false;
                ownedAttachment = { expected: { ...expected }, epoch, files: known, proofIdentity: identity };
                attachmentAdmission = null;
                admitted = null;
                cached = null;
                capture = null;
                projectionRevision++;
                return true;
            }
            await delay(180);
        }
        // Uncertain upload remains fenced. No automatic clearing or replay.
        return false;
    }
    function cancelAttachment(expected, _stillSelected) {
        // Trusted caller invokes only before dispatch (picker cancelled or
        // positively refused). Never clear an uncertain upload admission.
        // Selection may have changed while the native picker was open; a
        // trusted positive cancellation can retire only the matching internal
        // admission without touching any provider state.
        const prior = attachmentAdmission;
        if (!prior || prior.epoch !== epoch || prior.expected.tabId !== expected.tabId || prior.expected.route !== expected.route ||
            prior.expected.documentNonce !== expected.documentNonce || prior.expected.composerIdentity !== expected.composerIdentity)
            return false;
        attachmentAdmission = null;
        admitted = null;
        cached = null;
        capture = null;
        projectionRevision++;
        return true;
    }
    const ownedAttachmentMatches = (expected, stillSelected) => Boolean(ownedAttachment && ownedAttachment.epoch === epoch && stableDocument() && stillSelected() &&
        canonicalRoute(contents.getURL()) === expected.route && ownedAttachment.expected.tabId === expected.tabId && ownedAttachment.expected.route === expected.route &&
        ownedAttachment.expected.documentNonce === expected.documentNonce && ownedAttachment.expected.composerIdentity === expected.composerIdentity);
    async function removeOwnedAttachment(expected, name, stillSelected) {
        const record = ownedAttachment;
        if (!record || record.operation || busy || !ownedAttachmentMatches(expected, stillSelected) || !record.files.some(file => file.name === name))
            return { outcome: "refused", reason: "attachment-remove-unavailable" };
        const remaining = record.files.filter(file => file.name !== name), deadline = Date.now() + 10000;
        const read = (operation, files, completionIdentity) => ownedAttachmentMatches(expected, stillSelected) ?
            evaluate({ nonce: randomUUID(), expectedRoute: expected.route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS),
                nativeAttachment: { operation, document: expected.documentNonce, composerIdentity: expected.composerIdentity, files, proofIdentity: record.proofIdentity, name, ...(completionIdentity ? { completionIdentity } : {}) } }) : Promise.resolve(null);
        busy = true;
        record.operation = "remove";
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        try {
            const dispatch = await read("remove", record.files);
            if (dispatch?.nativeAttachment?.status === "refused") {
                delete record.operation;
                return { outcome: "refused", reason: "attachment-remove-stale" };
            }
            if (dispatch?.nativeAttachment?.status !== "dispatched")
                return { outcome: "uncertain", reason: "attachment-remove-unconfirmed" };
            let identity, stable = 0;
            while (ownedAttachmentMatches(expected, stillSelected) && Date.now() < deadline) {
                const current = await read("remove-proof", remaining);
                if (current?.documentNonce !== expected.documentNonce || current.nativeAttachment?.status === "refused")
                    return { outcome: "uncertain", reason: "attachment-remove-unconfirmed" };
                const next = current.nativeAttachment?.status === "confirmed" ? current.nativeAttachment.identity : undefined;
                stable = next ? identity === next ? stable + 1 : 1 : 0;
                identity = next;
                if (stable >= 4 && identity) {
                    const sealed = await read("finish-remove", remaining, identity);
                    if (!ownedAttachmentMatches(expected, stillSelected) || sealed?.nativeAttachment?.status !== "confirmed" || sealed.nativeAttachment.identity !== identity)
                        return { outcome: "uncertain", reason: "attachment-remove-unconfirmed" };
                    if (remaining.length) {
                        record.files = remaining;
                        record.proofIdentity = identity;
                        delete record.operation;
                    }
                    else
                        ownedAttachment = null;
                    return { outcome: "confirmed" };
                }
                await delay(180);
            }
            return { outcome: "uncertain", reason: "attachment-remove-unconfirmed" };
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
        }
    }
    async function sendOwnedAttachment(expected, text, stillSelected) {
        const record = ownedAttachment;
        if (!record || record.operation || busy || !ownedAttachmentMatches(expected, stillSelected) || typeof text !== "string" || !text.trim() || text.length > 12000 ||
            /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\r]/u.test(text))
            return { outcome: "refused", reason: "attachment-send-unavailable" };
        const deadline = Date.now() + 10000;
        const read = (operation) => ownedAttachmentMatches(expected, stillSelected) ?
            evaluate({ nonce: randomUUID(), expectedRoute: expected.route, expiresAt: Math.min(deadline, Date.now() + WAIT_MS),
                nativeAttachment: { operation, document: expected.documentNonce, composerIdentity: expected.composerIdentity, files: record.files, proofIdentity: record.proofIdentity, text } }) : Promise.resolve(null);
        busy = true;
        record.operation = "send";
        projectionRevision++;
        admitted = null;
        cached = null;
        capture = null;
        try {
            const inserted = await read("insert");
            if (inserted?.nativeAttachment?.status === "refused") {
                delete record.operation;
                return { outcome: "refused", reason: "attachment-send-stale" };
            }
            if (inserted?.nativeAttachment?.status !== "inserted")
                return { outcome: "uncertain", reason: "attachment-insertion-unconfirmed" };
            const previous = inserted.nativeAttachment.userIdentity;
            if (previous !== null && typeof previous !== "string")
                return { outcome: "uncertain", reason: "attachment-insertion-unconfirmed" };
            let clicked = false;
            const clickDeadline = Math.min(deadline, Date.now() + 3500);
            while (ownedAttachmentMatches(expected, stillSelected) && Date.now() < clickDeadline) {
                const dispatch = await read("click");
                if (dispatch?.nativeAttachment?.status === "dispatched" && dispatch.nativeAttachment.userIdentity === previous && dispatch.nativeAttachment.identity === record.proofIdentity) {
                    clicked = true;
                    break;
                }
                if (dispatch?.nativeAttachment?.status !== "waiting")
                    return { outcome: "uncertain", reason: "attachment-send-unconfirmed" };
                await delay(60);
            }
            if (!clicked)
                return { outcome: "uncertain", reason: "attachment-send-unconfirmed" };
            // Exact visible user card identity and exact text are required after
            // dispatch. A provider that only exposes an anonymous image count can
            // never establish named attachment delivery, even if it did send.
            while (alive() && stillSelected() && Date.now() < deadline) {
                const current = canonicalRoute(contents.getURL());
                const routeOk = expected.route === "https://chatgpt.com/" ? Boolean(current && /^https:\/\/chatgpt\.com\/c\//u.test(current)) : current === expected.route;
                if (current !== expected.route && !routeOk)
                    return { outcome: "uncertain", reason: "attachment-send-route-changed" };
                const observed = await evaluate({ nonce: randomUUID(), attachmentDelivery: { files: record.files, text }, expiresAt: Math.min(deadline, Date.now() + WAIT_MS) });
                const next = observed?.observation;
                if (routeOk && next && next.route === current && next.lastUser && next.lastUser !== previous &&
                    (previous === null || next.lastUser.startsWith("turn:") === previous.startsWith("turn:")) &&
                    observed?.attachmentDeliveredUser === next.lastUser && observed.draft === false) {
                    ownedAttachment = null;
                    return { outcome: "confirmed" };
                }
                await delay(80);
            }
            return { outcome: "uncertain", reason: "attachment-send-unconfirmed" };
        }
        finally {
            busy = false;
            admitted = null;
            cached = null;
            capture = null;
            projectionRevision++;
        }
    }
    function dispose() {
        if (disposed)
            return;
        disposed = true;
        invalidate();
        resetRunner();
        contents.removeListener("did-start-navigation", onNavigation);
        contents.removeListener("render-process-gone", onGone);
    }
    return { snapshot, openHistoryCatalogue, readHistoryCatalogue, act, nativeMenu, sidebarProject, sidebarProjectMenu, admitProjectSettingsHost, projectCreate, sidebarLoadMore, hasProjectCreate: () => Boolean(projectCreateSession), observeProjectCreate: () => projectCreateSession ? { route: projectCreateSession.route, pending: projectCreateSession.phase !== "editing" } : null, observeProjectCreateTerminal: () => projectCreateTerminal ? { route: projectCreateTerminal.route, originRoute: projectCreateTerminal.originRoute } : null, retireProjectCreateTerminal: () => { projectCreateTerminal = null; }, hasProjectMenu: () => Boolean(projectMenuSession), observeProjectMenu: () => projectMenuSession ? { route: projectMenuSession.route, id: projectMenuSession.id, pending: projectMenuSession.phase !== "open", title: projectMenuSession.title } : null, observeProjectMenuTerminal: () => projectMenuTerminal ? { id: projectMenuTerminal.id, originRoute: projectMenuTerminal.originRoute, route: projectMenuTerminal.route } : null, retireProjectMenuTerminal: () => { projectMenuTerminal = null; }, hasNativeMenu: () => Boolean(nativeSession || projectMenuSession || projectCreateSession), hasActiveNativeMenu: () => Boolean(nativeSession || projectMenuSession || projectCreateSession), prepareAttachment, checkAttachmentAdmission, confirmAttachment, cancelAttachment, removeOwnedAttachment, sendOwnedAttachment, dispose };
}
