/*
 * Adapted from Chat On Steroids, src/main/provider-usage.ts and
 * src/shared/provider-usage.ts at 6488f3d23b7e5f8f520f66ce062749f7bee2cabe.
 *
 * MIT License
 *
 * Copyright (c) 2026 Chat On Steroids contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { constants, type Stats } from "node:fs";
import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export interface CodexLimitWindow {
  kind: "primary" | "secondary";
  windowMinutes: number;
  usedPercent: number;
  /** Unix milliseconds. A past reset means this snapshot cannot describe the current window. */
  resetsAt: number | null;
}

export interface CodexLimit {
  pool: "codex" | "other" | null;
  source: "codex_session_log";
  plan: string | null;
  reached: string | null;
  /** Unix milliseconds from the token_count event. */
  observedAt: number;
  windows: CodexLimitWindow[];
  credits: { hasCredits: boolean | null; unlimited: boolean | null; balance: number | null } | null;
}

interface CodexTokens { input: number; cachedInput: number; output: number }
interface ClaudeTokens { input: number; cacheWrite: number; cacheRead: number; output: number }
interface ScanResult<Day> {
  /** A bound or read error prevented full coverage. */
  partial: boolean;
  days: Day[];
}

export interface ChatGptQuota {
  observedAt:number;
  rows:{label:string;scope:"model"|"feature";remaining:number|null;resetAt:number|null}[];
}

export interface ProviderUsage {
  enabled: boolean;
  readAt: number;
  codex: (ScanResult<{ date: string } & CodexTokens> & { limits: CodexLimit[] }) | null;
  claude: ScanResult<{ date: string; models: Array<{ model: string } & ClaudeTokens> }> | null;
  chatgpt: ChatGptQuota|null;
}

const DAYS = 7;
const MAX_ENTRIES = 20_000;
const MAX_FILES = 2_048;
const MAX_FILE_BYTES = 128 * 1024 * 1024;
const MAX_SCAN_BYTES = 256 * 1024 * 1024;
const MAX_LINE_BYTES = 4 * 1024 * 1024;
const MAX_CLAUDE_MESSAGES = 100_000;
const MAX_MODELS_PER_DAY = 128;
const MAX_CODEX_POOLS = 64;
const CHUNK_BYTES = 64 * 1024;

const emptyCodex = (): CodexTokens => ({ input: 0, cachedInput: 0, output: 0 });
const emptyClaude = (): ClaudeTokens => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0 });
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const count = (value: unknown): number => isCount(value) ? value : 0;
const CODEX_TOKEN_FIELDS = ["input_tokens", "cached_input_tokens", "output_tokens"];
const CLAUDE_TOKEN_FIELDS = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"];
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

function dateKey(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, index) =>
    String(part).padStart(index === 0 ? 4 : 2, "0")).join("-");
}

function usageWindow(now: number) {
  const start = new Date(now);
  start.setDate(start.getDate() - (DAYS - 1));
  start.setHours(0, 0, 0, 0);
  const day = new Date(start);
  const dates = Array.from({ length: DAYS }, () => {
    const date = dateKey(day);
    day.setDate(day.getDate() + 1);
    return date;
  });
  return { since: start.getTime(), now, dates };
}

type UsageWindow = ReturnType<typeof usageWindow>;
type Provider = "codex" | "claude";
interface Candidate { file: string; stat: Stats }
interface Scan { partial: boolean; hasLogs: boolean; remainingBytes: number; signal: AbortSignal }

async function hasCanonicalPath(file: string): Promise<boolean> {
  const resolved = await fs.realpath(file);
  return process.platform === "win32" ? resolved.toLowerCase() === file.toLowerCase() : resolved === file;
}

function usageRoot(provider: Provider): string | null {
  const configured = (provider === "codex" ? process.env["CODEX_HOME"] : process.env["CLAUDE_CONFIG_DIR"])?.trim();
  const home = configured || path.join(homedir(), provider === "codex" ? ".codex" : ".claude");
  const absoluteLocalPath = process.platform === "win32" ? /^[a-z]:[\\/]/i.test(home)
    : path.isAbsolute(home) && !home.startsWith("//");
  return absoluteLocalPath ? path.join(home, provider === "codex" ? "sessions" : "projects") : null;
}

function admitsDirectory(provider: Provider, parts: string[], name: string): boolean {
  if (provider === "codex") {
    return parts.length < 3 && (parts.length === 0 ? /^\d{4}$/ : /^\d{2}$/).test(name);
  }
  return parts.length < 2 || (parts.length === 2 && name === "subagents");
}

