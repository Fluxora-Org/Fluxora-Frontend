import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearWriteFencePin,
  createStreamRecord,
  CreateStreamRecordError,
  getActiveWriteFencePin,
  getStreamById,
  getStreams,
  setBackendSessionToken,
  setWriteFencePin,
  WRITE_FENCE_HEADER,
  type CreateStreamInput,
} from "../streamsService";

const PIN = "opaque-write-fence-pin-value";
const INPUT: CreateStreamInput = {
  sender: "GDBWW22BDP5HN3ZTG7LLID665PA72DGOLOONLUM5TKQFRAQA3EYGKIRC",
  recipient: "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN",
  depositAmount: "12.3456789",
  ratePerSecond: "0.0001429",
  startTime: 1760000000,
  endTime: 1760086400,
};

const API_STREAM = {
  id: "STR-BACKEND-1",
  sender: INPUT.sender,
  recipient: INPUT.recipient,
  depositAmount: INPUT.depositAmount,
  ratePerSecond: INPUT.ratePerSecond,
  startTime: INPUT.startTime,
  endTime: INPUT.endTime,
  status: "active",
};

const CANONICAL_STREAM = {
  id: "STR-BACKEND-1",
  name: "New stream",
  recipientName: "Alice M.",
  recipientAddress: INPUT.recipient,
  treasuryName: "Current treasury",
  treasuryAddress: INPUT.sender,
  asset: "USDC",
  status: "Active",
  monthlyRate: 12.34,
  depositAmount: 12.3456789,
  streamedAmount: 0,
  withdrawableAmount: 0,
  remainingAmount: 12.3456789,
  progress: 0,
  startDate: "2025-10-13",
  endDate: "2025-10-14",
  summary: "",
  health: "Healthy",
  healthNote: "",
  auditNote: "",
  tags: [],
  timeline: [],
};

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    ...init,
  });
}

describe("createStreamRecord", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_USE_MOCKS", "false");
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T00:00:00Z"));
    clearWriteFencePin();
    setBackendSessionToken(null);
    setBackendSessionToken("session-jwt-token");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    clearWriteFencePin();
    setBackendSessionToken(null);
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("posts exact decimal values with bearer auth and idempotency key, parses envelope and stores fence pin", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ success: true, data: API_STREAM, meta: { idempotencyReplayed: false } }, {
        status: 201,
        headers: {
          "Content-Type": "application/json",
          [WRITE_FENCE_HEADER]: PIN,
          "Idempotency-Replayed": "false",
        },
      }),
    );

    const result = await createStreamRecord(INPUT, {
      idempotencyKey: "idem-key-1",
      authToken: "session-jwt-token",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.example.test/api/streams");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBeUndefined();
    expect(init.headers.Authorization).toBe("Bearer session-jwt-token");
    expect(init.headers["Idempotency-Key"]).toBe("idem-key-1");
    expect(JSON.parse(init.body)).toEqual(INPUT);
    expect(result.idempotencyReplayed).toBe(false);
    expect(result.stream.id).toBe("STR-BACKEND-1");
    expect(result.stream.recipientAddress).toBe(INPUT.recipient);
    expect(result.stream.depositAmountRaw).toBe(INPUT.depositAmount);
    expect(getActiveWriteFencePin()).toBe(PIN);
  });

  it("treats idempotent replays as success via header and meta", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ success: true, data: API_STREAM, meta: { idempotencyReplayed: true } }, {
        status: 201,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Replayed": "true",
        },
      }),
    );

    const result = await createStreamRecord(INPUT, {
      idempotencyKey: "idem-key-1",
      authToken: "session-jwt-token",
    });

    expect(result.idempotencyReplayed).toBe(true);
    expect(result.stream.id).toBe("STR-BACKEND-1");
  });

  it("classifies 409 payload mismatch separately from in-flight conflict with retry hint", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: {
              code: "CONFLICT",
              message: "Idempotency-Key has already been used for a different request payload",
              details: { hint: "Use a new Idempotency-Key or retry with the original request body" },
            },
          },
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: {
              code: "CONFLICT",
              message: "An identical request is already being processed",
              details: { hint: "Retry after 250 ms" },
            },
          },
          { status: 409, headers: { "Retry-After": "2" } },
        ),
      );

    await expect(
      createStreamRecord(INPUT, { idempotencyKey: "idem-key-1", authToken: "t" }),
    ).rejects.toMatchObject({ errorKind: "conflict_mismatch", status: 409 });

    await expect(
      createStreamRecord(INPUT, { idempotencyKey: "idem-key-2", authToken: "t" }),
    ).rejects.toMatchObject({ errorKind: "conflict_inflight", retryAfterMs: 2000 });
  });

  it("classifies 503 idempotency-store unavailability", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Idempotency processing is temporarily unavailable.",
          },
        },
        { status: 503 },
      ),
    );

    await expect(
      createStreamRecord(INPUT, { idempotencyKey: "idem-key-1", authToken: "t" }),
    ).rejects.toMatchObject({ errorKind: "idempotency_unavailable", status: 503 });
  });

  it("sends the active write-fence pin on list/detail reads until it expires", async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        jsonResponse({
          success: true,
          data: url.includes("/streams/") ? CANONICAL_STREAM : [],
        }),
      ),
    );
    setWriteFencePin(PIN, 10_000);

    await getStreams();
    await getStreamById("STR-1");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]![1].headers[WRITE_FENCE_HEADER]).toBe(PIN);
    expect(fetchMock.mock.calls[1]![1].headers[WRITE_FENCE_HEADER]).toBe(PIN);

    // Pin expires after 10s.
    vi.advanceTimersByTime(10_001);
    expect(getActiveWriteFencePin()).toBeNull();
    await getStreams();
    expect(fetchMock.mock.calls[2]![1].headers[WRITE_FENCE_HEADER]).toBeUndefined();
  });

  it("reports shape and timeout/network errors without leaking the pin", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(jsonResponse({ success: true }, { status: 201 }));
    await expect(
      createStreamRecord(INPUT, { idempotencyKey: "k", authToken: "t" }),
    ).rejects.toBeInstanceOf(CreateStreamRecordError);

    fetchMock.mockImplementationOnce(() => new Promise(() => {}));
    const timedOut = createStreamRecord(INPUT, { idempotencyKey: "k", authToken: "t", timeoutMs: 50 });
    const expectation = expect(timedOut).rejects.toMatchObject({ errorKind: "timeout" });
    await vi.advanceTimersByTimeAsync(60);
    await expectation;

    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(PIN);
  });
});
