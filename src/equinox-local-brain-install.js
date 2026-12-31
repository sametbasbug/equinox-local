import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFile as execFileCallback, spawn } from "node:child_process";
import { promisify } from "node:util";
import { protectWindowsPrivateStatePath } from "./equinox-local-private-state.js";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
// Reviewed upstream release; never resolve `latest` or execute an unpinned URL.
export const BRAIN_RELEASE = Object.freeze({ version: "3.45.3", bytes: 1352647,
    sha256: "b7c38c7ddad8d6b50fde7a9031f095f7db69558c2cd9c746684be83aa42ddd1f",
    url: "https://github.com/avenoxai/avenoxbeyin/releases/download/v3.45.3/beyin-v3-3.45.3.zip" });
// These official manifests share runtime schema 1 with no package migrations.
export const BRAIN_COMPATIBLE_VERSIONS = Object.freeze(["3.17.0", "3.18.0", "3.19.0", "3.20.0", "3.21.0", "3.21.1", "3.21.2", "3.22.0", "3.23.0", "3.24.0", "3.25.0", "3.25.1", "3.25.2", "3.26.0", "3.27.0", "3.28.0", "3.28.1", "3.28.2", "3.29.0", "3.30.0", "3.31.0", "3.32.0", "3.33.0", "3.34.0", "3.35.0", "3.36.0", "3.37.0", "3.38.0", "3.39.0", "3.40.0", "3.40.1", "3.41.0", "3.41.1", "3.41.2", "3.42.0", "3.42.1", "3.42.2", "3.42.3", "3.42.4", "3.43.0", "3.43.1", "3.43.2", "3.43.3", "3.43.4", "3.44.0", "3.44.1", "3.44.2", "3.45.0", "3.45.1", "3.45.2", "3.45.3"]);
export function brainVersionCompatible(version) { return BRAIN_COMPATIBLE_VERSIONS.includes(version); }
export function brainUpdateAvailable(version) {
    if (!/^3\.\d+\.\d+$/u.test(version))
        return false;
    const actual = version.split(".").map(BigInt), target = BRAIN_RELEASE.version.split(".").map(BigInt);
    for (let i = 0; i < 3; i++) {
        if (actual[i] !== target[i])
            return actual[i] < target[i];
    }
    return false;
}
// Metadata discovery is optional and read-only; never use this redirect
// as an executable package URL. The reviewed SHA/size pin remains authority.
export async function checkLatestBrainVersion() {
    try {
        const url = "https://github.com/avenoxai/avenoxbeyin/releases/latest";
        const response = await fetch(url, { redirect: "manual", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(8000) });
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (![301, 302, 303, 307, 308].includes(response.status) || !location)
            return null;
        const target = new URL(location, url);
        if (target.origin !== "https://github.com" || target.username || target.password || target.search || target.hash)
            return null;
        return /^\/avenoxai\/avenoxbeyin\/releases\/tag\/v(\d+\.\d+\.\d+)$/u.exec(target.pathname)?.[1] ?? null;
    }
    catch {
        return null;
    }
}
const LICENSE = `MIT License

Copyright (c) 2026 Avenox

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
const execFile = promisify(execFileCallback);
function invalid(message) { return Object.assign(new Error(message), { statusCode: 400 }); }
function pythonEnvironment() {
    // The optional upstream engine never inherits runtime API keys, agent
    // session variables, Python injection environment or arbitrary PATH aliases.
    const env = {};
    for (const [key, value] of Object.entries(process.env)) {
        if (["HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL"].includes(key.toUpperCase()))
            env[key] = value;
    }
    return env;
}
async function pythonCandidates() {
    if (process.platform === "darwin")
        return ["/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/Library/Frameworks/Python.framework/Versions/Current/bin/python3"].map(command => ({ command, prefix: [] }));
    if (process.platform !== "win32")
        return [];
    const candidates = [];
    const windows = process.env.SystemRoot || process.env.WINDIR;
    const local = process.env.LOCALAPPDATA;
    if (windows && path.isAbsolute(windows))
        candidates.push({ command: path.join(windows, "py.exe"), prefix: ["-3"] });
    if (local && path.isAbsolute(local)) {
        // Modern Python Install Manager stores real runtimes here. Avoid its
        // auto-installing aliases: probe only an existing interpreter binary.
        const managed = path.join(local, "Python");
        for (const entry of (await fs.readdir(managed, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory() && /^pythoncore-3\.\d{2}-(?:32|64|arm64)$/iu.test(e.name)).sort((a, b) => b.name.localeCompare(a.name)).slice(0, 12))
            candidates.push({ command: path.join(managed, entry.name, "python.exe"), prefix: [] });
        const root = path.join(local, "Programs", "Python");
        candidates.push({ command: path.join(root, "Launcher", "py.exe"), prefix: ["-3"] });
        for (const entry of (await fs.readdir(root, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory() && /^Python3\d{2}(?:-arm64|-32|-64)?$/iu.test(e.name)).sort((a, b) => b.name.localeCompare(a.name)).slice(0, 12))
            candidates.push({ command: path.join(root, entry.name, "python.exe"), prefix: [] });
    }
    for (const root of new Set([process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramW6432].filter((value) => typeof value === "string" && path.isAbsolute(value)))) {
        for (const entry of (await fs.readdir(root, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory() && /^Python3\d{2}(?:-arm64|-32|-64)?$/iu.test(e.name)).sort((a, b) => b.name.localeCompare(a.name)).slice(0, 12))
            candidates.push({ command: path.join(root, entry.name, "python.exe"), prefix: [] });
    }
    return candidates;
}
async function resolveBrainPython() {
    for (const { command, prefix } of await pythonCandidates()) {
        try {
            const real = await fs.realpath(command);
            if (!(await fs.stat(real)).isFile())
                continue;
            const { stdout } = await execFile(real, [...prefix, "-I", "-X", "utf8", "-c", "import sys, json; print(json.dumps({'path':sys.executable,'version':list(sys.version_info[:3])}))"], { windowsHide: true, timeout: 3000, maxBuffer: 8192, env: pythonEnvironment() });
            const result = JSON.parse(stdout);
            if (!Array.isArray(result.version) || result.version.length !== 3 || !result.version.every((v) => typeof v === "number" && Number.isInteger(v) && v >= 0) || result.version[0] !== 3 || result.version[1] < 11 || typeof result.path !== "string" || !path.isAbsolute(result.path))
                continue;
            const executable = await fs.realpath(result.path);
            if ((await fs.stat(executable)).isFile())
                return { executable, version: result.version.join(".") };
        }
        catch { /* Try the next explicit standard installation location. */ }
    }
    throw invalid("Python 3.11 or newer is required. Install Python from python.org or a standard system installation before continuing.");
}
export async function findBrainPython() { return (await resolveBrainPython()).executable; }
async function downloadRelease() {
    const signal = AbortSignal.timeout(30_000);
    const options = { redirect: "manual", cache: "no-store", credentials: "omit", signal };
    let response = await fetch(BRAIN_RELEASE.url, options);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location)
            throw new Error("Missing release redirect.");
        const target = new URL(location, BRAIN_RELEASE.url);
        if (target.protocol !== "https:" || target.hostname !== "release-assets.githubusercontent.com" || target.port || target.username || target.password || !target.pathname.startsWith("/github-production-release-asset/"))
            throw new Error("Unexpected release redirect.");
        await response.body?.cancel();
        response = await fetch(target, { ...options, redirect: "error" });
    }
    if (!response.ok || !response.body)
        throw new Error("Release download failed.");
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    try {
        while (true) {
            const result = await reader.read();
            if (result.done)
                break;
            length += result.value.length;
            if (length > BRAIN_RELEASE.bytes)
                throw new Error("Release exceeds the expected size.");
            chunks.push(Buffer.from(result.value));
        }
    }
    finally {
        await reader.cancel().catch(() => { });
        reader.releaseLock();
    }
    const data = Buffer.concat(chunks, length);
    if (length !== BRAIN_RELEASE.bytes || createHash("sha256").update(data).digest("hex") !== BRAIN_RELEASE.sha256)
        throw new Error("Release integrity verification failed.");
    return data;
}
const EXTRACT = `import pathlib, stat, sys, zipfile
root = pathlib.Path(sys.argv[2])
with zipfile.ZipFile(sys.argv[1]) as archive:
    entries = archive.infolist()
    if len(entries) > 256 or sum(e.file_size for e in entries) > 8 * 1024 * 1024:
        raise ValueError('archive bounds')
    seen = set()
    for entry in entries:
        name = entry.filename.rstrip('/')
        parts = name.split('/')
        if not name or any(not p or p in ('.', '..') or ':' in p or '\\\\' in p or p.endswith(('.', ' ')) for p in parts):
            raise ValueError('unsafe archive path')
        key = name.casefold()
        if key in seen or stat.S_IFMT(entry.external_attr >> 16) not in (0, stat.S_IFREG, stat.S_IFDIR):
            raise ValueError('duplicate or unsafe archive entry')
        seen.add(key)
    archive.extractall(root)
