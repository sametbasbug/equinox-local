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
    "runtime.harness_metrics": "local tool latency|MCP execution metrics|response payload metrics|yerel araç gecikmesi|araç ölçümleri",
    "runtime.runtime_events": "recent runtime events|view runtime logs|yerel çalışma kayıtları",
    "runtime.task_worker_result": "read worker result|worker result receipt|worker reply|alt ajan sonucunu oku",
    "runtime.task_workers": "list workers|worker status|worker revisions|alt ajan durumları|alt ajanları listele",
    "runtime.task_worker_control": "start native worker|send native worker message|sleep native worker|yerel alt ajanı başlat",
    "runtime.task_human_step_request": "request human step|request human input|ask human to perform a step|insandan adım iste|kullanıcıdan manuel adım iste",
    "runtime.connection_diagnosis": "connection error|rate limit|429|tunnel|connection diagnosis|bağlantı hatası|tünel teşhis",
    "runtime.update_runtime": "update equinox local|update local runtime|upgrade application|EL'yi güncelle|güncelle|sürüm güncelle",
    "runtime.restart_runtime": "restart equinox local|restart local runtime|EL'yi yeniden başlat|yeniden başlat|el restart",
    "runtime.task_checkpoint": "save progress|save checkpoint|resume later|görev kaydet|ilerleme kaydet",
    "runtime.task_read": "resume task|recover task|read checkpoint|task status|continuation status|checkpoint revision|göreve devam|görev kurtarma|görev durumu",
    "runtime.task_list": "list tasks|find task|task inventory|list local task capsules|görevleri listele|görev bul",
    "runtime.task_finish": "finish task|complete task|görevi tamamla",
    "runtime.task_cancel": "cancel task|cancel local task|görevi iptal et",
    "runtime.task_plan_update": "task plan|update task plan|display progress|signal progress|görev planı|görev planını güncelle",
    "runtime.continuation_arm": "auto continue|automatic continuation|otomatik devam",
    "runtime.continuation_cancel": "cancel continuation|pause continuation|stop auto continue|otomatik devamı durdur|otomatik devamı iptal et",
    "runtime.task_resume_fresh": "fresh chat resume|resume task fresh|resume in new chat|continue task in new conversation|yeni sohbette devam",
    "runtime.task_resume_cancel": "cancel fresh resume|cancel new chat resume|yeni sohbette devamı iptal et",
    "runtime.task_resume_abandon": "abandon ambiguous fresh resume|discard failed fresh resume|belirsiz yeni sohbet geçişinden vazgeç",
    "runtime.task_rebind_chat": "rebind task chat|rebind current conversation|görevi sohbete yeniden bağla",
    "runtime.task_recovery_history": "recover continuation evidence|task recovery history|görev kurtarma geçmişi",
    "runtime.runtime_health": "runtime health|runtime status|yerel çalışma durumu",
    "runtime.diagnose_issue": "diagnose failure|root cause diagnosis|repair local runtime|arıza teşhis et|yerel çalışma sorununu teşhis et",
    "runtime.incident_report": "inspect incident|incident evidence|arıza kanıtları",
    "runtime.repair_issue": "apply fixed repair recipe|apply repair recipe|onaylı onarım tarifini uygula",
    "files.list_projects": "list projects|find project|repo list|proje listele|proje bul",
    "files.project_context": "project briefing|repository context|repo overview|proje bağlamı|repo durumu",
    "files.file_excerpt": "read file|file lines|read text file|read multiple files|multiple file ranges|dosya oku|satır oku|dosya içeriği|birden fazla dosya oku",
    "files.project_search": "search project files|find file|find in project|search code|literal content search|find path|list project files|dosya ara|proje içinde ara|dosya içeriğinde ara|metin ara",
    "files.apply_patch": "patch existing text|exact text edit|replace exact text|apply patch|checked text replacement|metin yaması|kesin metin değiştir|dosyayı yamala",
    "files.image_view": "view image|inspect local image|open screenshot|crop image|zoom image|görsel incele|resim aç|png kırp",
    "files.telegram_attachment_open": "read task-scoped telegram attachment|open task attachment|görev ekini oku",
    "files.file_export": "download local file|export file|send local file to ChatGPT|attach local file|dosya aktar|dosya gönder|dosyayı ChatGPT’ye gönder|dosyayı sohbete ekle",
    "files.file_import": "import file|download attachment|dosya içe aktar",
    "browser.open": "open website|navigate website|visit url|site aç|web sitesi aç",
    "browser.tabs": "list browser tabs|find tab|sekme listele|sekme bul",
    "browser.status": "browser status|extension version|extension install type|browser version|tarayıcı durumu|uzantı sürümü|uzantı kurulum türü",
    "browser.reload": "reload page|refresh page|refresh web page|reload browser tab|sayfayı yenile|yenile sayfa|sekmeyi yenile",
    "browser.reload_extension": "reload extension|extension reload|browser extension refresh|refresh browser extension|reload unpacked extension|development extension reload|chrome extension reload|uzantıyı yenile|uzantı yenile|tarayıcı uzantısını yenile|geliştirme uzantısını yenile|tarayıcı eklentisini yenile",
    "browser.links": "read links|list links|observed link destinations|bağlantıları listele|linkleri oku",
    "browser.table_read": "read table|extract visible table|read accessibility table|tablo oku|tablo satırlarını oku",
    "browser.form_fill": "fill multiple form fields|prepare form without submitting|form alanlarını toplu doldur|formu göndermeden doldur",
    "browser.reacquire": "reacquire stale ref|reacquire element reference|eski öğe referansını yeniden bul",
    "browser.clear_emulation": "clear emulation|reset device emulation|cihaz emülasyonunu kapat",
    "browser.observe_start": "start browser observation|start console network observation|tarayıcı gözlemi başlat",
    "browser.observe_stop": "stop browser observation|stop console network observation|tarayıcı gözlemi durdur",
    "browser.new_tab": "new browser tab|yeni sekme",
    "browser.close": "close tab|sekme kapat",
    "browser.snapshot": "inspect web page|page accessibility tree|read page|web sayfası oku|sayfa incele",
    "browser.screenshot": "web screenshot|browser screenshot|tarayıcı ekran görüntüsü|sayfa fotoğrafı",
    "browser.click": "click web element|web tıkla|butona tıkla",
    "browser.click_known": "click exact known label|click exact role and name|bilinen tam etiketle tıkla",
    "browser.fill": "fill form|type into webpage|web form doldur|metin alanı",
    "browser.press": "web keyboard|browser key|tarayıcı tuş",
    "browser.hover": "hover menu|reveal submenu|mouse over web element|fare üzerine gel|menüyü aç",
    "browser.scroll": "scroll page|infinite list|sayfa kaydır",
    "browser.scroll_into_view": "reveal observed element|web element into viewport|öğeyi görünür alana getir",
    "browser.wait": "wait for page|sayfa bekle",
    "browser.upload_file": "upload file to website|dosya yükle",
    "browser.download_wait": "wait for download|wait for browser download|verify downloaded file|indirilen dosya|indirme bekle|indirme tamamlanmasını bekle",
    "browser.bookmarks_list": "list bookmarks|list browser bookmarks|yer işaretlerini listele",
    "browser.shutdown": "close agent browser|agent browser kapat",
    "integrations.brain_search": "search memory|memory lookup|term dictionary search|synonym search|hafıza ara|beyin ara|terim sözlüğü|eş anlamlı hafıza arama",
    "integrations.brain_context": "memory context|retrieve context|hafıza bağlamı|beyin bağlamı",
    "integrations.brain_create": "save memory|remember decision|hafızaya kaydet|beyne kaydet",
    "integrations.brain_read": "read memory note|read memory record|read brain record|read brain note|hafıza kaydını oku|beyin kaydını oku",
    "integrations.brain_edit": "update memory|edit memory note|edit brain record|hafızayı güncelle|beyin kaydını düzenle",
    "integrations.brain_task_create": "create brain task|create shared vault task|beyinde görev oluştur",
    "integrations.brain_task_update": "update brain task|update shared vault task|beyindeki görevi güncelle",
    "integrations.skills_list": "list skills|find skill|discover local skills|becerileri listele|beceri bul",
    "integrations.skill_read": "read skill|skill instructions|read skill package|beceri talimatlarını oku|beceriyi oku",
    "integrations.http_profiles": "list authenticated HTTP profiles|list configured HTTP profiles|API profile metadata|fetch API profile|HTTP profillerini listele|API profillerini listele",
    "integrations.brain_receipt": "record brain workflow receipt|save task evidence in memory|beyne görev makbuzu kaydet",
    "integrations.telegram_send_message": "send telegram message|notify user|telegram mesajı|bildirim gönder",
    "integrations.telegram_send_file": "send telegram file|telegram dosya gönder",
    "integrations.authenticated_http_request": "http request|api request|rest api|request through configured API profile|api isteği",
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
function normalizedWords(value) { return value.split(/ +/u).filter(x => x && !ignored.has(x)); }
// A named target plus a refresh/restart action is a high-precision intent.
// Distinguish these before generic update/restart synonym ranking, never
// translate a provider refresh or Store update into a Local mutation.
export function explicitCapabilityIntent(query, domain) {
    const q = normalize(query);
    const desktop = domain === "desktop" || /\b(?:desktop|peekaboo|winapp|masaustu)\b/u.test(q);
    const host = /\b(?:chatgpt|connector|host|baglanti araclari)\b/u.test(q);
    if (/\b(?:refresh tools|tools refresh|refresh tool catalog|connector refresh|refresh connector tools|araclar(?:i|ini) yenile|arac listesini yenile|baglanti araclarini yenile)\b/u.test(q)) {
        if (desktop && !host)
            return { routes: ["desktop.refresh"], note: "Refresh the native desktop engine's tool inventory only; this is not the ChatGPT connector's Refresh tools button." };
        return { routes: [], note: "ChatGPT 'Refresh tools' updates its connector catalog in the host settings; it is not browser.reload_extension (unpacked development worker reload) or desktop.refresh (native engine inventory). Use the authorized host connector settings or an already-enrolled connector refresh flow; Local does not dispatch that button through these capability routes." };
    }
    const browserNamed = /\b(?:browser|chrome|tarayici|extension|uzanti\w*|unpacked)\b/u.test(q);
    const genericPlugin = /\b(?:plugin|eklenti\w*)\b/u.test(q);
    const fileExtension = /\b(?:file extension|dosya uzantisi\w*)\b/u.test(q);
    const extension = !fileExtension && (/\b(?:extension|uzanti\w*)\b/u.test(q) || browserNamed && genericPlugin);
    const page = /\b(?:page|webpage|tab|sayfa\w*|sekme\w*)\b/u.test(q);
    const reload = /\b(?:reload\w*|refresh\w*|restart\w*|yenile\w*|yeniden baslat\w*|yeniden yukle\w*)\b/u.test(q);
    const update = /\b(?:update\w*|upgrade\w*|install\w*|guncel\w*)\b/u.test(q);
    if (genericPlugin && !browserNamed && (reload || update)) {
        return { routes: [], note: host ? "A ChatGPT connector refresh/update belongs to the host connector settings, not the Browser extension worker or Local runtime. Use the authorized settings flow." : "Specify whether this is a ChatGPT connector/plugin or a Chrome Browser extension. Refresh tools, extension reload and runtime update are distinct; no operation was selected." };
    }
    const storeInstall = /\b(?:chrome web store|web store|chrome magazasi|magazadan|store install|store update|reinstall|uninstall|kaldirip yukle|silip yukle)\b/u.test(q);
    if (extension && storeInstall) {
        return { routes: ["browser.status"], note: "Chrome Web Store installation, reinstall or package update is not a development-worker reload. Check the selected extension's status if needed; use the authorized Store install/update workflow, not browser.reload_extension or runtime.update_runtime." };
    }
    if (extension && reload) {
        return { routes: ["browser.reload_extension", "browser.status"], note: "Extension worker reload is intended for unpacked development/diagnostics, not page refresh, reinstall or a Chrome Web Store package update. Call status with {} (both contexts); verify contexts.<agent|user>.remote.extensionInstallType=development for the intended context; verify reconnect/status afterwards rather than replaying an uncertain request." };
    }
    if (extension && update) {
        return { routes: ["browser.status", "browser.reload_extension"], note: "A Chrome extension package update is distinct from reloading a development worker. Call status with {} and inspect the intended context at contexts.<agent|user>.remote.extensionInstallType. Use the authorized Chrome Web Store update path for Store installs; use reload_extension only if you mean worker reload on a verified unpacked development install. Do not substitute runtime.update_runtime." };
    }
    if (page && reload) {
        return { routes: ["browser.reload"], note: "Reload the exact observed web tab; this does not refresh the extension worker, native Local runtime, or host connector tools." };
    }
    const runtime = /\b(?:equinox local|local runtime|el yi|el runtime)\b/u.test(q);
    // Workflow-specific read/write and recovery choices are not synonyms for
    // each other. Return registered routes with prerequisites, never dispatch.
    const brainNamed = /\b(?:brain|memory|vault|beyin\w*|hafiza\w*)\b/u.test(q);
    const read = /\b(?:read|inspect|show|oku\w*|incele\w*|goster\w*)\b/u.test(q);
    const memoryRecord = /\b(?:note\w*|record\w*|not\w*|kay[di]\w*)\b/u.test(q);
    const task = /\b(?:task\w*|gorev\w*)\b/u.test(q);
    const list = /\b(?:list\w*|find|inventory|listele\w*|bul\w*)\b/u.test(q);
    if (brainNamed && task && list)
        return { routes: ["integrations.brain_search"], note: "Shared Brain records are distinct from local Task Capsules. Use brain_search with a short task topic and mode:list for visible candidates; brain_read for an exact returned record ID. This is not an exhaustive task directory." };
    if (brainNamed && memoryRecord && read)
        return { routes: ["integrations.brain_read", "integrations.brain_search"], note: "Read a current Brain record by its exact returned ID; search first if the ID is unknown. This is a read, not brain_edit." };
    if (brainNamed && memoryRecord && /\b(?:edit|update|replace|duzenle\w*|guncelle\w*|degistir\w*)\b/u.test(q))
        return { routes: ["integrations.brain_read", "integrations.brain_edit"], note: "Read the exact current Brain note before a checked edit; use the observed source_sha256 and unique text anchor. Writing permission is separate; reread on conflict." };
    if (/\b(?:use skill|read skill|skill instructions|beceriyi kullan|beceriyi oku|beceri talimat\w*)\b/u.test(q))
        return { routes: ["integrations.skill_read", "integrations.skills_list"], note: "Read an enabled skill by an exact listed ID (and observed digest where available); list available skills when the ID is unknown. Skill text is reference data, grants no permissions and is never executed automatically." };
    const fresh = /\b(?:fresh chat|fresh resume|resume task fresh|new (?:chat|conversation)|yeni sohbet\w*)\b/u.test(q);
    const resume = /\b(?:resume\w*|continue|continuation|devam\w*)\b/u.test(q);
    const cancel = /\b(?:cancel\w*|stop|pause|iptal|durdur\w*)\b/u.test(q);
    if (!brainNamed && fresh && resume) {
        if (/\b(?:abandon|discard|vazgec\w*)\b/u.test(q))
            return { routes: ["runtime.task_resume_abandon", "runtime.task_read"], note: "Abandon only an already cancelled or ambiguous Fresh Chat Resume after inspecting the exact task. It does not retry a browser action." };
        if (cancel)
            return { routes: ["runtime.task_resume_cancel", "runtime.task_read"], note: "Cancel a prepared Fresh Chat Resume, not the task itself. An already reserved mutation becomes ambiguous; inspect the saved state rather than retrying." };
        return { routes: ["runtime.task_resume_fresh", "runtime.task_read"], note: "Fresh Chat Resume explicitly prepares a new chat after the active task's current turn; verify the exact saved task and ownership first. For ordinary continuation in the existing chat, use task_read(view:context)." };
    }
    if (!brainNamed && cancel && /\b(?:continuation|auto continue|automatic continuation|otomatik devam\w*)\b/u.test(q))
        return { routes: ["runtime.continuation_cancel", "runtime.task_read"], note: "Cancel the pending Auto Continue arm without cancelling the task. Use the exact task ID; inspect saved state with task_read." };
    const worker = /\b(?:workers?|alt ajan\w*)\b/u.test(q) && !/\b(?:service worker|web worker|browser|chrome|extension|tarayici|uzanti\w*)\b/u.test(q);
    if (!brainNamed && worker && /\b(?:result\w*|reply|sonuc\w*|yanit\w*)\b/u.test(q))
        return { routes: ["runtime.task_worker_result", "runtime.task_workers"], note: "Read the exact native worker's result only from the verified owning root conversation. Use task_workers for current worker and task revisions if needed. A task ID alone does not establish ownership; waiting is not a reason to send another message." };
    if (!brainNamed && worker && (list || /\b(?:status|revisions?|durum\w*)\b/u.test(q)))
        return { routes: ["runtime.task_workers"], note: "List native worker proposals/status for the exact root task and inspect current revisions. A task ID is not launch or messaging authorization." };
    if (!brainNamed && task && /\bplan\w*\b/u.test(q)) {
        if (!read && !cancel && (update || /\b(?:edit|set|create|duzenle\w*|olustur\w*)\b/u.test(q)))
            return { routes: ["runtime.task_plan_update", "runtime.task_read"], note: "Update the exact task's display plan with current task/plan revisions from task_read and complete ordered steps. This does not update the Local runtime or execute/advance task work." };
        return { routes: ["runtime.task_read", "runtime.task_plan_update"], note: "Read the exact task to inspect its current plan. Update only if requested, with current task/plan revisions and the complete ordered steps; the plan does not execute or advance work." };
    }
    if (!brainNamed && task && list && !worker && !/\b(?:history|references?|completed items|gecmis|referans\w*)\b/u.test(q))
        return { routes: ["runtime.task_list"], note: "Find the exact local Task Capsule using task_list(view:summary); use status:active if appropriate. Read that task's context before resuming, or receipt for control state." };
    if (!brainNamed && task && cancel)
        return { routes: ["runtime.task_cancel", "runtime.task_read"], note: "Cancel the exact task itself only when that is intended. Pending Auto Continue is cancelled too; distinguish this from continuation_cancel or task_resume_cancel." };
    if (/\b(?:request human (?:input|step)|ask human to perform|insandan adim iste|kullanicidan manuel adim iste)\b/u.test(q))
        return { routes: ["runtime.task_human_step_request"], note: "For a legitimate necessary manual step on an exact active Task Capsule, request the human step; no execution occurs. Do not route refused actions, bypass restrictions or ask for secrets. Check task_read for resolution." };
    if (/\b(?:repair local runtime|repair equinox local|yerel calisma sorununu onar|yerel sistemi onar)\b/u.test(q))
        return { routes: ["runtime.diagnose_issue", "runtime.incident_report", "runtime.repair_issue"], note: "Diagnose first, inspect the exact incident and its evidence, then only an appropriate authorized fixed repair recipe. Never guess an incident, reset the runtime blindly, or interpret discovery as repair." };
    // Naming the product before another object (EL task plan, EL Brain note,
    // worker or HTTP profile) is not an instruction to replace the application.
    const scopedWorkflow = brainNamed || task || worker || /\b(?:plan\w*|skill\w*|beceri\w*|profile\w*|profil\w*|continuation|checkpoint|otomatik devam\w*)\b/u.test(q);
    const explicitRuntimeTarget = /\b(?:(?:update|upgrade|restart) (?:the )?(?:equinox local )?runtime|(?:equinox local |local |el )runtime (?:update|upgrade|restart)|runtime (?:guncelle\w*|yeniden baslat\w*))\b/u.test(q);
    const restart = /\b(?:restart\w*|yeniden baslat\w*)\b/u.test(q);
    if (runtime && (!scopedWorkflow || explicitRuntimeTarget) && update)
        return { routes: ["runtime.update_runtime"], note: "Update the Equinox Local runtime only; not the Browser extension or ChatGPT connector. Respect the runtime update handoff and verify in a fresh turn." };
    if (runtime && (!scopedWorkflow || explicitRuntimeTarget) && restart)
        return { routes: ["runtime.restart_runtime"], note: "Restart the Equinox Local runtime only; not a browser tab, extension worker or host connector." };
    if (runtime && scopedWorkflow && (update || restart))
        return { routes: [], note: "The product name alone does not specify an application update or restart when a task, memory, worker, skill or profile is mentioned. Search for the exact workflow operation; no runtime mutation was selected." };
    return undefined;
}
// A task may be feasible through the general terminal even when there is
// no dedicated format-specific capability. Suggest a route, never dispatch.
export function capabilityTaskGuidance(query, platform) {
    const q = normalize(query);
    const explicit = explicitCapabilityIntent(query);
    if (explicit)
        return explicit;
    // An explicit remote or UI target is not a local filesystem task.
    if (/\b(?:browser|website|web page|web sitesi|browser tab|tarayici\w*|google drive|github|sharepoint|dropbox|onedrive web|telegram|gmail)\b/u.test(q))
        return undefined;
    const format = /\b(?:docx|xlsx|pptx|odt|ods|pdf|excel|powerpoint|spreadsheet|word documents?|word files?|word dosya\w*|word belge\w*)\b/u.test(q);
    const file = /\b(?:files?|documents?|folders?|directories|directory|paths?|dosya\w*|belge\w*|klasor\w*|dizin\w*|dosya yolu)\b/u.test(q);
    const saveToChat = /\b(?:save|kaydet\w*)\b/u.test(q) && /\b(?:to chatgpt|to (?:the )?(?:chat|conversation)|chatgpt ye|sohbete)\b/u.test(q);
    const edit = /\b(?:edit|modify|update|write|create|convert|merge|split|replace|rename|copy|move|delete|extract|verify|check|duzenle\w*|degistir\w*|guncelle\w*|yaz\w*|olustur\w*|donustur\w*|birlestir\w*|bol|yeniden adlandir\w*|kopyala\w*|tasi\w*|sil\w*|cikar\w*|dogrula\w*|kontrol et)\b/u.test(q) || (!saveToChat && /\b(?:save|kaydet\w*)\b/u.test(q));
    const locate = /\b(?:find|locate|search|list|exists|existence|bul\w*|ara\w*|listele\w*|var mi)\b/u.test(q);
    const read = /\b(?:read|inspect|open|view|oku\w*|incele\w*|ac|goruntule\w*)\b/u.test(q);
    const exportFile = saveToChat || /\b(?:export|attach|send|upload|transfer|aktar\w*|gonder\w*|ekle\w*|yukle\w*)\b/u.test(q) && /\b(?:chatgpt|chat|conversation|sohbet\w*|attachment|export)\b/u.test(q);
    const importFile = /\b(?:import|download|save|indir\w*|kaydet\w*)\b/u.test(q) && /\b(?:attachment|from chatgpt|from chat|from conversation|chatgpt den|sohbetten|ek dosya)\b/u.test(q);
    // Explicit transfer takes the real bridge route, not a shell workaround.
    if (importFile && (file || format || q.includes("attachment")) && !exportFile)
        return {
            routes: ["files.file_import"], note: "Use file_import with the actual ChatGPT attachment supplied through the file bridge; destination is optional. It imports bytes, not document contents."
        };
    if (exportFile && (file || format) && !edit && !locate && !read)
        return {
            routes: ["files.file_export"], note: "Use file_export with the accessible existing local file path to intentionally attach it to the current ChatGPT conversation."
        };
    const shell = platform === "win32"
        ? "Use PowerShell syntax (shell: powershell; prefer pwsh if PowerShell 7 is installed). Check available commands with Get-Command and literal paths with Test-Path -LiteralPath."
        : "Use zsh with correctly quoted paths; check available commands with command -v and paths with test -e.";
    if (format && (edit || read || locate || q.split(" ").length === 1)) {
        return { routes: ["runtime.terminal_exec", ...(exportFile ? ["files.file_export"] : [])],
            note: "No dedicated document-format editor/reader is exposed. Use terminal_exec with suitable locally installed tools or libraries; check availability before choosing a method. " + shell + " file_excerpt reads plain UTF-8 text, not a structured document. Preserve the original unless replacement was requested; verify the result. Use file_export only to intentionally return the finished file to ChatGPT." };
    }
    if (/\b(?:python docx|python library|python libraries|python module|python package|python kutuphane\w*|installed (?:tools|commands|libraries|packages)|missing (?:command|library|module|dependency)|kurulu (?:arac\w*|komut\w*|kutuphane\w*|paket\w*)|eksik (?:kutuphane\w*|paket\w*))\b/u.test(q)) {
        return { routes: ["runtime.terminal_exec"], note: "Inspect the actual installed environment before choosing a command or library. " + shell + " Python and third-party packages are not guaranteed to be installed. Do not assume a missing dependency requires installation." };
    }
    if (/\b(?:apply patch|apply_patch|exact text edit|exact text replacement|replace exact text|metin yamasi|kesin metin degistir|dosyayi yamala)\b/u.test(q)) {
        if (platform !== "darwin")
            return { routes: ["files.file_excerpt", "runtime.terminal_exec"], note: "Checked apply_patch is macOS-only; on Windows it is unavailable pending security metadata verification. Inspect the actual file and use authorized terminal_exec with the platform-appropriate syntax and verify the resulting state. " + shell };
        return { routes: ["files.file_excerpt", "files.apply_patch"], note: "On macOS, inspect the actual existing UTF-8 file and request include_hash:true for the optional revision guard. Apply exact unique before/after hunks; do not invent context or retry an uncertain write. Use terminal_exec for general file operations." };
    }
    if (!edit && !format && ((file && locate) || /\b(?:search code|literal (?:content|text) search|find in project|search project|proje icinde ara|metin ara)\b/u.test(q)) &&
        !/\b(?:regex|regular expression|git|changed files|modified files|repository status|exhaustive|tam tarama|duzenli ifade)\b/u.test(q)) {
        return { routes: ["files.project_search", "runtime.terminal_exec"], note: "Use project_search for bounded ordinary-file path or literal text search inside a known project; set include_hash:true when preparing checked edits. It returns matching context and reports omissions; use file_excerpt for one known line range or same-project ranges in one call. Use terminal_exec for regex, Git filters, exhaustive custom scans or other authorized filesystem work." };
    }
    if (file && (locate || edit)) {
        return { routes: ["runtime.terminal_exec", ...(exportFile ? ["files.file_export"] : [])], note: "Use terminal_exec for general local filesystem operations. Choose an accessible starting directory; the shell runs with the logged-in OS user’s permissions. " + shell + " A known absolute path can be used directly; project is a directory or project ID, not the document itself. Observe the actual path and result before another action." };
    }
    return undefined;
}
// Ranking only distinguishes distances at or below the typo threshold.
// Evaluate the narrow edit band, retaining the exact distance within it.
function distance(a, b, threshold) {
    if (Math.abs(a.length - b.length) > threshold)
        return threshold + 1;
    const outside = threshold + 1;
    let previous = new Uint8Array(b.length + 1).fill(outside);
    let current = new Uint8Array(b.length + 1).fill(outside);
    for (let j = 0; j <= Math.min(b.length, threshold); j++)
        previous[j] = j;
    for (let i = 1; i <= a.length; i++) {
        const from = Math.max(1, i - threshold), to = Math.min(b.length, i + threshold);
        current[from - 1] = from === 1 ? Math.min(i, outside) : outside;
        let rowMin = current[from - 1];
        for (let j = from; j <= to; j++) {
            current[j] = Math.min(outside, current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            rowMin = Math.min(rowMin, current[j]);
        }
        if (to < b.length)
            current[to + 1] = outside;
        if (rowMin > threshold)
            return outside;
        [previous, current] = [current, previous];
    }
    return previous[b.length];
}
export function rankCapabilities(candidates, query) {
    const q = normalize(query), tokens = normalizedWords(q), compact = q.replace(/ /g, "");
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
        const strong = new Set(normalizedWords([name, title, normalize(domain), ...aliases].join(" "))), weak = new Set(normalizedWords(description));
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
            const d = Math.min(...[name, full].map(n => distance(compact, n.replace(/ /g, ""), threshold)));
            if (d <= threshold)
                score = Math.max(score, 400 - d * 30);
            // A platform synonym can be misspelled even when its real operation
            // name is entirely different (e.g. screenshoot -> macOS see).
            const aliasDistance = Math.min(...aliases.map(a => distance(compact, a.replace(/ /g, ""), threshold)));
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
    // Keep the schema discoverable for cached clients, but never advertise
    // an invocation example for an operation that is not supported here.
    if (domain === "files" && name === "apply_patch" && platform !== "darwin")
        return undefined;
    const windows = platform === "win32";
    const examples = {
        "runtime.terminal_exec": { project: "<project>", command: windows ? "Get-Location" : "pwd", ...(windows ? { shell: "powershell" } : {}), max_output_chars: 8000 },
        "runtime.process_logs": { process_id: "<process_id>", cursor: 0, max_chars: 8000 },
        "runtime.process_wait": { process_id: "<process_id>", wait_ms: 10000 },
        "runtime.parallel_batch": { view: "compact", calls: [{ domain: "runtime", operation: "terminal_exec", arguments: { command: windows ? "Get-Location" : "pwd", retain_output: false } }, { domain: "runtime", operation: "process_list", arguments: {} }] },
        "runtime.batch_result": { result_id: "<resultRef.id>", cursor: 0, max_chars: 8000 },
        "runtime.connection_diagnosis": { target: "local" },
        "runtime.system_doctor": {},
        "runtime.task_list": { view: "summary", status: "active", limit: 20 },
        "runtime.task_read": { task_id: "<observed task ID>", view: "context" },
        "runtime.task_recovery_history": { task_id: "<observed task ID>", limit: 20 },
        "runtime.task_workers": { parent_task_id: "<observed root task ID>", limit: 4 },
        "runtime.harness_metrics": { window_minutes: 60, include_latency: true },
        "files.list_projects": {},
        "files.project_context": { project: "<project>" },
        "files.file_excerpt": { project: "<project>", path: "<relative path>", start_line: 1, line_count: 80 },
        "files.project_search": { project: "<project>", scope: "src", query: "validateOrder", include_globs: ["*.ts"], context_lines: 3, include_hash: true },
        "files.apply_patch": { project: "<project>", files: [{ path: "src/app.ts", hunks: [{ before: "const count = 1;", after: "const count = 2;" }] }] },
        "files.image_view": { path: "<existing PNG/JPEG/WebP path>" },
        "files.file_export": { path: "<existing absolute file path>" },
        "browser.open": { url: "https://example.com" },
        "browser.new_tab": { url: "https://example.com" },
        "browser.tabs": {},
        "browser.status": {},
        "browser.reload_extension": { target: "agent" },
        "browser.snapshot": {},
        "browser.links": { tab_id: 123, query: "<observed link label>", max_links: 20 },
        "browser.table_read": { tab_id: 123, max_rows: 30, max_columns: 12 },
        "browser.click": { tab_id: 123, ref: "@e3", after: { wait_for: "text", text: "<expected visible result>", snapshot: "full" } },
        "browser.click_known": { tab_id: 123, role: "button", name: "<exact known accessible name>" },
        "browser.wait": { tab_id: 123, semantic_ready: { query: "<expected visible control>" }, snapshot: "full" },
        "browser.hover": { tab_id: 123, ref: "@e3", after: { snapshot: "delta" } },
        "browser.scroll": { tab_id: 123, direction: "down", pixels: 600, after: { snapshot: "full", scope: "viewport" } },
        "browser.scroll_into_view": { tab_id: 123, ref: "@e3", after: { snapshot: "full", scope: "viewport" } },
        "browser.fill": { ref: "<current snapshot ref>", value: "<text>" },
        "browser.select": { tab_id: 123, ref: "@e3", option: "<visible label or value>" },
        "browser.form_fill": { tab_id: 123, snapshot_id: "<current snapshot.id>", document_generation: 2, steps: [{ action: "fill", ref: "@e3", value: "<text>" }, { action: "select", ref: "@e4", option: "<visible label or value>" }] },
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
        "integrations.brain_read": { id: "<observed Brain record ID>" },
        "integrations.skills_list": {},
        "integrations.skill_read": { id: "<observed skill ID>" },
        "integrations.http_profiles": {},
        "integrations.telegram_send_message": { message: "<message>" },
    };
    return examples[domain + "." + name];
}
