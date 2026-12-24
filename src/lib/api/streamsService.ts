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
import {
  ACCEPT_VERSION_HEADER,
  inspectApiResponseHeaders,
  REQUESTED_API_VERSION,
} from "../apiVersion";
import { logger } from "../logger";
import {
  clearSession,
  createSession,
  getSessionAbortSignal,
  getSessionState,
  getSessionToken,
  SessionError,
} from "./session";
import { getOrFetchCachedStream } from "./streamCache";
import { multiplyAmountStrings } from "../amountPrecision";
import { parseErrorEnvelope, parseRetryAfterMs } from "./apiError";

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
  adaptBackendStreamDetail,
  adaptBackendStreamsPage,
  parseBackendEnvelope,
  type ParsedBackendEnvelope,
  type StreamsPage,
} from "./backendStream";

export type { StreamsPage };

const DEFAULT_BASE_URL = "http://localhost:3000";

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
 * Parameters accepted by {@link getStreamsPage}. Mirrors the backend list
 * endpoint: a keyset `cursor` (opaque, scope-bound to the requested tenant /
 * filters / sort), a `limit`, and the `status` / `sender` / `recipient`
 * filters. `includeTotal` asks the backend to return the total match count.
 */
export interface StreamsPageParams {
  limit?: number;
  /** Opaque cursor from a previous page's `nextCursor`; omit for page 1. */
  cursor?: string | null;
  /** Backend status value (lowercase, e.g. `"active"`). */
  status?: string;
  /** Treasury wallet that created the streams. */
  sender?: string;
  recipient?: string;
  includeTotal?: boolean;
}

/**
 * A single cursor-paged slice of the streams list. `hasMore` mirrors the
 * backend's `has_more`, `nextCursor` its `next_cursor` (`null` when the list
 * is exhausted), and `total` the optional `include_total` count.
 */
export interface StreamsPage {
  streams: StreamRecord[];
  hasMore: boolean;
  nextCursor: string | null;
  total?: number;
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

export interface StreamsServiceErrorMetadata {
  code?: string;
  requestId?: string;
  retryAfterMs?: number;
  details?: unknown;
}

/**
 * Error thrown by the streams service when an upstream request fails, times out,
 * or returns an unexpected payload. Carrying a discriminant makes it easier for
 * the hook layer to surface specific copy without inspecting message strings.
 */
export class StreamsServiceError extends Error {
  readonly kind: "network" | "http" | "shape" | "timeout" | "unavailable";
  readonly status?: number;
  /** Backend readiness phase when `kind` is `"unavailable"`. */
  readonly phase?: string;
  /**
   * For `kind: "shape"` failures, the individual schema violations that were
   * found, one entry per offending field. Retained on the error so a failure
   * is diagnosable at the boundary instead of surfacing later as a blank or
   * incorrect figure in a component.
   */
  readonly issues?: readonly string[];
  /** Backend machine-readable error code (e.g. `VALIDATION_ERROR`, `SERVICE_UNAVAILABLE`). */
  readonly code?: string;
  /** Backend correlation / request identifier for support tracing. */
  readonly requestId?: string;
  /** Parsed `Retry-After` delay in milliseconds when provided by the server. */
  readonly retryAfterMs?: number;
  /** Optional structured details from the backend error envelope. */
  readonly details?: unknown;

  constructor(
    message: string,
    kind: "network" | "http" | "shape" | "timeout" | "unavailable",
    status?: number,
    issues?: readonly string[],
    phase?: string,
    metadata?: StreamsServiceErrorMetadata,
  ) {
    super(message);
    this.name = "StreamsServiceError";
    this.kind = kind;
    this.status = status;
    this.issues = issues;
    this.phase = phase;
    this.code = metadata?.code;
    this.requestId = metadata?.requestId;
    this.retryAfterMs = metadata?.retryAfterMs;
    this.details = metadata?.details;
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
  retryAfterMs?: number,
  remainingTimeoutMs?: number,
): number {
  let delayMs: number;
  if (
    typeof retryAfterMs === "number" &&
    Number.isFinite(retryAfterMs) &&
    retryAfterMs >= 0
  ) {
    delayMs = Math.min(MAX_RETRY_DELAY_MS, Math.round(retryAfterMs));
  } else {
    const baseDelay = Math.min(
      clampNonNegative(initialDelayMs) * 2 ** attempt,
      MAX_RETRY_DELAY_MS,
    );
    const boundedJitterRatio = Math.min(clampNonNegative(jitterRatio), 1);
    const jitterMs =
      baseDelay * boundedJitterRatio * deterministicUnitHash(`${path}:${attempt}`);
    delayMs = Math.min(MAX_RETRY_DELAY_MS, Math.round(baseDelay + jitterMs));
  }

  if (
    typeof remainingTimeoutMs === "number" &&
    Number.isFinite(remainingTimeoutMs)
  ) {
    return Math.max(0, Math.min(delayMs, Math.floor(remainingTimeoutMs)));
  }

  return delayMs;
}

/** Options controlling retry and timeout behaviour of {@link fetchJson}. */
export type FetchJsonOptions = StreamsRequestOptions;

/**
 * Sleeps for `ms` milliseconds, but resolves immediately if the provided
 * `AbortSignal` fires first — in which case the returned promise rejects with
 * an `AbortError` so callers can stop the retry loop without leaking timers.
 */
function sleepWithAbort(
  ms: number,
  signal?: AbortSignal,
  secondarySignal?: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted || secondarySignal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      secondarySignal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      secondarySignal?.removeEventListener("abort", onAbort);
      reject(new DOMException("Aborted", "AbortError"));
    }