`;
export async function installBrainVault(vault, stateRoot) {
    const directory = await fs.lstat(vault).catch(() => null);
    if (!directory?.isDirectory() || directory.isSymbolicLink())
        throw invalid("Select a new empty folder for the memory vault.");
    const canonical = await fs.realpath(vault);
    const ownedRoot = await fs.realpath(stateRoot);
    const relative = path.relative(ownedRoot, canonical);
    if (!relative || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative)))
        throw invalid("Choose a vault outside Equinox Local's managed state folder.");
    if ((await fs.readdir(canonical)).length)
        throw invalid("New vault installation requires an empty folder. Use Connect existing for an existing Beyin vault.");
    const python = await findBrainPython();
    const staging = await fs.mkdtemp(path.join(stateRoot, ".brain-install-"));
    try {
        if (process.platform === "win32")
            await protectWindowsPrivateStatePath({ target: staging, type: "directory" });
        const archive = path.join(staging, "release.zip");
        const packageRoot = path.join(staging, "package");
        await fs.writeFile(archive, await downloadRelease(), { flag: "wx", mode: 0o600 });
        await fs.mkdir(packageRoot, { mode: 0o700 });
        await execFile(python, ["-I", "-X", "utf8", "-c", EXTRACT, archive, packageRoot], { cwd: staging, env: pythonEnvironment(), windowsHide: true, timeout: 15000, maxBuffer: 64 * 1024 });
        // Recheck the user's target after network work. Upstream owns the local
        // installer and state binding; EL never overwrites an existing vault.
        if (await fs.realpath(vault) !== canonical || (await fs.readdir(canonical)).length)
            throw invalid("The selected folder changed. Choose an empty folder again.");
        await execFile(python, ["-I", "-X", "utf8", path.join(packageRoot, "scripts", "install_v3.py"), "--vault", canonical], { cwd: staging, env: pythonEnvironment(), windowsHide: true, timeout: 60000, maxBuffer: 256 * 1024 });
        await fs.writeFile(path.join(canonical, "AVENOX-BEYIN-LICENSE.txt"), LICENSE, { flag: "wx", mode: 0o600 });
    }
    catch (error) {
        if (error?.statusCode === 400)
            throw error;
        throw invalid("Brain installation could not finish. Any created vault files have been preserved; inspect the folder before retrying.");
    }
    finally {
        await removeBrainStaging(staging);
    }
}
// Use the reviewed source archive instead of importing executable code from
// a user-selected existing vault. The cache is data, verified on every use.
async function removeBrainStaging(staging) {
    try {
        await fs.rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
    catch (error) {
        console.warn("Brain temporary staging cleanup deferred:", error.code ?? "unknown");
    }
}
function releaseCache(stateRoot) { return path.join(stateRoot, `brain-${BRAIN_RELEASE.version}.zip`); }
async function cachedRelease(stateRoot) {
    const { data } = await readBoundedNormalFile(releaseCache(stateRoot), { minBytes: BRAIN_RELEASE.bytes, maxBytes: BRAIN_RELEASE.bytes, requireSingleLink: true });
    if (createHash("sha256").update(data).digest("hex") !== BRAIN_RELEASE.sha256)
        throw invalid("Brain engine integrity check failed.");
    return data;
}
export async function brainEngineDiagnostics(stateRoot) {
    // One fresh interpreter probe supplies both its canonical path and version.
    // The archive check is independent, read-only, and never invokes the engine.
    const [python, archive] = await Promise.all([
        resolveBrainPython().then(result => result.version).catch(() => null),
        cachedRelease(stateRoot).then(() => "verified").catch(error => error.code === "ENOENT" ? "not-prepared" : "invalid"),
    ]);
    return { python, archive };
}
async function prepareVerifiedBrainEngine(stateRoot) {
    // The immediately following operation uses this exact canonical interpreter
    // and the bytes already checked for ordinary-file identity, length and the
    // pinned SHA. Never reuse executable code or verification across invocations.
    const python = await findBrainPython();
    try {
        return { python, data: await cachedRelease(stateRoot) };
    }
    catch (error) {
        if (error.code !== "ENOENT")
            throw invalid("The cached Brain engine is invalid.");
    }
    const data = await downloadRelease();
    const file = releaseCache(stateRoot);
    const temporary = file + "." + randomUUID() + ".tmp";
    try {
        const handle = await fs.open(temporary, "wx", 0o600);
        try {
            await handle.writeFile(data);
            await handle.sync();
        }
        finally {
            await handle.close();
        }
        if (process.platform === "win32")
            await protectWindowsPrivateStatePath({ target: temporary, type: "file" });
        await fs.rename(temporary, file);
    }
    finally {
        await fs.rm(temporary, { force: true }).catch(() => { });
    }
    // Verify the committed cache on first preparation as well.
    return { python, data: await cachedRelease(stateRoot) };
}
const MEMORY = `import json, pathlib, sys
sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(sys.argv[1]) / 'template/.claude/scripts'))
from beyin_v3 import MemoryStore, _status_allowed, _untrusted, _tokens, _stem, _fold, STOPWORDS, TASK_SEARCH_FIELDS, _is_task, TERM_DICTIONARY_SOURCE
from beyin_v3_jev import remote_gate
from beyin_v3_sync import parse, EXCLUDED_DIRS
from beyin_v3_index import exclusions, applied_keys, root_keys, root_applied_keys, path_excluded
from beyin_v3_secrets import redact
import hashlib, re
request = json.load(sys.stdin)
fields = ('id','source','title','text','kind','status','visibility','updated_at','text_truncated','revision','source_sha256','owner')
def project_record(item, source, store):
    result = {k:(item[k] if k in item else source[k]) for k in fields if k in item or (k in source and k != 'text')}
    # List cards omit task metadata. Deliver the same screened, bounded task
    # fields in both modes; never use hidden/raw metadata for term coverage.
    if _is_task(source):
        for key in TASK_SEARCH_FIELDS:
            value = item.get(key, source.get(key))
            if isinstance(value, str):
                screened = redact(value, store.state_dir, preserve_status=True)[0]
                result[key] = screened if len(screened) <= 1000 else screened[:999] + '…'
    return result
