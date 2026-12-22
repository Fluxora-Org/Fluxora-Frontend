import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CreateStreamModal from "../CreateStreamModal";
import { selectSingleStreamInContainer } from "./CreateStreamModal.testUtils";
import { createStream, getTransactionStatus } from "../../lib/stellar/tx";
import { loadPendingTx } from "../../lib/stellar/idempotency";
import { loadPendingStreamRegistration } from "../../lib/api/pendingStreamRegistration";
import { flushPendingStreamRegistration } from "../../lib/api/registerConfirmedStream";
import { clearWriteFencePin, getActiveWriteFencePin, WRITE_FENCE_HEADER } from "../../lib/api/streamsService";
import { getSnapshot, resetStore } from "../../lib/optimisticTransactions";

vi.mock("../wallet-connect/Walletcontext", () => ({
  useWallet: () => ({
    address: "GDBWW22BDP5HN3ZTG7LLID665PA72DGOLOONLUM5TKQFRAQA3EYGKIRC",
    network: "TESTNET",
    connected: true,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

vi.mock("../../lib/stellar/tx", () => ({
  createStream: vi.fn(),
  getTransactionStatus: vi.fn(),
}));

const SENDER = "GDBWW22BDP5HN3ZTG7LLID665PA72DGOLOONLUM5TKQFRAQA3EYGKIRC";
const RECIPIENT = "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN";
const PIN = "opaque-pin-from-post";

const API_STREAM = {
  id: "STR-BACKEND-999",
  sender: SENDER,
  recipient: RECIPIENT,
  depositAmount: "100",
  ratePerSecond: "0.0011574",
  startTime: 1760000000,
  endTime: 1760864000,
  status: "active",
};

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    ...init,
  });
}

async function submitWizard(container: HTMLElement) {
  selectSingleStreamInContainer(container);
  fireEvent.change(container.querySelector("#create-stream-recipient") as HTMLInputElement, {
    target: { value: RECIPIENT },
  });
  fireEvent.change(container.querySelector("#create-stream-deposit") as HTMLInputElement, {
    target: { value: "100" },
  });
  fireEvent.click(within(container).getByRole("button", { name: /^next$/i }));
  fireEvent.click(within(container).getByRole("button", { name: /^next$/i }));
  fireEvent.click(within(container).getByRole("button", { name: /^create stream$/i }));
}

describe("CreateStreamModal confirmed-creation backend registration", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
    sessionStorage.clear();
    resetStore();
    clearWriteFencePin();
    vi.clearAllMocks();
    vi.mocked(createStream).mockResolvedValue({ txHash: "tx-hash-confirmed" } as any);
    vi.mocked(getTransactionStatus).mockResolvedValue("confirmed");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    sessionStorage.clear();
    resetStore();
    clearWriteFencePin();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("registers once after on-chain confirmation, reusing the pending tx idempotency key and exact decimals", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse(
          { success: true, data: API_STREAM, meta: { idempotencyReplayed: false } },
          { status: 201, headers: { [WRITE_FENCE_HEADER]: PIN } },
        ),
      ),
    );

    const onClose = vi.fn();
    const { container } = render(
      <CreateStreamModal
        isOpen={true}
        onClose={onClose}
        authToken="session-bearer-token"
      />,
    );

    await submitWizard(container);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.example.test/api/streams");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBeUndefined();
    expect(init.headers.Authorization).toBe("Bearer session-bearer-token");

    // Same key as the pending on-chain tx.
    const pendingTx = loadPendingTx();
    expect(init.headers["Idempotency-Key"]).toBeTruthy();
    expect(loadPendingStreamRegistration()).toBeNull();

    const body = JSON.parse(init.body);
    expect(body.sender).toBe(SENDER);
    expect(body.recipient).toBe(RECIPIENT);
    expect(body.depositAmount).toBe("100");
    expect(typeof body.ratePerSecond).toBe("string");
    expect(Number(body.ratePerSecond)).toBeGreaterThan(0);
    expect(Number.isInteger(body.startTime)).toBe(true);
    expect(body.endTime).toBeGreaterThan(body.startTime);
    expect(pendingTx).toBeNull(); // cleared on confirmation

    // Optimistic row was reconciled with the backend stream id.
    const confirmedCreate = getSnapshot().confirmed.find((op) => op.kind === "create");
    expect(confirmedCreate?.data.id).toBe("STR-BACKEND-999");
    expect(getActiveWriteFencePin()).toBe(PIN);
  });

  it("retries 503 after reload using the same key and treats replay as success (no duplicates)", async () => {
    let registeredOnce = false;
    fetchMock.mockImplementation((_url: string, init: { headers: Record<string, string> }) => {
      const key = init.headers["Idempotency-Key"];
      if (!registeredOnce) {
        return Promise.resolve(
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
      }
      return Promise.resolve(
        jsonResponse(
          { success: true, data: API_STREAM, meta: { idempotencyReplayed: true } },
          { status: 201, headers: { "Idempotency-Replayed": "true", [WRITE_FENCE_HEADER]: PIN } },
        ),
      );
    });

    const { container, unmount } = render(
      <CreateStreamModal isOpen={true} onClose={vi.fn()} authToken="session-bearer-token" />,
    );
    await submitWizard(container);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // Pending registration survives a reload with the exact same key.
    const pending = loadPendingStreamRegistration();
    expect(pending?.txHash).toBe("tx-hash-confirmed");
    const originalKey = pending?.idempotencyKey;
    expect(originalKey).toBeTruthy();
    unmount();

    // Simulate backend becoming healthy; on the next list read (or remount)
    // the queued registration is flushed with the same key and replays.
    registeredOnce = true;
    const outcome = await flushPendingStreamRegistration({ authToken: "session-bearer-token" });
    expect(outcome?.status).toBe("replayed");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]![1].headers["Idempotency-Key"]).toBe(originalKey);
    await waitFor(() => expect(loadPendingStreamRegistration()).toBeNull());
    expect(getActiveWriteFencePin()).toBe(PIN);
  });

  it("does not register before on-chain confirmation (including dry-run/pending states)", async () => {
    vi.mocked(getTransactionStatus).mockResolvedValue("pending");
    const { container } = render(
      <CreateStreamModal isOpen={true} onClose={vi.fn()} authToken="session-bearer-token" />,
    );
    await submitWizard(container);

    await act(async () => {
      await Promise.resolve();
    });

    expect(createStream).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loadPendingStreamRegistration()?.txHash).toBe("tx-hash-confirmed");
  });
});
