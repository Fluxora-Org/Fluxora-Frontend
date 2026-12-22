export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  level: LogLevel;
  message: string;
  context?: unknown;
  timestamp: string;
}

export type LogSink = (entry: LogEntry) => void;

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const configuredLevel =
  typeof import.meta !== "undefined" && import.meta.env?.VITE_LOG_LEVEL;
const minimumLevel: LogLevel =
  configuredLevel && configuredLevel in LOG_LEVELS
    ? (configuredLevel as LogLevel)
    : import.meta.env?.PROD
      ? "error"
      : "debug";

const defaultSink: LogSink = (entry) => {
  if (entry.level !== "error" || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<LogEntry>("fluxora:log", { detail: entry }));
};

let sink: LogSink = defaultSink;

/**
 * Additional sinks that receive every entry alongside the primary sink.
 * `main.tsx` attaches the remote log transport here so the browser boundary
 * (`fluxora:log` events) keeps working.
 */
const extraSinks = new Set<LogSink>();

function emit(entry: LogEntry): void {
  sink(entry);
  for (const extraSink of extraSinks) {
    try {
      extraSink(entry);
    } catch {
      // A broken sink must never break logging (or the caller).
    }
  }
}

export function setLogSink(nextSink: LogSink): void {
  sink = nextSink;
}

/**
 * Adds a sink that receives entries in addition to the primary sink.
 *
 * @returns A function that removes the sink again.
 */
export function addLogSink(nextSink: LogSink): () => void {
  extraSinks.add(nextSink);
  return () => {
    extraSinks.delete(nextSink);
  };
}

/** Removes every sink added with {@link addLogSink}. */
export function clearLogSinks(): void {
  extraSinks.clear();
}

export function resetLogSink(): void {
  sink = defaultSink;
  extraSinks.clear();
}

export function log(level: LogLevel, message: string, context?: unknown): void {
  if (LOG_LEVELS[level] < LOG_LEVELS[minimumLevel]) return;
  emit({ level, message, context, timestamp: new Date().toISOString() });
}

export const logger = {
  debug: (message: string, context?: unknown) => log("debug", message, context),
  info: (message: string, context?: unknown) => log("info", message, context),
  warn: (message: string, context?: unknown) => log("warn", message, context),
  error: (message: string, context?: unknown) => log("error", message, context),
};