def delivery_gate(store):
    try:
        gate = remote_gate(store)
        keys, report = exclusions(store.state_dir, store.vault_root)
        excluded = applied_keys(keys, EXCLUDED_DIRS)
        root_excluded = root_applied_keys(root_keys(report), EXCLUDED_DIRS)
        # A newly excluded directory can still have rows in the old index.
        # Respect the live local index scope before delivering any source,
        # including exact reads and dictionary expansion.
        return lambda record: gate(record) and not any(
            path_excluded(source, excluded, root_excluded) for source in
            [record['source']] + [item['source'] for item in record.get('homepage_dependencies', [])])
    except (ValueError, OSError):
        # Never relay upstream errors containing vault paths or policy data.
        print(json.dumps({'error':'invalid_remote_policy'}))
        sys.exit(0)
def remote(record, store, gate):
    # Apply the reviewed upstream local-only path and sensitivity policy to
    # ChatGPT delivery as well as its original advisor use. Reparse the fresh
    # bounded source, since older indexes can miss privacy or trust aliases.
    try:
        if not gate(record) or _untrusted(record):
            return False
        relative = store._source(record['source'])
        with (store.vault_root / relative).open('rb') as source:
            raw = source.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024 or hashlib.sha256(raw).hexdigest() != record.get('source_sha256'):
            return False
        metadata, _ = parse(raw.decode('utf-8-sig'))
        current = {**metadata, 'source':record['source'], 'homepage_dependencies':record.get('homepage_dependencies', [])}
        return not _untrusted(metadata) and gate(current)
    except (OSError, ValueError, UnicodeError, TypeError):
        return False
