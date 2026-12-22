import { createElement } from "react";
import IconActive from "../../assets/Icon.png";
import IconTotal from "../../assets/Icon(1).png";
import IconWithdrawable from "../../assets/Icon(2).png";
import type { Metric } from "../../components/treasuryOverviewPage/Metric";
import {
  normalizeStreamRecord,
  sanitizeStellarAddress,
  streamRecords as seededStreamRecords,
  validateStreamRecord,
  type StreamRecord,
  type StreamStatus,
} from "../../data/streamRecords";
import { formatAssetAmount } from "../formatters";
import { logger } from "../logger";
import { multiplyAmountStrings } from "../amountPrecision";

const DEFAULT_BASE_URL = "http://localhost:8787";
export const WRITE_FENCE_HEADER = "x-fluxora-write-fence";
const DEFAULT_WRITE_FENCE_TTL_MS = 30_000;

let writeFencePin: { value: string; expiresAt: number } | null = null;

/** Stores the backend write-fence pin until expiry. The value is opaque and must not be logged. */
export function setWriteFencePin(value: string, ttlMs = DEFAULT_WRITE_FENCE_TTL_MS, now = Date.now()): void {
  const trimmed = value.trim();
  if (!trimmed) return;
  writeFencePin = { value: trimmed, expiresAt: now + Math.max(0, ttlMs) };
}

/** Returns the active write-fence pin, or null when missing/expired. */
export function getActiveWriteFencePin(now = Date.now()): string | null {
  if (!writeFencePin) return null;
  if (writeFencePin.expiresAt <= now) {
    writeFencePin = null;
    return null;
  }
  return writeFencePin.value;
}

/** Test/cleanup helper. */
export function clearWriteFencePin(): void {
  writeFencePin = null;
}

// Backend session bearer token is kept in memory only; never persist it to
// browser storage or cookies (CSRF protection applies only to cookie auth).
let backendSessionToken: string | null = null;

/** Sets the backend session bearer token used for authenticated writes. */
export function setBackendSessionToken(token: string | null): void {
  backendSessionToken = token && token.trim() ? token.trim() : null;
}

export function getBackendSessionToken(): string | null {
  return backendSessionToken;
}

interface ServiceEnv {
  baseUrl: string;
  useMocks: boolean;
}

import type { TreasuryPeriod } from "../../components/treasuryOverviewPage/Header";

/**
 * Filters accepted by {@link getStreams}. `status` of `"All"` is treated as
 * no filter so callers can forward the same value they already render in the
 * UI without an extra mapping step.
 */
export interface StreamsFilters {
  status?: StreamStatus | "All";
  recipient?: string;
  treasury?: string;
  period?: TreasuryPeriod;
}

/**
 * Options accepted by streamsService read functions to configure timeout,
 * cancellation signal, and retry behavior.
 */
export interface StreamsRequestOptions {
  /**
   * Request timeout in milliseconds. If the request does not complete within
   * this time, it is aborted and a `StreamsServiceError` with `kind: "timeout"`
   * is thrown. Defaults to `VITE_API_TIMEOUT_MS` env var or 10,000ms.
   * Pass `0` or `Infinity` to disable timeout.
   */
  timeoutMs?: number;
  /**
   * Optional external `AbortSignal`. When aborted by caller, an `AbortError`
   * is thrown and in-flight requests / retry timers are cancelled immediately.
   */
  signal?: AbortSignal;
  /**
   * Maximum number of retry attempts on transient network errors.
   * Note: Timeouts and caller aborts are NOT retried.
   */
  maxRetries?: number;
  /**
   * Initial delay in milliseconds before the first retry.
   */
  initialDelayMs?: number;
  /**
   * Deterministic jitter ratio applied to retry delays. The same request path
   * and attempt always produce the same delay, keeping tests stable.
   */
  jitterRatio?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_RETRY_JITTER_RATIO = 0.2;
const MAX_RETRY_DELAY_MS = 8_000;

/**
 * Error thrown by the streams service when an upstream request fails, times out,
 * or returns an unexpected payload. Carrying a discriminant makes it easier for
 * the hook layer to surface specific copy without inspecting message strings.
 */
export class StreamsServiceError extends Error {
  readonly kind: "network" | "http" | "shape" | "timeout";
  readonly status?: number;
  /**
   * For `kind: "shape"` failures, the individual schema violations that were
   * found, one entry per offending field. Retained on the error so a failure
   * is diagnosable at the boundary instead of surfacing later as a blank or
   * incorrect figure in a component.
   */
  readonly issues?: readonly string[];

