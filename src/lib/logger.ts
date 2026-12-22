export type LogLevel = "debug" | "info" | "warn" | "error";

export interface MetricEntry {
  name: string;
  value: number;
  context?: unknown;
  timestamp: string;
}

export interface LogEntry {
  level: LogLevel;
  message: string;
  context?: unknown;
  timestamp: string;
  metric?: Pick<MetricEntry, "name" | "value">;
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
  if (typeof window === "undefined") return;
  if (entry.metric) {
    const detail: MetricEntry = {
      name: entry.metric.name,
      value: entry.metric.value,
      context: entry.context,
      timestamp: entry.timestamp,
    };
    window.dispatchEvent(
      new CustomEvent<MetricEntry>("fluxora:metric", { detail }),
    );
    return;
  }
  if (entry.level !== "error") return;
  window.dispatchEvent(new CustomEvent<LogEntry>("fluxora:log", { detail: entry }));
};

let sink: LogSink = defaultSink;

export function setLogSink(nextSink: LogSink): void {
  sink = nextSink;
}

export function resetLogSink(): void {
  sink = defaultSink;
}

export function log(level: LogLevel, message: string, context?: unknown): void {
  if (LOG_LEVELS[level] < LOG_LEVELS[minimumLevel]) return;
  sink({ level, message, context, timestamp: new Date().toISOString() });
}

export function metric(
  name: string,
  value: number,
  context?: unknown,
): void {
  // Metrics bypass minimumLevel so production vitals still reach the sink.
  sink({
    level: "info",
    message: name,
    context,
    timestamp: new Date().toISOString(),
    metric: { name, value },
  });
}

export const logger = {
  debug: (message: string, context?: unknown) => log("debug", message, context),
  info: (message: string, context?: unknown) => log("info", message, context),
  warn: (message: string, context?: unknown) => log("warn", message, context),
  error: (message: string, context?: unknown) => log("error", message, context),
  metric,
};