def visible_exact(store, record_id, project):
    gate = delivery_gate(store)
    records = store._records()
    eligible, _ = store._eligible('internal', project, records=records)
    retired = store._superseded_ids(records)
    return next((r for r in eligible if r['id'] == record_id and r['id'] not in retired and _status_allowed(r, None) and remote(r, store, gate)), None)
if request['action'] == 'sync':
    from beyin_v3_sync import SyncEngine
    result = SyncEngine(request['vault'], request['state']).sync(full=request.get('full', False))
    print(json.dumps({'status':result.get('status', 'succeeded')}, ensure_ascii=False))
elif request['action'] == 'lifecycle_sync':
    from beyin_v3_preferences import read, claim_check
    prefs = read(request['vault'])
    if prefs['context_mode'] == 'off' or not prefs['auto_sync'] or not claim_check(request['state'],prefs,request['event']):
        print(json.dumps({'status':'skipped'}))
    else:
        from beyin_v3_sync import SyncEngine
        result = SyncEngine(request['vault'],request['state']).sync()
        print(json.dumps({'status':result.get('status','succeeded')}))
elif request['action'] in ('search','context'):
    budget = request['budget']
    context_mode = None
    if request['action'] == 'context':
        from beyin_v3_preferences import read
        prefs = read(request['vault'])
        context_mode = prefs['context_mode']
        if context_mode == 'off':
            print(json.dumps({'records':[],'citations':[],'abstained':True,'contextMode':'off','reason':'Manual profile disables contextual assistance; explicit brain_search remains available.'}))
            sys.exit(0)
        budget = min(budget,prefs['context_chars'])
    store = MemoryStore(request['state'], request['vault'], read_only=True)
    from beyin_v3_preferences import read_context_share
    list_mode = request.get('mode') == 'list'
    share = 'top' if list_mode else request.get('share') or read_context_share(request['state'])[0]
    gate = delivery_gate(store)
    # The dictionary can influence returned records even if it is not itself
    # delivered. Do not let a local-only, untrusted, stale or secret-bearing
    # dictionary broaden a remote query. Upstream handles scope/status/ranking.
    use_dictionary = False
    if request.get('term_dictionary', False):
        dictionaries = [r for r in store._records() if r.get('source') == TERM_DICTIONARY_SOURCE]
        use_dictionary = bool(dictionaries) and all(
            remote(r, store, gate) and not redact(str(r.get('text', '')), store.state_dir)[1]
            for r in dictionaries)
    result = store.retrieve(request['query'], project=request.get('project'), audience='internal', limit=request['limit'], budget_chars=budget, explicit=True, share=share, list_mode=list_mode, term_dictionary=use_dictionary)
    # List cards omit some visibility metadata. Resolve all delivered IDs back
    # to current eligible source records before any card or text leaves EL.
    source_records = {r['id']:r for r in result.sources} if hasattr(result, 'sources') else {}
    records = []
    for item in result['records']:
        source = source_records.get(item['id'])
        if source is None or not remote(source, store, gate):
            continue
        records.append(project_record(item, source, store))
    # Recompute coverage on the delivered excerpts, never on filtered private
    # records. Upstream 3.18/3.19 exposes unmatched query terms to agents.
    covered = set()
    for record in records:
        covered.update(_tokens(' '.join(str(record.get(key,'')) for key in ('text','title',*TASK_SEARCH_FIELDS))))
    missing = sorted({word for word in re.findall(r'[a-z0-9]+', _fold(request['query'])) if _stem(word) not in STOPWORDS | covered})
    output = {'records':records,'citations':[{'id':r['id'],'source':r['source']} for r in records],'abstained':not records,'truncated':result.get('truncated',False) or len(records)!=len(result['records']),'stale_count':result.get('stale_count',0),'mode':'list' if list_mode else 'context','share':share,**({'contextMode':context_mode,'budget':budget} if context_mode is not None else {})}
    if len(json.dumps({**output,'unmatched_terms':missing},ensure_ascii=False)) <= budget:
        output['unmatched_terms'] = missing
    print(json.dumps(output,ensure_ascii=False))