async function recentFiles(provider: Provider, root: string, since: number, scan: Scan): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  let remainingEntries = MAX_ENTRIES;

  async function visit(dir: string, parts: string[]): Promise<void> {
    if (scan.signal.aborted) return;
    try {
      if (!await hasCanonicalPath(dir)) {
        scan.partial = true;
        return;
      }
      const directory = await fs.opendir(dir);
      try {
        if (!await hasCanonicalPath(dir)) {
          scan.partial = true;
          return;
        }
        while (!scan.signal.aborted && remainingEntries > 0) {
          const entry = await directory.read();
          if (!entry) return;
          remainingEntries--;
          const file = path.join(dir, entry.name);
          if (entry.isDirectory() && admitsDirectory(provider, parts, entry.name)) {
            await visit(file, [...parts, entry.name]);
          } else if ((provider === "codex" ? parts.length === 3 : parts.length === 1 || parts.length === 3) &&
            entry.isFile() && entry.name.endsWith(".jsonl")) {
            const stat = await fs.lstat(file).catch(() => null);
            if (!stat?.isFile() || stat.nlink !== 1) scan.partial = true;
            else if (stat.size > 0) {
              scan.hasLogs = true;
              if (stat.mtimeMs >= since) candidates.push({ file, stat });
            }
          }
        }
        scan.partial = true;
      } finally {
        await directory.close();
      }
    } catch (error) {
      if (parts.length !== 0 || (error as NodeJS.ErrnoException).code !== "ENOENT") scan.partial = true;
    }
  }

  await visit(root, []);
  candidates.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
  if (candidates.length > MAX_FILES) scan.partial = true;
  return candidates.slice(0, MAX_FILES);
}

function sameFile(actual: Stats, expected: Stats): boolean {
  return actual.isFile() && actual.nlink === 1 && (actual.dev !== 0 || actual.ino !== 0) &&
    actual.dev === expected.dev && actual.ino === expected.ino;
}

async function scanFile(candidate: Candidate, scan: Scan, marker: string, fold: (line: string) => void): Promise<void> {
  if (scan.signal.aborted) return;
  const { file, stat } = candidate;
  if (stat.size > MAX_FILE_BYTES || stat.size > scan.remainingBytes) {
    scan.partial = true;
    return;
  }
  try {
    // Open once and validate the opened file before reading any data.
    // A pathname check before open cannot establish the identity of the handle.
    const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const opened = await handle.stat();
      if (!sameFile(opened, stat) || opened.size < stat.size ||
          !sameFile(await fs.lstat(file), opened) || !await hasCanonicalPath(file)) {
        scan.partial = true;
        return;
      }
      const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
      let pending: Buffer[] = [];
      let pendingBytes = 0;
      let skipping = false;
      const needle = Buffer.from(marker);
      for (let offset = 0; offset < stat.size;) {
        if (scan.signal.aborted) return;
        const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, stat.size - offset), offset);
        if (scan.signal.aborted) return;
        if (bytesRead === 0) {
          scan.partial = true;
          return;
        }
        offset += bytesRead;
        scan.remainingBytes -= bytesRead;
        const bytes = chunk.subarray(0, bytesRead);
        for (let start = 0; start < bytesRead;) {
          const newline = bytes.indexOf(10, start);
          const part = bytes.subarray(start, newline === -1 ? bytesRead : newline);
          if (!skipping && pendingBytes + part.length > MAX_LINE_BYTES) {
            pending = [];
            pendingBytes = 0;
            skipping = true;
            scan.partial = true;
          }
          if (!skipping) {
            if (newline === -1) {
              pending.push(Buffer.from(part));
              pendingBytes += part.length;
            } else {
              const line = pendingBytes ? Buffer.concat([...pending, part], pendingBytes + part.length) : part;
              if (line.includes(needle)) fold(line.toString("utf8"));
            }
          }
          if (newline === -1) break;
          pending = [];
          pendingBytes = 0;
          skipping = false;
          start = newline + 1;
        }
      }
      if (pendingBytes) {
        const line = Buffer.concat(pending, pendingBytes);
        if (line.includes(needle)) fold(line.toString("utf8"));
      }
    } finally {
      await handle.close();
    }
  } catch {
    scan.partial = true;
  }
}

function parse(line: string): Record<string, unknown> | null {
  try { return record(JSON.parse(line)); } catch { return null; }
}

function eventTime(event: Record<string, unknown>): number {
  return typeof event["timestamp"] === "string" ? Date.parse(event["timestamp"]) : NaN;
}

