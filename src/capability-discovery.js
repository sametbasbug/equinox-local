const hints = {
    "runtime.terminal_exec": "run command|shell command|execute command|terminal|komut çalıştır|terminal komutu|powershell|zsh|run script",
    "runtime.parallel_batch": "parallel commands|run concurrently|batch operations|paralel komut|eş zamanlı işlem|toplu işlem",
    "runtime.process_logs": "read output|search logs|find output|terminal output|log search|çıktı oku|çıktıda ara|komut çıktısı|arşiv",
    "runtime.process_wait": "wait for command|process completion|wait for process|komut bekle|süreç bekle",
    "runtime.process_stop": "stop process|kill process|süreç durdur|komut iptal",
    "runtime.process_list": "running processes|list processes|çalışan süreçler|işlem listesi",
    "runtime.process_start": "background process|run in background|arka planda çalıştır",
    "runtime.terminal_start": "interactive shell|interactive terminal|pty|etkileşimli terminal",
    "runtime.terminal_write": "send terminal input|terminal input|terminale yaz",
    "runtime.terminal_read": "read terminal|terminal oku",
    "runtime.terminal_stop": "close terminal|terminal kapat",
    "runtime.batch_result": "recover batch receipt|batch output|truncated result|kırpılmış sonuç|batch sonucu",
    "runtime.system_doctor": "health check|system health|diagnostics|sistem sağlığı|sağlık kontrolü|tanılama",
    "runtime.connection_diagnosis": "connection error|rate limit|429|tunnel|connection diagnosis|bağlantı hatası|tünel teşhis",
    "runtime.update_runtime": "update equinox local|upgrade application|güncelle|sürüm güncelle",
    "runtime.restart_runtime": "restart equinox local|yeniden başlat|el restart",
    "runtime.task_checkpoint": "save progress|save checkpoint|resume later|görev kaydet|ilerleme kaydet",
    "runtime.task_read": "resume task|recover task|read checkpoint|göreve devam|görev kurtarma",
    "runtime.task_finish": "finish task|complete task|görevi tamamla",
    "runtime.continuation_arm": "auto continue|automatic continuation|otomatik devam",
    "files.list_projects": "list projects|find project|repo list|proje listele|proje bul",
    "files.project_context": "project briefing|repository context|repo overview|proje bağlamı|repo durumu",
    "files.file_excerpt": "read file|file lines|read text file|dosya oku|satır oku|dosya içeriği",
    "files.image_view": "view image|open screenshot|crop image|zoom image|görsel incele|resim aç|png kırp",
    "files.file_export": "download local file|export file|dosya aktar|dosya gönder",
    "files.file_import": "import file|download attachment|dosya içe aktar",
    "browser.open": "open website|navigate website|visit url|site aç|web sitesi aç",
    "browser.tabs": "list browser tabs|find tab|sekme listele|sekme bul",
    "browser.new_tab": "new browser tab|yeni sekme",
    "browser.close": "close tab|sekme kapat",
    "browser.snapshot": "inspect web page|page accessibility tree|read page|web sayfası oku|sayfa incele",
    "browser.screenshot": "web screenshot|browser screenshot|tarayıcı ekran görüntüsü|sayfa fotoğrafı",
    "browser.click": "click web element|web tıkla|butona tıkla",
    "browser.fill": "fill form|type into webpage|web form doldur|metin alanı",
    "browser.press": "web keyboard|browser key|tarayıcı tuş",
    "browser.scroll": "scroll page|sayfa kaydır",
    "browser.wait": "wait for page|sayfa bekle",
    "browser.upload_file": "upload file to website|dosya yükle",
    "browser.download_wait": "wait for download|indirilen dosya|indirme bekle",
    "browser.shutdown": "close agent browser|agent browser kapat",
    "integrations.brain_search": "search memory|memory lookup|hafıza ara|beyin ara",
    "integrations.brain_context": "memory context|retrieve context|hafıza bağlamı|beyin bağlamı",
    "integrations.brain_create": "save memory|remember decision|hafızaya kaydet|beyne kaydet",
    "integrations.brain_edit": "update memory|hafızayı güncelle",
    "integrations.telegram_send_message": "send telegram message|notify user|telegram mesajı|bildirim gönder",
    "integrations.telegram_send_file": "send telegram file|telegram dosya gönder",
    "integrations.authenticated_http_request": "http request|api request|rest api|api isteği",
    "desktop.capture": "screen recording|record screen|record window|video capture|screen video|ekran kaydı|pencere kaydı|video kaydet|kısa ekran kaydı",
    "desktop.see": "screenshot|screen shot|capture screenshot|window screenshot|ekran görüntüsü|ekran fotoğrafı|pencere görüntüsü",
    "desktop.screenshot": "see|screen shot|capture screenshot|window screenshot|ekran görüntüsü|ekran fotoğrafı|pencere görüntüsü",
    "desktop.inspect_ui": "accessibility tree|inspect interface|read controls|read ui|uia|ax tree|arayüz incele|arayüz oku|erişilebilirlik ağacı",
    "desktop.window": "list windows|window list|window management|list_windows|pencere listele|pencere bul|pencere yönet",
    "desktop.list_windows": "list windows|window list|pencere listele|pencere bul",
    "desktop.app": "launch app|open application|quit app|focus app|uygulama aç|uygulama kapat|uygulama başlat",
    "desktop.press": "send_keys|keyboard shortcut|press key|key chord|klavye kısayolu|tuşa bas",
    "desktop.send_keys": "press|keyboard shortcut|press key|key chord|type text|klavye kısayolu|tuşa bas|metin yaz",
    "desktop.type": "type text|text input|metin yaz|yazı yaz",
    "desktop.set_value": "set field value|fill native form|edit control value|alan doldur|değer ayarla",
    "desktop.get_value": "read control value|get text|değer oku",
    "desktop.get_property": "read property|uia property|özellik oku",
    "desktop.click": "native click|click control|masaüstü tıkla|düğmeye tıkla",
    "desktop.scroll": "scroll window|pencere kaydır|aşağı kaydır",
    "desktop.drag": "drag drop|sürükle bırak",
    "desktop.move": "mouse move|move pointer|fare hareketi|imleç taşı",
    "desktop.hover": "move pointer|mouse hover|fare üzerine gel|imleç taşı",
    "desktop.action": "invoke|accessibility action|invoke control|kontrol eylemi",
    "desktop.invoke": "action|accessibility action|invoke control|kontrol eylemi",
    "desktop.verify_state": "wait_for|verify state|wait for control|postcondition|durum doğrula|kontrol bekle",
    "desktop.wait_for": "verify_state|verify state|wait for control|postcondition|durum doğrula|kontrol bekle",
    "desktop.clipboard": "copy paste clipboard|pano|kopyalama panosu",
    "desktop.paste": "paste text|metin yapıştır",
    "desktop.permissions": "accessibility permission|screen recording permission|ekran kaydı izni|erişilebilirlik izni",
};
function normalize(value) {
    return value.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
}
const ignored = new Set(["a", "an", "the", "to", "for", "of", "in", "on", "my", "i", "want", "please", "bir", "ve", "icin", "istiyorum", "nasil", "yap", "yapmak", "bana", "ile"]);
function words(value) { return normalize(value).split(" ").filter(x => x && !ignored.has(x)); }
function distance(a, b) {
    if (Math.abs(a.length - b.length) > 3)
        return 99;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 0; i < a.length; i++) {
        const row = [i + 1];
        for (let j = 0; j < b.length; j++)
            row.push(Math.min(row[j] + 1, prev[j + 1] + 1, prev[j] + (a[i] === b[j] ? 0 : 1)));
        prev = row;
    }
    return prev[b.length];
}
export function rankCapabilities(candidates, query) {
    const q = normalize(query), tokens = words(query), compact = q.replace(/ /g, "");
    if (!q || !tokens.length)
        return [];
    return candidates.map(candidate => {
        const { domain, operation } = candidate;
        const name = normalize(operation.name), full = normalize(domain + "." + operation.name);
        const aliases = (hints[domain + "." + operation.name] ?? "").split("|").filter(Boolean).map(normalize);
        const title = normalize(operation.title ?? ""), description = normalize(operation.description ?? "");
        let score = 0;
        if (q === name || q === full)
            score = 1000;
        else if (aliases.includes(q))
            score = 850;
        else if (aliases.some(a => q.includes(a) && a.length >= 5))
            score = 500;
        else if (name.includes(q) || full.includes(q))
            score = 580;
        else if (aliases.some(a => (" " + a + " ").includes(" " + q + " ")))
            score = 450;
        else if (title.includes(q))
            score = 350;
        else if (description.includes(q))
            score = 200;
        const strong = new Set(words([name, title, domain, ...aliases].join(" "))), weak = new Set(words(description));
        const hit = tokens.filter(t => strong.has(t)).length;
        const textHit = tokens.filter(t => strong.has(t) || weak.has(t)).length;
        if (hit && textHit === tokens.length)
            score = Math.max(score, 100 + hit * 28 + textHit * 5);
        else if (tokens.length > 1 && hit >= Math.ceil(tokens.length * .7))
            score = Math.max(score, 60 + hit * 20);
        else if (tokens.length === 1 && hit)
            score = Math.max(score, 110);
        if (compact.length >= 4 && compact.length <= 80) {
            const threshold = Math.min(3, Math.floor(compact.length / 4));
            const d = Math.min(...[name, full].map(n => distance(compact, n.replace(/ /g, ""))));
            if (d <= threshold)
                score = Math.max(score, 400 - d * 30);
            // A platform synonym can be misspelled even when its real operation
            // name is entirely different (e.g. screenshoot -> macOS see).
            const aliasDistance = Math.min(...aliases.map(a => distance(compact, a.replace(/ /g, ""))));
            if (aliasDistance <= threshold)
                score = Math.max(score, 380 - aliasDistance * 30);
        }
        return { candidate, score };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score || a.candidate.domain.localeCompare(b.candidate.domain) || a.candidate.operation.name.localeCompare(b.candidate.operation.name)).map(x => x.candidate);
}
export function suggestCapabilityNames(domain, operations, query) {
    return rankCapabilities(operations.map(operation => ({ domain, operation })), query).slice(0, 3).map(x => x.operation.name);
}
export function capabilityExample(domain, name, platform) {
    const windows = platform === "win32";
    const examples = {
        "runtime.terminal_exec": { project: "<project>", command: windows ? "Get-Location" : "pwd", ...(windows ? { shell: "powershell" } : {}), max_output_chars: 8000 },
        "runtime.process_logs": { process_id: "<process_id>", cursor: 0, max_chars: 8000 },
        "runtime.process_wait": { process_id: "<process_id>", wait_ms: 10000 },
        "runtime.parallel_batch": { calls: [{ domain: "runtime", operation: "terminal_exec", arguments: { command: windows ? "Get-Location" : "pwd" } }, { domain: "runtime", operation: "process_list", arguments: {} }] },
        "runtime.batch_result": { result_id: "<resultRef.id>", cursor: 0, max_chars: 8000 },
        "runtime.connection_diagnosis": { target: "local" },
        "runtime.system_doctor": {},
        "files.list_projects": {},
        "files.project_context": { project: "<project>" },
        "files.image_view": { path: "<existing PNG/JPEG/WebP path>" },
        "browser.open": { url: "https://example.com" },
        "browser.tabs": {},
        "browser.snapshot": {},
        "browser.click": { ref: "<current snapshot ref>" },
        "browser.fill": { ref: "<current snapshot ref>", value: "<text>" },
        "desktop.capture": windows ? { window: "<HWND>", duration_seconds: 3, sample_fps: 10 } : { sampling: "fixed", pid: 1234, window_id: 5678, duration_seconds: 3, sample_fps: 12 },
        "desktop.see": { app_target: "PID:1234", window_id: 5678 },
        "desktop.screenshot": { window: "<HWND>" },
        "desktop.inspect_ui": windows ? { window: "<HWND>" } : { app_target: "PID:1234", window_id: 5678 },
        "desktop.window": windows ? { action: "list" } : { action: "list", app: "<app name>" },
        "desktop.list_windows": {},
        "desktop.press": { keys: ["Tab"], pid: 1234, window_id: 5678 },
        "desktop.send_keys": { window: "<HWND>", keys: "Tab" },
        "integrations.brain_search": { query: "<topic>" },
        "integrations.brain_context": { query: "<topic>" },
        "integrations.telegram_send_message": { message: "<message>" },
    };
    return examples[domain + "." + name];
}
