type EventInput = {
  component?: unknown;
  type?: unknown;
  severity?: unknown;
  status?: unknown;
  projectId?: unknown;
  correlationId?: unknown;
  message?: unknown;
  details?: unknown;
};
type NormalizedEvent = {
  component: string;
  type: string;
  severity: string;
  status: string | null;
  projectId: string | null;
  correlationId: string | null;
  message: string | null;
  details: unknown;
};
type StoredEvent = NormalizedEvent & {
  schemaVersion: number;
  eventId: string;
  timestamp: string;
  timestampMs: number;
};
type Segment = {filePath: string; name: string; mtimeMs: number; size: number};
type ParsedFile = {events: StoredEvent[]; malformedCount: number};
type CachedSegment = Pick<Segment, "size" | "mtimeMs"> & {parsed: ParsedFile};
type Filter = {sinceMs?: number | null; untilMs?: number | null; component?: string | null;
  severity?: string | null; type?: string | null};
type Query = Filter & {limit?: number; newestFirst?: boolean; taskId?: string; observedTaskId?:string; types?: readonly string[]};
type RuntimeOptions = {rootDir: string; now?: () => number; randomId?: () => string;
  maxSegmentBytes?: number; maxSegments?: number; maxEventBytes?: number};
type RuntimeResult = {
  initialize: () => Promise<void>;
  record: (input?: EventInput) => Promise<StoredEvent>;
  query: (query?: Query) => Promise<StoredEvent[]>;
  scan: (filter?: Filter) => Promise<StoredEvent[]>;
  metrics: (input?: {windowMs?: number}) => Promise<unknown>;
  health: (input?: {windowMs?: number}) => Promise<unknown>;
  storageStats: () => Promise<unknown>;
  flush: () => Promise<void>;
};

import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const DEFAULT_MAX_SEGMENT_BYTES = 512 * 1024;
const DEFAULT_MAX_SEGMENTS = 12;
const DEFAULT_MAX_EVENT_BYTES = 64 * 1024;
const DEFAULT_MAX_QUERY_LIMIT = 500;
const CURRENT_FILE = "events-current.jsonl";
const SEGMENT_PATTERN = /^events-\d{13}-[a-z0-9-]{4,40}\.jsonl$/u;
const VALID_SEVERITIES = new Set(["info", "warn", "error", "critical"]);
const SECRET_KEY_PATTERN = /(?:authorization|cookie|token|secret|password|credential|api[_-]?key|private[_-]?key|session[_-]?key)/iu;

function toIso(value: number): string {
  return new Date(value).toISOString();
}

function cleanString(value: unknown, max = 4_000): string {
  const text = String(value ?? "")
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+=*/giu, "Bearer [REDACTED]")
    .replace(/(authorization\s*[:=]\s*)[^\s,;]+/giu, "$1[REDACTED]")
    .replace(/(token|secret|password|api[_-]?key)\s*[:=]\s*[^\s,;]+/giu, "$1=[REDACTED]");
  return text.length > max ? `${text.slice(0, max)}…[truncated]` : text;
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 6) {
    return "[DEPTH_LIMIT]";
  }
  if (value === null || value === undefined || typeof value === "boolean" || typeof value === "number") {
    return value ?? null;
  }
  if (typeof value === "string") {
    return cleanString(value);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value).slice(0, 100)) {
      output[key] = SECRET_KEY_PATTERN.test(key)
        ? "[REDACTED]"
        : sanitizeValue(nested, depth + 1);
    }
    return output;
  }
  return cleanString(value);
}