function codexWindow(value: unknown, kind: CodexLimitWindow["kind"]): CodexLimitWindow | null {
  const window = record(value);
  const usedPercent = window?.["used_percent"];
  const windowMinutes = window?.["window_minutes"];
  if (typeof usedPercent !== "number" || !Number.isFinite(usedPercent) || usedPercent < 0) return null;
  if (typeof windowMinutes !== "number" || !Number.isSafeInteger(windowMinutes) || windowMinutes <= 0) return null;
  const resetsAt = count(window?.["resets_at"]) * 1000;
  return { kind, windowMinutes, usedPercent, resetsAt: resetsAt > 0 && resetsAt <= 8.64e15 ? resetsAt : null };
}

const CODEX_PLANS = new Set(["free", "go", "plus", "pro", "team", "business", "enterprise", "edu"]);
const CODEX_LIMIT_REASONS = new Set([
  "rate_limit_reached", "usage_limit_reached", "workspace_owner_credits_depleted",
  "workspace_member_credits_depleted", "individual_credits_depleted",
]);

function knownCode(value: unknown, codes: ReadonlySet<string>): string | null {
  return typeof value === "string" && codes.has(value) ? value : null;
}

function foldLimit(value: unknown, at: number, limits: Map<string, CodexLimit>, scan: Scan): void {
  const rate = record(value);
  if (!rate) return;
  const windows = [codexWindow(rate["primary"], "primary"), codexWindow(rate["secondary"], "secondary")]
    .filter(window => window !== null);
  const rawCredits = record(rate["credits"]);
  const hasCredits = rawCredits?.["has_credits"];
  const unlimited = rawCredits?.["unlimited"];
  const rawBalance = rawCredits?.["balance"];
  const balance = typeof rawBalance === "string" && /^\d{1,12}(?:\.\d{1,8})?$/.test(rawBalance) ? Number(rawBalance) : rawBalance;
  const credits = {
    hasCredits: typeof hasCredits === "boolean" ? hasCredits : null,
    unlimited: typeof unlimited === "boolean" ? unlimited : null,
    balance: typeof balance === "number" && Number.isFinite(balance) && balance >= 0 ? balance : null,
  };
  const reportsCredits = Object.values(credits).some(field => field !== null);
  const reached = knownCode(rate["rate_limit_reached_type"], CODEX_LIMIT_REASONS);
  if (!windows.length && !reportsCredits && !reached) return;

  // Keep provider identifiers internal. Only the built-in Codex pool has a public label.
  const rawId = rate["limit_id"];
  const id = typeof rawId === "string" ? rawId.trim() : "";
  if (id.length > 128 || (!limits.has(id) && limits.size >= MAX_CODEX_POOLS)) {
    scan.partial = true;
    return;
  }
  const previous = limits.get(id);
  if (!previous || at >= previous.observedAt) {
    limits.set(id, {
      pool: !id ? null : id === "codex" ? "codex" : "other",
      source: "codex_session_log",
      plan: knownCode(rate["plan_type"], CODEX_PLANS),
      reached,
      observedAt: at,
      windows,
      credits: reportsCredits ? credits : null,
    });
  }
}

async function readCodex(files: Candidate[], window: UsageWindow, scan: Scan): Promise<ProviderUsage["codex"]> {
  const days = new Map(window.dates.map(date => [date, { date, ...emptyCodex() }]));
  const observedDays = new Set<string>();
  const limits = new Map<string, CodexLimit>();
  for (const file of files) {
    let previous = emptyCodex();
    await scanFile(file, scan, '"token_count"', line => {
      const event = parse(line);
      const payload = record(event?.["payload"]);
      if (!event || event["type"] !== "event_msg" || payload?.["type"] !== "token_count") return;
      const at = eventTime(event);
      if (!Number.isFinite(at) || at > window.now) return;
      foldLimit(payload["rate_limits"], at, limits, scan);
      const usage = record(record(payload["info"])?.["total_token_usage"]);
      if (!usage) return;
      if (!CODEX_TOKEN_FIELDS.every(key => isCount(usage[key]))) {
        scan.partial = true;
        return;
      }
      const total = {
        input: count(usage["input_tokens"]),
        cachedInput: count(usage["cached_input_tokens"]),
        output: count(usage["output_tokens"]),
      };
      const day = at >= window.since ? days.get(dateKey(new Date(at))) : undefined;
      if (day) {
        observedDays.add(day.date);
        // The running totals can repeat or reset independently. Pre-window events establish the baseline.
        for (const key of ["input", "cachedInput", "output"] as const) {
          day[key] += total[key] >= previous[key] ? total[key] - previous[key] : total[key];
        }
      }
      previous = total;
    });
  }
  if (!scan.hasLogs && !scan.partial) return null;
  return {
    partial: scan.partial,
    days: [...days.values()].filter(day => observedDays.has(day.date)),
    limits: [...limits.values()].sort((a, b) =>
      Number(b.pool === "codex") - Number(a.pool === "codex") || b.observedAt - a.observedAt),
  };
}

