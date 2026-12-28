/**
 * Frontend/backend compatibility contract.
 *
 * The current frontend consumes the v1 API contract. Patch and minor backend
 * releases remain compatible; a new major version requires a coordinated
 * frontend deployment.
 *
 * Negotiation follows the backend contract (Fluxora-Backend
 * `src/middleware/apiVersion.ts` and `src/middleware/deprecation.ts`):
 *  - every request sends `Accept-Version: <REQUESTED_API_VERSION>`;
 *  - the backend echoes the resolved contract in `X-API-Version`;
 *  - deprecated routes carry `Deprecation` (RFC 9745), `Sunset` (RFC 8594),
 *    and an optional `Link` header with `rel="deprecation"`.
 */
import { logger } from "./logger";

export const SUPPORTED_API_VERSION_RANGE = "1.x";

/**
 * Concrete version requested from the backend. The backend normalizes
 * `1`, `1.0`, and `v1` to its `v1` contract; any other value is refused with
 * HTTP 400, so this value must stay inside {@link SUPPORTED_API_VERSION_RANGE}.
 */
export const REQUESTED_API_VERSION = "1";

/** Request header the backend reads to negotiate the API contract. */
export const ACCEPT_VERSION_HEADER = "Accept-Version";
/** Response header the backend echoes the resolved API contract in. */
export const API_VERSION_RESPONSE_HEADER = "X-API-Version";
/** Response header emitted for deprecated routes (RFC 9745). */
export const DEPRECATION_HEADER = "Deprecation";
/** Response header carrying the planned removal date (RFC 8594). */
export const SUNSET_HEADER = "Sunset";
/** Response header linking to the migration guide for deprecated routes. */
export const LINK_HEADER = "Link";

const SUPPORTED_API_VERSION =
  /^v?1(?:\.\d+){0,2}(?:[-+][0-9A-Za-z.-]+)?$/i;

export type ApiVersionCheck =
  | { status: "compatible"; version: string }
  | { status: "incompatible"; version: string | null }
  | { status: "unavailable" };

/** Diagnostic notice derived from response headers on an API route. */
export interface ApiHeaderNotice {
  kind: "deprecation" | "unsupported-version";
  route: string;
  message: string;
  /** Parsed `Sunset` header date, when the backend supplied a valid one. */
  sunset?: Date;
  /** Migration URL extracted from a `Link` header with `rel="deprecation"`. */
  link?: string;
}

type ApiHeaderNoticeListener = (notice: ApiHeaderNotice) => void;

const noticeListeners = new Set<ApiHeaderNoticeListener>();
const emittedNotices: ApiHeaderNotice[] = [];
const recordedNoticeKeys = new Set<string>();

/**
 * Reads a response header without assuming a full `Headers` implementation.
 * Fetch test doubles and environments where CORS does not expose a header both
 * surface as `null` so callers can fall back gracefully.
 */
function readResponseHeader(
  response: Response,
  name: string,
): string | null {
  const headers = (response as { headers?: Headers }).headers;
  if (!headers || typeof headers.get !== "function") return null;
  const value = headers.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Normalizes echoed versions such as `v1` and `V1` onto the bare `1` form. */
export function normalizeApiVersion(version: string): string {
  const trimmed = version.trim();
  return /^v/i.test(trimmed) ? trimmed.slice(1) : trimmed;
}

export function isSupportedApiVersion(version: unknown): version is string {
  return (
    typeof version === "string" && SUPPORTED_API_VERSION.test(version.trim())
  );
}

function readVersion(payload: unknown): string | null {
  if (typeof payload === "string") return payload.trim() || null;
  if (!payload || typeof payload !== "object") return null;
  const value = (payload as { version?: unknown }).version;
  return typeof value === "string" ? value.trim() || null : null;
}

/**
 * Check compatibility through the backend's cheap liveness endpoint.
 *
 * The request negotiates a version with {@link ACCEPT_VERSION_HEADER} and the
 * verdict comes from the echoed {@link API_VERSION_RESPONSE_HEADER}. When CORS
 * hides that header, a JSON body version is used as a fallback; when no
 * version can be observed at all the check reports `"unavailable"` instead of
 * blaming the user with an update notice (issue #1786).
 */
export async function checkApiVersion(
  apiUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ApiVersionCheck> {
  const baseUrl = apiUrl.replace(/\/$/, "");
  try {
    const response = await fetchImpl(`${baseUrl}/health`, {
      headers: {
        Accept: "application/json",
        [ACCEPT_VERSION_HEADER]: REQUESTED_API_VERSION,
      },
    });
    if (!response.ok) {
      // The backend answered but is unhealthy; no version was observed.
      return { status: "unavailable" };
    }

    const echoed = readResponseHeader(response, API_VERSION_RESPONSE_HEADER);
    let version = echoed === null ? null : normalizeApiVersion(echoed);
    if (version === null) {
      // CORS may not expose the echo header; fall back to a body version.
      try {
        version = readVersion(await response.json());
      } catch {
        version = null;
      }
    }

    return version && isSupportedApiVersion(version)
      ? { status: "compatible", version }
      : version
        ? { status: "incompatible", version }
        : { status: "unavailable" };
  } catch {
    // A transient outage is handled by the existing API request states. Do not
    // incorrectly tell users to update when no version was observed.
    return { status: "unavailable" };
  }
}

/**
 * Extracts the migration URL from a `Link` header entry annotated with
 * `rel="deprecation"` (for example `<https://docs/migration>; rel="deprecation"`).
 */
export function parseDeprecationLinkHeader(
  value: string | null,
): string | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  for (const entry of value.split(",")) {
    const match = entry.match(/^\s*<([^>]+)>\s*(?:;\s*(.*))?\s*$/);
    if (!match) continue;
    const params = match[2] ?? "";
    if (/\brel\s*=\s*"?deprecation"?\s*(?:;|$)/i.test(`${params};`)) {
      return match[1]!;
    }
  }
  return null;
}

/** Parses an RFC 8594 `Sunset` header value, rejecting invalid dates. */
export function parseSunsetHeader(value: string | null): Date | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const sunset = new Date(value.trim());
  return Number.isFinite(sunset.getTime()) ? sunset : null;
}

