import { randomUUID } from "node:crypto";
const refuse = (reason) => ({ outcome: "refused", reason });
// Tab-local main-process coordinator. Never exposes the file-system lease,
// provider document nonce, native path or physical control identity to UI.
export function createAssistantAttachmentSession(options) {
    const { tabId, adapter, currentRoute, createTransport } = options;
    let record = null, busy = false, disposed = false, cleanupBlocked = false;
    let acknowledged = null;
    const presentation = () => record ? { ...record.presentation, files: record.presentation.files.map(file => ({ ...file })) } : undefined;
    const result = (outcome, reason) => {
        const attachment = presentation();
        return { outcome, ...(reason ? { reason } : {}), ...(attachment ? { attachment } : {}) };
    };
    const compatible = (stillSelected) => !disposed && stillSelected();
    function uncertain(reason) {
        if (record)
            record.presentation.state = "uncertain";
        return result("uncertain", reason);
    }
    async function finish(current, state) {
        current.presentation.state = state;
        current.presentation.files = [];
        current.presentation.route = currentRoute() ?? current.presentation.route;
        let clean = false;
        try {
            clean = Boolean(current.lease && await current.transport.releaseAfterProviderSettled(current.lease));
        }
        catch { /* Retain exact private copy for destruction/recovery. */ }
        if (!clean) {
            cleanupBlocked = true;
            current.cleanupPending = true;
        }
        return result("confirmed", clean ? undefined : "attachment-cleanup-pending");
    }
    async function pick(route, token, id, stillSelected) {
        if (record || busy || cleanupBlocked || !compatible(stillSelected) || currentRoute() !== route)
            return refuse("attachment-unavailable");
        busy = true;
        let menuClosed = false;
        acknowledged = null;
        const pickedResult = (receipt) => ({ ...receipt, ...(menuClosed ? { menuClosed: true } : {}) });
        try {
            const admission = await adapter.prepareAttachment(tabId, route, token, id, () => compatible(stillSelected));
            if (!admission)
                return refuse("attachment-admission");
            menuClosed = true;
            if (!compatible(stillSelected) || currentRoute() !== route) {
                adapter.cancelAttachment(admission, stillSelected);
                return pickedResult(refuse("attachment-stale"));
            }
            let transport;
            try {
                transport = createTransport(expected => adapter.checkAttachmentAdmission(expected, () => compatible(stillSelected)));
            }
            catch {
                adapter.cancelAttachment(admission, stillSelected);
                return pickedResult(refuse("attachment-unavailable"));
            }
            const current = { admission, transport, presentation: { token: randomUUID(), route, state: "pending", files: [] } };
            record = current;
            let picked;
            try {
                picked = await transport.pick(admission);
            }
            catch {
                return pickedResult(uncertain("attachment-handoff-unknown"));
            }
            if (picked.outcome === "cancelled" || picked.outcome === "refused") {
                adapter.cancelAttachment(admission, stillSelected);
                transport.dispose();
                record = null;
                return pickedResult(picked.outcome === "cancelled" ? { outcome: "cancelled" } : refuse(picked.reason));
            }
            current.lease = picked.lease;
            current.presentation.files = picked.files.map(file => ({ ...file }));
            if (!compatible(stillSelected) || currentRoute() !== route)
                return pickedResult(uncertain("attachment-stale"));
            // An uncertain transport may in fact have dispatched once. Resolve by
            // exact provider card proof only, never a second file-input mutation.
            const confirmed = await adapter.confirmAttachment(admission, picked.files, () => compatible(stillSelected)).catch(() => false);
            if (!confirmed || !compatible(stillSelected) || currentRoute() !== route)
                return pickedResult(uncertain("attachment-card-unconfirmed"));
            current.presentation.state = "ready";
            return pickedResult(result("confirmed"));
        }
        catch {
            return pickedResult(record ? uncertain("attachment-handoff-unknown") : refuse("attachment-admission"));
        }
        finally {
            busy = false;
        }
    }
    async function mutate(operation, route, token, value, stillSelected) {
        const current = record;
        if (!current || busy || !compatible(stillSelected) || currentRoute() !== route || current.presentation.route !== route ||
            current.presentation.token !== token || current.presentation.state !== "ready" ||
            operation === "remove" && !current.presentation.files.some(file => file.name === value))
            return refuse("attachment-stale");
        busy = true;
        current.presentation.state = "pending";
        try {
            const proof = operation === "remove" ?
                await adapter.removeOwnedAttachment(current.admission, value, () => compatible(stillSelected)) :
                await adapter.sendOwnedAttachment(current.admission, value, () => compatible(stillSelected));
            if (proof.outcome !== "confirmed")
                return uncertain(proof.reason ?? "attachment-action-unconfirmed");
            if (operation === "send")
                return await finish(current, "sent");
            current.presentation.files = current.presentation.files.filter(file => file.name !== value);
            if (!current.presentation.files.length)
                return await finish(current, "removed");
            if (!compatible(stillSelected) || currentRoute() !== route)
                return uncertain("attachment-stale");
            current.presentation.token = randomUUID();
            current.presentation.state = "ready";
            return result("confirmed");
        }
        catch {
            return uncertain("attachment-action-unconfirmed");
        }
        finally {
            busy = false;
        }
    }
    return {
        canPick: () => !record && !busy && !disposed && !cleanupBlocked,
        hasState: () => Boolean(record) || busy,
        documentChanged() { if (record?.presentation.state === "ready")
            record.presentation.state = "uncertain"; },
        observe() {
            if (record?.presentation.state === "ready" && currentRoute() !== record.presentation.route)
                record.presentation.state = "uncertain";
            return presentation();
        },
        pick,
        remove: (route, token, name, stillSelected) => mutate("remove", route, token, name, stillSelected),
        send: (route, token, text, stillSelected) => mutate("send", route, token, text, stillSelected),
        acknowledge(route, token, stillSelected) {
            if (!record && !busy && compatible(stillSelected) && currentRoute() === route && acknowledged?.route === route && acknowledged.token === token)
                return { outcome: "confirmed" };
            if (!record || busy || !compatible(stillSelected) || currentRoute() !== route || record.presentation.route !== route ||
                record.presentation.token !== token || !["sent", "removed"].includes(record.presentation.state))
                return refuse("attachment-stale");
            record.transport.dispose();
            record = null;
            acknowledged = { route, token };
            return { outcome: "confirmed" };
        },
        dispose() { disposed = true; record?.transport.dispose(); }
    };
}