elif request['action'] == 'read':
    store = MemoryStore(request['state'], request['vault'], read_only=True)
    record = visible_exact(store, request['id'], request.get('project'))
    if record is None:
        print(json.dumps({'found':False}))
    else:
        item = project_record(record, record, store)
        text = item.get('text', '')
        item['text'] = text[:request['budget']]
        item['text_truncated'] = len(text) > request['budget']
        print(json.dumps({'found':True,'record':item,'citation':{'id':item['id'],'source':item['source']}},ensure_ascii=False))
elif request['action'] == 'create':
    from beyin_v3_sync import SyncEngine
    from beyin_v3_secrets import redact
    import hashlib
    engine = SyncEngine(request['vault'], request['state'])
    # Always screen EL agent writes without changing the shared vault's preferences.
    if any(redact(request[field], engine.state)[1] for field in ('title','text','project') if request.get(field)):
        print(json.dumps({'status':'refused','reason':'Potential secret detected; remove it before saving.'}))
        sys.exit(0)
    key = 'el-' + hashlib.sha256(request['key'].encode('ascii')).hexdigest()
    record_id = key
    source = 'notes/' + key + '.md'
    metadata = {'id':record_id,'title':request['title'],'kind':'note','revision':1,'status':'active','visibility':'internal','facts':{'origin':'Equinox Local / ChatGPT Web'}}
    if request.get('project'):
        metadata['project'] = request['project']
    result = engine.note_create(source, request['text'], metadata, idempotency_key=key)
    print(json.dumps({'status':result['status'],'id':record_id,'source':source,'sha256':result['sha256'],'secrets_redacted':result.get('secrets_redacted',0)},ensure_ascii=False))
elif request['action'] == 'diagnostics':
    store = MemoryStore(request['state'],request['vault'],read_only=True)
    from beyin_v3_preferences import read
    preferences = read(request['vault'])
    with store._connect() as db:
        healthy = db.execute('PRAGMA quick_check(1)').fetchone()[0] == 'ok'
    print(json.dumps({'indexHealthy':healthy,'preferencesValid':True}))
