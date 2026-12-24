import {
  ACCEPT_VERSION_HEADER,
  inspectApiResponseHeaders,
  REQUESTED_API_VERSION,
} from "../apiVersion";

export type NewsletterResult =
  | "success"
  | "already-subscribed"
  | "rate-limited";

export interface NewsletterRequestOptions {
  /**
   * Request timeout in milliseconds. Defaults to `VITE_API_TIMEOUT_MS` env var
   * or 10,000ms. Pass `0` or `Infinity` to disable timeout.
   */
  timeoutMs?: number;
  /**
   * Optional external `AbortSignal`. When aborted by caller, an `AbortError`
   * is thrown and the in-flight request is cancelled immediately.
   */
  signal?: AbortSignal;
}

const NEWSLETTER_ROUTE = "/newsletter/subscribe";
const DEFAULT_TIMEOUT_MS = 10_000;

export interface NewsletterServiceErrorMetadata {
  code?: string;
  requestId?: string;
  retryAfterMs?: number;
  details?: unknown;
}

export class NewsletterServiceError extends Error {
  readonly kind: "network" | "http" | "timeout";
  readonly status?: number;
  readonly code?: string;
  readonly requestId?: string;
  readonly retryAfterMs?: number;
  readonly details?: unknown;

  constructor(
    message: string,
    kind: "network" | "http" | "timeout",
    status?: number,
    metadata?: NewsletterServiceErrorMetadata,
  ) {
    super(message);
    this.name = "NewsletterServiceError";
    this.kind = kind;
    this.status = status;
    this.code = metadata?.code;
    this.requestId = metadata?.requestId;
    this.retryAfterMs = metadata?.retryAfterMs;
    this.details = metadata?.details;
  }
}

export class NewsletterTimeoutError extends NewsletterServiceError {
  constructor(timeoutMs: number) {
    super(
      `Newsletter request timed out after ${timeoutMs}ms`,
      "timeout",
    );
    this.name = "NewsletterTimeoutError";
  }
}

function readFiniteEnvInt(
  raw: string | undefined,
  fallback: number,
): number {
  if (typeof raw !== "string" || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getNewsletterEndpoint(): string {
  const rawBaseUrl = import.meta.env.VITE_API_URL?.trim() ?? "";
  const baseUrl = rawBaseUrl.endsWith("/")
    ? rawBaseUrl.slice(0, -1)
    : rawBaseUrl;
  return `${baseUrl}${NEWSLETTER_ROUTE}`;
}

export async function subscribeNewsletter(
  email: string,
  options: NewsletterRequestOptions = {},
): Promise<NewsletterResult> {
  const defaultTimeoutMs = readFiniteEnvInt(
    import.meta.env.VITE_API_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS,
  );
  const timeoutMs =
    options.timeoutMs !== undefined ? options.timeoutMs : defaultTimeoutMs;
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
      response = await fetch(getNewsletterEndpoint(), {
        method: "POST",
        signal: timeoutController.signal,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [ACCEPT_VERSION_HEADER]: REQUESTED_API_VERSION,
        },
        body: JSON.stringify({ email }),
      });
      // Negotiation / deprecation diagnostics; never throws.
      inspectApiResponseHeaders(NEWSLETTER_ROUTE, response);
    } catch (error) {
      if (timedOut) {
        throw new NewsletterTimeoutError(timeoutMs);
      }
      if (
        callerSignal?.aborted ||
        (error instanceof DOMException &&
          error.name === "AbortError" &&
          !timedOut)
      ) {
        throw new DOMException("Aborted", "AbortError");
      }
      throw error;
    }

    if (response.status === 409) return "already-subscribed";
    if (response.status === 429) return "rate-limited";
    if (!response.ok) {
      const retryAfterMs = parseRetryAfterMs(
        response.headers?.get?.("retry-after") ??
          response.headers?.get?.("Retry-After"),
      );
      const envelope = await parseErrorEnvelope(response);
      logger.error("[newsletterService] HTTP error response", {
        status: response.status,
        code: envelope.code,
        requestId: envelope.requestId,
        retryAfterMs,
      });
      throw new NewsletterServiceError(
        envelope.message ?? `Newsletter signup failed with status ${response.status}`,
        "http",
        response.status,
        {
          code: envelope.code,
          requestId: envelope.requestId,
          retryAfterMs,
          details: envelope.details,
        },
      );
    }

    return "success";
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
    if (callerSignal) {
      callerSignal.removeEventListener("abort", onCallerAbort);
    }
  }
}
