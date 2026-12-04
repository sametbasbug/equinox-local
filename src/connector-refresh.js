import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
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
// Read only the declarations of the exact selected development connector.
// Reference: Chat On Steroids (MIT), 6488f3d, extension/fiber.js and plugin-refresh.ts.
// Compare the actual visible tool contract, not an assumed local baseline.
export function hashConnectorCatalog(input) {
    if (!Array.isArray(input) || input.length > 257)
        return null;
    const rows = [];
    let budget = 300_000, nodes = 20_000;
    function canonical(value, depth = 0) {
        if (depth > 32 || --nodes < 0)
            throw Error("Catalog bound");
        if (typeof value === "string") {
            budget -= value.length;
            if (budget < 0)
                throw Error("Catalog bound");
            return value;
        }
        if (value === null || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value))
            return value;
        if (Array.isArray(value))
            return value.map(item => canonical(item, depth + 1));
        if (value && typeof value === "object")
            return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => { budget -= key.length; if (budget < 0)
                throw Error("Catalog bound"); return [key, canonical(item, depth + 1)]; }));
        throw Error("Invalid catalog");
    }
    try {
        for (const tool of input) {
            if (!tool || typeof tool.name !== "string" || !tool.name || tool.name.length > 128 || typeof tool.description !== "string" || tool.inputSchema?.type !== "object")
                return null;
            rows.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema });
        }
        if (new Set(rows.map(row => row.name)).size !== rows.length)
            return null;
        return createHash("sha256").update(JSON.stringify(canonical(rows.sort((a, b) => a.name.localeCompare(b.name))))).digest("hex");
    }
    catch {
        return null;
    }
}
function providerCatalog(url, appId) {
    if (location.href !== url || location.origin !== "https://chatgpt.com" || window.top !== window)
        return null;
    function owners(node) {
        const key = Object.keys(node).find(k => k.startsWith("__reactFiber$"));
        let fiber = key ? node[key] : undefined;
        const path = [];
        for (let i = 0; fiber && i < 1024; i++, fiber = fiber.return) {
            if (fiber.tag === 3) {
                let parent = fiber.stateNode?.current, budget = 4096;
                if (!parent || (parent !== fiber && parent !== fiber.alternate))
                    return [];
                const result = [];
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
                    result.push(match);
                }
                return result.reverse().slice(0, 20);
            }
            path.push(fiber);
        }
        return [];
    }
    const matches = new Set();
    const buttons = [...document.querySelectorAll("button")].filter(node => node.getClientRects().length > 0 && !node.closest('[hidden],[aria-hidden="true"],[inert]'));
    if (buttons.length > 200)
        return null;
    for (const button of buttons) {
        for (const fiber of owners(button)) {
            const connector = fiber.memoizedProps?.connector;
            if (connector?.id === appId) {
                matches.add(connector);
                break;
            }
        }
    }
    if (matches.size !== 1)
        return null;
    const connector = [...matches][0];
    if (!Array.isArray(connector.actions) || connector.actions.length > 257 || typeof connector.name !== "string")
        return null;
    // Copy only plain JSON schema fields, with a shared bound; no raw account data.
    let budget = 300_000, nodes = 20_000;
    function copy(value, depth = 0) {
        if (depth > 32 || --nodes < 0)
            throw Error("Bound");
        if (typeof value === "string") {
            budget -= value.length;
            if (budget < 0)
                throw Error("Bound");
            return value;
        }
        if (value === null || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value))
            return value;
        if (Array.isArray(value))
            return value.map(item => copy(item, depth + 1));
        if (value && typeof value === "object" && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null))
            return Object.fromEntries(Object.entries(value).map(([key, item]) => { budget -= key.length; if (budget < 0)
                throw Error("Bound"); return [key, copy(item, depth + 1)]; }));
        throw Error("Unknown schema");
    }
    try {
        const tools = connector.actions.map((a) => ({ name: copy(a.name), description: copy(a.description_model || a.description || ""), inputSchema: copy(a.params) }));
        return { name: connector.name, versionId: connector.app_metadata?.version_id ?? null, tunnelId: typeof connector.tunnel_id === "string" && /^tunnel_[a-zA-Z0-9]{8,80}$/u.test(connector.tunnel_id) ? connector.tunnel_id : null, tools };
    }
    catch {
        return null;
    }
}
// The visible native control is still the mutation owner: no hidden API,
// account switching, permission editing or confirmation clicks.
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
export function createConnectorRefresh({ stateRoot, publicationHash, publicationCatalogHash = () => null, browser, isBusy, assertMutationAllowed, withBrowserLock, pollMs = 30000 }) {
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
            e.verified !== undefined && typeof e.verified !== "boolean" || b.tunnelId !== undefined && !/^tunnel_[a-zA-Z0-9]{8,80}$/u.test(b.tunnelId) || !HASH.test(e.confirmedHash) || e.attemptedHash !== undefined && !HASH.test(e.attemptedHash) || !["current", "opened", "reserved", "review"].includes(e.phase) || !Number.isFinite(Date.parse(e.at)))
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
    async function catalog(context, tab, binding) {
        const result = await call(context, "eval", { tabId: tab.id, expression: "(" + providerCatalog.toString() + ")(" + JSON.stringify(tab.url) + "," + JSON.stringify(binding.appId) + ")" }).catch(() => null);
        const value = result?.value;
        if (result?.tabId !== tab.id || !value || value.name !== binding.name || typeof value.versionId !== "string" || !VERSION.test(value.versionId) ||
            (binding.tunnelId !== undefined && value.tunnelId !== binding.tunnelId))
            return null;
        const hash = hashConnectorCatalog(value.tools);
        return hash ? { hash, versionId: value.versionId, tunnelId: typeof value.tunnelId === "string" && /^tunnel_[a-zA-Z0-9]{8,80}$/u.test(value.tunnelId) ? value.tunnelId : undefined } : null;
    }
    async function idle(binding) {
        if (stopped || await isBusy() || instance(binding.context) !== binding.instanceId)
            return null;
        const matches = (await tabs(binding.context)).filter(tab => tab.url === binding.url);
        if (matches.length > 1 || await isBusy() || instance(binding.context) !== binding.instanceId)
            return null;
        return matches;
    }
    const status = async () => {
        const e = await read(), hash = publicationHash();
        return { revision: e?.revision ?? 0, enabled: e?.enabled ?? false, binding: e?.binding ?? null, publicationHash: hash, confirmedHash: e?.confirmedHash ?? null, verified: e?.verified === true && e.confirmedHash === hash,
            status: !hash ? "unavailable" : !e ? "unconfigured" : !e.enabled ? "disabled" : e.attemptedHash === hash && (e.phase === "reserved" || e.phase === "review") ? "review" : e.confirmedHash === hash ? "current" : "pending", reason: waiting || (e?.attemptedHash === hash ? e?.reason : "") || "", busy: Boolean(running), observedAt: e?.at ?? null };
    };
    const configure = (input) => run(async () => {
        if (!["user", "agent"].includes(input.context) || typeof input.enabled !== "boolean")
            throw invalid("Invalid connector refresh configuration.");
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
            const provider = await catalog(input.context, matches[0], binding);
            if (instance(input.context) !== instanceId || publicationHash() !== hash)
                throw conflict("Browser or publication changed during catalog observation.");
            if (provider?.tunnelId)
                binding.tunnelId = provider.tunnelId;
            const verified = Boolean(provider && provider.hash === publicationCatalogHash());
            await save({ schema: 1, revision: (e?.revision ?? 0) + 1, enabled: input.enabled, binding, confirmedHash: hash, verified, phase: "current", at: new Date().toISOString() });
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
        if (!e?.enabled || !hash || e.confirmedHash === hash && e.verified === true)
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
                if (e.confirmedHash === hash || e.attemptedHash === hash && (e.phase === "review" || e.phase === "reserved"))
                    return;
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
            const provider = await catalog(b.context, eligible[0], b), expected = publicationCatalogHash();
            if (provider && expected && provider.hash === expected && instance(b.context) === b.instanceId && publicationHash() === hash) {
                await save({ ...current, revision: current.revision + 1, binding: { ...b, versionId: provider.versionId, ...(provider.tunnelId ? { tunnelId: provider.tunnelId } : {}) }, confirmedHash: hash, verified: true, phase: "current", reason: "", at: new Date().toISOString() });
                waiting = "";
                return;
            }
            // A dispatched refresh is never repeated. Later observations can prove
            // completion even if the provider version changed after the click.
            if (e.attemptedHash === hash && (e.phase === "review" || e.phase === "reserved"))
                return;
            if (e.confirmedHash === hash && !provider)
                return;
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
            const after = await catalog(b.context, eligible[0], b);
            if (after && after.hash === publicationCatalogHash() && publicationHash() === hash && instance(b.context) === b.instanceId) {
                await save({ ...reserved, revision: reserved.revision + 1, binding: { ...b, versionId: after.versionId, ...(after.tunnelId ? { tunnelId: after.tunnelId } : {}) }, confirmedHash: hash, verified: true, phase: "current", reason: "", at: new Date().toISOString() });
            }
            else
                await save({ ...reserved, revision: reserved.revision + 1, phase: "review", verified: false, reason, at: new Date().toISOString() });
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
