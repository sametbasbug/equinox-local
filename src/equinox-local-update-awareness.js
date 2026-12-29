import { MAIN_DELIVERY, validateTrustedMainInstallPointer } from "./equinox-local-main-install-pointer.js";
const SHA = /^[a-f0-9]{40}$/u;
const TIMEOUT_MS = 5_000;
const MAX_BYTES = 16 * 1024;
const CACHE_MS = 6 * 60 * 60_000;
const RETRY_MS = 60_000;
// The managed-main Control Center reads ONLY the production Ed25519-signed
// source-SHA selector. GitHub snapshot/semantic versions are NEVER trusted as
// evidence that a native Main build is downloadable or up to date.
export function createEquinoxLocalSignedMainNativeNotice({ installedSha, target, fetchImpl = globalThis.fetch, verifyPointerImpl = validateTrustedMainInstallPointer, now = () => new Date(), }) {
    if (!SHA.test(installedSha) || !/^(darwin|win32)-(arm64|x64)$/u.test(target)) {
        throw new Error("Signed Main native update discovery requires an exact installed SHA and platform target.");
    }
    let current = Object.freeze({
        checkedAt: null, installedSha, target, targetSha: null, version: null,
        status: "unknown", lastError: null,
    });
    let lastAttempt = -Infinity;
    let pending = null;
    const snapshot = () => current;
    const check = ({ force = false } = {}) => {
        const timestamp = now();
        if (pending)
            return pending;
        if (!force && timestamp.getTime() - lastAttempt < (current.status === "unavailable" ? RETRY_MS : CACHE_MS))
            return Promise.resolve(current);
        lastAttempt = timestamp.getTime();
        pending = (async () => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
            timer.unref?.();
            try {
                const response = await fetchImpl(MAIN_DELIVERY.primary.origin + "/" + MAIN_DELIVERY.primary.latest, {
                    method: "GET", redirect: "error", cache: "no-store", credentials: "omit",
                    headers: { accept: "application/json", "user-agent": "Equinox-Local" },
                    signal: controller.signal,
                });
                if (!response?.ok || !response.body)
                    throw new Error("Signed Main selector unavailable.");
                let bytes = 0;
                const chunks = [];
                for await (const chunk of response.body) {
                    bytes += chunk.byteLength;
                    if (bytes > MAX_BYTES)
                        throw new Error("Signed Main pointer exceeds its bounded size.");
                    chunks.push(Buffer.from(chunk));
                }
                const signed = verifyPointerImpl(JSON.parse(Buffer.concat(chunks).toString("utf8")), { expectedLane: "primary" });
                const row = signed.targets.find(value => value.target === target);
                if (!row)
                    throw new Error("Signed Main native architecture is not admitted.");
                current = Object.freeze({
                    checkedAt: timestamp.toISOString(), installedSha, target,
                    targetSha: signed.sourceSha, version: signed.version,
                    status: signed.sourceSha === installedSha ? "up_to_date" : "available",
                    lastError: null,
                });
            }
            catch {
                // A failed network/signature/target check must not cache a stale
                // downloadable SHA nor report "up to date" optimistically.
                current = Object.freeze({
                    checkedAt: timestamp.toISOString(), installedSha, target,
                    targetSha: null, version: null, status: "unavailable",
                    lastError: "Production-signed Main native selector unavailable.",
                });
            }
            finally {
                clearTimeout(timer);
            }
            return current;
        })().finally(() => { pending = null; });
        return pending;
    };
    return Object.freeze({ snapshot, check });
}
