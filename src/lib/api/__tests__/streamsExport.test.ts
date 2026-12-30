import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCEPT_VERSION_HEADER,
  REQUESTED_API_VERSION,
  resetApiVersionNegotiationState,
} from "../../apiVersion";
import type { BackendStream } from "../backendStream";
import { clearSession } from "../session";
import {
  exportAllStreams,
  NdjsonLineSplitter,
  parseExportNdjsonChunks,
  parseExportNdjsonLine,
  StreamsExportError,
} from "../streamsExport";

const SENDER = "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT";
const RECIPIENT = "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P";

function makeBackendStream(
  id: string,
  overrides: Partial<BackendStream> = {},
): BackendStream {
  return {
    id,
    sender: SENDER,
    recipient: RECIPIENT,
    depositAmount: "48000.0000000",
    streamedAmount: "12000.0000000",
    remainingAmount: "36000.0000000",
    ratePerSecond: "0.001",
    startTime: 1768435200,
    endTime: 1792022400,
    status: "active",
    ...overrides,
  };
}

function streamFromChunks(
  chunks: Uint8Array[],
  options?: { failAfterIndex?: number; error?: Error },
): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (
        options?.failAfterIndex !== undefined &&
        index === options.failAfterIndex
      ) {
        controller.error(options.error ?? new Error("connection reset"));
        return;
      }
      if (index < chunks.length) {
        controller.enqueue(chunks[index]!);
        index += 1;
      } else {
        controller.close();
      }
    },
  });
}

function sliceBySplitPoints(bytes: Uint8Array, rawPoints: number[]): Uint8Array[] {
  if (bytes.byteLength === 0) return [];
  const points = Array.from(
    new Set(
      rawPoints
        .map((p) => Math.abs(p) % (bytes.byteLength + 1))
        .filter((p) => p > 0 && p < bytes.byteLength),
    ),
  ).sort((a, b) => a - b);

  const chunks: Uint8Array[] = [];
  let prev = 0;
  for (const point of points) {
    chunks.push(bytes.subarray(prev, point));
    prev = point;
  }
  chunks.push(bytes.subarray(prev));
  return chunks;
}

describe("NdjsonLineSplitter & streaming NDJSON parser (property tests)", () => {
  it("handles arbitrary byte chunk splits across valid records, cursor lines, blank lines, and malformed lines", () => {
    const validRecordArb = fc
      .record({
        id: fc.string({ minLength: 1, maxLength: 24 }).filter((s) => s.trim().length > 0),
        status: fc.constantFrom<"active" | "paused" | "completed" | "cancelled">(
          "active",
          "paused",
          "completed",
          "cancelled",
        ),
        startTime: fc.integer({ min: 1_700_000_000, max: 1_750_000_000 }),
        duration: fc.integer({ min: 0, max: 10_000_000 }),
      })
      .map(({ id, status, startTime, duration }) => ({
        kind: "record" as const,
        line: JSON.stringify(
          makeBackendStream(id, {
            status,
            startTime,
            endTime: startTime + duration,
          }),
        ),
        id: id.trim(),
      }));

    const cursorLineArb = fc
      .string({ minLength: 1, maxLength: 32 })
      .filter((s) => s.trim().length > 0 && !s.includes("\n") && !s.includes("\r"))
      .map((cursor) => ({
        kind: "cursor" as const,
        line: JSON.stringify({ resumption_cursor: cursor }),
        cursor: cursor.trim(),
      }));

    const malformedLineArb = fc
      .constantFrom(
        "{not-valid-json",
        "[]",
        "null",
        JSON.stringify({ resumption_cursor: 123 }),
        JSON.stringify({ resumption_cursor: "   " }),
        JSON.stringify({ ...makeBackendStream("bad-1"), sender: "invalid" }),
        JSON.stringify({ ...makeBackendStream("bad-2"), status: "bogus" }),
      )
      .map((line) => ({
        kind: "malformed" as const,
        line,
      }));

    const blankLineArb = fc.constantFrom("", "   ", "\t").map((line) => ({
      kind: "blank" as const,
      line,
    }));

    const entryArb = fc.oneof(
      validRecordArb,
      cursorLineArb,
      malformedLineArb,
      blankLineArb,
    );

    const encoder = new TextEncoder();

    fc.assert(
      fc.property(
        fc.array(entryArb, { minLength: 1, maxLength: 25 }),
        fc.constantFrom("\n", "\r\n"),
        fc.boolean(),
        fc.array(fc.nat({ max: 4096 }), { minLength: 0, maxLength: 60 }),
        (entries, eol, trailingNewline, splitPoints) => {
          const payload =
            entries.map((entry) => entry.line).join(eol) +
            (trailingNewline ? eol : "");
          const bytes = encoder.encode(payload);
          const chunks = sliceBySplitPoints(bytes, splitPoints);

          const parsed = parseExportNdjsonChunks(chunks);
          const expectedNonBlank = entries.filter((e) => e.kind !== "blank");

          expect(parsed).toHaveLength(expectedNonBlank.length);

          parsed.forEach((actual, idx) => {
            const expected = expectedNonBlank[idx]!;
            expect(actual.kind).toBe(expected.kind);
            expect(actual.lineNumber).toBe(idx + 1);
            if (expected.kind === "record" && actual.kind === "record") {
              expect(actual.record.id).toBe(expected.id);
            }
            if (expected.kind === "cursor" && actual.kind === "cursor") {
              expect(actual.cursor).toBe(expected.cursor);
            }
          });
        },
      ),
      { numRuns: 100 },
    );
  });

  it("preserves multi-byte UTF-8 characters split byte-by-byte across chunks", () => {
    const encoder = new TextEncoder();
    const record = makeBackendStream("stream-🚀-café-日本語");
    const line = `${JSON.stringify(record)}\n`;
    const bytes = encoder.encode(line);
    const singleByteChunks = Array.from(bytes, (b) => new Uint8Array([b]));

    const parsed = parseExportNdjsonChunks(singleByteChunks);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.kind).toBe("record");
    if (parsed[0]?.kind === "record") {
      expect(parsed[0].record.id).toBe("stream-🚀-café-日本語");
    }
  });

  it("rejects single lines exceeding the configured maxLineLength", () => {
    const splitter = new NdjsonLineSplitter(32);
    expect(() => splitter.push("x".repeat(40))).toThrow(StreamsExportError);
  });

  it("treats null resumption_cursor as a valid terminal cursor line", () => {
    const parsed = parseExportNdjsonLine(
      JSON.stringify({ resumption_cursor: null }),
      1,
    );
    expect(parsed).toEqual({
      kind: "cursor",
      cursor: null,
      rawLine: '{"resumption_cursor":null}',
      lineNumber: 1,
    });
  });
});