    signal?.addEventListener("abort", onAbort, { once: true });
    secondarySignal?.addEventListener("abort", onAbort, { once: true });
  });
}

function waitWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function mergeRequestHeaders(
  input: HeadersInit | undefined,
  token: string | null,
): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (input) {
    if (typeof Headers !== "undefined" && input instanceof Headers) {
      input.forEach((value, key) => {
        headers[key] = value;
      });
    } else if (Array.isArray(input)) {
      for (const [key, value] of input) {
        headers[key] = value;
      }
    } else {
      Object.assign(headers, input as Record<string, string>);
    }
  }
  if (token) {
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === "authorization") {
        delete headers[key];
      }
    }
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Fetches `path` relative to the configured API base URL and returns the
 * unwrapped `data` field from the JSON envelope.
 *
 * Retries up to `maxRetries` times on `kind: "network"` errors using
 * exponential backoff (capped at 8 seconds). HTTP, shape, and timeout errors
 * are propagated immediately without retrying because they are not transient.
 *
 * @param path - API path, e.g. `/api/streams`.
 * @param init - Optional `RequestInit` merged into every fetch call.
 * @param options - Retry, timeout, and abort configuration.
 *
 * @throws {StreamsServiceError} On network failure after all retries, timeout,
 *   or HTTP / shape errors.
 * @throws {DOMException} With `name === "AbortError"` if caller aborts.
 */