elif request['action'] in ('preferences','profile'):
    from beyin_v3_preferences import read, save, PROFILES
    prefs = save(request['vault'], {}, profile=request['profile']) if request['action'] == 'profile' else read(request['vault'])
    profile = next((name for name,values in PROFILES.items() if all(prefs.get(k)==v for k,v in values.items() if k!='secret_filter')), 'custom')
    print(json.dumps({'profile':profile,'autoSync':prefs['auto_sync'],'contextMode':prefs['context_mode'],'contextChars':prefs['context_chars'],'intervalMinutes':prefs['interval_minutes'],'secretFilter':prefs['secret_filter']}))
elif request['action'] in ('edit','task_create','task_update','receipt'):
    from beyin_v3_sync import SyncEngine, parse
    from beyin_v3_secrets import redact
    import hashlib
    engine = SyncEngine(request['vault'], request['state'])
    store = engine.store
    action = request['action']
    if any(redact(request[field], engine.state)[1] for field in ('title','text','project','new','owner','nextAction','summary') if request.get(field)):
        print(json.dumps({'status':'refused','reason':'Potential secret detected; remove it before saving.'}))
        sys.exit(0)
    if action == 'edit':
        record = visible_exact(store, request['id'], request.get('project'))
        if record is None or record.get('kind') != 'note' or not record['source'].startswith(('notes/','knowledge/')):
            raise ValueError('current visible human note required')
        note = engine.note_read(record['source'])
        if not note['exists'] or note['sha256'] != request['sha256']:
            raise ValueError('source changed; reread the note')
        metadata, body = parse(note['content'])
        old, new = request['old'], request['new']
        if body.count(old) != 1 or note['content'].count(old) != 1:
            raise ValueError('body anchor must be unique')
        candidate = note['content'].replace(old,new,1)
        if parse(candidate)[0] != metadata or redact(candidate,engine.state)[1]:
            raise ValueError('metadata changes or secrets are not allowed')
        result = engine.note_edit({'source':record['source'],'expected_sha256':request['sha256'],'edits':[{'old':old,'new':new}]})
        print(json.dumps({'status':result['status'],'id':record['id'],'source':record['source'],'sha256':result['sha256']}))
    elif action == 'task_create':
        record_id = 'el-task-' + hashlib.sha256(request['key'].encode('ascii')).hexdigest()
        source = 'tasks/' + record_id + '.md'
        metadata = {'id':record_id,'title':request['title'],'kind':'task','revision':1,'status':'inbox','owner':request['owner'],'visibility':'internal','facts':{'origin':'Equinox Local / ChatGPT Web'}}
        if request.get('project'):
            metadata['project'] = request['project']
        if request.get('nextAction'):
            metadata['next_action'] = request['nextAction']
        result = engine.task_create(source,request['text'],metadata)
        print(json.dumps({'status':'succeeded','id':record_id,'source':source,'revision':result['revision']}))
    elif action == 'task_update':
        record = visible_exact(store,request['id'],request.get('project'))
        if record is None or record.get('kind') != 'task' or not record['source'].startswith('tasks/'):
            raise ValueError('current visible task required')
        changes = {'status':request['status']}
        if 'nextAction' in request:
            changes['next_action'] = request['nextAction']
        result = engine.update_task(record['id'],request['revision'],changes)
        print(json.dumps({'status':'succeeded','taskStatus':result['status'],'id':record['id'],'source':record['source'],'revision':result['revision']}))
    else:
        refs = []
        for record_id in request['refs']:
            record = visible_exact(store,record_id,request.get('project'))
            if record is None:
                raise ValueError('current visible evidence required')
            refs.append(record['source'])
        event_id = 'el-receipt-' + hashlib.sha256(request['key'].encode('ascii')).hexdigest()
        # Upstream lacks a ChatGPT harness enum. Its neutral manual receipt
        # explicitly attributes the origin without impersonating another client.
        result = engine.receipt(event_id,'Equinox Local / ChatGPT Web: '+request['summary'],refs,'manual')
        print(json.dumps({'status':result['status'],'id':event_id,'source':result['source']}))
else:
    raise ValueError('unsupported operation')