describe("exportAllStreams", () => {
  beforeEach(() => {
    clearSession();
    resetApiVersionNegotiationState();
  });

  afterEach(() => {
    clearSession();
    resetApiVersionNegotiationState();
    vi.restoreAllMocks();
  });

  it("streams records and resumption cursors across split chunks and validates via backendStream adapter", async () => {
    const encoder = new TextEncoder();
    const s1 = makeBackendStream("str-1", { status: "active" });
    const s2 = makeBackendStream("str-2", { status: "cancelled" });
    const ndjson = [
      JSON.stringify(s1),
      JSON.stringify({ resumption_cursor: "cursor-page-1" }),
      JSON.stringify(s2),
      JSON.stringify({ resumption_cursor: "cursor-page-2" }),
    ].join("\n") + "\n";

    const bytes = encoder.encode(ndjson);
    const chunks = [
      bytes.subarray(0, 40),
      bytes.subarray(40, 180),
      bytes.subarray(180, 310),
      bytes.subarray(310),
    ];

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(streamFromChunks(chunks), {
        status: 200,
        headers: {
          "Content-Type": "application/x-ndjson",
          "X-API-Version": "1",
        },
      }),
    );

    const receivedIds: string[] = [];
    const receivedStatuses: string[] = [];
    const receivedCursors: string[] = [];

    const result = await exportAllStreams({
      baseUrl: "https://api.example.test",
      auth: { type: "jwt", token: "operator-jwt-123" },
      fetchImpl: fetchMock,
      onRecord: (record, meta) => {
        receivedIds.push(record.id);
        receivedStatuses.push(record.status);
        expect(meta.raw.id).toBe(record.id);
      },
      onCursor: (cursor) => {
        receivedCursors.push(cursor);
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://api.example.test/api/streams/export",
    );
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      method: "GET",
      headers: {
        Accept: "application/x-ndjson",
        [ACCEPT_VERSION_HEADER]: REQUESTED_API_VERSION,
        Authorization: "Bearer operator-jwt-123",
      },
    });

    expect(receivedIds).toEqual(["str-1", "str-2"]);
    // Cancelled streams are mapped through adaptBackendStream (never Active)
    expect(receivedStatuses).toEqual(["Active", "Completed"]);
    expect(receivedCursors).toEqual(["cursor-page-1", "cursor-page-2"]);
    expect(result).toEqual({
      recordCount: 2,
      lastCursor: "cursor-page-2",
      malformedCount: 0,
      completed: true,
    });
  });

  it("sends resume_from query param and X-API-Key header when using an API key", async () => {
    const encoder = new TextEncoder();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        streamFromChunks([encoder.encode(`${JSON.stringify(makeBackendStream("str-9"))}\n`)]),
        { status: 200, headers: { "Content-Type": "application/x-ndjson" } },
      ),
    );

    await exportAllStreams({
      baseUrl: "https://api.example.test",
      resumeFrom: "cur/abc+123=",
      auth: { type: "apiKey", apiKey: "flx_secret_key" },
      fetchImpl: fetchMock,
      onRecord: () => {},
    });

    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://api.example.test/api/streams/export?resume_from=cur%2Fabc%2B123%3D",
    );
    const headers = (fetchMock.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
    expect(headers["X-API-Key"]).toBe("flx_secret_key");
    expect(headers.Authorization).toBeUndefined();
  });

  it("explains non-operator 403 Forbidden errors clearly", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: "FORBIDDEN",
            message: "Scoped tokens cannot export all streams",
            requestId: "req-403-abc",
          },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );

    const err = await exportAllStreams({
      baseUrl: "https://api.example.test",
      auth: { type: "jwt", token: "viewer-jwt" },
      fetchImpl: fetchMock,
      onRecord: () => {},
    }).catch((e) => e);

    expect(err).toBeInstanceOf(StreamsExportError);
    expect(err).toMatchObject({
      kind: "forbidden",
      status: 403,
      code: "FORBIDDEN",
      requestId: "req-403-abc",
    });
    expect(err.message).toMatch(/403/);
    expect(err.message).toMatch(/non-operator/i);
    expect(err.message).toMatch(/streams:read/);
  });

  it("preserves lastCursor on mid-stream network failure so callers can resume", async () => {
    const encoder = new TextEncoder();
    const page1 = encoder.encode(
      `${JSON.stringify(makeBackendStream("str-1"))}\n${JSON.stringify({ resumption_cursor: "cur-1" })}\n`,
    );

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        streamFromChunks([page1], {
          failAfterIndex: 1,
          error: new Error("socket hang up"),
        }),
        { status: 200, headers: { "Content-Type": "application/x-ndjson" } },
      ),
    );

    const cursors: string[] = [];
    const err = await exportAllStreams({
      baseUrl: "https://api.example.test",
      fetchImpl: fetchMock,
      onRecord: () => {},
      onCursor: (c) => cursors.push(c),
    }).catch((e) => e);

    expect(cursors).toEqual(["cur-1"]);
    expect(err).toBeInstanceOf(StreamsExportError);
    expect(err).toMatchObject({
      kind: "network",
      lastCursor: "cur-1",
      recordsProcessed: 1,
    });
  });

  it("aborts cleanly on AbortSignal and leaves the caller with the last cursor", async () => {
    const encoder = new TextEncoder();
    const controller = new AbortController();
    let cancelCalled = false;
    let pullCount = 0;

    const body = new ReadableStream<Uint8Array>({
      pull(streamController) {
        pullCount += 1;
        if (pullCount === 1) {
          streamController.enqueue(
            encoder.encode(
              `${JSON.stringify(makeBackendStream("str-1"))}\n${JSON.stringify({ resumption_cursor: "cur-before-abort" })}\n`,
            ),
          );
          return;
        }
        // Leave open without enqueuing so reader.read() waits until cancel()
      },
      cancel() {
        cancelCalled = true;
      },
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(body, {
        status: 200,
        headers: { "Content-Type": "application/x-ndjson" },
      }),
    );

    let lastSeenCursor: string | null = null;
    const promise = exportAllStreams({
      baseUrl: "https://api.example.test",
      signal: controller.signal,
      fetchImpl: fetchMock,
      onRecord: () => {},
      onCursor: (cursor) => {
        lastSeenCursor = cursor;
        controller.abort();
      },
    });

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(lastSeenCursor).toBe("cur-before-abort");
    expect(cancelCalled).toBe(true);
  });

  it("throws StreamsExportError with issues on malformed record by default, and supports skip mode", async () => {
    const encoder = new TextEncoder();
    const payload = [
      JSON.stringify(makeBackendStream("str-1")),
      JSON.stringify({ resumption_cursor: "cur-1" }),
      JSON.stringify({ ...makeBackendStream("str-bad"), sender: "not-stellar" }),
      JSON.stringify(makeBackendStream("str-2")),
    ].join("\n") + "\n";

    const makeFetch = () =>
      vi.fn().mockResolvedValue(
        new Response(streamFromChunks([encoder.encode(payload)]), {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        }),
      );

    // Default: throws StreamsExportError with lastCursor preserved
    const err = await exportAllStreams({
      baseUrl: "https://api.example.test",
      fetchImpl: makeFetch(),
      onRecord: () => {},
    }).catch((e) => e);

    expect(err).toBeInstanceOf(StreamsExportError);
    expect(err).toMatchObject({
      kind: "malformed",
      lastCursor: "cur-1",
      lineNumber: 3,
    });
    expect(err.issues?.join(" ")).toContain("sender");

    // Skip strategy: reports malformed line and continues
    const ids: string[] = [];
    const malformedLines: number[] = [];
    const res = await exportAllStreams({
      baseUrl: "https://api.example.test",
      fetchImpl: makeFetch(),
      malformedStrategy: "skip",
      onRecord: (record) => ids.push(record.id),
      onMalformedLine: (line) => malformedLines.push(line.lineNumber),
    });

    expect(ids).toEqual(["str-1", "str-2"]);
    expect(malformedLines).toEqual([3]);
    expect(res.malformedCount).toBe(1);
    expect(res.completed).toBe(true);
  });
});
