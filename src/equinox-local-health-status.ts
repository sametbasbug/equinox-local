import { readEquinoxLocalPrivateStatus } from "./equinox-local-ipc-status.js";

export const EQUINOX_LOCAL_CONTROL_CENTER_STATUS_URL = "http://127.0.0.1:24891/api/v1/status";
// New Electron releases verify the responding backend over current-user
// authenticated IPC, not a browser-accessible local HTTP status endpoint.
// Custom fetch adapters remain for existing legacy installer simulations;
// old pre-7 runtimes may still require HTTP when explicitly rolling back.
export async function readEquinoxLocalHealthStatus(fetchImpl: typeof fetch = globalThis.fetch, legacy = false): Promise<Record<string, any>> {
  if (!legacy && fetchImpl === globalThis.fetch) return readEquinoxLocalPrivateStatus();
  const response = await fetchImpl(EQUINOX_LOCAL_CONTROL_CENTER_STATUS_URL, {
    method: "GET", redirect: "error", cache: "no-store", credentials: "omit",
    headers: { accept: "application/json" },
  });
  if (!response?.ok) throw new Error(`Legacy health endpoint returned HTTP ${response?.status ?? "unknown"}.`);
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Legacy health response is invalid.");
  return result as Record<string, any>;
}