  constructor(
    message: string,
    kind: "network" | "http" | "shape" | "timeout",
    status?: number,
    issues?: readonly string[],
  ) {
    super(message);
    this.name = "StreamsServiceError";
    this.kind = kind;
    this.status = status;
    this.issues = issues;
  }
}

/**
 * Human-readable description of an unexpected value, used to make shape errors
 * diagnosable without dumping the whole payload into the message.
 */
function describeValue(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value;
}

function shapeError(
  path: string,
  detail: string,
  issues: readonly string[],
): StreamsServiceError {
  return new StreamsServiceError(
    `Streams service response for ${path} failed schema validation (${detail}). ` +
      issues.map((issue) => `\n  - ${issue}`).join(""),
    "shape",
    undefined,
    issues,
  );
}

function isFiniteNumberArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) => typeof entry === "number" && Number.isFinite(entry),
    )
  );
}

function readEnv(): ServiceEnv {
  const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
  const rawBase = typeof env.VITE_API_URL === "string" ? env.VITE_API_URL.trim() : "";
  const baseUrl = rawBase.length > 0 ? rawBase : DEFAULT_BASE_URL;
  let useMocks = env.VITE_USE_MOCKS === "true" || env.VITE_USE_MOCKS === "1";
  if (
    typeof window !== "undefined" &&
    typeof (window as unknown as { __FLUXORA_USE_MOCKS__?: boolean }).__FLUXORA_USE_MOCKS__ === "boolean"
  ) {
    useMocks = (window as unknown as { __FLUXORA_USE_MOCKS__?: boolean }).__FLUXORA_USE_MOCKS__!;
  }
  return { baseUrl, useMocks };
}

/**
 * Indicates whether the service is currently configured to serve seeded mock
 * data. Exposed so the hook layer (and tests) can short-circuit network
 * expectations without duplicating the env parsing logic.
 */
export function isMockMode(): boolean {
  return readEnv().useMocks;
}

function joinUrl(baseUrl: string, path: string): string {
  const trimmedBase = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const trimmedPath = path.startsWith("/") ? path : `/${path}`;
  return `${trimmedBase}${trimmedPath}`;
}

/**
 * Parses a numeric env var, preserving an explicit `0`. Falls back only when
 * the value is missing or non-numeric (`NaN`), so `0 || default` coercion
 * cannot silently override an intentional zero.
 */