function recordNoticeOnce(notice: ApiHeaderNotice): void {
  const key = `${notice.kind}:${notice.route}`;
  if (recordedNoticeKeys.has(key)) return;
  recordedNoticeKeys.add(key);
  emittedNotices.push(notice);
  logger.warn(`[apiVersion] ${notice.message}`, notice);
  for (const listener of noticeListeners) {
    try {
      listener(notice);
    } catch {
      // A broken subscriber must never break the request that produced it.
    }
  }
}

/**
 * Inspects a completed API response for version and deprecation signals.
 *
 * Services call this once per response with the request path and the raw
 * `Response`; it verifies the echoed {@link API_VERSION_RESPONSE_HEADER},
 * parses deprecation headers, and logs each finding once per route via
 * `logger.warn`. Headers hidden by CORS are treated as absent, never as a
 * compatibility failure. It never throws.
 */
export function inspectApiResponseHeaders(
  route: string,
  response: Response,
): void {
  try {
    const echoed = readResponseHeader(response, API_VERSION_RESPONSE_HEADER);
    if (echoed !== null && !isSupportedApiVersion(normalizeApiVersion(echoed))) {
      recordNoticeOnce({
        kind: "unsupported-version",
        route,
        message: `backend served unsupported API version "${echoed}" on ${route}`,
      });
    }

    const deprecation = readResponseHeader(response, DEPRECATION_HEADER);
    const sunsetHeader = readResponseHeader(response, SUNSET_HEADER);
    const link = parseDeprecationLinkHeader(
      readResponseHeader(response, LINK_HEADER),
    );

    if (deprecation !== null || sunsetHeader !== null) {
      const sunset = parseSunsetHeader(sunsetHeader);
      const details: string[] = [];
      if (deprecation !== null) details.push(`deprecation: ${deprecation}`);
      if (sunset !== null) {
        details.push(
          `sunset: ${sunset ? sunset.toISOString() : sunsetHeader}`,
        );
      }
      if (link !== null) details.push(`migration guide: ${link}`);
      recordNoticeOnce({
        kind: "deprecation",
        route,
        message: `API route ${route} is deprecated (${details.join("; ")})`,
        ...(sunset ? { sunset } : {}),
        ...(link !== null ? { link } : {}),
      });
    }
  } catch {
    // Diagnostics must never break the request they describe.
  }
}

/** Subscribes to header-derived notices; returns an unsubscribe function. */
export function subscribeToApiHeaderNotices(
  listener: ApiHeaderNoticeListener,
): () => void {
  noticeListeners.add(listener);
  return () => {
    noticeListeners.delete(listener);
  };
}

/** Notices recorded so far, in emission order. */
export function getApiHeaderNotices(): readonly ApiHeaderNotice[] {
  return emittedNotices;
}

/** Clears recorded notices so a fresh route can report again (test hook). */
export function resetApiVersionNegotiationState(): void {
  recordedNoticeKeys.clear();
  emittedNotices.length = 0;
}
