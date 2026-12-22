/**
 * logTransport.ts — Batched, redacted remote log transport (#2330).
 *
 * `logger` fans entries out to every configured sink. This module turns that
 * stream into sampled, redacted HTTP batches so production failures reach an
 * ingestion endpoint instead of dying in the browser.
 *
 * Design rules:
 * - Off unless `VITE_LOG_ENDPOINT` is set and valid (see `initLogTransport`).
 * - `error` entries are always sent; other levels are sampled, except messages
 *   that look security-relevant, which are never dropped.
 * - Nothing leaves the module unredacted: identifiers are hashed with the
 *   existing telemetry redactor, URLs lose their query strings, and secret
 *   keys are dropped.
 * - A transport never throws into the caller and backs off after failures.
 */

import type { LogEntry } from "./logger";
import { redactIdentifiers } from "./stellar/telemetry";

/** Maximum entries per HTTP batch. */
export const DEFAULT_MAX_BATCH = 20;

/** Interval between automatic flushes, in milliseconds. */
export const DEFAULT_FLUSH_MS = 10_000;

/** Maximum queued entries; the oldest entries are dropped on overflow. */
export const DEFAULT_MAX_QUEUE = 200;

/** Sampling probability for non-error, non-security entries. */
export const DEFAULT_SAMPLE_RATE = 0.25;

/** Longest string kept in a redacted context value. */
export const MAX_STRING_LENGTH = 512;

/** Longest array / object walk before it is truncated. */
const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 50;

/** Keys whose values are never allowed to leave the client. */
const DROPPED_KEYS = new Set(["xdr", "signedxdr", "secret", "pin", "seed"]);

/**
 * Messages matching this pattern bypass sampling: dropping a CSP violation or
 * a tampering warning would hide exactly the failures telemetry exists for.
 */
const SECURITY_RELEVANT_RE =
  /(csp|content[- ]security|security|violation|forbidden|unauthori[sz]ed|csrf|xss|injection|tamper|blocked)/i;

/** URL-shaped substrings, used to strip query strings before redaction. */
const URL_RE = /\bhttps?:\/\/[^\s"'<>]+/gi;

/** Payload shape POSTed to the ingestion endpoint. */
export interface LogBatch {
  sentAt: string;
  /** Entries dropped since the previous successful batch. */
  dropped: number;
  entries: LogEntry[];
}

export type LogBeacon = (url: string, data: Blob) => boolean;

export interface LogTransportOptions {
  endpoint: string;
  maxBatch?: number;
  flushMs?: number;
  maxQueue?: number;
  sampleRate?: number;
  fetchImpl?: typeof fetch | null;
  beacon?: LogBeacon | null;
  now?: () => number;
  random?: () => number;
}

export interface LogTransport {
  /** Queues one entry. Batches are flushed by size, timer, or `flush()`. */
  push: (entry: LogEntry) => void;
  /** Sends what is queued now. Never rejects. */
  flush: (forceBeacon?: boolean) => Promise<void>;
  /** Consent hook: disabling drops the queue and stops all sending. */
  setEnabled: (enabled: boolean) => void;
  isEnabled: () => boolean;
  /** Stops the timer and the page-lifecycle listeners. */
  stop: () => void;
  pendingCount: () => number;
  droppedCount: () => number;
}

function truncate(value: string): string {
  return value.length > MAX_STRING_LENGTH
    ? `${value.slice(0, MAX_STRING_LENGTH)}...`
    : value;
}

/**
 * Removes query strings (and the `?` itself) from every URL-looking substring
 * so request parameters such as `?account=G...` never leave the client.
 */
export function stripQueryStrings(text: string): string {
  return text.replace(URL_RE, (match) => {
    const queryIndex = match.indexOf("?");
    return queryIndex === -1 ? match : match.slice(0, queryIndex);
  });
}

/** Redacts identifiers in a plain string, then strips URL queries and caps it. */
export function redactLogString(value: string): string {
  return truncate(redactIdentifiers(stripQueryStrings(value)));
}

/**
 * Walks an arbitrary context value depth-first with a cycle guard.
 *
 * - strings: identifiers hashed, URL queries removed, length capped
 * - keys named in {@link DROPPED_KEYS}: omitted entirely
 * - `Error`: reduced to `{ name, message }` (redacted)
 * - other objects/functions: replaced with a type marker
 */
export function redactLogContext(
  value: unknown,
  seen: WeakSet<object> = new WeakSet<object>(),
  depth = 0,
): unknown {
  if (value === undefined || value === null) return value;
  if (typeof value === "string") return redactLogString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") {
    return `[${typeof value}]`;
  }

  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactLogString(value.message),
    };
  }

  const objectValue = value as object;
  if (seen.has(objectValue)) return "[circular]";
  if (depth >= MAX_DEPTH) return "[max-depth]";
  seen.add(objectValue);

  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => redactLogContext(item, seen, depth + 1));
    if (value.length > MAX_ARRAY_ITEMS) items.push("[truncated]");
    return items;
  }

  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(objectValue)) {
    if (DROPPED_KEYS.has(key.toLowerCase())) continue;
    result[key] = redactLogContext(child, seen, depth + 1);
  }
  return result;
}