function normalizeEventInput(input: unknown = {}): NormalizedEvent {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Observability event girdisi nesne olmalı.");
  }

  const payload = input as EventInput;
  const component = cleanString(payload.component ?? "runtime", 80).trim();
  const type = cleanString(payload.type ?? "runtime.event", 120).trim();
  const severity = String(payload.severity ?? "info").toLowerCase();

  if (!component || !/^[a-z0-9][a-z0-9._-]{0,79}$/u.test(component)) {
    throw new Error("Observability component adı geçersiz.");
  }
  if (!type || !/^[a-z0-9][a-z0-9._-]{0,119}$/u.test(type)) {
    throw new Error("Observability event type geçersiz.");
  }
  if (!VALID_SEVERITIES.has(severity)) {
    throw new Error(`Geçersiz observability severity: ${severity}`);
  }

  const normalized = {
    component,
    type,
    severity,
    status: payload.status === undefined || payload.status === null
      ? null
      : cleanString(payload.status, 80),
    projectId: payload.projectId === undefined || payload.projectId === null
      ? null
      : cleanString(payload.projectId, 80),
    correlationId: payload.correlationId === undefined || payload.correlationId === null
      ? null
      : cleanString(payload.correlationId, 160),
    message: payload.message === undefined || payload.message === null
      ? null
      : cleanString(payload.message, 4_000),
    details: sanitizeValue(payload.details ?? {}),
  };

  return normalized;
}

function healthKeyForEvent(event: StoredEvent): string {
  const type = String(event?.type ?? "");
  const correlation = event?.correlationId ? String(event.correlationId) : null;

  if (type.startsWith("peekaboo.permission")) {
    return "peekaboo:permissions";
  }
  if (type.startsWith("peekaboo.compatibility")) {
    return "peekaboo:compatibility";
  }
  if (["peekaboo.error", "peekaboo.framing_error", "peekaboo.unexpected_close", "peekaboo.started", "peekaboo.reconnected"].includes(type)) {
    return "peekaboo:transport";
  }
  if (type.startsWith("chrome.")) {
    return "chrome:transport";
  }
  if (event?.component === "repair" && (event?.details as Record<string, unknown> | null)?.incidentId) {
    return `repair:${String((event.details as Record<string, unknown>).incidentId)}`;
  }
  if (event?.component === "recovery-policy" && (event?.details as Record<string, unknown> | null)?.circuitKey) {
    return `recovery-policy:${String((event.details as Record<string, unknown>).circuitKey)}`;
  }
  if (correlation && ["workflow", "process", "terminal", "deployment", "release-gate"].includes(event?.component)) {
    return `${event.component}:${correlation}`;
  }
  return String(event?.component ?? "runtime");
}

