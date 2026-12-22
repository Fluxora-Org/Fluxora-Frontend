import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatApiErrorMessage,
  getApiErrorTranslationKey,
  MAX_ERROR_BODY_BYTES,
  MAX_SERVER_MESSAGE_LENGTH,
  parseErrorEnvelope,
  parseRetryAfterMs,
} from "../apiError";
import {
  getRetryDelayMs,
  getStreams,
  StreamsServiceError,
} from "../streamsService";
import {
  NewsletterServiceError,
  subscribeNewsletter,
} from "../newsletterService";
import { en } from "../../../i18n/en";
import { es } from "../../../i18n/es";
import type { TranslationKey } from "../../../i18n";
import { resetLogSink, setLogSink, type LogEntry } from "../../logger";

function makeJsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

describe("apiError utilities", () => {
  it("parses Retry-After seconds and HTTP-date values", () => {
    const now = Date.UTC(2026, 0, 1, 12, 0, 0);
    expect(parseRetryAfterMs("3", now)).toBe(3000);
    expect(parseRetryAfterMs("0", now)).toBe(0);
    expect(parseRetryAfterMs("Thu, 01 Jan 2026 12:00:05 GMT", now)).toBe(5000);
    expect(parseRetryAfterMs("Thu, 01 Jan 2026 11:59:50 GMT", now)).toBe(0);
    expect(parseRetryAfterMs("not-a-date", now)).toBeUndefined();
    expect(parseRetryAfterMs(null, now)).toBeUndefined();
  });

  it("parses backend error envelopes defensively and truncates long messages", async () => {
    const longMessage = "x".repeat(MAX_SERVER_MESSAGE_LENGTH + 50);
    const response = makeJsonResponse(
      400,
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: longMessage,
          details: { field: "recipient" },
          requestId: "req_abc123",
        },
      },
      { "x-request-id": "req_header_fallback" },
    );

    const parsed = await parseErrorEnvelope(response);
    expect(parsed.code).toBe("VALIDATION_ERROR");
    expect(parsed.requestId).toBe("req_abc123");
    expect(parsed.details).toEqual({ field: "recipient" });
    expect(parsed.message?.length).toBeLessThanOrEqual(
      MAX_SERVER_MESSAGE_LENGTH + 1,
    );
    expect(parsed.message?.endsWith("…")).toBe(true);
  });

  it("refuses to echo HTML error pages and preserves x-request-id header", async () => {
    const response = new Response(
      "<!doctype html><html><body><h1>502 Bad Gateway</h1></body></html>",
      {
        status: 502,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "x-request-id": "req_html_502",
        },
      },
    );

    const parsed = await parseErrorEnvelope(response);
    expect(parsed.code).toBeUndefined();
    expect(parsed.message).toBeUndefined();
    expect(parsed.requestId).toBe("req_html_502");
  });

  it("bounds oversized error bodies without throwing", async () => {
    const oversized = JSON.stringify({
      success: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "a".repeat(MAX_ERROR_BODY_BYTES + 1024),
      },
    });
    const response = new Response(oversized, {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "x-request-id": "req_oversized",
      },
    });

    const parsed = await parseErrorEnvelope(response);
    expect(parsed.requestId).toBe("req_oversized");
    expect(parsed.message).toBeUndefined();
  });

  it("maps known backend codes to translated copy and falls back safely for unknown codes", () => {
    const tEn = (key: TranslationKey) => en[key];
    const tEs = (key: TranslationKey) => es[key] ?? en[key];

    expect(getApiErrorTranslationKey("VALIDATION_ERROR")).toBe(
      "api.error.VALIDATION_ERROR",
    );
    expect(getApiErrorTranslationKey("SERVICE_UNAVAILABLE")).toBe(
      "api.error.SERVICE_UNAVAILABLE",
    );
    expect(getApiErrorTranslationKey("SOMETHING_NEW")).toBeUndefined();

    expect(
      formatApiErrorMessage(
        { code: "NOT_FOUND", message: "internal sql details" },
        tEn,
      ),
    ).toBe(en["api.error.NOT_FOUND"]);
    expect(
      formatApiErrorMessage({ code: "SERVICE_UNAVAILABLE" }, tEs),
    ).toBe(es["api.error.SERVICE_UNAVAILABLE"]);
    expect(
      formatApiErrorMessage(
        { code: "UNKNOWN_BACKEND_CODE", message: "stack trace" },
        tEn,
      ),
    ).toBe(en["api.error.unknown"]);
  });

  it("keeps getRetryDelayMs deterministic and respects Retry-After capped by MAX_RETRY_DELAY_MS and timeout", () => {
    const d1 = getRetryDelayMs("/streams", 0, 500, 0.2);
    const d2 = getRetryDelayMs("/streams", 0, 500, 0.2);
    expect(d1).toBe(d2);

    expect(getRetryDelayMs("/streams", 0, 500, 0.2, 2_000)).toBe(2_000);
    expect(getRetryDelayMs("/streams", 0, 500, 0.2, 30_000)).toBe(8_000);
    expect(getRetryDelayMs("/streams", 0, 500, 0.2, 5_000, 1_500)).toBe(1_500);
  });
});

