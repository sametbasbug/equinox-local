// Native model picker: account-evaluated React state plus provider-owned controls.
// Reference: Chat On Steroids (MIT), 6488f3d, extension/fiber.js and chatgpt-dom.js.
// Independent bounded projection; never copy raw React objects out of the page.
// Explicit model/effort requests must be confirmed by provider controls;
// there is no silent fallback to a different model.
// Read only the account-evaluated committed model selection, never raw React data.
export function readNativeModelSelection(node) {
    const owners = (node) => {
        const key = Object.keys(node).find(k => k.startsWith('__reactFiber$'));
        let current = key ? node[key] : undefined;
        const path = [];
        for (let depth = 0; current && depth < 1024; depth++, current = current.return) {
            if (current.tag === 3) {
                const root = current.stateNode?.current;
                if (!root || (root !== current && root !== current.alternate))
                    return [];
                let parent = root, budget = 4096;
                const resolved = [];
                for (const wanted of path.reverse()) {
                    let match;
                    for (let child = parent.child; child; child = child.sibling) {
                        if (--budget < 0)
                            return [];
                        if (child === wanted || child === wanted.alternate) {
                            if (match)
                                return [];
                            match = child;
                        }
                    }
                    if (!match)
                        return [];
                    parent = match;
                    resolved.push(match);
                }
                // The current closed reasoning trigger nests its evaluated model
                // catalog 44 ancestors up. Keep a finite bound, but do not truncate
                // the real owner chain before reaching its committed selection.
                return resolved.reverse().slice(0, 128);
            }
            path.push(current);
        }
        return [];
    };
    const normalize = (value) => value.replace(/\s+/gu, " ").trim();
    const pickerState = (node) => {
        if (!node)
            return null;
        for (const fiber of owners(node)) {
            const p = fiber.memoizedProps;
            // Unified Chat/Work picker (current shell).
            const options = p?.modelListConfig?.options, selection = p?.selectedPowerSelection ?? p?.selectedLabelCandidate;
            if (Array.isArray(options) && options.length <= 48 && Array.isArray(p?.powerSelections) && p.powerSelections.length <= 48 && selection) {
                const active = options.filter((o) => o?.selected === true);
                if (active.length !== 1 || typeof active[0].label !== "string" || typeof selection.model !== "string")
                    continue;
                return { label: normalize(active[0].label), model: selection.model, effort: selection.powerSettingIndex ?? null };
            }
            // Previous composer menu retains its state on dropdownContent.
            const props = p?.composerIntelligencePickerState ? p : p?.dropdownContent?.props;
            const state = props?.composerIntelligencePickerState;
            if (state?.currentSelection && typeof state.selectedVersionEntry?.displayTextForIntelligence === "string" && typeof state.currentSelection.modelSlug === "string")
                return { label: normalize(state.selectedVersionEntry.displayTextForIntelligence), model: state.currentSelection.modelSlug, effort: state.currentBucket ?? null };
        }
        return null;
    };
    return pickerState(node);
}
export async function selectNativeWorkerModel(modelChoice, effortLevel, expiresAt, verifyOnly = false, pickerState = readNativeModelSelection) {
    const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    const home = () => location.origin === "https://chatgpt.com" && location.pathname === "/" && !location.search && !location.hash;
    const safe = () => home() && Date.now() < expiresAt;
    const visible = (element) => {
        const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
        return element.isConnected && rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
    };
    const normalize = (value) => value.replace(/\s+/gu, " ").trim();
    const named = (row) => {
        let node = row;
        for (let depth = 0; node && depth < 8; depth++) {
            if (normalize(node.textContent ?? "") === modelChoice)
                return true;
            node = [...node.childNodes].find(child => Boolean(normalize(child.textContent ?? "")) && (child.nodeType === Node.TEXT_NODE || child instanceof Element && !child.matches('svg,[hidden],[aria-hidden="true"],[inert]')));
        }
        return false;
    };
    const pickerSelector = '[data-testid="composer-intelligence-picker-content"],[data-model-picker-view]';
    // Track the provider's own aria-controls identity across the modal opening.
    // Electron may have no compositor for an inactive native tab; an exact
    // expanded Radix popup is better evidence than its screen rectangle.
    let anchor = null;
    const active = (element) => element.isConnected && !element.closest('[data-state="closed"],[hidden],[inert],[aria-hidden="true"]');
    const menu = () => {
        const control = anchor?.isConnected && anchor.getAttribute("aria-expanded") === "true" ? anchor.getAttribute("aria-controls") : null;
        const popup = control ? document.getElementById(control) : null;
        if (popup?.matches('[role="menu"],[role="dialog"]') && active(popup)) {
            const panels = [...(popup.matches(pickerSelector) ? [popup] : []), ...popup.querySelectorAll(pickerSelector)].filter(active);
            if (panels.length === 1)
                return panels[0];
            if (!panels.length && popup.querySelector('[data-model-picker-view-toggle],[data-reasoning-slider],[role="menuitemradio"]'))
                return popup;
        }
        const panels = [...document.querySelectorAll(pickerSelector)].filter(x => visible(x) && active(x));
        return panels.length === 1 ? panels[0] : undefined;
    };
    const eligible = (element) => active(element) && (visible(element) || Boolean(anchor?.getAttribute("aria-expanded") === "true" && menu()?.contains(element)));
    const composer = () => {
        const nodes = [...document.querySelectorAll('#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],form[data-chatgpt-composer] .ProseMirror[contenteditable="true"][role="textbox"]')].filter(visible);
        return nodes.length === 1 ? nodes[0] : null;
    };
    const reported = '[data-codex-intelligence-trigger],[data-composer-navigation-target="reasoning"]';
    const triggerCandidates = () => {
        const form = composer()?.closest("form");
        return [...new Set([...(form?.querySelectorAll('button[aria-haspopup="menu"]') ?? []), ...document.querySelectorAll(reported)])];
    };
    const excluded = (b) => Boolean(b.closest('[hidden],[inert],[aria-hidden="true"],nav,aside,[data-turn-key]'));
    const trigger = () => {
        const buttons = triggerCandidates().filter(b => visible(b) && !excluded(b));
        const exact = buttons.filter(b => b.matches(reported));
        if (exact.length === 1)
            return exact;
        const proven = buttons.filter(b => pickerState(b));
        return proven.length === 1 ? proven : [];
    };
    // Bounded diagnostic only: never export provider DOM, account data, or text.
    const triggerFailure = () => {
        const candidates = triggerCandidates(), reportedNodes = candidates.filter(b => b.matches(reported));
        const relevant = reportedNodes.length ? reportedNodes : candidates;
        if (!relevant.length)
            return "picker-trigger-absent";
        const laidOut = relevant.filter(visible);
        if (!laidOut.length)
            return "picker-trigger-layout";
        const eligible = laidOut.filter(b => !excluded(b));
        if (!eligible.length)
            return "picker-trigger-excluded";
        return eligible.length > 1 ? "picker-trigger-ambiguous" : "picker-trigger-unproven";
    };
    const ready = (requireEmpty = true) => {
        const input = composer();
        return safe() && input && (!requireEmpty || !input.textContent?.trim()) && !input.closest("form")?.hasAttribute("data-logged-out") &&
            !input.closest("form")?.querySelector('span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"]') &&
            ![...document.querySelectorAll('[data-testid="stop-button"]')].some(visible) &&
            !document.querySelector('[data-turn-key],[data-message-author-role="user"]');
    };
    const key = (node, value) => { node.focus(); node.dispatchEvent(new KeyboardEvent("keydown", { key: value, code: value, bubbles: true, cancelable: true })); };
    const selection = () => pickerState(menu() ?? trigger()[0]);
    let pickerFailure = "picker";
    async function open() {
        if (!ready()) {
            pickerFailure = "picker-context";
            return false;
        }
        if (menu())
            return true;
        const buttons = trigger();
        if (buttons.length !== 1) {
            pickerFailure = triggerFailure();
            return false;
        }
        anchor = buttons[0];
        const before = selection(), nativeBefore = buttons[0].getAttribute("data-selected-reasoning-effort");
        // The current Radix trigger opens on pointerdown, not a synthetic click.
        // Verified against the signed-in provider in a hidden, unfocused tab:
        // aria-expanded became true, native picker mounted, effort unchanged.
        const original = buttons[0];
        original.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, bubbles: true, cancelable: true }));
        for (let i = 0; i < 20 && !menu() && safe(); i++)
            await pause(60);
        const unchanged = () => {
            const next = trigger();
            const after = selection();
            // Reference behavior: hydration from unreadable to readable is not
            // proof of a selection mutation. A known drift or native effort change
            // stops fallback input; do not repeat it on a different selection.
            const changed = before && after && (before.label !== after.label || before.model !== after.model || before.effort !== after.effort);
            return next.length === 1 && !changed && next[0].getAttribute("data-selected-reasoning-effort") === nativeBefore ? next[0] : null;
        };
        if (!menu() && ready()) {
            if (anchor?.getAttribute("aria-expanded") === "true") {
                pickerFailure = "picker-unmounted";
                return false;
            }
            const next = unchanged();
            if (!next) {
                pickerFailure = "picker-trigger-changed";
                return false;
            }
            anchor = next;
            key(next, "Enter");
            for (let i = 0; i < 20 && !menu() && safe(); i++)
                await pause(60);
        }
        if (!menu() && ready()) {
            if (anchor?.getAttribute("aria-expanded") === "true") {
                pickerFailure = "picker-unmounted";
                return false;
            }
            const next = unchanged();
            if (!next) {
                pickerFailure = "picker-trigger-changed";
                return false;
            }
            anchor = next;
            next.click();
            for (let i = 0; i < 20 && !menu() && safe(); i++)
                await pause(60);
        }
        if (!ready()) {
            pickerFailure = "picker-context";
            return false;
        }
        if (!menu()) {
            pickerFailure = anchor?.getAttribute("aria-expanded") === "true" ? "picker-unmounted" : "picker-closed";
            return false;
        }
        return true;
    }
    const close = async () => {
        const value = menu();
        if (!value)
            return true;
        const focused = document.activeElement;
        const popup = value.closest('[role="menu"],[role="dialog"]');
        key(focused instanceof HTMLElement && (popup ?? value).contains(focused) ? focused : popup ?? value, "Escape");
        for (let i = 0; i < 12 && menu(); i++)
            await pause(60);
        return !menu();
    };
    const choices = () => [...(menu()?.querySelectorAll('[role="menuitemradio"]') || [])].filter(x => eligible(x) && x.getAttribute("aria-disabled") !== "true");
    async function reveal() {
        if (!await open())
            return pickerFailure;
        if (!choices().length) {
            const toggles = [...(menu()?.querySelectorAll('[data-model-picker-view-toggle],[role="menuitem"][aria-expanded]') ?? [])].filter(eligible);
            if (toggles.length === 1)
                toggles[0].click();
            // The catalog can be mounted lazily after the view transition.
            for (let i = 0; i < 25 && ready() && !choices().length; i++)
                await pause(60);
        }
        return ready() && choices().length ? "confirmed" : "catalog";
    }
    const power = () => {
        const slider = menu()?.querySelector('[role="slider"][aria-valuenow]');
        if (!slider)
            return null;
        const min = Number(slider.getAttribute("aria-valuemin")), max = Number(slider.getAttribute("aria-valuemax")), value = Number(slider.getAttribute("aria-valuenow"));
        return Number.isInteger(value) && Number.isInteger(min) && Number.isInteger(max) && min >= 0 && max <= 12 && value >= min && value <= max ? { value, min, max } : null;
    };
    let result = "context";
    // Return only a fixed phase identifier, never provider page contents.
    async function select() {
        while (safe() && (!ready() || trigger().length !== 1))
            await pause(100);
        if (!home())
            return "route";
        const input = composer();
        if (!input)
            return "composer-not-ready";
        if (input.textContent?.trim())
            return "composer-not-empty";
        if (trigger().length !== 1)
            return triggerFailure();
        if (!safe())
            return "deadline";
        if (!ready())
            return "context";
        const matchesRequested = (state) => state?.label === modelChoice && (effortLevel === null || state.effort === effortLevel);
        const passive = selection();
        if (matchesRequested(passive))
            return "confirmed";
        let phase = await reveal();
        if (phase !== "confirmed") {
            // Some native trigger actions can change the selection without mounting
            // a popup. As in the reference, accept only an exact fresh proof of the
            // requested selection; never toggle again after proven drift.
            if (phase === "picker-trigger-changed" && matchesRequested(selection()))
                return "confirmed";
            return phase;
        }
        let rows = choices().filter(row => named(row));
        if (rows.length !== 1)
            return "choice";
        if (rows[0].getAttribute("aria-checked") !== "true") {
            key(rows[0], "Enter");
            await pause(190);
        }
        // Native model list can return straight to the effort panel instead of
        // staying open on the checked model row.
        for (let i = 0; i < 20 && ready() && selection()?.label !== modelChoice; i++)
            await pause(60);
        if (selection()?.label !== modelChoice) {
            phase = await reveal();
            if (phase !== "confirmed")
                return "selection";
            for (let i = 0; i < 20 && ready() && !choices().some(row => named(row) && row.getAttribute("aria-checked") === "true"); i++)
                await pause(60);
            rows = choices().filter(row => named(row) && row.getAttribute("aria-checked") === "true");
            if (rows.length !== 1)
                return "selection";
        }
        if (effortLevel !== null) {
            if (!await close() || !await open())
                return "effort";
            let current = power();
            if (!current || effortLevel < current.min || effortLevel > current.max)
                return "effort";
            for (let i = 0; current.value !== effortLevel && i < 12 && ready(); i++) {
                const slider = menu()?.querySelector('[role="slider"][aria-valuenow]');
                if (!slider)
                    return "effort";
                slider.focus();
                const key = current.value < effortLevel ? "ArrowRight" : "ArrowLeft";
                slider.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
                slider.dispatchEvent(new KeyboardEvent("keyup", { key, code: key, bubbles: true }));
                await pause(160);
                const next = power();
                if (!next || Math.abs(next.value - current.value) !== 1)
                    return "effort";
                current = next;
            }
            if (current.value !== effortLevel)
                return "effort";
        }
        return ready() ? "confirmed" : "context";
    }
    // After insertion, before any send click, read the exact committed
    // provider selection again. This path never opens a menu, changes a
    // preference, or edits the draft. The caller checks the exact draft.
    if (verifyOnly) {
        if (!ready(false))
            return "context";
        const buttons = trigger();
        if (buttons.length !== 1)
            return triggerFailure();
        if (buttons[0].getAttribute("aria-expanded") === "true" || menu())
            return "close";
        const final = pickerState(buttons[0]);
        return !final || final.label !== modelChoice ? "selection" : effortLevel !== null && final.effort !== effortLevel ? "effort" : "confirmed";
    }
    // Hidden Chromium tabs can suspend the picker exit animation. Limit the
    // override to this native picker and remove it when the operation ends.
    const motion = document.createElement("style");
    motion.textContent = '[role="menu"]:has([data-testid="composer-intelligence-picker-content"]),[role="dialog"]:has([data-testid="composer-intelligence-picker-content"]),[role="menu"]:has([data-model-picker-view]),[role="menu"][data-model-picker-view]{animation:none!important}';
    document.head.append(motion);
    try {
        result = await select();
    }
    finally {
        try {
            if (!await close() && result === "confirmed")
                result = "close";
        }
        finally {
            motion.remove();
        }
    }
    if (result !== "confirmed")
        return result;
    if (!ready())
        return "context";
    const final = selection();
    return !final || final.label !== modelChoice ? "selection" : effortLevel !== null && final.effort !== effortLevel ? "effort" : result;
}
