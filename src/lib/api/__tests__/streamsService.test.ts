import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getRecipientStreams,
  getRetryDelayMs,
  getStreamById,
  getStreamJsonLd,
  getStreams,
  getStreamsPage,
  getTreasuryMetrics,
  StreamsServiceError,
} from "../streamsService";
import {
  ACCEPT_VERSION_HEADER,
  API_VERSION_RESPONSE_HEADER,
  DEPRECATION_HEADER,
  getApiHeaderNotices,
  inspectApiResponseHeaders,
  LINK_HEADER,
  REQUESTED_API_VERSION,
  resetApiVersionNegotiationState,
  SUNSET_HEADER,
} from "../../apiVersion";
import { resetLogSink, setLogSink, type LogEntry } from "../../logger";
import { streamRecords } from "../../../data/streamRecords";
import { invalidateStreamCache, setStreamCacheAccountContext } from "../streamCache";

const VALID_RECIPIENT = `G${"A".repeat(55)}`;

const BACKEND_STREAM_FIXTURE = {
  id: "STR-001",
  sender: "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT",
  recipient: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
  depositAmount: "48000.00",
  streamedAmount: "19200.00",
  remainingAmount: "28800.00",
  ratePerSecond: "0.001",
  startTime: 1768435200,
  endTime: 1792022400,
  status: "active",
};

function backendStreamsEnvelope(
  streams: unknown[] = [],
  options: { has_more?: boolean; next_cursor?: string | null; total?: number; requestId?: string } = {},
) {
  return {
    success: true,
    data: {
      streams,
      has_more: options.has_more ?? false,
      next_cursor: options.next_cursor ?? null,
      ...(options.total !== undefined ? { total: options.total } : {}),
    },
    meta: {
      timestamp: "2026-04-01T12:00:00.000Z",
      requestId: options.requestId ?? "req-test-1",
    },
  };
}