export async function fetchJson<T>(
async function fetchWithPolicy(
  path: string,
  init?: RequestInit,
  options: FetchJsonOptions = {},
): Promise<Response> {
async function fetchJsonWithMetadata<T>(
  path: string,
  init?: RequestInit,
  options: FetchJsonOptions = {},
  allowNotModified = false,
): Promise<FetchJsonMetadata<T>> {
async function fetchRawJson(
  path: string,
  init?: RequestInit,
  options: FetchJsonOptions = {},
): Promise<unknown> {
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
  const startedAt = Date.now();

  let attempt = 0;
  let sessionRetryUsed = false;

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

      const sessionToken = getSessionToken();
      const sessionSignal = getSessionAbortSignal();
      const attemptController = new AbortController();
      const onBaseAbort = () => attemptController.abort();
      const onSessionAbort = () => attemptController.abort();

      if (effectiveSignal.aborted) {
        attemptController.abort();
      } else {
        effectiveSignal.addEventListener("abort", onBaseAbort, { once: true });
      }
      if (sessionSignal.aborted) {
        attemptController.abort();
      } else {
        sessionSignal.addEventListener("abort", onSessionAbort, { once: true });
      }

      const cleanupAttempt = () => {
        effectiveSignal.removeEventListener("abort", onBaseAbort);
        sessionSignal.removeEventListener("abort", onSessionAbort);
      };

      let response: Response;
      try {
        response = await waitWithAbort(
          fetch(url, {
            ...init,
            signal: attemptController.signal,
            headers: mergeRequestHeaders(init?.headers, sessionToken),
          }),
          attemptController.signal,
        );
        const writeFence = getActiveWriteFencePin();
        response = await fetch(url, {
          ...init,
          signal: effectiveSignal,
          headers: {
            Accept: "application/json",
            [ACCEPT_VERSION_HEADER]: REQUESTED_API_VERSION,
            ...(init?.headers ?? {}),
          },
        });
        // Negotiation / deprecation diagnostics; never throws.
        inspectApiResponseHeaders(path, response);
      } catch (error) {
        cleanupAttempt();
        // If timed out, throw timeout error immediately (not retried)
        if (timedOut) {
          throw new StreamsServiceError(
            `Request to ${path} timed out after ${timeoutMs}ms`,
            "timeout",
          );
        }

        // Caller or session lifecycle aborts must propagate immediately.
        if (
          callerSignal?.aborted ||
          sessionSignal.aborted ||
          ((error instanceof DOMException || error instanceof Error) &&
            error.name === "AbortError")
        ) {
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

        await sleepWithAbort(delayMs, effectiveSignal, sessionSignal);
        continue;
      }
      cleanupAttempt();

      if (sessionSignal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      if (!response.ok) {
        if (response.status === 401) {
          const current = getSessionState();
          const address = current.address;
          if (!sessionRetryUsed && address) {
            sessionRetryUsed = true;
            clearSession();
            try {
              await createSession({
                address,
                role: current.requestedRole,
              });
            } catch (sessionError) {
              if (
                (sessionError instanceof DOMException ||
                  sessionError instanceof Error) &&
                sessionError.name === "AbortError"
              ) {
                throw new DOMException("Aborted", "AbortError");
              }
              if (sessionError instanceof SessionError) {
                throw new StreamsServiceError(
                  sessionError.message,
                  "http",
                  sessionError.status,
                );
              }
              throw new StreamsServiceError(
                sessionError instanceof Error
                  ? sessionError.message
                  : "Failed to re-establish backend session",
                "http",
                401,
              );
            }
            continue;
          }
          clearSession();
        }

      if (!response.ok && !(allowNotModified && response.status === 304)) {
        const rawBody = await response.text().catch(() => "");
        let parsedBody: unknown = null;
        if (rawBody) {
          try {
            parsedBody = JSON.parse(rawBody);
          } catch {
            parsedBody = null;
          }
        }
        const body =
          parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
            ? (parsedBody as Record<string, unknown>)
            : null;
        const unavailableStatus = body?.status;
        const unavailablePhase = body?.phase;
        if (
          response.status === 503 &&
          unavailableStatus === "unavailable" &&
          typeof unavailablePhase === "string" &&
          unavailablePhase.trim().length > 0
        ) {
          const message =
            typeof body?.message === "string" && body.message.trim().length > 0
              ? body.message
              : "Service unavailable";
          throw new StreamsServiceError(
            message,
            "unavailable",
            503,
            undefined,
            unavailablePhase.trim(),
          );
        }
        // HTTP errors (4xx / 5xx) are not transient — propagate immediately.
        throw new StreamsServiceError(
          `Streams service responded with ${response.status} ${response.statusText}`.trim(),
        const retryAfterMs = parseRetryAfterMs(
          response.headers?.get?.("retry-after") ??
            response.headers?.get?.("Retry-After"),
        );
        const envelope = await parseErrorEnvelope(response);
        const fallbackMessage =
          `Streams service responded with ${response.status} ${response.statusText}`.trim();
        const message = envelope.message ?? fallbackMessage;

        const httpError = new StreamsServiceError(
          message,
          "http",
          response.status,
          undefined,
          {
            code: envelope.code,
            requestId: envelope.requestId,
            retryAfterMs,
            details: envelope.details,
          },
        );

        logger.error("[streamsService] HTTP error response", {
          path,
          status: response.status,
          code: envelope.code,
          requestId: envelope.requestId,
          retryAfterMs,
        });

        const isRetryableHttpStatus =
          response.status === 429 || response.status === 503;
        const hasFiniteTimeout = timeoutMs > 0 && Number.isFinite(timeoutMs);
        const remainingBudgetMs = hasFiniteTimeout
          ? timeoutMs - (Date.now() - startedAt)
          : Infinity;
        const withinBudget =
          retryAfterMs !== undefined &&
          retryAfterMs <= MAX_RETRY_DELAY_MS &&
          retryAfterMs < remainingBudgetMs;

        if (isRetryableHttpStatus && withinBudget && attempt < maxRetries) {
          const delayMs = getRetryDelayMs(
            path,
            attempt,
            initialDelayMs,
            jitterRatio,
            retryAfterMs,
            hasFiniteTimeout ? remainingBudgetMs : undefined,
          );
          attempt++;

          if (import.meta.env.DEV) {
            logger.warn(
              `[streamsService] HTTP ${response.status} on attempt ${attempt}/${maxRetries + 1}. Retrying in ${delayMs}ms…`,
              { code: envelope.code, requestId: envelope.requestId, retryAfterMs },
            );
          }

          await sleepWithAbort(delayMs, effectiveSignal);
          continue;
        }

        // Non-retryable HTTP error (or Retry-After exceeds remaining budget / max retries).
        throw httpError;
      }

      if (response.status === 304) {
        return { data: undefined as T, status: response.status, headers: response.headers };
      }

      let payload: unknown;
      try {
        payload = await waitWithAbort(response.json(), sessionSignal);
      } catch (error) {
        if (
          sessionSignal.aborted ||
          ((error instanceof DOMException || error instanceof Error) &&
            error.name === "AbortError")
        ) {
          throw new DOMException("Aborted", "AbortError");
        }
      try {
        return await response.json();
      } catch {
        // Shape errors are not transient — propagate immediately.
        throw new StreamsServiceError(
          "Streams service returned a non-JSON payload",
          "shape",
        );
      }

      if (sessionSignal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      if (!payload || typeof payload !== "object" || !("data" in payload)) {
        throw new StreamsServiceError(
          "Streams service returned an unexpected payload shape",
          "shape",
        );
      }

      return (payload as { data: T }).data;
      return response;
      return {
        data: (payload as { data: T }).data,
        status: response.status,
        headers: response.headers,
      };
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


async function fetchJson<T>(
  path: string,
  init?: RequestInit,
  options: FetchJsonOptions = {},
): Promise<T> {
  const response = await fetchWithPolicy(path, init, options);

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
  const payload = await fetchRawJson(path, init, options);

  if (!payload || typeof payload !== "object" || !("data" in payload)) {
    throw new StreamsServiceError(
      "Streams service returned an unexpected payload shape",
      "shape",
    );
  }

  return (payload as { data: T }).data;
}

  const response = await fetchJsonWithMetadata<T>(path, init, options);
  return response.data;
}
async function fetchBackendEnvelope(
  path: string,
  init?: RequestInit,
  options: FetchJsonOptions = {},
): Promise<ParsedBackendEnvelope<unknown>> {
  const payload = await fetchRawJson(path, init, options);
  const parsed = parseBackendEnvelope(payload);
  if (!parsed.ok) {
    throw shapeError(
      path,
      `${parsed.issues.length} invalid envelope field(s)`,
      parsed.issues,
    );
  }
  return parsed.value;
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
      labelKey: "treasury.metrics.activeStreams.label",
      value: String(active.length),
      desc: "streams currently accruing",
      descKey: "treasury.metrics.activeStreams.desc",
    },
    {
      icon: metricIcon(IconTotal, "total streaming"),
      label: "Total Streaming",
      labelKey: "treasury.metrics.totalStreaming.label",
      value: formatUsdc(totalStreaming),
      desc: "combined deposit in active streams",
      descKey: "treasury.metrics.totalStreaming.desc",
    },
    {
      icon: metricIcon(IconWithdrawable, "withdrawable"),
      label: "Withdrawable",
      labelKey: "treasury.metrics.withdrawable.label",
      value: formatUsdc(withdrawable),
      desc: "available for recipients to withdraw",
      descKey: "treasury.metrics.withdrawable.desc",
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

/**
 * Validates a cursor-paged list envelope (`{ streams, has_more, next_cursor,
 * total? }`) returned by the backend list endpoint. The stream rows reuse the
 * same schema as {@link validateStreamEntries}; the pagination fields are read
 * tolerantly so a backend that omits `has_more` still yields a usable page.
 */
function validateStreamsPage(raw: unknown, path: string): StreamsPage {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw shapeError(path, "expected a page object", [
      `expected a page object, received ${describeValue(raw)}`,
    ]);
  }

  const source = raw as Record<string, unknown>;
  const streams = validateStreamEntries(source.streams, path);
  const nextCursor =
    typeof source.next_cursor === "string" && source.next_cursor.length > 0
      ? source.next_cursor
      : null;
  const hasMore =
    typeof source.has_more === "boolean" ? source.has_more : nextCursor !== null;
  const total =
    typeof source.total === "number" && Number.isFinite(source.total)
      ? source.total
      : undefined;

  return { streams, hasMore, nextCursor, total };
}

/**
 * Serves a deterministic page from the seeded records in mock mode. The cursor
 * is the numeric offset of the next row, so repeated reads stay stable without
 * a backend.
 */
function mockStreamsPage(params: StreamsPageParams): StreamsPage {
  const filtered = seededStreamRecords.filter((record) => {
    if (params.status && record.status.toLowerCase() !== params.status.toLowerCase()) {
      return false;
    }
    if (params.sender && record.treasuryAddress !== params.sender) return false;
    if (params.recipient && record.recipientAddress !== params.recipient) {
      return false;
    }
    return true;
  });

  const limit =
    params.limit !== undefined && params.limit > 0
      ? params.limit
      : filtered.length || 1;
  const parsedStart = params.cursor ? Number.parseInt(params.cursor, 10) : 0;
  const start = Number.isFinite(parsedStart) && parsedStart > 0 ? parsedStart : 0;
  const streams = filtered.slice(start, start + limit);
  const nextIndex = start + streams.length;
  const hasMore = nextIndex < filtered.length;

  return {
    streams,
    hasMore,
    nextCursor: hasMore ? String(nextIndex) : null,
    total: params.includeTotal ? filtered.length : undefined,
  };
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
 * Fetch a single page of streams from `GET /api/streams`, preserving cursor
 * pagination fields (`hasMore`, `nextCursor`, `total`) and `meta.requestId`.
 *
 * @param filters - Optional status, recipient, or treasury filters.
 * @param options - Timeout, cancellation signal, and retry configuration.
 */
export async function getStreamsPage(
  filters?: StreamsFilters,
  options?: StreamsRequestOptions,
): Promise<StreamsPage> {
  if (isMockMode()) {
    const streams = applyStreamFilters(seededStreamRecords, filters);
    return {
      streams,
      hasMore: false,
      nextCursor: null,
      total: streams.length,
    };
  }
  const path = `/api/streams${buildStreamsQuery(filters)}`;
  const envelope = await fetchBackendEnvelope(path, undefined, options);
  const adapted = adaptBackendStreamsPage(envelope.data, envelope.meta);
  if (!adapted.ok) {
    throw shapeError(
      path,
      `${adapted.issues.length} invalid stream page field(s)`,
      adapted.issues,
    );
  }
  return adapted.page;
}

/**
 * Fetch the full set of streams visible to the current treasury, optionally
 * filtered by status, recipient, or treasury address. Filter values are
 * URL-encoded before they reach the wire so untrusted strings cannot inject
 * additional query parameters.
 *
 * In live mode, returns the `streams` array from the first page of
 * {@link getStreamsPage} so existing callers keep working.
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
  const page = await getStreamsPage(filters, options);
  return page.streams;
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
 * Fetch a single cursor-paged slice of the streams list. This is the paginated
 * counterpart of {@link getStreams}: it forwards `limit`, `cursor`, `status`,
 * `sender` and `recipient` to the backend list endpoint and reads the
 * `has_more` / `next_cursor` / `total` envelope.
 *
 * Cursors are scope-bound: a cursor issued for one set of filters is rejected
 * by the backend (HTTP 400) if reused with different filters. Callers must
 * reset to page 1 (omit `cursor`) whenever the filters change.
 *
 * @param params - Page size, cursor, and filter values.
 * @param options - Timeout, cancellation signal, and retry configuration.
 */
export async function getStreamsPage(
  params: StreamsPageParams = {},
  options?: StreamsRequestOptions,
): Promise<StreamsPage> {
  if (isMockMode()) {
    return mockStreamsPage(params);
  }

  const search = new URLSearchParams();
  if (params.limit !== undefined && Number.isFinite(params.limit)) {
    search.set("limit", String(params.limit));
  }
  if (params.cursor) search.set("cursor", params.cursor);
  if (params.status) search.set("status", params.status);
  if (params.sender) search.set("sender", params.sender);
  if (params.recipient) search.set("recipient", params.recipient);
  if (params.includeTotal) search.set("include_total", "true");

  const query = search.toString();
  const path = `/api/streams${query ? `?${query}` : ""}`;
  const raw = await fetchJson<unknown>(path, undefined, options);
  return validateStreamsPage(raw, path);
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

  const path = `/api/streams/${encodeURIComponent(id)}`;
  try {
    return await getOrFetchCachedStream<StreamRecord | null>(
      readEnv().baseUrl,
      id,
      options.signal,
      async (cached, signal) => {
        const conditionalHeaders = cached?.etag
          ? { "If-None-Match": cached.etag }
          : undefined;
        let response = await fetchJsonWithMetadata<unknown>(
          path,
          conditionalHeaders ? { headers: conditionalHeaders } : undefined,
          { ...options, signal },
          true,
        );

        if (response.status === 304) {
          if (cached) {
            return {
              notModified: true,
              etag: response.headers.get("ETag") ?? undefined,
              cacheControl: response.headers.get("Cache-Control") ?? undefined,
            };
          }

          response = await fetchJsonWithMetadata<unknown>(
            path,
            undefined,
            { ...options, signal },
          );
        }

        return {
          record: validateStreamEntry(response.data, path),
          etag: response.headers.get("ETag"),
          cacheControl: response.headers.get("Cache-Control"),
        };
      },
    );
  } catch (error) {
    if (error instanceof StreamsServiceError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export interface StreamJsonLd {
  "@context": "https://fluxora.dev/ns/v1";
  "@type": "PaymentStream";
  "@id": string;
  identifier: string;
  sender: string;
  recipient: string;
  depositAmount: string;
  streamedAmount: string;
  remainingAmount: string;
  ratePerSecond: string;
  startTime: number;
  endTime: number;
  status: string;
  contractId: string;
  transactionHash: string;
}

function toMockStreamJsonLd(record: StreamRecord): StreamJsonLd {
  const toUnixSeconds = (date: string) => {
    const parsed = Date.parse(`${date}T00:00:00Z`);
    return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : 0;
  };

  return {
    "@context": "https://fluxora.dev/ns/v1",
    "@type": "PaymentStream",
    "@id": `https://fluxora.dev/streams/${record.id}`,
    identifier: record.id,
    sender: record.treasuryAddress,
    recipient: record.recipientAddress,
    depositAmount: String(record.depositAmount),
    streamedAmount: String(record.streamedAmount),
    remainingAmount: String(record.remainingAmount),
    ratePerSecond: String(record.monthlyRate / (30 * 24 * 60 * 60)),
    startTime: toUnixSeconds(record.startDate),
    endTime: toUnixSeconds(record.endDate),
    status: record.status,
    contractId: record.onChainStreamId ?? "",
    transactionHash: "",
  };
}

/**
 * Download a stream's JSON-LD document. The endpoint returns raw JSON-LD (no
 * data envelope), so this bypasses {@link fetchJson} while reusing the same
 * timeout, abort and retry policy. Returns `null` on HTTP 404.
 */
export async function getStreamJsonLd(
  id: string,
  options: StreamsRequestOptions = {},
): Promise<StreamJsonLd | null> {
  if (typeof id !== "string" || id.length === 0) return null;
  if (isMockMode()) {
    const record = seededStreamRecords.find((entry) => entry.id === id);
    return record ? toMockStreamJsonLd(record) : null;
  }

  const path = `/streams/${encodeURIComponent(id)}/export.jsonld`;
  try {
    const response = await fetchWithPolicy(
      path,
      { headers: { Accept: "application/ld+json" } },
      options,
    );
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("ld+json")) {
      throw shapeError(path, "expected an application/ld+json payload", [
        `unexpected content-type: ${contentType || "(missing)"}`,
      ]);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new StreamsServiceError(
        "Streams service returned a non-JSON payload",
        "shape",
      );
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new StreamsServiceError(
        "Streams service returned an unexpected payload shape",
        "shape",
      );
    }

    return payload as StreamJsonLd;
    const envelope = await fetchBackendEnvelope(path, undefined, options);
    const adapted = adaptBackendStreamDetail(envelope.data);
    if (!adapted.ok) {
      throw shapeError(
        path,
        `${adapted.issues.length} invalid stream field(s)`,
        adapted.issues,
      );
    }
    return adapted.record;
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

export interface RateLimitQuota {
  limit?: number;
  remaining?: number;
  resetAt?: string;
  retryAfterSeconds?: number;
}

/**
 * Optional best-effort fetch of caller quota from `GET /api/rate-limits`.
 * Returns `null` in mock mode or on any error so quota hints never mask the
 * primary error state.
 */
export async function getRateLimits(
  options?: StreamsRequestOptions,
): Promise<RateLimitQuota | null> {
  if (isMockMode()) return null;
  try {
    const raw = await fetchJson<unknown>("/api/rate-limits", undefined, {
      ...options,
      maxRetries: 0,
    });
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    return {
      limit: typeof record.limit === "number" ? record.limit : undefined,
      remaining:
        typeof record.remaining === "number" ? record.remaining : undefined,
      resetAt: typeof record.resetAt === "string" ? record.resetAt : undefined,
      retryAfterSeconds:
        typeof record.retryAfterSeconds === "number"
          ? record.retryAfterSeconds
          : undefined,
    };
  } catch {
    return null;
  }
}