function readFiniteEnvInt(
  raw: string | undefined,
  fallback: number,
): number {
  if (typeof raw !== "string" || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readFiniteEnvNumber(
  raw: string | undefined,
  fallback: number,
): number {
  if (typeof raw !== "string" || raw.trim() === "") return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clampNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function deterministicUnitHash(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0xffffffff;
}

export function getRetryDelayMs(
  path: string,
  attempt: number,
  initialDelayMs: number,
  jitterRatio: number,
): number {
  const baseDelay = Math.min(
    clampNonNegative(initialDelayMs) * 2 ** attempt,
    MAX_RETRY_DELAY_MS,
  );
  const boundedJitterRatio = Math.min(clampNonNegative(jitterRatio), 1);
  const jitterMs =
    baseDelay * boundedJitterRatio * deterministicUnitHash(`${path}:${attempt}`);
  return Math.min(MAX_RETRY_DELAY_MS, Math.round(baseDelay + jitterMs));
}

/** Options controlling retry and timeout behaviour of {@link fetchJson}. */
export interface FetchJsonOptions extends StreamsRequestOptions {}

/**
 * Sleeps for `ms` milliseconds, but resolves immediately if the provided
 * `AbortSignal` fires first — in which case the returned promise rejects with
 * an `AbortError` so callers can stop the retry loop without leaking timers.
 */
function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    }

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Fetches `path` relative to the configured API base URL and returns the
 * unwrapped `data` field from the JSON envelope.
 *
 * Retries up to `maxRetries` times on `kind: "network"` errors using
 * exponential backoff (capped at 8 seconds). HTTP, shape, and timeout errors
 * are propagated immediately without retrying because they are not transient.
 *
 * @param path - API path, e.g. `/streams`.
 * @param init - Optional `RequestInit` merged into every fetch call.
 * @param options - Retry, timeout, and abort configuration.
 *
 * @throws {StreamsServiceError} On network failure after all retries, timeout,
 *   or HTTP / shape errors.
 * @throws {DOMException} With `name === "AbortError"` if caller aborts.
 */
async function fetchJson<T>(
  path: string,
  init?: RequestInit,
  options: FetchJsonOptions = {},
): Promise<T> {
  const {
    baseUrl,
    fetchMaxRetries,
    fetchInitialDelayMs,
    fetchJitterRatio,
    defaultTimeoutMs,
  } = {
    ...readEnv(),
    fetchMaxRetries: readFiniteEnvInt(
      import.meta.env.VITE_FETCH_MAX_RETRIES,
      3,
    ),
    fetchInitialDelayMs: readFiniteEnvInt(
      import.meta.env.VITE_FETCH_INITIAL_DELAY_MS,
      500,
    ),
    fetchJitterRatio: readFiniteEnvNumber(
      import.meta.env.VITE_FETCH_JITTER_RATIO,
      DEFAULT_RETRY_JITTER_RATIO,
    ),
    defaultTimeoutMs: readFiniteEnvInt(
      import.meta.env.VITE_API_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
    ),
  };

  const maxRetries = options.maxRetries ?? fetchMaxRetries;
  const initialDelayMs = options.initialDelayMs ?? fetchInitialDelayMs;
  const jitterRatio = options.jitterRatio ?? fetchJitterRatio;
  const callerSignal = options.signal;
  const timeoutMs = options.timeoutMs !== undefined ? options.timeoutMs : defaultTimeoutMs;

  const url = joinUrl(baseUrl, path);

  // Set up timeout controller & combined abort signal
  const timeoutController = new AbortController();
  let timedOut = false;
  let timerId: ReturnType<typeof setTimeout> | undefined;

  if (timeoutMs > 0 && Number.isFinite(timeoutMs)) {
    timerId = setTimeout(() => {
      timedOut = true;
      timeoutController.abort();
    }, timeoutMs);
  }

  const onCallerAbort = () => {
    timeoutController.abort();
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      if (timerId !== undefined) clearTimeout(timerId);
      throw new DOMException("Aborted", "AbortError");
    }
    callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }

  const effectiveSignal = timeoutController.signal;

  let attempt = 0;

  try {
    while (true) {
      if (callerSignal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      if (timedOut) {
        throw new StreamsServiceError(
          `Request to ${path} timed out after ${timeoutMs}ms`,
          "timeout",
        );
      }

      let response: Response;
      try {
        const writeFence = getActiveWriteFencePin();
        response = await fetch(url, {
          ...init,
          signal: effectiveSignal,
          headers: {
            Accept: "application/json",
            ...(writeFence ? { [WRITE_FENCE_HEADER]: writeFence } : {}),
            ...(init?.headers ?? {}),
          },
        });
      } catch (error) {
        // If timed out, throw timeout error immediately (not retried)
        if (timedOut) {
          throw new StreamsServiceError(
            `Request to ${path} timed out after ${timeoutMs}ms`,
            "timeout",
          );
        }

        // Caller-initiated abort must propagate immediately without retrying.
        if (callerSignal?.aborted || (error instanceof DOMException && error.name === "AbortError" && !timedOut)) {
          throw new DOMException("Aborted", "AbortError");
        }

        const message =
          error instanceof Error
            ? `Streams service request failed: ${error.message}`
            : "Streams service request failed";
        const networkError = new StreamsServiceError(message, "network");

        if (attempt >= maxRetries) {
          throw networkError;
        }

        const delayMs = getRetryDelayMs(
          path,
          attempt,
          initialDelayMs,
          jitterRatio,
        );
        attempt++;

        if (import.meta.env.DEV) {
          logger.warn(
            `[streamsService] Network error on attempt ${attempt}/${maxRetries + 1}. Retrying in ${delayMs}ms…`,
            error,
          );
        }

        await sleepWithAbort(delayMs, effectiveSignal);
        continue;
      }

      if (!response.ok) {
        // HTTP errors (4xx / 5xx) are not transient — propagate immediately.
        throw new StreamsServiceError(
          `Streams service responded with ${response.status} ${response.statusText}`.trim(),
          "http",
          response.status,
        );
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        // Shape errors are not transient — propagate immediately.
        throw new StreamsServiceError(
          "Streams service returned a non-JSON payload",
          "shape",
        );
      }

      if (!payload || typeof payload !== "object" || !("data" in payload)) {
        throw new StreamsServiceError(
          "Streams service returned an unexpected payload shape",
          "shape",
        );
      }

      return (payload as { data: T }).data;
    }
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
    if (callerSignal) {
      callerSignal.removeEventListener("abort", onCallerAbort);
    }
  }
}

function metricIcon(src: string, alt: string) {
  return createElement("img", {
    src,
    alt,
    className: "w-10 h-10 bg-cyan-500/10 p-1 rounded-md",
  });
}

function formatUsdc(amount: number): string {
  return formatAssetAmount(amount, "USDC");
}

function deriveMockMetrics(records: StreamRecord[]): Metric[] {
  const active = records.filter((record) => record.status === "Active");
  const totalStreaming = active.reduce(
    (sum, record) => sum + record.depositAmount,
    0,
  );
  const withdrawable = records.reduce(
    (sum, record) => sum + record.withdrawableAmount,
    0,
  );

  return [
    {
      icon: metricIcon(IconActive, "active streams"),
      label: "Active Streams",
      value: String(active.length),
      desc: "streams currently accruing",
    },
    {
      icon: metricIcon(IconTotal, "total streaming"),
      label: "Total Streaming",
      value: formatUsdc(totalStreaming),
      desc: "combined deposit in active streams",
    },
    {
      icon: metricIcon(IconWithdrawable, "withdrawable"),
      label: "Withdrawable",
      value: formatUsdc(withdrawable),
      desc: "available for recipients to withdraw",
    },
  ];
}

function normalizeMetric(raw: unknown): Metric | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const label = typeof source.label === "string" ? source.label : "";
  const value = typeof source.value === "string" ? source.value : "";
  const desc = typeof source.desc === "string" ? source.desc : "";
  if (label === "" || value === "") return null;

  const icon =
    typeof source.icon === "string"
      ? metricIcon(source.icon, label)
      : source.icon ?? null;

  return {
    icon: icon as Metric["icon"],
    label,
    value,
    desc,
  };
}

/**
 * Declared schema for the `/treasury/metrics` response elements. Mirrors the
 * `Metric` props the dashboard renders, so a component can only ever receive a
 * value that passed validation.
 */
function validateMetricEntries(raw: unknown, path: string): Metric[] {
  if (!Array.isArray(raw)) {
    throw shapeError(path, "expected an array", [
      `expected an array, received ${describeValue(raw)}`,
    ]);
  }

  const issues: string[] = [];
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      issues.push(
        `[${index}] must be an object, received ${describeValue(entry)}`,
      );
      return;
    }
    const source = entry as Record<string, unknown>;
    if (typeof source.label !== "string" || source.label.trim() === "") {
      issues.push(`[${index}].label must be a non-empty string`);
    }
    if (typeof source.value !== "string" || source.value.trim() === "") {
      issues.push(`[${index}].value must be a non-empty string`);
    }
    if (source.desc !== undefined && typeof source.desc !== "string") {
      issues.push(`[${index}].desc must be a string when present`);
    }
    if (
      source.icon !== undefined &&
      source.icon !== null &&
      typeof source.icon !== "string"
    ) {
      issues.push(`[${index}].icon must be a string when present`);
    }
    if (source.trend !== undefined && !isFiniteNumberArray(source.trend)) {
      issues.push(
        `[${index}].trend must be an array of finite numbers when present`,
      );
    }
  });

  if (issues.length > 0) {
    throw shapeError(path, `${issues.length} invalid metric field(s)`, issues);
  }

  return raw
    .map(normalizeMetric)
    .filter((metric): metric is Metric => metric !== null);
}