function backendStreamDetailEnvelope(stream: unknown, requestId = "req-detail-1") {
  return {
    success: true,
    data: { stream },
    meta: {
      timestamp: "2026-04-01T12:00:00.000Z",
      requestId,
    },
  };
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

describe("streamsService live mode", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let warnEntries: LogEntry[];

  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_USE_MOCKS", "false");
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    resetApiVersionNegotiationState();
    warnEntries = [];
    setLogSink((entry) => {
      if (entry.level === "warn") warnEntries.push(entry);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetLogSink();
    resetApiVersionNegotiationState();
  });

  it("requests treasury metrics from the configured base URL", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [
          { label: "Active Streams", value: "7", desc: "live", icon: "/x.png" },
        ],
      }),
    );

    const metrics = await getTreasuryMetrics();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://api.example.test/treasury/metrics",
    );
    expect(metrics).toHaveLength(1);
    expect(metrics[0]!.label).toBe("Active Streams");
    expect(metrics[0]!.value).toBe("7");
  });

  it("forwards filter values as URL-encoded query params", async () => {
    fetchMock.mockResolvedValue(jsonResponse(backendStreamsEnvelope([])));

    await getStreams({
      status: "Active",
      recipient: "GABC&injected=true",
      treasury: "GDEF/segment",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = fetchMock.mock.calls[0]![0] as string;
    expect(requestedUrl).toContain("/api/streams?");
    expect(requestedUrl).toContain("status=Active");
    expect(requestedUrl).toContain("recipient=GABC%26injected%3Dtrue");
    expect(requestedUrl).toContain("treasury=GDEF%2Fsegment");
    expect(requestedUrl).not.toContain("injected=true&");
  });

  it("omits the status param when callers pass 'All'", async () => {
    fetchMock.mockResolvedValue(jsonResponse(backendStreamsEnvelope([])));

    await getStreams({ status: "All", recipient: VALID_RECIPIENT });

    const requestedUrl = fetchMock.mock.calls[0]![0] as string;
    expect(requestedUrl).not.toContain("status=All");
    expect(requestedUrl).toContain("recipient=");
  });

  it("requests the cursor-paged list from /api/streams with the expected query params", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: {
          streams: [VALID_RECORD],
          has_more: true,
          next_cursor: "cursor-2",
          total: 4,
        },
      }),
    );

    const result = await getStreamsPage({
      limit: 10,
      sender: VALID_RECORD.treasuryAddress,
      includeTotal: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      `https://api.example.test/api/streams?limit=10&sender=${encodeURIComponent(VALID_RECORD.treasuryAddress)}&include_total=true`,
    );
    expect(result.streams).toHaveLength(1);
    expect(result.streams[0]!.id).toBe(VALID_RECORD.id);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe("cursor-2");
    expect(result.total).toBe(4);
  });

  it("forwards cursor, status, recipient, and include_total to /api/streams", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: { streams: [], has_more: false, next_cursor: null },
      }),
    );

    await getStreamsPage({
      limit: 2,
      cursor: "opaque-cursor",
      status: "active",
      sender: "GSENDER",
      recipient: VALID_RECIPIENT,
      includeTotal: true,
    });

    expect(fetchMock.mock.calls[0]![0]).toBe(
      `https://api.example.test/api/streams?limit=2&cursor=opaque-cursor&status=active&sender=GSENDER&recipient=${encodeURIComponent(VALID_RECIPIENT)}&include_total=true`,
    );
  });

  it("derives hasMore from next_cursor when has_more is omitted", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: { streams: [], next_cursor: "next-1" },
      }),
    );

    const result = await getStreamsPage();

    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe("next-1");
    expect(result.total).toBeUndefined();
  });

  it("rejects malformed paged list payloads with a shape error", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ data: { streams: "not-an-array", has_more: false } }),
    );
    await expect(getStreamsPage()).rejects.toMatchObject({ kind: "shape" });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: {
          streams: [{ id: "STR-1", name: "Incomplete" }],
          has_more: false,
          next_cursor: null,
        },
      }),
    );
    await expect(getStreamsPage()).rejects.toMatchObject({ kind: "shape" });
  });

  it("propagates a scope-mismatch 400 from getStreamsPage", async () => {
    fetchMock.mockResolvedValue(
      new Response("cursor does not match", {
        status: 400,
        statusText: "Bad Request",
      }),
    );

    await expect(
      getStreamsPage({ cursor: "stale", status: "active" }),
    ).rejects.toMatchObject({ kind: "http", status: 400 });
  });

  it("forwards AbortSignal to fetch for getStreamsPage", async () => {
    fetchMock.mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        if (init?.signal?.aborted) {
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });
    const controller = new AbortController();

    const promise = getStreamsPage(
      { limit: 10, sender: "GSENDER" },
      { signal: controller.signal },
    );
    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  it("parses paginated backend envelopes via getStreamsPage", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        backendStreamsEnvelope([BACKEND_STREAM_FIXTURE], {
          has_more: true,
          next_cursor: "cursor-next-2",
          total: 10,
          requestId: "req-page-42",
        }),
      ),
    );

    const page = await getStreamsPage();

    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://api.example.test/api/streams",
    );
    expect(page.streams).toHaveLength(1);
    expect(page.streams[0]!.id).toBe("STR-001");
    expect(page.streams[0]!.depositAmountRaw).toBe("48000.00");
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe("cursor-next-2");
    expect(page.total).toBe(10);
    expect(page.requestId).toBe("req-page-42");
  });

  it("reports field-level issues in StreamsServiceError.issues for malformed backend streams", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        backendStreamsEnvelope([
          { ...BACKEND_STREAM_FIXTURE, sender: "bad-address", status: "unknown" },
        ]),
      ),
    );

    const error = await getStreams().catch((err) => err);
    expect(error).toBeInstanceOf(StreamsServiceError);
    expect(error).toMatchObject({ kind: "shape" });
    expect(error.issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining("streams[0].sender"),
        expect.stringContaining("streams[0].status"),
      ]),
    );
  });

  it("propagates HTTP errors as StreamsServiceError", async () => {
    fetchMock.mockResolvedValue(
      new Response("nope", { status: 500, statusText: "Server Error" }),
    );

    await expect(getTreasuryMetrics()).rejects.toBeInstanceOf(
      StreamsServiceError,
    );
    await expect(getTreasuryMetrics()).rejects.toMatchObject({
      kind: "http",
      status: 500,
    });
  });

  it("classifies readiness 503 unavailable body", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "unavailable",
          phase: "starting",
          timestamp: "2026-01-01T00:00:00Z",
          message: "Starting up",
        }),
        { status: 503, statusText: "Service Unavailable", headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(getStreams()).rejects.toMatchObject({
      name: "StreamsServiceError",
      kind: "unavailable",
      status: 503,
      phase: "starting",
    });
  });

  it("classifies shutting_down readiness 503 as unavailable", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ status: "unavailable", phase: "shutting_down", timestamp: "t", message: "bye" }),
        { status: 503, statusText: "Service Unavailable" },
      ),
    );

    await expect(getTreasuryMetrics()).rejects.toMatchObject({
      kind: "unavailable",
      phase: "shutting_down",
      status: 503,
    });
  });

  it("propagates network errors as StreamsServiceError", async () => {
    vi.stubEnv("VITE_FETCH_MAX_RETRIES", "0");
    fetchMock.mockRejectedValue(new Error("connection refused"));

    await expect(getStreams()).rejects.toMatchObject({
      kind: "network",
    });
  });

  it("rejects unexpected payload shapes", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ unexpected: "shape" }));

    await expect(getTreasuryMetrics()).rejects.toMatchObject({
      kind: "shape",
    });
  });

  it("URL-encodes the stream id when fetching a single record", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        backendStreamDetailEnvelope({
          ...BACKEND_STREAM_FIXTURE,
          id: "STR/1?",
        }),
      ),
    );

    const record = await getStreamById("STR/1?");

    expect(record?.id).toBe("STR/1?");
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://api.example.test/api/streams/STR%2F1%3F",
    );
  });

  it("revalidates a public stream with If-None-Match and reuses the record on 304", async () => {
    const record = { ...VALID_RECORD, id: "STR-ETAG" };
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          { data: record },
          {
            headers: {
              "Content-Type": "application/json",
              ETag: '"stream-v1"',
              "Cache-Control": "public, max-age=0",
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 304,
          headers: { "Cache-Control": "public, max-age=20" },
        }),
      );

    const first = await getStreamById("STR-ETAG");
    const second = await getStreamById("STR-ETAG");

    expect(first?.id).toBe("STR-ETAG");
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![1]).toEqual(
      expect.objectContaining({
        headers: expect.objectContaining({ "If-None-Match": '"stream-v1"' }),
      }),
    );

    await getStreamById("STR-ETAG");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the previous cache policy when a 304 omits Cache-Control", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          { data: { ...VALID_RECORD, id: "STR-304-HEADERS" } },
          {
            headers: {
              "Content-Type": "application/json",
              ETag: '"stream-304-v1"',
              "Cache-Control": "public, max-age=0",
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 304,
          headers: { ETag: '"stream-304-v1"' },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { data: { ...VALID_RECORD, id: "STR-304-HEADERS", name: "Refreshed" } },
          {
            headers: {
              "Content-Type": "application/json",
              ETag: '"stream-304-v2"',
              "Cache-Control": "public, max-age=20",
            },
          },
        ),
      );

    await getStreamById("STR-304-HEADERS");
    await getStreamById("STR-304-HEADERS");
    await getStreamById("STR-304-HEADERS");

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]![1]).toEqual(
      expect.objectContaining({
        headers: expect.objectContaining({ "If-None-Match": '"stream-304-v1"' }),
      }),
    );
    expect(fetchMock.mock.calls[2]![1]).toEqual(
      expect.objectContaining({
        headers: expect.objectContaining({ "If-None-Match": '"stream-304-v1"' }),
      }),
    );
  });

  it("does not retain private no-store stream responses or send their ETags later", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          { data: { ...VALID_RECORD, id: "STR-PRIVATE", name: "Private v1" } },
          {
            headers: {
              "Content-Type": "application/json",
              ETag: '"private-v1"',
              "Cache-Control": "private, no-store",
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { data: { ...VALID_RECORD, id: "STR-PRIVATE", name: "Private v2" } },
          {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "private, no-store",
            },
          },
        ),
      );

    await expect(getStreamById("STR-PRIVATE")).resolves.toMatchObject({ name: "Private v1" });
    await expect(getStreamById("STR-PRIVATE")).resolves.toMatchObject({ name: "Private v2" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![1]).not.toEqual(
      expect.objectContaining({
        headers: expect.objectContaining({ "If-None-Match": '"private-v1"' }),
      }),
    );
  });

  it("deduplicates concurrent single-stream reads", async () => {
    let resolveResponse!: (response: Response) => void;
    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => {
        resolveResponse = resolve;
      }),
    );

    const first = getStreamById("STR-CONCURRENT");
    const second = getStreamById("STR-CONCURRENT");
    await Promise.resolve();
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveResponse(jsonResponse({ data: { ...VALID_RECORD, id: "STR-CONCURRENT" } }));
    await expect(Promise.all([first, second])).resolves.toEqual([
      expect.objectContaining({ id: "STR-CONCURRENT" }),
      expect.objectContaining({ id: "STR-CONCURRENT" }),
    ]);
  });

  it("returns null when getStreamById receives a 404", async () => {
    fetchMock.mockResolvedValue(
      new Response("missing", { status: 404, statusText: "Not Found" }),
    );

    await expect(getStreamById("STR-404")).resolves.toBeNull();
  });

  it("parses a raw JSON-LD export without unwrapping a data envelope", async () => {
    const jsonLd = {
      "@context": "https://fluxora.dev/ns/v1",
      "@type": "PaymentStream",
      "@id": "https://fluxora.dev/streams/STR/1",
      identifier: "STR/1",
      sender: VALID_RECORD.treasuryAddress,
      recipient: VALID_RECORD.recipientAddress,
      depositAmount: "48000",
      streamedAmount: "19250",
      remainingAmount: "28750",
      ratePerSecond: "0.0019",
      startTime: 1768435200,
      endTime: 1791936000,
      status: "Active",
      contractId: "CONTRACT-1",
      transactionHash: "tx-1",
    };
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(jsonLd), {
        status: 200,
        headers: { "Content-Type": "application/ld+json; charset=utf-8" },
      }),
    );

    await expect(getStreamJsonLd("STR/1")).resolves.toEqual(jsonLd);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://api.example.test/streams/STR%2F1/export.jsonld",
    );
  });

  it("rejects a JSON-LD export with the wrong content type", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ "@context": "https://fluxora.dev/ns/v1" }),
    );

    await expect(getStreamJsonLd("STR-1")).rejects.toMatchObject({
      kind: "shape",
    });
  });

  it("returns null when the JSON-LD export receives a 404", async () => {
    fetchMock.mockResolvedValue(
      new Response("missing", { status: 404, statusText: "Not Found" }),
    );

    await expect(getStreamJsonLd("STR-404")).resolves.toBeNull();
  });

  it("forwards AbortSignal to fetch and rejects when aborted", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        if (init?.signal?.aborted) {
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });

    const promise = getStreamById("STR-1", controller.signal);
    controller.abort();

    await expect(promise).rejects.toThrow();
  });

  it("times out slow requests and throws StreamsServiceError with kind 'timeout'", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });

    const promise = getStreams(undefined, { timeoutMs: 1000 });
    const assertion = expect(promise).rejects.toMatchObject({
      name: "StreamsServiceError",
      kind: "timeout",
    });

    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry when a request times out", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_FETCH_MAX_RETRIES", "3");
    fetchMock.mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });

    const promise = getTreasuryMetrics({ timeoutMs: 500 });
    const assertion = expect(promise).rejects.toMatchObject({
      kind: "timeout",
    });

    await vi.advanceTimersByTimeAsync(500);
    await assertion;
    // Exactly 1 attempt, no retries on timeout
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("supports passing StreamsRequestOptions to getRecipientStreams and getStreamById", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });

    const promise = getRecipientStreams(VALID_RECIPIENT, { timeoutMs: 800 });
    const assertion = expect(promise).rejects.toMatchObject({
      kind: "timeout",
    });

    await vi.advanceTimersByTimeAsync(800);
    await assertion;
  });

  it("validates recipient addresses before issuing a request", async () => {
    await expect(getRecipientStreams("not-an-address")).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("URL-encodes the recipient address path segment", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [] }));

    await getRecipientStreams(VALID_RECIPIENT);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      `https://api.example.test/recipients/${encodeURIComponent(VALID_RECIPIENT)}/streams`,
    );
  });

  it("rejects treasury metrics when the data field is not an array", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { broken: true } }));

    await expect(getTreasuryMetrics()).rejects.toMatchObject({
      kind: "shape",
    });
  });

  it("rejects streams when the data field is not an array", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { broken: true } }));

    await expect(getStreams()).rejects.toMatchObject({
      kind: "shape",
    });
  });

  it("rejects recipient streams when the data field is not an array", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { broken: true } }));

    await expect(getRecipientStreams(VALID_RECIPIENT)).rejects.toMatchObject({
      kind: "shape",
    });
  });

  it("rethrows non-404 errors when fetching a single stream", async () => {
    fetchMock.mockResolvedValue(
      new Response("nope", { status: 500, statusText: "Server Error" }),
    );

    await expect(getStreamById("STR-500")).rejects.toMatchObject({
      kind: "http",
      status: 500,
    });
  });

  it("returns null when getStreamById is called with empty input", async () => {
    await expect(getStreamById("")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects non-JSON response bodies", async () => {
    fetchMock.mockResolvedValue(
      new Response("not json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(getTreasuryMetrics()).rejects.toMatchObject({
      kind: "shape",
    });
  });

  it("falls back to the default base URL when VITE_API_URL is blank", async () => {
    vi.stubEnv("VITE_API_URL", "   ");
    fetchMock.mockResolvedValue(jsonResponse(backendStreamsEnvelope([])));

    await getStreams();

    const requestedUrl = fetchMock.mock.calls[0]![0] as string;
    expect(requestedUrl.startsWith("http://localhost:3000/api/streams")).toBe(true);
  });

  it("rejects malformed metric entries with a diagnosable shape error", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [
          { label: "", value: "ignored", desc: "" },
          { label: "Active Streams", value: 9, desc: "" },
          null,
        ],
      }),
    );

    const error = await getTreasuryMetrics().catch((err) => err);

    expect(error).toBeInstanceOf(StreamsServiceError);
    expect(error).toMatchObject({ kind: "shape" });
    expect(error.issues).toEqual([
      "[0].label must be a non-empty string",
      "[1].value must be a non-empty string",
      "[2] must be an object, received null",
    ]);
    expect(error.message).toContain("[1].value must be a non-empty string");
  });

  it("honors VITE_FETCH_MAX_RETRIES=0 with exactly zero retries", async () => {
    vi.stubEnv("VITE_FETCH_MAX_RETRIES", "0");
    fetchMock.mockRejectedValue(new Error("connection refused"));

    await expect(getStreams()).rejects.toMatchObject({ kind: "network" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("honors VITE_FETCH_INITIAL_DELAY_MS=0 with no backoff delay", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_FETCH_MAX_RETRIES", "1");
    vi.stubEnv("VITE_FETCH_INITIAL_DELAY_MS", "0");

    fetchMock
      .mockRejectedValueOnce(new Error("connection refused"))
      .mockResolvedValueOnce(jsonResponse(backendStreamsEnvelope([])));

    const promise = getStreams();
    // Explicit 0 must schedule an immediate retry — advancing 0ms is enough.
    // A mistaken 500ms default would leave the promise pending here.
    await vi.advanceTimersByTimeAsync(0);
    await expect(promise).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("computes deterministic bounded retry delays with jitter", () => {
    const first = getRetryDelayMs("/api/streams", 1, 500, 0.2);
    const second = getRetryDelayMs("/api/streams", 1, 500, 0.2);

    expect(first).toBe(second);
    expect(first).toBeGreaterThanOrEqual(1000);
    expect(first).toBeLessThanOrEqual(1200);
    expect(getRetryDelayMs("/api/streams", 10, 500, 1)).toBe(8000);
    expect(getRetryDelayMs("/api/streams", 2, 500, 0)).toBe(2000);
  });

  it("waits for the deterministic jittered retry delay before retrying", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_FETCH_MAX_RETRIES", "1");
    vi.stubEnv("VITE_FETCH_INITIAL_DELAY_MS", "100");
    vi.stubEnv("VITE_FETCH_JITTER_RATIO", "0.5");

    fetchMock
      .mockRejectedValueOnce(new Error("connection refused"))
      .mockResolvedValueOnce(jsonResponse(backendStreamsEnvelope([])));

    const promise = getStreams();
    const delayMs = getRetryDelayMs("/api/streams", 0, 100, 0.5);

    await vi.advanceTimersByTimeAsync(delayMs - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("cancels a pending retry timer when the caller aborts", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_FETCH_MAX_RETRIES", "2");
    vi.stubEnv("VITE_FETCH_INITIAL_DELAY_MS", "1000");
    vi.stubEnv("VITE_FETCH_JITTER_RATIO", "0");
    fetchMock.mockRejectedValue(new Error("connection refused"));
    const controller = new AbortController();

    const promise = getStreams(undefined, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(999);
    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to default retries when VITE_FETCH_MAX_RETRIES is unset", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValue(new Error("connection refused"));

    // Attach the rejection handler before advancing timers to avoid unhandled rejections.
    const assertion = expect(getStreams()).rejects.toMatchObject({
      kind: "network",
    });
    // Default maxRetries=3 → 1 initial attempt + 3 retries = 4 fetch calls.
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(8_000);
    }
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("falls back to defaults when fetch retry env vars are non-numeric", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_FETCH_MAX_RETRIES", "not-a-number");
    vi.stubEnv("VITE_FETCH_INITIAL_DELAY_MS", "also-bad");
    vi.stubEnv("VITE_FETCH_JITTER_RATIO", "0");
    fetchMock.mockRejectedValue(new Error("connection refused"));

    const assertion = expect(getStreams()).rejects.toMatchObject({
      kind: "network",
    });

    // First retry uses the default 500ms initial delay.
    await vi.advanceTimersByTimeAsync(499);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(2_000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("disables timeout when timeoutMs is 0", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve(jsonResponse(backendStreamsEnvelope([]))), 2000),
        ),
    );

    const promise = getStreams(undefined, { timeoutMs: 0 });

    // Advance past the default timeout (10s) - should not time out
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(promise).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("disables timeout when timeoutMs is Infinity", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve(jsonResponse(backendStreamsEnvelope([]))), 2000),
        ),
    );

    const promise = getStreams(undefined, { timeoutMs: Infinity });

    // Advance past the default timeout (10s) - should not time out
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(promise).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("does not set timeout timer when timeoutMs is not finite", async () => {
    fetchMock.mockResolvedValue(jsonResponse(backendStreamsEnvelope([])));

    await getStreams(undefined, { timeoutMs: NaN });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("streamsService mock mode", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_USE_MOCKS", "true");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns the seeded stream records without contacting the network", async () => {
    const result = await getStreams();
    expect(result).toEqual(streamRecords);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("applies filters against the seeded data", async () => {
    const active = await getStreams({ status: "Active" });
    expect(active.length).toBeGreaterThan(0);
    expect(active.every((record) => record.status === "Active")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("looks up a single stream by id from the seed", async () => {
    const seed = streamRecords[0]!;
    const result = await getStreamById(seed.id);
    expect(result).toEqual(seed);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns null for an unknown id in mock mode", async () => {
    const result = await getStreamById("STR-DOES-NOT-EXIST");
    expect(result).toBeNull();
  });

  it("builds a JSON-LD document from seeded data in mock mode", async () => {
    const seed = streamRecords[0]!;
    const result = await getStreamJsonLd(seed.id);

    expect(result).toMatchObject({
      "@context": "https://fluxora.dev/ns/v1",
      "@type": "PaymentStream",
      identifier: seed.id,
      sender: seed.treasuryAddress,
      recipient: seed.recipientAddress,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("filters seeded streams to a single recipient address", async () => {
    const seed = streamRecords[0]!;
    const recipient = seed.recipientAddress;
    const result = await getRecipientStreams(recipient);
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((record) => record.recipientAddress === recipient)).toBe(
      true,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("derives treasury metrics from the seeded streams", async () => {
    const metrics = await getTreasuryMetrics();
    expect(metrics.length).toBe(3);
    expect(metrics.map((metric) => metric.label)).toEqual([
      "Active Streams",
      "Total Streaming",
      "Withdrawable",
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("formats USDC metrics with the browser locale (non-US)", async () => {
    vi.stubGlobal("navigator", { language: "de-DE" });

    const metrics = await getTreasuryMetrics();

    const totalStreaming = metrics.find((m) => m.label === "Total Streaming")!;
    expect(totalStreaming.value).toMatch(/^[\d,.]+ USDC$/);
    // German locale uses period as thousands separator (e.g. "81.600 USDC")
    expect(totalStreaming.value).toContain(".");
    expect(totalStreaming.value).not.toContain(",");

    const withdrawable = metrics.find((m) => m.label === "Withdrawable")!;
    expect(withdrawable.value).toMatch(/^[\d,.]+ USDC$/);
  });

  it("serves deterministic pages of seeded streams in mock mode", async () => {
    const first = await getStreamsPage({ limit: 2, includeTotal: true });
    expect(first.streams).toEqual(streamRecords.slice(0, 2));
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toBe("2");
    expect(first.total).toBe(streamRecords.length);

    const second = await getStreamsPage({ limit: 2, cursor: "2" });
    expect(second.streams).toEqual(streamRecords.slice(2, 4));
    expect(second.nextCursor).toBe(second.hasMore ? "4" : null);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("filters mock-mode pages by lowercase status, sender, and recipient", async () => {
    const seed = streamRecords.find((record) => record.status === "Active")!;
    const page = await getStreamsPage({
      status: "active",
      sender: seed.treasuryAddress,
      recipient: seed.recipientAddress,
      includeTotal: true,
    });
    expect(page.streams.length).toBeGreaterThan(0);
    expect(
      page.streams.every(
        (record) =>
          record.status === "Active" &&
          record.treasuryAddress === seed.treasuryAddress &&
          record.recipientAddress === seed.recipientAddress,
      ),
    ).toBe(true);
    expect(page.total).toBe(page.streams.length);
  });

  it("filters seeded streams by recipient and treasury filters", async () => {
    const seed = streamRecords[0]!;
    const filteredByRecipient = await getStreams({ recipient: seed.recipientAddress });
    expect(filteredByRecipient.length).toBeGreaterThan(0);
    expect(
      filteredByRecipient.every(
        (r) => r.recipientAddress === seed.recipientAddress,
      ),
    ).toBe(true);

    const filteredByTreasury = await getStreams({ treasury: seed.treasuryAddress });
    expect(
      filteredByTreasury.every(
        (r) => r.treasuryAddress === seed.treasuryAddress,
      ),
    ).toBe(true);
  });

});

describe("streamsService API version negotiation and deprecation surfacing (issue #2259)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let warnEntries: LogEntry[];

  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_USE_MOCKS", "false");
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    resetApiVersionNegotiationState();
    warnEntries = [];
    setLogSink((entry) => {
      if (entry.level === "warn") warnEntries.push(entry);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetLogSink();
    resetApiVersionNegotiationState();
  });

  it("sends Accept-Version with the supported request version on every API request", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [] }));

    await getStreams();

    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.headers).toMatchObject({
      Accept: "application/json",
      [ACCEPT_VERSION_HEADER]: REQUESTED_API_VERSION,
    });
  });

  it("does not flag a supported echoed X-API-Version header", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ data: [] }, {
        headers: { [API_VERSION_RESPONSE_HEADER]: "v1" },
      }),
    );

    await getStreams();

    expect(getApiHeaderNotices()).toHaveLength(0);
    expect(warnEntries).toHaveLength(0);
  });

  it("inspects responses for deprecation headers and warns once per route", async () => {
    const deprecatedHeaders = () =>
      jsonResponse({ data: [] }, {
        headers: {
          [DEPRECATION_HEADER]: "true",
          [SUNSET_HEADER]: "Wed, 11 Nov 2026 00:00:00 GMT",
          [LINK_HEADER]: '<https://docs.fluxora.dev/migrate>; rel="deprecation"',
        },
      });
    fetchMock.mockImplementation(async () => deprecatedHeaders());

    await getStreams();
    await getStreams();

    const notices = getApiHeaderNotices();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      kind: "deprecation",
      route: "/streams",
      link: "https://docs.fluxora.dev/migrate",
    });
    // Logged once per route even though the route was fetched twice.
    expect(warnEntries).toHaveLength(1);
    expect(warnEntries[0]!.message).toContain("/streams is deprecated");
  });

  it("records an unsupported echoed version as a compatibility signal", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ data: [] }, {
        headers: { [API_VERSION_RESPONSE_HEADER]: "v3" },
      }),
    );

    await getTreasuryMetrics();

    expect(getApiHeaderNotices()).toEqual([
      expect.objectContaining({
        kind: "unsupported-version",
        route: "/treasury/metrics",
      }),
    ]);
  });

  it("keeps serving responses when headers cannot be read", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 } as Response);

    await expect(getStreams()).rejects.toMatchObject({ kind: "shape" });
    expect(getApiHeaderNotices()).toHaveLength(0);
  });

  it("ignores headerless response doubles during inspection", () => {
    expect(() =>
      inspectApiResponseHeaders("/streams", { ok: true } as Response),
    ).not.toThrow();
  });
});
