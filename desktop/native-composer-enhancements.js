// This function is serialized into the provider main world so the read-only
// committed model projection can see the same React state as the native picker.
export function decorateNativeComposerEnhancements(update, generation, readSelection) {
    const world = window;
    if (location.origin !== "https://chatgpt.com")
        return;
    if (world.__equinoxComposerEnhancements) {
        world.__equinoxComposerEnhancements.configure(update, generation);
        return;
    }
    let active = false, pathname = "", language = "en", revision = 0;
    let modelButton = null, trigger = null, pickerPair = null;
    let focusRing = null;
    let modelFrame = 0, scrollFrame = 0, modelTimer = 0, modelOpening = 0;
    let catalogWasOpen = false;
    let scroller = null, transcript = null;
    let following = null, lastSend = 0, manualUntil = 0, touchY = null;
    let lastModelRead = 0;
    const eligible = (element) => element.isConnected && element.getClientRects().length > 0 &&
        !element.closest('[hidden],[inert],[aria-hidden="true"],nav,aside');
    const signedInForm = () => {
        const editors = [...document.querySelectorAll('#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],form[data-chatgpt-composer] .ProseMirror[contenteditable="true"][role="textbox"]')].filter(eligible);
        const forms = [...new Set(editors.map(editor => editor.closest("form")).filter((form) => Boolean(form && !form.hasAttribute("data-logged-out") && eligible(form))))];
        return forms.length === 1 ? forms[0] : null;
    };
    const permitted = () => active && location.pathname === pathname &&
        !document.documentElement.hasAttribute("data-equinox-sign-in-required");
    const triggerSelector = 'button[data-codex-intelligence-trigger],button[data-composer-navigation-target="reasoning"]';
    const removeModel = () => {
        modelOpening++;
        catalogWasOpen = false;
        modelButton?.remove();
        modelButton = null;
        trigger?.removeAttribute("data-equinox-effort-picker");
        trigger = null;
        pickerPair?.removeAttribute("data-equinox-picker-pair");
        pickerPair = null;
    };
    const ownedPopup = (button) => {
        if (button.getAttribute("aria-expanded") !== "true")
            return null;
        const id = button.getAttribute("aria-controls"), popup = id ? document.getElementById(id) : null;
        const open = (node) => eligible(node) && !node.closest('[data-state="closed"]');
        if (popup?.matches('[role="menu"],[role="dialog"]') && open(popup))
            return popup;
        const panels = [...document.querySelectorAll('[data-testid="composer-intelligence-picker-content"],[data-model-picker-view]')].filter(open);
        const popups = [...new Set(panels.map(panel => panel.closest('[role="menu"],[role="dialog"]')).filter((node) => Boolean(node && open(node))))];
        return popups.length === 1 ? popups[0] : null;
    };
    function openCatalog(event) {
        if (!event.isTrusted || !permitted() || !trigger || !modelButton || trigger.disabled || trigger.getAttribute("aria-disabled") === "true")
            return;
        const target = trigger, button = modelButton, request = ++modelOpening;
        const closeOnly = (event.detail > 0 && catalogWasOpen) || target.getAttribute("aria-expanded") === "true";
        catalogWasOpen = false;
        if (closeOnly) {
            // An outside pointerdown may already have dismissed the native popup.
            // Never reopen it during the click from that same pointer gesture.
            if (target.getAttribute("aria-expanded") === "true")
                target.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, bubbles: true, cancelable: true }));
            return;
        }
        if (target.getAttribute("aria-expanded") !== "true") {
            // Radix's native trigger opens on pointerdown. Do not change any model
            // ourselves; only open its account-provided catalog view.
            target.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, bubbles: true, cancelable: true }));
        }
        const until = performance.now() + 1200;
        const reveal = () => {
            if (request !== modelOpening || !permitted() || target !== trigger || !target.isConnected || !button.isConnected)
                return;
            const popup = ownedPopup(target);
            if (popup) {
                const choices = [...popup.querySelectorAll('[role="menuitemradio"]')].filter(node => eligible(node) && !node.closest('[data-state="closed"]'));
                if (choices.length)
                    return;
                const toggles = [...popup.querySelectorAll('[data-model-picker-view-toggle],[role="menuitem"][aria-expanded]')].filter(eligible);
                if (toggles.length === 1) {
                    toggles[0].click();
                    return;
                }
            }
            if (performance.now() < until)
                window.setTimeout(reveal, 60);
            else if (target.getAttribute("aria-expanded") !== "true")
                button.focus({ preventScroll: true });
        };
        reveal();
    }
    function syncFocusRing() {
        const body = permitted() ? signedInForm()?.querySelector('[data-composer-body]') : null;
        // Modern provider layouts paint and clip the surface on the parent,
        // not the semantic body. Use that same surface for the foreground ring.
        const surface = body?.parentElement?.matches('[data-composer-layout][data-composer-radius-variant]')
            ? body.parentElement : body;
        if (focusRing && focusRing.parentElement === surface && focusRing.isConnected)
            return;
        focusRing?.remove();
        focusRing = null;
        if (!surface)
            return;
        focusRing = document.createElement("span");
        focusRing.setAttribute("data-equinox-composer-focus-ring", "");
        focusRing.setAttribute("aria-hidden", "true");
        surface.append(focusRing);
    }
    function syncModel() {
        modelFrame = 0;
        lastModelRead = performance.now();
        if (!permitted()) {
            // The provider can commit its URL before the host sees the navigation.
            // Preserve a still-connected pair until the new route is configured.
            if (!active || document.documentElement.hasAttribute("data-equinox-sign-in-required")) {
                removeModel();
                syncFocusRing();
            }
            return;
        }
        syncFocusRing();
        // Radix can mark the composer inert/aria-hidden while its own popup is
        // open. Keep the anchor and its label until that exact popup closes.
        if (trigger?.isConnected && modelButton?.isConnected && trigger.getAttribute("aria-expanded") === "true") {
            modelButton.setAttribute("aria-expanded", "true");
            return;
        }
        const form = signedInForm();
        if (!form) {
            removeModel();
            return;
        }
        const candidates = [...form.querySelectorAll(triggerSelector)].filter(eligible);
        if (!candidates.length)
            candidates.push(...[...document.querySelectorAll(triggerSelector)]
                .filter(button => eligible(button) && !button.closest('[data-turn-key]')));
        // Previous provider picker variants may expose only a menu trigger with
        // a committed model owner. Never guess from button text such as "High".
        const buttons = candidates.length === 1 ? candidates : candidates.length ? [] :
            [...form.querySelectorAll('button[aria-haspopup="menu"]')]
                .filter(button => eligible(button) && Boolean(readSelection(button)));
        if (buttons.length !== 1) {
            removeModel();
            return;
        }
        const target = buttons[0], selection = readSelection(target);
        const label = selection?.label;
        if (!label || label.length > 80 || !target.parentElement) {
            removeModel();
            return;
        }
        if (trigger !== target || !modelButton?.isConnected || pickerPair !== target.parentElement) {
            removeModel();
            trigger = target;
            pickerPair = target.parentElement;
            pickerPair.setAttribute("data-equinox-picker-pair", "");
            modelButton = document.createElement("button");
            modelButton.type = "button";
            modelButton.setAttribute("data-equinox-model-picker", "");
            modelButton.setAttribute("aria-haspopup", "menu");
            modelButton.addEventListener("click", openCatalog);
            modelButton.append(document.createElement("span"));
            target.before(modelButton);
            target.setAttribute("data-equinox-effort-picker", "");
        }
        const display = label;
        const text = modelButton.firstElementChild;
        if (text && text.textContent !== display)
            text.textContent = display;
        const title = (language === "tr" ? "Model seç: " : "Choose model: ") + display;
        if (modelButton.title !== title)
            modelButton.title = title;
        modelButton.setAttribute("aria-label", title);
        modelButton.setAttribute("aria-expanded", target.getAttribute("aria-expanded") === "true" ? "true" : "false");
        const control = target.getAttribute("aria-controls");
        if (control)
            modelButton.setAttribute("aria-controls", control);
        else
            modelButton.removeAttribute("aria-controls");
        modelButton.disabled = target.disabled || target.getAttribute("aria-disabled") === "true";
    }
    function refreshModel() {
        if (modelFrame)
            cancelAnimationFrame(modelFrame);
        if (modelTimer)
            window.clearTimeout(modelTimer);
        modelFrame = modelTimer = 0;
        syncModel();
    }
    function scheduleModel() {
        if (!active || modelFrame || modelTimer)
            return;
        const delay = Math.max(0, 150 - (performance.now() - lastModelRead));
        if (delay > 0)
            modelTimer = window.setTimeout(() => { modelTimer = 0; scheduleModel(); }, delay);
        else
            modelFrame = requestAnimationFrame(syncModel);
    }
    const bottomDistance = (element) => Math.max(0, element.scrollHeight - element.clientHeight - element.scrollTop);
    const nearBottom = (element) => bottomDistance(element) <= 96;
    const resize = new ResizeObserver(() => scheduleScroll());
    function onScroll() {
        if (!scroller)
            return;
        if (bottomDistance(scroller) <= 8 && performance.now() >= manualUntil)
            following = true;
        else if (performance.now() < manualUntil && !nearBottom(scroller))
            following = false;
    }
    function resolveScroll() {
        const route = /^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/([A-Za-z0-9-]{8,160})\/?$/u.exec(pathname);
        // Retain the actual transcript viewport during ordinary streaming.
        // Re-discover only when a provider navigation replaces the subtree.
        if (scroller?.isConnected && transcript?.isConnected && scroller.contains(transcript))
            return;
        const containers = [...document.querySelectorAll('[data-chatgpt-conversation-selection-target]')].filter(eligible);
        const matches = containers.filter(node => !route || node.getAttribute("data-chatgpt-conversation-selection-target") === route[1]);
        if (containers.length && matches.length !== 1) {
            scroller?.removeEventListener("scroll", onScroll);
            resize.disconnect();
            scroller = null;
            transcript = null;
            return;
        }
        const turns = containers.length ? [] : [...document.querySelectorAll('[data-turn-key],[data-message-author-role]')].filter(eligible);
        const body = matches.length === 1 ? matches[0] : turns.at(-1) ?? null;
        let next = body?.closest(".thread-scroll-container") ?? null;
        if (!next && body) {
            for (let parent = body.parentElement, depth = 0; parent && parent !== document.body && depth < 12; parent = parent.parentElement, depth++) {
                if (/^(auto|scroll)$/u.test(getComputedStyle(parent).overflowY) && parent.clientHeight > 0) {
                    next = parent;
                    break;
                }
            }
        }
        if (!next && matches.length === 0) {
            const candidates = [...document.querySelectorAll(".thread-scroll-container")].filter(node => eligible(node) && node.querySelector('[data-turn-key],[data-message-author-role]'));
            if (candidates.length === 1)
                next = candidates[0];
        }
        if (next === scroller && body === transcript)
            return;
        scroller?.removeEventListener("scroll", onScroll);
        resize.disconnect();
        scroller = next;
        transcript = body ?? null;
        if (scroller) {
            if (following === null)
                following = nearBottom(scroller);
            scroller.addEventListener("scroll", onScroll, { passive: true });
            resize.observe(scroller);
            // The virtualized transcript can grow without changing the viewport.
            if (transcript && transcript !== scroller)
                resize.observe(transcript);
        }
    }
    function syncScroll() {
        scrollFrame = 0;
        if (!permitted() || trigger?.getAttribute("aria-expanded") === "true")
            return;
        resolveScroll();
        if (!scroller?.isConnected || !following || performance.now() < manualUntil)
            return;
        if (bottomDistance(scroller) > 2)
            scroller.scrollTo({ top: scroller.scrollHeight, behavior: "instant" });
    }
    function scheduleScroll() {
        if (active && !scrollFrame)
            scrollFrame = requestAnimationFrame(syncScroll);
    }
    function pauseFollow() {
        if (!active)
            return;
        following = false;
        manualUntil = performance.now() + 220;
        if (scrollFrame) {
            cancelAnimationFrame(scrollFrame);
            scrollFrame = 0;
        }
    }
    function onWheel(event) {
        if (!event.isTrusted || !scroller || !(event.target instanceof Node) || !scroller.contains(event.target))
            return;
        if (event.deltaY < 0)
            pauseFollow();
        else if (event.deltaY > 0) {
            manualUntil = 0;
            if (bottomDistance(scroller) <= 8) {
                following = true;
                scheduleScroll();
            }
        }
    }
    function onTouchStart(event) { touchY = event.touches[0]?.clientY ?? null; }
    function onTouchMove(event) {
        const y = event.touches[0]?.clientY;
        if (event.isTrusted && scroller && event.target instanceof Node && scroller.contains(event.target) &&
            typeof y === "number" && touchY !== null && y - touchY > 4)
            pauseFollow();
        touchY = y ?? null;
    }
    function onPointer(event) {
        if (!event.isTrusted || !scroller || event.target !== scroller)
            return;
        const rect = scroller.getBoundingClientRect();
        if (event.clientX >= rect.right - 18 || event.clientX <= rect.left + 18)
            pauseFollow();
    }
    function onKey(event) {
        if (!event.isTrusted || !(event.target instanceof Element) || event.target.closest('[contenteditable="true"],input,textarea,select,button,[role="slider"]') ||
            !scroller || !(event.target === document.body || scroller.contains(event.target)))
            return;
        if (["PageUp", "Home", "ArrowUp"].includes(event.key))
            pauseFollow();
        else if (event.key === "End") {
            manualUntil = 0;
            following = true;
            scheduleScroll();
        }
    }
    function onSend(event) {
        if (!active || !event.isTrusted || !(event.target instanceof Element))
            return;
        const form = signedInForm();
        if (!form)
            return;
        const sendSelector = 'button[data-testid="send-button"],button#composer-submit-button[type="submit"]:not([data-testid="stop-button"]),[data-composer-body] button.bg-composer-primary[type="submit"]';
        const key = event instanceof KeyboardEvent && event.key === "Enter" && !event.isComposing && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey &&
            event.target.closest('[contenteditable="true"][role="textbox"],#prompt-textarea') && form.contains(event.target) &&
            [...form.querySelectorAll(sendSelector)].some(button => !button.disabled && button.getAttribute('aria-disabled') !== 'true' && eligible(button));
        const send = event.type === "submit" ? event.target === form : event.type === "keydown" ? key :
            Boolean(event.target.closest(sendSelector)?.closest("form") === form);
        if (!send)
            return;
        lastSend = performance.now();
        manualUntil = 0;
        following = true;
        scheduleScroll();
    }
    // Observe provider changes and our inline activity rows, including iframe
    // result replacement. No periodic transcript scan when the view is hidden.
    const observer = new MutationObserver(records => {
        if (!active)
            return;
        scheduleScroll();
        // The renderer observes a same-document route change before the main
        // process can deliver its corresponding configuration. Reconcile locally
        // using the actual route, never a guessed model selection.
        if (location.pathname !== pathname) {
            configure({ pathname: location.pathname, language }, revision);
            return;
        }
        // A replacement composer may mount in several React commits. Refresh
        // immediately on the new form/editor/trigger, even if a previous batch
        // already removed our pair. Ordinary model-state reads remain throttled.
        const mountSelector = 'form[data-chatgpt-composer],#prompt-textarea,[data-composer-markdown][contenteditable="true"],' + triggerSelector;
        if (permitted() && ((trigger && (!trigger.isConnected || !modelButton?.isConnected || pickerPair !== trigger.parentElement)) ||
            ((!trigger || !modelButton?.isConnected) && records.some(record => record.type === "childList" &&
                [...record.addedNodes].some(node => node instanceof Element &&
                    (node.matches(mountSelector) || node.querySelector(mountSelector))))))) {
            refreshModel();
            return;
        }
        if (!trigger?.isConnected || !modelButton?.isConnected || records.some(record => {
            const target = record.target instanceof Element ? record.target : record.target.parentElement;
            return Boolean(target && !target.closest("[data-equinox-model-picker]") &&
                (target.closest('form[data-chatgpt-composer],[role="menu"],[data-model-picker-view]') ||
                    [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element &&
                        (node.matches('form[data-chatgpt-composer],[role="menu"]') || node.querySelector('form[data-chatgpt-composer],[role="menu"]')))));
        }))
            scheduleModel();
    });
    function configure(next, nextGeneration) {
        if (nextGeneration < revision || next && next.pathname !== location.pathname)
            return;
        revision = nextGeneration;
        if (next && pathname !== next.pathname) {
            const sending = lastSend > 0 && performance.now() - lastSend < 15000 &&
                !/\/c\//u.test(pathname) && /\/c\//u.test(next.pathname);
            following = sending ? true : null;
            manualUntil = 0;
            pathname = next.pathname;
            scroller?.removeEventListener("scroll", onScroll);
            scroller = null;
            transcript = null;
            resize.disconnect();
            // Keep connected controls while the SPA swaps its composer. syncModel
            // reuses the exact surviving trigger or replaces it before paint.
            if (!trigger?.isConnected || !modelButton?.isConnected)
                removeModel();
        }
        active = Boolean(next);
        if (next)
            language = next.language;
        observer.disconnect();
        if (!active) {
            if (modelFrame)
                cancelAnimationFrame(modelFrame);
            if (scrollFrame)
                cancelAnimationFrame(scrollFrame);
            if (modelTimer)
                window.clearTimeout(modelTimer);
            modelFrame = scrollFrame = modelTimer = 0;
            removeModel();
            focusRing?.remove();
            focusRing = null;
            resize.disconnect();
            scroller?.removeEventListener("scroll", onScroll);
            scroller = null;
            transcript = null;
            return;
        }
        observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true,
            attributeFilter: ["aria-expanded", "aria-checked", "aria-disabled", "data-selected-reasoning-effort", "data-model-picker-view", "data-state", "data-logged-out", "src", "hidden"] });
        refreshModel();
        scheduleScroll();
    }
    document.addEventListener("wheel", onWheel, { capture: true, passive: true });
    document.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    document.addEventListener("touchmove", onTouchMove, { capture: true, passive: true });
    window.addEventListener("pointerdown", event => {
        catalogWasOpen = Boolean(event.isTrusted && permitted() && modelButton && event.target instanceof Node &&
            modelButton.contains(event.target) && trigger?.getAttribute("aria-expanded") === "true");
    }, true);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("keydown", onSend, true);
    document.addEventListener("click", onSend, true);
    document.addEventListener("submit", onSend, true);
    world.__equinoxComposerEnhancements = { generation, configure };
    configure(update, generation);
}
