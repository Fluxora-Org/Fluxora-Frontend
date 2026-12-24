import type { TranslationKey } from "../../i18n";

/**
 * Maximum number of bytes read from an error response body before parsing.
 * Bounds memory usage and prevents pathological payloads from stalling the UI.
 */
export const MAX_ERROR_BODY_BYTES = 16_384;

/**
 * Maximum length of a server-provided error message retained on client errors.
 */
export const MAX_SERVER_MESSAGE_LENGTH = 200;

/**
 * Known backend error codes emitted by Fluxora-Backend (`src/errors.ts` and
 * `src/middleware/errorHandler.ts`).
 */
export const KNOWN_API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "CONFLICT",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const;

export type KnownApiErrorCode = (typeof KNOWN_API_ERROR_CODES)[number];

const KNOWN_CODE_TO_I18N_KEY: Record<KnownApiErrorCode, TranslationKey> = {
  VALIDATION_ERROR: "api.error.VALIDATION_ERROR",
  NOT_FOUND: "api.error.NOT_FOUND",
  UNAUTHORIZED: "api.error.UNAUTHORIZED",
  FORBIDDEN: "api.error.FORBIDDEN",
  CONFLICT: "api.error.CONFLICT",
  RATE_LIMITED: "api.error.RATE_LIMITED",
  SERVICE_UNAVAILABLE: "api.error.SERVICE_UNAVAILABLE",
  INTERNAL_ERROR: "api.error.INTERNAL_ERROR",
};

export interface ParsedApiErrorEnvelope {
  code?: string;
  message?: string;
  details?: unknown;
  requestId?: string;
}

/**
 * Returns true if the response looks like HTML rather than JSON or plain text.
 * Used to ensure raw HTML error pages (e.g. from a proxy or CDN) are never
 * echoed into user-facing error messages.
 */
export function isHtmlPayload(contentType: string | null, body: string): boolean {
  if (contentType && /text\/html|application\/xhtml\+xml/i.test(contentType)) {
    return true;
  }
  const trimmed = body.trimStart();
  return (
    trimmed.startsWith("<!") ||
    trimmed.startsWith("<html") ||
    trimmed.startsWith("<HTML") ||
    /^<[a-z][\s\S]*>/i.test(trimmed)
  );
}

/**
 * Sanitizes and truncates an untrusted server message into safe single-line text.
 */
export function sanitizeServerMessage(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed) return undefined;
  if (isHtmlPayload(null, collapsed)) return undefined;
  if (collapsed.length > MAX_SERVER_MESSAGE_LENGTH) {
    return `${collapsed.slice(0, MAX_SERVER_MESSAGE_LENGTH).trimEnd()}…`;
  }
  return collapsed;
}

/**
 * Sanitizes a backend request ID so only safe printable token characters are
 * surfaced to the user or logged.
 */
function sanitizeRequestId(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  if (!/^[A-Za-z0-9._:-]+$/.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * Parses an HTTP `Retry-After` header value into milliseconds.
 *
 * Supports both RFC 9110 formats:
 * - delta-seconds (e.g. `"30"`, `"0"`)
 * - HTTP-date (e.g. `"Wed, 21 Oct 2015 07:28:00 GMT"`)
 *
 * Returns `undefined` when the header is missing, empty, or unparseable.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now(),
): number | undefined {
  if (typeof headerValue !== "string") return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) return undefined;
    return Math.round(seconds * 1000);
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isNaN(parsedDate)) return undefined;
  return Math.max(0, parsedDate - nowMs);
}

/**
 * Defensively reads and parses a backend error response envelope:
 * `{ success: false, error: { code, message, details?, requestId? } }`.
 *
 * - Bounds the number of bytes read to {@link MAX_ERROR_BODY_BYTES}.
 * - Refuses to echo HTML payloads.
 * - Falls back to the `x-request-id` response header when `error.requestId`
 *   is absent.
 * - Never throws on malformed JSON or unreadable bodies.
 */
export async function parseErrorEnvelope(
  response: Pick<Response, "headers" | "text">,
): Promise<ParsedApiErrorEnvelope> {
  const headerRequestId = sanitizeRequestId(
    response.headers?.get?.("x-request-id") ??
      response.headers?.get?.("X-Request-Id"),
  );

  const contentType = response.headers?.get?.("content-type") ?? null;
  if (contentType && isHtmlPayload(contentType, "")) {
    return headerRequestId ? { requestId: headerRequestId } : {};
  }

  let rawText = "";
  try {
    if (typeof response.text === "function") {
      rawText = await response.text();
    }
  } catch {
    return headerRequestId ? { requestId: headerRequestId } : {};
  }

  if (!rawText) {
    return headerRequestId ? { requestId: headerRequestId } : {};
  }

  const bounded =
    rawText.length > MAX_ERROR_BODY_BYTES
      ? rawText.slice(0, MAX_ERROR_BODY_BYTES)
      : rawText;

  if (isHtmlPayload(contentType, bounded)) {
    return headerRequestId ? { requestId: headerRequestId } : {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bounded);
  } catch {
    return headerRequestId ? { requestId: headerRequestId } : {};
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return headerRequestId ? { requestId: headerRequestId } : {};
  }

  const root = parsed as Record<string, unknown>;
  const errorObj =
    root.error && typeof root.error === "object" && !Array.isArray(root.error)
      ? (root.error as Record<string, unknown>)
      : null;

  if (
    root.success !== false ||
    !errorObj ||
    typeof errorObj.code !== "string" ||
    errorObj.code.trim().length === 0 ||
    typeof errorObj.message !== "string"
  ) {
    return headerRequestId ? { requestId: headerRequestId } : {};
  }

  const code =
    typeof errorObj.code === "string" && errorObj.code.trim().length > 0
      ? errorObj.code.trim()
      : undefined;
  const message = sanitizeServerMessage(errorObj.message);
  const requestId = sanitizeRequestId(errorObj.requestId) ?? headerRequestId;
  const details = "details" in errorObj ? errorObj.details : undefined;

  return {
    ...(code !== undefined ? { code } : {}),
    ...(message !== undefined ? { message } : {}),
    ...(details !== undefined ? { details } : {}),
    ...(requestId !== undefined ? { requestId } : {}),
  };
}

/**
 * Resolves a backend error code to its i18n translation key, or `undefined`
 * if the code is unknown.
 */
export function getApiErrorTranslationKey(
  code?: string,
): TranslationKey | undefined {
  if (!code) return undefined;
  if (code in KNOWN_CODE_TO_I18N_KEY) {
    return KNOWN_CODE_TO_I18N_KEY[code as KnownApiErrorCode];
  }
  return undefined;
}

/**
 * Produces a safe, user-facing message for an API error.
 *
 * Known backend codes always prefer the localized i18n copy so server internals
 * cannot leak through. Unknown codes fall back to the localized generic message.
 */
export function formatApiErrorMessage(
  error: { code?: string; message?: string } | null | undefined,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): string {
  const key = getApiErrorTranslationKey(error?.code);
  if (key) {
    return t(key);
  }
  return t("api.error.unknown");
}