/**
 * Declared schema for list responses of stream records. Each element is
 * normalized onto a {@link StreamRecord} and checked against
 * {@link validateStreamRecord}, the canonical record schema; every violation
 * is collected so one failure reports all offending fields at once.
 */
function validateStreamEntries(raw: unknown, path: string): StreamRecord[] {
  if (!Array.isArray(raw)) {
    throw shapeError(path, "expected an array", [
      `expected an array, received ${describeValue(raw)}`,
    ]);
  }

  const records = raw.map(normalizeStreamRecord);
  const issues = records.flatMap((record, index) =>
    validateStreamRecord(record).map((issue) => `[${index}] ${issue}`),
  );

  if (issues.length > 0) {
    throw shapeError(
      path,
      `${issues.length} invalid stream record field(s)`,
      issues,
    );
  }

  return records;
}

/** Single-record counterpart of {@link validateStreamEntries}. */
function validateStreamEntry(raw: unknown, path: string): StreamRecord {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw shapeError(path, "expected an object", [
      `expected an object, received ${describeValue(raw)}`,
    ]);
  }

  const record = normalizeStreamRecord(raw);
  const issues = validateStreamRecord(record);

  if (issues.length > 0) {
    throw shapeError(path, `${issues.length} invalid field(s)`, issues);
  }

  return record;
}

