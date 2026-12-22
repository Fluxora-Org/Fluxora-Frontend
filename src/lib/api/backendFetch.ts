const DEFAULT_BASE_URL = "http://localhost:8787";
const DEFAULT_TIMEOUT_MS = 10_000;

export type BackendErrorKind = "network" | "http" | "shape" | "timeout";

export class BackendFetchError extends Error {
  readonly kind: BackendErrorKind;
  readonly status?: number;
  readonly code?: string;

  constructor(
    message: string,
    kind: BackendErrorKind,
    status?: number,
    code?: string,
  ) {
    super(message);
    this.name = "BackendFetchError";
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

export interface BackendFetchOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export function getBackendBaseUrl(): string {
  const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
  const rawBase =
    typeof env.VITE_API_URL === "string" ? env.VITE_API_URL.trim() : "";
  return rawBase.length > 0 ? rawBase : DEFAULT_BASE_URL;
}

export function joinBackendUrl(baseUrl: string, path: string): string {
  const trimmedBase = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const trimmedPath = path.startsWith("/") ? path : `/${path}`;
  return `${trimmedBase}${trimmedPath}`;
}

/**
 * Extracts a safe, human-readable message and optional error code from a
 * backend error envelope (`{ error: { message, code } }`, `{ error: "..." }`,
 * or `{ message: "..." }`).
 */
export function parseErrorEnvelope(
  payload: unknown,
  fallbackMessage: string,
): { message: string; code?: string } {
  if (!payload || typeof payload !== "object") {
    return { message: fallbackMessage };
  }

  const record = payload as Record<string, unknown>;

  if (typeof record.error === "string" && record.error.trim().length > 0) {
    return {
      message: record.error.trim(),
      code: typeof record.code === "string" ? record.code : undefined,
    };
  }

  if (record.error && typeof record.error === "object") {
    const errObj = record.error as Record<string, unknown>;
    const msg =
      typeof errObj.message === "string" && errObj.message.trim().length > 0
        ? errObj.message.trim()
        : fallbackMessage;
    const code = typeof errObj.code === "string" ? errObj.code : undefined;
    return { message: msg, code };
  }

  if (typeof record.message === "string" && record.message.trim().length > 0) {
    return {
      message: record.message.trim(),
      code: typeof record.code === "string" ? record.code : undefined,
    };
  }

  return { message: fallbackMessage };
}

/**
 * Shared JSON fetch core for backend API routes. Handles base URL resolution,
 * timeout/abort signals, HTTP error-envelope parsing, and JSON decoding.
 */
export async function backendFetchJson<T>(
  path: string,
  init?: RequestInit,
  options: BackendFetchOptions = {},
): Promise<T> {
  const baseUrl = getBackendBaseUrl();
  const url = joinBackendUrl(baseUrl, path);
  const timeoutMs =
    options.timeoutMs !== undefined ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const callerSignal = options.signal;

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

  try {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: timeoutController.signal,
        headers: {
          Accept: "application/json",
          ...(init?.headers ?? {}),
        },
      });
    } catch (error) {
      if (timedOut) {
        throw new BackendFetchError(
          `Request to ${path} timed out after ${timeoutMs}ms`,
          "timeout",
        );
      }
      if (
        callerSignal?.aborted ||
        (error instanceof DOMException &&
          error.name === "AbortError" &&
          !timedOut)
      ) {
        throw new DOMException("Aborted", "AbortError");
      }
      const message =
        error instanceof Error
          ? `Request failed: ${error.message}`
          : "Request failed";
      throw new BackendFetchError(message, "network");
    }

    if (!response.ok) {
      const fallback = `Backend responded with ${response.status} ${response.statusText}`.trim();
      let errorPayload: unknown;
      try {
        errorPayload = await response.json();
      } catch {
        errorPayload = undefined;
      }
      const { message, code } = parseErrorEnvelope(errorPayload, fallback);
      throw new BackendFetchError(message, "http", response.status, code);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new BackendFetchError(
        "Backend returned a non-JSON payload",
        "shape",
      );
    }

    if (
      payload &&
      typeof payload === "object" &&
      "data" in payload &&
      (payload as Record<string, unknown>).data !== undefined
    ) {
      return (payload as { data: T }).data;
    }

    return payload as T;
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
    if (callerSignal) {
      callerSignal.removeEventListener("abort", onCallerAbort);
    }
  }
}
