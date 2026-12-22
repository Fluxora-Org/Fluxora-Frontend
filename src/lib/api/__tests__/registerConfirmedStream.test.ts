import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPendingStreamRegistration,
  loadPendingStreamRegistration,
  savePendingStreamRegistration,
} from "../pendingStreamRegistration";
import {
  flushPendingStreamRegistration,
  registerConfirmedStreamCreation,
  STREAM_REGISTERED_EVENT,
} from "../registerConfirmedStream";
import { getTransactionStatus } from "../../stellar/tx";
import { getActiveWriteFencePin, WRITE_FENCE_HEADER } from "../streamsService";
import { resetLogSink, setLogSink, type LogEntry } from "../../logger";

vi.mock("../../stellar/tx", () => ({
  getTransactionStatus: vi.fn(),
}));

const PENDING = {
  idempotencyKey: "idem-shared-key",
  payload: {
    sender: "GDBWW22BDP5HN3ZTG7LLID665PA72DGOLOONLUM5TKQFRAQA3EYGKIRC",
    recipient: "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN",
    depositAmount: "100",
    ratePerSecond: "0.0011574",
    startTime: 1760000000,
    endTime: 1760864000,
  },
  txHash: "tx-hash-1",
  createdAt: 1760000000000,
};

const API_STREAM = {
  id: "STR-BACKEND-42",
  sender: PENDING.payload.sender,
  recipient: PENDING.payload.recipient,
  depositAmount: PENDING.payload.depositAmount,
  ratePerSecond: PENDING.payload.ratePerSecond,
  startTime: PENDING.payload.startTime,
  endTime: PENDING.payload.endTime,
  status: "active",
};

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    ...init,
  });
}

describe("registerConfirmedStreamCreation", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
    sessionStorage.clear();
    savePendingStreamRegistration(PENDING);
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(getTransactionStatus).mockResolvedValue("confirmed");
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetLogSink();
    vi.restoreAllMocks();
  });

  it("registers once with the stored idempotency key and notifies listeners", async () => {
    const onRegistered = vi.fn();
    window.addEventListener(STREAM_REGISTERED_EVENT, onRegistered);
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse(
          { success: true, data: API_STREAM, meta: { idempotencyReplayed: false } },
          { status: 201, headers: { [WRITE_FENCE_HEADER]: "opaque-pin" } },
        ),
      ),
    );

    const outcome = await registerConfirmedStreamCreation({ authToken: "jwt" });

    expect(outcome?.status).toBe("registered");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1].headers["Idempotency-Key"]).toBe(PENDING.idempotencyKey);
    expect(fetchMock.mock.calls[0]![1].headers.Authorization).toBe("Bearer jwt");
    expect(loadPendingStreamRegistration()).toBeNull();
    expect(getActiveWriteFencePin()).toBe("opaque-pin");
    expect(onRegistered).toHaveBeenCalledTimes(1);
    window.removeEventListener(STREAM_REGISTERED_EVENT, onRegistered);
  });

  it("treats idempotent replay as success and clears the pending registration", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse(
          { success: true, data: API_STREAM, meta: { idempotencyReplayed: true } },
          { status: 201, headers: { "Idempotency-Replayed": "true" } },
        ),
      ),
    );

    const outcome = await registerConfirmedStreamCreation({ authToken: "jwt" });

    expect(outcome?.status).toBe("replayed");
    expect(loadPendingStreamRegistration()).toBeNull();
  });

  it("retries 409 in-flight conflicts after the hint using the same key", async () => {
    vi.useFakeTimers();
    let calls = 0;
    fetchMock.mockImplementation(() => {
      calls += 1;
      if (calls === 1) {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              error: {
                code: "CONFLICT",
                message: "An identical request is already being processed",
                details: { hint: "Retry after 5 ms" },
              },
            },
            { status: 409 },
          ),
        );
      }
      return Promise.resolve(
        jsonResponse({ success: true, data: API_STREAM }, { status: 201 }),
      );
    });

    const promise = registerConfirmedStreamCreation({ authToken: "jwt" });
    await vi.advanceTimersByTimeAsync(10);
    const outcome = await promise;

    expect(outcome?.status).toBe("registered");
    expect(calls).toBe(2);
    expect(fetchMock.mock.calls[0]![1].headers["Idempotency-Key"]).toBe(PENDING.idempotencyKey);
    expect(fetchMock.mock.calls[1]![1].headers["Idempotency-Key"]).toBe(PENDING.idempotencyKey);
    vi.useRealTimers();
  });

  it("queues 503 idempotency-store outages for retry and keeps the same key", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse(
          {
            success: false,
            error: { code: "SERVICE_UNAVAILABLE", message: "Idempotency processing is temporarily unavailable." },
          },
          { status: 503 },
        ),
      ),
    );

    const first = await registerConfirmedStreamCreation({ authToken: "jwt" });
    expect(first?.status).toBe("queued");
    expect(loadPendingStreamRegistration()?.idempotencyKey).toBe(PENDING.idempotencyKey);

    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ success: true, data: API_STREAM }, { status: 201 })),
    );
    const second = await registerConfirmedStreamCreation({ authToken: "jwt" });
    expect(second?.status).toBe("registered");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("surfaces 409 payload mismatch and does not retry", async () => {
    const entries: LogEntry[] = [];
    setLogSink((entry) => entries.push(entry));
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse(
          {
            success: false,
            error: {
              code: "CONFLICT",
              message: "Idempotency-Key has already been used for a different request payload",
            },
          },
          { status: 409 },
        ),
      ),
    );

    const outcome = await registerConfirmedStreamCreation({ authToken: "jwt" });

    expect(outcome?.status).toBe("conflict_mismatch");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(entries.some((e) => e.level === "error" && e.message.includes("different payload"))).toBe(true);
  });

  it("does not register an unconfirmed or hash-less pending creation on flush", async () => {
    vi.mocked(getTransactionStatus).mockResolvedValueOnce("pending");
    expect(await flushPendingStreamRegistration({ authToken: "jwt" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    savePendingStreamRegistration({ ...PENDING, txHash: null });
    expect(await flushPendingStreamRegistration({ authToken: "jwt" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loadPendingStreamRegistration()?.idempotencyKey).toBe(PENDING.idempotencyKey);
  });

  it("flushes a confirmed pending registration after reload", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ success: true, data: API_STREAM }, { status: 201 })),
    );

    const outcome = await flushPendingStreamRegistration({ authToken: "jwt" });
    expect(outcome?.status).toBe("registered");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
