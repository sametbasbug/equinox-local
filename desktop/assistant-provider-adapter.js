import { randomUUID } from "node:crypto";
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
            /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/[A-Za-z0-9_-]{8,160}\/?$/u.test(url.pathname) ? url.origin + url.pathname.replace(/\/$/u, "") : null;
    }
    catch {
        return null;
    }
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
    const idOf = (value) => {
        const id = value?.trim() ?? "";
        return /^[A-Za-z0-9_:-]{1,200}$/u.test(id) ? id : null;
    };
    const visible = (node) => {
        if (!node.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        const rect = node.getBoundingClientRect(), style = getComputedStyle(node);
        if (style.display === "contents" && style.visibility === "visible") {
            return Array.from(node.children).some(child => { const bounds = child.getBoundingClientRect(); return bounds.width > 0 && bounds.height > 0 && getComputedStyle(child).visibility === "visible"; });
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
    const stopLabel = /^(?:Stop|Durdur|Stop generating|Stop streaming|Yanıtı durdur|Oluşturmayı durdur)$/iu;
    const sendSelector = 'button[data-testid="send-button"][type="submit"],button#composer-submit-button[type="submit"]:not([data-testid="stop-button"])';
    const sendLabel = /^(?:Send|Send prompt|Send message|Gönder|İlet|Mesajı gönder)$/iu;
    const voiceLabel = /^(?:Voice mode|Start voice mode|Start voice|Use voice mode|Sesli mod|Sesli modu başlat|Sesli sohbeti başlat)$/iu;
    const attachmentSelector = 'span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"],[data-testid*="attachment-chip"],[class*="resource-card"]';
    const unsupportedContent = 'a[href],img,video,audio,iframe,canvas,math,details,input,[role="img"],[contenteditable="true"]';
    const unsupportedTurn = '[data-spacing="activity"],[class~="group/activity-header"],[data-mcp-app-portal-target],.eq-run-host,[data-equinox-run-loading],[data-testid*="attachment"],[class*="resource-card"],button[aria-haspopup="dialog"] > img';
    // Typed semantic blocks only. Every visible character in a rendered
    // Markdown body must agree with this bounded projection. A new interactive
    // widget, rich media or ambiguous shape stays in the genuine provider UI.
    const projectBlocks = (root) => {
        if (root.querySelector(unsupportedContent) || root.matches(unsupportedContent))
            return null;
        let visited = 0, failed = false, total = 0;
        const blocks = [];
        const evidence = [];
        const inlineTags = new Set(["SPAN", "STRONG", "B", "EM", "I", "CODE", "KBD", "DEL", "S", "SUB", "SUP", "MARK", "BR"]);
        const copyButton = (element) => element.tagName === "BUTTON" &&
            /^(?:Copy code|Kodu kopyala|Copy|Kopyala)$/iu.test(label(element)) && Boolean(element.closest('pre,[data-code-block="true"]'));
        const within = (depth) => { if (++visited > 2000 || depth > 24) {
            failed = true;
            return false;
        } return true; };
        const inline = (node, depth, literal = false) => {
            if (!within(depth))
                return "";
            if (node.nodeType === Node.TEXT_NODE)
                return node.nodeValue || "";
            if (!(node instanceof Element))
                return "";
            if (literal) {
                if (node.closest('[hidden],[aria-hidden="true"],.sr-only') || getComputedStyle(node).visibility !== "visible" || getComputedStyle(node).display === "none")
                    return "";
            }
            else if (!visible(node))
                return "";
            if (node.tagName === "BR")
                return "\n";
            if (!inlineTags.has(node.tagName) && node.tagName !== "P" && !(literal && node.tagName === "DIV")) {
                failed = true;
                return "";
            }
            if (node.getAttribute("role") || node.hasAttribute("tabindex") || node.hasAttribute("aria-haspopup")) {
                failed = true;
                return "";
            }
            return Array.from(node.childNodes).map(child => inline(child, depth + 1, literal)).join("");
        };
        const add = (block, observed) => {
            const size = block.text?.length ?? block.items?.reduce((n, item) => n + item.length, 0) ?? block.rows?.reduce((n, row) => n + row.reduce((m, cell) => m + cell.length, 0), 0) ?? 0;
            total += size;
            if (total > 12000 || blocks.length >= 160) {
                failed = true;
                return;
            }
            if (size > 0) {
                blocks.push(block);
                evidence.push(observed ?? block.text ?? block.items?.join("\n") ?? block.rows?.map(row => row.join("\t")).join("\n") ?? "");
            }
        };
        // Normalize only layout-generated whitespace for completeness proof.
        // Code itself retains exact text content in its typed block.
        const norm = (value) => value.replace(/\s+/gu, "");
        const walk = (container, depth) => {
            if (!within(depth))
                return;
            let pending = "";
            const flush = () => { if (pending.trim())
                add({ kind: "paragraph", text: pending.trim() }); pending = ""; };
            for (const node of container.childNodes) {
                if (failed || !within(depth))
                    return;
                if (node.nodeType === Node.TEXT_NODE) {
                    pending += node.nodeValue || "";
                    continue;
                }
                if (!(node instanceof Element) || !visible(node))
                    continue;
                const tag = node.tagName;
                if (node.getAttribute("role") || node.hasAttribute("tabindex") || node.hasAttribute("aria-haspopup")) {
                    // The existing provider code block may carry a benign copy button,
                    // which stays available in provider; no other controls are skipped.
                    if (!copyButton(node)) {
                        failed = true;
                        return;
                    }
                    continue;
                }
                if (inlineTags.has(tag)) {
                    pending += inline(node, depth + 1);
                    continue;
                }
                flush();
                if (tag === "P" || /^H[1-6]$/u.test(tag)) {
                    const text = Array.from(node.childNodes).map(child => inline(child, depth + 1)).join("").trim();
                    add(tag === "P" ? { kind: "paragraph", text } : { kind: "heading", level: Number(tag.slice(1)), text });
                }
                else if (tag === "PRE" || node.matches('[data-code-block="true"]')) {
                    const pre = tag === "PRE" ? [node] : shown(node, "pre");
                    const code = pre.length === 1 ? shown(pre[0], "code") : [];
                    if (code.length !== 1) {
                        failed = true;
                        return;
                    }
                    const selected = code[0];
                    const text = selected.textContent || "";
                    const projected = Array.from(selected.childNodes).map(child => inline(child, depth + 1, true)).join("");
                    if (text !== projected) {
                        failed = true;
                        return;
                    }
                    const other = shown(node, "button").filter(button => !copyButton(button));
                    if (other.length || shown(node, "svg").some(svg => !svg.closest("button") && !svg.closest("[aria-hidden=true]"))) {
                        failed = true;
                        return;
                    }
                    const lang = (selected.getAttribute("data-language") || pre[0].getAttribute("data-language") ||
                        Array.from(selected.classList).find(name => /^language-[a-z0-9+#._-]{1,40}$/iu.test(name))?.slice(9) || "").trim();
                    // Recognize a language label only from the provider's rendered code
                    // metadata and require all other visible text to be the actual code
                    // or the exact ordinary Copy code control. No arbitrary toolbar.
                    const outsideText = (element) => {
                        if (element === selected || copyButton(element))
                            return "";
                        if (element !== node && (!["DIV", "SPAN", "PRE"].includes(element.tagName) || element.hasAttribute("aria-haspopup") || element.hasAttribute("role")))
                            return null;
                        let value = "";
                        for (const child of element.childNodes) {
                            if (child.nodeType === Node.TEXT_NODE)
                                value += child.nodeValue || "";
                            else if (child instanceof Element && visible(child)) {
                                const part = outsideText(child);
                                if (part === null)
                                    return null;
                                value += part;
                            }
                        }
                        return value;
                    };
                    const toolbar = outsideText(node);
                    if (toolbar === null || (norm(toolbar) && (!lang || norm(toolbar).toLowerCase() !== norm(lang).toLowerCase()))) {
                        failed = true;
                        return;
                    }
                    const visibleCopy = shown(node, "button").filter(copyButton).map(button => textOf(button)).join("");
                    const observed = textOf(node);
                    const candidates = [norm(toolbar + visibleCopy + text), norm(toolbar + text + visibleCopy), norm(visibleCopy + toolbar + text)];
                    if (!candidates.includes(norm(observed))) {
                        failed = true;
                        return;
                    }
                    add({ kind: "code", text }, observed);
                }
                else if (tag === "BLOCKQUOTE") {
                    const text = Array.from(node.childNodes).map(child => inline(child, depth + 1)).join("").trim();
                    add({ kind: "quote", text });
                }
                else if (tag === "UL" || tag === "OL") {
                    const children = Array.from(node.children).filter(visible);
                    if (!children.length || children.length > 80 || children.some(child => child.tagName !== "LI") ||
                        (tag === "OL" && node.start !== 1) || node.hasAttribute("reversed")) {
                        failed = true;
                        return;
                    }
                    const items = children.map(child => Array.from(child.childNodes).map(part => inline(part, depth + 1)).join("").trim());
                    if (items.some(item => !item))
                        failed = true;
                    add({ kind: "list", ordered: tag === "OL", items });
                }
                else if (tag === "TABLE") {
                    const rows = shown(node, "tr");
                    if (!rows.length || rows.length > 80 || node.querySelector("caption,colgroup,table")) {
                        failed = true;
                        return;
                    }
                    const matrix = rows.map(row => Array.from(row.children).filter(visible).map(cell => {
                        if ((cell.tagName !== "TD" && cell.tagName !== "TH") || cell.colSpan !== 1 || cell.rowSpan !== 1)
                            failed = true;
                        return Array.from(cell.childNodes).map(child => inline(child, depth + 1)).join("").trim();
                    }));
                    const width = matrix[0]?.length ?? 0;
                    if (!width || width > 12 || matrix.some(row => row.length !== width)) {
                        failed = true;
                        return;
                    }
                    add({ kind: "table", rows: matrix });
                }
                else if (tag === "DIV" || tag === "SECTION" || tag === "ARTICLE") {
                    walk(node, depth + 1);
                }
                else {
                    failed = true;
                    return;
                }
            }
            flush();
        };
        walk(root, 0);
        const projected = evidence.join("\n");
        if (failed || norm(projected) !== norm(textOf(root)))
            return null;
        return blocks;
    };
    const originRoute = routeOf(location.href);
    if (location.origin !== "https://chatgpt.com" || !originRoute)
        return { observation: base("provider", "provider-route") };
    // A nonce lives only in the isolated document. Reload replaces the world,
    // even when the visible URL and message identities are unchanged.
    const world = window;
    if (!world.__equinoxAssistantAdapterDocument)
        world.__equinoxAssistantAdapterDocument = input.nonce;
    const docNonce = world.__equinoxAssistantAdapterDocument;
    function inspect() {
        const route = routeOf(location.href);
        const result = { observation: base("loading", "provider-loading", route), composer: null, send: null,
            stop: null, links: new Map(), attachment: false, draft: false, activeInteractive: false, latestText: null };
        const fallback = (reason) => { result.observation = base("provider", reason, route); return result; };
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
        result.draft = Boolean((composer.textContent || "").trim() || exactText(composer).trim() || composer.querySelector('img,[contenteditable="false"]'));
        const blockers = shown(document, '[role="dialog"],[role="alertdialog"],[role="menu"],[data-homepage-takeover],[data-composer-expanded]');
        if (blockers.length || shown(document, '[contenteditable="true"],textarea').some(element => element !== composer && !composer.contains(element) && !form.contains(element)))
            return fallback("provider-controls");
        const sidebar = document.querySelector('#app-shell-sidebar');
        if (!sidebar || !sidebar.querySelector('[data-sidebar-navigation-root],.sidebar-navigation'))
            return fallback("workspace-unavailable");
        const buttons = shown(form, "button");
        const stops = buttons.filter(b => b.matches('button[data-testid="stop-button"],button[data-testid="stop-generating-button"]') || stopLabel.test(label(b)) ||
            (() => {
                if (!b.matches('[data-composer-body] button.bg-composer-primary'))
                    return false;
                const path = b.querySelector('svg[viewBox="0 0 20 20"] path');
                if (!path)
                    return false;
                try {
                    const r = path.getBBox();
                    return r.x >= 4 && r.x <= 5.5 && r.y >= 4 && r.y <= 5.5 && r.width >= 10 && r.width <= 12 && r.height >= 10 && r.height <= 12 && Math.abs(r.width - r.height) <= 1;
                }
                catch {
                    return false;
                }
            })());
        if (stops.length > 1)
            return fallback("generation-ambiguous");
        const working = stops.length === 1;
        result.stop = working && enabled(stops[0]) ? stops[0] : null;
        const sends = buttons.filter(b => !stops.includes(b) && (b.matches(sendSelector) || (b.matches('[data-composer-body] button.bg-composer-primary[type="submit"]') && sendLabel.test(label(b)))));
        if (sends.length === 1)
            result.send = sends[0];
        if (sends.length > 1)
            return fallback("send-ambiguous");
        const messages = [];
        const seen = new Set();
        let remaining = 96000, complex = false, ambiguous = false, bounded = false, lastUser = null, lastTurn = null;
        const push = (role, id, unit, content) => {
            if (!id || !content || seen.has(id + ":" + role)) {
                ambiguous = true;
                return;
            }
            const messageId = id + ":" + role;
            seen.add(messageId);
            const hasProviderOnly = Boolean(unit.querySelector(unsupportedTurn) || shown(unit, 'a[href],img,video,audio,iframe,canvas,math,[role="img"]').some(node => !content.contains(node) && node !== content));
            const blocks = hasProviderOnly ? null : projectBlocks(content);
            const isComplex = blocks === null;
            // Do not extract public activity tool/analysis wrappers or HTML;
            // only an exact visible answer/user text body has a text projection.
            const raw = isComplex ? "" : exactText(content);
            const truncated = raw.length > 12000 || raw.length > remaining;
            const text = raw.slice(0, Math.min(12000, Math.max(0, remaining)));
            remaining -= text.length;
            if (!text.trim() && !isComplex && role === "user") {
                ambiguous = true;
                return;
            }
            if (!text.trim() && !isComplex && role === "assistant" && !working) {
                ambiguous = true;
                return;
            }
            complex ||= isComplex || truncated;
            bounded ||= truncated;
            messages.push({ id: messageId, role, text, complex: isComplex || truncated, ...(blocks && !truncated && role === "assistant" ? { blocks } : {}) });
            if (role === "user") {
                lastUser = messageId;
                result.latestText = isComplex || truncated ? null : raw;
            }
        };
        const modern = shown(document, '[data-turn-key]');
        if (modern.length) {
            if (modern.length > 40)
                return fallback("history-bounded");
            const first = modern[0], scroller = first.closest('.thread-scroll-container');
            for (let node = first.parentElement, depth = 0; node && node !== scroller && depth < 8; node = node.parentElement, depth++) {
                const offset = Number.parseFloat(node.style.marginTop || "0");
                if (Number.isFinite(offset) && offset > 64 && scroller?.contains(node))
                    return fallback("history-virtualized");
            }
            const turns = new Set();
            for (const [index, turn] of modern.entries()) {
                const turnKey = idOf(turn.getAttribute("data-turn-key"));
                if (!turnKey || turns.has(turnKey) || turn.parentElement?.closest('[data-turn-key]'))
                    return fallback("turn-ambiguous");
                turns.add(turnKey);
                lastTurn = turnKey;
                const user = shown(turn, '[data-chatgpt-search-unit-key$=":user"]');
                const assistant = shown(turn, '[data-chatgpt-search-unit-key$=":assistant"]');
                if (user.length !== 1 || assistant.length > 1 || (!working && assistant.length !== 1) ||
                    (index !== modern.length - 1 && assistant.length !== 1))
                    return fallback("turn-unavailable");
                const userUnit = user[0];
                const userBodies = shown(userUnit, '.bg-user-message.text-user-message,[data-user-message-bubble]');
                const selection = shown(userUnit, '[data-chatgpt-selection-message-id]');
                const userBody = userBodies.length === 1 ? userBodies[0] : userBodies.length === 0 && selection.length === 1 ? selection[0] : null;
                // A grouped unit may list multiple provider IDs; never guess its
                // first element. The verified parent turn is a scoped identity.
                const userId = idOf(userUnit.getAttribute("data-chatgpt-search-message-ids")) ?? turnKey;
                push("user", userId, userUnit, userBody);
                if (assistant.length) {
                    const unit = assistant[0];
                    const candidates = shown(unit, '[data-markdown-text-style="assistant-message"],.markdown,[data-response-body] [class*="MarkdownRoot"]');
                    const bodies = candidates.filter(body => !candidates.some(other => other !== body && other.contains(body)));
                    const assistantId = idOf(unit.getAttribute("data-chatgpt-search-message-ids")) ?? turnKey;
                    if (bodies.length === 1)
                        push("assistant", assistantId, unit, bodies[0]);
                    else if (unit.querySelector(unsupportedTurn) || shown(unit, 'img,video,audio,iframe,canvas,table').length) {
                        complex = true;
                        messages.push({ id: assistantId + ":assistant", role: "assistant", text: "", complex: true });
                    }
                    else if (!working || index !== modern.length - 1)
                        ambiguous = true;
                }
            }
        }
        else {
            // The previous provider rendering identifies every actual message.
            // A route without semantic message bodies is loading/unavailable,
            // never proof of an empty transcript.
            const legacy = shown(document, '[data-message-author-role="user"][data-message-id],[data-message-author-role="assistant"][data-message-id]');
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
                const outer = bodies.filter(body => !bodies.some(other => other !== body && other.contains(body)));
                push(role, id, unit, outer.length === 1 ? outer[0] : null);
                if (role === "user")
                    lastTurn = id;
            }
        }
        const home = route === "https://chatgpt.com/";
        if (bounded)
            return fallback("history-bounded");
        if (ambiguous || (!home && !lastUser) || (home && (messages.length || modern.length)) ||
            messages.some((m, i) => m.role !== (i % 2 === 0 ? "user" : "assistant")))
            return fallback("history-unavailable");
        // A verified idle conversation must have its latest response mounted.
        if (!home && !working && messages.at(-1)?.role !== "assistant")
            return fallback("response-unavailable");
        const conversations = [];
        const duplicates = new Set();
        // Deliberately only rendered genuine conversation links, not a complete
        // account history. Sidebar search, projects and pagination stay genuine.
        for (const link of shown(sidebar, 'a[href]')) {
            const target = routeOf(link.href);
            if (!target || target === "https://chatgpt.com/" || link.target && link.target !== "_self" || link.hasAttribute("download"))
                continue;
            const id = new URL(target).pathname;
            if (result.links.has(id)) {
                duplicates.add(id);
                continue;
            }
            const title = (textOf(link).trim() || link.getAttribute("aria-label") || "").slice(0, 200);
            if (!title)
                continue;
            result.links.set(id, link);
            conversations.push({ id, title, active: target === route });
            if (conversations.length >= 100)
                break;
        }
        for (const duplicate of duplicates)
            result.links.delete(duplicate);
        const availableConversations = conversations.filter(c => result.links.has(c.id));
        const identity = JSON.stringify([docNonce, route, lastTurn, lastUser, messages.at(-1)?.id ?? null, working]);
        const dirty = result.draft || result.attachment;
        const lastUnits = messages.slice(messages.findLastIndex(message => message.role === "user"));
        const activeComplex = working && lastUnits.some(message => message.complex);
        const currentTurn = modern.at(-1) ?? shown(document, '[data-message-author-role="assistant"][data-message-id]').at(-1);
        // Unknown genuine controls within the latest turn may still await human
        // consent even when no Stop button is shown. Old observed rich messages
        // are only placeholders; they do not prevent a new native conversation.
        const unresolved = Boolean(currentTurn && (shown(currentTurn, 'iframe,input:not([type="hidden"]),select,textarea,[role="dialog"],[role="alertdialog"],[data-testid*="approval"]')
            .some(node => !node.closest(".eq-run-host")) ||
            shown(currentTurn, 'button').some(button => /^(?:Approve|Allow|Deny|Reject|Confirm|Authorize|Onayla|İzin ver|Reddet|Yetkilendir)$/iu.test(label(button)))));
        const activeInteractive = activeComplex || unresolved;
        result.activeInteractive = activeInteractive;
        const status = dirty || activeInteractive ? "provider" : "ready";
        result.observation = { status, route, identity, lastUser, title: (document.title || "ChatGPT").trim().slice(0, 200), working,
            canSend: status === "ready" && !working && Boolean(result.send || buttons.filter(button => button.matches('[data-composer-body] button.bg-composer-primary') && voiceLabel.test(label(button))).length === 1), canStop: status === "ready" && Boolean(result.stop) && Boolean(lastUser),
            messages, conversations: availableConversations, ...(dirty ? { reason: "provider-draft" } : activeInteractive ? { reason: "active-interactive" } : complex ? { reason: "rich-content" } : {}) };
        return result;
    }
    const project = (state) => ({ observation: state.observation, latestText: state.latestText, draft: state.draft || state.attachment });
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
        if (before.reason !== "provider-draft" || !initial.composer || initial.attachment || initial.activeInteractive ||
            !initial.draft || exactText(initial.composer) !== action.text ||
            document.activeElement !== initial.composer)
            return receipt("uncertain", "provider-draft-changed");
        if (!initial.send || !enabled(initial.send) || !visible(initial.send))
            return stage("waiting");
        if (Date.now() >= input.expiresAt || routeOf(location.href) !== before.route)
            return receipt("uncertain", "operation-expired");
        initial.send.click(); // Exactly one dispatch. Never retry an ambiguous click.
        return stage("clicked");
    }
    if (before.status !== "ready")
        return receipt("refused", "provider-changed");
    if (action.kind === "open") {
        if (before.working || initial.draft || initial.attachment)
            return receipt("refused", "provider-busy");
        const link = initial.links.get(action.id);
        if (!link || !visible(link) || routeOf(link.href) !== "https://chatgpt.com" + action.id)
            return receipt("refused", "conversation-unavailable");
        if (before.route === routeOf(link.href))
            return receipt("confirmed");
        if (Date.now() >= input.expiresAt || routeOf(location.href) !== before.route)
            return receipt("refused", "operation-expired");
        link.click();
        return stage("clicked");
    }
    if (action.kind === "stop") {
        if (!before.canStop || !initial.stop || !before.lastUser || !enabled(initial.stop))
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
    let accepted = false;
    try {
        accepted = document.execCommand("insertText", false, action.text);
    }
    catch {
        return receipt("uncertain", "insertion-unconfirmed");
    }
    if (!accepted || exactText(composer) !== action.text)
        return receipt("uncertain", "insertion-unconfirmed");
    return stage("inserted");
}
export function createAssistantProviderAdapter(contents) {
    let disposed = false, busy = false, epoch = 0;
    let admitted = null;
    const invalidate = () => { epoch++; admitted = null; };
    const onNavigation = (details) => { if (details.isMainFrame)
        invalidate(); };
    const onGone = () => invalidate();
    contents.on("did-start-navigation", onNavigation);
    contents.on("render-process-gone", onGone);
    const alive = () => !disposed && !contents.isDestroyed();
    async function evaluate(input) {
        if (!alive() || !canonicalRoute(contents.getURL()))
            return null;
        // Hard bound the main promise, not the renderer transaction. A rejected
        // or timed-out *mutation* is ambiguous and is never automatically replayed.
        let timeout;
        try {
            const remaining = input.expiresAt === undefined ? WAIT_MS : Math.min(WAIT_MS, input.expiresAt - Date.now());
            if (remaining <= 0)
                return null;
            const deadline = new Promise(resolve => { timeout = setTimeout(() => resolve(null), remaining); });
            const result = await Promise.race([
                contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: "(" + providerOperation.toString() + ")(" + JSON.stringify(input) + ")" }]), deadline
            ]);
            return result && result.observation && typeof result.observation.status === "string" ? result : null;
        }
        catch {
            return null;
        }
        finally {
            if (timeout)
                clearTimeout(timeout);
        }
    }
    async function snapshot() {
        if (!alive())
            return unavailable("loading", "provider-unavailable");
        if (busy)
            return unavailable("loading", "operation-in-progress");
        if (!canonicalRoute(contents.getURL())) {
            admitted = null;
            return unavailable("provider", "provider-route");
        }
        const observedEpoch = epoch;
        const raw = await evaluate({ nonce: randomUUID() });
        if (!alive() || observedEpoch !== epoch || busy)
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
        const ready = projection.status === "ready" && identity && projection.route;
        const token = ready ? (admitted?.identity === identity ? admitted.token : randomUUID()) : null;
        const value = { ...projection, token };
        admitted = ready && token ? { token, identity, route: projection.route, lastUser, canSend: value.canSend, canStop: value.canStop, conversationIds: new Set(value.conversations.map(c => c.id)) } : null;
        return value;
    }
    async function act(action, stillSelected = () => true) {
        const compatible = () => alive() && stillSelected();
        if (!compatible() || busy || !action || typeof action !== "object" || !admitted || action.token !== admitted.token)
            return { outcome: "refused", reason: "stale-or-busy" };
        const previous = admitted;
        let request;
        if (action.kind === "send" && typeof action.text === "string" && action.text.length <= 12000 && action.text.trim() &&
            !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\r]/u.test(action.text) && previous.canSend)
            request = { kind: "send", text: action.text };
        else if (action.kind === "stop" && previous.canStop)
            request = { kind: "stop" };
        else if (action.kind === "open" && typeof action.id === "string" && previous.conversationIds.has(action.id))
            request = { kind: "open", id: action.id };
        else
            return { outcome: "refused", reason: "action-unavailable" };
        if (canonicalRoute(contents.getURL()) !== previous.route) {
            invalidate();
            return { outcome: "refused", reason: "provider-changed" };
        }
        const start = epoch;
        busy = true;
        admitted = null;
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
                    return { outcome: "uncertain", reason: "provider-operation-unconfirmed" };
            }
            const deadline = Date.now() + 5000;
            while (alive() && Date.now() < deadline) {
                const check = await evaluate({ nonce: randomUUID() });
                const next = check?.observation;
                if (next) {
                    if (request.kind === "open") {
                        if (next.route === "https://chatgpt.com" + request.id && next.identity)
                            return { outcome: "confirmed" };
                    }
                    else if (request.kind === "stop") {
                        if (next.route !== previous.route || next.lastUser !== previous.lastUser)
                            return { outcome: "uncertain", reason: "provider-changed" };
                        if (!next.working && (next.status === "ready" || next.reason === "active-interactive"))
                            return { outcome: "confirmed" };
                    }
                    else {
                        const expectedRoute = previous.route === "https://chatgpt.com/" ? Boolean(next.route && /^https:\/\/chatgpt\.com\/c\//u.test(next.route)) : next.route === previous.route;
                        if (!expectedRoute && next.route !== previous.route)
                            return { outcome: "uncertain", reason: "provider-changed" };
                        if (expectedRoute && Boolean(next.lastUser) && next.lastUser !== previous.lastUser && check.latestText === request.text && check.draft === false)
                            return { outcome: "confirmed" };
                    }
                }
                await delay(80);
            }
            return { outcome: "uncertain", reason: request.kind === "send" ? "send-unconfirmed" : request.kind === "stop" ? "stop-unconfirmed" : "navigation-unconfirmed" };
        }
        finally {
            busy = false;
            admitted = null;
        }
    }
    function dispose() {
        if (disposed)
            return;
        disposed = true;
        invalidate();
        contents.removeListener("did-start-navigation", onNavigation);
        contents.removeListener("render-process-gone", onGone);
    }
    return { snapshot, act, dispose };
}