async function safeStat(filePath: string) {
  try {
    return await fs.stat(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export function createRuntimeObservability({
  rootDir,
  now = () => Date.now(),
  randomId = () => randomUUID().slice(0, 10),
  maxSegmentBytes = DEFAULT_MAX_SEGMENT_BYTES,
  maxSegments = DEFAULT_MAX_SEGMENTS,
  maxEventBytes = DEFAULT_MAX_EVENT_BYTES,
}: RuntimeOptions = {} as RuntimeOptions): RuntimeResult {
  if (typeof rootDir !== "string" || !path.isAbsolute(rootDir)) {
    throw new Error("Observability storage kökü mutlak bir yol olmalı.");
  }
  if (!Number.isInteger(maxSegmentBytes) || maxSegmentBytes < 16 * 1024) {
    throw new Error("Observability segment sınırı en az 16 KB olmalı.");
  }
  if (!Number.isInteger(maxSegments) || maxSegments < 1 || maxSegments > 100) {
    throw new Error("Observability segment sayısı 1-100 arasında olmalı.");
  }

  const currentPath = path.join(rootDir, CURRENT_FILE);
  let initialized = false;
  let initializing:Promise<void>|null=null;
  let appendTail = Promise.resolve();
  const segmentCache = new Map<string, CachedSegment>();
  const knownMalformedCounts = new Map<string, number>();
  let malformedLines = 0;

  const listSegments = async () => {
    const entries = await fs.readdir(rootDir, { withFileTypes: true });
    const segments: Segment[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !SEGMENT_PATTERN.test(entry.name)) {
        continue;
      }
      const filePath = path.join(rootDir, entry.name);
      const stats = await fs.stat(filePath);
      segments.push({ filePath, name: entry.name, mtimeMs: stats.mtimeMs, size: stats.size });
    }
    return segments.sort((a, b) => a.mtimeMs - b.mtimeMs);
  };

  const pruneSegments = async () => {
    const segments = await listSegments();
    const present = new Set(segments.map((segment) => segment.filePath));
    for(const file of knownMalformedCounts.keys())if(file!==currentPath&&!present.has(file))knownMalformedCounts.delete(file);
    for (const cachedPath of segmentCache.keys()) {
      if (!present.has(cachedPath)) segmentCache.delete(cachedPath);
    }
    const excess = Math.max(0, segments.length - maxSegments);
    for (const segment of segments.slice(0, excess)) {
      await fs.rm(segment.filePath, { force: true });
      segmentCache.delete(segment.filePath);
      knownMalformedCounts.delete(segment.filePath);
    }
    malformedLines=[...knownMalformedCounts.values()].reduce((sum,count)=>sum+count,0);
  };

  const initialize = async () => {
    if (initialized) return;
    if(initializing)return initializing;
    initializing=(async()=>{
      await fs.mkdir(rootDir, { recursive: true, mode: 0o700 });
      await fs.chmod(rootDir, 0o700).catch(() => {});
      await fs.appendFile(currentPath, "", { mode: 0o600 });
      await fs.chmod(currentPath, 0o600).catch(() => {});
      await pruneSegments();
      initialized = true;
    })();
    try{await initializing;}finally{initializing=null;}
  };

  const rotateIfNeeded = async (incomingBytes: number) => {
    const stats = await safeStat(currentPath);
    const size = stats?.size ?? 0;
    if (size === 0 || size + incomingBytes <= maxSegmentBytes) {
      return;
    }
    const rotated = path.join(rootDir, `events-${String(now()).padStart(13, "0")}-${randomId()}.jsonl`);
    await fs.rename(currentPath, rotated);
    await fs.chmod(rotated, 0o600).catch(() => {});
    await fs.writeFile(currentPath, "", { mode: 0o600 });
    await fs.chmod(currentPath, 0o600).catch(() => {});
    await pruneSegments();
  };

  const runSerializedStorageOperation = <T>(operation: () => Promise<T>): Promise<T> => {
    const pending = appendTail.then(operation, operation);
    appendTail = pending.then(() => undefined, () => undefined);
    return pending;
  };

  const record = async (input: EventInput = {}): Promise<StoredEvent> => {
    await initialize();
    const normalized = normalizeEventInput(input);
    const timestamp = now();
    const event = {
      schemaVersion: 1,
      eventId: `evt-${timestamp.toString(36)}-${randomId()}`.toLowerCase(),
      timestamp: toIso(timestamp),
      timestampMs: timestamp,
      ...normalized,
    };
    const line = `${JSON.stringify(event)}\n`;
    const bytes = Buffer.byteLength(line, "utf8");
    if (bytes > maxEventBytes) {
      throw new Error("Observability event 64 KB güvenlik sınırını aşıyor.");
    }

    const operation = async () => {
      await rotateIfNeeded(bytes);
      await fs.appendFile(currentPath, line, { mode: 0o600 });
      await fs.chmod(currentPath, 0o600).catch(() => {});
      return event;
    };
    return runSerializedStorageOperation(operation);
  };

  const readFileEvents = async (filePath: string): Promise<ParsedFile> => {
    const text = await fs.readFile(filePath, "utf8");
    const events: StoredEvent[] = [];
    let malformedCount = 0;
    for (const line of text.split(/\r?\n/u)) {
      if (!line.trim()) {
        continue;
      }
      try {
        const parsed = JSON.parse(line);
        if (parsed && Number.isFinite(parsed.timestampMs) && typeof parsed.type === "string") {
          events.push(parsed as StoredEvent);
        } else {
          malformedCount += 1;
        }
      } catch {
        malformedCount += 1;
      }
    }
    knownMalformedCounts.set(filePath, malformedCount);
    malformedLines = [...knownMalformedCounts.values()].reduce((sum, count) => sum + count, 0);
    return { events, malformedCount };
  };

  const readSegmentEvents = async (segment: Segment): Promise<ParsedFile> => {
    const cached = segmentCache.get(segment.filePath);
    if (
      cached &&
      cached.size === segment.size &&
      cached.mtimeMs === segment.mtimeMs
    ) {
      return cached.parsed;
    }
    const parsed = await readFileEvents(segment.filePath);
    segmentCache.set(segment.filePath, {
      size: segment.size,
      mtimeMs: segment.mtimeMs,
      parsed,
    });
    return parsed;
  };

  const allEvents = async () => {
    await initialize();
    return runSerializedStorageOperation(async () => {
      const segments = await listSegments();
      const parsedSegments = await Promise.all(segments.map(readSegmentEvents));
      const current = await readFileEvents(currentPath);
      const parsed = [...parsedSegments, current];
      malformedLines = parsed.reduce((sum, item) => sum + item.malformedCount, 0);
      return parsed
        .flatMap((item) => item.events)
        .sort((a, b) => a.timestampMs - b.timestampMs);
    });
  };

  const filterEvents = async ({
    sinceMs = null,
    untilMs = null,
    component = null,
    severity = null,
    type = null,
  }: Filter = {}): Promise<StoredEvent[]> => {
    const events = await allEvents();
    return events.filter((event) =>
      (sinceMs === null || event.timestampMs >= sinceMs) &&
      (untilMs === null || event.timestampMs <= untilMs) &&
      (!component || event.component === component) &&
      (!severity || event.severity === severity) &&
      (!type || event.type === type),
    );
  };

  const query = async ({
    sinceMs = null,
    untilMs = null,
    limit = 100,
    component = null,
    severity = null,
    type = null,
    newestFirst = true,
    taskId,
    observedTaskId,
    types,
  }: Query = {}): Promise<StoredEvent[]> => {
    if (!Number.isInteger(limit) || limit < 1 || limit > DEFAULT_MAX_QUERY_LIMIT) {
      throw new Error(`Observability event limit 1-${DEFAULT_MAX_QUERY_LIMIT} arasında olmalı.`);
    }
    if (severity && !VALID_SEVERITIES.has(severity)) {
      throw new Error("Observability severity filtresi geçersiz.");
    }

    await initialize();
    return runSerializedStorageOperation(async () => {
      const matches = (event: StoredEvent) =>
        (sinceMs === null || event.timestampMs >= sinceMs) &&
        (untilMs === null || event.timestampMs <= untilMs) &&
        (!component || event.component === component) &&
        (!severity || event.severity === severity) &&
        (!type || event.type === type) &&
        (!types || types.includes(event.type)) &&
        (taskId === undefined || (event.details !== null && typeof event.details === "object" &&
          "taskId" in event.details && event.details.taskId === taskId)) &&
        (observedTaskId===undefined||(event.details!==null&&typeof event.details==="object"&&
          "observedTaskId" in event.details&&event.details.observedTaskId===observedTaskId));

      const segments = await listSegments();
      const sources: Array<Segment | {current: true}> = newestFirst
        ? [{ current: true }, ...segments.toReversed()]
        : [...segments, { current: true }];
      const result: StoredEvent[] = [];

      for (const source of sources) {
        const parsed = "current" in source
          ? await readFileEvents(currentPath)
          : await readSegmentEvents(source);
        const events = newestFirst ? parsed.events.toReversed() : parsed.events;
        for (const event of events) {
          if (!matches(event)) continue;
          result.push(event);
          if (result.length >= limit) return result;
        }
      }
      return result;
    });
  };

  const storageStats = async () => {
    await initialize();
    return runSerializedStorageOperation(async () => {
      const segments = await listSegments();
      const current = await safeStat(currentPath);
      return {
        rootDir,
        currentBytes: current?.size ?? 0,
        segmentCount: segments.length,
        segmentBytes: segments.reduce((sum, item) => sum + item.size, 0),
        totalBytes: (current?.size ?? 0) + segments.reduce((sum, item) => sum + item.size, 0),
        maxSegmentBytes,
        maxSegments,
        malformedLines,
      };
    });
  };

  const metrics = async ({ windowMs = 24 * 60 * 60 * 1000 }: {windowMs?: number} = {}) => {
    const end = now();
    const start = Math.max(0, end - windowMs);
    const events = await filterEvents({ sinceMs: start, untilMs: end });
    const bySeverity: Record<string, number> = {};
    const byComponent: Record<string, number> = {};
    const byType: Record<string, number> = {};
    const byStatus: Record<string, number> = {};
    for (const event of events) {
      bySeverity[event.severity] = (bySeverity[event.severity] ?? 0) + 1;
      byComponent[event.component] = (byComponent[event.component] ?? 0) + 1;
      byType[event.type] = (byType[event.type] ?? 0) + 1;
      if (event.status) {
        byStatus[event.status] = (byStatus[event.status] ?? 0) + 1;
      }
    }
    return {
      window: { start: toIso(start), end: toIso(end), windowMs },
      totalEvents: events.length,
      bySeverity,
      byComponent,
      byType,
      byStatus,
      storage: await storageStats(),
    };
  };

  const health = async ({ windowMs = 15 * 60 * 1000 }: {windowMs?: number} = {}) => {
    const end = now();
    const events = await filterEvents({
      sinceMs: Math.max(0, end - windowMs),
      untilMs: end,
    });
    const latestByHealthKey = new Map<string, StoredEvent>();
    for (const event of events) {
      // Failed commands launched by the user are diagnostics/workload outcomes,
      // not failures of the Equinox Local runtime itself. A known modern
      // discovery rejection is protocol negotiation, not a transport recovery.
      if (event.component === "harness" || (event.component === "process" && event.type === "process.crashed") || event.type === "mcp.legacy_discovery_probe") continue;
      // Continuation inspection is task-local, not runtime repair. Older
      // runtimes reported these informational events as recovering even
      // when the task had already been cancelled or the browser was back.
      if (event.component === "auto-continue" && event.severity === "info" && event.status === "recovering" &&
          ["continuation.browser_reconnected", "continuation.inspect_retry"].includes(event.type)) continue;
      latestByHealthKey.set(healthKeyForEvent(event), event);
    }

    const attention = [...latestByHealthKey.values()].filter((event) =>
      event.status === "attention_required" || event.severity === "critical",
    );
    const recovering = [...latestByHealthKey.values()].filter((event) =>
      event.status === "recovering",
    );
    const degraded = [...latestByHealthKey.values()].filter((event) =>
      ["warn", "error"].includes(event.severity) &&
      !["recovered", "healthy", "completed"].includes(event.status ?? ""),
    );

    let state = "HEALTHY";
    let reasons: StoredEvent[] = [];
    if (attention.length > 0) {
      state = "ATTENTION REQUIRED";
      reasons = attention;
    } else if (recovering.length > 0) {
      state = "RECOVERING";
      reasons = recovering;
    } else if (degraded.length > 0) {
      state = "DEGRADED";
      reasons = degraded;
    }

    return {
      state,
      windowMs,
      evaluatedAt: toIso(end),
      reasons: reasons.slice(-10).map((event) => ({
        component: event.component,
        type: event.type,
        severity: event.severity,
        status: event.status,
        message: event.message,
        timestamp: event.timestamp,
      })),
      recentEventCount: events.length,
      storage: await storageStats(),
    };
  };

  const flush = async () => {
    await appendTail;
  };

  return Object.freeze({
    initialize,
    record,
    query,
    scan: filterEvents,
    metrics,
    health,
    storageStats,
    flush,
  });
}

export const __test = Object.freeze({
  DEFAULT_MAX_SEGMENT_BYTES,
  DEFAULT_MAX_SEGMENTS,
  DEFAULT_MAX_EVENT_BYTES,
  CURRENT_FILE,
  SEGMENT_PATTERN,
  sanitizeValue,
  normalizeEventInput,
});