function claudeModel(value: unknown): string {
  // Only emit recognizable provider model names. Custom model aliases may contain local identifiers.
  if (typeof value !== "string" || value.length > 80) return "unknown";
  const model = /^(?:(?:us|eu|apac|global)\.)?(?:anthropic[./])?(claude-(?:(?:opus|sonnet|haiku)-[1-9]\d?(?:[-.]\d{1,2})?|[1-9]\d?(?:[-.]\d{1,2})?-(?:opus|sonnet|haiku))(?:-(?:\d{8}|latest)|@\d{8})?)(?:-v\d{1,2}:\d{1,2})?$/.exec(value);
  return model?.[1] ?? "unknown";
}

async function readClaude(files: Candidate[], window: UsageWindow, scan: Scan): Promise<ProviderUsage["claude"]> {
  const days = new Map(window.dates.map(date => [date, new Map<string, ClaudeTokens>()]));
  const seen = new Set<string>();
  for (const file of files) {
    await scanFile(file, scan, '"assistant"', line => {
      const event = parse(line);
      if (!event || event["type"] !== "assistant") return;
      const at = eventTime(event);
      if (!Number.isFinite(at) || at < window.since || at > window.now) return;
      const day = days.get(dateKey(new Date(at)));
      const message = record(event["message"]);
      const usage = record(message?.["usage"]);
      const id = message?.["id"];
      if (!day || !usage || typeof id !== "string" || !id || id.length > 128 || seen.has(id)) return;
      if (!CLAUDE_TOKEN_FIELDS.every(key => isCount(usage[key]))) {
        scan.partial = true;
        return;
      }
      const tokens = {
        input: count(usage["input_tokens"]),
        cacheWrite: count(usage["cache_creation_input_tokens"]),
        cacheRead: count(usage["cache_read_input_tokens"]),
        output: count(usage["output_tokens"]),
      };
      if (!Object.values(tokens).some(Boolean)) return;
      // Claude repeats the same message metadata across content blocks and resumed sessions.
      if (seen.size >= MAX_CLAUDE_MESSAGES) {
        scan.partial = true;
        return;
      }
      seen.add(id);
      let model = claudeModel(message?.["model"]);
      if (!day.has(model) && day.size >= MAX_MODELS_PER_DAY - 1) {
        model = "unknown";
        scan.partial = true;
      }
      const total = day.get(model) ?? emptyClaude();
      for (const key of ["input", "cacheWrite", "cacheRead", "output"] as const) total[key] += tokens[key];
      day.set(model, total);
    });
  }
  if (!scan.hasLogs && !scan.partial) return null;
  return {
    partial: scan.partial,
    days: [...days].filter(([, models]) => models.size > 0).map(([date, models]) => ({
      date,
      models: [...models].map(([model, tokens]) => ({ model, ...tokens })).sort((a, b) => a.model.localeCompare(b.model)),
    })),
  };
}

async function readEnabledUsage(readAt: number, signal: AbortSignal): Promise<ProviderUsage> {
  const window = usageWindow(readAt);
  const codexRoot = usageRoot("codex");
  const claudeRoot = usageRoot("claude");
  const codexScan: Scan = { partial: false, hasLogs: false, remainingBytes: MAX_SCAN_BYTES, signal };
  const claudeScan: Scan = { partial: false, hasLogs: false, remainingBytes: MAX_SCAN_BYTES, signal };
  const [codex, claude] = await Promise.all([
    codexRoot ? recentFiles("codex", codexRoot, window.since, codexScan).then(files => readCodex(files, window, codexScan)) : null,
    claudeRoot ? recentFiles("claude", claudeRoot, window.since, claudeScan).then(files => readClaude(files, window, claudeScan)) : null,
  ]);
  if (signal.aborted) return unavailableUsage(readAt);
  return { enabled: true, readAt, codex, claude, chatgpt: null };
}

function unavailableUsage(readAt: number): ProviderUsage {
  return { enabled: false, readAt, codex: null, claude: null, chatgpt: null };
}

let inFlight: { controller: AbortController; result: Promise<ProviderUsage> } | undefined;

export function cancelProviderUsageRead(): void {
  inFlight?.controller.abort();
  inFlight = undefined;
}

/** Read only on explicit opt-in. Concurrent enabled callers share a scan. */
export function readProviderUsage(enabled = false): Promise<ProviderUsage> {
  const readAt = Date.now();
  if (enabled !== true) return Promise.resolve(unavailableUsage(readAt));
  if (inFlight) return inFlight.result;
  const controller = new AbortController();
  const result = readEnabledUsage(readAt, controller.signal).finally(() => {
    if (inFlight?.controller === controller) inFlight = undefined;
  });
  inFlight = { controller, result };
  return result;
}
