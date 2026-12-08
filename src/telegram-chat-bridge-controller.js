const REQUIRED_CHAT_BRIDGE_VERSION = 9;
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
function chatBridgeVersion(contextSnapshot) {
    return Number(contextSnapshot?.extension?.capabilityVersions?.chatBridge) || 0;
}
export function chatGptConversationIdFromUrl(value) {
    try {
        const url = new URL(String(value || ""));
        if (url.protocol !== "https:" || !["chatgpt.com", "www.chatgpt.com"].includes(url.hostname)
            || url.username || url.password || url.port || url.search || url.hash)
            return null;
        const match = url.pathname.match(/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/([A-Za-z0-9-]{8,160})\/?$/u);
        const conversationId = match?.[1] || null;
        return conversationId && /^[A-Za-z0-9-]{8,160}$/u.test(conversationId) ? conversationId : null;
    }
    catch {
        return null;
    }
}
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function taskChatNotStarted(message, retainedCandidateTabId) {
    const error = new Error(message);
    error.code = "CHAT_BRIDGE_CREATE_NOT_STARTED";
    if (retainedCandidateTabId !== undefined)
        error.candidateTabId = retainedCandidateTabId;
    return error;
}
function validateBinding(binding) {
    if (!binding || typeof binding !== "object")
        throw new Error("Telegram Chat Bridge is not bound to a ChatGPT conversation.");
    const candidate = binding;
    if (!['agent', 'user'].includes(candidate.browserContext))
        throw new Error("Telegram Chat Bridge browser context is invalid.");
    if (typeof candidate.browserInstanceId !== "string" || candidate.browserInstanceId.length < 8 || candidate.browserInstanceId.length > 200)
        throw new Error("Telegram Chat Bridge browser instance is invalid.");
    if (!Number.isInteger(candidate.tabId) || candidate.tabId < 1)
        throw new Error("Telegram Chat Bridge tab is invalid.");
    if (typeof candidate.conversationId !== "string" || !/^[A-Za-z0-9-]{8,160}$/u.test(candidate.conversationId))
        throw new Error("Telegram Chat Bridge conversation is invalid.");
    if (typeof candidate.canonicalUrl !== "string" || candidate.canonicalUrl.length < 1 || candidate.canonicalUrl.length > 2_000)
        throw new Error("Telegram Chat Bridge canonical URL is invalid.");
    if (chatGptConversationIdFromUrl(candidate.canonicalUrl) !== candidate.conversationId)
        throw new Error("Telegram Chat Bridge canonical URL does not identify the bound conversation.");
    return candidate;
}
export function createTelegramChatBridgeController({ browserBridge, agentControl } = {}) {
    if (!browserBridge?.call || !browserBridge?.snapshot || !agentControl?.assertMutationAllowed) {
        throw new Error("Telegram Chat Bridge controller dependencies are missing.");
    }
    const callContext = async (context, method, args, timeoutMs = 8_000) => (browserBridge.call(method, args, { context, timeoutMs }));
    const inspectBinding = async (rawBinding, requiredVersion = REQUIRED_CHAT_BRIDGE_VERSION, { allowMissingAssistantTurnKey = false, allowMissingUserEpoch = false } = {}) => {
        const binding = validateBinding(rawBinding);
        const snapshot = browserBridge.snapshot();
        const contextState = snapshot?.contexts?.[binding.browserContext];
        if (!contextState?.ready)
            throw new Error("The bound ChatGPT browser context is not connected.");
        const instanceId = contextState.extension?.instanceId || contextState.host?.instanceId || null;
        if (!instanceId || instanceId !== binding.browserInstanceId) {
            throw new Error("The bound ChatGPT browser instance changed. Bind the conversation again from Telegram.");
        }
        const version = chatBridgeVersion(contextState);
        if (version < Math.max(REQUIRED_CHAT_BRIDGE_VERSION, requiredVersion)) {
            throw new Error("The bound browser needs a newer Equinox Browser Chat Bridge capability.");
        }
        const inspectMethod = version >= 3 ? "chat_bridge.inspect" : "continuation.inspect";
        const inspectTab = (tabId) => callContext(binding.browserContext, inspectMethod, { tabId }, 5_000);
        let target = binding;
        let state = null;
        let originalError = null;
        try {
            state = await inspectTab(binding.tabId);
        }
        catch (error) {
            originalError = error;
        }
        if (!state || state?.conversationId !== binding.conversationId) {
            const tabs = await callContext(binding.browserContext, "tabs.list", {}, 5_000).catch(() => null);
            const matches = Array.isArray(tabs)
                ? tabs.filter((tab) => chatGptConversationIdFromUrl(tab?.url) === binding.conversationId)
                : [];
            if (matches.length !== 1) {
                if (originalError && matches.length === 0)
                    throw originalError;
                throw new Error(matches.length > 1
                    ? "The bound ChatGPT conversation is open in multiple tabs. Close duplicates and bind again."
                    : "The bound ChatGPT conversation is no longer open in this browser instance.");
            }
            const reacquiredTabId = Number(matches[0]?.id ?? matches[0]?.tabId);
            if (!Number.isInteger(reacquiredTabId) || reacquiredTabId < 1)
                throw new Error("The reacquired ChatGPT tab identity is invalid.");
            target = Object.freeze({ ...binding, tabId: reacquiredTabId });
            state = await inspectTab(reacquiredTabId);
        }
        if (state?.conversationId !== binding.conversationId)
            throw new Error("The bound ChatGPT tab no longer contains the expected conversation.");
        if ((!allowMissingUserEpoch && !state?.userEpoch) || (!allowMissingAssistantTurnKey && !state?.assistantTurnKey)) {
            throw new Error("The bound ChatGPT conversation does not expose a complete turn identity yet.");
        }
        return { binding: target, state, reacquired: target.tabId !== binding.tabId };
    };
    // A human-initiated return focuses an existing exact bound tab. It
    // neither rebinds a task nor sends a continuation prompt.
    const focusBinding = async (binding) => {
        const { binding: target } = await inspectBinding(binding, REQUIRED_CHAT_BRIDGE_VERSION, { allowMissingAssistantTurnKey: true, allowMissingUserEpoch: true });
        await callContext(target.browserContext, "tabs.activate", { tabId: target.tabId }, 5_000);
        const verified = await inspectBinding(target, REQUIRED_CHAT_BRIDGE_VERSION, { allowMissingAssistantTurnKey: true, allowMissingUserEpoch: true });
        if (verified.binding.tabId !== target.tabId)
            throw new Error("The bound tab changed during activation.");
        const tabs = await callContext(target.browserContext, "tabs.list", {}, 5_000);
        if (!Array.isArray(tabs) || !tabs.some(tab => Number(tab.id ?? tab.tabId) === target.tabId && tab.active === true && chatGptConversationIdFromUrl(tab.url) === target.conversationId))
            throw new Error("The bound conversation could not be confirmed active.");
        return { browserContext: target.browserContext };
    };
    const deliverText = async ({ binding, deliveryId, text, tool, file, files, requireExactTab = false } = {}) => {
        const message = typeof text === "string" ? text.trim() : "";
        if ((!message && !file && !files) || message.length > 4_000 || /\0/u.test(message)
            || (files && (!Array.isArray(files) || files.length < 2 || files.length > 4
                || new Set(files.map(item => item.name)).size !== files.length
                || files.reduce((sum, item) => sum + item.size, 0) > 100 * 1024 * 1024))
            || (file && files) || (tool && (file || files)))
            throw new Error("Chat Bridge delivery requires text or an explicitly selected file.");
        if (typeof deliveryId !== "string" || !/^tgb-[a-z0-9-]{6,80}$/u.test(deliveryId))
            throw new Error("Telegram Chat Bridge delivery id is invalid.");
        agentControl.assertMutationAllowed("telegram_chat_bridge_delivery");
        // Browser 12's text-only deliver operation may ignore newer attachment
        // or tool fields. Reject BEFORE a send rather than silently sending text.
        // Any binding/Bridge rejection here precedes the irreversible send and
        // must be reported as a definitive refusal, never an ambiguous delivery.
        let inspected;
        try {
            inspected = await inspectBinding(binding, tool || file || files ? 13 : REQUIRED_CHAT_BRIDGE_VERSION);
        }
        catch (error) {
            const notReady = new Error("Chat Bridge preflight refused delivery: " +
                errorMessage(error).slice(0, 220));
            notReady.code = "CHAT_BRIDGE_NOT_READY";
            throw notReady;
        }
        const { binding: target, state } = inspected;
        if (requireExactTab && target.tabId !== binding?.tabId) {
            // Native Chat is explicitly tab-bound. Telegram can continue using
            // documented re-acquisition, but native sends must never silently jump
            // to another Chrome tab after the original one disappears.
            const error = new Error("The selected Chrome tab changed. Select that conversation again before sending.");
            error.code = "CHAT_BRIDGE_NOT_READY";
            throw error;
        }
        if (state.generationActive) {
            const error = new Error("ChatGPT is still generating in the bound conversation. Try again when it is idle.");
            error.code = "CHAT_BRIDGE_NOT_READY";
            throw error;
        }
        if (!state.composerReady || !state.composerEmpty) {
            const error = new Error("The bound ChatGPT composer is unavailable or already contains human input.");
            error.code = "CHAT_BRIDGE_NOT_READY";
            throw error;
        }
        try {
            const result = await callContext(target.browserContext, "chat_bridge.deliver", {
                deliveryId,
                tabId: target.tabId,
                conversationId: target.conversationId,
                userEpoch: state.userEpoch,
                assistantTurnKey: state.assistantTurnKey,
                text: message,
                ...(tool ? { toolName: tool.name, toolKind: tool.kind } : {}),
                ...(file ? { filePath: file.path, fileName: file.name, fileSize: file.size } : {}),
                ...(files ? { filePaths: files.map(item => item.path), fileNames: files.map(item => item.name),
                    fileSizes: files.map(item => item.size) } : {}),
            }, (file || files) ? 75_000 : tool ? 16_000 : 10_000);
            if (result?.confirmed === true) {
                if (typeof result.userEpoch !== "string" || typeof result.previousAssistantTurnKey !== "string") {
                    const error = new Error("Telegram Chat Bridge delivery confirmation is missing turn identity.");
                    error.code = "CHAT_BRIDGE_AMBIGUOUS";
                    throw error;
                }
                return Object.freeze({
                    confirmed: true,
                    duplicatePrevented: false,
                    deliveryId,
                    userEpoch: result.userEpoch,
                    previousAssistantTurnKey: result.previousAssistantTurnKey,
                    tabId: target.tabId,
                });
            }
            if (result?.notSubmitted === true && result?.ambiguous === false) {
                const error = new Error("ChatGPT did not accept the selected tool or attachment before submission. No message was sent. Inspect and clear any unsent Chrome draft before trying again.");
                error.code = "CHAT_BRIDGE_NOT_READY";
                throw error;
            }
            if (result?.duplicatePrevented === true)
                return Object.freeze({ confirmed: false, duplicatePrevented: true, deliveryId });
            const stage = typeof result?.stage === "string" ? result.stage.slice(0, 80) : "unknown";
            const error = new Error(`Telegram Chat Bridge delivery became ambiguous at stage ${stage} and will not be retried automatically.`);
            error.code = "CHAT_BRIDGE_AMBIGUOUS";
            throw error;
        }
        catch (error) {
            if (error?.code === "CHAT_BRIDGE_NOT_READY" || error?.code === "CHAT_BRIDGE_AMBIGUOUS")
                throw error;
            const ambiguous = new Error(`Telegram Chat Bridge delivery may have crossed the browser boundary: ${errorMessage(error).slice(0, 220)}`);
            ambiguous.code = "CHAT_BRIDGE_AMBIGUOUS";
            throw ambiguous;
        }
    };
    const startTaskChat = async ({ taskId, checkpointRevision = 1, initialMessage, modelChoice, effortLevel, tool, file, files } = {}) => {
        if (typeof taskId !== "string" || !/^task-[a-z0-9-]{6,80}$/u.test(taskId))
            throw taskChatNotStarted("Telegram new-task id is invalid.");
        if (!Number.isInteger(checkpointRevision) || checkpointRevision < 1)
            throw taskChatNotStarted("Telegram new-task checkpoint revision is invalid.");
        if (initialMessage !== undefined && (typeof initialMessage !== "string" || (!initialMessage.trim() && !file && !files) || initialMessage.length > 4000 || /[\r\0]/u.test(initialMessage))) {
            throw taskChatNotStarted("Task chat initial message must be up to 4000 characters, or explicitly selected files.");
        }
        if (modelChoice !== undefined && (typeof modelChoice !== "string" || !modelChoice.trim() || modelChoice.length > 80))
            throw taskChatNotStarted("New Chat requested an invalid model name.");
        if (effortLevel !== undefined && (!Number.isInteger(effortLevel) || effortLevel < 0 || effortLevel > 12))
            throw taskChatNotStarted("New Chat requested an invalid effort level.");
        if (tool && (!["tool", "app"].includes(tool.kind)
            || typeof tool.name !== "string" || !tool.name.trim() || tool.name.length > 90
            || (tool.kind === "tool"
                ? !/^(Web search|Web araması|Create image|Görsel oluştur|Deep research|Derin araştırma)$/iu.test(tool.name)
                : !/^(Gmail|Equinox Local)$/u.test(tool.name))))
            throw taskChatNotStarted("New Chat requires an account-offered supported tool.");
        if (file && (tool || typeof file.path !== "string" || !file.path
            || typeof file.name !== "string" || !file.name.trim() || file.name.length > 255
            || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > 100 * 1024 * 1024))
            throw taskChatNotStarted("New Chat requires an exact local file without an app tool.");
        if (files && (!Array.isArray(files) || files.length < 2 || files.length > 4
            || files.some(item => !item || typeof item.path !== "string"
                || !(item.path.startsWith("/") || /^[a-z]:[\\/]/iu.test(item.path))
                || item.path.length > 4096
                || typeof item.name !== "string" || !item.name.trim() || item.name.length > 255
                || /[/\\\x00-\x1f\x7f]/u.test(item.name)
                || !Number.isSafeInteger(item.size) || item.size < 1 || item.size > 100 * 1024 * 1024)
            || new Set(files.map(item => item.name)).size !== files.length
            || files.reduce((total, item) => total + item.size, 0) > 100 * 1024 * 1024))
            throw taskChatNotStarted("New Chat needs two to four distinct, bounded local files.");
        if (files && (file || tool))
            throw taskChatNotStarted("New Chat cannot combine file batches with a tool or single file.");
        const attachments = files ?? (file ? [file] : []);
        const prompt = initialMessage?.trim() || `Start task ${taskId} from checkpoint ${checkpointRevision}. Read the latest Task Capsule from Equinox Local and carry out its objective.`;
        try {
            agentControl.assertMutationAllowed("telegram_task_chat_create");
        }
        catch (error) {
            throw taskChatNotStarted(errorMessage(error));
        }
        const bridgeSnapshot = browserBridge.snapshot();
        const contextState = bridgeSnapshot?.contexts?.user;
        if (!contextState?.ready)
            throw taskChatNotStarted("Your Browser is not connected.");
        const instanceId = contextState.extension?.instanceId || contextState.host?.instanceId || null;
        if (!instanceId)
            throw taskChatNotStarted("Your Browser instance identity is unavailable.");
        if (chatBridgeVersion(contextState) < REQUIRED_CHAT_BRIDGE_VERSION) {
            throw taskChatNotStarted("Your Browser needs a newer Equinox Browser Chat Bridge capability.");
        }
        let createdTabId = null;
        let mutationStarted = false;
        let submitBoundaryCrossed = false;
        let submitAttemptUncertain = false;
        try {
            // Chrome can create a tab even when the bridge response is lost. Reserve the
            // mutation boundary BEFORE the request so this cannot be misreported as
            // a safe pre-creation failure or automatically retried by callers.
            mutationStarted = true;
            const created = await callContext("user", "tabs.create", { url: "https://chatgpt.com/", active: true }, 8_000);
            createdTabId = Number(created?.id ?? created?.tabId);
            if (!Number.isInteger(createdTabId) || createdTabId < 1)
                throw new Error("ChatGPT task-chat creation did not return a tab id.");
            // Apply an explicit model/effort setting on the NEW provider composer
            // before prompt entry or the irreversible send boundary.
            if (modelChoice !== undefined || effortLevel !== undefined) {
                try {
                    if (chatBridgeVersion(contextState) < 13)
                        throw new Error("Equinox Browser does not support new-chat model selection.");
                    const discover = await callContext("user", "chat_bridge.model", { tabId: createdTabId, conversationId: null, action: "discover" }, 11_000);
                    if (discover?.available !== true || discover?.discovered !== true
                        || !Array.isArray(discover.choices))
                        throw new Error("ChatGPT model options are unavailable.");
                    if (modelChoice !== undefined) {
                        if (discover.choices.filter((item) => item?.label === modelChoice).length !== 1)
                            throw new Error("The requested model is not offered to this account.");
                        const changed = await callContext("user", "chat_bridge.model", { tabId: createdTabId, conversationId: null, action: "choose", choice: modelChoice }, 11_000);
                        if (changed?.confirmed !== true || changed?.selectedModel !== modelChoice)
                            throw new Error("ChatGPT did not confirm the selected model.");
                    }
                    if (effortLevel !== undefined) {
                        const inspected = await callContext("user", "chat_bridge.model", { tabId: createdTabId, conversationId: null, action: "discover" }, 11_000);
                        let power = inspected?.power;
                        if (!power || !Number.isInteger(power.value) || !Number.isInteger(power.min)
                            || !Number.isInteger(power.max) || effortLevel < power.min || effortLevel > power.max)
                            throw new Error("The requested effort level is not offered.");
                        for (let step = 0; power.value !== effortLevel && step < 12; step++) {
                            const direction = power.value < effortLevel ? "right" : "left";
                            const updated = await callContext("user", "chat_bridge.model", { tabId: createdTabId, conversationId: null, action: "power", direction }, 11_000);
                            if (updated?.confirmed !== true || !Number.isInteger(updated?.power?.value)
                                || Math.abs(updated.power.value - power.value) !== 1)
                                throw new Error("ChatGPT did not confirm the effort change.");
                            power = updated.power;
                        }
                        if (power.value !== effortLevel)
                            throw new Error("The requested effort could not be reached in ChatGPT.");
                    }
                }
                catch (error) {
                    // The user prompt has not entered the composer or been sent, so
                    // the existing definitive cleanup closes the empty new-chat tab.
                    throw taskChatNotStarted("New Chat model selection failed before submit: " + errorMessage(error).slice(0, 170));
                }
            }
            // Stage the provider's real app mention or hint after model selection,
            // before the first-message submission or any fallback text fill.
            if (tool || attachments.length) {
                try {
                    if (chatBridgeVersion(contextState) < 13)
                        throw new Error("New Chat selected tool or attachments need Chat Bridge version 13.");
                    const staged = await callContext("user", "chat_bridge.stage_new", {
                        tabId: createdTabId, text: prompt,
                        ...(tool ? { toolName: tool.name, toolKind: tool.kind } : {}),
                        ...(file ? { filePath: file.path, fileName: file.name, fileSize: file.size } : {}),
                        ...(files ? { filePaths: files.map(item => item.path), fileNames: files.map(item => item.name),
                            fileSizes: files.map(item => item.size) } : {}),
                    }, attachments.length ? 75_000 : 18_000);
                    if (staged?.staged !== true || staged.tool !== (tool?.name ?? null)
                        || staged.file !== Boolean(attachments.length) || staged.fileCount !== attachments.length
                        || staged.tabId !== createdTabId)
                        throw new Error("ChatGPT did not confirm the full first-message attachment set.");
                }
                catch (error) {
                    throw taskChatNotStarted("New Chat tool or attachment preparation failed before submit: " +
                        errorMessage(error).slice(0, 170));
                }
            }
            let promptSubmitted = false;
            let lastComposerError = null;
            let lastSendReason = "not_ready";
            let missingSendRefRecovered = false;
            let promptMutationAttempted = Boolean(tool || attachments.length);
            const readyDeadline = Date.now() + 12_000;
            const inspectComposer = async () => {
                const result = await callContext("user", "eval", {
                    tabId: createdTabId,
                    expression: `(() => {
            const candidates = [...document.querySelectorAll('#prompt-textarea[contenteditable="true"][role="textbox"], [data-composer-markdown][contenteditable="true"][role="textbox"]')];
            const visible = candidates.filter(node => {
              const rect = node.getBoundingClientRect();
              const style = getComputedStyle(node);
              return node.isConnected && node.getClientRects().length > 0
                && rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
            });
            const composer = visible.length === 1 ? visible[0] : null;
            const marks=[...(composer?.querySelectorAll(
              '[data-inline-selection-pill],[app-mention-name][app-mention-display-name]')||[])];
            const required=${JSON.stringify(tool?.name ?? null)};
            const kind=${JSON.stringify(tool?.kind ?? null)};
            const validMark=!required?marks.length===0:marks.length===1&&(kind==='tool'
              ?marks[0].getAttribute('data-system-hint-label')===required
                ||marks[0].getAttribute('app-mention-display-name')===required
              :marks[0].getAttribute('app-mention-display-name')===required
                &&String(marks[0].getAttribute('data-prompt-link-href')||'').startsWith('app://'));
            const clone=composer?.cloneNode(true);
            clone?.querySelector('[data-inline-selection-pill],[app-mention-name]')?.remove();
            const expectedFileNames=${JSON.stringify(attachments.map(item => item.name))};
            const form=composer?.closest('form');
            const fileButtons=[...(form?.querySelectorAll('button[aria-label]')||[])]
              .filter(item=>item.getClientRects().length);
            const fileCards=[...(form?.querySelectorAll('span[class*="group/composer-attachment"],img[alt]')||[])]
              .filter(item=>item.getClientRects().length);
            const validFiles=!expectedFileNames.length||(
              fileCards.length===expectedFileNames.length
              &&expectedFileNames.every(name=>
                fileButtons.filter(b=>b.getAttribute('aria-label')===name).length
                  +fileCards.filter(x=>x.tagName==="IMG"&&x.getAttribute('alt')===name).length===1
                &&fileButtons.filter(b=>String(b.getAttribute('aria-label')||'').startsWith(name+' ')
                  &&/remove|kaldır/iu.test(b.getAttribute('aria-label')||'')).length===1)
              &&!form?.querySelector('[aria-busy="true"],[data-testid*="upload-progress"]'));
            const paragraphs=clone?[...clone.children]:[];
            const exactText=clone?(paragraphs.length&&paragraphs.every(node=>node.tagName==='P')
              ?paragraphs.map(node=>String(node.textContent||'')).join('\\n').trim()
              :String(clone.textContent||'').trim()):'';
            return {
              present: Boolean(composer),
              newChatRoot: location.origin === 'https://chatgpt.com' && location.pathname === '/',
              hasTurns: Boolean(document.querySelector('[data-message-author-role="user"], [data-message-author-role="assistant"]')),
              validMark,
              validFile:validFiles,
              text: exactText,
              generationActive: [...document.querySelectorAll('button[data-testid="stop-button"]')]
                .some(button => button.isConnected && button.getClientRects().length > 0
                  && button.getBoundingClientRect().height > 0 && button.getBoundingClientRect().width > 0
                  && getComputedStyle(button).visibility !== 'hidden'),
            };
          })()`,
                }, 5_000).catch(() => null);
                return result?.value && typeof result.value === "object" ? result.value : { present: false, text: "", generationActive: false };
            };
            while (Date.now() < readyDeadline && !promptSubmitted) {
                const before = await inspectComposer();
                if (before.newChatRoot === false || before.hasTurns || before.generationActive) {
                    throw new Error("The newly created ChatGPT tab is no longer an unused composer; inspect it before starting another chat.");
                }
                if (!before.present || before.newChatRoot !== true) {
                    await sleep(150);
                    continue;
                }
                if (before.validMark !== true || before.validFile !== true)
                    throw taskChatNotStarted("ChatGPT first-message provider tool or file changed before submit.");
                if ((before.text && before.text !== prompt) || (missingSendRefRecovered && before.text !== prompt)) {
                    // A verified existing draft before any prompt mutation is a refusal,
                    // not a possible send. Preserve its exact tab for human inspection.
                    if (!promptMutationAttempted && !missingSendRefRecovered) {
                        throw taskChatNotStarted("The new ChatGPT tab contains an existing draft. Nothing was submitted; the draft was preserved. Inspect the candidate tab before starting another chat.", createdTabId);
                    }
                    throw new Error("ChatGPT task-chat composer contains unexpected or changed text; inspect the candidate tab.");
                }
                if (before.text !== prompt) {
                    if (tool || attachments.length)
                        throw taskChatNotStarted("New Chat staged prompt changed; refusing to overwrite the provider attachments.");
                    let composerRef = null;
                    try {
                        const snapshotResult = await callContext("user", "snapshot", {
                            tabId: createdTabId,
                            includeReadable: false,
                            mode: "interactive",
                            scope: "viewport",
                            maxNodes: 40,
                            roles: ["textbox"],
                            output: "both",
                        }, 8_000);
                        const textboxes = Array.isArray(snapshotResult?.elements)
                            ? snapshotResult.elements.filter((item) => item?.role === "textbox" && typeof item?.ref === "string")
                            : [];
                        if (snapshotResult?.refContextValid !== false && textboxes.length === 1)
                            composerRef = textboxes[0].ref;
                    }
                    catch (error) {
                        lastComposerError = error;
                    }
                    if (!composerRef) {
                        await sleep(150);
                        continue;
                    }
                    let inputError = null;
                    try {
                        // Provider ProseMirror flattens line breaks when Browser fill
                        // replaces a contenteditable. For multi-line first prompts use
                        // the existing type_text path, which dispatches one Input.insertText
                        // (not Enter) and creates real paragraph nodes. Never do this
                        // unless the exact composer is confirmed empty, and always
                        // inspect the resulting paragraphs before the submit boundary.
                        const multiline = prompt.includes("\n");
                        promptMutationAttempted = true;
                        await callContext("user", multiline ? "type_text" : "fill", {
                            tabId: createdTabId,
                            ref: composerRef,
                            ...(multiline ? { text: prompt, delayMs: 0 } : { value: prompt }),
                        }, 12_000);
                    }
                    catch (error) {
                        inputError = error;
                        lastComposerError = error;
                    }
                    const afterInput = await inspectComposer();
                    if (afterInput.newChatRoot === false || afterInput.hasTurns || afterInput.generationActive) {
                        throw new Error("The newly created ChatGPT tab changed during composer input; inspect it before starting another chat.");
                    }
                    if (afterInput.text === prompt && afterInput.newChatRoot === true) {
                        // The prompt is present in the current live composer. A stale/actionability error from
                        // the old ref is harmless here because no submit boundary has been crossed yet.
                    }
                    else if (!afterInput.present || !afterInput.text) {
                        // ChatGPT can replace the root composer during startup hydration. Nothing is currently
                        // staged, so taking a fresh snapshot and retrying is safe and cannot duplicate a send.
                        await sleep(150);
                        continue;
                    }
                    else {
                        throw taskChatNotStarted("ChatGPT task-chat composer postcondition changed before submit" + (inputError ? ": " + errorMessage(inputError).slice(0, 160) : "."));
                    }
                }
                const sendDeadline = Math.min(readyDeadline, Date.now() + 4_000);
                let clicked = false;
                let composerReset = false;
                while (Date.now() < sendDeadline && !clicked) {
                    const readiness = await callContext("user", "eval", {
                        tabId: createdTabId,
                        expression: `(() => {
              // The current ChatGPT UI uses an unnamed primary composer action (type=submit) for Send.
              // Keep older explicit ids as safe fallbacks; never target voice/stop (type=button).
              const selector = '[data-composer-body] button.bg-composer-primary[type="submit"], button[data-testid="send-button"][type="submit"], button#composer-submit-button[type="submit"]:not([data-testid="stop-button"])';
              const isVisible = node => {
                const rect = node.getBoundingClientRect();
                const style = getComputedStyle(node);
                return node.isConnected && node.getClientRects().length > 0
                  && rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
              };
              const editors = [...document.querySelectorAll('#prompt-textarea[contenteditable="true"][role="textbox"], [data-composer-markdown][contenteditable="true"][role="textbox"]')].filter(isVisible);
              const composer = editors.length === 1 ? editors[0] : null;
              const buttons = [...document.querySelectorAll(selector)].filter(isVisible);
              const button = buttons.length === 1 ? buttons[0] : null;
              const marks=[...(composer?.querySelectorAll(
                '[data-inline-selection-pill],[app-mention-name][app-mention-display-name]')||[])];
              const required=${JSON.stringify(tool?.name ?? null)};
              const kind=${JSON.stringify(tool?.kind ?? null)};
              const validMark=!required?marks.length===0:marks.length===1&&(kind==='tool'
                ?marks[0].getAttribute('data-system-hint-label')===required
                  ||marks[0].getAttribute('app-mention-display-name')===required
                :marks[0].getAttribute('app-mention-display-name')===required
                  &&String(marks[0].getAttribute('data-prompt-link-href')||'').startsWith('app://'));
              const clone=composer?.cloneNode(true);
              clone?.querySelector('[data-inline-selection-pill],[app-mention-name]')?.remove();
              const paragraphs=clone?[...clone.children]:[];
              const text=clone?(paragraphs.length&&paragraphs.every(node=>node.tagName==='P')
                ?paragraphs.map(node=>String(node.textContent||'')).join('\\n').trim()
                :String(clone.textContent||'').trim()):'';
              if (location.origin !== 'https://chatgpt.com' || location.pathname !== '/'
                || document.querySelector('[data-message-author-role="user"], [data-message-author-role="assistant"]')
                || [...document.querySelectorAll('button[data-testid="stop-button"]')].some(isVisible)) {
                return { ready: false, reason: "new_chat_changed", name: null, text };
              }
              if (!composer) return { ready: false, reason: editors.length > 1 ? "composer_ambiguous" : "composer_missing", name: null, text };
              if(!validMark)return{ready:false,reason:"tool_changed",name:null,text};
              if(${JSON.stringify(attachments.length > 0)}){
                const form=composer.closest('form');
                const buttons=[...(form?.querySelectorAll('button[aria-label]')||[])]
                  .filter(x=>x.getClientRects().length);
                const expected=${JSON.stringify(attachments.map(item => item.name))};
                const cards=[...(form?.querySelectorAll('span[class*="group/composer-attachment"],img[alt]')||[])]
                  .filter(x=>x.getClientRects().length);
                const valid=cards.length===expected.length&&expected.every(name=>
                  buttons.filter(x=>x.getAttribute('aria-label')===name).length
                    +cards.filter(x=>x.tagName==="IMG"&&x.getAttribute('alt')===name).length===1
                  &&buttons.filter(x=>String(x.getAttribute('aria-label')||'').startsWith(name+' ')
                    &&/remove|kaldır/iu.test(x.getAttribute('aria-label')||'')).length===1);
                if(!valid||form?.querySelector('[aria-busy="true"],[data-testid*="upload-progress"]'))
                  return{ready:false,reason:"attachment_changed",name:null,text};
              }
              if (!text && !${JSON.stringify(attachments.length > 0)})
                return { ready: false, reason: "composer_empty", name: null, text };
              if (text !== ${JSON.stringify(prompt)}) return { ready: false, reason: "composer_changed", name: null, text };
              if (!button) return { ready: false, reason: buttons.length > 1 ? "send_button_ambiguous" : "send_button_missing", name: null, text };
              if (button.getAttribute('data-testid') === 'stop-button') return { ready: false, reason: "generation_active", name: null, text };
              if (Boolean(button.disabled) || button.getAttribute('aria-disabled') === 'true') return { ready: false, reason: "send_disabled", name: null, text };
              const name = String(button.getAttribute('aria-label') || button.textContent || '').replace(/\s+/gu, ' ').trim();
              return { ready: true, reason: null, name, text };
            })()`,
                    }, 5_000);
                    const candidate = readiness?.value;
                    if (candidate?.ready !== true) {
                        lastSendReason = candidate?.reason || "not_ready";
                        if (lastSendReason === "new_chat_changed" || (missingSendRefRecovered && candidate?.text !== prompt)) {
                            throw new Error("ChatGPT new-chat identity or staged prompt changed; inspect the candidate tab.");
                        }
                        if (["composer_missing", "composer_empty"].includes(lastSendReason)) {
                            composerReset = true;
                            break;
                        }
                        if (["composer_changed", "tool_changed", "attachment_changed", "generation_active"].includes(lastSendReason)) {
                            throw taskChatNotStarted(`ChatGPT task-chat send target changed before click: ${lastSendReason}.`);
                        }
                        await sleep(100);
                        continue;
                    }
                    const sendSnapshot = await callContext("user", "snapshot", {
                        tabId: createdTabId,
                        includeReadable: false,
                        mode: "interactive",
                        scope: "viewport",
                        maxNodes: 120,
                        roles: ["button"],
                        output: "both",
                    }, 8_000);
                    const buttons = Array.isArray(sendSnapshot?.elements)
                        ? sendSnapshot.elements.filter((item) => item?.role === "button" && typeof item?.ref === "string")
                        : [];
                    const matches = candidate.name
                        ? buttons.filter((item) => String(item?.name || "").trim() === candidate.name)
                        : [];
                    if (sendSnapshot?.refContextValid === false || matches.length !== 1) {
                        lastSendReason = matches.length > 1 ? "send_button_ambiguous" : "send_button_ref_missing";
                        await sleep(100);
                        continue;
                    }
                    agentControl.assertMutationAllowed("telegram_task_chat_create");
                    const liveContext = browserBridge.snapshot()?.contexts?.user;
                    if (!liveContext?.ready || (liveContext.extension?.instanceId || liveContext.host?.instanceId) !== instanceId) {
                        throw new Error("Your Browser identity changed before new-chat submit.");
                    }
                    promptMutationAttempted = true;
                    submitAttemptUncertain = true;
                    let clickResult;
                    try {
                        clickResult = await callContext("user", "click", { tabId: createdTabId, ref: matches[0].ref }, 8_000);
                    }
                    catch (error) {
                        // The Browser click implementation throws this exact lookupRef error
                        // before dispatch; dispatch errors return structured uncertainty.
                        // Re-observe once, not after a timeout or unknown transport outcome.
                        if (missingSendRefRecovered || errorMessage(error) !== "No active snapshot refs for this tab. Take a new snapshot first.")
                            throw error;
                        submitAttemptUncertain = false;
                        missingSendRefRecovered = true;
                        const staged = await inspectComposer();
                        if (staged.newChatRoot !== true || !staged.present || staged.hasTurns || staged.generationActive
                            || staged.text !== prompt || !staged.validMark || !staged.validFile) {
                            throw new Error("ChatGPT new-chat composer changed after pre-dispatch reference loss; inspect the candidate tab.");
                        }
                        lastSendReason = "send_ref_lost_before_dispatch";
                        await sleep(100);
                        continue;
                    }
                    if (clickResult?.outcomeUncertain === true) {
                        throw new Error("ChatGPT task-chat send-button click outcome is uncertain.");
                    }
                    if (clickResult?.actionDispatched === true || clickResult?.primaryActionSucceeded === true) {
                        submitBoundaryCrossed = true;
                        submitAttemptUncertain = false;
                        clicked = true;
                        break;
                    }
                    if (clickResult?.actionDispatched !== false || clickResult?.primaryActionSucceeded !== false || clickResult.blockedByDialog) {
                        throw new Error("ChatGPT task-chat send-button click was not confirmed or needs attention.");
                    }
                    submitAttemptUncertain = false;
                    lastSendReason = clickResult.actionabilityReason || "send_button_not_dispatched";
                    await sleep(100);
                }
                if (clicked) {
                    promptSubmitted = true;
                    break;
                }
                if (composerReset) {
                    await sleep(150);
                    continue;
                }
                // The prompt is still staged but the trusted send control was not ready. Keep waiting
                // inside the overall bounded readiness window without typing the prompt a second time.
                await sleep(150);
            }
            if (!promptSubmitted) {
                if (missingSendRefRecovered)
                    throw new Error("New-chat send did not stabilize after pre-dispatch reference loss; inspect the candidate tab.");
                throw taskChatNotStarted("ChatGPT task-chat composer/send control did not remain stable long enough to submit the Task prompt" + (lastComposerError ? ": " + errorMessage(lastComposerError).slice(0, 120) : lastSendReason ? ` (${lastSendReason}).` : "."));
            }
            // A fresh ChatGPT conversation may finish the first assistant turn before
            // Chrome publishes its final /c/ URL. Observe only the tab we created,
            // and accept its identity only when the tab route or the first-party Chat
            // Bridge observer supplies an exact, validated conversation identity.
            let identity = null;
            let turnState = null;
            const conversationDeadline = Date.now() + 35_000;
            while (Date.now() < conversationDeadline && !identity) {
                const tabs = await callContext("user", "tabs.list", {}, 4_000).catch(() => null);
                const tab = Array.isArray(tabs) ? tabs.find((item) => Number(item?.id ?? item?.tabId) === createdTabId) : null;
                const urlId = chatGptConversationIdFromUrl(tab?.url);
                const observed = await callContext("user", "chat_bridge.inspect", { tabId: createdTabId }, 5_000).catch(() => null);
                const observerUrl = typeof observed?.canonicalUrl === "string" ? observed.canonicalUrl : null;
                const observerId = chatGptConversationIdFromUrl(observerUrl);
                if (urlId && observerId && urlId !== observerId) {
                    throw new Error("ChatGPT task-chat tab and Browser Chat Bridge disagree about the conversation identity.");
                }
                const conversationId = urlId || (observerId && observed?.conversationId === observerId ? observerId : null);
                const canonicalUrl = urlId ? String(tab.url) : observerUrl;
                if (conversationId && canonicalUrl && tab) {
                    identity = {
                        conversationId,
                        canonicalUrl,
                        title: String(tab.title || "ChatGPT").slice(0, 200),
                    };
                    turnState = observed?.conversationId === conversationId ? observed : null;
                    break;
                }
                await sleep(250);
            }
            if (!identity)
                throw new Error("ChatGPT task conversation identity could not be confirmed before the bounded deadline.");
            return Object.freeze({
                confirmed: true,
                binding: Object.freeze({
                    sourceTaskId: taskId,
                    browserContext: "user",
                    browserInstanceId: instanceId,
                    tabId: createdTabId,
                    conversationId: identity.conversationId,
                    canonicalUrl: identity.canonicalUrl,
                    title: identity.title,
                    boundAt: new Date().toISOString(),
                }),
                userEpoch: turnState?.userEpoch || null,
                previousAssistantTurnKey: null,
            });
        }
        catch (error) {
            if (error?.code === "CHAT_BRIDGE_CREATE_NOT_STARTED" && !submitBoundaryCrossed && !submitAttemptUncertain) {
                if (createdTabId && error.candidateTabId !== createdTabId) {
                    await callContext("user", "close", { tabId: createdTabId }, 5_000).catch(() => { });
                }
                throw error;
            }
            if (mutationStarted) {
                const ambiguous = new Error("Telegram new-task chat creation became ambiguous: " + errorMessage(error).slice(0, 220));
                ambiguous.code = "CHAT_BRIDGE_AMBIGUOUS";
                if (createdTabId)
                    ambiguous.candidateTabId = createdTabId;
                throw ambiguous;
            }
            throw error;
        }
    };
    const inspectTurnIdentity = async ({ binding } = {}) => {
        try {
            const { binding: target, state } = await inspectBinding(binding, REQUIRED_CHAT_BRIDGE_VERSION, {
                allowMissingAssistantTurnKey: true,
                allowMissingUserEpoch: true,
            });
            return Object.freeze({
                status: state?.userEpoch ? "ready" : "waiting",
                binding: target,
                userEpoch: state?.userEpoch || null,
                assistantTurnKey: state?.assistantTurnKey || null,
                generationActive: state?.generationActive === true,
                composerReady: state?.composerReady === true,
                composerEmpty: state?.composerEmpty === true,
            });
        }
        catch (error) {
            const message = errorMessage(error);
            if (/browser instance changed|no longer contains the expected conversation|open in multiple tabs|newer Equinox Browser Chat Bridge capability/iu.test(message)) {
                const drifted = new Error(message);
                drifted.code = "CHAT_BRIDGE_DRIFTED";
                throw drifted;
            }
            const retryable = new Error(message);
            retryable.code = "CHAT_BRIDGE_READ_RETRYABLE";
            throw retryable;
        }
    };
    const validateChatRichText = (value, limit) => {
        if (value === null || value === undefined)
            return null;
        if (typeof value !== "string" || [...value].length > limit)
            return null;
        return value;
    };
    const readFinal = async ({ binding, userEpoch, previousAssistantTurnKey } = {}) => {
        let target;
        try {
            ({ binding: target } = await inspectBinding(binding, REQUIRED_CHAT_BRIDGE_VERSION, { allowMissingAssistantTurnKey: previousAssistantTurnKey === null }));
        }
        catch (error) {
            const message = errorMessage(error);
            if (/browser instance changed|no longer contains the expected conversation|newer Equinox Browser Chat Bridge capability/iu.test(message)) {
                const drifted = new Error(message);
                drifted.code = "CHAT_BRIDGE_DRIFTED";
                throw drifted;
            }
            const notReady = new Error(message);
            notReady.code = "CHAT_BRIDGE_READ_RETRYABLE";
            throw notReady;
        }
        if (typeof userEpoch !== "string" || userEpoch.length < 1 || userEpoch.length > 200)
            throw new Error("Telegram Chat Bridge pending user epoch is invalid.");
        if (previousAssistantTurnKey !== null && (typeof previousAssistantTurnKey !== "string" || previousAssistantTurnKey.length < 1 || previousAssistantTurnKey.length > 200))
            throw new Error("Telegram Chat Bridge pending assistant turn is invalid.");
        const result = await callContext(target.browserContext, "chat_bridge.read_final", {
            tabId: target.tabId,
            conversationId: target.conversationId,
            userEpoch,
            previousAssistantTurnKey,
        }, 8_000);
        if (result?.status === "waiting")
            return Object.freeze({ status: "waiting", tabId: target.tabId });
        if (result?.status === "drifted") {
            const error = new Error(`Telegram Chat Bridge response target drifted: ${String(result.reason || "unknown").slice(0, 120)}`);
            error.code = "CHAT_BRIDGE_DRIFTED";
            throw error;
        }
        if (result?.status !== "ready" || typeof result.text !== "string"
            || (!result.text.trim() && result.hasRichMedia !== true)
            || (result.hasRichMedia !== undefined && typeof result.hasRichMedia !== "boolean")
            || typeof result.assistantTurnKey !== "string") {
            const error = new Error("Telegram Chat Bridge returned an invalid final-response payload.");
            error.code = "CHAT_BRIDGE_READ_FAILED";
            throw error;
        }
        return Object.freeze({
            status: "ready",
            text: result.text,
            assistantTurnKey: result.assistantTurnKey,
            truncated: result.truncated === true,
            richText: validateChatRichText(result.richText, 14_000),
            hasRichMedia: result.hasRichMedia === true,
            tabId: target.tabId,
        });
    };
    const readRecent = async ({ binding } = {}) => {
        const { binding: target } = await inspectBinding(binding, 10, { allowMissingUserEpoch: true, allowMissingAssistantTurnKey: true });
        const bridgeVersion = chatBridgeVersion(browserBridge.snapshot()?.contexts?.[target.browserContext]);
        // The old published Local never asks for the wider read; Bridge 12
        // cannot negotiate it either.
        const itemLimit = bridgeVersion >= 13 ? 48 : 24;
        const value = await callContext(target.browserContext, "chat_bridge.recent", {
            tabId: target.tabId, conversationId: target.conversationId,
            ...(bridgeVersion >= 13 ? { maxItems: 48 } : {}),
        }, 10_000);
        if (!Array.isArray(value?.items) || value.items.length > itemLimit)
            throw new Error("Chat Bridge recent transcript is invalid.");
        let remainingRich = 72_000;
        const items = value.items.map((item) => {
            if (!item || !["user", "assistant"].includes(item.role) || typeof item.text !== "string" || item.text.length > 14000 || typeof item.id !== "string" || item.id.length > 220)
                throw new Error("Chat Bridge transcript message is invalid.");
            if (item.hasRichMedia !== undefined && typeof item.hasRichMedia !== "boolean")
                throw new Error("Chat Bridge rich-media indicator is invalid.");
            const candidate = item.role === "assistant" ? validateChatRichText(item.richText, 14_000) : null;
            const size = candidate ? [...candidate].length : 0;
            const richText = candidate && size <= remainingRich ? candidate : null;
            remainingRich -= richText ? size : 0;
            const attachmentFileNames = item.role === "user" ? item.attachmentFileNames : [];
            const attachmentImageCount = item.role === "user" ? item.attachmentImageCount : 0;
            if (!Array.isArray(attachmentFileNames) || attachmentFileNames.length > 12
                || attachmentFileNames.some((name) => typeof name !== "string" || !name.trim() || name.length > 255)
                || new Set(attachmentFileNames).size !== attachmentFileNames.length
                || !Number.isSafeInteger(attachmentImageCount) || attachmentImageCount < 0 || attachmentImageCount > 12)
                throw new Error("Chat Bridge user-turn attachment readback is invalid.");
            return { id: item.id, role: item.role, text: item.text, truncated: item.truncated === true, richText,
                hasRichMedia: item.role === "assistant" && item.hasRichMedia === true,
                ...(item.role === "user" ? { attachmentFileNames, attachmentImageCount } : {}) };
        });
        return Object.freeze({ items, partial: value.partial === true, tabId: target.tabId });
    };
    const readLive = async ({ binding, userEpoch } = {}) => {
        if (typeof userEpoch !== "string" || userEpoch.length < 1 || userEpoch.length > 200)
            throw new Error("Chat Bridge live preview user epoch is invalid.");
        const { binding: target, state } = await inspectBinding(binding, 11, { allowMissingUserEpoch: true, allowMissingAssistantTurnKey: true });
        if (state?.userEpoch !== userEpoch)
            return Object.freeze({ status: "drifted", text: "" });
        if (!state?.generationActive)
            return Object.freeze({ status: "idle", text: "" });
        const result = await callContext(target.browserContext, "chat_bridge.live", {
            tabId: target.tabId, conversationId: target.conversationId, userEpoch,
        }, 10_000);
        if (!result || !["drifted", "idle", "generating"].includes(result.status) ||
            (result.text !== undefined && (typeof result.text !== "string" || [...result.text].length > 3200)))
            throw new Error("Chat Bridge live preview payload is invalid.");
        return Object.freeze({ status: result.status, text: typeof result.text === "string" ? result.text : "", truncated: result.truncated === true,
            richText: validateChatRichText(result.richText, 4000), tabId: target.tabId });
    };
    return Object.freeze({ inspectBinding, inspectTurnIdentity, focusBinding, deliverText, readFinal, readRecent, readLive, startTaskChat });
}
