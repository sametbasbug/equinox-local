// Native equivalent of the existing Browser model-picker operation.
// Explicit model/effort requests must be confirmed by provider controls;
// there is no silent fallback to a different model.
export async function selectNativeWorkerModel(modelChoice, effortLevel, expiresAt) {
    const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    const safe = () => location.origin === "https://chatgpt.com" && location.pathname === "/" && !location.search && !location.hash && Date.now() < expiresAt;
    const visible = (element) => {
        const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
        return element.isConnected && rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
    };
    const normalize = (value) => value.replace(/\s+/gu, " ").trim();
    const menu = () => [...document.querySelectorAll('[role="menu"]')].find(x => visible(x) && x.querySelector('[data-model-picker-view]'));
    const composer = () => {
        const nodes = [...document.querySelectorAll('#prompt-textarea[contenteditable="true"][role="textbox"],[data-composer-markdown][contenteditable="true"][role="textbox"],form[data-chatgpt-composer] .ProseMirror[contenteditable="true"][role="textbox"]')].filter(visible);
        return nodes.length === 1 ? nodes[0] : null;
    };
    const trigger = () => {
        const form = composer()?.closest("form");
        const buttons = [...(form ?? document).querySelectorAll("button")].filter(visible);
        const exact = buttons.filter(b => b.getAttribute("data-composer-navigation-target") === "reasoning");
        return exact.length ? exact : buttons.filter(b => /model/i.test(b.getAttribute("aria-label") || ""));
    };
    const ready = () => {
        const input = composer();
        return safe() && input && !input.textContent?.trim() && !input.closest("form")?.hasAttribute("data-logged-out") &&
            !input.closest("form")?.querySelector('span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"]') &&
            ![...document.querySelectorAll('[data-testid="stop-button"]')].some(visible) &&
            !document.querySelector('[data-turn-key],[data-message-author-role="user"]');
    };
    async function open() {
        if (!ready())
            return false;
        if (menu())
            return true;
        const buttons = trigger();
        if (buttons.length !== 1)
            return false;
        buttons[0].click();
        for (let i = 0; i < 25 && !menu() && safe(); i++)
            await pause(60);
        return Boolean(menu() && ready());
    }
    const close = async () => {
        const value = menu();
        if (!value)
            return true;
        value.focus();
        value.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        for (let i = 0; i < 12 && menu(); i++)
            await pause(60);
        return !menu();
    };
    const choices = () => [...(menu()?.querySelectorAll('[role="menuitemradio"]') || [])].filter(x => visible(x) && !x.closest('[inert],[aria-hidden="true"]'));
    async function reveal() {
        if (!await open())
            return "picker";
        if (!choices().length) {
            const toggle = menu()?.querySelector('[data-model-picker-view-toggle]');
            if (toggle && visible(toggle) && !toggle.closest('[inert],[aria-hidden="true"]'))
                toggle.click();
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
        if (!ready())
            return "context";
        let phase = await reveal();
        if (phase !== "confirmed")
            return phase;
        let rows = choices().filter(row => normalize(row.innerText) === modelChoice);
        if (rows.length !== 1)
            return "choice";
        if (rows[0].getAttribute("aria-checked") !== "true") {
            rows[0].click();
            await pause(190);
        }
        phase = await reveal();
        if (phase !== "confirmed")
            return "selection";
        for (let i = 0; i < 20 && ready() && !choices().some(row => normalize(row.innerText) === modelChoice && row.getAttribute("aria-checked") === "true"); i++)
            await pause(60);
        rows = choices().filter(row => normalize(row.innerText) === modelChoice && row.getAttribute("aria-checked") === "true");
        if (rows.length !== 1)
            return "selection";
        if (effortLevel !== null) {
            if (!await close() || !await open())
                return "effort";
            let current = power();
            if (!current || effortLevel < current.min || effortLevel > current.max)
                return "effort";
            for (let i = 0; current.value !== effortLevel && i < 12 && ready(); i++) {
                const slider = menu()?.querySelector('[data-reasoning-slider]');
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
    try {
        result = await select();
    }
    finally {
        if (!await close() && result === "confirmed")
            result = "close";
    }
    return result === "confirmed" && !ready() ? "context" : result;
}