/** Returns a copy of an entry with its message and context redacted. */
export function redactLogEntry(entry: LogEntry): LogEntry {
  return {
    level: entry.level,
    message: redactLogString(entry.message),
    context: redactLogContext(entry.context),
    timestamp: entry.timestamp,
  };
}

function isSecurityRelevant(entry: LogEntry): boolean {
  if (SECURITY_RELEVANT_RE.test(entry.message)) return true;
  if (typeof entry.context === "string") {
    return SECURITY_RELEVANT_RE.test(entry.context);
  }
  return false;
}

function resolveBeacon(beacon: LogBeacon | null | undefined): LogBeacon | null {
  if (beacon) return beacon;
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.sendBeacon === "function"
  ) {
    return (url, data) => navigator.sendBeacon(url, data);
  }
  return null;
}

/**
 * Creates a transport. Callers normally use {@link initLogTransport}, which
 * returns `null` when no endpoint is configured.
 */
export function createLogTransport(
  options: LogTransportOptions,
): LogTransport {
  const {
    endpoint,
    maxBatch = DEFAULT_MAX_BATCH,
    flushMs = DEFAULT_FLUSH_MS,
    maxQueue = DEFAULT_MAX_QUEUE,
    sampleRate = DEFAULT_SAMPLE_RATE,
    fetchImpl = typeof fetch === "function" ? fetch : null,
    now = () => Date.now(),
    random = Math.random,
  } = options;

  const beacon = resolveBeacon(options.beacon);

  let queue: LogEntry[] = [];
  let dropped = 0;
  let enabled = true;
  let failures = 0;
  let backoffUntil = 0;
  let inFlight = false;

  const shouldSend = (entry: LogEntry): boolean => {
    if (entry.level === "error") return true;
    if (isSecurityRelevant(entry)) return true;
    return random() < sampleRate;
  };

  // A failed batch is retried, not dropped; the queue cap still applies.
  const requeue = (batch: LogEntry[]): void => {
    queue = [...batch, ...queue].slice(0, maxQueue);
  };

  const send = async (batch: LogEntry[], forceBeacon: boolean): Promise<void> => {
    if (batch.length === 0) return;

    const payload: LogBatch = {
      sentAt: new Date(now()).toISOString(),
      dropped,
      entries: batch.map(redactLogEntry),
    };
    const body = JSON.stringify(payload);

    const useBeacon =
      forceBeacon ||
      (typeof document !== "undefined" &&
        document.visibilityState === "hidden");

    if (useBeacon && beacon) {
      let accepted: boolean;
      try {
        accepted = beacon(endpoint, new Blob([body], { type: "application/json" }));
      } catch {
        accepted = false;
      }
      if (accepted) {
        dropped = 0;
        failures = 0;
        return;
      }
    }

    if (!fetchImpl) {
      requeue(batch);
      return;
    }

    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      });
      if (!response || response.ok === false) {
        throw new Error(`Log endpoint responded ${response?.status ?? "unknown"}`);
      }
      dropped = 0;
      failures = 0;
    } catch {
      failures += 1;
      // Exponential backoff capped at five minutes.
      backoffUntil = now() + Math.min(flushMs * 2 ** failures, 300_000);
      requeue(batch);
    }
  };

  const flush = async (forceBeacon = false): Promise<void> => {
    if (!enabled || inFlight) return;
    if (queue.length === 0) return;
    if (!forceBeacon && now() < backoffUntil) return;

    const batch = queue.splice(0, maxBatch);
    inFlight = true;
    try {
      await send(batch, forceBeacon);
    } finally {
      inFlight = false;
    }
  };

  const push = (entry: LogEntry): void => {
    if (!enabled) return;
    if (!shouldSend(entry)) return;

    if (queue.length >= maxQueue) {
      queue.shift();
      dropped += 1;
    }
    queue.push(entry);

    if (queue.length >= maxBatch) {
      void flush();
    }
  };

  const timer = setInterval(() => {
    void flush();
  }, flushMs);
  // Do not hold a Node process open because of the log timer.
  (timer as { unref?: () => void }).unref?.();

  const onPageHide = (): void => {
    void flush(true);
  };
  const onVisibilityChange = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      void flush(true);
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", onPageHide);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  const stop = (): void => {
    clearInterval(timer);
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", onPageHide);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  };

  return {
    push,
    flush,
    setEnabled: (next: boolean) => {
      enabled = next;
      if (!next) {
        queue = [];
        dropped = 0;
      }
    },
    isEnabled: () => enabled,
    stop,
    pendingCount: () => queue.length,
    droppedCount: () => dropped,
  };
}

/**
 * Creates a transport when `endpoint` is set, otherwise returns `null` so
 * callers can skip wiring entirely when `VITE_LOG_ENDPOINT` is unset.
 */
export function initLogTransport(
  endpoint: string | null | undefined,
  options: Omit<LogTransportOptions, "endpoint"> = {},
): LogTransport | null {
  const trimmed = endpoint?.trim();
  if (!trimmed) return null;
  return createLogTransport({ ...options, endpoint: trimmed });
}
