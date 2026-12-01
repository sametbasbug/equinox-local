import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { inspectPrivateStatePath, protectWindowsPrivateStatePath, verifyWindowsPrivateStateAcl } from "./equinox-local-private-state.js";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
const HASH = /^[a-f0-9]{64}$/u, APP = /^asdk_app_[a-f0-9]{24,64}$/u, VERSION = /^asdk_app_v_[a-f0-9]{24,64}$/u, INSTANCE = /^[a-f0-9-]{36}$/u;
const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });
const invalid = (message) => Object.assign(new Error(message), { statusCode: 400 });
function target(url) {
    const match = /^https:\/\/chatgpt\.com\/settings\/plugins-settings\/plugin_(asdk_app_[a-f0-9]{24,64})$/u.exec(url);
    if (!match || !APP.test(match[1]))
        throw invalid("Open the exact development plugin settings page in ChatGPT.");
    return match[1];
}
// Only the documented, visible development plugin settings surface. No
// hidden APIs, account switching, permission editing or confirmation clicks.
export function inspectConnectorSettings(snapshot, url, appId) {
    if (snapshot?.tab?.url !== url || snapshot?.truncated || snapshot?.restricted || snapshot?.refContextValid !== true || typeof snapshot.text !== "string")
        return null;
    const lines = String(snapshot.text).split("\n").map(line => line.replace(/ \[frame=[^\]]+\]$/u, "").trim());
    if (lines.some(line => /\b(?:dialog|alertdialog)\b|button "(?:Confirm|Approve|Allow|Continue|Install|Connect|Onayla|İzin ver|Devam et)"/iu.test(line)))
        return null;
    const staticValue = (label) => {
        const indices = lines.flatMap((line, i) => line === 'StaticText "' + label + '"' ? [i] : []);
        if (indices.length !== 1)
            return null;
        return /^StaticText "([^"]+)"$/u.exec(lines[indices[0] + 1] ?? "")?.[1] ?? null;
    };
    const id = staticValue("App ID") ?? staticValue("Uygulama kimliği");
    const versionId = staticValue("Version ID") ?? staticValue("Sürüm kimliği");
    const status = staticValue("Review status") ?? staticValue("İnceleme durumu");
    if (id !== appId || !versionId || !VERSION.test(versionId) || status !== "DEVELOPMENT")
        return null;
    const headings = lines.map(line => /^heading "([^"]{1,100})"$/u.exec(line)?.[1]).filter(Boolean);
    const name = headings.length === 1 ? headings[0] : null;
    const controls = lines.map(line => /^(@e\d+) button "(?:Refresh tools|Araçları yenile)"$/u.exec(line)?.[1]).filter(Boolean);
    if (!name || controls.length !== 1)
        return null;
    return { name, versionId, ref: controls[0] };
}
export function createConnectorRefresh({ stateRoot, publicationHash, browser, isBusy, assertMutationAllowed, withBrowserLock, pollMs = 30000 }) {
    const file = path.join(stateRoot, "connector-refresh.json");
    let running, stopped = true, timer, waiting = "";
    function run(fn) {
        if (stopped)
            throw conflict("Connector refresh is stopping.");
        if (running)
            throw conflict("Connector refresh is busy.");
        const work = fn().finally(() => { running = undefined; });
        running = work;
        return work;
    }
    async function read() {
        const safety = await inspectPrivateStatePath(file, { type: "file", mode: "600", verifyWindowsAcl: verifyWindowsPrivateStateAcl });
        if (safety.reason === "missing")
            return null;
        if (!safety.safe)
            throw invalid("Connector refresh settings are unsafe.");
        const { data } = await readBoundedNormalFile(file, { maxBytes: 8192, encoding: "utf8", requireSingleLink: true });
        const e = JSON.parse(data), b = e?.binding;
        if (e.schema !== 1 || !Number.isSafeInteger(e.revision) || e.revision < 1 || typeof e.enabled !== "boolean" || !b || !["user", "agent"].includes(b.context) ||
            !INSTANCE.test(b.instanceId) || target(b.url) !== b.appId || !VERSION.test(b.versionId) || typeof b.name !== "string" || !b.name || b.name.length > 100 ||
            !HASH.test(e.confirmedHash) || e.attemptedHash !== undefined && !HASH.test(e.attemptedHash) || !["current", "opened", "reserved", "review"].includes(e.phase) || !Number.isFinite(Date.parse(e.at)))
            throw invalid("Connector refresh settings are invalid.");
        return e;
    }
    async function save(e) {
        const temp = path.join(stateRoot, ".connector-refresh-" + randomUUID() + ".tmp");
        try {
            await fs.writeFile(temp, JSON.stringify(e) + "\n", { flag: "wx", mode: 0o600 });
            if (process.platform === "win32")
                await protectWindowsPrivateStatePath({ target: temp, type: "file" });
            if ((await read())?.revision !== (e.revision === 1 ? undefined : e.revision - 1))
                throw conflict("Connector refresh settings changed.");
            await fs.rename(temp, file);
        }
        finally {
            await fs.rm(temp, { force: true }).catch(() => { });
        }
    }
    const instance = (context) => {
        const c = browser.snapshot()?.contexts?.[context];
        return c?.ready && INSTANCE.test(c.extension?.instanceId ?? "") ? String(c.extension.instanceId) : null;
    };
    const call = (context, method, args) => browser.call(method, args, { context, timeoutMs: 4000 });
    async function tabs(context) {
        const result = await call(context, "tabs.list", {});
        if (!Array.isArray(result) || result.length > 100 || result.some(t => !Number.isSafeInteger(t.id ?? t.tabId) || typeof t.url !== "string"))
            throw Error("Browser tabs are unavailable.");
        return result.map(t => ({ id: t.id ?? t.tabId, url: t.url }));
    }
    const settings = (context, tab, appId) => call(context, "snapshot", { tabId: tab.id, mode: "balanced", includeReadable: true, maxNodes: 180, mainFrameOnly: true, output: "compact" }).then(s => inspectConnectorSettings(s, tab.url, appId));
    const chatgpt = (url) => { try {
        return new URL(url).hostname === "chatgpt.com";
    }
    catch {
        return false;
    } };
    async function idle(binding) {
        if (stopped || await isBusy() || instance(binding.context) !== binding.instanceId)
            return null;
        const matches = [];
        for (const context of ["user", "agent"]) {
            if (!instance(context)) {
                if (browser.snapshot()?.contexts?.[context]?.ready)
                    return null;
                continue;
            }
            for (const tab of await tabs(context))
                if (chatgpt(tab.url)) {
                    if (context !== binding.context || tab.url !== binding.url)
                        return null;
                    matches.push(tab);
                }
        }
        if (matches.length > 1 || await isBusy() || instance(binding.context) !== binding.instanceId)
            return null;
        return matches;
    }
    const status = async () => {
        const e = await read(), hash = publicationHash();
        return { revision: e?.revision ?? 0, enabled: e?.enabled ?? false, binding: e?.binding ?? null, publicationHash: hash, confirmedHash: e?.confirmedHash ?? null,
            status: !hash ? "unavailable" : !e ? "unconfigured" : !e.enabled ? "disabled" : e.confirmedHash === hash ? "current" : e.attemptedHash === hash && (e.phase === "reserved" || e.phase === "review") ? "review" : "pending", reason: waiting || (e?.attemptedHash === hash ? e?.reason : "") || "", busy: Boolean(running), observedAt: e?.at ?? null };
    };
    const configure = (input) => run(async () => {
        if (!input.confirmed || !["user", "agent"].includes(input.context) || typeof input.enabled !== "boolean")
            throw invalid("Confirm the current plugin tools before enabling refresh.");
        const e = await read();
        if ((e?.revision ?? 0) !== input.expectedRevision)
            throw conflict("Connector refresh settings changed.");
        const hash = publicationHash(), appId = target(input.url), instanceId = instance(input.context);
        if (!hash || hash !== input.expectedHash || !instanceId)
            throw invalid("The current browser or published tool schema is unavailable.");
        return withBrowserLock(input.context, async () => {
            const matches = (await tabs(input.context)).filter(t => t.url === input.url);
            if (matches.length !== 1)
                throw invalid("Open exactly one matching plugin settings tab in the selected browser.");
            const observed = await settings(input.context, matches[0], appId);
            if (!observed || instance(input.context) !== instanceId)
                throw invalid("Cannot verify the exact development plugin and visible Refresh tools control.");
            assertMutationAllowed();
            if (publicationHash() !== hash)
                throw conflict("Published tool schema changed. Verify the current tools again.");
            const binding = { context: input.context, instanceId, appId, url: input.url, name: observed.name, versionId: observed.versionId };
            await save({ schema: 1, revision: (e?.revision ?? 0) + 1, enabled: input.enabled, binding, confirmedHash: hash, phase: "current", at: new Date().toISOString() });
            waiting = "";
            return status();
        });
    });
    const disable = (expectedRevision) => run(async () => {
        const e = await read();
        if (!e || e.revision !== expectedRevision)
            throw conflict("Connector refresh settings changed.");
        await save({ ...e, revision: e.revision + 1, enabled: false, at: new Date().toISOString() });
        waiting = "";
        return status();
    });
    async function advance() {
        const e = await read(), hash = publicationHash();
        if (!e?.enabled || !hash || e.confirmedHash === hash || e.attemptedHash === hash && (e.phase === "review" || e.phase === "reserved"))
            return;
        const b = e.binding;
        await withBrowserLock(b.context, async () => {
            const eligible = await idle(b);
            if (!eligible) {
                waiting = "Waiting for the exact browser and an idle ChatGPT session.";
                return;
            }
            assertMutationAllowed();
            let current = e;
            if (!eligible.length) {
                if (e.phase === "opened" && e.attemptedHash === hash) {
                    waiting = "Open the enrolled plugin settings to continue.";
                    return;
                }
                current = { ...e, revision: e.revision + 1, phase: "opened", attemptedHash: hash, at: new Date().toISOString() };
                await save(current);
                // Open at most one inactive settings tab for this publication.
                try {
                    await call(b.context, "tabs.create", { url: b.url, active: false });
                    waiting = "Waiting for the enrolled plugin settings to load.";
                }
                catch {
                    waiting = "Open the enrolled plugin settings to continue.";
                }
                return;
            }
            const observed = await settings(b.context, eligible[0], b.appId);
            if (!observed || observed.name !== b.name || observed.versionId !== b.versionId) {
                // A loading tab gets one bounded grace period; otherwise stop and
                // require manual review, including version changed outside Local.
                if (current.phase === "opened" && current.attemptedHash === hash && Date.now() - Date.parse(current.at) < 60000) {
                    waiting = "Waiting for the enrolled plugin settings to load.";
                    return;
                }
                await save({ ...current, revision: current.revision + 1, phase: "review", attemptedHash: hash, reason: "Plugin identity, version or Refresh tools control could not be verified. Review manually.", at: new Date().toISOString() });
                waiting = "";
                return;
            }
            if (!(await idle(b))?.some(t => t.id === eligible[0].id)) {
                waiting = "Waiting for the exact browser and an idle ChatGPT session.";
                return;
            }
            // Re-snapshot just before reserving: browser refs must come from the
            // exact current document and never be reacquired after an uncertain click.
            const exact = await settings(b.context, eligible[0], b.appId);
            if (!exact || exact.name !== b.name || exact.versionId !== b.versionId || await isBusy() || instance(b.context) !== b.instanceId)
                return;
            assertMutationAllowed();
            const reserved = { ...current, revision: current.revision + 1, phase: "reserved", attemptedHash: hash, reason: "Refresh requested; this publication will not be retried.", at: new Date().toISOString() };
            await save(reserved);
            let reason = "Refresh outcome could not be confirmed. Check the plugin settings manually.";
            try {
                assertMutationAllowed();
                if (!(await idle(b))?.some(t => t.id === eligible[0].id) || publicationHash() !== hash)
                    throw Error();
                assertMutationAllowed();
                const result = await call(b.context, "click", { tabId: eligible[0].id, ref: exact.ref });
                if (result?.actionDispatched === true && result?.primaryActionSucceeded === true && !result.outcomeUncertain)
                    reason = "Refresh requested. Check the provider if its tools do not update.";
            }
            catch { /* reserved operation is never replayed */ }
            await save({ ...reserved, revision: reserved.revision + 1, phase: "review", reason, at: new Date().toISOString() });
            waiting = "";
        });
    }
    const tick = () => { if (stopped)
        return Promise.resolve(); if (running)
        return running.then(() => undefined, () => undefined); return run(advance).catch(() => { }); };
    const start = () => { if (!stopped)
        return; stopped = false; timer = setInterval(() => void tick(), pollMs); timer.unref?.(); void tick(); };
    const shutdown = async () => { stopped = true; if (timer)
        clearInterval(timer); timer = undefined; await running?.catch(() => { }); };
    return Object.freeze({ status, configure, disable, start, shutdown, tick });
}
