export const TEMPORARY_HOME = "https://chatgpt.com/?temporary-chat=true";
export function hasTemporaryMarker(value) {
    if (typeof value !== "string")
        return false;
    try {
        const u = new URL(value);
        return u.origin === "https://chatgpt.com" && u.searchParams.has("temporary-chat");
    }
    catch {
        return false;
    }
}
// Strictly local ephemeral classification. Never use this as an ordinary
// conversation, worker/task identity, recoverable URL or persisted tab URL.
export function exactTemporaryHome(value) { return value === TEMPORARY_HOME; }
// Privacy is the exact private route, reciprocal off control and both
// actual visible disclosures, not the presentational heading's markup or
// wording. Keep the evidence independent of the editor and ordinary UI.
export function temporaryHomePrivacyEvidence(scope, visible) {
    if (location.href !== "https://chatgpt.com/?temporary-chat=true")
        return "toggle";
    const normalize = (s) => s.replace(/\s+/gu, " ").trim();
    const buttons = scope.querySelectorAll('[data-testid="app-shell-header-context-menu-surface"] button');
    const off = Array.from(buttons).filter(n => visible(n) && ["Geçici sohbeti kapat", "Turn off temporary chat"].includes(n.getAttribute("aria-label") ?? ""));
    if (buttons.length > 16 || off.length !== 1 || !(off[0] instanceof HTMLButtonElement) || off[0].type !== "button" || off[0].form || off[0].disabled || off[0].getAttribute("aria-disabled") === "true")
        return "toggle";
    // Provider privacy copy may be extended with additional clauses, UI
    // links or inline presentation. Only exact positive privacy statements
    // in the visible blank-surface copy count; never infer from a heading.
    const canonical = (text) => normalize(text).replace(/[’‘]/gu, "'").toLocaleLowerCase("en");
    // Actual current blank private surface (observed, not an inferred
    // translation): the history disclaimer uses "it" and no terminal mark,
    // and the retention sentence begins "For safety,". It may be one
    // visible owner or two adjacent owners. Admit only that exact wording.
    const actualNotice = "this chat can reference memory, plugins, and custom instructions, but it won't appear in your history";
    const actualRetention = "for safety, we may keep a copy of this chat for up to 30 days.";
    const actualPair = (value) => value === actualNotice + " " + actualRetention || value === actualNotice + ". " + actualRetention;
    const notice = (text) => {
        const value = canonical(text);
        if (value === actualNotice || value === actualNotice + "." || actualPair(value))
            return true;
        // Conditional or contradictory disclosure is never positive evidence.
        if (/\b(?:unless|until|except|after|may appear|will appear|can appear|not private)\b/u.test(value) || /(?:hariç|dışında|sonrasında|görünebilir|görünecek|gizli değil)/u.test(value))
            return false;
        return /(?:^|[.!?]\s+|,?\s+but\s+)(?:this (?:temporary )?chat|temporary chats?)?\s*(?:won't|will not|does not|do not|don't|doesn't)\s+(?:appear|show up)\s+in\s+(?:your\s+|the\s+)?(?:chat\s+|conversation\s+)?history(?:[.,;!?]|\s+(?:and|or|nor)\b|$)/u.test(value) ||
            /(?:^|[.!?]\s+|,?\s+ancak\s+|,?\s+ama\s+)(?:bu (?:geçici )?sohbet(?:ler)?\s+)?(?:sohbet |konuşma )?geçmişin(?:de|izde|deki sohbetlerde)\s+(?:görünmez|yer almaz|gösterilmez)(?:[.,;!?]|\s+ve\b|$)/u.test(value);
    };
    const retention = (text) => {
        const value = canonical(text);
        if (value === actualRetention || actualPair(value))
            return true;
        return /(?:^|[.!?]\s+)for safety purposes,?\s+(?:we may|we might)\s+(?:keep|retain)\s+a copy of this chat\s+for up to 30 days(?:[.!?]|$)/u.test(value) ||
            /(?:^|[.!?]\s+)güvenlik (?:nedeniyle|amacıyla|amaçlı olarak),?\s+bu sohbetin bir kopyasını\s+30 güne kadar\s+saklayabiliriz(?:[.!?]|$)/u.test(value);
    };
    const candidates = scope.querySelectorAll('p,div,span');
    if (candidates.length > 4096)
        return "notice";
    const exact = (match) => {
        const matches = Array.from(candidates).filter(n => {
            // Only actual rendered blank-surface static copy. A link or icon
            // alongside a sentence is not authority to click it, and hidden
            // text cannot establish either privacy statement.
            if (!(n instanceof HTMLElement) || !visible(n) || n.closest('header,form,[data-message-author-role],[data-turn-transcript]') ||
                n.querySelector('button,input,textarea,select,[role="button"],[contenteditable],iframe,script,style,template'))
                return false;
            const text = normalize(n.innerText);
            if (text.length > 500 || !match(text))
                return false;
            if (text === normalize(n.textContent ?? ""))
                return true;
            // The observed provider may split the two public sentences into
            // block elements: innerText inserts their visible line break while
            // textContent concatenates the nodes. Reprove only the exact observed
            // copy with actual visible text ranges rather than reading hidden text.
            const value = canonical(text);
            if (value !== actualNotice && value !== actualNotice + "." && value !== actualRetention && !actualPair(value))
                return false;
            const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), parts = [];
            let scanned = 0;
            for (let child = walker.nextNode(); child; child = walker.nextNode()) {
                if (++scanned > 64)
                    return false;
                const parent = child.parentElement, content = child.textContent ?? "";
                if (!content.trim() || !parent || !visible(parent))
                    continue;
                const range = document.createRange();
                range.selectNodeContents(child);
                if (!Array.from(range.getClientRects()).some(r => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight))
                    return false;
                parts.push(content);
            }
            return normalize(parts.join("")) === text || normalize(parts.join(" ")) === text;
        });
        return matches.filter(n => !matches.some(m => m !== n && n.contains(m))).length === 1;
    };
    if (!exact(notice))
        return "notice";
    if (!exact(retention))
        return "retention";
    return "blank";
}
// Bounded public privacy copy from the exact blank private surface. This
// never admits sending and is not a transcript, draft, link or account
// metadata. It explains why a changed static disclosure was not verified.
export function temporaryHomeDisclosureCopy(scope, visible) {
    if (location.href !== "https://chatgpt.com/?temporary-chat=true")
        return [];
    const nodes = scope.querySelectorAll('p,div,span,h1,h2,h3');
    if (nodes.length > 4096)
        return [];
    const candidates = Array.from(nodes).filter(n => {
        if (!(n instanceof HTMLElement) || !visible(n) || n.closest('header,form,[data-message-author-role],[data-turn-transcript],nav,[role="navigation"]') ||
            n.querySelector('button,input,textarea,select,[role="button"],[contenteditable],iframe,script,style,template'))
            return false;
        const text = n.innerText.replace(/\s+/gu, " ").trim();
        return text.length >= 20 && text.length <= 360 && !/https?:|www\.|@|[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/iu.test(text) &&
            /^(?:this (?:temporary )?chat|temporary chats?|for (?:your )?safety|you are in a temporary chat|bu (?:geçici )?sohbet|geçici sohbet(?:ler)?|güvenlik (?:nedeniyle|amacıyla|için))\b/iu.test(text) &&
            /(?:history|memory|memories|retain|30 days|geçmiş|bellek|sakla|30 gün)/iu.test(text);
    });
    const unique = [...new Set(candidates.filter(n => !candidates.some(m => m !== n && n.contains(m))).map(n => n.innerText.replace(/\s+/gu, " ").trim()))];
    return unique.length <= 3 ? unique : [];
}
function temporaryPage(operation, expires, privacyEvidence, disclosureCopy) {
    const no = (stage) => ({ ok: false, stage });
    const yes = (stage) => ({ ok: true, stage });
    const url = operation === "open" ? "https://chatgpt.com/" : "https://chatgpt.com/?temporary-chat=true";
    if (location.href !== url || Date.now() >= expires)
        return no("route");
    const visible = (n) => {
        if (!n.isConnected || n.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        const rect = n.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0)
            return false;
        for (let p = n, depth = 0; p && depth < 24; p = p.parentElement, depth++) {
            const css = getComputedStyle(p);
            if (css.display === "none" || css.visibility !== "visible" || Number(css.opacity) === 0)
                return false;
        }
        return true;
    };
    const clean = (s) => s.replace(/\s+/gu, " ").trim();
    const main = document.querySelectorAll('main[data-app-shell-main-surface="browser"]');
    const contexts = document.querySelectorAll('[data-testid="app-shell-header-context-menu-surface"]');
    const header = contexts[0]?.closest("header");
    if (main.length !== 1 || contexts.length !== 1 || !header || header.parentElement !== main[0] || !visible(header) || !visible(contexts[0]) ||
        document.querySelector('form[data-logged-out]') || Array.from(document.querySelectorAll('[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"],iframe,[data-testid*="approval"]')).some(visible))
        return no("header");
    const names = operation === "open" ? ["Geçici sohbet", "Geçici sohbeti aç", "Temporary chat", "Turn on temporary chat"] : ["Geçici sohbeti kapat", "Turn off temporary chat"];
    const matches = Array.from(header.querySelectorAll('button')).filter(n => names.includes(n.getAttribute("aria-label") ?? ""));
    const button = matches[0];
    if (matches.length !== 1 || !(button instanceof HTMLButtonElement) || !contexts[0].contains(button) || !visible(button) || button.type !== "button" || button.disabled || button.form || button.getAttribute("aria-disabled") === "true" ||
        button.hasAttribute("aria-haspopup") || button.hasAttribute("aria-labelledby") || button.hasAttribute("aria-controls") || button.hasAttribute("aria-owns") || button.hasAttribute("data-disabled") ||
        button.hasAttribute("title") && !names.includes(button.getAttribute("title") ?? "") || clean(button.innerText) && !names.includes(clean(button.innerText)) ||
        button.closest('a,area,[href],[target],form,[role="link"],[form],[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]') || button.querySelector('button,a,area,input,select,textarea,[role="button"],[role="link"]'))
        return no("toggle");
    const forms = document.querySelectorAll('form[data-chatgpt-composer]'), editors = document.querySelectorAll('[contenteditable="true"],textarea');
    const form = forms[0], editor = editors[0];
    // The privacy identity is established independently by the exact URL,
    // reciprocal off toggle, heading and notices. Some provider versions
    // retain the ordinary editor's accessible name in a private document.
    const editorNames = operation === "open" ? ["ChatGPT'ye sor", "Ask ChatGPT"] : ["ChatGPT'ye sor Geçici sohbet", "Ask ChatGPT Temporary chat", "ChatGPT'ye sor", "Ask ChatGPT"];
    if (forms.length !== 1 || editors.length !== 1 || !(form instanceof HTMLFormElement) || !(editor instanceof HTMLElement) || !main[0].contains(form) || !form.contains(editor))
        return no("composer-shape-" + Math.min(9, forms.length) + "-" + Math.min(9, editors.length));
    if (form.getAttribute("data-composer-placement") !== "home" || form.getAttribute("data-thread-find-composer") !== "true" || !editor.matches('[data-composer-markdown][role="textbox"][aria-multiline="true"]'))
        return no("composer-owner");
    const editorName = editor.getAttribute("aria-label") ?? "";
    // An exact blank private document has its own positive privacy proof
    // below. Its single owned composer does not rely on a localized label
    // to identify the field. Keep the normal-home entry and Work exclusion.
    if (operation === "open" ? !editorNames.includes(editorName) : ["ChatGPT ile çalış", "Work with ChatGPT"].includes(editorName))
        return no("composer-name");
    if (!visible(editor))
        return no("composer-paint");
    if ((editor.textContent ?? "").replace(/[\s\u200b]/gu, "") || editor.innerText.replace(/[\s\u200b]/gu, "") ||
        editor.querySelector('a,img,video,audio,canvas,svg,iframe,input,textarea,[contenteditable],[data-inline-selection-pill],[app-mention-name]'))
        return no("composer-draft");
    if (Array.from(document.querySelectorAll('input[type="file"]')).some(n => !(n instanceof HTMLInputElement) || !n.files || n.files.length > 0))
        return no("composer-files");
    if (form.querySelector('[aria-busy="true"],[data-testid*="attachment"],[data-testid*="file-chip"],[data-testid*="upload-progress"],[class*="composer-attachment"],[data-testid="stop-button"],[data-system-hint-type],[data-inline-selection-pill],[app-mention-name]') ||
        Array.from(form.querySelectorAll('button,[role="button"],[role="switch"]')).some(n => ["aria-pressed", "aria-selected", "aria-checked"].some(attr => n.getAttribute(attr) === "true")))
        return no("composer-controls");
    if (document.querySelector('[data-message-author-role],[data-accepted-prompt-id]'))
        return no("composer-history");
    if (operation === "blank") {
        const privacy = privacyEvidence(main[0], visible);
        return privacy === "blank" ? yes("blank") : privacy === "notice" || privacy === "retention" ? { ...no(privacy), privacyCopy: disclosureCopy(main[0], visible) } : no(privacy);
    }
    if (Date.now() >= expires || location.href !== url)
        return no("route");
    button.click();
    return yes("dispatched");
}
export async function temporaryProbe(contents, operation, stillSelected, diagnose = () => { }) {
    if (contents.isDestroyed() || contents.isLoadingMainFrame() || !stillSelected() || contents.getURL() !== (operation === "open" ? "https://chatgpt.com/" : TEMPORARY_HOME)) {
        diagnose("admission");
        return false;
    }
    const expires = Date.now() + 1500;
    let timer;
    try {
        const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(1021, [{ code: `(${temporaryPage.toString()})(${JSON.stringify(operation)},${expires},(${temporaryHomePrivacyEvidence.toString()}),(${temporaryHomeDisclosureCopy.toString()}))` }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), Math.max(1, expires - Date.now())); })]);
        const stages = ["route", "header", "toggle", "composer", "heading", "notice", "retention", "blank", "dispatched"];
        const current = !contents.isDestroyed() && stillSelected();
        const copy = current && operation === "blank" && result && (result.stage === "notice" || result.stage === "retention") && Array.isArray(result.privacyCopy) && result.privacyCopy.length <= 3 && result.privacyCopy.every(v => typeof v === "string" && v.length >= 20 && v.length <= 360 && !/https?:|www\.|@|[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/iu.test(v)) ? result.privacyCopy : undefined;
        diagnose(current && result && (stages.includes(result.stage) || /^composer-(?:shape-[0-9]-[0-9]|owner|name|paint|draft|files|controls|history)$/u.test(result.stage)) ? result.stage : current ? "receipt" : "selection", copy);
        return current && result?.ok === true && (operation === "open" ? result.stage === "dispatched" : result.stage === "blank");
    }
    catch {
        diagnose("receipt");
        return false;
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
