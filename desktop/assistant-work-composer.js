import { BrowserWindow } from "electron";
import { randomUUID } from "node:crypto";
const HOME = "https://chatgpt.com/";
const WORLD = 1027;
function workPage(input) {
    const draft = "Araç kullanmadan sadece 2+2 kaçtır sorusuna yanıt ver.";
    const refuse = (reason) => ({ outcome: "refused", reason });
    const uncertain = (reason) => ({ outcome: "uncertain", reason });
    const validTime = () => Date.now() < input.expires && Date.now() < input.leaseExpires && location.href === "https://chatgpt.com/" && document.readyState !== "loading";
    if (!validTime())
        return refuse("work-route");
    function visible(n) {
        const r = n.getBoundingClientRect();
        if (!n.isConnected || r.width <= 0 || r.height <= 0 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight || n.closest('[hidden],[inert],[aria-hidden="true"],.sr-only'))
            return false;
        let depth = 0, alpha = 1;
        for (let p = n; p; p = p.parentElement) {
            if (++depth > 64 || !validTime())
                return false;
            const s = getComputedStyle(p);
            alpha *= Number(s.opacity);
            if (s.visibility !== "visible" || s.display === "none" || s.contentVisibility === "hidden" || !Number.isFinite(alpha) || alpha < 0.05)
                return false;
        }
        return true;
    }
    const exactText = (editor) => ({ text: editor.textContent ?? "", render: editor.innerText });
    const empty = (editor) => { const value = exactText(editor); return !value.text.replace(/[\s\u200b]/gu, "") && !value.render.replace(/[\s\u200b]/gu, ""); };
    const valueIs = (editor, expected) => expected ? exactText(editor).text === expected && exactText(editor).render === expected : empty(editor);
    let ownerFailure = "route";
    function owner(expected) {
        ownerFailure = "route";
        if (!validTime())
            return null;
        ownerFailure = "header";
        const mains = document.querySelectorAll('main[data-app-shell-main-surface="browser"]'), surfaces = document.querySelectorAll('[data-testid="app-shell-header-context-menu-surface"]'), groups = document.querySelectorAll('[role="group"][aria-label="Oluşturucu modu"],[role="group"][aria-label="Composer mode"]');
        const main = mains[0], group = groups[0], header = group?.closest("header");
        if (mains.length !== 1 || surfaces.length !== 1 || groups.length !== 1 || !main || !(group instanceof HTMLDivElement) || !(header instanceof HTMLElement) || header.parentElement !== main || surfaces[0]?.closest("header") !== header || !visible(main) || !visible(group) || !visible(header))
            return null;
        ownerFailure = "mode";
        const modeButtons = [...group.querySelectorAll("button")], modeNames = [["Sohbet", "Chat"], ["Çalışma", "Work"]];
        if (modeButtons.length !== 2 || modeButtons.some((b, i) => b.parentElement !== group || b.type !== "button" || b.hasAttribute("form") || b.form || b.disabled || b.id || b.getAttribute("data-state") !== "closed" || b.hasAttribute("aria-label") || b.hasAttribute("aria-labelledby") || b.hasAttribute("aria-haspopup") || b.hasAttribute("aria-controls") || b.hasAttribute("aria-owns") || b.hasAttribute("aria-disabled") || b.hasAttribute("data-disabled") || b.hasAttribute("role") || b.closest('a,area,form,[role="link"],[target],[href]') || b.querySelector('button,a,input,textarea,select,[role="button"],[contenteditable]') || !visible(b) || !modeNames[i]?.includes(b.innerText.trim()) || b.hasAttribute("title") && !modeNames[i]?.includes(b.getAttribute("title") ?? "") || b.getAttribute("aria-pressed") !== (i === 1 ? "true" : "false")))
            return null;
        ownerFailure = "composer";
        const editors = [...document.querySelectorAll('[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"],textarea')], forms = [...document.querySelectorAll('form[data-composer-placement="home"][data-thread-find-composer="true"]')];
        const editor = editors[0], form = forms[0];
        if (editors.length !== 1 || forms.length !== 1 || !(editor instanceof HTMLElement) || !(form instanceof HTMLFormElement) || !main.contains(form) || !form.contains(editor) || form.hasAttribute("data-chatgpt-composer") || !visible(form) || !visible(editor) || !editor.matches('[contenteditable="true"][data-composer-markdown][role="textbox"][aria-multiline="true"]') || !["ChatGPT ile çalış", "Work with ChatGPT"].includes(editor.getAttribute("aria-label") ?? "") || editor.hasAttribute("aria-labelledby") || editor.getAttribute("aria-disabled") === "true" || editor.getAttribute("aria-readonly") === "true" || !valueIs(editor, expected) || editor.querySelector('a,img,svg,button,iframe,input,select,textarea,video,audio,canvas,[contenteditable],[data-inline-selection-pill],[app-mention-name]'))
            return null;
        ownerFailure = "context";
        if (document.querySelector('[data-message-author-role],[data-accepted-prompt-id],form[data-logged-out],[data-testid*="approval"],iframe') ||
            [...document.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[aria-modal="true"]')].some(n => visible(n) || n.getAttribute("data-state") === "open" || n.matches("dialog[open],[aria-modal=true]") && !n.closest('[hidden],[inert],[data-state="closed"]')) ||
            [...form.querySelectorAll('input,select,textarea')].some(n => !(n instanceof HTMLInputElement) || n.type !== "file" || n.form !== form || n.files?.length !== 0) ||
            [...document.querySelectorAll('input[type="file"]')].some(n => !(n instanceof HTMLInputElement) || n.files?.length !== 0) ||
            form.querySelector('[aria-busy="true"],[data-testid*="attachment"],[data-testid*="file-chip"],[data-testid*="upload-progress"],[class*="composer-attachment"],[data-testid="stop-button"],[data-system-hint-type],[data-inline-selection-pill],[app-mention-name],[data-testid*="project-chip"],[data-testid*="skill-chip"],[data-testid*="context-chip"]') ||
            [...form.querySelectorAll('button,[role="button"],[role="switch"],[role="checkbox"],[role="combobox"]')].some(n => ["aria-pressed", "aria-selected", "aria-checked", "aria-expanded"].some(a => n.getAttribute(a) === "true")))
            return null;
        ownerFailure = "form";
        if (form.getAttribute("aria-busy") === "true" || form.getAttribute("aria-disabled") === "true" || [...form.elements].some(e => !form.contains(e)) || form.action !== location.href || form.target || document.querySelector('base[target]:not([target="_self"])') || !validTime())
            return null;
        return { main, header, group, modeButtons, form, editor };
    }
    const same = (a, b) => !!b && a.main === b.main && a.header === b.header && a.group === b.group && a.form === b.form && a.editor === b.editor && a.modeButtons.every((n, i) => n === b.modeButtons[i]);
    const families = [
        ["Send", "Send prompt", "Send message", "Gönder", "İlet", "Mesajı gönder"],
        ["Start Work", "Start work", "Start task", "Start Task", "Çalışmayı başlat", "Görevi başlat"],
        ["Add files and more", "Dosya ve daha fazlasını ekle", "Dosyaları ve daha fazlasını ekle", "Attach files", "Dosya ekle"],
        ["Project", "Select project", "Choose project", "Proje", "Proje seç"],
        ["Skills", "Select skills", "Choose skills", "Beceriler", "Beceri seç"],
        ["Desktop", "Computer use", "Masaüstü", "Bilgisayar kullanımı"],
        ["Tools", "Select tools", "Choose tools", "Araçlar", "Araç seç"],
        ["Choose model", "Select model", "Choose ChatGPT model", "Model seç", "ChatGPT modelini seç"]
    ];
    const collapse = (v) => v.replace(/\s+/gu, " ").trim();
    const exactFamily = (n, labels) => {
        if (n.hasAttribute("aria-labelledby"))
            return false;
        const ev = [n.getAttribute("aria-label"), n.getAttribute("title"), n instanceof HTMLElement ? n.innerText : null].filter((v) => v !== null && !!collapse(v)).map(collapse);
        return ev.length > 0 && ev.every(v => labels.includes(v));
    };
    const disabled = (n) => n.matches(":disabled,[aria-disabled=true],[data-disabled]");
    const safeButton = (n, form) => {
        if (!(n instanceof HTMLButtonElement) || n.form !== form || n.closest("form") !== form || n.hasAttribute("form") || disabled(n) || !visible(n) || n.matches('[formaction],[formmethod],[formtarget],[formenctype],[formnovalidate],[aria-haspopup],[aria-controls],[aria-owns],[role],[target],[href]') || n.closest('a,area,[role="link"]') || n.querySelector('a,area,button,input,select,textarea,[role="button"],[contenteditable],iframe'))
            return false;
        // Explicit native submit or the exact previously observed native Send
        // test ID on an ordinary button. Never infer Start Work from a title.
        return n.type === "submit" || n.type === "button" && n.getAttribute("data-testid") === "send-button";
    };
    function controls(o) {
        const all = [...o.form.querySelectorAll('button,[role="button"],[role="switch"],[role="checkbox"],[role="combobox"]')];
        if (all.length > 128 || !validTime())
            return null;
        const rows = all.filter(n => visible(n) && n.closest("form") === o.form && !n.parentElement?.closest('button,[role="button"],[role="switch"],[role="checkbox"],[role="combobox"]'));
        const buckets = families.map(labels => rows.filter(n => exactFamily(n, labels)));
        const unknown = rows.filter(n => !buckets.some(b => b.includes(n)));
        const sends = buckets[0];
        const safe = sends.filter(n => safeButton(n, o.form));
        // Foreign implicit submission paths make the exact send ambiguous.
        const submits = all.filter(n => n instanceof HTMLButtonElement && n.type === "submit" && n.form === o.form);
        const button = sends.length === 1 && safe.length === 1 && submits.every(n => n === safe[0]) ? safe[0] : null;
        const knownLabels = new Set();
        for (let i = 0; i < buckets.length; i++)
            for (const n of buckets[i])
                for (const label of families[i])
                    if ([n.getAttribute("aria-label"), n.getAttribute("title"), n instanceof HTMLElement ? n.innerText : null].some(v => v !== null && collapse(v) === label))
                        knownLabels.add(label);
        // Only non-popup form buttons with exact static control language are
        // exposed in this Factory-only diagnostic. Do not read project names,
        // files, arbitrary labels, editable text, tooltips from other surfaces,
        // or any other account content. Unknown labels remain redacted.
        const diagnosticWords = /^(?:[a-z0-9]+(?:[-_ ][a-z0-9]+){0,7}|[a-zçğıöşü]+(?: [a-zçğıöşü]+){0,6})$/iu;
        const actionWords = /(?:^|[-_ ])(?:send|submit|start|run|task|work|prompt|message|compose|go|create|enter|stop|cancel|continue|arrow|up|button|gönder|başlat|görevi|çalışmayı|mesajı|ilet)(?:$|[-_ ])/iu;
        const diagnosticVocabulary = new Set("send submit start run task work prompt message compose composer go create enter stop cancel continue arrow up button icon action new agent chatgpt coding code with to a your the this now request conversation working processing generate generating toggle mode press keyboard shortcut input voice attachments file upload add tools model select choose gönder başlat görevi görev çalışmayı çalışma mesajı mesaj ilet devam et iptal durdur yeni".split(" "));
        const diagnostic = (v) => { const c = collapse(v ?? ""); return c.length <= 64 && diagnosticWords.test(c) && actionWords.test(c) && c.toLocaleLowerCase("en").split(/[-_ ]/u).every(word => diagnosticVocabulary.has(word)) ? c : "-"; };
        const controlEvidence = unknown.filter(n => n instanceof HTMLButtonElement && !n.hasAttribute("aria-haspopup") && n.form === o.form).slice(0, 12).map(n => {
            const b = n;
            return [b.type, diagnostic(b.getAttribute("data-testid")), diagnostic(b.getAttribute("aria-label")), diagnostic(b.getAttribute("title")), diagnostic(b.innerText), b.hasAttribute("aria-labelledby") ? "ref" : "-", safeButton(b, o.form) ? "safe" : "blocked"].join("/");
        });
        const metadata = { total: rows.length, submit: submits.length, buttons: rows.filter(n => n instanceof HTMLButtonElement).length, send: sends.length, safeSend: safe.length, startWork: buckets[1].length, attach: buckets[2].length, project: buckets[3].length, skills: buckets[4].length, desktop: buckets[5].length, tools: buckets[6].length, model: buckets[7].length, popup: rows.filter(n => ["menu", "dialog", "listbox"].includes(n.getAttribute("aria-haspopup") ?? "")).length, unknown: unknown.length, disabled: rows.filter(disabled).length, fileInputs: o.form.querySelectorAll('input[type="file"]').length, unknownTypes: [unknown.filter(n => n instanceof HTMLButtonElement && n.type === "submit").length, unknown.filter(n => n instanceof HTMLButtonElement && n.type === "button").length, unknown.filter(n => !(n instanceof HTMLButtonElement)).length, unknown.filter(n => n.hasAttribute("aria-label") || n.hasAttribute("title") || n.hasAttribute("aria-labelledby")).length], publicLabels: [...knownLabels], controlEvidence };
        return { metadata, button };
    }
    const world = window;
    const receipt = (lease, read) => read ? { outcome: "prepared", reason: read.button ? "work-send-ready" : "work-send-unverified", token: lease.token, ready: !!read.button, controls: read.metadata } : uncertain("work-controls-unverified");
    function selectEditor(o, expected) {
        o.editor.focus();
        if (document.activeElement !== o.editor || !same(o, owner(expected)))
            return false;
        const selection = window.getSelection();
        if (!selection)
            return false;
        const range = document.createRange();
        range.selectNodeContents(o.editor);
        selection.removeAllRanges();
        selection.addRange(range);
        return selection.rangeCount === 1 && o.editor.contains(selection.anchorNode) && o.editor.contains(selection.focusNode) && same(o, owner(expected)) && document.activeElement === o.editor;
    }
    if (input.op === "prepare") {
        if (world.__elWorkTestLease)
            return refuse("work-test-already-prepared");
        const o = owner("");
        if (!o)
            return refuse("work-blank-" + ownerFailure);
        const lease = { token: input.token, expires: input.leaseExpires, owner: o, button: null, spent: false };
        world.__elWorkTestLease = lease;
        if (!selectEditor(o, "")) {
            lease.spent = true;
            return refuse("work-editor-focus");
        }
        try {
            if (!document.execCommand("insertText", false, draft) || !same(o, owner(draft))) {
                lease.spent = true;
                return uncertain("work-insertion-unconfirmed");
            }
        }
        catch {
            lease.spent = true;
            return uncertain("work-insertion-unconfirmed");
        }
        const read = controls(o);
        lease.button = read?.button ?? null;
        return receipt(lease, read);
    }
    const lease = world.__elWorkTestLease;
    if (!lease || lease.token !== input.token || lease.expires !== input.leaseExpires || lease.spent || !validTime())
        return refuse("work-test-lease-stale");
    const currentOwner = owner(draft);
    if (!same(lease.owner, currentOwner))
        return refuse(currentOwner ? "work-test-physical-owner-changed" : "work-test-draft-" + ownerFailure);
    if (input.op === "inspect") {
        const read = controls(lease.owner);
        lease.button = read?.button ?? null;
        return receipt(lease, read);
    }
    if (input.op === "decline") {
        lease.spent = true;
        if (!selectEditor(lease.owner, draft))
            return uncertain("work-decline-stale");
        try {
            return document.execCommand("delete", false) && same(lease.owner, owner("")) ? { outcome: "confirmed", reason: "work-draft-cleared" } : uncertain("work-clear-unconfirmed");
        }
        catch {
            return uncertain("work-clear-unconfirmed");
        }
    }
    const current = controls(lease.owner);
    if (!lease.button || !current?.button || current.button !== lease.button || !same(lease.owner, owner(draft)) || !safeButton(current.button, lease.owner.form) || !exactFamily(current.button, families[0])) {
        return refuse("work-send-unverified");
    }
    // Consume before the only permitted physical click. This receipt is
    // attempted dispatch, not proof of provider acceptance or task creation.
    lease.spent = true;
    try {
        current.button.click();
        return { outcome: "dispatched", reason: "work-send-dispatched" };
    }
    catch {
        return uncertain("work-send-uncertain");
    }
}
/** Main-process-only one-test lease. Caller must separately verify explicit
 * trusted user approval for each phase. The host must be a dedicated hidden
 * offscreen BrowserWindow; never use a visible/personal provider tab.
 * Neither refusal nor timeout is retried automatically. */
export function createWorkComposer(contents, stillOwned) {
    const host = BrowserWindow.fromWebContents(contents);
    let phase = "new", token = "", leaseExpires = 0, busy = false, ready = false;
    const compatible = () => !!host && !host.isDestroyed() && !host.isVisible() && !contents.isDestroyed() && contents.isOffscreen() && contents.getURL() === HOME && !contents.isLoadingMainFrame() && stillOwned();
    const refuse = (reason) => ({ outcome: "refused", reason });
    async function run(op, expected) {
        if (busy || !compatible() || phase === "done" || op === "prepare" && phase !== "new" || op !== "prepare" && (phase !== "prepared" || expected !== token || Date.now() >= leaseExpires))
            return refuse("work-test-owner");
        if (op === "submit" && !ready)
            return refuse("work-send-unverified");
        if (op === "prepare") {
            token = randomUUID();
            leaseExpires = Date.now() + 60000;
            phase = "done";
        }
        if (op === "submit" || op === "decline")
            phase = "done";
        busy = true;
        const expires = Math.min(leaseExpires, Date.now() + 2000);
        let timer;
        try {
            const result = await Promise.race([contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `(${workPage.toString()})(${JSON.stringify({ op, token, expires, leaseExpires })})` }]), new Promise(r => { timer = setTimeout(() => r(null), Math.max(1, expires - Date.now())); })]);
            if (!compatible() || !result || Date.now() >= expires) {
                phase = "done";
                return { outcome: "uncertain", reason: "work-test-receipt" };
            }
            if (result.outcome === "prepared" && result.token === token && op !== "submit" && op !== "decline") {
                phase = "prepared";
                ready = result.ready === true;
            }
            else if (op === "inspect" && result.outcome !== "prepared")
                phase = "done";
            return result;
        }
        catch {
            phase = "done";
            return { outcome: "uncertain", reason: "work-test-context" };
        }
        finally {
            if (timer)
                clearTimeout(timer);
            busy = false;
        }
    }
    return { prepare: () => run("prepare"), inspect: (token) => run("inspect", token), submit: (token) => run("submit", token), decline: (token) => run("decline", token), dispose: () => { phase = "done"; token = ""; leaseExpires = 0; ready = false; } };
}
// A diagnostic draft can be synchronized by the provider across Home views
// even after its owned test host was retired. Restore only the exact fixed
// test draft after an explicit Factory gesture; arbitrary drafts are never
// returned, edited, or discarded.
function recoverTestPage(expires) {
    const refuse = (reason) => ({ outcome: "refused", reason });
    const draft = "Araç kullanmadan sadece 2+2 kaçtır sorusuna yanıt ver.";
    const valid = () => Date.now() < expires && location.href === "https://chatgpt.com/" && document.readyState !== "loading";
    const visible = (n) => { if (!n.isConnected || n.closest('[hidden],[inert],[aria-hidden=true]'))
        return false; const r = n.getBoundingClientRect(); if (!r.width || !r.height || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight)
        return false; for (let p = n, d = 0; p && d++ < 64; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.visibility !== "visible" || s.display === "none" || s.contentVisibility === "hidden" || Number(s.opacity) < 0.05)
            return false;
    } return true; };
    const exact = (n, expected) => expected ? n.innerText === expected && n.textContent === expected : !(n.innerText + n.textContent).replace(/[\s\u200b]/gu, "");
    function owner(expected) {
        if (!valid())
            return null;
        const mains = document.querySelectorAll('main[data-app-shell-main-surface="browser"]'), main = mains[0], forms = document.querySelectorAll('form[data-chatgpt-composer]:not([data-logged-out])'), form = forms[0];
        const groups = document.querySelectorAll('[role="group"][aria-label="Oluşturucu modu"],[role="group"][aria-label="Composer mode"]'), group = groups[0];
        const modes = group ? [...group.querySelectorAll("button")] : [];
        if (mains.length !== 1 || !main || !visible(main) || forms.length !== 1 || !(form instanceof HTMLFormElement) || !main.contains(form) || !visible(form) || groups.length !== 1 || !group || !main.contains(group) || !visible(group) || modes.length !== 2 || modes.some((b, i) => b.parentElement !== group || b.type !== "button" || !visible(b) || b.getAttribute("aria-pressed") !== (i === 0 ? "true" : "false") || !(i === 0 ? ["Chat", "Sohbet"] : ["Work", "Çalışma"]).includes(b.innerText.trim())))
            return null;
        const editors = form.querySelectorAll('#prompt-textarea[contenteditable=true][role=textbox],[data-composer-markdown][contenteditable=true][role=textbox],.ProseMirror[contenteditable=true][role=textbox]'), editor = editors[0];
        if (editors.length !== 1 || !(editor instanceof HTMLElement) || !visible(editor) || !exact(editor, expected) || editor.getAttribute("aria-readonly") === "true" || editor.getAttribute("aria-disabled") === "true" || editor.querySelector("a,img,svg,button,iframe,input,select,textarea,video,audio,canvas,[contenteditable],[data-inline-selection-pill],[app-mention-name]"))
            return null;
        if (main.querySelector('[data-message-author-role],[data-accepted-prompt-id],[data-testid*="approval"],iframe') || [...document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[aria-modal=true]')].some(visible) || [...form.querySelectorAll('input,select,textarea')].some(n => !(n instanceof HTMLInputElement) || n.type !== "file" || n.files?.length !== 0) || form.querySelector('[aria-busy=true],[data-testid*="attachment"],[data-testid*="file-chip"],[data-testid*="upload-progress"],[class*="composer-attachment"],[data-testid="stop-button"],[data-system-hint-type],[data-inline-selection-pill],[app-mention-name],[data-testid*="project-chip"],[data-testid*="skill-chip"],[data-testid*="context-chip"]'))
            return null;
        return { main, form, editor, group, modes };
    }
    const before = owner(draft);
    if (!before)
        return refuse("work-recovery-exact-draft-unverified");
    const same = (after) => !!after && before.main === after.main && before.form === after.form && before.editor === after.editor && before.group === after.group && before.modes.every((b, i) => b === after.modes[i]);
    before.editor.focus();
    if (document.activeElement !== before.editor || !same(owner(draft)))
        return refuse("work-recovery-focus");
    const selection = getSelection(), range = document.createRange();
    if (!selection)
        return refuse("work-recovery-selection");
    range.selectNodeContents(before.editor);
    selection.removeAllRanges();
    selection.addRange(range);
    if (selection.rangeCount !== 1 || !before.editor.contains(selection.anchorNode) || !before.editor.contains(selection.focusNode) || !same(owner(draft)))
        return refuse("work-recovery-selection");
    try {
        return document.execCommand("delete", false) && same(owner("")) ? { outcome: "confirmed", reason: "work-recovery-cleared" } : { outcome: "uncertain", reason: "work-recovery-unconfirmed" };
    }
    catch {
        return { outcome: "uncertain", reason: "work-recovery-unconfirmed" };
    }
}
export async function recoverFactoryTestDraft(contents, current) {
    const expires = Date.now() + 2000;
    let timer;
    if (!current() || contents.isDestroyed() || contents.getURL() !== HOME || contents.isLoadingMainFrame())
        return { outcome: "refused", reason: "work-recovery-owner" };
    try {
        const r = await Promise.race([contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `(${recoverTestPage.toString()})(${expires})` }]), new Promise(resolve => { timer = setTimeout(() => resolve(null), 2000); })]);
        return current() && contents.getURL() === HOME && r && Date.now() < expires ? r : { outcome: "uncertain", reason: "work-recovery-receipt" };
    }
    catch {
        return { outcome: "uncertain", reason: "work-recovery-context" };
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