`;
export async function runBrainMemory(stateRoot, request) {
    const { data, python } = await prepareVerifiedBrainEngine(stateRoot);
    const staging = await fs.mkdtemp(path.join(stateRoot, ".brain-memory-"));
    let result;
    try {
        if (process.platform === "win32")
            await protectWindowsPrivateStatePath({ target: staging, type: "directory" });
        const archive = path.join(staging, "release.zip"), packageRoot = path.join(staging, "package");
        await fs.writeFile(archive, data, { flag: "wx", mode: 0o600 });
        await fs.mkdir(packageRoot, { mode: 0o700 });
        await execFile(python, ["-I", "-X", "utf8", "-c", EXTRACT, archive, packageRoot], { cwd: staging, env: pythonEnvironment(), windowsHide: true, timeout: 15000, maxBuffer: 65536 });
        // Request JSON travels over stdin, not the OS-visible process command line.
        const stdout = await new Promise((resolve, reject) => {
            const child = execFileCallback(python, ["-I", "-X", "utf8", "-c", MEMORY, packageRoot], { cwd: staging, env: pythonEnvironment(), windowsHide: true, timeout: 45000, maxBuffer: 256 * 1024, encoding: "utf8" }, (error, out) => error ? reject(error) : resolve(out));
            child.stdin?.on("error", () => { });
            child.stdin?.end(JSON.stringify(request));
        });
        result = JSON.parse(stdout);
    }
    catch {
        throw invalid("Brain operation could not finish. Check the vault, Python installation and local index in Control Center.");
    }
    finally {
        await removeBrainStaging(staging);
    }
    if (result?.error === "invalid_remote_policy")
        throw invalid("The Brain local-only sharing policy is invalid. Correct .beyin-remote.json in the vault before requesting remote memory; no record was delivered.");
    return result;
}
const UPDATE = `import json, pathlib, sys
sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(sys.argv[1]) / 'template/.claude/scripts'))
from beyin_v3_update import update
request = json.load(sys.stdin)
# No network or package selection in the updater: the reviewed zip is explicit.
result = update(request['vault'], request['state'], package=sys.argv[2], preview=request['preview'])
files = result.get('files', {})
if not isinstance(files, dict) or len(files) > 256:
    raise ValueError('invalid update plan')
hooks = result.get('trust_review_files', [])
if not isinstance(hooks, list) or len(hooks) > 64:
    raise ValueError('invalid trust review')
print(json.dumps({'status': result['status'], 'currentVersion': result.get('current_version'), 'version': result.get('version'),
    'files': files, 'trustReviewRequired': bool(result.get('trust_review_required')), 'trustReviewFiles': hooks}))
`;
export async function runBrainUpdate(stateRoot, connection, preview) {
    const { data, python } = await prepareVerifiedBrainEngine(stateRoot);
    const staging = await fs.mkdtemp(path.join(stateRoot, ".brain-update-"));
    try {
        if (process.platform === "win32")
            await protectWindowsPrivateStatePath({ target: staging, type: "directory" });
        const archive = path.join(staging, "release.zip"), packageRoot = path.join(staging, "package");
        await fs.writeFile(archive, data, { flag: "wx", mode: 0o600 });
        await fs.mkdir(packageRoot, { mode: 0o700 });
        await execFile(python, ["-I", "-X", "utf8", "-c", EXTRACT, archive, packageRoot], { cwd: staging, env: pythonEnvironment(), windowsHide: true, timeout: 15000, maxBuffer: 65536 });
        const stdout = await new Promise((resolve, reject) => {
            const child = execFileCallback(python, ["-I", "-X", "utf8", "-c", UPDATE, packageRoot, archive], { cwd: staging, env: pythonEnvironment(), windowsHide: true, timeout: preview ? 25000 : 80000, maxBuffer: 128 * 1024, encoding: "utf8" }, (error, out) => error ? reject(error) : resolve(out));
            child.stdin?.on("error", () => { });
            child.stdin?.end(JSON.stringify({ ...connection, preview }));
        });
        const report = JSON.parse(stdout);
        const safeRelative = (value) => typeof value === "string" && value.length <= 512 && !path.isAbsolute(value) && !value.includes("\\") && !value.split("/").some(part => part === ".." || !part) && !/[\u0000-\u001f\u007f]/u.test(value);
        if (!report || typeof report.status !== "string" || !report.files || Object.keys(report.files).length > 256 || Object.entries(report.files).some(([file, action]) => !safeRelative(file) || !["added", "removed", "updated", "unchanged"].includes(action)) || !Array.isArray(report.trustReviewFiles) || report.trustReviewFiles.some(file => !safeRelative(file)))
            throw Error("Invalid update report");
        return report;
    }
    catch {
        throw invalid(preview ? "Brain update could not be planned. Check the upstream doctor for pending recovery, managed-file conflicts or an unsupported package. No update was requested." : "Brain update could not be confirmed. Check the vault version and upstream doctor; use recover if needed. Do not repeat the update until its state is known.");
    }
    finally {
        await removeBrainStaging(staging);
    }
}
// The optional upstream web view is a separate, read-only, loopback-only
// child, not an EL management listener. No vault-installed scripts are run.
// Stdin stays open for ownership; EOF closes the view if its parent exits.
const WEB_VIEW = `import json, pathlib, sys, threading
sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(sys.argv[1]) / 'template/.claude/scripts'))
import beyin_v3_web as web
request = json.loads(sys.stdin.readline())
core = web.Core(request['vault'], request['state'])
server = web.bind(core, read_only=True)
stopped = threading.Event()
def announce(url):
    print(json.dumps({'url':url}), flush=True)