function applyStreamFilters(
  records: StreamRecord[],
  filters?: StreamsFilters,
): StreamRecord[] {
  if (!filters) return records;
  return records.filter((record) => {
    if (filters.status && filters.status !== "All" && record.status !== filters.status) {
      return false;
    }
    if (filters.recipient && record.recipientAddress !== filters.recipient) {
      return false;
    }
    if (filters.treasury && record.treasuryAddress !== filters.treasury) {
      return false;
    }
    return true;
  });
}

function buildStreamsQuery(filters?: StreamsFilters): string {
  if (!filters) return "";
  const params = new URLSearchParams();
  if (filters.status && filters.status !== "All") {
    params.set("status", filters.status);
  }
  if (filters.recipient) {
    params.set("recipient", filters.recipient);
  }
  if (filters.treasury) {
    params.set("treasury", filters.treasury);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Fetch the treasury overview metrics (active stream count, total streaming
 * volume, withdrawable balance) used on the dashboard. When
 * `VITE_USE_MOCKS` is enabled the metrics are derived from the seeded
 * {@link StreamRecord} data so the dashboard renders consistent demo values
 * without contacting the network.
 *
 * @param options - Timeout, cancellation signal, and retry configuration.
 */
export async function getTreasuryMetrics(
  options?: StreamsRequestOptions,
): Promise<Metric[]> {
  if (isMockMode()) {
    return deriveMockMetrics(seededStreamRecords);
  }
  const raw = await fetchJson<unknown>("/treasury/metrics", undefined, options);
  return validateMetricEntries(raw, "/treasury/metrics");
}

/**
 * Fetch the full set of streams visible to the current treasury, optionally
 * filtered by status, recipient, or treasury address. Filter values are
 * URL-encoded before they reach the wire so untrusted strings cannot inject
 * additional query parameters.
 *
 * @param filters - Optional status, recipient, or treasury filters.
 * @param options - Timeout, cancellation signal, and retry configuration.
 */
export async function getStreams(
  filters?: StreamsFilters,
  options?: StreamsRequestOptions,
): Promise<StreamRecord[]> {
  if (isMockMode()) {
    return applyStreamFilters(seededStreamRecords, filters);
  }
  const path = `/streams${buildStreamsQuery(filters)}`;
  const raw = await fetchJson<unknown>(path, undefined, options);
  return validateStreamEntries(raw, path);
}

export interface CreateStreamInput {
  sender: string;
  recipient: string;
  depositAmount: string;
  ratePerSecond: string;
  startTime: number;
  endTime: number;
}

export interface CreateStreamResult {
  stream: StreamRecord;
  idempotencyReplayed: boolean;
}

export type CreateStreamRecordErrorKind =
  | "conflict_inflight"
  | "conflict_mismatch"
  | "idempotency_unavailable"
  | "http"
  | "network"
  | "shape"
  | "timeout";

export class CreateStreamRecordError extends StreamsServiceError {
  readonly errorKind: CreateStreamRecordErrorKind;
  readonly retryAfterMs?: number;
  readonly details?: unknown;

  constructor(
    message: string,
    errorKind: CreateStreamRecordErrorKind,
    status?: number,
    options?: { retryAfterMs?: number; details?: unknown; issues?: readonly string[] },
  ) {
    super(
      message,
      errorKind === "timeout"
        ? "timeout"
        : errorKind === "network"
          ? "network"
          : errorKind === "shape"
            ? "shape"
            : "http",
      status,
      options?.issues,
    );
    this.name = "CreateStreamRecordError";
    this.errorKind = errorKind;
    this.retryAfterMs = options?.retryAfterMs;
    this.details = options?.details;
  }
}

function parseRetryAfterMs(response: Response, details: unknown): number | undefined {
  const header = response.headers.get("retry-after");
  if (header) {
    const seconds = Number.parseInt(header, 10);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  }
  if (details && typeof details === "object") {
    const hint = (details as { hint?: unknown }).hint;
    if (typeof hint === "string") {
      const match = hint.match(/(\d+)\s*(ms|s)/i);
      if (match) {
        const n = Number.parseInt(match[1]!, 10);
        if (Number.isFinite(n)) return match[2]!.toLowerCase() === "s" ? n * 1000 : n;
      }
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Registers a confirmed on-chain stream creation with the backend.
 *
 * Uses the backend session bearer token and an Idempotency-Key so the same
 * confirmed creation is registered exactly once across retries/reloads.
 */
export async function createStreamRecord(
  input: CreateStreamInput,
  options: { idempotencyKey: string; authToken: string; timeoutMs?: number; signal?: AbortSignal },
): Promise<CreateStreamResult> {
  const { baseUrl } = readEnv();
  const timeoutMs = options.timeoutMs ?? readFiniteEnvInt(import.meta.env.VITE_API_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
  const url = joinUrl(baseUrl, "/api/streams");
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) throw new DOMException("Aborted", "AbortError");
    options.signal.addEventListener("abort", onAbort, { once: true });
  }
  if (timeoutMs > 0 && Number.isFinite(timeoutMs)) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  try {
    let response: Response;
    try {
      const fetchPromise = fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${options.authToken}`,
          "Idempotency-Key": options.idempotencyKey,
        },
        body: JSON.stringify(input),
      });
      // Race against aborts so a fetch implementation that ignores the signal
      // cannot leave a registration hanging forever.
      response = await Promise.race([
        fetchPromise,
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        }),
      ]);
    } catch (error) {
      if (timedOut) {
        throw new CreateStreamRecordError(`Request to /api/streams timed out after ${timeoutMs}ms`, "timeout");
      }
      if (options.signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        throw new DOMException("Aborted", "AbortError");
      }
      throw new CreateStreamRecordError(
        error instanceof Error ? `Streams service request failed: ${error.message}` : "Streams service request failed",
        "network",
      );
    }

    const fencePin = response.headers.get(WRITE_FENCE_HEADER) ?? response.headers.get("X-Fluxora-Write-Fence");
    if (fencePin) {
      setWriteFencePin(fencePin);
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      if (response.ok) {
        throw new CreateStreamRecordError("Streams service returned a non-JSON payload", "shape", response.status);
      }
    }

    if (!response.ok) {
      const errObj = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
      const details = errObj && "details" in errObj ? (errObj as { details?: unknown }).details : undefined;
      const message =
        (errObj && typeof errObj.message === "string" && errObj.message) ||
        `Streams service responded with ${response.status} ${response.statusText}`.trim();

      if (response.status === 409) {
        const hint = isRecord(details) && typeof details.hint === "string" ? details.hint : "";
        const isMismatch = /different request payload|different payload/i.test(message);
        const isInFlight = /in-flight|already being processed/i.test(hint + " " + message);
        const kind = isMismatch ? "conflict_mismatch" : isInFlight ? "conflict_inflight" : "http";
        throw new CreateStreamRecordError(message, kind, 409, {
          retryAfterMs: parseRetryAfterMs(response, details),
          details,
        });
      }

      if (response.status === 503) {
        throw new CreateStreamRecordError(message, "idempotency_unavailable", 503, { details });
      }

      throw new CreateStreamRecordError(message, "http", response.status, { details });
    }

    if (!isRecord(payload) || !("data" in payload)) {
      throw new CreateStreamRecordError("Streams service returned an unexpected payload shape", "shape", response.status);
    }

    const rawData = (payload as { data: unknown }).data;
    // POST /api/streams returns the backend's API stream shape (sender,
    // recipient, status lowercase). Map it onto the canonical StreamRecord
    // while accepting records already in canonical form.
    const candidate = isRecord(rawData) && "sender" in rawData
      ? {
          ...rawData,
          recipientAddress: rawData.recipientAddress ?? rawData.recipient,
          treasuryAddress: rawData.treasuryAddress ?? rawData.sender,
          name: rawData.name ?? `Stream to ${String(rawData.recipient ?? "").slice(0, 8)}`,
          status:
            typeof rawData.status === "string" && /^[a-z]/.test(rawData.status)
              ? rawData.status.charAt(0).toUpperCase() + rawData.status.slice(1)
              : rawData.status,
          monthlyRate:
            rawData.monthlyRate ??
            (typeof rawData.ratePerSecond === "string"
              ? Number(multiplyAmountStrings(rawData.ratePerSecond, "86400", 2))
              : 0),
          depositAmountRaw:
            typeof rawData.depositAmount === "string" ? rawData.depositAmount : undefined,
          startDate:
            rawData.startDate ??
            (typeof rawData.startTime === "number"
              ? new Date(rawData.startTime * 1000).toISOString().split("T")[0]
              : undefined),
          endDate:
            rawData.endDate ??
            (typeof rawData.endTime === "number"
              ? new Date(rawData.endTime * 1000).toISOString().split("T")[0]
              : undefined),
        }
      : rawData;
    const stream = validateStreamEntry(candidate, "/api/streams");
    const meta = isRecord((payload as { meta?: unknown }).meta) ? ((payload as { meta: Record<string, unknown> }).meta) : null;
    const replayHeader = response.headers.get("Idempotency-Replayed");
    const idempotencyReplayed =
      replayHeader === "true" || (meta?.idempotencyReplayed === true);

    return { stream, idempotencyReplayed };
  } finally {
    if (timer) clearTimeout(timer);
    if (options.signal) options.signal.removeEventListener("abort", onAbort);
  }
}

/**
 * Fetch a single stream by its identifier. Returns `null` when the upstream
 * service reports the stream does not exist (HTTP 404). The identifier is
 * URL-encoded before being interpolated into the path.
 *
 * @param id - Stream identifier.
 * @param signalOrOptions - Optional AbortSignal or StreamsRequestOptions.
 */
export async function getStreamById(
  id: string,
  signalOrOptions?: AbortSignal | StreamsRequestOptions,
): Promise<StreamRecord | null> {
  if (typeof id !== "string" || id.length === 0) return null;
  if (isMockMode()) {
    return seededStreamRecords.find((record) => record.id === id) ?? null;
  }
  const options: StreamsRequestOptions =
    signalOrOptions instanceof AbortSignal
      ? { signal: signalOrOptions }
      : signalOrOptions ?? {};

  const path = `/streams/${encodeURIComponent(id)}`;
  try {
    const raw = await fetchJson<unknown>(path, undefined, options);
    return validateStreamEntry(raw, path);
  } catch (error) {
    if (error instanceof StreamsServiceError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * Fetch every stream addressed to a single Stellar recipient. The address is
 * validated and sanitized via {@link sanitizeStellarAddress} before any
 * request is issued, so an invalid address short-circuits to an empty array
 * instead of hitting the network.
 *
 * @param address - Stellar recipient address.
 * @param options - Timeout, cancellation signal, and retry configuration.
 */
export async function getRecipientStreams(
  address: string,
  options?: StreamsRequestOptions,
): Promise<StreamRecord[]> {
  const safe = sanitizeStellarAddress(address);
  if (safe === "") return [];
  if (isMockMode()) {
    return seededStreamRecords.filter(
      (record) => record.recipientAddress === safe,
    );
  }
  const path = `/recipients/${encodeURIComponent(safe)}/streams`;
  const raw = await fetchJson<unknown>(path, undefined, options);
  return validateStreamEntries(raw, path);
}

