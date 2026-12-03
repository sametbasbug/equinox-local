// Native equivalent of the existing Browser model-picker operation.
// Explicit model/effort requests must be confirmed by provider controls;
// there is no silent fallback to a different model.
export async function selectNativeWorkerModel(modelChoice, effortLevel, expiresAt) {
    const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    const safe = () => location.origin === "https://chatgpt.com" && location.pathname === "/" && !location.search && !location.hash && Date.now() < expiresAt;
    const visible = (element) => Boolean(element.getClientRects().length);
    const normalize = (value) => value.replace(/\s+/gu, " ").trim();
    const menu = () => [...document.querySelectorAll('[role="menu"]')].find(x => visible(x) && x.querySelector('[data-model-picker-view]'));
    const trigger = () => [...document.querySelectorAll("button")].filter(b => visible(b) &&
        (b.getAttribute("data-composer-navigation-target") === "reasoning" || /model/i.test(b.getAttribute("aria-label") || "")));
    const ready = () => {
        const composer = document.querySelector('#prompt-textarea[contenteditable="true"],[data-composer-markdown][contenteditable="true"][role="textbox"]');
        return safe() && composer && visible(composer) && !composer.innerText.trim() && !composer.closest("form")?.hasAttribute("data-logged-out") &&
            !composer.closest("form")?.querySelector('span[class*="group/composer-attachment"],[data-testid*="attachment-preview"],[data-testid*="file-chip"],[data-testid*="image-preview"]') &&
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
        for (let i = 0; i < 12 && !menu() && safe(); i++)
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
    const choices = () => [...(menu()?.querySelectorAll('[role="menuitemradio"]') || [])].filter(x => !x.closest('[inert],[aria-hidden="true"]'));
    async function reveal() {
        if (!await open())
            return false;
        const toggle = menu()?.querySelector('[data-model-picker-view-toggle]');
        if (toggle && menu()?.querySelector('[role="menuitemradio"]')?.closest("[inert]")) {
            toggle.click();
            await pause(150);
        }
        return Boolean(menu() && ready());
    }
    const power = () => {
        const slider = menu()?.querySelector('[role="slider"][aria-valuenow]');
        if (!slider)
            return null;
        const min = Number(slider.getAttribute("aria-valuemin")), max = Number(slider.getAttribute("aria-valuemax")), value = Number(slider.getAttribute("aria-valuenow"));
        return Number.isInteger(value) && Number.isInteger(min) && Number.isInteger(max) && min >= 0 && max <= 12 && value >= min && value <= max ? { value, min, max } : null;
    };
    let confirmed = false;
    try {
        for (let i = 0; i < 35 && safe() && (!ready() || trigger().length !== 1); i++)
            await pause(100);
        if (!await reveal())
            return false;
        let rows = choices().filter(row => normalize(row.innerText) === modelChoice);
        if (rows.length !== 1)
            return false;
        if (rows[0].getAttribute("aria-checked") !== "true") {
            rows[0].click();
            await pause(190);
        }
        if (!await reveal())
            return false;
        rows = choices().filter(row => normalize(row.innerText) === modelChoice && row.getAttribute("aria-checked") === "true");
        if (rows.length !== 1)
            return false;
        if (effortLevel !== null) {
            if (!await close() || !await open())
                return false;
            let current = power();
            if (!current || effortLevel < current.min || effortLevel > current.max)
                return false;
            for (let i = 0; current.value !== effortLevel && i < 12 && ready(); i++) {
                const slider = menu()?.querySelector('[data-reasoning-slider]');
                if (!slider)
                    return false;
                slider.focus();
                const key = current.value < effortLevel ? "ArrowRight" : "ArrowLeft";
                slider.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
                slider.dispatchEvent(new KeyboardEvent("keyup", { key, code: key, bubbles: true }));
                await pause(160);
                const next = power();
                if (!next || Math.abs(next.value - current.value) !== 1)
                    return false;
                current = next;
            }
            if (current.value !== effortLevel)
                return false;
        }
        confirmed = Boolean(ready());
    }
    finally {
        confirmed = await close() && confirmed;
    }
    return confirmed && Boolean(ready());
}