describe("streamsService HTTP error envelope & Retry-After handling", () => {
  const originalFetch = globalThis.fetch;
  let logs: LogEntry[];

  beforeEach(() => {
    vi.stubEnv("VITE_USE_MOCKS", "false");
    logs = [];
    setLogSink((entry) => logs.push(entry));
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
    resetLogSink();
  });

  it("populates code, requestId, retryAfterMs, and details on StreamsServiceError and logs code/requestId without body", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      makeJsonResponse(
        400,
        {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid status filter",
            details: { param: "status" },
            requestId: "req_val_001",
          },
        },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let caught: unknown;
    try {
      await getStreams(undefined, { maxRetries: 2, timeoutMs: 5_000 });
    } catch (err) {
      caught = err;
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(caught).toBeInstanceOf(StreamsServiceError);
    const err = caught as StreamsServiceError;
    expect(err.kind).toBe("http");
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.requestId).toBe("req_val_001");
    expect(err.details).toEqual({ param: "status" });

    const errorLog = logs.find((entry) => entry.level === "error");
    expect(errorLog).toBeDefined();
    expect(errorLog?.context).toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      requestId: "req_val_001",
    });
  });

  it("retries 503 and 429 when Retry-After is within remaining timeout budget", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(
          503,
          {
            success: false,
            error: {
              code: "SERVICE_UNAVAILABLE",
              message: "Try again shortly",
              requestId: "req_503_1",
            },
          },
          { "Retry-After": "0" },
        ),
      )
      .mockResolvedValueOnce(
        makeJsonResponse(
          429,
          {
            success: false,
            error: {
              code: "RATE_LIMITED",
              message: "Slow down",
              requestId: "req_429_2",
            },
          },
          { "Retry-After": "0" },
        ),
      )
      .mockResolvedValueOnce(makeJsonResponse(200, { data: [] }));

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await getStreams(undefined, {
      maxRetries: 2,
      timeoutMs: 5_000,
    });
    expect(result).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry 503 when Retry-After exceeds remaining timeout budget or is absent", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(
          503,
          {
            success: false,
            error: {
              code: "SERVICE_UNAVAILABLE",
              message: "Maintenance",
              requestId: "req_503_long",
            },
          },
          { "Retry-After": "30" },
        ),
      )
      .mockResolvedValueOnce(
        makeJsonResponse(503, {
          success: false,
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "No retry header",
            requestId: "req_503_nohdr",
          },
        }),
      );

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      getStreams(undefined, { maxRetries: 2, timeoutMs: 5_000 }),
    ).rejects.toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      requestId: "req_503_long",
      retryAfterMs: 30_000,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(
      getStreams(undefined, { maxRetries: 2, timeoutMs: 5_000 }),
    ).rejects.toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      requestId: "req_503_nohdr",
      retryAfterMs: undefined,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("newsletterService error envelope parsing", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("attaches backend code and requestId to NewsletterServiceError", async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      makeJsonResponse(400, {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid email address",
          requestId: "req_news_400",
        },
      }),
    ) as unknown as typeof fetch;

    let caught: unknown;
    try {
      await subscribeNewsletter("bad-email");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(NewsletterServiceError);
    const err = caught as NewsletterServiceError;
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.requestId).toBe("req_news_400");
  });
});