def commands():
    try:
        for command in sys.stdin:
            if command.strip() != 'open':
                break
            if core.runtime_changed():
                break
            announce(web.launch_url({'port':server.port,'token':server.token}))
    except Exception:
        pass
    finally:
        server.shutdown()
def watchdog():
    while not stopped.wait(15):
        if server.idle_expired() or core.runtime_changed():
            server.shutdown()
            return
try:
    announce(f'http://127.0.0.1:{server.port}/?token={server.launch_token}')
    threading.Thread(target=commands, daemon=True).start()
    threading.Thread(target=watchdog, daemon=True).start()
    server.serve_forever(poll_interval=0.5)
finally:
    stopped.set()
    server.server_close()
`;
export function validBrainWebLaunchUrl(value) {
    if (typeof value !== "string" || value.length > 200)
        return false;
    const match = /^http:\/\/127\.0\.0\.1:(\d{1,5})\/\?token=[A-Za-z0-9_-]{43}$/u.exec(value);
    return !!match && Number(match[1]) >= 1024 && Number(match[1]) <= 65535;
}
export async function startBrainWebView(stateRoot, connection) {
    const { data, python } = await prepareVerifiedBrainEngine(stateRoot);
    const staging = await fs.mkdtemp(path.join(stateRoot, ".brain-web-"));
    try {
        if (process.platform === "win32")
            await protectWindowsPrivateStatePath({ target: staging, type: "directory" });
        const archive = path.join(staging, "release.zip"), packageRoot = path.join(staging, "package");
        await fs.writeFile(archive, data, { flag: "wx", mode: 0o600 });
        await fs.mkdir(packageRoot, { mode: 0o700 });
        await execFile(python, ["-I", "-X", "utf8", "-c", EXTRACT, archive, packageRoot], { cwd: staging, env: pythonEnvironment(), windowsHide: true, timeout: 15000, maxBuffer: 65536 });
        const child = spawn(python, ["-I", "-X", "utf8", "-c", WEB_VIEW, packageRoot], { cwd: staging, env: pythonEnvironment(), windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
        let running = true, buffer = "";
        let pending = null;
        const fail = () => { const p = pending; pending = null; if (p) {
            clearTimeout(p.timeout);
            p.reject(invalid("Brain web view could not open."));
        } };
        const closed = new Promise(resolve => child.once("close", () => { running = false; fail(); void fs.rm(staging, { recursive: true, force: true }).catch(() => { }).finally(resolve); }));
        child.on("error", () => { running = false; fail(); });
        child.stdin.on("error", () => fail());
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk) => {
            buffer += chunk;
            if (buffer.length > 2048) {
                fail();
                child.kill();
                return;
            }
            const newline = buffer.indexOf("\n");
            if (newline < 0)
                return;
            const line = buffer.slice(0, newline);
            buffer = buffer.slice(newline + 1);
            const p = pending;
            pending = null;
            if (!p) {
                child.kill();
                return;
            }
            clearTimeout(p.timeout);
            try {
                const result = JSON.parse(line);
                if (!validBrainWebLaunchUrl(result.url))
                    throw Error();
                p.resolve(result.url);
            }
            catch {
                p.reject(invalid("Brain web view returned an invalid launch address."));
                child.kill();
            }
        });
        function request(command) {
            return new Promise((resolve, reject) => {
                if (!running || pending) {
                    reject(invalid("Brain web view is unavailable."));
                    return;
                }
                pending = { resolve, reject, timeout: setTimeout(() => { fail(); child.kill(); }, 20000) };
                child.stdin.write(command + "\n", error => { if (error) {
                    fail();
                    child.kill();
                } });
            });
        }
        async function stop() {
            const waitClosed = async (ms) => {
                let timer;
                try {
                    return await Promise.race([closed.then(() => true), new Promise(resolve => { timer = setTimeout(() => resolve(false), ms); })]);
                }
                finally {
                    clearTimeout(timer);
                }
            };
            if (running)
                child.stdin.end();
            if (await waitClosed(3000))
                return;
            child.kill("SIGTERM");
            if (await waitClosed(2000))
                return;
            child.kill("SIGKILL");
            if (!await waitClosed(2000))
                throw invalid("Brain web view did not close within its shutdown budget.");
        }
        try {
            const url = await request(JSON.stringify(connection));
            return { url, running: () => running, open: () => request("open"), stop };
        }
        catch (error) {
            await stop();
            throw error;
        }
    }
    catch {
        await fs.rm(staging, { recursive: true, force: true }).catch(() => { });
        throw invalid("Brain web view could not start. Check Python and the vault in Control Center.");
    }
}
