/** Owner-local status observation. No IPC credentials, renderer objects or
 * mutation requests cross this coordinator. A read always uses its caller's
 * authenticated transport, and only completed status replies are observed. */
type StatusPayload = Record<string, any>;
type StatusRead = Readonly<{ epoch: number; sequence: number }>;
type Options = {
  enabled: () => boolean;
  connected: () => boolean;
  read: () => Promise<StatusPayload>;
  onStatus: (status: StatusPayload) => void;
  onOffline: () => void;
  onConnected: () => Promise<void>;
  onSettled: () => void;
};

export function createNativeStatusRefresh(options: Options) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let epoch = 0;
  let sequence = 0;
  let appliedSequence = 0;
  let inFlightEpoch: number | null = null;
  let requested = false;

  function clearTimer() {
    if (timer) { clearTimeout(timer); timer = null; }
  }
  function invalidate() {
    epoch += 1;
    requested = false;
    clearTimer();
  }
  function beginRead(): StatusRead { return { epoch, sequence: ++sequence }; }
  function current(read: StatusRead): boolean {
    return options.enabled() && read.epoch === epoch && read.sequence > appliedSequence;
  }
  function schedule(delay = options.connected() ? 8_000 : 3_000) {
    clearTimer();
    if (options.enabled()) timer = setTimeout(() => { timer = null; void refresh(); }, delay);
  }
  function observe(read: StatusRead, payload: StatusPayload): boolean {
    if (!current(read)) return false;
    if (payload.ok !== true || !payload.status || typeof payload.status !== "object" || Array.isArray(payload.status)) {
      throw new Error("Invalid runtime status.");
    }
    appliedSequence = read.sequence;
    options.onStatus(payload.status);
    // Control Center already reads a coherent status projection every 3s when
    // visible. Reuse its authenticated observations for tray/notifications,
    // with an independent 8s fallback when the renderer stops polling.
    // Explicit API reads and mutations are never cached or suppressed.
    schedule();
    return true;
  }
  async function refresh(): Promise<void> {
    if (!options.enabled()) return;
    if (inFlightEpoch === epoch) { requested = true; return; }
    inFlightEpoch = epoch;
    clearTimer();
    const read = beginRead();
    try {
      if (!observe(read, await options.read())) return;
      await options.onConnected();
    } catch {
      if (current(read)) {
        appliedSequence = read.sequence;
        options.onOffline();
      }
    } finally {
      // A retired read cannot cancel or reschedule the replacement owner.
      if (inFlightEpoch === read.epoch) {
        inFlightEpoch = null;
        if (read.epoch === epoch) {
          options.onSettled();
          const pending = requested;
          requested = false;
          if (pending) schedule(0);
          else if (!timer) schedule();
        }
      }
    }
  }
  return { beginRead, observe, refresh, invalidate };
}
